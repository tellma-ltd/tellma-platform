// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.ComponentModel.DataAnnotations;
using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Dashboards;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Crud.Query;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;

namespace Tellma.Core.Dashboards
{
    // Spec 0035 §5: every rule of a dashboard's save that reads nothing beyond what the save loaded:
    // the refresh intervals, the parameters document and its displays (the report validator's own
    // rules, spec 0033 §4.6), each widget's type, subject, coded report key, grid cell, overlap and
    // settings, and a report widget's bindings against its report's parameters (§5.3). What a rule
    // needs from the database (the stored reports the widgets show, and which the saver reads) or
    // from the caller's permission set (whether the saver holds a coded report's securable) arrives
    // as facts, so the rules run in memory and every failure is reported at its path in one pass. A
    // binding is judged only against a report the widget keeps or the saver reads, since a
    // dashboard never widens access, so the save is no oracle of another report's parameters.
    /// <summary>The rules of a dashboard's save, judged over the payload row, its before image and the facts the save loaded.</summary>
    /// <param name="types">The registered widget types.</param>
    /// <param name="coded">The coded reports.</param>
    /// <param name="reports">The report documents' validator, whose parameter rules judge the dashboard's parameters.</param>
    /// <param name="minRefreshMinutes">The shortest refresh interval a save accepts, in minutes.</param>
    internal sealed partial class DashboardRules(IWidgetTypeRegistry types, ICodedReportRegistry coded, ReportValidator reports, int minRefreshMinutes)
    {
        /// <summary>The most parameters a dashboard declares.</summary>
        public const int MaxParameters = 20;

        /// <summary>The most bytes a parameters document holds, in UTF-8.</summary>
        public const int MaxParametersBytes = 32 * 1024;

        /// <summary>The most bytes a widget's settings hold, in UTF-8.</summary>
        public const int MaxSettingsBytes = 8 * 1024;

        /// <summary>The longest a coded report's key may be: its column's width.</summary>
        public const int MaxReportKeyLength = 64;

        /// <summary>The member of a binding that binds nothing.</summary>
        private const string UnboundMember = "unbound";

        /// <summary>The member of a binding that names a dashboard parameter.</summary>
        private const string ParameterMember = "parameter";

        /// <summary>The property of a dashboard that holds its widgets.</summary>
        private const string WidgetsProperty = nameof(Dashboard.Widgets);

        /// <summary>
        ///     The options parameters and settings bind under: the platform's, matching member names
        ///     exactly as the camelCase wire spells them and refusing a member the record does not declare.
        /// </summary>
        private static readonly JsonSerializerOptions StrictOptions = new(TellmaJson.Options)
        {
            PropertyNameCaseInsensitive = false,
            UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        };

        /// <summary>The registered widget types.</summary>
        private readonly IWidgetTypeRegistry _types = types ?? throw new ArgumentNullException(nameof(types));

        /// <summary>The coded reports.</summary>
        private readonly ICodedReportRegistry _coded = coded ?? throw new ArgumentNullException(nameof(coded));

        /// <summary>The report documents' validator, whose parameter rules judge the dashboard's parameters.</summary>
        private readonly ReportValidator _reports = reports ?? throw new ArgumentNullException(nameof(reports));

        /// <summary>The shortest refresh interval a save accepts, in minutes.</summary>
        private readonly int _minRefreshMinutes = minRefreshMinutes;

