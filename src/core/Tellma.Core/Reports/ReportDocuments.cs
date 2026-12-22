// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Collections.Frozen;
using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization.Metadata;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Reports;

namespace Tellma.Core.Reports
{
    // Spec 0033 §3.1: the document binds strictly into its records under the platform's JSON
    // options: an unknown member, a reserved one, a required one left out or a value of the wrong
    // shape is a binding failure, which names the member by its RFC 6901 pointer and is reported
    // under the rule that owns the member (§3.4): an unknown display is Report.DisplayIncompatible,
    // a reserved chart type Report.ChartTypeUnsupported, a list's having Report.HavingNotAllowed,
    // anything else Report.UnknownMember. A document over 256 KB and a format version other than
    // 1 are refused before binding (§3.4 rule 12). Spec 0033 §2.1: a stored report's
    // QueryexVersion follows its expressions (the filter, each having, each term's expr, each
    // order expression and each parameter default); paths and drill columns are column keys, not
    // expressions.
    /// <summary>Binds stored reports' definition documents and reads their query language expressions.</summary>
    internal static class ReportDocuments
    {
        /// <summary>The most bytes a document's UTF-8 text may take: 256 KB.</summary>
        public const int MaxSize = 256 * 1024;

        /// <summary>The format version this platform reads and writes: 2, whose labels are numbered by language (<c>label1</c>).</summary>
        public const int FormatVersion = 2;

        /// <summary>The chart types reserved for later renderers, refused at save.</summary>
        private static readonly FrozenSet<string> ReservedChartTypes = FrozenSet.Create(StringComparer.OrdinalIgnoreCase, "heatmap", "treemap", "gauge");

        /// <summary>Binds a document strictly.</summary>
        /// <param name="json">The document's JSON.</param>
        /// <param name="document">The bound document; null when binding failed.</param>
        /// <param name="problem">Why the document did not bind; null on success.</param>
        /// <returns>True when the document bound.</returns>
        public static bool TryParse(string json, out ReportDocument? document, out ReportProblem? problem)
        {
            ArgumentNullException.ThrowIfNull(json);
            document = null;

            // --- The size, before anything is read ---
            int size = Encoding.UTF8.GetByteCount(json);
            if (size > MaxSize)
            {
                problem = ReportProblem.Of(ReportValidationCodes.TooLarge, string.Empty, ("size", size), ("max", MaxSize));
                return false;
            }

            // --- The raw text, which a binding failure is explained against; null when it is not JSON ---
            using JsonDocument? raw = Raw(json);

            // --- A version this platform does not read, refused before its members are judged against this version's shape ---
            if (raw?.RootElement is { ValueKind: JsonValueKind.Object } root
                && Member(root, "formatVersion") is { ValueKind: JsonValueKind.Number } stated
                && stated.TryGetInt64(out long version)
                && version != FormatVersion)
            {
                problem = ReportProblem.Of(ReportValidationCodes.FormatUnsupported, "/formatVersion", ("version", version), ("supported", FormatVersion));
                return false;
            }

            // --- A member named only ignoring case: the binding would take it, the schema and the client would not ---
            if (raw is not null && CaseVariant(raw.RootElement, typeof(ReportDocument), string.Empty) is string variant)
            {
                problem = ReportProblem.Of(ReportValidationCodes.UnknownMember, variant);
                return false;
            }

            // --- The binding itself ---
            try
            {
                document = JsonSerializer.Deserialize<ReportDocument>(json, TellmaJson.Options);
                problem = document is null ? ReportProblem.Of(ReportValidationCodes.UnknownMember, string.Empty) : null;
            }
            catch (JsonException exception)
            {
                problem = Failure(raw, Pointer(exception.Path));
            }

            return document is not null;
        }

