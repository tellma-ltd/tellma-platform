// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Reports;

namespace Tellma.Core.Tests.Reports
{
    /// <summary>
    ///     The definition document's save-time rules over the fixture model: the root, the kind
    ///     block, the counts, the terms' paths and kinds, trees, having and top, the chart, the
    ///     displays and formats, the drill-through columns and the parameters, each refused with its
    ///     code at the pointer of the member at fault; and the normalization save stores.
    /// </summary>
    public sealed class ReportValidatorTests(ReportValidatorFixture fixture) : IClassFixture<ReportValidatorFixture>
    {
        /// <summary>A widget list's one valid column.</summary>
        private const string NameColumn = /*lang=json,strict*/ """{ "path": "Name" }""";

        [Theory]
        [InlineData("fixture.Widget", ReportKind.List, /*lang=json,strict*/ """{ "formatVersion": 2, "filter": "Price > 0", "list": { "columns": [ { "path": "Code" }, { "path": "Name" }, { "path": "Kind" }, { "path": "Image" }, { "path": "CreatedBy" }, { "expr": "Price * 2", "label1": "Double", "display": "integer", "format": { "grouping": false } } ], "orderBy": [ { "term": 0, "desc": true }, { "expr": "Price" } ], "top": 10000 } }""")]
        [InlineData("fixture.Widget", ReportKind.Summary, /*lang=json,strict*/ """{ "formatVersion": 2, "summary": { "columns": [ { "path": "Kind" }, { "expr": "startOfMonth(DueOn, 'uq')" }, { "expr": "sum(Price)", "format": { "decimals": 0 } }, { "expr": "count()" } ], "orderBy": [ { "term": 2, "desc": true } ], "having": "sum(Price) > 0", "top": 1000, "totals": true }, "drillColumns": [ "Code", "Name", "Image", "CreatedBy.Name" ] }""")]
        [InlineData("fixture.Node", ReportKind.Pivot, /*lang=json,strict*/ """{ "formatVersion": 2, "pivot": { "rows": [ { "path": "Parent", "tree": true, "expand": false, "attributes": [ { "path": "Parent.Code" }, { "expr": "Parent.Id + 1" } ] } ], "columns": [ { "expr": "year(local(CreatedAt))", "order": "desc" } ], "measures": [ { "expr": "count()" } ], "rowTotals": true, "columnTotals": true } }""")]
        [InlineData("fixture.Widget", ReportKind.Chart, /*lang=json,strict*/ """{ "formatVersion": 2, "chart": { "type": "column", "dimensions": [ { "path": "Kind" }, { "expr": "month(DueOn)" } ], "measure": { "expr": "sum(Price)", "display": "percent" }, "top": 50, "orderBy": "measure", "order": "desc", "options": { "stack": "normalized", "legend": "bottom", "thresholds": [ { "value": 0.5, "tone": "warning" } ] } } }""")]
        [InlineData("fixture.Widget", ReportKind.Chart, /*lang=json,strict*/ """{ "formatVersion": 2, "chart": { "type": "card", "dimensions": [], "measure": { "expr": "count()" } } }""")]
        [InlineData("fixture.WidgetPart", ReportKind.List, /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Widget.Name" }, { "path": "Drawing" }, { "path": "Ordinal" } ] } }""")]
        public void A_valid_document_of_each_kind_has_no_problems(string root, ReportKind kind, string json)
        {
            Assert.Empty(fixture.Problems(root, kind, json));
        }

        [Theory]
        [InlineData("fixture.Nope")]
        [InlineData("fixture.BlobOwnerFile")]
        [InlineData("fixture.widget")]
        public void A_root_that_is_neither_a_queryable_stack_nor_a_child_query_surface_is_refused(string root)
        {
            ReportValidation validation = fixture.Check(root, ReportKind.List, List(NameColumn));

            ReportProblem problem = Assert.Single(validation.Problems);
            Assert.Equal(("", ReportValidationCodes.UnknownRoot, root), (problem.Pointer, problem.Code, problem.Arguments["root"]));
        }

        [Fact]
        public void The_document_holds_exactly_the_block_its_kind_names()
        {
            string both = /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Name" } ] }, "chart": { "type": "card", "dimensions": [], "measure": { "expr": "count()" } } }""";

            Assert.Equal([("/chart", ReportValidationCodes.KindMismatch)], fixture.Problems("fixture.Widget", ReportKind.List, both));
            Assert.Equal([("", ReportValidationCodes.KindMismatch), ("/list", ReportValidationCodes.KindMismatch)], fixture.Problems("fixture.Widget", ReportKind.Summary, List(NameColumn)));
            Assert.Equal("summary", fixture.Check("fixture.Widget", ReportKind.Summary, List(NameColumn)).Problems[0].Arguments["kind"]);
            Assert.Equal([("/drillColumns", ReportValidationCodes.KindMismatch)], fixture.Problems("fixture.Widget", ReportKind.List, List(NameColumn, drill: """[ "Code" ]""")));
        }

        [Theory]
        [InlineData(0, true)]
        [InlineData(1, false)]
        [InlineData(100, false)]
        [InlineData(101, true)]
        public void A_list_holds_1_to_100_columns(int count, bool refused)
        {
            string json = List(string.Join(", ", Enumerable.Repeat(NameColumn, count)));

            Assert.Equal(refused ? [("/list/columns", ReportValidationCodes.TermCount)] : [], fixture.Problems("fixture.Widget", ReportKind.List, json));
        }