        /// <summary>Judges one payload row of a save, adding every failure at its path.</summary>
        /// <param name="errors">The save's errors.</param>
        /// <param name="at">The row's path.</param>
        /// <param name="row">The payload row.</param>
        /// <param name="before">The row's before image, with its stored widgets when the payload carries widgets; null for a new row.</param>
        /// <param name="facts">What the save loaded and the caller holds.</param>
        /// <param name="storedWidgets">
        ///     The stored widgets, in id order, of an update that leaves its widgets out and changes the
        ///     parameters, whose bindings are judged as kept; null for any other row.
        /// </param>
        public void Check(ValidationErrors errors, ValidationPath at, Dashboard row, Dashboard? before, DashboardFacts facts, IReadOnlyList<DashboardWidget>? storedWidgets = null)
        {
            ArgumentNullException.ThrowIfNull(errors);
            ArgumentNullException.ThrowIfNull(at);
            ArgumentNullException.ThrowIfNull(row);
            ArgumentNullException.ThrowIfNull(facts);

            // --- The dashboard: its refresh and its parameters (§5.1) ---
            CheckRefresh(errors, at.Property(nameof(Dashboard.RefreshMinutes)), row.RefreshMinutes);
            IReadOnlyList<DashboardParameter> parameters = CheckParameters(errors, at.Property(nameof(Dashboard.ParametersJson)), row.ParametersJson);

            // --- Each widget: type, subject, key, access, grid, refresh, settings and bindings (§5.2, §5.3) ---
            if (row.Widgets is not IReadOnlyList<DashboardWidget> widgets)
            {
                // The widgets left out stay as stored, but a change of the parameters may leave one
                // of their reports' required parameters unfed: their bindings are judged again.
                CheckStoredBindings(errors, at, storedWidgets ?? [], parameters, facts);
                return;
            }

            Dictionary<int, DashboardWidget> stored = before?.Widgets?.Where(static widget => widget.Id > 0).ToDictionary(static widget => widget.Id) ?? [];
            List<(int Index, DashboardWidget Widget)> placed = [];
            for (int index = 0; index < widgets.Count; index++)
            {
                DashboardWidget widget = widgets[index];
                ValidationPath path = at.Property(WidgetsProperty).Index(index);
                DashboardWidget? kept = widget.Id > 0 ? stored.GetValueOrDefault(widget.Id) : null;
                if (CheckGrid(errors, path, widget))
                {
                    CheckOverlap(errors, path, widget, placed);
                    placed.Add((index, widget));
                }

                CheckRefresh(errors, path.Property(nameof(DashboardWidget.RefreshMinutes)), widget.RefreshMinutes);
                CheckWidget(errors, path, widget, kept, parameters, facts);
            }
        }

        /// <summary>
        ///     Parses a parameters document: a JSON array of parameter objects, each bound strictly,
        ///     its type in the report parameters' vocabulary.
        /// </summary>
        /// <param name="json">The document; null for none.</param>
        /// <param name="parameters">The parameters, the malformed items left out; empty for none.</param>
        /// <param name="invalid">The indexes of the malformed items, and -1 for a document at fault as a whole.</param>
        internal static void Parse(string? json, out List<(int Index, DashboardParameter Parameter)> parameters, out List<int> invalid)
        {
            parameters = [];
            invalid = [];
            if (json is null)
            {
                return;
            }

            // --- The document as a whole: within the size limit, and a JSON array ---
            JsonDocument document;
            try
            {
                document = Encoding.UTF8.GetByteCount(json) > MaxParametersBytes ? throw new JsonException() : JsonDocument.Parse(json);
            }
            catch (JsonException)
            {
                invalid.Add(-1);
                return;
            }

            using (document)
            {
                if (document.RootElement.ValueKind != JsonValueKind.Array)
                {
                    invalid.Add(-1);
                    return;
                }

                // --- Each item bound strictly; its type canonical ---
                int index = 0;
                foreach (JsonElement item in document.RootElement.EnumerateArray())
                {
                    DashboardParameter? parameter = null;
                    try
                    {
                        parameter = item.Deserialize<DashboardParameter>(StrictOptions);
                    }
                    catch (JsonException)
                    {
                    }

                    if (parameter?.Key is null || ReportValidator.ParameterType(parameter.Type) is not (string canonical, _))
                    {
                        invalid.Add(index);
                    }
                    else
                    {
                        parameters.Add((index, parameter with { Type = canonical }));
                    }

                    index++;
                }
            }
        }

        /// <summary>
        ///     A parameters document with each item's type in its canonical spelling, as the report
        ///     parameters' vocabulary spells it, the way a report's document is stored.
        /// </summary>
        /// <param name="json">The document; null for none.</param>
        /// <returns>The document rewritten when an item's type was spelled otherwise; else the document as given, a malformed one included.</returns>
        internal static string? CanonicalParameters(string? json)
        {
            Parse(json, out List<(int Index, DashboardParameter Parameter)> parameters, out List<int> invalid);
            if (json is null || invalid.Count > 0)
            {
                return json;
            }

            // --- Rewritten only when a spelling differs, so a canonical document is kept byte for byte ---
            using var document = JsonDocument.Parse(json);
            bool spelled = document.RootElement.EnumerateArray()
                .Zip(parameters)
                .Any(static pair => !string.Equals(pair.First.GetProperty("type").GetString(), pair.Second.Parameter.Type, StringComparison.Ordinal));
            return spelled ? JsonSerializer.Serialize(parameters.Select(static entry => entry.Parameter).ToList(), TellmaJson.Options) : json;
        }