        /// <summary>The query language expressions of a document, in document order.</summary>
        /// <param name="document">The document.</param>
        /// <returns>The expressions; an absent one is skipped.</returns>
        public static IEnumerable<string> Expressions(ReportDocument document)
        {
            ArgumentNullException.ThrowIfNull(document);

            // --- The parameters' defaults and the row filter ---
            foreach (ReportParameter? parameter in document.Parameters ?? [])
            {
                if (parameter?.Default is string value)
                {
                    yield return value;
                }
            }

            if (document.Filter is string filter)
            {
                yield return filter;
            }

            // --- The kind block's terms, orderings and having ---
            IEnumerable<string?> block = document switch
            {
                { List: ReportList list } => Terms(list.Columns).Concat(Orders(list.OrderBy)),
                { Summary: ReportSummary summary } => Terms(summary.Columns).Concat(Orders(summary.OrderBy)).Append(summary.Having),
                { Pivot: ReportPivot pivot } => Dimensions(pivot.Rows).Concat(Dimensions(pivot.Columns)).Concat(Terms(pivot.Measures)).Append(pivot.Having),
                { Chart: ReportChart chart } => Dimensions(chart.Dimensions).Concat(Terms([chart.Measure])).Append(chart.Having),
                _ => [],
            };
            foreach (string? expression in block)
            {
                if (expression is not null)
                {
                    yield return expression;
                }
            }
        }

        /// <summary>Converts a JSON path, as a binding failure names it, to an RFC 6901 pointer.</summary>
        /// <param name="path">The path, such as <c>$.list.columns[0].running</c> or <c>$['odd name']</c>; null for the document.</param>
        /// <returns>The pointer, such as <c>/list/columns/0/running</c>; the empty pointer for the document.</returns>
        internal static string Pointer(string? path)
        {
            if (string.IsNullOrEmpty(path) || path == "$")
            {
                return string.Empty;
            }

            StringBuilder pointer = new();
            int index = path[0] == '$' ? 1 : 0;
            while (index < path.Length)
            {
                // --- A dotted member: up to the next separator ---
                if (path[index] == '.')
                {
                    int end = path.IndexOfAny(['.', '['], index + 1);
                    end = end < 0 ? path.Length : end;
                    Append(pointer, path[(index + 1)..end]);
                    index = end;
                }

                // --- A quoted member: ['name'], a quote inside escaped as \' ---
                else if (path[index] == '[' && index + 1 < path.Length && path[index + 1] == '\'')
                {
                    int end = path.IndexOf("']", index + 2, StringComparison.Ordinal);
                    end = end < 0 ? path.Length : end;
                    Append(pointer, path[(index + 2)..end].Replace("\\'", "'", StringComparison.Ordinal));
                    index = Math.Min(path.Length, end + 2);
                }

                // --- An array index: [n] ---
                else if (path[index] == '[')
                {
                    int end = path.IndexOf(']', index + 1);
                    end = end < 0 ? path.Length : end;
                    Append(pointer, path[(index + 1)..end]);
                    index = Math.Min(path.Length, end + 1);
                }
                else
                {
                    // An unexpected character: the rest names one member.
                    Append(pointer, path[index..]);
                    break;
                }
            }

            return pointer.ToString();
        }

        /// <summary>The reference tokens of an RFC 6901 pointer, unescaped.</summary>
        /// <param name="pointer">The pointer; empty for the document.</param>
        /// <returns>The tokens; none for the document.</returns>
        internal static IReadOnlyList<string> Tokens(string pointer)
        {
            ArgumentNullException.ThrowIfNull(pointer);
            return pointer.Length == 0
                ? []
                : [.. pointer[1..].Split('/').Select(static token => token.Replace("~1", "/", StringComparison.Ordinal).Replace("~0", "~", StringComparison.Ordinal))];
        }

