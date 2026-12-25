// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using System.Runtime.CompilerServices;
using System.Text.Json;
using Tellma.Core.Abstractions.Calendars;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Data;
using Tellma.Core.Localization;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    // Spec 0033 §12.2: one column per term, an image's left out; a navigation shows its display name
    // (IDisplayNames.Render), a text term its active slot, a file its file name, an enum its label in
    // the content slot. Every other value keeps its type, so a writer encodes it by its display. A
    // header is the label in the content slot, else the label key's text, else the slash label of
    // spec 0019 §3.3, else the expression. A summary's totals row, which the last page carries, ends
    // the sheet with "Total" in its first column that has no total. The layout renders in the flow's
    // localization: a background export's job enters the request's before it runs.
    /// <summary>Lays a report's results out as one sheet. Scoped.</summary>
    /// <param name="accessor">The request's context: the tenant's settings and the localization outside a job.</param>
    /// <param name="displayNames">Renders a navigation's display name.</param>
    /// <param name="labels">The model's labels: navigations, properties, enum values and value sets.</param>
    /// <param name="metadata">The model, whose paths a slash label walks.</param>
    /// <param name="texts">Renders a label key's text.</param>
    /// <param name="enums">The C# enums an enum display names.</param>
    /// <param name="valueSets">The value sets an enum display names.</param>
    /// <param name="calendars">The registered calendars, which a column's format names.</param>
    internal sealed partial class ReportLayout(
        IRequestContextAccessor accessor,
        IDisplayNames displayNames,
        ILabelProvider labels,
        IEntityMetadataProvider metadata,
        ResourceTexts texts,
        NamedEnums enums,
        IValueSetRegistry valueSets,
        ICalendarRegistry calendars) : IReportLayout
    {
        /// <summary>The resource key of a total's caption.</summary>
        public const string TotalKey = "Core_Report_ExportTotal";

        /// <summary>The resource key of the (None) member's caption.</summary>
        public const string NoneKey = "Core_Report_ExportNone";

        /// <summary>The resource key of a phantom member's caption, over its parent's.</summary>
        public const string DirectKey = "Core_Report_ExportDirect";

        /// <summary>The separator of a slash label's parts, and of a pivot's row dimensions in its corner.</summary>
        private const string Slash = " / ";

        /// <summary>The request's context.</summary>
        private readonly IRequestContextAccessor _accessor = accessor ?? throw new ArgumentNullException(nameof(accessor));

        /// <summary>The display-name renderer.</summary>
        private readonly IDisplayNames _displayNames = displayNames ?? throw new ArgumentNullException(nameof(displayNames));

        /// <summary>The model's labels.</summary>
        private readonly ILabelProvider _labels = labels ?? throw new ArgumentNullException(nameof(labels));

        /// <summary>The model.</summary>
        private readonly IEntityMetadataProvider _metadata = metadata ?? throw new ArgumentNullException(nameof(metadata));

        /// <summary>The resource texts.</summary>
        private readonly ResourceTexts _texts = texts ?? throw new ArgumentNullException(nameof(texts));

        /// <summary>The C# enums.</summary>
        private readonly NamedEnums _enums = enums ?? throw new ArgumentNullException(nameof(enums));

        /// <summary>The value sets.</summary>
        private readonly IValueSetRegistry _valueSets = valueSets ?? throw new ArgumentNullException(nameof(valueSets));

        /// <summary>The registered calendars.</summary>
        private readonly ICalendarRegistry _calendars = calendars ?? throw new ArgumentNullException(nameof(calendars));

        /// <summary>The localization the cells render in: the flow's scope, else the request's.</summary>
        public ReportCulture Culture
        {
            get
            {
                LocalizationContext localization = ReportLocalization.Of(_accessor.Current);
                return new ReportCulture(localization.Culture, localization.Calendar, localization.TimeZone, localization.ContentLanguageIndex);
            }
        }

        /// <inheritdoc />
        public ReportSheet Plan(ReportResult first, ReportSheetShape shape)
        {
            ArgumentNullException.ThrowIfNull(first);
            ReportCulture culture = Culture;
            string title = string.IsNullOrWhiteSpace(first.Title) ? first.Root ?? string.Empty : first.Title;
            if (first.Cube is ReportCube cube)
            {
                return shape == ReportSheetShape.Compact ? CompactPlan(first, cube, title, culture).Sheet : FlatPlan(first, cube, title, culture).Sheet;
            }

            // --- A list, a summary or a chart: one flat table in both shapes ---
            ReportSheetColumn[] columns = [.. TableColumns(first, culture).Select(static column => column.Sheet)];
            return new ReportSheet(title, [[.. columns.Select(static column => column.Header)]], columns, FrozenColumns: 0);
        }

        /// <inheritdoc />
        public IAsyncEnumerable<ReportSheetRow> Rows(ReportSheet sheet, IAsyncEnumerable<ReportResult> pages)
        {
            ArgumentNullException.ThrowIfNull(sheet);
            ArgumentNullException.ThrowIfNull(pages);
            return RowsAsync(sheet, pages, Culture);
        }

        /// <summary>The rows of every page, in order.</summary>
        /// <param name="sheet">The sheet.</param>
        /// <param name="pages">The pages.</param>
        /// <param name="culture">The localization.</param>
        /// <param name="cancellationToken">Stops the enumeration.</param>
        /// <returns>The rows.</returns>
        private async IAsyncEnumerable<ReportSheetRow> RowsAsync(
            ReportSheet sheet,
            IAsyncEnumerable<ReportResult> pages,
            ReportCulture culture,
            [EnumeratorCancellation] CancellationToken cancellationToken = default)
        {
            await foreach (ReportResult page in pages.WithCancellation(cancellationToken).ConfigureAwait(false))
            {
                // A compact pivot freezes its row-header column; a flat one freezes none.
                IEnumerable<ReportSheetRow> rows = page.Cube is ReportCube cube
                    ? sheet.FrozenColumns == 0 ? FlatRows(page, cube, culture) : CompactRows(page, cube, culture)
                    : TableRows(page, culture);
                foreach (ReportSheetRow row in rows)
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    yield return row;
                }
            }
        }

        // --- Lists, summaries and charts ---

        /// <summary>The sheet's columns of a table: one per column of the result but an image's, each with how it reads its cell.</summary>
        /// <param name="result">The result.</param>
        /// <param name="culture">The localization.</param>
        /// <returns>The columns.</returns>
        private List<TableColumn> TableColumns(ReportResult result, ReportCulture culture)
        {
            ReportTable table = result.Table ?? throw new InvalidOperationException($"The {result.Kind} result has no table.");
            List<TableColumn> columns = [];
            for (int index = 0; index < result.Columns.Count; index++)
            {
                ReportColumn column = result.Columns[index];
                IReadOnlyList<int> ordinals = table.ColumnOrdinals[index];
                if (column.Kind == ReportColumnKind.Image)
                {
                    continue;
                }

                string header = Header(column, result.Root, culture);
                columns.Add(column.Kind switch
                {
                    // A navigation's display name, read from its id and display-name columns; no id, no name.
                    ReportColumnKind.Navigation => new TableColumn(
                        Text(header, column),
                        (rows, row) => rows.IsNull(ordinals[0], row) || column.Entity is not string entity
                            ? null
                            : _displayNames.Render(entity, [.. ordinals.Select(ordinal => ReportValues.Box(rows, ordinal, row))], culture.Slot, culture.Culture, culture.Calendar)),

                    // A text's active slot, else its first, else any with a value.
                    ReportColumnKind.Text => new TableColumn(
                        Text(header, column),
                        (rows, row) => Twin([.. ordinals.Select(ordinal => ReportValues.Box(rows, ordinal, row) as string)], culture.Slot)),

                    // A file's name, its last column.
                    ReportColumnKind.File => new TableColumn(Text(header, column), (rows, row) => ReportValues.Box(rows, ordinals[^1], row) as string),

                    // A value: as read, an enum's as its label.
                    ReportColumnKind.Value or ReportColumnKind.Expression or ReportColumnKind.Image or _ => new TableColumn(
                        Sheet(header, column),
                        (rows, row) => Value(ReportValues.Box(rows, ordinals[0], row), column.Display, column.Format, culture)),
                });
            }

            return columns;
        }

        /// <summary>A table's rows: each page's, then the totals the last page carries.</summary>
        /// <param name="page">The page.</param>
        /// <param name="culture">The localization.</param>
        /// <returns>The rows.</returns>
        private IEnumerable<ReportSheetRow> TableRows(ReportResult page, ReportCulture culture)
        {
            ReportTable table = page.Table ?? throw new InvalidOperationException($"The {page.Kind} result has no table.");
            List<TableColumn> columns = TableColumns(page, culture);
            for (int row = 0; row < table.Rows.RowCount; row++)
            {
                object?[] cells = new object?[columns.Count];
                for (int index = 0; index < columns.Count; index++)
                {
                    cells[index] = columns[index].Read(table.Rows, row);
                }

                yield return new ReportSheetRow(cells, ReportRowKind.Normal, Depth: 0);
            }

            // --- The totals: each measure's in its column, "Total" in the first column without one ---
            if (table.Totals is QueryRowSet totals && totals.RowCount > 0)
            {
                object?[] cells = new object?[columns.Count];
                for (int index = 0; index < columns.Count; index++)
                {
                    cells[index] = columns[index].Read(totals, 0);
                }

                int label = Array.FindIndex(cells, static cell => cell is null);
                if (label >= 0)
                {
                    cells[label] = Caption(TotalKey, "Total");
                }

                yield return new ReportSheetRow(cells, ReportRowKind.Total, Depth: 0);
            }
        }

        // --- Headers ---

        /// <summary>
        ///     A column's header: its label in the content slot, else its label key's text, else its
        ///     path's slash label, else its expression.
        /// </summary>
        /// <param name="column">The column.</param>
        /// <param name="root">The report's root entity; null for a coded table.</param>
        /// <param name="culture">The localization.</param>
        /// <returns>The header.</returns>
        public string Header(ReportColumn column, string? root, ReportCulture culture)
        {
            ArgumentNullException.ThrowIfNull(column);
            ArgumentNullException.ThrowIfNull(culture);
            string? label = culture.Slot switch
            {
                2 => column.Label2,
                3 => column.Label3,
                _ => null,
            };
            label = !string.IsNullOrWhiteSpace(label) ? label : column.Label1;
            return !string.IsNullOrWhiteSpace(label) ? label
                : column.LabelKey is string key ? _texts.Render(key) ?? key
                : column.Path is string path ? SlashLabel(root, path)
                : column.Expression ?? string.Empty;
        }

        /// <summary>
        ///     A path's slash label: the label of each navigation it walks, then the label of its last
        ///     member, joined by slashes; the segments themselves where the model does not know them.
        /// </summary>
        /// <param name="root">The entity the path starts at.</param>
        /// <param name="path">The path, its segments joined by dots.</param>
        /// <returns>The label.</returns>
        private string SlashLabel(string? root, string path)
        {
            string[] segments = path.Split('.');
            EntityMetadata? owner = Root(root);
            List<string> parts = [];
            for (int index = 0; index < segments.Length; index++)
            {
                string segment = segments[index];
                if (owner is null)
                {
                    parts.Add(segment);
                    continue;
                }

                // --- A navigation: its label, then on to its target ---
                if (NavigationOf(owner, segment) is ReferenceMetadata reference)
                {
                    parts.Add(_labels.NavigationLabel(owner.ClrType, reference.Navigation));
                    owner = reference.Target;
                    continue;
                }

                // --- A multilingual group, which no property need be named after, or a property; a twin's label is its group's ---
                string? member = GroupOf(owner, segment)?.Name
                    ?? owner.Properties.FirstOrDefault(candidate => string.Equals(candidate.Name, segment, StringComparison.OrdinalIgnoreCase))?.Name;
                parts.Add(member is null ? segment : _labels.PropertyLabel(owner.ClrType, member));
                owner = null;
            }

            return string.Join(Slash, parts);
        }

        /// <summary>The multilingual group a path ends with.</summary>
        /// <param name="root">The entity the path starts at; null for a coded table.</param>
        /// <param name="path">The path, its segments joined by dots; null for an expression.</param>
        /// <returns>The group; null when the path does not end with one.</returns>
        private MultilingualGroup? GroupAt(string? root, string? path)
        {
            if (path is null)
            {
                return null;
            }

            string[] segments = path.Split('.');
            EntityMetadata? owner = Root(root);
            foreach (string segment in segments[..^1])
            {
                owner = owner is null ? null : NavigationOf(owner, segment)?.Target ?? SiblingOf(owner, segment);
            }

            return owner is null ? null : GroupOf(owner, segments[^1]);
        }

        /// <summary>The entity a report's paths start at.</summary>
        /// <param name="root">The entity's name; null for a coded table.</param>
        /// <returns>The entity; null for none.</returns>
        private EntityMetadata? Root(string? root)
        {
            return root is null ? null : _metadata.All.FirstOrDefault(entity => string.Equals(entity.Name, root, StringComparison.Ordinal));
        }

        /// <summary>A reference of an entity by its navigation, ignoring case.</summary>
        /// <param name="owner">The entity.</param>
        /// <param name="segment">The navigation's name.</param>
        /// <returns>The reference; null for none.</returns>
        private static ReferenceMetadata? NavigationOf(EntityMetadata owner, string segment)
        {
            return owner.References.FirstOrDefault(reference => string.Equals(reference.Navigation, segment, StringComparison.OrdinalIgnoreCase));
        }

        /// <summary>The entity that shares an entity's key under a navigation's name, which the query language walks as it does a reference.</summary>
        /// <param name="owner">The entity.</param>
        /// <param name="segment">The navigation's name.</param>
        /// <returns>The sibling; null for none.</returns>
        private EntityMetadata? SiblingOf(EntityMetadata owner, string segment)
        {
            return _metadata.All.FirstOrDefault(entity => EntityShapes.GetAttribute<SiblingAttribute>(entity.ClrType) is SiblingAttribute sibling
                && sibling.Owner == owner.ClrType
                && string.Equals(sibling.Navigation, segment, StringComparison.OrdinalIgnoreCase));
        }

        /// <summary>A multilingual group of an entity by its name, ignoring case.</summary>
        /// <param name="owner">The entity.</param>
        /// <param name="segment">The group's name.</param>
        /// <returns>The group; null for none.</returns>
        private static MultilingualGroup? GroupOf(EntityMetadata owner, string segment)
        {
            return owner.MultilingualGroups.FirstOrDefault(group => string.Equals(group.Name, segment, StringComparison.OrdinalIgnoreCase));
        }

        // --- Values ---

        /// <summary>A sheet column of the values of a result's column.</summary>
        /// <param name="header">The header.</param>
        /// <param name="column">The result's column.</param>
        /// <returns>The sheet column.</returns>
        private static ReportSheetColumn Sheet(string header, ReportColumn column)
        {
            return column.Display == ReportDisplay.Enum
                ? new ReportSheetColumn(header, column.Path, QueryexType.QxString, Scale: null, column.Display, column.Format, column.Role)
                : new ReportSheetColumn(header, column.Path, column.Type, column.Scale, column.Display, column.Format, column.Role);
        }

        /// <summary>A sheet column of text the layout renders from a result's column.</summary>
        /// <param name="header">The header.</param>
        /// <param name="column">The result's column.</param>
        /// <returns>The sheet column.</returns>
        private static ReportSheetColumn Text(string header, ReportColumn column)
        {
            return new ReportSheetColumn(header, column.Path, QueryexType.QxString, Scale: null, Display: null, Format: null, column.Role);
        }

        /// <summary>A value as a cell holds it: as read, an enum's as its label.</summary>
        /// <param name="value">The value.</param>
        /// <param name="display">The column's display.</param>
        /// <param name="format">The column's format.</param>
        /// <param name="culture">The localization.</param>
        /// <returns>The cell.</returns>
        private object? Value(object? value, ReportDisplay? display, ReportFormat? format, ReportCulture culture)
        {
            return value is not null && display == ReportDisplay.Enum ? EnumLabel(value, format, culture) : value;
        }

        /// <summary>A text's value in a slot: the slot's twin when it has text, else the first's, else any with a value.</summary>
        /// <param name="twins">The twins, in slot order.</param>
        /// <param name="slot">The content slot.</param>
        /// <returns>The text; null when no twin has a value.</returns>
        private static string? Twin(string?[] twins, int slot)
        {
            return slot - 1 < twins.Length && !string.IsNullOrEmpty(twins[slot - 1]) ? twins[slot - 1]
                : twins.Length > 0 && !string.IsNullOrEmpty(twins[0]) ? twins[0]
                : twins.FirstOrDefault(static twin => twin is not null);
        }

        /// <summary>
        ///     An enum display's label of a value: its choice's in the content slot, else its C# enum
        ///     member's or its value set's, else the value itself.
        /// </summary>
        /// <param name="value">The value.</param>
        /// <param name="format">The column's format.</param>
        /// <param name="culture">The localization.</param>
        /// <returns>The label.</returns>
        private string EnumLabel(object value, ReportFormat? format, ReportCulture culture)
        {
            string plain = Convert.ToString(value, CultureInfo.InvariantCulture) ?? string.Empty;

            // --- A choice the format states ---
            if (format?.Choices is IReadOnlyList<ReportChoice> choices)
            {
                ReportChoice? choice = choices.FirstOrDefault(candidate => Matches(candidate.Value, value, plain));
                if (choice is null)
                {
                    return plain;
                }

                string? label = culture.Slot switch
                {
                    2 => choice.Label2,
                    3 => choice.Label3,
                    _ => null,
                };
                label = !string.IsNullOrWhiteSpace(label) ? label : choice.Label1;
                return !string.IsNullOrWhiteSpace(label) ? label
                    : choice.LabelKey is string key ? _texts.Render(key) ?? plain
                    : plain;
            }

            // --- A C# enum: the member whose wire name, name or number the value is ---
            if (format?.Enum is string name)
            {
                if (_enums.All.FirstOrDefault(candidate => string.Equals(candidate.Name, name, StringComparison.Ordinal)) is NamedEnum named)
                {
                    string? member = named.Members().FirstOrDefault(candidate =>
                        string.Equals(candidate.Wire, plain, StringComparison.OrdinalIgnoreCase)
                        || string.Equals(candidate.Name, plain, StringComparison.OrdinalIgnoreCase)).Name;
                    if (member is null && ReportValues.WholeOf(value) is int number && Enum.IsDefined(named.Type, Enum.ToObject(named.Type, number)))
                    {
                        member = Enum.GetName(named.Type, Enum.ToObject(named.Type, number));
                    }

                    return member is null ? plain : _labels.EnumValueLabel(named.Type, member);
                }

                // --- A value set: its label of the value, the value itself when it lacks one ---
                if (_valueSets.Find(name) is ValueSetDescriptor set)
                {
                    return _labels.ValueLabel(set.Name, plain);
                }
            }

            return plain;
        }

        /// <summary>Whether a choice's value is a cell's value: by number, by Boolean, else by text ignoring case.</summary>
        /// <param name="choice">The choice's value.</param>
        /// <param name="value">The value.</param>
        /// <param name="plain">The value's invariant text.</param>
        /// <returns>Whether they match.</returns>
        private static bool Matches(JsonElement choice, object value, string plain)
        {
            return choice.ValueKind switch
            {
                JsonValueKind.Number => ReportValues.Numeric(value) is decimal number && choice.TryGetDecimal(out decimal stated) && number == stated,
                JsonValueKind.True or JsonValueKind.False => value is bool flag && flag == choice.GetBoolean(),
                JsonValueKind.String => string.Equals(choice.GetString(), plain, StringComparison.OrdinalIgnoreCase),
                JsonValueKind.Undefined or JsonValueKind.Object or JsonValueKind.Array or JsonValueKind.Null => false,
                _ => false,
            };
        }

        /// <summary>A caption the layout writes: its resource's text, else the English one.</summary>
        /// <param name="key">The resource key.</param>
        /// <param name="english">The English text.</param>
        /// <param name="arguments">The text's arguments; null for none.</param>
        /// <returns>The caption.</returns>
        private string Caption(string key, string english, IReadOnlyDictionary<string, object?>? arguments = null)
        {
            return _texts.Render(key, arguments) ?? english;
        }

        /// <summary>One column of a table: the sheet's, and how it reads its cell from a row.</summary>
        /// <param name="Sheet">The sheet's column.</param>
        /// <param name="Read">Reads the cell from a row of the rows given.</param>
        private sealed record TableColumn(ReportSheetColumn Sheet, Func<QueryRowSet, int, object?> Read);
    }
}