        /// <summary>A refresh interval is null, or from the configured minimum to a day.</summary>
        /// <param name="errors">The save's errors.</param>
        /// <param name="path">The interval's path.</param>
        /// <param name="minutes">The interval.</param>
        private void CheckRefresh(ValidationErrors errors, ValidationPath path, int? minutes)
        {
            if (minutes is int value && (value < _minRefreshMinutes || value > DashboardOptions.MaxRefreshMinutes))
            {
                errors.Add(path, DashboardValidationCodes.RefreshOutOfRange, Arguments(("min", _minRefreshMinutes)));
            }
        }

        /// <summary>
        ///     The parameters document: it parses, holds at most twenty parameters, each key well formed
        ///     and unique ignoring case, each entity on a numeric parameter and queryable, each display
        ///     and format by the report parameters' rules.
        /// </summary>
        /// <param name="errors">The save's errors.</param>
        /// <param name="path">The document's path.</param>
        /// <param name="json">The document; null for none.</param>
        /// <returns>The parameters whose item binds and whose key is sound, which the bindings are judged against.</returns>
        private List<DashboardParameter> CheckParameters(ValidationErrors errors, ValidationPath path, string? json)
        {
            Parse(json, out List<(int Index, DashboardParameter Parameter)> parsed, out List<int> invalid);

            // Each item's zero-based index travels with its one-based position, which the messages
            // print, so a person reads "parameter 1" for the first one.
            foreach (int index in invalid)
            {
                errors.Add(path, DashboardValidationCodes.ParametersInvalid, index < 0 ? null : Arguments(("index", index), ("position", index + 1)));
            }

            if (parsed.Count + invalid.Count(static index => index >= 0) > MaxParameters)
            {
                errors.Add(path, DashboardValidationCodes.TooManyParameters, Arguments(("max", MaxParameters)));
            }

            // --- The keys: the grammar, then unique ignoring case ---
            HashSet<string> keys = new(StringComparer.OrdinalIgnoreCase);
            List<(int Index, DashboardParameter Parameter)> declared = [];
            foreach ((int index, DashboardParameter parameter) in parsed)
            {
                if (!ReportValidator.ParameterKey().IsMatch(parameter.Key))
                {
                    errors.Add(path, DashboardValidationCodes.ParameterKeyInvalid, Arguments(("index", index), ("position", index + 1)));
                }
                else if (!keys.Add(parameter.Key))
                {
                    errors.Add(path, DashboardValidationCodes.ParameterKeyDuplicate, Arguments(("index", index), ("position", index + 1)));
                }
                else
                {
                    declared.Add((index, parameter));
                }
            }

            // --- The entities and displays, by the report validator's own parameter rules ---
            IReadOnlyList<ReportProblem> problems = _reports.CheckDeclaredParameters([.. declared.Select(static entry => AsReportParameter(entry.Parameter))]);
            foreach (ReportProblem problem in problems)
            {
                if (Position(problem.Pointer) is not int position || position >= declared.Count)
                {
                    continue;
                }

                int index = declared[position].Index;
                (string code, string? rule) = problem.Code switch
                {
                    ReportValidationCodes.ParameterEntityNotNumeric or ReportValidationCodes.ParameterEntityInvalid => (DashboardValidationCodes.ParameterEntityInvalid, null),
                    ReportValidationCodes.DisplayIncompatible or ReportValidationCodes.FormatUnsupported => (DashboardValidationCodes.ParameterDisplayInvalid, "display"),
                    ReportValidationCodes.EnumSourceInvalid => (DashboardValidationCodes.ParameterDisplayInvalid, "enum-source"),
                    ReportValidationCodes.UnknownEnum => (DashboardValidationCodes.ParameterDisplayInvalid, "unknown-enum"),
                    ReportValidationCodes.ChoiceInvalid => (DashboardValidationCodes.ParameterDisplayInvalid, "choice"),
                    _ => (DashboardValidationCodes.ParametersInvalid, null),
                };
                errors.Add(path, code, rule is null ? Arguments(("index", index), ("position", index + 1)) : Arguments(("index", index), ("position", index + 1), ("rule", rule)));
            }

            return [.. declared.Select(static entry => entry.Parameter)];
        }