        /// <summary>Explains a binding failure under the rule that owns the member at fault.</summary>
        /// <param name="raw">The raw document; null when the text is not JSON.</param>
        /// <param name="pointer">The pointer the failure names.</param>
        /// <returns>The problem.</returns>
        private static ReportProblem Failure(JsonDocument? raw, string pointer)
        {
            Type? type = TypeAt(pointer);
            JsonElement? value = raw is null ? null : At(raw.RootElement, pointer);

            // --- A required member left out: the failure names the object, the problem names the member ---
            if (value is { ValueKind: JsonValueKind.Object } container && type is not null && MissingRequired(type, container) is string missing)
            {
                return ReportProblem.Of(ReportValidationCodes.UnknownMember, pointer + "/" + missing);
            }

            // --- The members whose refusal another rule owns ---
            string? text = value is { ValueKind: JsonValueKind.String } written ? written.GetString() : null;
            bool listHaving = Tokens(pointer) is [string block, string member]
                && string.Equals(block, "list", StringComparison.OrdinalIgnoreCase)
                && string.Equals(member, "having", StringComparison.OrdinalIgnoreCase);
            return type == typeof(ReportDisplay) ? ReportProblem.Of(ReportValidationCodes.DisplayIncompatible, pointer, ("display", text), ("type", null))
                : type == typeof(ReportChartType) && text is not null && ReservedChartTypes.Contains(text) ? ReportProblem.Of(ReportValidationCodes.ChartTypeUnsupported, pointer, ("type", text))
                : listHaving ? ReportProblem.Of(ReportValidationCodes.HavingNotAllowed, pointer)
                : ReportProblem.Of(ReportValidationCodes.UnknownMember, pointer);
        }

        /// <summary>Parses the text as a JSON document, without binding it.</summary>
        /// <param name="json">The text.</param>
        /// <returns>The document; null when the text is not JSON.</returns>
        private static JsonDocument? Raw(string json)
        {
            try
            {
                return JsonDocument.Parse(json);
            }
            catch (JsonException)
            {
                return null;
            }
        }

        /// <summary>
        ///     The first member, depth first in document order, whose name matches a record's member
        ///     only ignoring case. The binding matches names ignoring case, but the stored text is
        ///     read by the schema and the client as written, so only the exact spelling is taken.
        /// </summary>
        /// <param name="element">The raw value.</param>
        /// <param name="type">The type it binds to.</param>
        /// <param name="pointer">The value's pointer.</param>
        /// <returns>The member's pointer, as written; null when every name is exact or unknown, which the binding judges.</returns>
        private static string? CaseVariant(JsonElement element, Type type, string pointer)
        {
            JsonTypeInfo info = TellmaJson.Options.GetTypeInfo(Nullable.GetUnderlyingType(type) ?? type);

            // --- An object: each member exact, or refused; an exact one's value in turn ---
            if (info.Kind == JsonTypeInfoKind.Object && element.ValueKind == JsonValueKind.Object)
            {
                foreach (JsonProperty member in element.EnumerateObject())
                {
                    string at = pointer + "/" + Escaped(member.Name);
                    JsonPropertyInfo? exact = info.Properties.FirstOrDefault(property => string.Equals(property.Name, member.Name, StringComparison.Ordinal));
                    if (exact is null)
                    {
                        if (info.Properties.Any(property => string.Equals(property.Name, member.Name, StringComparison.OrdinalIgnoreCase)))
                        {
                            return at;
                        }
                    }
                    else if (CaseVariant(member.Value, exact.PropertyType, at) is string found)
                    {
                        return found;
                    }
                }
            }

            // --- A list: each entry against the element type ---
            else if (info.Kind == JsonTypeInfoKind.Enumerable && element.ValueKind == JsonValueKind.Array && info.ElementType is Type item)
            {
                int index = 0;
                foreach (JsonElement entry in element.EnumerateArray())
                {
                    if (CaseVariant(entry, item, pointer + "/" + index.ToString(CultureInfo.InvariantCulture)) is string found)
                    {
                        return found;
                    }

                    index++;
                }
            }

            return null;
        }

        /// <summary>A member of an object, by its exact name.</summary>
        /// <param name="element">The object.</param>
        /// <param name="name">The member's name.</param>
        /// <returns>The member's value; null when the object has none by that name.</returns>
        private static JsonElement? Member(JsonElement element, string name)
        {
            foreach (JsonProperty property in element.EnumerateObject())
            {
                if (string.Equals(property.Name, name, StringComparison.Ordinal))
                {
                    return property.Value;
                }
            }

            return null;
        }

