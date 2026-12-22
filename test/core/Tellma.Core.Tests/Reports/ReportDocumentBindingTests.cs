// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Reflection;
using System.Text.Json;
using System.Text.Json.Serialization;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Reports;

namespace Tellma.Core.Tests.Reports
{
    /// <summary>
    ///     The definition document's strict binding: every enum value round-trips in its wire
    ///     spelling, and each binding failure maps to its code at the pointer of the member at fault.
    /// </summary>
    public sealed class ReportDocumentBindingTests
    {
        /// <summary>The document's enums with each value.</summary>
        /// <returns>Each (enum, value) pair.</returns>
        public static TheoryData<Type, string> EnumValues()
        {
            Type[] enums =
            [
                typeof(ReportDisplay), typeof(ReportDateStyle), typeof(ReportSortOrder), typeof(ReportChartType), typeof(ReportChartOrderBy),
                typeof(ReportStack), typeof(ReportLegend), typeof(ReportPalette), typeof(ReportTone),
            ];
            TheoryData<Type, string> data = [];
            foreach (Type type in enums)
            {
                foreach (string name in Enum.GetNames(type))
                {
                    data.Add(type, name);
                }
            }

            return data;
        }

        [Theory]
        [MemberData(nameof(EnumValues))]
        public void Every_enum_value_round_trips_in_its_wire_spelling(Type type, string name)
        {
            object value = Enum.Parse(type, name);
            string spelling = type.GetField(name)!.GetCustomAttribute<JsonStringEnumMemberNameAttribute>()!.Name;

            string written = JsonSerializer.Serialize(value, type, TellmaJson.Options);

            Assert.Equal($"\"{spelling}\"", written);
            Assert.Equal(value, JsonSerializer.Deserialize(written, type, TellmaJson.Options));
        }

