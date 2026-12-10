// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Options;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Reports;

namespace Tellma.Core.Tests.Reports
{
    /// <summary>
    ///     The plan cache: its key, which separates tenants, saves, documents, shapes and content
    ///     slots but not a document's whitespace or member order; and its least-recently-used
    ///     eviction, which keeps only plans without a problem.
    /// </summary>
    /// <param name="fixture">The composed platform.</param>
    public sealed class ReportPlanCacheTests(ReportValidatorFixture fixture) : IClassFixture<ReportValidatorFixture>
    {
        /// <summary>A moment a report was saved at.</summary>
        private static readonly DateTimeOffset SavedAt = new(2026, 12, 9, 10, 30, 0, TimeSpan.Zero);

        // --- The key ---

        [Fact]
        public void A_documents_key_ignores_its_whitespace_and_member_order()
        {
            ReportDocument compact = Parse(/*lang=json,strict*/ """{"formatVersion":1,"filter":"Price > 0","list":{"columns":[{"path":"Code"}],"top":5}}""");
            ReportDocument spread = Parse(/*lang=json,strict*/ """
                {
                  "list": { "top": 5, "columns": [ { "path": "Code" } ] },
                  "filter": "Price > 0",
                  "formatVersion": 1
                }
                """);

            Assert.Equal(Inline(compact), Inline(spread));
            Assert.Equal(64, Inline(compact).Hash!.Length);
        }

