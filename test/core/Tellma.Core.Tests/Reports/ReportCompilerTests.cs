// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;
using Tellma.Core.Tests.Crud.Query;
using Tellma.Core.Tests.Infrastructure;

namespace Tellma.Core.Tests.Reports
{
    /// <summary>
    ///     The compiler's plans over the fixture model: each term's select items by its kind and the
    ///     tenant's shape, a list's identity columns, the ordering in the active slot, a page's take
    ///     within the top, a summary's totals partials and probe, a chart's statement and a pivot's
    ///     leaf statement; and where a problem in a planned statement lands in the document.
    /// </summary>
    public sealed class ReportCompilerTests(ReportValidatorFixture fixture) : IClassFixture<ReportValidatorFixture>
    {
        // --- Select items by term kind and shape ---

        [Theory]
        [InlineData(MultilingualShape.Primary, "[Id], [Name1]", "1")]
        [InlineData(MultilingualShape.PrimaryAndSecondary, "[Id], [Name1], [Name2]", "1,2")]
        [InlineData(MultilingualShape.All, "[Id], [Name1], [Name2], [Name3]", "1,2,3")]
        public void A_text_term_selects_every_twin_the_shape_admits(MultilingualShape shape, string select, string ordinals)
        {
            ReportPlan plan = fixture.Plan("fixture.Widget", ReportKind.List, List(/*lang=json,strict*/ """{ "path": "Name" }"""), shape);

            Assert.Equal(select, plan.Select);
            Assert.Equal(ordinals, string.Join(',', plan.ColumnOrdinals[0]));
        }

        [Fact]
        public void A_list_selects_a_value_its_path_a_navigation_its_key_and_display_name_and_a_blob_its_key_and_detail()
        {
            ReportPlan plan = fixture.Plan(
                "fixture.Widget",
                ReportKind.List,
                List("""{ "path": "Price" }, { "path": "CreatedBy" }, { "path": "Image" }, { "expr": "Price * 2" }, { "path": "kind" }"""),
                MultilingualShape.PrimaryAndSecondary);

            // The root's key first; then each term's items, the expression as written and every path in the schema's spelling.
            Assert.Equal("[Id], [Price], [CreatedBy].[Id], [CreatedBy].[Name1], [CreatedBy].[Name2], [ImageId], [Image].[Variants], Price * 2, [Kind]", plan.Select);
            Assert.Equal(["1", "2,3,4", "5,6", "7", "8"], plan.ColumnOrdinals.Select(static ordinals => string.Join(',', ordinals)));
            Assert.Equal(
                [ReportTermKind.Value, ReportTermKind.Navigation, ReportTermKind.Image, ReportTermKind.Expression, ReportTermKind.Value],
                plan.Terms.Select(static term => term.Kind));
        }

        [Fact]
        public void A_file_term_selects_its_key_and_its_file_name()
        {
            ReportPlan plan = fixture.Plan("fixture.BlobOwner", ReportKind.List, List(/*lang=json,strict*/ """{ "path": "File" }"""));

            Assert.Equal("[Id], [FileId], [File].[FileName]", plan.Select);
        }

        [Fact]
        public void A_grouping_kind_groups_a_navigation_by_its_key_and_reads_its_display_name_as_aggregates()
        {
            ReportPlan plan = fixture.Plan("fixture.Widget", ReportKind.Summary, Summary("""{ "path": "CreatedBy" }, { "path": "Name" }, { "expr": "count()" }"""), MultilingualShape.PrimaryAndSecondary);

            Assert.Equal("[CreatedBy].[Id], max([CreatedBy].[Name1]), max([CreatedBy].[Name2]), [Name1], [Name2], count()", plan.Select);
            Assert.Equal(["0,1,2", "3,4", "5"], plan.ColumnOrdinals.Select(static ordinals => string.Join(',', ordinals)));
            Assert.Null(plan.Identity);
            Assert.True(plan.Aggregate);
        }

        // --- Identity columns ---

        [Fact]
        public void A_top_level_roots_list_opens_its_own_record()
        {
            ReportPlan plan = fixture.Plan("fixture.Widget", ReportKind.List, List(/*lang=json,strict*/ """{ "path": "Code" }"""));

            Assert.Equal(new ReportPlanIdentity(0, "fixture.Widget", null, null, null, null), plan.Identity);
        }

        [Fact]
        public void A_child_roots_list_selects_its_owners_key_and_opens_the_owner_on_its_collection()
        {
            ReportPlan plan = fixture.Plan("fixture.WidgetPart", ReportKind.List, List(/*lang=json,strict*/ """{ "path": "Ordinal" }"""));

            Assert.Equal("[Id], [Widget].[Id], [Ordinal]", plan.Select);
            Assert.Equal(new ReportPlanIdentity(0, "fixture.WidgetPart", 1, "fixture.Widget", "Parts", null), plan.Identity);
            Assert.Equal("2", string.Join(',', plan.ColumnOrdinals[0]));
        }

