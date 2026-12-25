// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Schema;
using System.Text.Json.Serialization.Metadata;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Abstractions.Reports;

namespace Tellma.Core.Reports
{
    // Spec 0033 §3.1: the definition document's JSON Schema, exported from the very records and
    // options that bind it, so the client's types can be checked against what the server reads. The
    // exporter cannot see through the platform's own converters or the binding's required members,
    // so the schema is completed here: each enum by its wire spellings, a choice's value by the
    // scalars it holds, each object's required members, and the vocabularies the records hold as
    // text (a format's calendar, a parameter's key and type).
    /// <summary>The JSON Schema of a report's definition document.</summary>
    internal static class ReportDocumentSchema
    {
        /// <summary>What save checks that this schema does not state, so a document it accepts may still be refused.</summary>
        private const string ValidatorOnly =
            "Save also checks what this schema cannot state: the root and the one block its kind names; "
            + "exactly one of path and expr per term, each path resolving from the root; "
            + "images and files in a list only; tree only on a navigation to a tree; "
            + "a pivot's axes not both empty; a chart's dimensions per its type; an ordering's column index within the columns; "
            + "each display and format member suiting its term's or parameter's type; "
            + "an enum display's one source of labels, a known named enum, and choices converting to the type and unique; "
            + "attributes under a pivot's one row dimension, on its path; "
            + "drill columns on a grouped kind only, each a column key of the root; "
            + "parameter keys unique ignoring case, and an entity only on a Numeric parameter, naming a queryable top-level entity; "
            + "the expressions themselves; and a size of at most 262,144 bytes of UTF-8, stored form included.";

        /// <summary>The dialect the exporter writes.</summary>
        private const string Dialect = "https://json-schema.org/draft/2020-12/schema";

        /// <summary>The document's JSON Schema.</summary>
        /// <returns>The schema, its dialect and title first.</returns>
        public static JsonObject Create()
        {
            JsonSchemaExporterOptions options = new() { TransformSchemaNode = Transform };
            JsonObject exported = TellmaJson.Options.GetJsonSchemaAsNode(typeof(ReportDocument), options).AsObject();

            // --- The dialect and title ahead of the exported keywords ---
            JsonObject schema = new()
            {
                ["$schema"] = Dialect,
                ["title"] = nameof(ReportDocument),
                ["$comment"] = ValidatorOnly,
            };
            foreach ((string name, JsonNode? value) in exported.ToList())
            {
                _ = exported.Remove(name);
                schema[name] = value;
            }

            return schema;
        }

        /// <summary>Completes one exported node.</summary>
        /// <param name="context">What the node describes.</param>
        /// <param name="node">The node as exported.</param>
        /// <returns>The completed node.</returns>
        private static JsonNode Transform(JsonSchemaExporterContext context, JsonNode node)
        {
            Type type = context.TypeInfo.Type;
            Type underlying = Nullable.GetUnderlyingType(type) ?? type;
            bool nullable = underlying != type;

            // --- An enum, by its wire spellings ---
            if (underlying.IsEnum)
            {
                JsonArray spellings = [.. Enum.GetValues(underlying).Cast<object>().Select(static value => JsonSerializer.SerializeToNode(value, value.GetType(), TellmaJson.Options))];
                if (nullable)
                {
                    spellings.Add(null);
                }

                return new JsonObject { ["enum"] = spellings };
            }

            // --- A choice's value: a string, a number or a boolean ---
            if (underlying == typeof(JsonElement))
            {
                return new JsonObject { ["type"] = new JsonArray("string", "number", "boolean") };
            }

            // --- An object: the members the binding requires ---
            if (context.TypeInfo.Kind == JsonTypeInfoKind.Object && node is JsonObject record)
            {
                string[] required = [.. context.TypeInfo.Properties.Where(static property => property.IsRequired).Select(static property => property.Name)];
                _ = record.Remove("required");
                if (required.Length > 0)
                {
                    record["required"] = new JsonArray([.. required.Select(static name => (JsonNode?)name)]);
                }
            }

            // --- No null where the check refuses one: the document, a list's entry, a required member ---
            if (context.Path.IsEmpty || context.Path[^1] == "items" || context.PropertyInfo is { IsRequired: true })
            {
                NotNull(node);
            }

            // --- The vocabularies held as text, and the bounds a schema can state ---
            return Bounds(context.PropertyInfo, Vocabulary(context.PropertyInfo, node));
        }