        [Fact]
        public void A_values_csharp_name_is_not_its_spelling()
        {
            Assert.Throws<JsonException>(() => JsonSerializer.Deserialize<ReportDisplay>("\"MonthName\"", TellmaJson.Options));
            Assert.Throws<JsonException>(() => JsonSerializer.Deserialize<ReportDisplay>("3", TellmaJson.Options));
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Name", "running": true } ] } }""", "/list/columns/0/running", ReportValidationCodes.UnknownMember)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Name" } ] }, "colour": "red" }""", "/colour", ReportValidationCodes.UnknownMember)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 2, "chart": { "type": "radar", "dimensions": [], "measure": { "path": "Id" } } }""", "/chart/type", ReportValidationCodes.UnknownMember)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 2, "chart": { "type": "gauge", "dimensions": [], "measure": { "path": "Id" } } }""", "/chart/type", ReportValidationCodes.ChartTypeUnsupported)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 2, "chart": { "type": "Heatmap", "dimensions": [], "measure": { "path": "Id" } } }""", "/chart/type", ReportValidationCodes.ChartTypeUnsupported)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Name", "display": "money" } ] } }""", "/list/columns/0/display", ReportValidationCodes.DisplayIncompatible)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Name", "display": 1 } ] } }""", "/list/columns/0/display", ReportValidationCodes.DisplayIncompatible)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Name" } ], "having": "count() > 0" } }""", "/list/having", ReportValidationCodes.HavingNotAllowed)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 2, "pivot": { "rows": [], "columns": [] } }""", "/pivot/measures", ReportValidationCodes.UnknownMember)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 2, "parameters": [ { "label1": "No key" } ], "list": { "columns": [] } }""", "/parameters/0/key", ReportValidationCodes.UnknownMember)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 2, "chart": { "type": "bar", "dimensions": [], "measure": { "path": "Id" }, "options": { "thresholds": [ { "value": 1 } ] } } }""", "/chart/options/thresholds/0/tone", ReportValidationCodes.UnknownMember)]
        [InlineData(/*lang=json,strict*/ """{ "list": { "columns": [] } }""", "/formatVersion", ReportValidationCodes.UnknownMember)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": "one" }""", "/formatVersion", ReportValidationCodes.UnknownMember)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 1.5 }""", "/formatVersion", ReportValidationCodes.UnknownMember)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 0 }""", "/formatVersion", ReportValidationCodes.FormatUnsupported)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "path": "Name", "label": "Name", "label2": "الاسم" } ] } }""", "/formatVersion", ReportValidationCodes.FormatUnsupported)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 3, "anything": true }""", "/formatVersion", ReportValidationCodes.FormatUnsupported)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "a~b/c", "nope": 1 } ] } }""", "/list/columns/0/nope", ReportValidationCodes.UnknownMember)]
        [InlineData(/*lang=json*/ """{ "formatVersion": 2, "formatVersion": 2 }""", "/formatVersion", ReportValidationCodes.UnknownMember)]
        [InlineData("""{ "formatVersion": 2, "list": """, "/list", ReportValidationCodes.UnknownMember)]
        [InlineData(/*lang=json,strict*/ """{ "FormatVersion": 2, "list": { "columns": [ { "path": "Name" } ] } }""", "/FormatVersion", ReportValidationCodes.UnknownMember)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 2, "List": { "columns": [ { "path": "Name" } ] } }""", "/List", ReportValidationCodes.UnknownMember)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 2, "list": { "Columns": [ { "path": "Name" } ] } }""", "/list/Columns", ReportValidationCodes.UnknownMember)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Name" }, { "PATH": "Code" } ] } }""", "/list/columns/1/PATH", ReportValidationCodes.UnknownMember)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Name", "format": { "Decimals": 2 } } ] } }""", "/list/columns/0/format/Decimals", ReportValidationCodes.UnknownMember)]
        [InlineData("null", "", ReportValidationCodes.UnknownMember)]
        [InlineData("[]", "", ReportValidationCodes.UnknownMember)]
        public void A_binding_failure_maps_to_its_code_at_the_members_pointer(string json, string pointer, string code)
        {
            Assert.False(ReportDocuments.TryParse(json, out ReportDocument? document, out ReportProblem? problem));

            Assert.Null(document);
            Assert.Equal((pointer, code), (problem!.Pointer, problem.Code));
            Assert.Equal(pointer, problem.Arguments["pointer"]);
        }

        [Fact]
        public void A_pointer_escapes_tilde_and_slash()
        {
            Assert.False(ReportDocuments.TryParse(/*lang=json,strict*/ """{ "formatVersion": 2, "a/b~c": 1 }""", out _, out ReportProblem? problem));

            Assert.Equal("/a~1b~0c", problem!.Pointer);
        }

        [Fact]
        public void A_reserved_chart_type_and_an_unknown_display_name_the_value_at_fault()
        {
            Assert.False(ReportDocuments.TryParse(/*lang=json,strict*/ """{ "formatVersion": 2, "chart": { "type": "treemap" } }""", out _, out ReportProblem? chart));
            Assert.False(ReportDocuments.TryParse(/*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "display": "money" } ] } }""", out _, out ReportProblem? display));

            Assert.Equal("treemap", chart!.Arguments["type"]);
            Assert.Equal("money", display!.Arguments["display"]);
        }

        [Fact]
        public void A_document_over_256_KiB_in_UTF8_is_too_large()
        {
            // Two-byte characters: under the limit in characters, over it in bytes.
            string label = new('ع', 130 * 1024);
            string json = $$"""{ "formatVersion": 2, "list": { "columns": [ { "path": "Name", "label1": "{{label}}" } ] } }""";

            Assert.False(ReportDocuments.TryParse(json, out _, out ReportProblem? problem));

            Assert.Equal(("", ReportValidationCodes.TooLarge), (problem!.Pointer, problem.Code));
            Assert.Equal(256 * 1024, problem.Arguments["max"]);
        }

        [Fact]
        public void A_document_that_binds_has_no_problem()
        {
            Assert.True(ReportDocuments.TryParse(/*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Name" } ] } }""", out ReportDocument? document, out ReportProblem? problem));

            Assert.Null(problem);
            Assert.Equal("Name", document!.List!.Columns[0].Path);
        }
    }
}