        [Fact]
        public void A_grandchild_roots_list_selects_its_parents_key_and_its_top_level_owners_key()
        {
            ReportPlan plan = fixture.Plan("fixture.WidgetPartNote", ReportKind.List, List(/*lang=json,strict*/ """{ "path": "Text" }"""));

            // The link opens the intermediate child in its top-level owner, on the owner's collection.
            Assert.Equal("[Id], [WidgetPart].[Id], [WidgetPart].[Widget].[Id], [Text]", plan.Select);
            Assert.Equal(new ReportPlanIdentity(0, "fixture.WidgetPartNote", 2, "fixture.Widget", "Parts", 1), plan.Identity);
        }

        // --- Ordering per active slot ---

        [Theory]
        [InlineData(1, "[Name1], [CreatedBy].[Name1] desc")]
        [InlineData(2, "coalesce([Name2], [Name1]), coalesce([CreatedBy].[Name2], [CreatedBy].[Name1]) desc")]
        [InlineData(3, "coalesce([Name3], [Name1]), coalesce([CreatedBy].[Name3], [CreatedBy].[Name1]) desc")]
        public void A_list_orders_a_text_and_a_navigation_by_name_in_the_active_slot(int slot, string orderBy)
        {
            string json = /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Name" }, { "path": "CreatedBy" }, { "path": "Image" } ], "orderBy": [ { "term": 0 }, { "term": 1, "desc": true }, { "term": 2 } ] } }""";

            // An image orders by nothing.
            Assert.Equal(orderBy, fixture.Plan("fixture.Widget", ReportKind.List, json, MultilingualShape.All, slot).OrderBy);
        }

        [Fact]
        public void A_slot_the_shape_does_not_admit_orders_by_the_first()
        {
            string json = /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Name" } ], "orderBy": [ { "term": 0 } ] } }""";

            Assert.Equal("[Name1]", fixture.Plan("fixture.Widget", ReportKind.List, json, MultilingualShape.PrimaryAndSecondary, 3).OrderBy);
        }

        // --- A text in the reader's language ---

        [Theory]
        [InlineData(ReportKind.List, """ "list": { "columns": [ { "path": "Name" }, { "path": "CreatedBy" } ] } """, false)]
        [InlineData(ReportKind.List, """ "list": { "columns": [ { "path": "Name" }, { "path": "Code" } ], "orderBy": [ { "term": 1 } ] } """, false)]
        [InlineData(ReportKind.List, """ "list": { "columns": [ { "path": "Name" } ], "orderBy": [ { "term": 0 } ] } """, true)]
        [InlineData(ReportKind.List, """ "list": { "columns": [ { "path": "Code" }, { "path": "CreatedBy" } ], "orderBy": [ { "term": 0 }, { "term": 1 } ] } """, true)]
        [InlineData(ReportKind.List, """ "list": { "columns": [ { "expr": "Name2" } ], "orderBy": [ { "term": 0 } ] } """, false)]
        [InlineData(ReportKind.List, """ "list": { "columns": [ { "expr": "Name1" }, { "expr": "Name2" } ] } """, false)]
        [InlineData(ReportKind.List, """ "list": { "columns": [ { "expr": "Name" } ] } """, true)]
        [InlineData(ReportKind.List, """ "filter": "startsWith(CreatedBy.Name, 'a')", "list": { "columns": [ { "path": "Code" } ] } """, true)]
        [InlineData(ReportKind.List, """ "list": { "columns": [ { "path": "Code" } ], "orderBy": [ { "expr": "Name" } ] } """, true)]
        [InlineData(ReportKind.Summary, """ "summary": { "columns": [ { "path": "Name" }, { "expr": "count()" } ] } """, true)]
        [InlineData(ReportKind.Summary, """ "summary": { "columns": [ { "path": "CreatedBy" }, { "expr": "count()" } ] } """, true)]
        [InlineData(ReportKind.Summary, """ "summary": { "columns": [ { "path": "Name" }, { "expr": "count()" } ], "orderBy": [ { "term": 1 } ] } """, false)]
        [InlineData(ReportKind.Summary, """ "summary": { "columns": [ { "expr": "Name" }, { "expr": "count()" } ] } """, true)]
        [InlineData(ReportKind.Pivot, """ "pivot": { "rows": [ { "path": "Kind" } ], "columns": [ { "expr": "Name" } ], "measures": [ { "expr": "count()" } ] } """, true)]
        [InlineData(ReportKind.Pivot, """ "pivot": { "rows": [ { "path": "Name" } ], "columns": [ { "path": "CreatedBy" } ], "measures": [ { "expr": "count()" } ] } """, false)]
        [InlineData(ReportKind.Chart, """ "chart": { "type": "bar", "dimensions": [ { "path": "Name" } ], "measure": { "expr": "count()" } } """, true)]
        [InlineData(ReportKind.Chart, """ "chart": { "type": "bar", "dimensions": [ { "path": "CreatedBy" } ], "measure": { "expr": "count()" }, "top": 5 } """, true)]
        [InlineData(ReportKind.Chart, """ "chart": { "type": "bar", "dimensions": [ { "path": "Kind" }, { "path": "Name" } ], "measure": { "expr": "count()" } } """, false)]
        [InlineData(ReportKind.Chart, """ "chart": { "type": "bar", "dimensions": [ { "path": "Name" } ], "measure": { "expr": "count()" }, "orderBy": "measure" } """, false)]
        [InlineData(ReportKind.Chart, """ "chart": { "type": "card", "dimensions": [], "measure": { "expr": "count()" } } """, false)]
        public void A_plan_says_whether_an_expression_or_the_order_of_its_rows_reads_the_readers_language(ReportKind kind, string members, bool localized)
        {
            string json = $$"""{ "formatVersion": 2, {{members}} }""";

            Assert.Equal(localized, fixture.Plan("fixture.Widget", kind, json, MultilingualShape.All, 2).Localized);
        }