        /// <summary>The value an RFC 6901 pointer names in a raw document.</summary>
        /// <param name="root">The document's root.</param>
        /// <param name="pointer">The pointer.</param>
        /// <returns>The value; null when the pointer names none.</returns>
        private static JsonElement? At(JsonElement root, string pointer)
        {
            JsonElement current = root;
            foreach (string token in Tokens(pointer))
            {
                // A failure names an object's member as written, so the exact name is tried first.
                if (current.ValueKind == JsonValueKind.Object)
                {
                    if (current.TryGetProperty(token, out JsonElement exact))
                    {
                        current = exact;
                    }
                    else if (Member(current, token) is JsonElement member)
                    {
                        current = member;
                    }
                    else
                    {
                        return null;
                    }
                }
                else if (current.ValueKind == JsonValueKind.Array
                    && int.TryParse(token, NumberStyles.None, CultureInfo.InvariantCulture, out int index)
                    && index < current.GetArrayLength())
                {
                    current = current[index];
                }
                else
                {
                    return null;
                }
            }

            return current;
        }

        /// <summary>The declared type of the member an RFC 6901 pointer names, as the document's records declare it.</summary>
        /// <param name="pointer">The pointer.</param>
        /// <returns>The member's type, nullable value types unwrapped; null when the records declare no such member.</returns>
        private static Type? TypeAt(string pointer)
        {
            Type current = typeof(ReportDocument);
            foreach (string token in Tokens(pointer))
            {
                JsonTypeInfo info = TellmaJson.Options.GetTypeInfo(current);
                Type? next = info.Kind switch
                {
                    JsonTypeInfoKind.Object => info.Properties
                        .FirstOrDefault(property => string.Equals(property.Name, token, StringComparison.OrdinalIgnoreCase))?.PropertyType,
                    JsonTypeInfoKind.Enumerable => info.ElementType,
                    JsonTypeInfoKind.None or JsonTypeInfoKind.Dictionary => null,
                    _ => null,
                };
                if (next is null)
                {
                    return null;
                }

                current = Nullable.GetUnderlyingType(next) ?? next;
            }

            return current;
        }

        /// <summary>The first required member of a record that a raw object leaves out.</summary>
        /// <param name="type">The record's type.</param>
        /// <param name="container">The raw object.</param>
        /// <returns>The member's wire name; null when the object holds every required member, or the type is no record.</returns>
        private static string? MissingRequired(Type type, JsonElement container)
        {
            JsonTypeInfo info = TellmaJson.Options.GetTypeInfo(type);
            return info.Kind != JsonTypeInfoKind.Object
                ? null
                : info.Properties
                    .Where(static property => property.IsRequired)
                    .Select(static property => property.Name)
                    .FirstOrDefault(name => Member(container, name) is null);
        }

        /// <summary>Appends one reference token, escaped per RFC 6901.</summary>
        /// <param name="pointer">The pointer.</param>
        /// <param name="token">The token.</param>
        private static void Append(StringBuilder pointer, string token)
        {
            _ = pointer.Append('/').Append(Escaped(token));
        }

        /// <summary>One reference token, escaped per RFC 6901.</summary>
        /// <param name="token">The token.</param>
        /// <returns>The token with <c>~</c> as <c>~0</c> and <c>/</c> as <c>~1</c>.</returns>
        private static string Escaped(string token)
        {
            return token.Replace("~", "~0", StringComparison.Ordinal).Replace("/", "~1", StringComparison.Ordinal);
        }

        /// <summary>The expressions of some terms.</summary>
        /// <param name="terms">The terms; null for none.</param>
        /// <returns>The expressions, null where a term has none.</returns>
        private static IEnumerable<string?> Terms(IEnumerable<ReportTerm?>? terms)
        {
            return (terms ?? []).Select(static term => term?.Expr);
        }

        /// <summary>The expressions of some dimensions and their attributes.</summary>
        /// <param name="dimensions">The dimensions; null for none.</param>
        /// <returns>The expressions, null where a term has none.</returns>
        private static IEnumerable<string?> Dimensions(IEnumerable<ReportDimension?>? dimensions)
        {
            return (dimensions ?? []).SelectMany(static dimension => Terms([dimension]).Concat(Terms(dimension?.Attributes)));
        }

        /// <summary>The expressions of some orderings.</summary>
        /// <param name="orders">The orderings; null for none.</param>
        /// <returns>The expressions, null where an ordering names a column.</returns>
        private static IEnumerable<string?> Orders(IEnumerable<ReportOrder?>? orders)
        {
            return (orders ?? []).Select(static order => order?.Expr);
        }
    }
}
