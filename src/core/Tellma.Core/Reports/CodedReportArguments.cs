// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Collections.Frozen;
using System.Globalization;
using System.Reflection;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Composition;
using Tellma.Core.Composition.Checks;

namespace Tellma.Core.Reports
{
    // Spec 0033 §11.1–§11.2: a coded report's parameters are the members of its positional
    // arguments record, in its primary constructor's order, since reflection's property order is not
    // guaranteed and the metadata emit is deterministic. A key is the member's name; the wire spells
    // it in camel case. A value-type member is nullable, null meaning omitted. The format members
    // are attribute constants read back as one ReportFormat; a display and a format then follow
    // §4.6 as a document's parameter's do, which the documents' validator judges.
    /// <summary>
    ///     Reads a coded report's parameters from its arguments record, and reports what keeps the
    ///     record from declaring them.
    /// </summary>
    internal static class CodedReportArguments
    {
        /// <summary>The parameter type and the integer hint of each supported member type, its nullable wrapper removed.</summary>
        private static readonly FrozenDictionary<Type, (string Type, bool Integer)> MemberTypes = new Dictionary<Type, (string Type, bool Integer)>
        {
            [typeof(int)] = ("Numeric", true),
            [typeof(long)] = ("Numeric", true),
            [typeof(decimal)] = ("Numeric", false),
            [typeof(string)] = ("String", false),
            [typeof(bool)] = ("Bool", false),
            [typeof(DateOnly)] = ("Date", false),
            [typeof(DateTime)] = ("DateTime", false),
            [typeof(DateTimeOffset)] = ("DateTimeOffset", false),
            [typeof(Guid)] = ("Guid", false),
        }.ToFrozenDictionary();

        /// <summary>
        ///     The parameters a record declares, in its primary constructor's order, with every problem
        ///     of its declaration.
        /// </summary>
        /// <param name="type">The arguments record.</param>
        /// <param name="report">The report's key, which the problems name.</param>
        /// <param name="titleKey">The report's title key, which a parameter's default label key starts with.</param>
        /// <param name="validator">The documents' validator, which judges each parameter's entity, display and format.</param>
        /// <param name="problems">Receives the problems.</param>
        /// <returns>The parameters the record declares well; empty when it is not a positional record.</returns>
        public static IReadOnlyList<CodedReportParameter> Read(
            Type type, string report, string titleKey, ReportValidator validator, List<CompositionProblem> problems)
        {
            ArgumentNullException.ThrowIfNull(type);
            ArgumentNullException.ThrowIfNull(validator);
            ArgumentNullException.ThrowIfNull(problems);
            string record = TypeDisplay.Qualified(type);

            // --- A concrete positional record: one public constructor besides the compiler's copy constructor ---
            ConstructorInfo[] constructors = [.. type.GetConstructors(BindingFlags.Public | BindingFlags.Instance)
                .Where(constructor => constructor.GetParameters() is not [ParameterInfo only] || only.ParameterType != type)];
            if (!IsRecord(type) || constructors is not [ConstructorInfo primary])
            {
                Report(
                    problems,
                    $"The coded report '{report}' takes the arguments {record}, which is not a concrete positional record with one primary constructor.",
                    "Declare the arguments as a positional record of nullable scalars: public sealed record ReportArguments(DateOnly? AsOf, int? Customer);");
                return [];
            }

            // --- Each member is a primary-constructor parameter of its name, never renamed on the wire ---
            ParameterInfo[] parameters = primary.GetParameters();
            Dictionary<string, PropertyInfo> members = new(StringComparer.Ordinal);
            foreach (PropertyInfo property in type.GetProperties(BindingFlags.Public | BindingFlags.Instance)
                .Where(static property => property.GetMethod is { IsPublic: true } && property.GetIndexParameters().Length == 0))
            {
                members[property.Name] = property;
                if (!parameters.Any(parameter => string.Equals(parameter.Name, property.Name, StringComparison.Ordinal) && parameter.ParameterType == property.PropertyType))
                {
                    Report(
                        problems,
                        $"The member '{property.Name}' of the arguments {record} of the coded report '{report}' has no primary-constructor parameter, so it is no parameter of the report.",
                        "Declare every member of the arguments record in its primary constructor, or move what is not a parameter out of the record.");
                }

                if (property.IsDefined(typeof(JsonPropertyNameAttribute), inherit: true))
                {
                    Report(
                        problems,
                        $"The member '{property.Name}' of the arguments {record} of the coded report '{report}' is renamed by [JsonPropertyName], so its wire name is not its key in camel case.",
                        "Remove [JsonPropertyName]: a parameter's key is the member's name, and its wire name is that name in camel case.");
                }
            }

            // --- The parameters, in the primary constructor's order ---
            List<CodedReportParameter> declared = [];
            List<ReportParameter> judged = [];
            HashSet<string> keys = new(StringComparer.OrdinalIgnoreCase);
            foreach (ParameterInfo parameter in parameters)
            {
                if (parameter.Name is not string name || !members.TryGetValue(name, out PropertyInfo? member) || member.PropertyType != parameter.ParameterType)
                {
                    Report(
                        problems,
                        $"The primary-constructor parameter '{parameter.Name}' of the arguments {record} of the coded report '{report}' is not a member of the record.",
                        "Declare the arguments as a positional record, whose every constructor parameter is a member of the same name and type.");
                    continue;
                }

                if (Parameter(member, record, report, titleKey, keys, problems) is (CodedReportParameter read, ReportParameter document))
                {
                    declared.Add(read);
                    judged.Add(document);
                }
            }

            // --- At most as many parameters as a document declares ---
            if (parameters.Length > ReportValidator.MaxParameters)
            {
                Report(
                    problems,
                    $"The arguments {record} of the coded report '{report}' declare {parameters.Length} parameters, more than the {ReportValidator.MaxParameters} a report takes.",
                    $"Keep the arguments record to at most {ReportValidator.MaxParameters} members.");
            }

            // --- Each entity, display and format, judged as a document's parameter is; the count is
            // reported above, so the validator's own refusal of it is not reported twice ---
            foreach (ReportProblem problem in validator.CheckDeclaredParameters(judged)
                .Where(static problem => !(problem.Code == ReportValidationCodes.TermCount && problem.Pointer == "/parameters")))
            {
                ReportProblems(problem, declared, report, problems);
            }

            return declared;
        }