        [Theory]
        [InlineData(ReportKind.List, """ "list": { "columns": [ { "path": "Name" }, { "path": "CreatedBy" } ], "orderBy": [ { "term": 0 }, { "term": 1 } ] } """)]
        [InlineData(ReportKind.Summary, """ "summary": { "columns": [ { "path": "Name" }, { "expr": "count()" } ] } """)]
        [InlineData(ReportKind.Chart, """ "chart": { "type": "bar", "dimensions": [ { "path": "Name" } ], "measure": { "expr": "count()" } } """)]
        [InlineData(ReportKind.Chart, """ "chart": { "type": "bar", "dimensions": [ { "path": "CreatedBy" } ], "measure": { "expr": "count()" } } """)]
        public void The_order_of_a_tenant_of_one_language_is_every_readers(ReportKind kind, string members)
        {
            string json = $$"""{ "formatVersion": 2, {{members}} }""";

            Assert.False(fixture.Plan("fixture.Widget", kind, json, MultilingualShape.Primary, 1).Localized);
        }

        [Theory]
        [InlineData(1, "[Name1]")]
        [InlineData(2, "COALESCE([T].[Name2], [T].[Name1])")]
        [InlineData(3, "COALESCE([T].[Name3], [T].[Name1])")]
        public void An_expression_groups_by_the_text_the_reader_sees(int slot, string column)
        {
            string json = /*lang=json,strict*/ """{ "formatVersion": 2, "summary": { "columns": [ { "expr": "Name" }, { "expr": "count()" } ] } }""";
            ReportPlan plan = fixture.Plan("fixture.Widget", ReportKind.Summary, json, MultilingualShape.All, slot);

            string sql = Compile(plan.Statement()!).Value!.Sql;

            Assert.Contains("GROUP BY", sql, StringComparison.Ordinal);
            Assert.Contains(column, sql[sql.IndexOf("GROUP BY", StringComparison.Ordinal)..], StringComparison.Ordinal);
        }

        [Theory]
        [InlineData(1, "[Name1] desc, max([CreatedBy].[Name1])")]
        [InlineData(2, "coalesce(max([Name2]), max([Name1])) desc, coalesce(max([CreatedBy].[Name2]), max([CreatedBy].[Name1]))")]
        public void A_grouping_kind_orders_a_text_by_its_key_in_slot_1_and_else_over_aggregates(int slot, string orderBy)
        {
            string json = /*lang=json,strict*/ """{ "formatVersion": 2, "summary": { "columns": [ { "path": "Name" }, { "path": "CreatedBy" }, { "expr": "count()" } ], "orderBy": [ { "term": 0, "desc": true }, { "term": 1 } ] } }""";

            Assert.Equal(orderBy, fixture.Plan("fixture.Widget", ReportKind.Summary, json, MultilingualShape.All, slot).OrderBy);
        }

        [Theory]
        [InlineData(ReportKind.List, "[Account].[Code], coalesce([Account].[Name2], [Account].[Name1])")]
        [InlineData(ReportKind.Summary, "max([Account].[Code]), coalesce(max([Account].[Name2]), max([Account].[Name1]))")]
        public void A_navigation_with_a_prefix_orders_by_its_prefix_then_its_name(ReportKind kind, string orderBy)
        {
            // The query model's account renders its code before its name.
            using ServiceProvider provider = TestComposition.Compose(QueryModel.Compose).BuildServiceProvider();
            string block = kind == ReportKind.List ? "list" : "summary";
            Assert.True(ReportDocuments.TryParse($$"""{ "formatVersion": 2, "{{block}}": { "columns": [ { "path": "Account" } ], "orderBy": [ { "term": 0 } ] } }""", out ReportDocument? document, out _));

            ReportPlanning planning = provider.GetRequiredService<ReportCompiler>().Plan(new ReportPlanRequest(QueryModel.Lines, kind, document!, MultilingualShape.All, 2, QueryexLanguage.Version));

            Assert.Empty(planning.Problems);
            Assert.Equal(orderBy, planning.Plan!.OrderBy);
            Assert.EndsWith("[Account].[Name3], [Account].[Code]", planning.Plan.Select.Replace("max(", string.Empty, StringComparison.Ordinal).Replace(")", string.Empty, StringComparison.Ordinal), StringComparison.Ordinal);
        }