        /// <summary>Takes null out of a node's types.</summary>
        /// <param name="node">The node.</param>
        private static void NotNull(JsonNode node)
        {
            if (node is JsonObject { } schema && schema["type"] is JsonArray types)
            {
                JsonNode?[] kept = [.. types.Where(static type => type?.GetValue<string>() != "null").Select(static type => type?.DeepClone())];
                schema["type"] = kept.Length == 1 ? kept[0] : new JsonArray(kept);
            }
        }

        /// <summary>Adds a text member's vocabulary: a format's calendars, a parameter key's grammar, a parameter's types.</summary>
        /// <param name="property">The member the node describes; null for a type's own node.</param>
        /// <param name="node">The node.</param>
        /// <returns>The node.</returns>
        private static JsonNode Vocabulary(JsonPropertyInfo? property, JsonNode node)
        {
            if (property is null || node is not JsonObject text)
            {
                return node;
            }

            if (property.DeclaringType == typeof(ReportFormat) && property.Name == "calendar")
            {
                text["enum"] = new JsonArray([.. ReportDisplays.Calendars.Order(StringComparer.Ordinal).Select(static calendar => (JsonNode?)calendar), null]);
            }
            else if (property.DeclaringType == typeof(ReportParameter) && property.Name == "key")
            {
                text["pattern"] = ReportValidator.ParameterKeyPattern;
            }
            else if (property.DeclaringType == typeof(ReportParameter) && property.Name == "type")
            {
                text["enum"] = new JsonArray([.. ReportValidator.ParameterTypeNames.Select(static name => (JsonNode?)name), null]);
            }

            return node;
        }

        /// <summary>
        ///     Adds a member's bounds: the format version, the lists' counts, the tops' and the
        ///     decimals' ranges, a column index's floor and the labels' length. Each is stated on the
        ///     member's own node, beside a reference where the exporter shares a type's schema.
        /// </summary>
        /// <param name="property">The member the node describes; null for a type's own node.</param>
        /// <param name="node">The node.</param>
        /// <returns>The node.</returns>
        private static JsonNode Bounds(JsonPropertyInfo? property, JsonNode node)
        {
            if (property is null || node is not JsonObject member)
            {
                return node;
            }

            // --- By member: (minimum, maximum) for a number, (minItems, maxItems) for a list ---
            Type declaring = property.DeclaringType;
            (int? Min, int? Max, bool Items)? bounds = (declaring.Name, property.Name) switch
            {
                (nameof(ReportDocument), "parameters") => (null, ReportValidator.MaxParameters, true),
                (nameof(ReportDocument), "drillColumns") => (null, ReportValidator.MaxDrillColumns, true),
                (nameof(ReportList), "columns") => (1, ReportValidator.MaxListColumns, true),
                (nameof(ReportList), "top") => (1, ReportValidator.MaxListTop, false),
                (nameof(ReportSummary), "columns") => (1, ReportValidator.MaxSummaryColumns, true),
                (nameof(ReportSummary), "top") => (1, ReportValidator.MaxGroupedTop, false),
                (nameof(ReportPivot), "rows") => (null, ReportValidator.MaxPivotRows, true),
                (nameof(ReportPivot), "columns") => (null, ReportValidator.MaxPivotColumns, true),
                (nameof(ReportPivot), "measures") => (1, ReportValidator.MaxPivotMeasures, true),
                (nameof(ReportChart), "dimensions") => (null, 2, true),
                (nameof(ReportChart), "top") => (1, ReportValidator.MaxGroupedTop, false),
                (nameof(ReportFormat), "decimals") => (ReportDisplays.MinDecimals, ReportDisplays.MaxDecimals, false),
                (nameof(ReportFormat), "choices") => (1, ReportValidator.MaxChoices, true),
                (nameof(ReportOrder), "term") => (0, null, false),
                _ => null,
            };
            if (bounds is var (min, max, items))
            {
                if (min is int floor)
                {
                    member[items ? "minItems" : "minimum"] = floor;
                }

                if (max is int ceiling)
                {
                    member[items ? "maxItems" : "maximum"] = ceiling;
                }
            }

            // --- The one version this platform reads, and every label's length ---
            if (declaring == typeof(ReportDocument) && property.Name == "formatVersion")
            {
                member["const"] = ReportDocuments.FormatVersion;
            }
            else if (property.PropertyType == typeof(string) && MultilingualSlots.NamesOf("label").Contains(property.Name))
            {
                member["maxLength"] = ReportValidator.MaxLabelLength;
            }

            return node;
        }
    }
}