        /// <summary>One member's parameter: its type, its key, its attribute's members and its default label key.</summary>
        /// <param name="member">The member.</param>
        /// <param name="record">The record's name, which the problems name.</param>
        /// <param name="report">The report's key, which the problems name.</param>
        /// <param name="titleKey">The report's title key.</param>
        /// <param name="keys">The keys read so far, compared ignoring case.</param>
        /// <param name="problems">Receives the problems.</param>
        /// <returns>The parameter and its document form, for the validator; null when the member declares none well.</returns>
        private static (CodedReportParameter Parameter, ReportParameter Document)? Parameter(
            PropertyInfo member, string record, string report, string titleKey, HashSet<string> keys, List<CompositionProblem> problems)
        {
            string key = member.Name;
            string described = $"The parameter '{key}' of the arguments {record} of the coded report '{report}'";
            bool valid = true;

            // --- The type: a supported scalar, a value type nullable so that null means omitted ---
            Type type = member.PropertyType;
            Type? underlying = Nullable.GetUnderlyingType(type);
            (string Type, bool Integer) mapped = default;
            if (type.IsValueType && underlying is null)
            {
                valid = false;
                Report(problems, $"{described} is of the type {TypeDisplay.Short(type)}, which cannot be omitted.", $"Declare it nullable, {TypeDisplay.Short(type)}?, so that null means omitted.");
            }
            else if (!MemberTypes.TryGetValue(underlying ?? type, out mapped))
            {
                valid = false;
                Report(
                    problems,
                    $"{described} is of the type {TypeDisplay.Short(type)}, which no report parameter type holds.",
                    "Declare it as one of int?, long?, decimal?, string, bool?, DateOnly?, DateTime?, DateTimeOffset? and Guid?.");
            }

            // --- The key: the grammar, then unique ignoring case ---
            if (!ReportValidator.ParameterKey().IsMatch(key))
            {
                valid = false;
                Report(problems, $"{described} has a key that is not a letter followed by up to 63 letters, digits and underscores.", "Rename the member with ASCII letters, digits and underscores, starting with a letter.");
            }
            else if (!keys.Add(key))
            {
                valid = false;
                Report(problems, $"{described} has a key that differs from another parameter's only in case.", "Rename one of the two members, so the keys differ ignoring case.");
            }

            // --- The attribute's members: the entity on a numeric member, the spelled display and date style, the paired choices ---
            ReportParameterAttribute? attribute = member.GetCustomAttribute<ReportParameterAttribute>(inherit: true);
            string? entity = attribute?.Entity;
            if (entity is not null && mapped.Type is string typed && typed != "Numeric")
            {
                valid = false;
                Report(problems, $"{described} names the entity '{entity}' but is not numeric, so it holds no entity's key.", "Remove Entity, or declare the member as the entity's key: int? or long?.");
            }

            ReportDisplay? display = null;
            if (attribute?.Display is string spelled && !TryParse(spelled, out display))
            {
                valid = false;
                Report(problems, $"{described} names the display '{spelled}', which is no report display.", "Name a display as a report document spells it, such as 'integer' or 'date', or remove Display.");
            }

            ReportDateStyle? dateStyle = null;
            if (attribute?.DateStyle is string style && !TryParse(style, out dateStyle))
            {
                valid = false;
                Report(problems, $"{described} names the date style '{style}', which is no report date style.", "Name 'numeric', 'medium' or 'long', or remove DateStyle.");
            }

            // One array without the other compares a length with none.
            if (attribute?.ChoiceValues?.Length != attribute?.ChoiceLabelKeys?.Length)
            {
                valid = false;
                Report(problems, $"{described} lists choice values and choice label keys that are not parallel.", "Give ChoiceValues and ChoiceLabelKeys together, one label key per value.");
            }

            if (!valid || mapped.Type is null)
            {
                return null;
            }

            // --- The parameter, and its form in a document for the validator ---
            bool required = attribute?.Required ?? false;
            bool hasDefault = attribute?.HasDefault ?? false;
            string labelKey = attribute?.LabelKey ?? $"{titleKey}_{key}";
            ReportFormat? format = Format(attribute, mapped.Type, dateStyle);
            return (
                new CodedReportParameter(key, mapped.Type, mapped.Integer, entity, required, hasDefault, labelKey, display, format),
                new ReportParameter(key, null, null, null, labelKey, required, Default: null, mapped.Type, entity, display, format));
        }