        [Theory]
        [InlineData(1, "max([CreatedBy].[Name1])", "[Name1]")]
        [InlineData(2, "coalesce(max([CreatedBy].[Name2]), max([CreatedBy].[Name1]))", "coalesce(max([Name2]), max([Name1]))")]
        public void Without_an_ordering_a_list_takes_its_roots_default_and_a_summary_its_first_grouping_key_as_the_term_orders(int slot, string navigation, string text)
        {
            ReportPlan list = fixture.Plan("fixture.Widget", ReportKind.List, List(/*lang=json,strict*/ """{ "path": "Code" }"""), MultilingualShape.All, slot);
            ReportPlan summary = fixture.Plan("fixture.Widget", ReportKind.Summary, Summary("""{ "expr": "count()" }, { "path": "CreatedBy" }, { "path": "Kind" }"""), MultilingualShape.All, slot);
            ReportPlan texts = fixture.Plan("fixture.Widget", ReportKind.Summary, Summary("""{ "path": "Name" }, { "expr": "count()" }"""), MultilingualShape.All, slot);
            ReportPlan measures = fixture.Plan("fixture.Widget", ReportKind.Summary, Summary("""{ "expr": "count()" }, { "expr": "sum(Price)" }"""), MultilingualShape.All, slot);

            // A navigation by its name and a text by its twin in the reader's slot, as { "term": 0 } and a chart order them.
            Assert.Equal("Id desc", list.OrderBy);
            Assert.Equal(navigation, summary.OrderBy);
            Assert.Equal(text, texts.OrderBy);
            Assert.Equal("count()", measures.OrderBy);
        }

        [Fact]
        public void An_ordering_repeated_orders_once()
        {
            string json = /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Code" }, { "path": "code" } ], "orderBy": [ { "term": 0 }, { "term": 1 }, { "expr": "Price" } ] } }""";

            Assert.Equal("[Code], Price", fixture.Plan("fixture.Widget", ReportKind.List, json).OrderBy);
        }

        // --- Pages within the top ---

        [Theory]
        [InlineData(null, 0, null, 200)]
        [InlineData(null, 0, 20, 20)]
        [InlineData(50, 40, 20, 10)]
        [InlineData(50, 0, 20, 20)]
        [InlineData(50, 49, null, 1)]
        public void A_lists_page_takes_at_most_what_is_left_of_its_top(int? top, int skip, int? take, int expected)
        {
            string topMember = top is int value ? $$""", "top": {{value}}""" : string.Empty;
            ReportPlan plan = fixture.Plan("fixture.Widget", ReportKind.List, $$"""{ "formatVersion": 2, "list": { "columns": [ { "path": "Code" } ]{{topMember}} } }""");

            ReportStatement statement = plan.Statement(skip: skip, take: take)!;

            Assert.Equal((skip, expected, false, top), (statement.Spec.Skip, statement.Spec.Take, statement.Probe, statement.CountCap));
            Assert.Null(statement.Spec.Measures);
        }

        [Theory]
        [InlineData(50)]
        [InlineData(51)]
        public void A_page_at_or_past_the_top_is_empty(int skip)
        {
            ReportPlan plan = fixture.Plan("fixture.Widget", ReportKind.List, /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Code" } ], "top": 50 } }""");

            Assert.Null(plan.Statement(skip: skip));
        }

        [Theory]
        [InlineData(null, 10000, 10001, true)]
        [InlineData(500, 10000, 500, false)]
        [InlineData(20000, 10000, 10001, true)]
        public void A_whole_page_probes_one_row_past_it_unless_its_top_fits(int? top, int take, int expected, bool probe)
        {
            string topMember = top is int value ? $$""", "top": {{value}}""" : string.Empty;
            ReportPlan plan = fixture.Plan("fixture.Widget", ReportKind.List, $$"""{ "formatVersion": 2, "list": { "columns": [ { "path": "Code" } ]{{topMember}} } }""");

            ReportStatement statement = plan.Statement(take: take, whole: true)!;

            Assert.Equal((0, expected, probe), (statement.Spec.Skip, statement.Spec.Take, statement.Probe));
        }

        [Fact]
        public void A_whole_page_neither_skips_nor_is_an_exports()
        {
            ReportPlan plan = fixture.Plan("fixture.Widget", ReportKind.List, /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Code" } ] } }""");

            _ = Assert.Throws<ArgumentException>(() => plan.Statement(skip: 1, whole: true));
            _ = Assert.Throws<ArgumentException>(() => plan.Statement(export: true, whole: true));
        }

        [Fact]
        public void The_select_count_is_the_select_items_the_identity_included()
        {
            ReportPlan plan = fixture.Plan("fixture.Widget", ReportKind.List, /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Code" }, { "path": "Price" } ] } }""");

            Assert.Equal(plan.Select.Split(", ").Length, plan.SelectCount);
            Assert.Equal(3, plan.SelectCount);
        }

