// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;

namespace Tellma.Core.Tests.Reports
{
    /// <summary>
    ///     Save's compile check: each kind's statement compiled as a run compiles it, the engine's
    ///     problems at the member the author wrote; and the parameters normalized from how the
    ///     expressions use them: added, removed, typed, given an entity, and checked against what is
    ///     stated; and the defaults compiled as one constant statement.
    /// </summary>
    /// <param name="fixture">The composed platform.</param>
    public sealed class ReportCompileCheckTests(ReportValidatorFixture fixture) : IClassFixture<ReportValidatorFixture>
    {
        // --- The engine's grouping rules, at the member ---

        [Theory]
        [InlineData(ReportKind.List, /*lang=json,strict*/ """{ "list": { "columns": [ { "path": "Code" }, { "expr": "sum(Price)" } ] } }""", "/list/columns/1/expr", "QX4002", 10)]
        [InlineData(ReportKind.Summary, /*lang=json,strict*/ """{ "summary": { "columns": [ { "path": "Kind" }, { "expr": "count()" } ], "orderBy": [ { "expr": "Price" } ] } }""", "/summary/orderBy/0/expr", "QX4005", 5)]
        [InlineData(ReportKind.Summary, /*lang=json,strict*/ """{ "summary": { "columns": [ { "path": "Kind" }, { "expr": "sum(Price) + Price" } ] } }""", "/summary/columns/1/expr", "QX4007", 18)]
        [InlineData(ReportKind.Summary, /*lang=json,strict*/ """{ "summary": { "columns": [ { "path": "Kind" }, { "expr": "sum(Price) + Price" } ], "totals": true } }""", "/summary/columns/1/expr", "QX4011", 18)]
        [InlineData(ReportKind.Summary, /*lang=json,strict*/ """{ "summary": { "columns": [ { "path": "Kind" }, { "expr": "sum(Price) % 2" } ], "totals": true } }""", "/summary/columns/1/expr", "QX4010", 14)]
        [InlineData(ReportKind.Pivot, /*lang=json,strict*/ """{ "pivot": { "rows": [ { "path": "Kind" } ], "columns": [], "measures": [ { "expr": "sum(Price) % 2" } ] } }""", "/pivot/measures/0/expr", "QX4010", 14)]
        [InlineData(ReportKind.Pivot, /*lang=json,strict*/ """{ "pivot": { "rows": [ { "path": "Kind" } ], "columns": [], "measures": [ { "path": "Price" } ] } }""", "/pivot/measures/0/path", "QX4011", 5)]
        public void A_term_the_kinds_grouping_refuses_is_an_invalid_expression_at_the_term(ReportKind kind, string block, string pointer, string code, int length)
        {
            string json = "{ \"formatVersion\": 1, " + block[1..];

            ReportProblem problem = Assert.Single(fixture.Check("fixture.Widget", kind, json).Problems);

            // A measure that cannot be rolled up is refused as a measure, which replaces the grouping complaint.
            Assert.Equal(
                (pointer, ReportValidationCodes.InvalidExpression, code, 0, length),
                (problem.Pointer, problem.Code, problem.Arguments["code"], problem.Arguments["start"], problem.Arguments["length"]));
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public void A_measure_C_sharp_cannot_roll_up_is_refused_only_when_totals_roll_it_up(bool totals)
        {
            string json = $$"""{ "formatVersion": 1, "summary": { "columns": [ { "path": "Kind" }, { "expr": "sum(Price) % 2" } ], "totals": {{(totals ? "true" : "false")}} } }""";

            IReadOnlyList<(string Pointer, string Code)> problems = fixture.Problems("fixture.Widget", ReportKind.Summary, json);

            Assert.Equal(totals ? [("/summary/columns/1/expr", ReportValidationCodes.InvalidExpression)] : [], problems);
        }

        [Fact]
        public void A_refused_construct_carries_the_engines_own_arguments()
        {
            string json = /*lang=json,strict*/ """{ "formatVersion": 1, "pivot": { "rows": [ { "path": "Kind" } ], "columns": [], "measures": [ { "expr": "count()" }, { "expr": "sum(Price) % 2" } ] } }""";

            ReportProblem problem = Assert.Single(fixture.Check("fixture.Widget", ReportKind.Pivot, json).Problems);

            Assert.Equal("%", problem.Arguments["construct"]);
            Assert.Equal("/pivot/measures/1/expr", problem.Pointer);
        }

        [Fact]
        public void A_list_of_the_most_columns_each_a_deep_navigation_in_every_language_compiles()
        {
            // Each column expands into a key and three name twins, behind a grandchild's identity columns.
            string columns = string.Join(", ", Enumerable.Repeat(/*lang=json,strict*/ """{ "path": "WidgetPart.Widget.CreatedBy" }""", ReportValidator.MaxListColumns));
            string json = $$"""{ "formatVersion": 1, "list": { "columns": [ {{columns}} ] } }""";

            ReportValidation validation = fixture.Check("fixture.WidgetPartNote", ReportKind.List, json);

            Assert.Empty(validation.Problems);
        }

        // --- The report's ceilings, wherever a text is written ---

        [Theory]
        [InlineData("column")]
        [InlineData("orderBy")]
        [InlineData("filter")]
        public void A_term_past_the_engines_default_length_is_read_under_the_report_ceilings(string member)
        {
            // One item longer than the engine's default ceiling, which the report's ceilings admit wherever it is written.
            string text = JsonSerializer.Serialize("Code = '" + new string('x', QueryexLimits.Default.MaxInputLength) + "'");
            string json = member switch
            {
                "column" => $$"""{ "formatVersion": 1, "list": { "columns": [ { "expr": {{text}} } ] } }""",
                "orderBy" => $$"""{ "formatVersion": 1, "list": { "columns": [ { "path": "Code" } ], "orderBy": [ { "expr": {{text}} } ] } }""",
                _ => $$"""{ "formatVersion": 1, "filter": {{text}}, "list": { "columns": [ { "path": "Code" } ] } }""",
            };

            Assert.Empty(fixture.Problems("fixture.Widget", ReportKind.List, json));
        }

        [Fact]
        public void A_select_past_the_report_ceiling_on_its_length_is_refused_at_the_column_that_crosses_it()
        {
            // Each column within the ceiling alone; the two together, behind the root's key, past it.
            int half = QueryexProfiles.ReportLimits.MaxInputLength / 2;
            string first = "Code = '" + new string('x', half) + "'";
            string second = "Code = '" + new string('y', half) + "'";
            string json = $$"""{ "formatVersion": 1, "list": { "columns": [ { "expr": {{JsonSerializer.Serialize(first)}} }, { "expr": {{JsonSerializer.Serialize(second)}} } ] } }""";

            ReportProblem problem = Assert.Single(fixture.Check("fixture.Widget", ReportKind.List, json).Problems);

            Assert.Equal(
                ("/list/columns/1/expr", ReportValidationCodes.InvalidExpression, "QX5001", 0, second.Length),
                (problem.Pointer, problem.Code, problem.Arguments["code"], problem.Arguments["start"], problem.Arguments["length"]));
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public void A_tree_rows_attributes_past_the_list_ceiling_are_refused_where_discovery_stops(bool parameter)
        {
            // Each attribute is valid alone and the statement selects none of them, but discovery reads them all beside the tree's key.
            int count = QueryexProfiles.ReportLimits.MaxListItems + 1;
            string attributes = string.Join(", ", Enumerable.Range(0, count).Select(index => $$"""{ "expr": "Parent.Id + {{index}}" }"""));
            if (parameter)
            {
                attributes += """, { "expr": "Parent.Id + @X" }""";
            }

            string json = $$"""{ "formatVersion": 1, "parameters": [ { "key": "X", "type": "Numeric" } ], "pivot": { "rows": [ { "path": "Parent", "attributes": [ {{attributes}} ] } ], "columns": [], "measures": [ { "expr": "count()" } ] } }""";

            ReportValidation validation = fixture.Check("fixture.Node", ReportKind.Pivot, json);
            Assert.True(ReportDocuments.TryParse(json, out ReportDocument? document, out _));
            ReportPlanning planning = fixture.Compiler.Plan(new ReportPlanRequest("fixture.Node", ReportKind.Pivot, document!, MultilingualShape.All, 1, QueryexLanguage.Version));

            // Discovery reads the key, then the first 511 attributes: the next one crosses the ceiling. The tree's member
            // statement selects the id, the parent id and the display name before the same attributes, so it crosses
            // three earlier. A parameter after either is not reported unknown.
            Assert.Equal(
                [
                    ("/pivot/rows/0/attributes/511/expr", ReportValidationCodes.InvalidExpression, "QX5005"),
                    ("/pivot/rows/0/attributes/509/expr", ReportValidationCodes.InvalidExpression, "QX5005"),
                ],
                validation.Problems.Select(static problem => (problem.Pointer, problem.Code, problem.Arguments["code"])));
            Assert.False(planning.Plan!.ReadInFull);
            Assert.False(planning.Plan.Complete);
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """[ { "expr": "Code" }, { "term": 0 } ]""")]
        [InlineData(/*lang=json,strict*/ """[ { "term": 0 }, { "term": 0, "desc": true } ]""")]
        public void A_problem_in_an_ordering_that_names_a_column_is_at_the_ordering(string orderBy)
        {
            string json = $$"""{ "formatVersion": 1, "list": { "columns": [ { "path": "Code" } ], "orderBy": {{orderBy}} } }""";

            ReportProblem problem = Assert.Single(fixture.Check("fixture.Widget", ReportKind.List, json).Problems);

            // The column is fine; the second ordering repeats the first, and the entry holds no text to span.
            Assert.Equal(
                ("/list/orderBy/1", "QX4008", 0, 0),
                (problem.Pointer, problem.Arguments["code"], problem.Arguments["start"], problem.Arguments["length"]));
        }

        // --- Parameters added, removed and typed ---

        [Fact]
        public void Save_adds_a_referenced_parameter_types_an_untyped_one_and_removes_an_unreferenced_one()
        {
            string json = /*lang=json,strict*/ """
                {
                  "formatVersion": 1,
                  "parameters": [ { "key": "Unused", "type": "String" }, { "key": "on", "label1": "From" } ],
                  "filter": "Price > @Min and DueOn >= @On",
                  "list": { "columns": [ { "path": "Code" } ] }
                }
                """;

            ReportValidation validation = fixture.Check("fixture.Widget", ReportKind.List, json);

            // The listed one keeps its place, its spelling and its label; the added one is optional and labelled with its key.
            Assert.Empty(validation.Problems);
            Assert.Equal(
                [new ReportParameter("on", "From", null, null, null, null, null, "Date", null, null, null), new ReportParameter("Min", "Min", null, null, null, null, null, "Numeric", null, null, null)],
                Stored(validation).Parameters!);
        }

        [Fact]
        public void A_parameter_referenced_only_in_a_having_or_an_ordering_is_kept()
        {
            string json = /*lang=json,strict*/ """{ "formatVersion": 1, "summary": { "columns": [ { "path": "Kind" }, { "expr": "sum(Price)" } ], "having": "sum(Price) > @Min", "orderBy": [ { "expr": "sum(Price) * @Weight" } ] } }""";

            ReportValidation validation = fixture.Check("fixture.Widget", ReportKind.Summary, json);

            Assert.Empty(validation.Problems);
            Assert.Equal(["Min", "Weight"], Stored(validation).Parameters!.Select(static parameter => parameter.Key));
        }

        [Fact]
        public void A_parameter_referenced_only_in_a_trees_attribute_is_kept_and_one_the_list_lacks_is_added()
        {
            string json = /*lang=json,strict*/ """
                {
                  "formatVersion": 1,
                  "parameters": [ { "key": "X", "type": "Numeric" } ],
                  "pivot": { "rows": [ { "path": "Parent", "attributes": [ { "expr": "Parent.Id = @X or Parent.Id = @Y" } ] } ], "columns": [], "measures": [ { "expr": "count()" } ] }
                }
                """;

            ReportValidation validation = fixture.Check("fixture.Node", ReportKind.Pivot, json);

            // The tree's members carry the attribute, so the statement never selects it; what it references is still the document's.
            Assert.DoesNotContain("@", fixture.Plan("fixture.Node", ReportKind.Pivot, json).Select, StringComparison.Ordinal);
            Assert.Empty(validation.Problems);
            Assert.Equal([("X", "Numeric"), ("Y", "Numeric")], Stored(validation).Parameters!.Select(static parameter => (parameter.Key, parameter.Type)));
        }

        [Fact]
        public void A_parameter_no_expression_constrains_needs_a_stated_type()
        {
            string json = /*lang=json,strict*/ """{ "formatVersion": 1, "parameters": [ { "key": "A" }, { "key": "C", "type": "Numeric" } ], "filter": "@A = @B and @C = @C", "list": { "columns": [ { "path": "Code" } ] } }""";

            ReportValidation validation = fixture.Check("fixture.Widget", ReportKind.List, json);

            // A listed one is reported at its entry, an added one where it is first used.
            Assert.Equal(
                [("/parameters/0", ReportValidationCodes.ParameterTypeRequired, "A"), ("/filter", ReportValidationCodes.ParameterTypeRequired, "B")],
                validation.Problems.Select(static problem => (problem.Pointer, problem.Code, (string)problem.Arguments["key"]!)));
        }

        [Fact]
        public void A_stated_type_must_be_the_inferred_one()
        {
            string json = /*lang=json,strict*/ """{ "formatVersion": 1, "parameters": [ { "key": "On", "type": "String" } ], "filter": "DueOn >= @On", "list": { "columns": [ { "path": "Code" } ] } }""";

            ReportProblem problem = Assert.Single(fixture.Check("fixture.Widget", ReportKind.List, json).Problems);

            // The engine never coerces a parameter, and the expression's own complaint is not repeated.
            Assert.Equal(("/parameters/0/type", ReportValidationCodes.ParameterTypeIncompatible), (problem.Pointer, problem.Code));
            Assert.Equal(("On", "String", "Date"), (problem.Arguments["key"], problem.Arguments["type"], problem.Arguments["inferred"]));
        }

        [Fact]
        public void Conflicting_uses_of_an_untyped_parameter_are_reported_at_each_use()
        {
            string json = /*lang=json,strict*/ """{ "formatVersion": 1, "filter": "Price > @P and DueOn > @P", "list": { "columns": [ { "path": "Code" } ] } }""";

            ReportValidation validation = fixture.Check("fixture.Widget", ReportKind.List, json);

            Assert.Equal(
                [("/filter", "QX3400", 8, "QxNumeric"), ("/filter", "QX3400", 23, "QxDate")],
                validation.Problems.Select(static problem => (problem.Pointer, (string)problem.Arguments["code"]!, (int)problem.Arguments["start"]!, (string)problem.Arguments["type"]!)));
            Assert.All(validation.Problems, static problem => Assert.Equal(ReportValidationCodes.InvalidExpression, problem.Code));
        }

        [Fact]
        public void An_added_parameter_whose_key_is_not_a_valid_key_is_refused_where_it_is_used()
        {
            string key = "K" + new string('k', 64);
            string json = $$"""{ "formatVersion": 1, "filter": "Price > @{{key}}", "list": { "columns": [ { "path": "Code" } ] } }""";

            ReportProblem problem = Assert.Single(fixture.Check("fixture.Widget", ReportKind.List, json).Problems);

            Assert.Equal(("/filter", ReportValidationCodes.ParameterKeyInvalid, key), (problem.Pointer, problem.Code, problem.Arguments["key"]));
        }

        [Fact]
        public void Parameters_added_past_the_cap_are_refused_at_the_list()
        {
            string uses = string.Join(" and ", Enumerable.Range(0, 21).Select(static index => $"Price > @P{index}"));
            string json = $$"""{ "formatVersion": 1, "filter": "{{uses}}", "list": { "columns": [ { "path": "Code" } ] } }""";

            ReportProblem problem = Assert.Single(fixture.Check("fixture.Widget", ReportKind.List, json).Problems);

            Assert.Equal(("/parameters", ReportValidationCodes.TermCount), (problem.Pointer, problem.Code));
        }

        // --- Entities implied by what a parameter is compared with ---

        [Theory]
        [InlineData("fixture.Widget", "CreatedById = @Who", "core.User")]
        [InlineData("fixture.Widget", "@Who = CreatedBy.Id", "core.User")]
        [InlineData("fixture.WidgetPart", "WidgetId = @Who", "fixture.Widget")]
        [InlineData("fixture.Widget", "Id = @Who", "fixture.Widget")]
        [InlineData("fixture.Widget", "Price = @Who", null)]
        [InlineData("fixture.WidgetPart", "Id = @Who", null)]
        public void A_parameter_compared_with_a_key_or_a_foreign_key_takes_the_entity_it_points_at(string root, string filter, string? entity)
        {
            // A child entity is not one a picker can list.
            string json = $$"""{ "formatVersion": 1, "filter": "{{filter}}", "list": { "columns": [ { "path": "Id" } ] } }""";

            ReportValidation validation = fixture.Check(root, ReportKind.List, json);

            Assert.Empty(validation.Problems);
            ReportParameter parameter = Assert.Single(Stored(validation).Parameters!);
            Assert.Equal(("Numeric", entity), (parameter.Type, parameter.Entity));
        }

        [Theory]
        [InlineData("core.User", null)]
        [InlineData("fixture.Widget", ReportValidationCodes.ParameterEntityIncompatible)]
        public void A_stated_entity_must_be_the_implied_one(string entity, string? code)
        {
            string json = $$"""{ "formatVersion": 1, "parameters": [ { "key": "Who", "entity": "{{entity}}" } ], "filter": "CreatedById = @Who", "list": { "columns": [ { "path": "Code" } ] } }""";

            ReportValidation validation = fixture.Check("fixture.Widget", ReportKind.List, json);

            Assert.Equal(code is null ? [] : [("/parameters/0/entity", code)], validation.Problems.Select(static problem => (problem.Pointer, problem.Code)));
            if (code is not null)
            {
                Assert.Equal(("Who", "fixture.Widget", "core.User"), (validation.Problems[0].Arguments["key"], validation.Problems[0].Arguments["entity"], validation.Problems[0].Arguments["inferred"]));
            }
        }

        [Fact]
        public void A_stated_entity_stands_where_none_is_implied()
        {
            string json = /*lang=json,strict*/ """{ "formatVersion": 1, "parameters": [ { "key": "Who", "type": "Numeric", "entity": "core.User" } ], "filter": "CreatedById = @Who or Price = @Who", "list": { "columns": [ { "path": "Code" } ] } }""";

            ReportValidation validation = fixture.Check("fixture.Widget", ReportKind.List, json);

            Assert.Empty(validation.Problems);
            Assert.Equal("core.User", Stored(validation).Parameters![0].Entity);
        }

        [Fact]
        public void A_parameter_with_a_display_of_its_own_takes_no_implied_entity()
        {
            // An entity picker has no number display, so inferring one would store a document save refuses.
            string json = /*lang=json,strict*/ """{ "formatVersion": 1, "parameters": [ { "key": "Who", "display": "integer" } ], "filter": "CreatedById = @Who", "list": { "columns": [ { "path": "Code" } ] } }""";

            ReportValidation validation = fixture.Check("fixture.Widget", ReportKind.List, json);

            Assert.Empty(validation.Problems);
            Assert.Equal(("Numeric", null), (Stored(validation).Parameters![0].Type, Stored(validation).Parameters![0].Entity));
        }

        // --- Defaults ---

        [Fact]
        public void Each_default_is_compiled_as_a_constant_of_its_parameters_type_and_reported_at_the_default()
        {
            string json = /*lang=json,strict*/ """
                {
                  "formatVersion": 1,
                  "parameters": [ { "key": "Min", "default": "Price" }, { "key": "On", "default": "'x'" }, { "key": "C", "default": "@Min" }, { "key": "From", "default": "'2026-01-01'" }, { "key": "To", "default": "startOfMonth(today(), 'uq')" } ],
                  "filter": "Price > @Min and DueOn >= @On and Code = @C and DueOn >= @From and DueOn < @To",
                  "list": { "columns": [ { "path": "Code" } ] }
                }
                """;

            ReportValidation validation = fixture.Check("fixture.Widget", ReportKind.List, json);

            // A path, a text that is no date, and a parameter; a date literal coerces.
            Assert.Equal(
                [("/parameters/0/default", "QX4009"), ("/parameters/1/default", "QX3200"), ("/parameters/2/default", "QX3007")],
                validation.Problems.Select(static problem => (problem.Pointer, (string)problem.Arguments["code"]!)));
        }

        [Fact]
        public void A_default_of_a_removed_parameter_is_not_compiled()
        {
            string json = /*lang=json,strict*/ """{ "formatVersion": 1, "parameters": [ { "key": "Gone", "type": "Numeric", "default": "Price" } ], "list": { "columns": [ { "path": "Code" } ] } }""";

            ReportValidation validation = fixture.Check("fixture.Widget", ReportKind.List, json);

            Assert.Empty(validation.Problems);
            Assert.Null(Stored(validation).Parameters);
        }

        // --- The version the check compiles under ---

        [Fact]
        public void The_check_compiles_a_new_document_under_the_current_version()
        {
            ReportValidation validation = fixture.Check("fixture.Widget", ReportKind.List, /*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "path": "Code" } ] } }""");

            Assert.Equal(QueryexLanguage.Version, validation.QueryexVersion);
        }

        /// <summary>The document as save stores it.</summary>
        /// <param name="validation">The validation.</param>
        /// <returns>The stored document: the rewritten form when normalizing changed it, else the document as bound.</returns>
        private static ReportDocument Stored(ReportValidation validation)
        {
            return validation.Rewritten is string rewritten
                ? JsonSerializer.Deserialize<ReportDocument>(rewritten, TellmaJson.Options)!
                : validation.Document!;
        }
    }
}