        /// <summary>The format the attribute's constants state: decimals −1 and an unset grouping state none.</summary>
        /// <param name="attribute">The attribute; null for a member without one.</param>
        /// <param name="type">The parameter's type, which a choice's value is written for.</param>
        /// <param name="dateStyle">The date style, already read.</param>
        /// <returns>The format; null when the attribute states no member of one.</returns>
        private static ReportFormat? Format(ReportParameterAttribute? attribute, string type, ReportDateStyle? dateStyle)
        {
            if (attribute is null)
            {
                return null;
            }

            int? decimals = attribute.Decimals == -1 ? null : attribute.Decimals;
            bool? grouping = attribute.Grouping switch
            {
                ReportGrouping.On => true,
                ReportGrouping.Off => false,
                ReportGrouping.Unset => null,
                _ => null,
            };

            // A choice's value is written as the document writes it: a Boolean parameter's as a
            // JSON Boolean, any other's as its text, which a numeric parameter reads as a decimal.
            ReportChoice[]? choices = attribute.ChoiceValues is string[] values && attribute.ChoiceLabelKeys is string[] labels
                ? [.. values.Zip(labels, (value, label) => new ReportChoice(Value(value, type), null, null, null, label))]
                : null;
            return decimals is null && grouping is null && dateStyle is null && attribute.Calendar is null && attribute.Enum is null && choices is null
                ? null
                : new ReportFormat(decimals, grouping, dateStyle, attribute.Calendar, attribute.Enum, choices);
        }

        /// <summary>A choice's value as JSON: a Boolean for a Boolean parameter's <c>true</c> or <c>false</c>, else the text.</summary>
        /// <param name="value">The value as the attribute spells it.</param>
        /// <param name="type">The parameter's type.</param>
        /// <returns>The value.</returns>
        private static JsonElement Value(string value, string type)
        {
            return type == "Bool" && bool.TryParse(value, out bool flag)
                ? JsonSerializer.SerializeToElement(flag, TellmaJson.Options)
                : JsonSerializer.SerializeToElement(value, TellmaJson.Options);
        }