        // --- Totals: partials and the probe ---

        [Theory]
        [InlineData(null, 0, false, 201, true, true)]
        [InlineData(null, 200, false, 200, false, false)]
        [InlineData(null, 200, true, 200, false, true)]
        [InlineData(null, 0, true, 200, false, true)]
        [InlineData(500, 0, false, 201, true, true)]
        [InlineData(200, 0, false, 200, false, true)]
        [InlineData(50, 0, false, 50, false, true)]
        public void A_summary_with_totals_carries_its_measures_on_its_first_and_export_pages_and_probes_when_the_page_may_not_hold_every_row(
            int? top, int skip, bool export, int take, bool probe, bool measured)
        {
            string topMember = top is int value ? $$""", "top": {{value}}""" : string.Empty;
            string json = $$"""{ "formatVersion": 2, "summary": { "columns": [ { "path": "Kind" }, { "expr": "sum(Price)" }, { "expr": "count()" }, { "expr": "Price * 0" } ], "totals": true{{topMember}} } }""";
            ReportPlan plan = fixture.Plan("fixture.Widget", ReportKind.Summary, json);

            ReportStatement statement = plan.Statement(skip: skip, export: export)!;

            // Only the aggregating terms are measures.
            Assert.Equal("sum(Price), count()", plan.Measures);
            Assert.Equal((take, probe, measured), (statement.Spec.Take, statement.Probe, statement.Measured));
            Assert.Equal(measured ? plan.Measures : null, statement.Spec.Measures);
        }

        [Fact]
        public void A_summary_without_totals_neither_carries_measures_nor_probes()
        {
            ReportPlan plan = fixture.Plan("fixture.Widget", ReportKind.Summary, Summary("""{ "path": "Kind" }, { "expr": "sum(Price)" }"""));

            ReportStatement statement = plan.Statement()!;

            Assert.Null(plan.Measures);
            Assert.Equal((200, false, null), (statement.Spec.Take, statement.Probe, statement.Spec.Measures));
        }

        // --- Chart and pivot ---

        [Theory]
        [InlineData("\"orderBy\": \"measure\", \"order\": \"desc\"", "sum(Price) desc")]
        [InlineData("\"orderBy\": \"dimension\", \"order\": \"asc\"", "max([CreatedBy].[Name1])")]
        [InlineData("\"order\": \"desc\"", "max([CreatedBy].[Name1]) desc")]
        public void A_chart_selects_its_keys_labels_and_measure_ordered_by_the_measure_or_its_first_dimension(string order, string orderBy)
        {
            // A navigation dimension orders by its name, as its term does.
            string json = $$"""{ "formatVersion": 2, "chart": { "type": "bar", "dimensions": [ { "path": "CreatedBy" }, { "path": "Kind" } ], "measure": { "expr": "sum(Price)" }, {{order}} } }""";

            ReportPlan plan = fixture.Plan("fixture.Widget", ReportKind.Chart, json, MultilingualShape.Primary);

            Assert.Equal("[CreatedBy].[Id], max([CreatedBy].[Name1]), [Kind], sum(Price)", plan.Select);
            Assert.Equal(orderBy, plan.OrderBy);
            Assert.Equal(["0,1", "2", "3"], plan.ColumnOrdinals.Select(static ordinals => string.Join(',', ordinals)));
        }

        [Theory]
        [InlineData(null, 10_001, true)]
        [InlineData(20, 20, false)]
        public void A_chart_takes_its_top_or_one_past_its_cap(int? top, int take, bool probe)
        {
            string topMember = top is int value ? $$""", "top": {{value}}""" : string.Empty;
            ReportPlan plan = fixture.Plan("fixture.Widget", ReportKind.Chart, $$"""{ "formatVersion": 2, "chart": { "type": "card", "dimensions": [], "measure": { "expr": "count()" }{{topMember}} } }""");

            ReportStatement statement = plan.Statement(skip: 7, take: 3)!;

            Assert.Equal((0, take, probe), (statement.Spec.Skip, statement.Spec.Take, statement.Probe));
            Assert.Null(statement.Spec.Measures);
        }

        [Fact]
        public void A_pivots_leaf_statement_groups_one_key_per_dimension_with_its_measures_apart()
        {
            string json = /*lang=json,strict*/ """
                {
                  "formatVersion": 2,
                  "pivot": {
                    "rows": [ { "path": "CreatedBy", "attributes": [ { "path": "CreatedBy.Name" }, { "expr": "CreatedBy.Id * 2" } ] } ],
                    "columns": [ { "path": "Kind" }, { "path": "Name" } ],
                    "measures": [ { "expr": "sum(Price)" }, { "expr": "count()" } ],
                    "having": "count() > 1"
                  }
                }
                """;

            ReportPlan plan = fixture.Plan("fixture.Widget", ReportKind.Pivot, json, MultilingualShape.PrimaryAndSecondary);
            ReportStatement statement = plan.Statement(skip: 5, take: 5)!;

            // A flat navigation's labels and its attributes read as aggregates beside its key; the measures are never selected.
            Assert.Equal("[CreatedBy].[Id], max([CreatedBy].[Name1]), max([CreatedBy].[Name2]), [Kind], [Name1], [Name2], max([CreatedBy].[Name1]), max([CreatedBy].[Name2]), max(CreatedBy.Id * 2)", plan.Select);
            Assert.Equal("sum(Price), count()", statement.Spec.Measures);
            Assert.Equal("[CreatedBy].[Id]", plan.OrderBy);
            Assert.Equal("count() > 1", plan.Having);
            Assert.Equal((0, 250_001, true), (statement.Spec.Skip, statement.Spec.Take, statement.Probe));
            Assert.Equal(["0,1,2", "3", "4,5", "6,7", "8", "", ""], plan.ColumnOrdinals.Select(static ordinals => string.Join(',', ordinals)));
        }