        [Fact]
        public void The_counts_of_summaries_pivots_drill_columns_and_parameters_are_held_to_their_bounds()
        {
            string summary = $$"""{ "formatVersion": 2, "summary": { "columns": [ {{string.Join(", ", Enumerable.Repeat(/*lang=json,strict*/ """{ "path": "Kind" }""", 51))}} ] } }""";
            string rows = $$"""{ "formatVersion": 2, "pivot": { "rows": [ {{string.Join(", ", Enumerable.Repeat(/*lang=json,strict*/ """{ "path": "Kind" }""", 6))}} ], "columns": [ {{string.Join(", ", Enumerable.Repeat(/*lang=json,strict*/ """{ "path": "Kind" }""", 4))}} ], "measures": [] } }""";
            string empty = /*lang=json,strict*/ """{ "formatVersion": 2, "pivot": { "rows": [], "columns": [], "measures": [ { "expr": "count()" } ] } }""";
            string drill = $$"""{ "formatVersion": 2, "summary": { "columns": [ { "path": "Kind" } ] }, "drillColumns": [ {{string.Join(", ", Enumerable.Repeat("\"Code\"", 51))}} ] }""";
            string parameters = $$"""{ "formatVersion": 2, "parameters": [ {{string.Join(", ", Enumerable.Range(0, 21).Select(static index => $$"""{ "key": "P{{index}}" }"""))}} ], "list": { "columns": [ { "path": "Name" } ] } }""";

            Assert.Equal([("/summary/columns", ReportValidationCodes.TermCount)], fixture.Problems("fixture.Widget", ReportKind.Summary, summary));
            Assert.Equal(
                [("/pivot/rows", ReportValidationCodes.TermCount), ("/pivot/columns", ReportValidationCodes.TermCount), ("/pivot/measures", ReportValidationCodes.TermCount)],
                fixture.Problems("fixture.Widget", ReportKind.Pivot, rows));
            Assert.Equal([("/pivot", ReportValidationCodes.TermCount)], fixture.Problems("fixture.Widget", ReportKind.Pivot, empty));
            Assert.Equal([("/drillColumns", ReportValidationCodes.TermCount)], fixture.Problems("fixture.Widget", ReportKind.Summary, drill));
            Assert.Equal([("/parameters", ReportValidationCodes.TermCount)], fixture.Problems("fixture.Widget", ReportKind.List, parameters));

            ReportProblem bounds = fixture.Check("fixture.Widget", ReportKind.Summary, summary).Problems[0];
            Assert.Equal((51, 1, 50), (bounds.Arguments["count"], bounds.Arguments["min"], bounds.Arguments["max"]));
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "path": "Name", "expr": "Name" }""", "/list/columns/0/expr", ReportValidationCodes.UnknownMember)]
        [InlineData(/*lang=json,strict*/ """{ "label1": "Nothing" }""", "/list/columns/0", ReportValidationCodes.UnknownMember)]
        [InlineData("null", "/list/columns/0", ReportValidationCodes.UnknownMember)]
        [InlineData(/*lang=json,strict*/ """{ "path": "Nope" }""", "/list/columns/0/path", ReportValidationCodes.UnknownPath)]
        [InlineData(/*lang=json,strict*/ """{ "path": "CreatedBy.Nope" }""", "/list/columns/0/path", ReportValidationCodes.UnknownPath)]
        [InlineData(/*lang=json,strict*/ """{ "path": "Name.Nope" }""", "/list/columns/0/path", ReportValidationCodes.UnknownPath)]
        [InlineData(/*lang=json,strict*/ """{ "path": "" }""", "/list/columns/0/path", ReportValidationCodes.UnknownPath)]
        [InlineData(/*lang=json,strict*/ """{ "path": "Parts" }""", "/list/columns/0/path", ReportValidationCodes.UnknownPath)]
        public void Each_term_has_exactly_one_of_a_path_and_an_expression_and_its_path_resolves(string term, string pointer, string code)
        {
            Assert.Equal([(pointer, code)], fixture.Problems("fixture.Widget", ReportKind.List, List(term)));
        }

        [Fact]
        public void Paths_resolve_ignoring_case_through_navigations_and_under_the_tenants_shape()
        {
            Assert.Empty(fixture.Problems("fixture.Widget", ReportKind.List, List(/*lang=json,strict*/ """{ "path": "createdby.NAME" }""")));
            Assert.Empty(fixture.Problems("fixture.Widget", ReportKind.List, List(/*lang=json,strict*/ """{ "path": "Name3" }"""), MultilingualShape.All));
            Assert.Equal(
                [("/list/columns/0/path", ReportValidationCodes.UnknownPath)],
                fixture.Problems("fixture.Widget", ReportKind.List, List(/*lang=json,strict*/ """{ "path": "Name3" }"""), MultilingualShape.PrimaryAndSecondary));
        }

        [Fact]
        public void Images_and_files_appear_only_in_a_list()
        {
            string summary = /*lang=json,strict*/ """{ "formatVersion": 2, "summary": { "columns": [ { "path": "Image" }, { "path": "Photo" } ] } }""";
            string chart = /*lang=json,strict*/ """{ "formatVersion": 2, "chart": { "type": "pie", "dimensions": [ { "path": "File" } ], "measure": { "expr": "count()" } } }""";

            Assert.Equal(
                [("/summary/columns/0/path", ReportValidationCodes.BlobTermNotInList)],
                fixture.Problems("fixture.Widget", ReportKind.Summary, summary.Replace(""", { "path": "Photo" }""", "", StringComparison.Ordinal)));
            Assert.Equal(
                [("/summary/columns/0/path", ReportValidationCodes.BlobTermNotInList), ("/summary/columns/1/path", ReportValidationCodes.BlobTermNotInList)],
                fixture.Problems("fixture.BlobOwner", ReportKind.Summary, summary.Replace("Image", "File", StringComparison.Ordinal)));
            Assert.Equal([("/chart/dimensions/0/path", ReportValidationCodes.BlobTermNotInList)], fixture.Problems("fixture.BlobOwner", ReportKind.Chart, chart));
            Assert.Empty(fixture.Problems("fixture.BlobOwner", ReportKind.List, List("""{ "path": "File" }, { "path": "Photo" }""")));
        }

        [Theory]
        [InlineData("fixture.Node", /*lang=json,strict*/ """{ "path": "Parent", "tree": true }""", false)]
        [InlineData("fixture.Node", /*lang=json,strict*/ """{ "path": "Parent", "tree": false }""", false)]
        [InlineData("fixture.Widget", /*lang=json,strict*/ """{ "path": "Kind", "tree": false }""", false)]
        [InlineData("fixture.Widget", /*lang=json,strict*/ """{ "path": "CreatedBy", "tree": true }""", true)]
        [InlineData("fixture.Node", /*lang=json,strict*/ """{ "path": "Code", "tree": true }""", true)]
        [InlineData("fixture.Node", /*lang=json,strict*/ """{ "expr": "ParentId + 0", "tree": true }""", true)]
        public void A_tree_is_asked_for_only_on_a_navigation_to_a_tree_entity(string root, string dimension, bool refused)
        {
            string json = $$"""{ "formatVersion": 2, "chart": { "type": "bar", "dimensions": [ {{dimension}} ], "measure": { "expr": "count()" } } }""";

            Assert.Equal(refused ? [("/chart/dimensions/0/tree", ReportValidationCodes.NotATree)] : [], fixture.Problems(root, ReportKind.Chart, json));
        }

        [Theory]
        [InlineData(ReportKind.List, "list", 0, 10_000)]
        [InlineData(ReportKind.Summary, "summary", 0, 1_000)]
        public void Top_is_held_to_its_kinds_range(ReportKind kind, string block, int low, int high)
        {
            string Document(int top)
            {
                return $$"""{ "formatVersion": 2, "{{block}}": { "columns": [ { "path": "Kind" } ], "top": {{top}} } }""";
            }

            Assert.Equal([($"/{block}/top", ReportValidationCodes.TopOutOfRange)], fixture.Problems("fixture.Widget", kind, Document(low)));
            Assert.Equal([($"/{block}/top", ReportValidationCodes.TopOutOfRange)], fixture.Problems("fixture.Widget", kind, Document(high + 1)));
            Assert.Empty(fixture.Problems("fixture.Widget", kind, Document(high)));
            Assert.Empty(fixture.Problems("fixture.Widget", kind, Document(1)));
            Assert.Equal(high, fixture.Check("fixture.Widget", kind, Document(high + 1)).Problems[0].Arguments["max"]);
        }

        [Fact]
        public void A_charts_top_is_at_most_1000()
        {
            string json = /*lang=json,strict*/ """{ "formatVersion": 2, "chart": { "type": "bar", "dimensions": [ { "path": "Kind" } ], "measure": { "expr": "count()" }, "top": 1001 } }""";

            Assert.Equal([("/chart/top", ReportValidationCodes.TopOutOfRange)], fixture.Problems("fixture.Widget", ReportKind.Chart, json));
        }

        [Theory]
        [InlineData("pie", 0, true)]
        [InlineData("pie", 1, false)]
        [InlineData("doughnut", 2, true)]
        [InlineData("column", 0, true)]
        [InlineData("bar", 2, false)]
        [InlineData("line", 3, true)]
        [InlineData("area", 1, false)]
        [InlineData("card", 0, false)]
        [InlineData("card", 1, true)]
        public void A_chart_takes_the_dimensions_its_type_takes(string type, int count, bool refused)
        {
            string dimensions = string.Join(", ", Enumerable.Repeat(/*lang=json,strict*/ """{ "path": "Kind" }""", count));
            string json = $$"""{ "formatVersion": 2, "chart": { "type": "{{type}}", "dimensions": [ {{dimensions}} ], "measure": { "expr": "count()" } } }""";

            Assert.Equal(refused ? [("/chart/dimensions", ReportValidationCodes.ChartDimensions)] : [], fixture.Problems("fixture.Widget", ReportKind.Chart, json));
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "expr": "max(Name1)" }""", "/chart/measure", ReportValidationCodes.ChartMeasureNotNumeric)]
        [InlineData(/*lang=json,strict*/ """{ "expr": "max(DueOn)" }""", "/chart/measure", ReportValidationCodes.ChartMeasureNotNumeric)]
        [InlineData(/*lang=json,strict*/ """{ "expr": "month(max(DueOn))" }""", "/chart/measure", ReportValidationCodes.DisplayIncompatible)]
        [InlineData(/*lang=json,strict*/ """{ "expr": "count()", "display": "weekdayName" }""", "/chart/measure/display", ReportValidationCodes.DisplayIncompatible)]
        [InlineData(/*lang=json,strict*/ """{ "expr": "count()", "display": "date" }""", "/chart/measure/display", ReportValidationCodes.DisplayIncompatible)]
        public void A_charts_measure_is_numeric_with_a_display_an_axis_can_plot(string measure, string pointer, string code)
        {
            string json = $$"""{ "formatVersion": 2, "chart": { "type": "bar", "dimensions": [ { "path": "Kind" } ], "measure": {{measure}} } }""";

            Assert.Equal([(pointer, code)], fixture.Problems("fixture.Widget", ReportKind.Chart, json));
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "path": "Name" }""", true)]
        [InlineData(/*lang=json,strict*/ """{ "path": "CreatedBy" }""", true)]
        [InlineData(/*lang=json,strict*/ """{ "path": "Price" }""", false)]
        public void A_charts_measure_that_is_a_path_does_not_aggregate(string measure, bool notNumeric)
        {
            string json = $$"""{ "formatVersion": 2, "chart": { "type": "bar", "dimensions": [ { "path": "Kind" } ], "measure": {{measure}} } }""";

            ReportValidation validation = fixture.Check("fixture.Widget", ReportKind.Chart, json);

            (string, string)[] aggregates = [("/chart/measure/path", ReportValidationCodes.InvalidExpression)];
            Assert.Equal(notNumeric ? [("/chart/measure", ReportValidationCodes.ChartMeasureNotNumeric), .. aggregates] : aggregates, validation.Problems.Select(static problem => (problem.Pointer, problem.Code)));
            Assert.Equal("QX4011", validation.Problems[^1].Arguments["code"]);
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "path": "CreatedBy", "display": "text" }""", "/list/columns/0/display")]
        [InlineData(/*lang=json,strict*/ """{ "path": "Name", "format": { "dateStyle": "long" } }""", "/list/columns/0/format")]
        [InlineData(/*lang=json,strict*/ """{ "path": "Image", "display": "text" }""", "/list/columns/0/display")]
        [InlineData(/*lang=json,strict*/ """{ "path": "Price", "display": "date" }""", "/list/columns/0/display")]
        [InlineData(/*lang=json,strict*/ """{ "path": "Code", "display": "integer" }""", "/list/columns/0/display")]
        [InlineData(/*lang=json,strict*/ """{ "path": "DueOn", "display": "datetime" }""", "/list/columns/0/display")]
        [InlineData(/*lang=json,strict*/ """{ "path": "CreatedAt", "display": "month" }""", "/list/columns/0/display")]
        [InlineData(/*lang=json,strict*/ """{ "path": "Price", "format": { "decimals": 7 } }""", "/list/columns/0/format/decimals")]
        [InlineData(/*lang=json,strict*/ """{ "path": "Price", "format": { "decimals": -1 } }""", "/list/columns/0/format/decimals")]
        [InlineData(/*lang=json,strict*/ """{ "path": "Code", "format": { "grouping": false } }""", "/list/columns/0/format/grouping")]
        [InlineData(/*lang=json,strict*/ """{ "path": "Price", "format": { "dateStyle": "medium" } }""", "/list/columns/0/format/dateStyle")]
        [InlineData(/*lang=json,strict*/ """{ "path": "Price", "format": { "calendar": "uq" } }""", "/list/columns/0/format/calendar")]
        [InlineData(/*lang=json,strict*/ """{ "path": "DueOn", "format": { "calendar": "et" } }""", "/list/columns/0/format/calendar")]
        [InlineData(/*lang=json,strict*/ """{ "expr": "Price > 0", "display": "integer" }""", "/list/columns/0/display")]
        [InlineData(/*lang=json,strict*/ """{ "path": "DueOn", "display": "enum" }""", "/list/columns/0/display")]
        public void A_display_or_format_member_that_does_not_suit_the_term_is_refused(string term, string pointer)
        {
            Assert.Equal([(pointer, ReportValidationCodes.DisplayIncompatible)], fixture.Problems("fixture.Widget", ReportKind.List, List(term)));
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "path": "Price", "display": "percent", "format": { "decimals": 2, "grouping": true } }""")]
        [InlineData(/*lang=json,strict*/ """{ "path": "DueOn", "display": "quarter", "format": { "calendar": "uq", "dateStyle": "long" } }""")]
        [InlineData(/*lang=json,strict*/ """{ "path": "CreatedAt", "display": "date", "format": { "dateStyle": "numeric" } }""")]
        [InlineData(/*lang=json,strict*/ """{ "expr": "month(DueOn)", "format": { "calendar": "et" } }""")]
        [InlineData(/*lang=json,strict*/ """{ "expr": "Price", "display": "monthName", "format": { "calendar": "uq" } }""")]
        [InlineData(/*lang=json,strict*/ """{ "path": "Kind", "display": "text" }""")]
        [InlineData(/*lang=json,strict*/ """{ "path": "Kind", "format": { "choices": [ { "value": "Plain", "label1": "Ordinary" } ] } }""")]
        [InlineData(/*lang=json,strict*/ """{ "path": "Code", "display": "enum", "format": { "enum": "fixture.WidgetKind" } }""")]
        [InlineData(/*lang=json,strict*/ """{ "path": "CreatedBy.PreferredLanguage" }""")]
        [InlineData(/*lang=json,strict*/ """{ "path": "Code", "display": "enum", "format": { "enum": "core.Language" } }""")]
        [InlineData(/*lang=json,strict*/ """{ "expr": "Price > 0", "display": "enum", "format": { "choices": [ { "value": true, "label1": "Yes" }, { "value": false, "label1": "No" } ] } }""")]
        public void A_display_and_format_that_suit_the_term_are_accepted(string term)
        {
            Assert.Empty(fixture.Problems("fixture.Widget", ReportKind.List, List(term)));
        }

        [Fact]
        public void A_calendar_outside_the_vocabulary_is_an_unknown_member()
        {
            Assert.Equal(
                [("/list/columns/0/format/calendar", ReportValidationCodes.UnknownMember)],
                fixture.Problems("fixture.Widget", ReportKind.List, List(/*lang=json,strict*/ """{ "path": "DueOn", "display": "month", "format": { "calendar": "UQ" } }""")));
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "expr": "Price * 2", "display": "enum" }""", "/list/columns/0/display")]
        [InlineData(/*lang=json,strict*/ """{ "path": "Code", "display": "enum", "format": { "enum": "fixture.WidgetKind", "choices": [ { "value": "a" } ] } }""", "/list/columns/0/format")]
        [InlineData(/*lang=json,strict*/ """{ "path": "Price", "format": { "choices": [ { "value": 1 } ] } }""", "/list/columns/0/format/choices")]
        [InlineData(/*lang=json,strict*/ """{ "path": "Code", "format": { "enum": "fixture.WidgetKind" } }""", "/list/columns/0/format/enum")]
        [InlineData(/*lang=json,strict*/ """{ "path": "Kind", "display": "text", "format": { "enum": "fixture.WidgetKind" } }""", "/list/columns/0/format/enum")]
        public void An_enum_display_takes_exactly_one_source_of_labels_and_neither_source_appears_without_it(string term, string pointer)
        {
            Assert.Equal([(pointer, ReportValidationCodes.EnumSourceInvalid)], fixture.Problems("fixture.Widget", ReportKind.List, List(term)));
        }

        [Fact]
        public void A_named_enum_must_be_known_and_only_text_takes_one()
        {
            ReportValidation unknown = fixture.Check("fixture.Widget", ReportKind.List, List(/*lang=json,strict*/ """{ "path": "Code", "display": "enum", "format": { "enum": "fixture.Nope" } }"""));

            ReportProblem problem = Assert.Single(unknown.Problems);
            Assert.Equal(("/list/columns/0/format/enum", ReportValidationCodes.UnknownEnum, "fixture.Nope"), (problem.Pointer, problem.Code, problem.Arguments["enum"]));
            Assert.Equal(
                [("/list/columns/0/format/enum", ReportValidationCodes.DisplayIncompatible)],
                fixture.Problems("fixture.Widget", ReportKind.List, List(/*lang=json,strict*/ """{ "path": "Price", "display": "enum", "format": { "enum": "fixture.WidgetKind" } }""")));
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "path": "Price", "display": "enum", "format": { "choices": [] } }""", "/list/columns/0/format/choices", null)]
        [InlineData(/*lang=json,strict*/ """{ "path": "Price", "display": "enum", "format": { "choices": [ { "value": 1 }, { "value": "abc" } ] } }""", "/list/columns/0/format/choices/1", 1)]
        [InlineData(/*lang=json,strict*/ """{ "path": "Price", "display": "enum", "format": { "choices": [ { "value": 1 }, { "value": true } ] } }""", "/list/columns/0/format/choices/1", 1)]
        [InlineData(/*lang=json,strict*/ """{ "path": "Price", "display": "enum", "format": { "choices": [ { "value": "1" }, { "value": 1.0 } ] } }""", "/list/columns/0/format/choices/1", 1)]
        [InlineData(/*lang=json,strict*/ """{ "path": "Code", "display": "enum", "format": { "choices": [ { "value": "a" }, { "value": "b" }, { "value": "A" } ] } }""", "/list/columns/0/format/choices/2", 2)]
        [InlineData(/*lang=json,strict*/ """{ "path": "Code", "display": "enum", "format": { "choices": [ { "value": 5 } ] } }""", "/list/columns/0/format/choices/0", 0)]
        [InlineData(/*lang=json,strict*/ """{ "expr": "Price > 0", "display": "enum", "format": { "choices": [ { "value": "true" } ] } }""", "/list/columns/0/format/choices/0", 0)]
        [InlineData(/*lang=json,strict*/ """{ "expr": "@Untyped * 2", "display": "enum", "format": { "choices": [ { "value": 1 }, { "value": { "a": 1 } } ] } }""", "/list/columns/0/format/choices/1", 1)]
        [InlineData(/*lang=json,strict*/ """{ "expr": "@Untyped * 2", "display": "enum", "format": { "choices": [ { "value": null } ] } }""", "/list/columns/0/format/choices/0", 0)]
        [InlineData(/*lang=json,strict*/ """{ "expr": "@Untyped * 2", "display": "enum", "format": { "choices": [ { "value": [ 1 ] } ] } }""", "/list/columns/0/format/choices/0", 0)]
        public void Choices_number_1_to_100_and_each_value_converts_to_the_terms_type_and_is_unique(string term, string pointer, int? index)
        {
            ReportProblem problem = Assert.Single(fixture.Check("fixture.Widget", ReportKind.List, List(term)).Problems);

            Assert.Equal((pointer, ReportValidationCodes.ChoiceInvalid), (problem.Pointer, problem.Code));
            Assert.Equal(index, problem.Arguments.GetValueOrDefault("index"));
        }

        [Fact]
        public void A_choices_label_is_at_most_255_characters_and_there_are_at_most_100_choices()
        {
            string longLabel = $$"""{ "path": "Price", "display": "enum", "format": { "choices": [ { "value": 1, "label2": "{{new string('a', 256)}}" } ] } }""";
            string many = $$"""{ "path": "Price", "display": "enum", "format": { "choices": [ {{string.Join(", ", Enumerable.Range(0, 101).Select(static value => $$"""{ "value": {{value}} }"""))}} ] } }""";

            Assert.Equal([("/list/columns/0/format/choices/0", ReportValidationCodes.ChoiceInvalid)], fixture.Problems("fixture.Widget", ReportKind.List, List(longLabel)));
            Assert.Equal([("/list/columns/0/format/choices", ReportValidationCodes.ChoiceInvalid)], fixture.Problems("fixture.Widget", ReportKind.List, List(many)));
            Assert.Empty(fixture.Problems("fixture.Widget", ReportKind.List, List(many.Replace("{ \"value\": 100 }, ", "", StringComparison.Ordinal).Replace(", { \"value\": 100 }", "", StringComparison.Ordinal))));
        }

        [Fact]
        public void A_terms_label_is_at_most_255_characters()
        {
            string term = $$"""{ "path": "Name", "label1": "ok", "label3": "{{new string('a', 256)}}" }""";

            Assert.Equal([("/list/columns/0/label3", ReportValidationCodes.UnknownMember)], fixture.Problems("fixture.Widget", ReportKind.List, List(term)));
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """[ { "term": 1 } ]""", "/list/orderBy/0/term")]
        [InlineData(/*lang=json,strict*/ """[ { "term": -1 } ]""", "/list/orderBy/0/term")]
        [InlineData(/*lang=json,strict*/ """[ { "term": 0, "expr": "Name" } ]""", "/list/orderBy/0/expr")]
        [InlineData(/*lang=json,strict*/ """[ { "desc": true } ]""", "/list/orderBy/0")]
        [InlineData(/*lang=json,strict*/ """[ null ]""", "/list/orderBy/0")]
        public void An_ordering_names_a_column_by_its_index_or_is_an_expression(string orderBy, string pointer)
        {
            string json = $$"""{ "formatVersion": 2, "list": { "columns": [ { "path": "Name" } ], "orderBy": {{orderBy}} } }""";

            Assert.Equal([(pointer, ReportValidationCodes.UnknownMember)], fixture.Problems("fixture.Widget", ReportKind.List, json));
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """[ { "path": "Kind" } ]""", true, false)]
        [InlineData(/*lang=json,strict*/ """[ { "path": "Kind" }, { "expr": "Price * 2" } ]""", true, false)]
        [InlineData(/*lang=json,strict*/ """[ { "path": "Kind" }, { "expr": "sum(Price)" } ]""", false, false)]
        [InlineData(/*lang=json,strict*/ """[ { "path": "Kind" }, { "expr": "nope(Price)" } ]""", false, true)]
        public void A_totals_row_needs_a_measure(string columns, bool refused, bool invalid)
        {
            // A term that does not type is the compile check's to report, and may be the measure.
            string json = $$"""{ "formatVersion": 2, "summary": { "columns": {{columns}}, "totals": true } }""";
            (string, string)[] engine = invalid ? [("/summary/columns/1/expr", ReportValidationCodes.InvalidExpression)] : [];

            Assert.Equal(refused ? [("/summary/totals", ReportValidationCodes.TotalsNeedMeasure), .. engine] : engine, fixture.Problems("fixture.Widget", ReportKind.Summary, json));
            Assert.Equal(engine, fixture.Problems("fixture.Widget", ReportKind.Summary, json.Replace("\"totals\": true", "\"totals\": false", StringComparison.Ordinal)));
        }

        [Fact]
        public void Attributes_need_a_pivots_only_row_dimension()
        {
            string rows = /*lang=json,strict*/ """{ "formatVersion": 2, "pivot": { "rows": [ { "path": "Parent", "attributes": [ { "path": "Parent.Code" } ] }, { "path": "Code" } ], "columns": [ { "path": "Name", "attributes": [ { "path": "Code" } ] } ], "measures": [ { "expr": "count()" } ] } }""";
            string chart = /*lang=json,strict*/ """{ "formatVersion": 2, "chart": { "type": "bar", "dimensions": [ { "path": "Parent", "attributes": [ { "path": "Parent.Code" } ] } ], "measure": { "expr": "count()" } } }""";

            Assert.Equal(
                [("/pivot/rows/0/attributes", ReportValidationCodes.AttributesNeedOneRow), ("/pivot/columns/0/attributes", ReportValidationCodes.AttributesNeedOneRow)],
                fixture.Problems("fixture.Node", ReportKind.Pivot, rows));
            Assert.Equal([("/chart/dimensions/0/attributes", ReportValidationCodes.AttributesNeedOneRow)], fixture.Problems("fixture.Node", ReportKind.Chart, chart));
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "path": "Parent" }""", /*lang=json,strict*/ """{ "path": "parent.Name" }""", false)]
        [InlineData(/*lang=json,strict*/ """{ "path": "Parent" }""", /*lang=json,strict*/ """{ "expr": "Parent.Id * 2" }""", false)]
        [InlineData(/*lang=json,strict*/ """{ "path": "Parent" }""", /*lang=json,strict*/ """{ "expr": "'constant'" }""", false)]
        [InlineData(/*lang=json,strict*/ """{ "path": "Parent" }""", /*lang=json,strict*/ """{ "path": "Code" }""", true)]
        [InlineData(/*lang=json,strict*/ """{ "path": "Parent" }""", /*lang=json,strict*/ """{ "expr": "Parent.Id + Id" }""", true)]
        [InlineData(/*lang=json,strict*/ """{ "expr": "Id + 0" }""", /*lang=json,strict*/ """{ "path": "Code" }""", true)]
        public void An_attributes_paths_start_with_its_dimensions_path(string dimension, string attribute, bool refused)
        {
            string json = $$"""{ "formatVersion": 2, "pivot": { "rows": [ {{dimension[..^1]}}, "attributes": [ {{attribute}} ] } ], "columns": [], "measures": [ { "expr": "count()" } ] } }""";

            Assert.Equal(refused ? [("/pivot/rows/0/attributes/0", ReportValidationCodes.AttributeNotOfDimension)] : [], fixture.Problems("fixture.Node", ReportKind.Pivot, json));
        }

        [Theory]
        [InlineData("false", true)]
        [InlineData("true", false)]
        public void An_attribute_whose_values_have_no_order_is_refused_on_a_row_that_is_not_a_tree(string tree, bool refused)
        {
            string json = $$"""{ "formatVersion": 2, "pivot": { "rows": [ { "path": "Parent", "tree": {{tree}}, "attributes": [ { "expr": "cast(Parent.Code, 'guid')" } ] } ], "columns": [], "measures": [ { "expr": "count()" } ] } }""";

            ReportValidation validation = fixture.Check("fixture.Node", ReportKind.Pivot, json);

            // A flat row shows the greatest of an attribute's values, which an identifier has none of; a tree's members show each one.
            Assert.Equal(
                refused ? [("/pivot/rows/0/attributes/0", ReportValidationCodes.AttributeNotOrderable, "Guid")] : [],
                validation.Problems.Select(static problem => (problem.Pointer, problem.Code, problem.Arguments.GetValueOrDefault("type"))));
        }

        [Fact]
        public void Drill_columns_are_column_keys_of_the_root()
        {
            string json = /*lang=json,strict*/ """{ "formatVersion": 2, "summary": { "columns": [ { "path": "Kind" } ] }, "drillColumns": [ "Code", "Nope", "CreatedBy.Name", null ] }""";

            Assert.Equal(
                [("/drillColumns/1", ReportValidationCodes.UnknownPath), ("/drillColumns/3", ReportValidationCodes.UnknownMember)],
                fixture.Problems("fixture.Widget", ReportKind.Summary, json));
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "key": "1st" }""", "/parameters/0/key", ReportValidationCodes.ParameterKeyInvalid)]
        [InlineData(/*lang=json,strict*/ """{ "key": "a-b" }""", "/parameters/0/key", ReportValidationCodes.ParameterKeyInvalid)]
        [InlineData(/*lang=json,strict*/ """{ "key": "" }""", "/parameters/0/key", ReportValidationCodes.ParameterKeyInvalid)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Year\n", "type": "Numeric" }""", "/parameters/0/key", ReportValidationCodes.ParameterKeyInvalid)]
        [InlineData(/*lang=json,strict*/ """{ "key": "From", "type": "Decimal" }""", "/parameters/0/type", ReportValidationCodes.UnknownMember)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Who", "type": "String", "entity": "fixture.Widget" }""", "/parameters/0/entity", ReportValidationCodes.ParameterEntityNotNumeric)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Who", "type": "Numeric", "entity": "fixture.WidgetPart" }""", "/parameters/0/entity", ReportValidationCodes.ParameterEntityInvalid)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Who", "entity": "fixture.Nope" }""", "/parameters/0/entity", ReportValidationCodes.ParameterEntityInvalid)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Who", "type": "Numeric", "entity": "fixture.Widget", "display": "integer" }""", "/parameters/0/display", ReportValidationCodes.DisplayIncompatible)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Who", "entity": "fixture.Widget", "format": { "grouping": false } }""", "/parameters/0/format", ReportValidationCodes.DisplayIncompatible)]
        [InlineData(/*lang=json,strict*/ """{ "key": "At", "type": "DateTime", "display": "datetime" }""", "/parameters/0/display", ReportValidationCodes.DisplayIncompatible)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Id", "type": "Guid", "format": { "decimals": 0 } }""", "/parameters/0/format", ReportValidationCodes.DisplayIncompatible)]
        [InlineData(/*lang=json,strict*/ """{ "key": "On", "type": "Date", "display": "month" }""", "/parameters/0/display", ReportValidationCodes.DisplayIncompatible)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Year", "type": "Numeric", "format": { "calendar": "gc" } }""", "/parameters/0/format/calendar", ReportValidationCodes.DisplayIncompatible)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Flag", "type": "Bool", "format": { "dateStyle": "long" } }""", "/parameters/0/format/dateStyle", ReportValidationCodes.DisplayIncompatible)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Kind", "type": "String", "display": "enum" }""", "/parameters/0/display", ReportValidationCodes.EnumSourceInvalid)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Kind", "type": "String", "format": { "enum": "fixture.WidgetKind" } }""", "/parameters/0/format/enum", ReportValidationCodes.EnumSourceInvalid)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Kind", "type": "String", "display": "enum", "format": { "enum": "fixture.Nope" } }""", "/parameters/0/format/enum", ReportValidationCodes.UnknownEnum)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Band", "type": "Numeric", "display": "enum", "format": { "choices": [ { "value": "x" } ] } }""", "/parameters/0/format/choices/0", ReportValidationCodes.ChoiceInvalid)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Label1", "label1": "ok", "label2": "ok", "label3": "x" }""", null, null)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Year", "type": "Numeric", "display": "integer", "format": { "grouping": false } }""", null, null)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Who", "type": "Numeric", "entity": "fixture.Widget" }""", null, null)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Who", "entity": "gl.Center" }""", null, null)]
        [InlineData(/*lang=json,strict*/ """{ "key": "On", "type": "Date", "display": "date", "format": { "calendar": "uq", "dateStyle": "long" } }""", null, null)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Month", "type": "Numeric", "display": "monthName", "format": { "calendar": "et" } }""", null, null)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Flag", "type": "Bool", "display": "enum", "format": { "choices": [ { "value": true, "label1": "On" } ] } }""", null, null)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Lang", "type": "String", "display": "enum", "format": { "enum": "core.Language" } }""", null, null)]
        [InlineData(/*lang=json,strict*/ """{ "key": "Z_9", "type": "DateTimeOffset" }""", null, null)]
        public void A_parameters_key_type_entity_and_display_follow_the_parameter_rules(string parameter, string? pointer, string? code)
        {
            string json = $$"""{ "formatVersion": 2, "parameters": [ {{parameter}} ], "list": { "columns": [ { "path": "Name" } ] } }""";

            Assert.Equal(pointer is null ? [] : [(pointer, code!)], fixture.Problems("fixture.Widget", ReportKind.List, json));
        }

        [Fact]
        public void A_parameter_key_is_at_most_64_characters_and_unique_ignoring_case()
        {
            string json = $$"""{ "formatVersion": 2, "parameters": [ { "key": "From" }, { "key": "{{new string('k', 64)}}" }, { "key": "{{new string('k', 65)}}" }, { "key": "FROM" } ], "list": { "columns": [ { "path": "Name" } ] } }""";

            ReportValidation validation = fixture.Check("fixture.Widget", ReportKind.List, json);

            Assert.Equal(
                [("/parameters/2/key", ReportValidationCodes.ParameterKeyInvalid), ("/parameters/3/key", ReportValidationCodes.ParameterKeyDuplicate)],
                validation.Problems.Select(static problem => (problem.Pointer, problem.Code)));
            Assert.Equal("FROM", validation.Problems[1].Arguments["key"]);
        }

        [Fact]
        public void An_expression_types_under_its_parameters_types_stated_or_inferred()
        {
            // The column's type comes from the parameter's, stated or inferred from its use, so the
            // date display is refused; a second parameter it does not use leaves its typing alone.
            string json = /*lang=json,strict*/ """{ "formatVersion": 2, "parameters": [ { "key": "Limit", "type": "Numeric" }, { "key": "Unused", "type": "String" } ], "list": { "columns": [ { "expr": "@Limit + Price", "display": "date" } ] } }""";
            string untyped = /*lang=json,strict*/ """{ "formatVersion": 2, "parameters": [ { "key": "Limit" } ], "list": { "columns": [ { "expr": "@Limit + Price", "display": "date" } ] } }""";

            Assert.Equal([("/list/columns/0/display", ReportValidationCodes.DisplayIncompatible)], fixture.Problems("fixture.Widget", ReportKind.List, json));
            Assert.Equal([("/list/columns/0/display", ReportValidationCodes.DisplayIncompatible)], fixture.Problems("fixture.Widget", ReportKind.List, untyped));
        }

        [Fact]
        public void Save_stores_a_bare_path_expression_as_its_path_and_a_parameter_type_in_its_spelling()
        {
            string json = /*lang=json,strict*/ """
                {
                  "formatVersion": 2,
                  "parameters": [ { "key": "Min", "type": "numeric" } ],
                  "summary": { "columns": [ { "expr": " ( Code ) ", "label1": "Who" }, { "expr": "Price + 1" }, { "expr": "[DueOn]" }, { "expr": "Name" }, { "expr": "sum(Price)" }, { "expr": "Price" } ], "having": "sum(Price) > @Min" }
                }
                """;

            ReportValidation validation = fixture.Check("fixture.Widget", ReportKind.Summary, json);

            Assert.Empty(validation.Problems);
            Assert.NotNull(validation.Rewritten);
            ReportDocument stored = JsonSerializer.Deserialize<ReportDocument>(validation.Rewritten, TellmaJson.Options)!;
            Assert.Equal("Numeric", stored.Parameters![0].Type);
            Assert.Equal(
                [("Code", null), (null, "Price + 1"), ("DueOn", null), (null, "Name"), (null, "sum(Price)"), ("Price", null)],
                stored.Summary!.Columns.Select(static column => (column.Path, column.Expr)));
            Assert.Equal("Who", stored.Summary.Columns[0].Label1);
            Assert.Equal(validation.Document, stored with { Parameters = validation.Document!.Parameters, Summary = validation.Document.Summary });
        }

        [Fact]
        public void The_stored_form_validates_to_itself()
        {
            string json = /*lang=json,strict*/ """{ "formatVersion": 2, "parameters": [ { "key": "Min", "type": "bool" } ], "summary": { "columns": [ { "expr": "Code" }, { "expr": "(DueOn)", "display": "month" }, { "expr": "Kind" }, { "expr": "sum(Price)" } ] } }""";

            ReportValidation first = fixture.Check("fixture.Widget", ReportKind.Summary, json);
            ReportValidation second = fixture.Check("fixture.Widget", ReportKind.Summary, first.Rewritten!);

            Assert.Empty(first.Problems);
            Assert.NotNull(first.Rewritten);
            Assert.Empty(second.Problems);
            Assert.Null(second.Rewritten);
            Assert.Equal(first.Rewritten, JsonSerializer.Serialize(second.Document, TellmaJson.Options));
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "expr": "Name", "display": "enum", "format": { "choices": [ { "value": "a", "label1": "A" } ] } }""")]
        [InlineData(/*lang=json,strict*/ """{ "expr": "Name" }""")]
        [InlineData(/*lang=json,strict*/ """{ "expr": "Kind" }""")]
        [InlineData(/*lang=json,strict*/ """{ "expr": "CreatedBy.Name" }""")]
        public void A_bare_path_expression_the_path_would_read_or_display_otherwise_stays_an_expression(string column)
        {
            // A multilingual name is one text, the reader's, as an expression and groups by all its
            // slots as a path; an enum property displays as text as an expression and by its labels
            // as a path.
            ReportValidation validation = fixture.Check("fixture.Widget", ReportKind.List, List(column));

            Assert.Empty(validation.Problems);
            Assert.Null(validation.Rewritten);
        }

        [Fact]
        public void The_rules_judge_the_document_as_written_so_each_pointer_names_what_its_author_wrote()
        {
            // As written, the term is an expression: no rule about image columns or paths applies to
            // it, and the engine reports what it finds in it at the expression.
            string json = /*lang=json,strict*/ """{ "formatVersion": 2, "summary": { "columns": [ { "expr": "Kind", "display": "date" }, { "expr": "Image" } ] } }""";

            IReadOnlyList<(string Pointer, string Code)> problems = fixture.Problems("fixture.Widget", ReportKind.Summary, json);

            Assert.Equal([("/summary/columns/0/display", ReportValidationCodes.DisplayIncompatible), ("/summary/columns/1/expr", ReportValidationCodes.InvalidExpression)], problems);
        }

        [Fact]
        public void A_stored_form_over_256_KiB_is_refused_though_the_document_as_written_is_not()
        {
            // The platform's encoder writes an apostrophe as six bytes, so the normalized text grows.
            string label = new('\'', ReportValidator.MaxLabelLength);
            string column = $$"""{ "path": "Code", "label1": "{{label}}", "label2": "{{label}}", "label3": "{{label}}" }""";
            string json = List(string.Join(", ", Enumerable.Repeat(column, 99).Prepend(/*lang=json,strict*/ """{ "expr": "Code" }""")));

            ReportValidation validation = fixture.Check("fixture.Widget", ReportKind.List, json);

            Assert.True(System.Text.Encoding.UTF8.GetByteCount(json) < ReportDocuments.MaxSize);
            ReportProblem problem = Assert.Single(validation.Problems);
            Assert.Equal(("", ReportValidationCodes.TooLarge, ReportDocuments.MaxSize), (problem.Pointer, problem.Code, problem.Arguments["max"]));
            Assert.Null(validation.Rewritten);
        }

        [Fact]
        public void A_bare_path_attribute_and_dimension_are_stored_as_paths_too_but_a_navigation_is_no_expression()
        {
            // A navigation is no value, so as an expression the engine refuses it; as a path it is a dimension.
            string pivot = /*lang=json,strict*/ """{ "formatVersion": 2, "pivot": { "rows": [ { "path": "Parent", "attributes": [ { "expr": "Parent.Code" } ] } ], "columns": [ { "expr": "Code" } ], "measures": [ { "expr": "count()" } ] } }""";
            string chart = /*lang=json,strict*/ """{ "formatVersion": 2, "chart": { "type": "bar", "dimensions": [ { "expr": "Price" } ], "measure": { "expr": "count()" } } }""";
            string navigation = /*lang=json,strict*/ """{ "formatVersion": 2, "pivot": { "rows": [ { "expr": "Parent" } ], "columns": [], "measures": [ { "expr": "count()" } ] } }""";

            ReportValidation pivoted = fixture.Check("fixture.Node", ReportKind.Pivot, pivot);
            ReportValidation charted = fixture.Check("fixture.Widget", ReportKind.Chart, chart);

            Assert.Empty(pivoted.Problems);
            ReportDimension row = pivoted.Document!.Pivot!.Rows[0];
            Assert.Equal(("Parent.Code", null), (row.Attributes![0].Path, row.Attributes[0].Expr));
            Assert.Equal(("Code", null), (pivoted.Document.Pivot.Columns[0].Path, pivoted.Document.Pivot.Columns[0].Expr));
            Assert.Empty(charted.Problems);
            Assert.Equal("Price", charted.Document!.Chart!.Dimensions[0].Path);
            Assert.Equal([("/pivot/rows/0/expr", ReportValidationCodes.InvalidExpression)], fixture.Problems("fixture.Node", ReportKind.Pivot, navigation));
        }

        [Fact]
        public void A_document_that_needs_no_normalizing_is_not_rewritten()
        {
            ReportValidation validation = fixture.Check("fixture.Widget", ReportKind.List, List("""{ "path": "Name" }, { "expr": "Price * 2" }"""));

            Assert.Empty(validation.Problems);
            Assert.Null(validation.Rewritten);
        }

        [Fact]
        public void A_document_under_an_unknown_root_is_checked_for_everything_the_root_does_not_decide()
        {
            string json = /*lang=json,strict*/ """{ "formatVersion": 2, "parameters": [ { "key": "1x" } ], "list": { "columns": [ { "path": "Name", "display": "date" } ], "top": 0 } }""";

            Assert.Equal(
                [("", ReportValidationCodes.UnknownRoot), ("/parameters/0/key", ReportValidationCodes.ParameterKeyInvalid), ("/list/top", ReportValidationCodes.TopOutOfRange)],
                fixture.Problems("fixture.Nope", ReportKind.List, json));
        }

        /// <summary>A list document over some columns.</summary>
        /// <param name="columns">The columns' JSON, comma-separated.</param>
        /// <param name="drill">The drill-through columns' JSON; none when null.</param>
        /// <returns>The document.</returns>
        private static string List(string columns, string? drill = null)
        {
            string drillColumns = drill is null ? string.Empty : $$""", "drillColumns": {{drill}}""";
            return $$"""{ "formatVersion": 2, "list": { "columns": [ {{columns}} ] }{{drillColumns}} }""";
        }
    }
}