        /// <summary>A widget lies within the grid: its columns within the twelve, its height 1 to 24 rows, its row 0 to 1,000.</summary>
        /// <param name="errors">The save's errors.</param>
        /// <param name="path">The widget's path.</param>
        /// <param name="widget">The widget.</param>
        /// <returns>True when it lies within the grid, so its overlaps are judged.</returns>
        private static bool CheckGrid(ValidationErrors errors, ValidationPath path, DashboardWidget widget)
        {
            bool within = widget.X >= 0
                && widget.W is >= 1 and <= DashboardWidget.Columns
                && widget.X + widget.W <= DashboardWidget.Columns
                && widget.Y is >= 0 and <= DashboardWidget.MaxRow
                && widget.H is >= 1 and <= DashboardWidget.MaxHeight;
            if (!within)
            {
                errors.Add(path, DashboardValidationCodes.WidgetOutOfGrid);
            }

            return within;
        }

        /// <summary>A widget overlaps no earlier widget within the grid; the first it overlaps is named.</summary>
        /// <param name="errors">The save's errors.</param>
        /// <param name="path">The widget's path.</param>
        /// <param name="widget">The widget.</param>
        /// <param name="placed">The earlier widgets within the grid, with their indexes.</param>
        private static void CheckOverlap(ValidationErrors errors, ValidationPath path, DashboardWidget widget, List<(int Index, DashboardWidget Widget)> placed)
        {
            foreach ((int index, DashboardWidget other) in placed)
            {
                bool overlaps = widget.X < other.X + other.W && other.X < widget.X + widget.W
                    && widget.Y < other.Y + other.H && other.Y < widget.Y + widget.H;
                if (overlaps)
                {
                    errors.Add(path, DashboardValidationCodes.WidgetsOverlap, Arguments(("other", index), ("otherPosition", index + 1)));
                    return;
                }
            }
        }

        /// <summary>A widget's type, subject, coded report key, access, settings and, for a report widget, bindings.</summary>
        /// <param name="errors">The save's errors.</param>
        /// <param name="path">The widget's path.</param>
        /// <param name="widget">The widget.</param>
        /// <param name="kept">The stored widget of the same id; null for a new widget.</param>
        /// <param name="parameters">The dashboard's sound parameters.</param>
        /// <param name="facts">What the save loaded and the caller holds.</param>
        private void CheckWidget(
            ValidationErrors errors, ValidationPath path, DashboardWidget widget, DashboardWidget? kept, IReadOnlyList<DashboardParameter> parameters, DashboardFacts facts)
        {
            // --- The type is registered ---
            if (widget.Type is null || _types.Find(widget.Type) is not WidgetTypeDescriptor type)
            {
                errors.Add(path.Property(nameof(DashboardWidget.Type)), DashboardValidationCodes.WidgetTypeUnknown, Arguments(("type", widget.Type)));
                return;
            }

            // --- The subject suits the type: a report widget names exactly one report, any other names none ---
            bool report = type.Subject == WidgetSubject.Report;
            bool subject = report ? (widget.ReportId is null) != (widget.ReportKey is null) : widget.ReportId is null && widget.ReportKey is null;
            if (!subject)
            {
                errors.Add(path, DashboardValidationCodes.WidgetSubjectInvalid);
            }

            // --- A coded report's key: well formed; one the save adds or changes names a report the saver may run ---
            CodedReportDescriptor? coded = null;
            if (widget.ReportKey is string key)
            {
                bool added = !string.Equals(kept?.ReportKey, key, StringComparison.Ordinal);
                coded = _coded.Find(key);
                ValidationPath at = path.Property(nameof(DashboardWidget.ReportKey));
                if (key.Length > MaxReportKeyLength || !ReportKeyPattern().IsMatch(key) || (added && coded is null))
                {
                    errors.Add(at, DashboardValidationCodes.ReportKeyInvalid);
                }
                else if (added && !facts.Holds(coded!.Securable))
                {
                    errors.Add(at, DashboardValidationCodes.ReportInvisible);
                }
            }

            // --- The settings bind to the type's, within their size ---
            ValidationPath settingsPath = path.Property(nameof(DashboardWidget.SettingsJson));
            if (!TryBindSettings(widget.SettingsJson, type, out object? settings))
            {
                errors.Add(settingsPath, DashboardValidationCodes.SettingsInvalid);
                return;
            }

            // --- A report widget's bindings, against its report's parameters ---
            if (report && subject)
            {
                CheckReportBindings(errors, settingsPath, widget, kept, coded, (settings as ReportWidgetSettings)?.Bindings, parameters, facts);
            }
        }