        [Fact]
        public void A_tree_dimension_selects_its_key_alone_and_leaves_its_labels_and_attributes_to_its_members()
        {
            string json = /*lang=json,strict*/ """{ "formatVersion": 2, "pivot": { "rows": [ { "path": "Parent", "attributes": [ { "path": "Parent.Code" } ] } ], "columns": [], "measures": [ { "expr": "count()" } ] } }""";
            string flat = json.Replace("\"path\": \"Parent\",", "\"path\": \"Parent\", \"tree\": false,", StringComparison.Ordinal);

            Assert.Equal("[Parent].[Id]", fixture.Plan("fixture.Node", ReportKind.Pivot, json).Select);
            // A node's display name is its code, its natural key.
            Assert.Equal("[Parent].[Id], max([Parent].[Code]), max([Parent].[Code])", fixture.Plan("fixture.Node", ReportKind.Pivot, flat).Select);
        }

        [Fact]
        public void A_tree_dimension_plans_a_member_statement_over_its_tree_with_its_attributes_made_relative_to_it()
        {
            string json = /*lang=json,strict*/ """
                {
                  "formatVersion": 2,
                  "pivot": {
                    "rows": [ { "path": "Parent", "order": "desc", "attributes": [ { "path": "Parent.Name" }, { "expr": "Parent.Id * 2 + Parent.Parent.Id" }, { "path": "Parent.Parent" } ] } ],
                    "columns": [ { "path": "Code" } ],
                    "measures": [ { "expr": "count()" } ],
                    "rowTotals": true
                  }
                }
                """;

            ReportPlan plan = fixture.Plan("fixture.Node", ReportKind.Pivot, json);

            // --- The structural keys, the display name, then each attribute read from the tree's own rows, with no filter ---
            ReportMemberPlan members = Assert.Single(plan.Members);
            Assert.Equal(("fixture.Node", "[Id], [ParentId], [Code], [Name], [Id] * 2 + [Parent].[Id], [Parent].[Id], [Parent].[Code]"), (members.Root.Name, members.Spec.Select));
            Assert.Null(members.Spec.Filter);

            // --- The layout: the tree's key in the leaf rows, its parent map and display row in the member rows ---
            CubeLayout cube = plan.Cube!;
            CubeDimension tree = Assert.Single(cube.Rows);
            Assert.Equal((ReportTermKind.Navigation, 0, new CubeTree(0, 0, 1), true), (tree.Kind, Assert.Single(tree.Keys), tree.Tree, tree.Descending));
            Assert.Equal(("fixture.Node", "Id,Code", "0,2"), (tree.Display!.Entity, string.Join(',', tree.Display.Columns), string.Join(',', tree.Display.Ordinals)));
            Assert.Equal(["3", "4", "fixture.Node 5,6"], tree.Attributes.Select(static attribute => attribute.Display is CubeDisplay display ? display.Entity + " " + string.Join(',', display.Ordinals) : attribute.Ordinal!.Value.ToString(CultureInfo.InvariantCulture)));
            CubeDimension code = Assert.Single(cube.Columns);
            Assert.Equal((ReportTermKind.Value, 1, null, null), (code.Kind, Assert.Single(code.Keys), code.Display, code.Tree));
            Assert.Equal((true, false), (cube.RowTotals, cube.ColumnTotals));
        }

        [Fact]
        public void A_flat_pivot_plans_no_member_statement_and_a_term_at_fault_plans_no_cube()
        {
            ReportPlan flat = fixture.Plan("fixture.Node", ReportKind.Pivot, /*lang=json,strict*/ """{ "formatVersion": 2, "pivot": { "rows": [ { "path": "Parent", "tree": false } ], "columns": [], "measures": [ { "expr": "count()" } ] } }""");
            Assert.True(ReportDocuments.TryParse(/*lang=json,strict*/ """{ "formatVersion": 2, "pivot": { "rows": [ { "path": "Parent" } ], "columns": [ { "path": "Nope" } ], "measures": [ { "expr": "count()" } ] } }""", out ReportDocument? faulty, out _));

            ReportPlanning planning = fixture.Compiler.Plan(new ReportPlanRequest("fixture.Node", ReportKind.Pivot, faulty!, MultilingualShape.All, 1, QueryexLanguage.Version));

            Assert.Empty(flat.Members);
            Assert.Equal(ReportTermKind.Navigation, Assert.Single(flat.Cube!.Rows).Kind);
            Assert.Null(Assert.Single(flat.Cube.Rows).Tree);
            Assert.NotEmpty(planning.Problems);
            Assert.Null(planning.Plan!.Cube);
            Assert.Empty(planning.Plan.Members);
        }