        [Fact]
        public void A_documents_key_changes_with_its_text_root_kind_shape_and_slot()
        {
            ReportDocument document = Parse(/*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "path": "Code" } ] } }""");
            ReportDocument other = Parse(/*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "path": "code" } ] } }""");
            ReportPlanKey key = Inline(document);

            Assert.NotEqual(key, Inline(other));
            Assert.NotEqual(key, ReportPlanKey.Document(2, "fixture.Widget", ReportKind.List, document, MultilingualShape.All, 1));
            Assert.NotEqual(key, ReportPlanKey.Document(1, "fixture.Node", ReportKind.List, document, MultilingualShape.All, 1));
            Assert.NotEqual(key, ReportPlanKey.Document(1, "fixture.Widget", ReportKind.Summary, document, MultilingualShape.All, 1));
            Assert.NotEqual(key, ReportPlanKey.Document(1, "fixture.Widget", ReportKind.List, document, MultilingualShape.Primary, 1));
            Assert.NotEqual(key, ReportPlanKey.Document(1, "fixture.Widget", ReportKind.List, document, MultilingualShape.All, 2));
        }

        [Fact]
        public void A_stored_reports_key_is_its_tenant_id_and_save_then_shape_and_slot()
        {
            var key = ReportPlanKey.Stored(1, 7, SavedAt, MultilingualShape.All, 1);

            // The same save seen from another offset is the same save.
            Assert.Equal(key, ReportPlanKey.Stored(1, 7, SavedAt.ToOffset(TimeSpan.FromHours(3)), MultilingualShape.All, 1));
            Assert.NotEqual(key, ReportPlanKey.Stored(2, 7, SavedAt, MultilingualShape.All, 1));
            Assert.NotEqual(key, ReportPlanKey.Stored(1, 8, SavedAt, MultilingualShape.All, 1));
            Assert.NotEqual(key, ReportPlanKey.Stored(1, 7, SavedAt.AddTicks(1), MultilingualShape.All, 1));
            Assert.NotEqual(key, ReportPlanKey.Stored(1, 7, SavedAt, MultilingualShape.PrimaryAndSecondary, 1));
            Assert.NotEqual(key, ReportPlanKey.Stored(1, 7, SavedAt, MultilingualShape.All, 3));
        }

        [Theory]
        [InlineData(0)]
        [InlineData(4)]
        public void A_key_refuses_a_slot_outside_1_to_3(int slot)
        {
            _ = Assert.Throws<ArgumentOutOfRangeException>(() => ReportPlanKey.Stored(1, 7, SavedAt, MultilingualShape.All, slot));
        }

        // --- The cache ---

        [Fact]
        public void The_cache_evicts_the_least_recently_used_plan_past_its_capacity()
        {
            ReportPlanCache cache = new(Options.Create(new ReportsOptions { PlanCacheSize = 2 }));
            ReportPlan plan = PlanOf("Code");
            var first = ReportPlanKey.Stored(1, 1, SavedAt, MultilingualShape.All, 1);
            var second = ReportPlanKey.Stored(1, 2, SavedAt, MultilingualShape.All, 1);
            var third = ReportPlanKey.Stored(1, 3, SavedAt, MultilingualShape.All, 1);

            cache.Set(first, plan);
            cache.Set(second, plan);
            Assert.True(cache.TryGet(first, out _));
            cache.Set(third, plan);

            // Reading the first made the second the least recently used.
            Assert.Equal(2, cache.Count);
            Assert.True(cache.TryGet(first, out ReportPlan? kept));
            Assert.Same(plan, kept);
            Assert.False(cache.TryGet(second, out _));
            Assert.True(cache.TryGet(third, out _));
        }

        [Fact]
        public void Setting_a_held_key_replaces_its_plan()
        {
            ReportPlanCache cache = new(Options.Create(new ReportsOptions { PlanCacheSize = 2 }));
            var key = ReportPlanKey.Stored(1, 1, SavedAt, MultilingualShape.All, 1);
            ReportPlan replacement = PlanOf("Name");

            cache.Set(key, PlanOf("Code"));
            cache.Set(key, replacement);

            Assert.Equal(1, cache.Count);
            Assert.True(cache.TryGet(key, out ReportPlan? held));
            Assert.Same(replacement, held);
        }

        [Fact]
        public void A_plan_is_made_once_per_key_and_a_plan_with_a_problem_is_not_kept()
        {
            ReportPlanCache cache = new(Options.Create(new ReportsOptions()));
            var key = ReportPlanKey.Stored(1, 1, SavedAt, MultilingualShape.All, 1);
            var flawed = ReportPlanKey.Stored(1, 2, SavedAt, MultilingualShape.All, 1);
            ReportPlan plan = PlanOf("Code");
            int planned = 0;

            ReportPlanning Good()
            {
                planned++;
                return new ReportPlanning(plan, []);
            }

            ReportPlanning Bad()
            {
                planned++;
                return new ReportPlanning(plan, [new ReportProblem("/filter", ReportValidationCodes.InvalidExpression, new Dictionary<string, object?>())]);
            }

            Assert.Same(plan, cache.GetOrPlan(key, Good).Plan);
            Assert.Same(plan, cache.GetOrPlan(key, Good).Plan);
            Assert.Single(cache.GetOrPlan(flawed, Bad).Problems);
            Assert.Single(cache.GetOrPlan(flawed, Bad).Problems);

            Assert.Equal(3, planned);
            Assert.Equal(1, cache.Count);
        }

        /// <summary>A document's key in tenant 1, as a widget list in every language and slot 1.</summary>
        /// <param name="document">The document.</param>
        /// <returns>The key.</returns>
        private static ReportPlanKey Inline(ReportDocument document)
        {
            return ReportPlanKey.Document(1, "fixture.Widget", ReportKind.List, document, MultilingualShape.All, 1);
        }

        /// <summary>Parses a document.</summary>
        /// <param name="json">The document's JSON.</param>
        /// <returns>The document.</returns>
        private static ReportDocument Parse(string json)
        {
            Assert.True(ReportDocuments.TryParse(json, out ReportDocument? document, out ReportProblem? problem), problem?.Code);
            return document!;
        }

        /// <summary>A widget list's plan over one column.</summary>
        /// <param name="path">The column's path.</param>
        /// <returns>The plan.</returns>
        private ReportPlan PlanOf(string path)
        {
            return fixture.Plan("fixture.Widget", ReportKind.List, $$"""{ "formatVersion": 1, "list": { "columns": [ { "path": "{{path}}" } ] } }""");
        }
    }
}
