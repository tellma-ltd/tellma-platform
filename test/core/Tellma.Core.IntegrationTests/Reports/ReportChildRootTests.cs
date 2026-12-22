// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;
using Microsoft.Extensions.DependencyInjection;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Reports;

namespace Tellma.Core.IntegrationTests.Reports
{
    // Spec 0033 §8.2 and §10: a report over a child root runs under its owner's read decision rebased
    // through the owner navigation, a path through the owner is checked as from the owner, a
    // grandchild rebases through both navigations, and an export of a child root writes what its
    // screen shows.
    /// <summary>
    ///     Reports over child and grandchild roots against real tenant databases, run and exported
    ///     through the reports' actions: the widgets' parts and the parts' notes under a filtered read
    ///     of the widgets, the paths through their owners, and the identity a list's rows open.
    /// </summary>
    /// <param name="fixture">The seeded tenant databases.</param>
    [Trait("Category", "Integration")]
    public sealed class ReportChildRootTests(ReportRunDatabase fixture) : IClassFixture<ReportRunDatabase>
    {
        /// <summary>A read of the plain widgets alone: W1, W3 and W5.</summary>
        private static readonly (string, string, string?) ReadPlainWidgets = (ReportRunDatabase.Widgets, AccessActions.Read, "Kind = 'Plain'");

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        /// <summary>A child root's rows, groups and totals are those of the owners the viewer may read, with no grant of the child's own.</summary>
        /// <returns>A task that completes when the runs were checked.</returns>
        [Fact]
        public async Task A_child_roots_rows_and_totals_follow_the_owners_filtered_read_rebased_through_the_owner_navigation()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Child viewer", ReadPlainWidgets);
            const string List = /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Notes" } ] } }""";
            const string Summary = /*lang=json,strict*/ """
                { "formatVersion": 2, "summary": { "columns": [ { "path": "Widget" }, { "expr": "count()" } ], "totals": true } }
                """;

            ReportResult list = await fixture.RunAsync(subject, Inline(ReportRunDatabase.Parts, ReportKind.List, List));
            ReportResult summary = await fixture.RunAsync(subject, Inline(ReportRunDatabase.Parts, ReportKind.Summary, Summary));

            // --- The parts of W1 and W3; W5 has none, and W2's and W4's are fancy ---
            Assert.Equal(["a", "b", "d"], Strings(list, 0).Order(StringComparer.Ordinal));
            Assert.Equal(2, summary.Table!.Rows.RowCount);
            Assert.Equal(3m, Convert.ToDecimal(Assert.IsType<QueryRowSet>(summary.Table.Totals).GetBuffer(summary.Table.ColumnOrdinals[1][0]).GetValue(0), System.Globalization.CultureInfo.InvariantCulture));
        }