        // --- The filter, and where a problem lands ---

        [Fact]
        public void A_run_joins_the_viewers_filter_to_the_documents_under_the_documents_version()
        {
            ReportPlan plan = fixture.Plan("fixture.Widget", ReportKind.List, /*lang=json,strict*/ """{ "formatVersion": 2, "filter": "Price > 0", "list": { "columns": [ { "path": "Code" } ] } }""");
            var viewer = FilterTree.Leaf("IsActive");

            ReportStatement alone = plan.Statement()!;
            ReportStatement restricted = plan.Statement(viewer)!;

            Assert.Equal("Price > 0", plan.Filter);
            Assert.False(alone.Restricted);
            Assert.True(restricted.Restricted);
            Assert.NotEqual(alone.Spec.Filter, restricted.Spec.Filter);
            Assert.Same(viewer, fixture.Plan("fixture.Widget", ReportKind.List, List(/*lang=json,strict*/ """{ "path": "Code" }""")).Statement(viewer)!.Spec.Filter);
        }

        [Fact]
        public void A_blank_filter_or_having_restricts_nothing()
        {
            ReportPlan plan = fixture.Plan("fixture.Widget", ReportKind.Summary, /*lang=json,strict*/ """{ "formatVersion": 2, "filter": "  ", "summary": { "columns": [ { "path": "Kind" } ], "having": "" } }""");

            Assert.Null(plan.Filter);
            Assert.Null(plan.Having);
            Assert.Null(plan.Statement()!.Spec.Filter);
        }

        [Fact]
        public void A_problem_in_a_written_expression_is_at_the_expression_with_its_span_and_one_in_derived_text_spans_the_whole_member()
        {
            string json = /*lang=json,strict*/ """{ "formatVersion": 2, "pivot": { "rows": [ { "path": "Kind" } ], "columns": [], "measures": [ { "expr": "count()" }, { "path": "Price" }, { "expr": "sum(Price) + nope" } ] } }""";

            ReportValidation validation = fixture.Check("fixture.Widget", ReportKind.Pivot, json);

            Assert.Equal(
                [("/pivot/measures/1/path", "QX4011", 0, 5), ("/pivot/measures/2/expr", "QX3001", 13, 4)],
                validation.Problems.Select(static problem => (problem.Pointer, (string)problem.Arguments["code"]!, (int)problem.Arguments["start"]!, (int)problem.Arguments["length"]!)));
        }

        [Fact]
        public void A_problem_in_the_having_is_at_the_having_with_its_span()
        {
            ReportPlan plan = fixture.Plan("fixture.Widget", ReportKind.Summary, /*lang=json,strict*/ """{ "formatVersion": 2, "summary": { "columns": [ { "path": "Kind" }, { "expr": "sum(Price)" } ], "having": "sum(Price) > nope" } }""");

            Assert.Equal([("/summary/having", "QX3001", 13, 4)], Located(plan.Statement()!));
        }

        [Fact]
        public void A_problem_in_the_documents_filter_beside_a_viewers_is_at_the_filter_with_its_span()
        {
            ReportPlan plan = fixture.Plan("fixture.Widget", ReportKind.List, /*lang=json,strict*/ """{ "formatVersion": 2, "filter": "Price > nope", "list": { "columns": [ { "path": "Code" } ] } }""");
            var viewer = FilterTree.And([FilterTree.Leaf("IsActive"), FilterTree.Leaf("Price > 0")]);

            // The document's filter is the first conjunct of the run's.
            Assert.Equal([("/filter", "QX3001", 8, 4)], Located(plan.Statement(viewer)!));
        }

        [Fact]
        public void A_problem_in_the_viewers_filter_is_at_the_document_with_no_span()
        {
            ReportPlan plan = fixture.Plan("fixture.Widget", ReportKind.List, /*lang=json,strict*/ """{ "formatVersion": 2, "filter": "Price > 0", "list": { "columns": [ { "path": "Code" } ] } }""");
            var viewer = FilterTree.And([FilterTree.Leaf("IsActive"), FilterTree.Leaf("Price > nope")]);

            // No member of the document holds the viewer's filter, so no span of it is one an author could edit.
            Assert.Equal([(string.Empty, "QX3001", 0, 0)], Located(plan.Statement(viewer)!));
        }