        /// <summary>
        ///     The bindings of the stored report widgets an update leaves out, each judged as kept
        ///     against the changed parameters and reported at its position in id order.
        /// </summary>
        /// <param name="errors">The save's errors.</param>
        /// <param name="at">The row's path.</param>
        /// <param name="widgets">The stored widgets, in id order.</param>
        /// <param name="parameters">The dashboard's sound parameters.</param>
        /// <param name="facts">What the save loaded and the caller holds.</param>
        private void CheckStoredBindings(ValidationErrors errors, ValidationPath at, IReadOnlyList<DashboardWidget> widgets, IReadOnlyList<DashboardParameter> parameters, DashboardFacts facts)
        {
            for (int index = 0; index < widgets.Count; index++)
            {
                // A stored widget that is no sound report widget any longer has nothing to rebind.
                DashboardWidget widget = widgets[index];
                if (widget.Type is string key
                    && _types.Find(key) is { Subject: WidgetSubject.Report } type
                    && (widget.ReportId is null) != (widget.ReportKey is null)
                    && TryBindSettings(widget.SettingsJson, type, out object? settings))
                {
                    CodedReportDescriptor? coded = widget.ReportKey is string reportKey ? _coded.Find(reportKey) : null;
                    ValidationPath path = at.Property(WidgetsProperty).Index(index).Property(nameof(DashboardWidget.SettingsJson));
                    CheckReportBindings(errors, path, widget, widget, coded, (settings as ReportWidgetSettings)?.Bindings, parameters, facts);
                }
            }
        }

        /// <summary>
        ///     A report widget's bindings against its report's parameters, when the save may judge
        ///     them: a stored report the widget keeps or the saver reads directly, a coded report the
        ///     widget keeps or the saver may run. Any other report's parameters stay unread, so its
        ///     refusal is the reference's alone and says nothing of what the report declares.
        /// </summary>
        /// <param name="errors">The save's errors.</param>
        /// <param name="path">The settings' path.</param>
        /// <param name="widget">The widget.</param>
        /// <param name="kept">The stored widget of the same id; null for a new widget.</param>
        /// <param name="coded">The coded report the widget names; null for none or an unknown key.</param>
        /// <param name="bindings">The widget's bindings; null for none.</param>
        /// <param name="parameters">The dashboard's sound parameters.</param>
        /// <param name="facts">What the save loaded and the caller holds.</param>
        private static void CheckReportBindings(
            ValidationErrors errors,
            ValidationPath path,
            DashboardWidget widget,
            DashboardWidget? kept,
            CodedReportDescriptor? coded,
            IReadOnlyDictionary<string, WidgetBinding>? bindings,
            IReadOnlyList<DashboardParameter> parameters,
            DashboardFacts facts)
        {
            IReadOnlyList<BoundParameter>? declared = null;
            if (widget.ReportId is int reportId)
            {
                bool judged = kept?.ReportId == reportId || facts.Readable.Contains(reportId);
                if (judged && facts.Reports.TryGetValue(reportId, out Report? stored))
                {
                    declared = StoredParameters(stored, facts);
                }
            }
            else if (coded is not null && (string.Equals(kept?.ReportKey, widget.ReportKey, StringComparison.Ordinal) || facts.Holds(coded.Securable)))
            {
                declared = CodedParameters(coded, facts);
            }

            if (declared is not null)
            {
                CheckBindings(errors, path, bindings, declared, parameters);
            }
        }

        /// <summary>
        ///     Binds a widget's settings to its type's settings class, strictly, and validates their
        ///     annotations; a report widget's bindings each hold exactly one member, on the JSON.
        /// </summary>
        /// <param name="json">The settings; null for none.</param>
        /// <param name="type">The widget's type.</param>
        /// <param name="settings">The bound settings; null for none.</param>
        /// <returns>True when the settings bind.</returns>
        private static bool TryBindSettings(string? json, WidgetTypeDescriptor type, out object? settings)
        {
            settings = null;
            if (json is null)
            {
                return true;
            }

            // A type without settings takes none, and settings beyond the limit bind to nothing.
            if (type.SettingsType is not Type settingsType || Encoding.UTF8.GetByteCount(json) > MaxSettingsBytes)
            {
                return false;
            }

            try
            {
                using var document = JsonDocument.Parse(json);
                if (settingsType == typeof(ReportWidgetSettings) && !OneMemberEach(document.RootElement))
                {
                    return false;
                }

                settings = document.RootElement.Deserialize(settingsType, StrictOptions);
            }
            catch (JsonException)
            {
                return false;
            }
            catch (NotSupportedException)
            {
                return false;
            }

            // --- The settings' own annotations, every property ---
            return settings is not null && Validator.TryValidateObject(settings, new ValidationContext(settings), null, validateAllProperties: true);
        }