        /// <summary>An enum value by its wire spelling, as a report document spells it.</summary>
        /// <typeparam name="TEnum">The enum.</typeparam>
        /// <param name="spelled">The spelling.</param>
        /// <param name="value">The value; null when the spelling names none.</param>
        /// <returns>True when the spelling names a value.</returns>
        private static bool TryParse<TEnum>(string spelled, out TEnum? value)
            where TEnum : struct, Enum
        {
            try
            {
                value = JsonSerializer.Deserialize<TEnum>(JsonSerializer.Serialize(spelled, TellmaJson.Options), TellmaJson.Options);
                return true;
            }
            catch (JsonException)
            {
                value = null;
                return false;
            }
        }

        /// <summary>A validator's problem as the startup check reports it, naming the parameter it is about.</summary>
        /// <param name="problem">The problem, at <c>/parameters/{index}</c> or below it.</param>
        /// <param name="declared">The parameters judged, in the validator's order.</param>
        /// <param name="report">The report's key.</param>
        /// <param name="problems">Receives the problem.</param>
        private static void ReportProblems(ReportProblem problem, List<CodedReportParameter> declared, string report, List<CompositionProblem> problems)
        {
            // --- The parameter the pointer names, and the member of it at fault ---
            const string Prefix = "/parameters/";
            string rest = problem.Pointer.StartsWith(Prefix, StringComparison.Ordinal) ? problem.Pointer[Prefix.Length..] : problem.Pointer;
            int slash = rest.IndexOf('/', StringComparison.Ordinal);
            string? key = int.TryParse(slash < 0 ? rest : rest[..slash], NumberStyles.None, CultureInfo.InvariantCulture, out int index) && index < declared.Count
                ? declared[index].Key
                : null;
            string at = slash < 0 ? string.Empty : rest[(slash + 1)..].Replace('/', '.');
            string described = key is null ? $"A parameter of the coded report '{report}'" : $"The parameter '{key}' of the coded report '{report}'";

            // --- An entity no picker can read; else a display or a format the rules refuse ---
            if (problem.Code == ReportValidationCodes.ParameterEntityInvalid)
            {
                Report(
                    problems,
                    $"{described} names the entity '{problem.Arguments.GetValueOrDefault("entity")}', which is not a top-level entity whose stack serves queries.",
                    "Name a queryable top-level entity, such as 'acme.Customer', or remove Entity.");
                return;
            }

            StringBuilder arguments = new();
            foreach ((string name, object? value) in problem.Arguments.Where(static argument => argument.Key != "pointer" && argument.Value is not null))
            {
                _ = arguments.Append(arguments.Length == 0 ? " (" : ", ").Append(name).Append(": ").Append(value);
            }

            if (arguments.Length > 0)
            {
                _ = arguments.Append(')');
            }

            Report(
                problems,
                $"{described} has a display or format the report rules refuse: {problem.Code}{(at.Length == 0 ? string.Empty : $" at '{at}'")}{arguments}.",
                "Choose a display and a format that suit the parameter's type, as a report document's parameter of that type takes them; an entity's picker takes none.");
        }

        /// <summary>Whether a type is a concrete record: the compiler's record shape, closed and not abstract.</summary>
        /// <param name="type">The type.</param>
        /// <returns>True when it is.</returns>
        private static bool IsRecord(Type type)
        {
            // The compiler gives every record class and record struct a PrintMembers(StringBuilder).
            return !type.IsAbstract
                && !type.ContainsGenericParameters
                && type.GetMethod("PrintMembers", BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public, [typeof(StringBuilder)]) is not null;
        }

        /// <summary>Adds a coded-report problem.</summary>
        /// <param name="problems">Receives it.</param>
        /// <param name="problem">What is wrong.</param>
        /// <param name="fix">The remedy.</param>
        private static void Report(List<CompositionProblem> problems, string problem, string fix)
        {
            problems.Add(new CompositionProblem(CoreCheckNames.CodedReports, problem, fix));
        }
    }
}