        [Theory]
        [InlineData("QX5001", "9", 0, 20, "/list/columns/0/path")]
        [InlineData("QX5001", "12", 0, 20, "/list/columns/1/path")]
        [InlineData("QX5002", "4", 12, 1, "/list/columns/1/path")]
        [InlineData("QX5002", "3", 6, 6, "/list/columns/0/path")]
        [InlineData("QX5002", "1", 0, 4, "/list/columns/0/path")]
        public void A_composed_clause_past_a_ceiling_is_at_the_item_that_crosses_it(string code, string limit, int start, int length, string pointer)
        {
            // [Id], [Code], [Name]: the platform's key, then the columns' items at 6 and 14, each derived from a path of 4 characters.
            ReportPlan plan = fixture.Plan("fixture.Widget", ReportKind.List, List("""{ "path": "Code" }, { "path": "Name" }"""), MultilingualShape.Primary);
            QueryexDiagnostic diagnostic = new(code, new QueryexSpan(start, length), "Select", [new("limit", limit)]);

            ReportProblem problem = plan.Problem(diagnostic);

            // Past the length, the first item to end past the ceiling; past the tokens, the token's item, else the first to end past the token.
            Assert.Equal((pointer, code, 0, 4), (problem.Pointer, (string)problem.Arguments["code"]!, (int)problem.Arguments["start"]!, (int)problem.Arguments["length"]!));
        }

        [Fact]
        public void A_problem_over_the_aggregate_a_flat_rows_attribute_is_read_as_is_at_the_attribute_spanning_the_whole_member()
        {
            const string Aggregate = "max(Parent.Code)";
            ReportPlan plan = fixture.Plan(
                "fixture.Node",
                ReportKind.Pivot,
                /*lang=json,strict*/ """{ "formatVersion": 2, "pivot": { "rows": [ { "path": "Parent", "tree": false, "attributes": [ { "expr": "Parent.Code" } ] } ], "columns": [], "measures": [ { "expr": "count()" } ] } }""");
            int start = plan.Select.IndexOf(Aggregate, StringComparison.Ordinal);

            ReportProblem problem = plan.Problem(new QueryexDiagnostic("QX4001", new QueryexSpan(start, Aggregate.Length), "Select", []));

            Assert.Equal(
                ("/pivot/rows/0/attributes/0/expr", 0, "Parent.Code".Length),
                (problem.Pointer, (int)problem.Arguments["start"]!, (int)problem.Arguments["length"]!));
        }

        [Fact]
        public void An_expression_that_is_not_one_item_is_refused_while_planning_and_leaves_its_neighbours_planned()
        {
            Assert.True(ReportDocuments.TryParse(List("""{ "expr": "Code, Price" }, { "path": "Name" }, { "expr": "Price +" }"""), out ReportDocument? document, out _));

            ReportPlanning planning = fixture.Compiler.Plan(new ReportPlanRequest("fixture.Widget", ReportKind.List, document!, MultilingualShape.Primary, 1, QueryexLanguage.Version));

            Assert.Equal("[Id], [Name1]", planning.Plan!.Select);
            Assert.False(planning.Plan.Complete);
            Assert.Equal(
                [("/list/columns/0/expr", ReportCompiler.ListNotPermitted), ("/list/columns/2/expr", "QX2001")],
                planning.Problems.Select(static problem => (problem.Pointer, (string)problem.Arguments["code"]!)));
        }

        /// <summary>Compiles a run's statement and locates each of the engine's diagnostics in the document.</summary>
        /// <param name="statement">The statement.</param>
        /// <returns>Each problem's pointer, engine code and span.</returns>
        private IReadOnlyList<(string Pointer, string Code, int Start, int Length)> Located(ReportStatement statement)
        {
            QueryexResult<CompiledQuery> compiled = Compile(statement);
            return [.. compiled.Diagnostics
                .Select(statement.Problem)
                .Select(static problem => (problem.Pointer, (string)problem.Arguments["code"]!, (int)problem.Arguments["start"]!, (int)problem.Arguments["length"]!))];
        }

        /// <summary>Compiles a run's statement as the run does, for the plan's content slot.</summary>
        /// <param name="statement">The statement.</param>
        /// <returns>The compiled statement, or the engine's diagnostics.</returns>
        private QueryexResult<CompiledQuery> Compile(ReportStatement statement)
        {
            return fixture.Engine.CompileQuery(
                statement.Spec,
                new QueryCompilationOptions
                {
                    Schema = fixture.Schemas.Map(MultilingualShape.All).Schema,
                    QueryexVersion = statement.Plan.QueryexVersion,
                    ContentSlot = statement.Plan.ContentSlot,
                    Limits = QueryexProfiles.ReportLimits,
                });
        }

        /// <summary>A list document over some columns.</summary>
        /// <param name="columns">The columns' JSON, comma-separated.</param>
        /// <returns>The document.</returns>
        private static string List(string columns)
        {
            return $$"""{ "formatVersion": 2, "list": { "columns": [ {{columns}} ] } }""";
        }

        /// <summary>A summary document over some columns.</summary>
        /// <param name="columns">The columns' JSON, comma-separated.</param>
        /// <returns>The document.</returns>
        private static string Summary(string columns)
        {
            return $$"""{ "formatVersion": 2, "summary": { "columns": [ {{columns}} ] } }""";
        }
    }
}