        /// <summary>
        ///     Whether each binding of a report widget's settings holds exactly one of its three
        ///     members, a null value counted as present, an unbound member only as true and a
        ///     parameter member only as a name, and no two bindings' keys differ only in case.
        /// </summary>
        /// <param name="root">The settings' root.</param>
        /// <returns>True when every binding is sound; a shape the record refuses is left to the binding.</returns>
        private static bool OneMemberEach(JsonElement root)
        {
            if (root.ValueKind != JsonValueKind.Object
                || !root.TryGetProperty("bindings", out JsonElement bindings)
                || bindings.ValueKind != JsonValueKind.Object)
            {
                return true;
            }

            // A report parameter's key is matched ignoring case, so two keys that differ only in case bind it twice.
            HashSet<string> keys = new(StringComparer.OrdinalIgnoreCase);
            foreach (JsonProperty binding in bindings.EnumerateObject())
            {
                if (binding.Value.ValueKind != JsonValueKind.Object || !keys.Add(binding.Name))
                {
                    return false;
                }

                string[] members = [.. binding.Value.EnumerateObject().Select(static member => member.Name)];
                if (members.Length != 1)
                {
                    return false;
                }

                // An unbound member is true, and a parameter member names one.
                JsonValueKind kind = binding.Value.GetProperty(members[0]).ValueKind;
                if ((members[0] == UnboundMember && kind != JsonValueKind.True) || (members[0] == ParameterMember && kind != JsonValueKind.String))
                {
                    return false;
                }
            }

            return true;
        }

        /// <summary>
        ///     A report widget's bindings: each names a report parameter and, through a dashboard
        ///     parameter, a known one of the same type and entity; each fixed value converts; and each
        ///     required report parameter without a default is bound to a value or fed by a required
        ///     dashboard parameter.
        /// </summary>
        /// <param name="errors">The save's errors.</param>
        /// <param name="path">The settings' path.</param>
        /// <param name="bindings">The widget's bindings; null for none.</param>
        /// <param name="declared">The report's parameters.</param>
        /// <param name="parameters">The dashboard's sound parameters.</param>
        private static void CheckBindings(
            ValidationErrors errors,
            ValidationPath path,
            IReadOnlyDictionary<string, WidgetBinding>? bindings,
            IReadOnlyList<BoundParameter> declared,
            IReadOnlyList<DashboardParameter> parameters)
        {
            // --- Each binding names a report parameter, and a dashboard parameter when it takes one ---
            Dictionary<string, WidgetBinding> explicitBindings = new(StringComparer.OrdinalIgnoreCase);
            foreach ((string key, WidgetBinding binding) in bindings ?? new Dictionary<string, WidgetBinding>())
            {
                if (!declared.Any(parameter => string.Equals(parameter.Key, key, StringComparison.OrdinalIgnoreCase)))
                {
                    errors.Add(path, DashboardValidationCodes.BindingUnknown, Arguments(("key", key)));
                }
                else if (binding.Parameter is string named && Find(parameters, named) is null)
                {
                    errors.Add(path, DashboardValidationCodes.BindingUnknown, Arguments(("parameter", named)));
                }

                _ = explicitBindings.TryAdd(key, binding);
            }

            // --- Each report parameter: what feeds it, its type, and a required one's source ---
            foreach (BoundParameter reportParameter in declared)
            {
                WidgetBinding? binding = explicitBindings.GetValueOrDefault(reportParameter.Key);
                DashboardParameter? feeding = binding switch
                {
                    null => Find(parameters, reportParameter.Key),
                    { Parameter: string named } => Find(parameters, named),
                    _ => null,
                };

                // A dashboard parameter that feeds it has its type, and its entity for an entity.
                if (feeding is not null && !SameType(feeding, reportParameter))
                {
                    errors.Add(path, DashboardValidationCodes.BindingTypeMismatch, Arguments(("key", reportParameter.Key)));
                }

                // A fixed value converts to its type; a fixed null omits it.
                bool fixedValue = binding is { Parameter: null, Unbound: not true };
                JsonElement? value = binding?.Value;
                bool nonNull = fixedValue && value is JsonElement element && element.ValueKind != JsonValueKind.Null;
                if (nonNull && !Converts(reportParameter, value!.Value))
                {
                    errors.Add(path, DashboardValidationCodes.BindingValueInvalid, Arguments(("key", reportParameter.Key)));
                }

                // A required parameter without a default needs a value or a required dashboard
                // parameter; one whose report refuses a sent null refuses a fixed null, default or not.
                bool unfed = !reportParameter.HasDefault && !nonNull && feeding is not { Required: true };
                bool nulled = fixedValue && !nonNull && reportParameter.RefusesNull;
                if (reportParameter.Required && (unfed || nulled))
                {
                    errors.Add(path, DashboardValidationCodes.WidgetParameterRequired, Arguments(("key", reportParameter.Key), ("label", reportParameter.Label)));
                }
            }
        }