        /// <summary>A path through the owner navigation is checked as from the owner, under the owner's filtered read.</summary>
        /// <returns>A task that completes when the run was checked.</returns>
        [Fact]
        public async Task A_path_through_the_owner_is_read_under_the_owners_filtered_grant_and_a_list_opens_the_owners_record()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Owner path", ReadPlainWidgets);
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 2, "filter": "Widget.Price > 20", "list": { "columns": [ { "path": "Notes" }, { "path": "Widget.Code" } ] } }
                """;

            ReportResult result = await fixture.RunAsync(subject, Inline(ReportRunDatabase.Parts, ReportKind.List, Document));

            // --- W3 is the one plain widget above 20; W4 is above it but fancy ---
            Assert.Equal(["d"], Strings(result, 0));
            Assert.Equal(["W3"], Strings(result, 1));

            // --- Each row opens its owner's record at its collection, by the owner's id ---
            ReportRowIdentity identity = Assert.IsType<ReportRowIdentity>(result.Table!.Identity);
            Assert.Equal((ReportRunDatabase.Parts, ReportRunDatabase.Widgets, "Parts", null), (identity.Entity, identity.OwnerEntity, identity.Collection, identity.ChildIdOrdinal));
            Assert.Equal([31], Ints(result.Table.Rows, identity.IdOrdinal));
            Assert.Equal([3], Ints(result.Table.Rows, identity.OwnerIdOrdinal!.Value));
        }

        /// <summary>A grandchild root rebases through its parent and its owner, and opens its record through the intermediate child.</summary>
        /// <returns>A task that completes when the run was checked.</returns>
        [Fact]
        public async Task A_grandchild_root_rebases_through_its_parent_and_owner_and_a_list_opens_the_intermediate_child()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Grandchild viewer", ReadPlainWidgets);
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 2, "list": { "columns": [ { "path": "Text" }, { "path": "WidgetPart.Notes" }, { "path": "WidgetPart.Widget.Code" } ], "orderBy": [ { "term": 0 } ] } }
                """;

            ReportResult result = await fixture.RunAsync(subject, Inline(ReportRunDatabase.PartNotes, ReportKind.List, Document));

            // --- The notes of the plain widgets' parts: a's two and d's one; c's is a fancy widget's ---
            Assert.Equal(["n1", "n2", "n4"], Strings(result, 0));
            Assert.Equal(["a", "a", "d"], Strings(result, 1));
            Assert.Equal(["W1", "W1", "W3"], Strings(result, 2));

            // --- Each row opens the top-level owner's record at the intermediate child, by its id ---
            ReportRowIdentity identity = Assert.IsType<ReportRowIdentity>(result.Table!.Identity);
            Assert.Equal((ReportRunDatabase.PartNotes, ReportRunDatabase.Widgets), (identity.Entity, identity.OwnerEntity));
            Assert.Equal([1, 1, 3], Ints(result.Table.Rows, identity.OwnerIdOrdinal!.Value));
            Assert.Equal([11, 11, 31], Ints(result.Table.Rows, identity.ChildIdOrdinal!.Value));
        }

        /// <summary>A child or grandchild root is refused to a viewer who may not read its owner.</summary>
        /// <returns>A task that completes when the runs were checked.</returns>
        [Fact]
        public async Task A_child_or_grandchild_root_is_refused_to_a_viewer_who_may_not_read_its_owner()
        {
            (_, string subject) = await fixture.SeedCallerAsync("No owner grant");
            const string Document = /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Id" } ] } }""";

            ForbiddenException child = await Assert.ThrowsAsync<ForbiddenException>(() => fixture.RunAsync(subject, Inline(ReportRunDatabase.Parts, ReportKind.List, Document)));
            ForbiddenException grandchild = await Assert.ThrowsAsync<ForbiddenException>(() => fixture.RunAsync(subject, Inline(ReportRunDatabase.PartNotes, ReportKind.List, Document)));

            Assert.Equal((ForbiddenReason.NoGrant, AccessActions.Read), (child.Reason, child.Action));
            Assert.Equal((ForbiddenReason.NoGrant, AccessActions.Read), (grandchild.Reason, grandchild.Action));
        }

        /// <summary>An export of a child root writes the rows its screen shows.</summary>
        /// <returns>A task that completes when the export was checked.</returns>
        [Fact]
        public async Task An_export_of_a_child_root_writes_the_rows_its_screen_shows()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Child exporter", ReadPlainWidgets);
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 2, "list": { "columns": [ { "path": "Notes", "label1": "Notes" }, { "path": "Widget.Code", "label1": "Widget" } ], "orderBy": [ { "term": 0 } ] } }
                """;

            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject);
            using var parsed = JsonDocument.Parse(Document);
            ReportExportRequest request = new(null, new ReportInline(ReportRunDatabase.Parts, ReportKind.List, parsed.RootElement.Clone(), null, null), null, null);
            ApiActionDescriptor export = scope.ServiceProvider.GetRequiredService<IStackRegistry>().Find(ReportRunDatabase.Reports)!.Actions
                .OfType<ApiActionDescriptor>()
                .Single(static candidate => candidate.Name == "export");
            await using ExportOutcome outcome = Assert.IsType<ExportOutcome>(await scope.ServiceProvider.GetRequiredService<IApiActionInvoker>().InvokeAsync(export, request, Token));

            List<List<string>> sheet = Sheet(outcome.Workbook);
            Assert.Equal(["Notes", "Widget"], sheet[0]);
            Assert.Equal([["a", "W1"], ["b", "W1"], ["d", "W3"]], sheet.Skip(1));
        }

        /// <summary>An inline run of the default page.</summary>
        /// <param name="root">The root.</param>
        /// <param name="kind">The kind.</param>
        /// <param name="document">The definition document.</param>
        /// <returns>The request.</returns>
        private static ReportRunRequest Inline(string root, ReportKind kind, string document)
        {
            using var parsed = JsonDocument.Parse(document);
            return new ReportRunRequest(null, new ReportInline(root, kind, parsed.RootElement.Clone(), null, null), null, null, 0, null, false);
        }

        /// <summary>The text cells of a result's column, read through its ordinals, nulls included.</summary>
        /// <param name="result">The result.</param>
        /// <param name="column">The result column.</param>
        /// <returns>The values.</returns>
        private static List<string?> Strings(ReportResult result, int column)
        {
            QueryRowSet rows = result.Table!.Rows;
            int ordinal = result.Table.ColumnOrdinals[column][0];
            string?[] values = (string?[])rows.GetBuffer(ordinal);
            return [.. values.Take(rows.RowCount).Select((value, row) => rows.IsNull(ordinal, row) ? null : value)];
        }

        /// <summary>The integer cells of a row-set column.</summary>
        /// <param name="rows">The rows.</param>
        /// <param name="ordinal">The row-set column.</param>
        /// <returns>The values.</returns>
        private static List<int> Ints(QueryRowSet rows, int ordinal)
        {
            Array buffer = rows.GetBuffer(ordinal);
            return [.. Enumerable.Range(0, rows.RowCount).Select(row => Convert.ToInt32(buffer.GetValue(row), System.Globalization.CultureInfo.InvariantCulture))];
        }

        /// <summary>The first sheet's rows, header first, each the cells' texts in column order.</summary>
        /// <param name="workbook">The workbook, which is rewound after reading.</param>
        /// <returns>The rows.</returns>
        private static List<List<string>> Sheet(Stream workbook)
        {
            using MemoryStream copy = new();
            workbook.Position = 0;
            workbook.CopyTo(copy);
            workbook.Position = 0;

            using var document = SpreadsheetDocument.Open(copy, isEditable: false);
            WorkbookPart part = document.WorkbookPart!;
            Sheet sheet = part.Workbook!.Sheets!.Elements<Sheet>().First();
            Worksheet worksheet = ((WorksheetPart)part.GetPartById(sheet.Id!.Value!)).Worksheet!;
            return [.. worksheet.Descendants<Row>().Select(static row => row.Elements<Cell>().Select(static cell => cell.InlineString?.InnerText ?? cell.CellValue?.Text ?? string.Empty).ToList())];
        }
    }
}