        /// <summary>Whether a dashboard parameter has a report parameter's type, and for an entity its entity.</summary>
        /// <param name="feeding">The dashboard parameter.</param>
        /// <param name="reportParameter">The report parameter.</param>
        /// <returns>True when they match.</returns>
        private static bool SameType(DashboardParameter feeding, BoundParameter reportParameter)
        {
            return reportParameter.Type is null
                || (string.Equals(feeding.Type, reportParameter.Type, StringComparison.OrdinalIgnoreCase)
                    && ((feeding.Entity is null && reportParameter.Entity is null) || string.Equals(feeding.Entity, reportParameter.Entity, StringComparison.Ordinal)));
        }

        /// <summary>Whether a fixed value converts to a report parameter's type, as a run's argument does.</summary>
        /// <param name="reportParameter">The report parameter.</param>
        /// <param name="value">The value.</param>
        /// <returns>True when it converts; a parameter of an unknown type takes any value, which the run judges.</returns>
        private static bool Converts(BoundParameter reportParameter, JsonElement value)
        {
            return reportParameter.Type is null
                || ReportValidator.ParameterType(reportParameter.Type) is not (_, QueryexType type)
                || (QueryArgumentValues.TryConvert(type, value, urlText: true, out object? converted)
                    && (!reportParameter.Integer || converted is not decimal number || decimal.Truncate(number) == number));
        }

        /// <summary>A dashboard parameter by its key, ignoring case.</summary>
        /// <param name="parameters">The dashboard's parameters.</param>
        /// <param name="key">The key.</param>
        /// <returns>The parameter; null when none has the key.</returns>
        private static DashboardParameter? Find(IReadOnlyList<DashboardParameter> parameters, string key)
        {
            return parameters.FirstOrDefault(parameter => string.Equals(parameter.Key, key, StringComparison.OrdinalIgnoreCase));
        }

        /// <summary>A stored report's parameters, as its document declares them; none when the document no longer binds.</summary>
        /// <param name="report">The report.</param>
        /// <param name="facts">The facts, whose content slot labels the parameters.</param>
        /// <returns>The parameters.</returns>
        private static List<BoundParameter> StoredParameters(Report report, DashboardFacts facts)
        {
            return report.DefinitionJson is not string json || !ReportDocuments.TryParse(json, out ReportDocument? document, out _)
                ? []
                : [.. (document!.Parameters ?? [])
                .Where(static parameter => parameter?.Key is not null)
                .Select(parameter => new BoundParameter(
                    parameter.Key,
                    parameter.Type is string spelled && ReportValidator.ParameterType(spelled) is (string canonical, _) ? canonical : null,
                    Integer: false,
                    parameter.Entity,
                    parameter.Required == true,
                    HasDefault: !string.IsNullOrWhiteSpace(parameter.Default),
                    RefusesNull: true,
                    Label(parameter, facts)))];
        }

        /// <summary>A coded report's parameters, as its arguments record declares them.</summary>
        /// <param name="report">The report.</param>
        /// <param name="facts">The facts, which render a label key.</param>
        /// <returns>The parameters.</returns>
        private static List<BoundParameter> CodedParameters(CodedReportDescriptor report, DashboardFacts facts)
        {
            return [.. report.Parameters.Select(parameter => new BoundParameter(
                parameter.Key,
                parameter.Type,
                parameter.Integer,
                parameter.Entity,
                parameter.Required,
                parameter.HasDefault,
                RefusesNull: false,
                facts.Render(parameter.LabelKey) ?? parameter.Key))];
        }

        /// <summary>A stored report parameter's label in the content slot, its key's text, or its key.</summary>
        /// <param name="parameter">The parameter.</param>
        /// <param name="facts">The facts, which name the content slot and render a label key.</param>
        /// <returns>The label.</returns>
        private static string Label(ReportParameter parameter, DashboardFacts facts)
        {
            string? slotted = facts.ContentSlot switch
            {
                2 => parameter.Label2,
                3 => parameter.Label3,
                _ => null,
            };
            return slotted is { Length: > 0 } ? slotted
                : parameter.Label1 is { Length: > 0 } label ? label
                : parameter.LabelKey is string key ? facts.Render(key) ?? parameter.Key
                : parameter.Key;
        }

        /// <summary>A dashboard parameter as the report parameter rules read it: no default.</summary>
        /// <param name="parameter">The dashboard parameter.</param>
        /// <returns>The report parameter.</returns>
        private static ReportParameter AsReportParameter(DashboardParameter parameter)
        {
            return new ReportParameter(
                parameter.Key,
                parameter.Label1,
                parameter.Label2,
                parameter.Label3,
                parameter.LabelKey,
                parameter.Required,
                Default: null,
                parameter.Type,
                parameter.Entity,
                parameter.Display,
                parameter.Format);
        }

        /// <summary>The position of the parameter a report problem's pointer names, <c>/parameters/{position}</c> and below.</summary>
        /// <param name="pointer">The pointer.</param>
        /// <returns>The position; null when the pointer names no parameter.</returns>
        private static int? Position(string pointer)
        {
            const string Prefix = "/parameters/";
            if (!pointer.StartsWith(Prefix, StringComparison.Ordinal))
            {
                return null;
            }

            string rest = pointer[Prefix.Length..];
            int end = rest.IndexOf('/', StringComparison.Ordinal);
            return int.TryParse(end < 0 ? rest : rest[..end], NumberStyles.None, CultureInfo.InvariantCulture, out int position) ? position : null;
        }

        /// <summary>An error's arguments.</summary>
        /// <param name="pairs">The arguments' names and values.</param>
        /// <returns>The arguments.</returns>
        private static Dictionary<string, object?> Arguments(params (string Name, object? Value)[] pairs)
        {
            Dictionary<string, object?> arguments = new(StringComparer.Ordinal);
            foreach ((string name, object? value) in pairs)
            {
                arguments[name] = value;
            }

            return arguments;
        }

        /// <summary>A coded report key's grammar: lower-case words of letters and digits, the first starting with a letter, joined by single hyphens, at least two.</summary>
        /// <returns>The pattern.</returns>
        [GeneratedRegex(@"\A[a-z][a-z0-9]*(?:-[a-z0-9]+)+\z", RegexOptions.CultureInvariant)]
        private static partial Regex ReportKeyPattern();

        /// <summary>One parameter of a report a widget shows, as the bindings are judged against it.</summary>
        /// <param name="Key">The parameter's key.</param>
        /// <param name="Type">Its type's canonical name; null when its document states none it knows.</param>
        /// <param name="Integer">Whether a numeric value must be whole.</param>
        /// <param name="Entity">The entity whose key it holds; null for none.</param>
        /// <param name="Required">Whether a run needs a value.</param>
        /// <param name="HasDefault">Whether the report applies a default to an omitted value.</param>
        /// <param name="RefusesNull">
        ///     Whether a run refuses a null sent for it when it is required, default or not, as a stored
        ///     report's run does; a coded report's lets a member with a default be null.
        /// </param>
        /// <param name="Label">Its label, for a refusal's message.</param>
        private sealed record BoundParameter(string Key, string? Type, bool Integer, string? Entity, bool Required, bool HasDefault, bool RefusesNull, string Label);
    }

    /// <summary>What a dashboard's rules read beyond the payload: the stored reports its widgets show, and what the saver holds.</summary>
    /// <param name="Reports">The stored reports the payload's widgets show, by id, read without the saver's filter; a missing one is left to the reference check.</param>
    /// <param name="Readable">The ids of those reports the saver reads directly.</param>
    /// <param name="Holds">Whether the saver holds a securable, such as a coded report's.</param>
    /// <param name="Render">Renders a string resource key in the request's language; null when no resource has it.</param>
    /// <param name="ContentSlot">The request's content slot: 1, 2 or 3.</param>
    internal sealed record DashboardFacts(
        IReadOnlyDictionary<int, Report> Reports,
        IReadOnlySet<int> Readable,
        Func<SecurableRef, bool> Holds,
        Func<string, string?> Render,
        int ContentSlot);
}
