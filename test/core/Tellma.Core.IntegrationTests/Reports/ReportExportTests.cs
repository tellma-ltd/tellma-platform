// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.AspNetCore.Problems;
using Tellma.Core.Excel;
using Tellma.Core.IntegrationTests.Access;
using Tellma.Core.IntegrationTests.Data;
using Tellma.Core.Localization;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;
using Tellma.Core.Sharing;
using Tellma.Testing.Entities;

namespace Tellma.Core.IntegrationTests.Reports
{
    /// <summary>
    ///     The reports' exports against real tenant databases: the sheet the layout plans and the rows
    ///     it lays out for each kind and shape; the workbook the <c>export</c> action writes, its
    ///     totals those of the screen across several pages; the refusals past the synchronous cap
    ///     and past a worksheet's width; and the coded reports' exports by key, the platform's
    ///     invoking the report action once, a custom one titled by its title key, and the refusals of
    ///     a report without an export and of a custom export started in the background; a background
    ///     export's progress; a chart under the synchronous
    ///     cap; a start's argument refusals; the grant each source asks for, on both routes and in the
    ///     job; the viewer's grants; a file column; and a ragged tree's
    ///     empty levels.
    /// </summary>
    /// <param name="fixture">The seeded tenant databases.</param>
    [Trait("Category", "Integration")]
    public sealed class ReportExportTests(ReportRunDatabase fixture) : IClassFixture<ReportRunDatabase>
    {
        /// <summary>The widgets' resource.</summary>
        private const string Widgets = ReportRunDatabase.Widgets;

        /// <summary>The exported coded reports' securable resource.</summary>
        private const string ExportedResource = ExportedReports.Resource;

        /// <summary>A grant to read every widget.</summary>
        private static readonly (string, string, string?) ReadWidgets = (Widgets, AccessActions.Read, null);

        /// <summary>A grant to read every link.</summary>
        private static readonly (string, string, string?) ReadLinks = (ReportRunDatabase.Links, AccessActions.Read, null);

        /// <summary>A grant to read every node.</summary>
        private static readonly (string, string, string?) ReadNodes = (ReportRunDatabase.Nodes, AccessActions.Read, null);

        /// <summary>A grant to run the exported coded reports.</summary>
        private static readonly (string, string, string?) RunExported = (ExportedResource, AccessActions.Read, null);

        /// <summary>The blob owners' resource.</summary>
        private const string BlobOwners = "fixture.BlobOwner";

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        // --- The layout: one sheet per kind and shape (spec 0033 §12.2) ---

        [Fact]
        public async Task A_list_lays_out_one_row_per_record_under_its_headers_in_both_shapes_leaving_its_images_out()
        {
            string subject = await CallerAsync("List layout", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                {
                  "formatVersion": 2,
                  "list": {
                    "columns": [ { "path": "Code", "label1": "Code" }, { "path": "Image", "label1": "Image" }, { "path": "Price", "label1": "Price" }, { "path": "CreatedBy", "label1": "By" } ],
                    "orderBy": [ { "term": 0 } ]
                  }
                }
                """;

            foreach (ReportSheetShape shape in (ReportSheetShape[])[ReportSheetShape.Compact, ReportSheetShape.Flat])
            {
                (ReportSheet sheet, List<ReportSheetRow> rows) = await LayoutAsync(subject, Run(ReportKind.List, Document), shape);

                // The image is left out; the navigation is its display name, as text.
                Assert.Equal([["Code", "Price", "By"]], sheet.HeaderRows);
                Assert.Equal(0, sheet.FrozenColumns);
                Assert.Equal(["W1", "W2", "W3", "W4", "W5"], rows.Select(static row => row.Cells[0]));
                Assert.Equal([10.5m, null, 30m, 40m, 0m], rows.Select(static row => (decimal?)row.Cells[1]));
                Assert.All(rows, static row => Assert.False(string.IsNullOrEmpty(Assert.IsType<string>(row.Cells[2]))));
                Assert.All(rows, static row => Assert.Equal((ReportRowKind.Normal, 0), (row.Kind, row.Depth)));
            }
        }

        [Fact]
        public async Task A_summary_lays_out_its_groups_then_the_totals_row_captioned_in_its_first_empty_cell()
        {
            string subject = await CallerAsync("Summary layout", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 2, "summary": { "columns": [ { "path": "Code", "label1": "Code" }, { "expr": "sum(Price)", "label1": "Sum" } ], "totals": true } }
                """;

            (ReportSheet sheet, List<ReportSheetRow> rows) = await LayoutAsync(subject, Run(ReportKind.Summary, Document), ReportSheetShape.Compact);

            Assert.Equal([["Code", "Sum"]], sheet.HeaderRows);
            Assert.Equal(["W1", "W2", "W3", "W4", "W5", "Total"], rows.Select(static row => row.Cells[0]));
            Assert.Equal(80.5m, Convert.ToDecimal(rows[^1].Cells[1], CultureInfo.InvariantCulture));
            Assert.Equal([.. Enumerable.Repeat(ReportRowKind.Normal, 5), ReportRowKind.Total], rows.Select(static row => row.Kind));
        }

        [Fact]
        public async Task A_chart_lays_out_one_table_of_its_points()
        {
            string subject = await CallerAsync("Chart layout", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 2, "chart": { "type": "bar", "dimensions": [ { "path": "Code", "label1": "Code" } ], "measure": { "expr": "count()", "label1": "Count" } } }
                """;

            (ReportSheet sheet, List<ReportSheetRow> rows) = await LayoutAsync(subject, Run(ReportKind.Chart, Document), ReportSheetShape.Compact);

            Assert.Equal([["Code", "Count"]], sheet.HeaderRows);
            Assert.Equal(["W1", "W2", "W3", "W4", "W5"], rows.Select(static row => row.Cells[0]).Order());
            Assert.All(rows, static row => Assert.Equal(1m, Convert.ToDecimal(row.Cells[1], CultureInfo.InvariantCulture)));
        }

        [Fact]
        public async Task A_compact_pivot_lays_its_column_members_out_with_the_total_last_and_its_rows_with_the_total_last()
        {
            string subject = await CallerAsync("Compact pivot", ReadWidgets);
            ReportRunRequest request = Run(ReportKind.Pivot, KindsByYear);

            (ReportSheet sheet, List<ReportSheetRow> rows) = await LayoutAsync(subject, request, ReportSheetShape.Compact);

            // --- One header row for the one column level and the one measure; the row headers frozen ---
            Assert.Equal([["Kind", "2026", "(None)", "Total"]], sheet.HeaderRows);
            Assert.Equal(1, sheet.FrozenColumns);

            // --- Each kind, then the total: Fancy is due once in 2026 and once never; Plain three times in 2026 ---
            Assert.Equal(
                [
                    ("Fancy", 1m, 1m, 2m, ReportRowKind.Normal),
                    ("Plain", 3m, null, 3m, ReportRowKind.Normal),
                    ("Total", 4m, 1m, 5m, ReportRowKind.Total),
                ],
                rows.Select(static row => ((string)row.Cells[0]!, Number(row.Cells[1]), Number(row.Cells[2]), Number(row.Cells[3]), row.Kind)));
        }

        [Fact]
        public async Task A_flat_pivot_lays_out_one_row_per_cell_with_a_rolled_up_position_marked()
        {
            string subject = await CallerAsync("Flat pivot", ReadWidgets);
            ReportRunRequest request = Run(ReportKind.Pivot, KindsByYear);

            (ReportSheet sheet, List<ReportSheetRow> rows) = await LayoutAsync(subject, request, ReportSheetShape.Flat);

            // --- A column per level, then the measure; nothing frozen ---
            Assert.Equal([["Kind", "Year", "Count"]], sheet.HeaderRows);
            Assert.Equal(0, sheet.FrozenColumns);

            // --- Every cell, a total's position rolled up; the grand total a total row ---
            string[] expected =
            [
                "(Total)|(None)|1", "(Total)|2026|4", "(Total)|(Total)|5",
                "Fancy|(None)|1", "Fancy|2026|1", "Fancy|(Total)|2",
                "Plain|2026|3", "Plain|(Total)|3",
            ];
            Assert.Equal(expected.Order(StringComparer.Ordinal), rows.Select(static row => string.Join('|', row.Cells.Select(Text))).Order(StringComparer.Ordinal));
            Assert.Equal(ReportRowKind.Total, Assert.Single(rows, static row => row.Kind == ReportRowKind.Total).Kind);
            Assert.Equal("(Total)|(Total)|5", string.Join('|', Assert.Single(rows, static row => row.Kind == ReportRowKind.Total).Cells.Select(Text)));
        }

        [Fact]
        public async Task A_tree_pivot_lays_out_its_subtotals_and_phantoms_at_their_depths_and_a_navigation_with_its_id_when_flat()
        {
            string subject = await CallerAsync("Tree pivot", ReadLinks, ReadNodes);
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 2, "pivot": { "rows": [ { "path": "Node", "label1": "Node" } ], "columns": [], "measures": [ { "expr": "count()", "label1": "Count" } ], "rowTotals": true, "columnTotals": true } }
                """;
            ReportRunRequest request = Run(ReportKind.Pivot, Document, ReportRunDatabase.Links);

            // --- Compact: a measure row stands in for the absent column levels; a parent is a subtotal, its own rows a phantom ---
            (ReportSheet compact, List<ReportSheetRow> rows) = await LayoutAsync(subject, request, ReportSheetShape.Compact);
            Assert.Equal([["Node", "Count"]], compact.HeaderRows);
            Assert.Equal(
                [
                    (ReportRowKind.Subtotal, 1), (ReportRowKind.Phantom, 2), (ReportRowKind.Subtotal, 2), (ReportRowKind.Phantom, 3),
                    (ReportRowKind.Normal, 3), (ReportRowKind.Normal, 2), (ReportRowKind.Normal, 1), (ReportRowKind.Total, 0),
                ],
                rows.Select(static row => (row.Kind, row.Depth)));

            // Each phantom follows its parent, captioned over the parent's caption.
            Assert.All(
                Enumerable.Range(1, rows.Count - 1).Where(index => rows[index].Kind == ReportRowKind.Phantom),
                index => Assert.Equal((string)rows[index - 1].Cells[0]! + " (direct)", rows[index].Cells[0]));

            // --- Flat: each tree level a column with the member's id beside it ---
            (ReportSheet flat, List<ReportSheetRow> cells) = await LayoutAsync(subject, request, ReportSheetShape.Flat);
            IReadOnlyList<string?> headers = flat.HeaderRows[0];
            Assert.Equal("Count", headers[^1]);
            Assert.All(
                Enumerable.Range(0, (headers.Count - 1) / 2),
                level => Assert.Equal(headers[2 * level] + " Id", headers[(2 * level) + 1]));
            Assert.All(cells, row => Assert.All(
                Enumerable.Range(0, (headers.Count - 1) / 2),
                level => Assert.True(row.Cells[(2 * level) + 1] is null or decimal or int or long, row.Cells[(2 * level) + 1]?.GetType().Name)));

            // --- A parent's levels below it are rolled up; a leaf's below it, ragged, are empty ---
            // Each row's three levels: a member (m), rolled up (T) or empty (blank).
            Assert.Equal(["Node 1", "Node 2", "Node 3"], Enumerable.Range(0, 3).Select(level => headers[2 * level]));
            string[] expected =
            [
                "m|T|T", "m|m|", "m|m|T", "m|m|m", "m|m|m", "m|m|", "m||", "T|T|T",
            ];
            Assert.Equal(
                expected.Order(StringComparer.Ordinal),
                cells.Select(static row => string.Join('|', Enumerable.Range(0, 3).Select(level => row.Cells[2 * level] switch
                {
                    null => string.Empty,
                    "(Total)" => "T",
                    _ => "m",
                }))).Order(StringComparer.Ordinal));
            Assert.All(
                cells.Where(static row => row.Cells[4] is null),
                static row => Assert.Null(row.Cells[5]));
        }

        // --- The workbook: the route, its totals over several pages (spec 0033 §12.1) ---

        [Fact]
        public async Task An_export_writes_every_row_and_its_totals_equal_the_screens_even_over_several_pages()
        {
            string subject = await CallerAsync("Totals across pages", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                {
                  "formatVersion": 2,
                  "summary": {
                    "columns": [ { "path": "Code", "label1": "Code" }, { "expr": "sum(Price)", "label1": "Sum" }, { "expr": "count()", "label1": "Count" }, { "expr": "sum(Price) / count()", "label1": "Mean" } ],
                    "totals": true
                  }
                }
                """;

            // --- The screen: one page that holds every row, so it carries the totals ---
            ReportResult screen = await fixture.RunAsync(subject, Run(ReportKind.Summary, Document));
            QueryRowSet totals = Assert.IsType<QueryRowSet>(screen.Table!.Totals);
            decimal[] expected = [.. Enumerable.Range(1, 3).Select(column => Convert.ToDecimal(totals.GetBuffer(screen.Table.ColumnOrdinals[column][0]).GetValue(0), CultureInfo.InvariantCulture))];

            // --- The export, on an instance whose page holds two rows: three pages ---
            await using ServiceProvider instance = fixture.Connect.CreateInstance(configure: static services =>
                services.PostConfigure<ReportsOptions>(static options => (options.DefaultTake, options.MaxTake) = (2, 2)));
            await using ExportOutcome outcome = await ExportAsync(subject, Export(ReportKind.Summary, Document), instance);
            List<Dictionary<string, string>> sheet = Sheet(outcome.Workbook);

            Assert.Equal(["Code", "Sum", "Count", "Mean"], sheet[0].Values);
            Assert.Equal(["W1", "W2", "W3", "W4", "W5", "Total"], sheet.Skip(1).Select(static row => row["A"]));
            Assert.Equal(expected, ((string[])["B", "C", "D"]).Select(column => decimal.Parse(sheet[^1][column], NumberStyles.Float, CultureInfo.InvariantCulture)));
            // The file is named by the screen's title, "Widget – summary", made safe for a file name.
            Assert.Matches(@"^Widget summary \d{4}-\d{2}-\d{2} \d{4}\.xlsx$", outcome.FileName);
        }

        // --- The refusals: past the synchronous cap, past a worksheet (spec 0033 §12.1, §12.2) ---

        [Fact]
        public async Task An_export_past_the_synchronous_cap_is_refused_naming_the_background_route()
        {
            string subject = await CallerAsync("Past the cap", ReadWidgets);
            await using ServiceProvider instance = fixture.Connect.CreateInstance(configure: static services =>
                services.PostConfigure<ExcelOptions>(static options => options.MaxSynchronousExportRows = 2));

            LimitExceededException refused = await Assert.ThrowsAsync<LimitExceededException>(
                () => ExportAsync(subject, Export(ReportKind.List, /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Code" } ] } }"""), instance));

            Assert.Equal((ExcelErrorCodes.ExportRowLimitExceeded, 2, "export/start"), (refused.Limit, refused.Maximum, refused.Remedy));
            Assert.True(refused.Actual > 2, refused.Actual.ToString(CultureInfo.InvariantCulture));
        }

        [Fact]
        public async Task A_compact_pivot_wider_than_a_worksheet_is_refused_and_its_flat_sheet_is_not()
        {
            string subject = await CallerAsync("Too wide", ReadWidgets);
            ReportResult result = Wide(ColumnLetters.MaxColumns);
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject);
            IReportLayout layout = scope.ServiceProvider.GetRequiredService<IReportLayout>();

            LimitExceededException refused = Assert.Throws<LimitExceededException>(() => layout.Plan(result, ReportSheetShape.Compact));

            Assert.Equal((ReportLimitNames.ExportTooWide, ColumnLetters.MaxColumns + 2, ColumnLetters.MaxColumns), (refused.Limit, refused.Actual, refused.Maximum));
            Assert.Equal(2, layout.Plan(result, ReportSheetShape.Flat).Columns.Count);
            Assert.Equal(ColumnLetters.MaxColumns, layout.Plan(Wide(ColumnLetters.MaxColumns - 2), ReportSheetShape.Compact).Columns.Count);
        }

        // --- Coded reports by key (spec 0033 §11.4, §12.1) ---

        [Fact]
        public async Task A_coded_reports_platform_export_invokes_its_action_once_with_the_arguments_bound_by_key_ignoring_case()
        {
            await using ServiceProvider instance = CreateInstance();
            string subject = await CallerAsync("Platform export", ReadWidgets, RunExported);
            ExportedRuns runs = instance.GetRequiredService<ExportedRuns>();

            await using ExportOutcome outcome = await ExportAsync(subject, Coded(ExportedReports.PlatformKey, ("kind", "\"Plain\"")), instance);

            Assert.Equal(1, runs.Platform);
            Assert.Equal(3, outcome.Rows);
            Assert.StartsWith("Exported_Platform ", outcome.FileName, StringComparison.Ordinal);
            Assert.Equal(["W1", "W3", "W5"], Sheet(outcome.Workbook).Skip(1).Select(static row => row["A"]));
        }

        [Fact]
        public async Task A_coded_reports_integer_argument_binds_from_its_runs_own_echo_and_as_a_number_and_a_fraction_is_refused()
        {
            await using ServiceProvider instance = CreateInstance();
            string subject = await CallerAsync("Numbered export", ReadWidgets, RunExported);

            // --- The run's echo writes the number as the wire's decimal text; the export takes the echo back as it is ---
            ReportResult run;
            await using (AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject, services: instance))
            {
                ApiActionDescriptor action = scope.ServiceProvider.GetRequiredService<CodedReportRegistry>().ActionOf(ExportedReports.NumberedKey)!;
                run = Assert.IsType<ReportResult>(await scope.ServiceProvider.GetRequiredService<IApiActionInvoker>().InvokeAsync(action, new NumberedArguments(3), Token));
            }

            ReportArgumentValue echoed = Assert.Single(run.Arguments);
            Assert.Equal("\"3\"", echoed.Value?.GetRawText());
            var echo = run.Arguments.ToDictionary(static argument => argument.Key, static argument => argument.Value!.Value, StringComparer.Ordinal);
            await using (ExportOutcome outcome = await ExportAsync(subject, new ReportExportRequest(null, null, ExportedReports.NumberedKey, echo), instance))
            {
                Assert.Equal(["W1", "W2", "W3"], Sheet(outcome.Workbook).Skip(1).Select(static row => row["A"]));
            }

            // --- The background start binds the echo the same way, and a JSON number binds as before ---
            _ = await StartAsync(subject, new ReportExportRequest(null, null, ExportedReports.NumberedKey, echo), instance);
            await using (ExportOutcome number = await ExportAsync(subject, Coded(ExportedReports.NumberedKey, ("maxId", "2")), instance))
            {
                Assert.Equal(["W1", "W2"], Sheet(number.Workbook).Skip(1).Select(static row => row["A"]));
            }

            // --- A fraction, a number past the member's range and text that is no number are refused at the key ---
            foreach (string refused in (string[])["\"2.5\"", "2.5", "3000000000", "\"three\""])
            {
                ValidationException invalid = await Assert.ThrowsAsync<ValidationException>(() => ExportAsync(subject, Coded(ExportedReports.NumberedKey, ("maxId", refused)), instance));
                ValidationError error = Assert.Single(invalid.Errors);
                Assert.Equal(("arguments.maxId", ReportValidationCodes.ArgumentInvalid), (ValidationPaths.Render(error.Path, ValidationRoot.Body), error.Code));
            }
        }

        [Fact]
        public async Task An_export_sending_null_for_a_defaulted_argument_omits_it_as_the_run_did_while_an_absent_one_takes_the_default()
        {
            string subject = await CallerAsync("Explicit omission", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                {
                  "formatVersion": 2,
                  "parameters": [ { "key": "MinId", "type": "Numeric", "default": "3" } ],
                  "filter": "Id >= @MinId",
                  "list": { "columns": [ { "path": "Code" } ], "orderBy": [ { "term": 0 } ] }
                }
                """;

            // --- The run a cleared field asks for: the default not applied, every widget shown, the parameter echoed as omitted ---
            ReportRunRequest cleared = Run(ReportKind.List, Document) with
            {
                Arguments = new Dictionary<string, JsonElement>(StringComparer.Ordinal) { ["MinId"] = JsonSerializer.SerializeToElement<object?>(null) },
            };
            ReportResult run;
            await using (AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject))
            {
                run = await ReportRunDatabase.RunAsync(scope, cleared);
            }

            Assert.Equal(ReportArgumentSource.Omitted, Assert.Single(run.Arguments).Source);
            Assert.Equal(5, run.Table!.Rows.RowCount);

            // --- Its export with the explicit null writes the same rows; one without the key takes the default ---
            await using ExportOutcome omitted = await ExportAsync(subject, Export(ReportKind.List, Document) with { Arguments = cleared.Arguments });
            Assert.Equal(["W1", "W2", "W3", "W4", "W5"], Sheet(omitted.Workbook).Skip(1).Select(static row => row["A"]));
            await using ExportOutcome defaulted = await ExportAsync(subject, Export(ReportKind.List, Document));
            Assert.Equal(["W3", "W4", "W5"], Sheet(defaulted.Workbook).Skip(1).Select(static row => row["A"]));
        }

        [Fact]
        public async Task A_coded_reports_arguments_are_refused_at_their_keys_and_a_key_twice_in_two_cases_is_a_bad_request()
        {
            await using ServiceProvider instance = CreateInstance();
            string subject = await CallerAsync("Coded arguments", ReadWidgets, RunExported);

            ValidationException missing = await Assert.ThrowsAsync<ValidationException>(() => ExportAsync(subject, Coded(ExportedReports.PlatformKey), instance));
            ValidationError error = Assert.Single(missing.Errors);
            Assert.Equal(("Arguments.Kind", ReportValidationCodes.ArgumentRequired), (error.Path.ToString(), error.Code));
            Assert.Equal("arguments.kind", ValidationPaths.Render(error.Path, ValidationRoot.Body));

            _ = await Assert.ThrowsAsync<BadRequestException>(() => ExportAsync(subject, Coded(ExportedReports.PlatformKey, ("kind", "\"Plain\""), ("KIND", "\"Fancy\"")), instance));
            Assert.Equal(0, instance.GetRequiredService<ExportedRuns>().Platform);
        }

        [Fact]
        public async Task A_coded_reports_custom_export_runs_its_own_action_titled_by_its_title_key_and_is_refused_in_the_background()
        {
            await using ServiceProvider instance = CreateInstance();
            string subject = await CallerAsync("Custom export", ReadWidgets, RunExported);

            await using (ExportOutcome outcome = await ExportAsync(subject, Coded(ExportedReports.CustomKey), instance))
            {
                Assert.Equal(1, instance.GetRequiredService<ExportedRuns>().Custom);
                Assert.Equal(5, outcome.Rows);
                Assert.StartsWith("Exported_Custom ", outcome.FileName, StringComparison.Ordinal);
            }

            _ = await Assert.ThrowsAsync<BadRequestException>(() => StartAsync(subject, Coded(ExportedReports.CustomKey), instance));
            Assert.Equal(1, instance.GetRequiredService<ExportedRuns>().Custom);
        }

        [Fact]
        public async Task A_coded_report_without_an_export_an_unknown_key_and_a_request_naming_no_one_report_are_bad_requests()
        {
            await using ServiceProvider instance = CreateInstance();
            string subject = await CallerAsync("No export", ReadWidgets, RunExported);

            _ = await Assert.ThrowsAsync<BadRequestException>(() => ExportAsync(subject, Coded(ExportedReports.NoneKey), instance));
            _ = await Assert.ThrowsAsync<BadRequestException>(() => StartAsync(subject, Coded(ExportedReports.NoneKey), instance));
            _ = await Assert.ThrowsAsync<BadRequestException>(() => ExportAsync(subject, Coded("exported-nonesuch"), instance));
            _ = await Assert.ThrowsAsync<BadRequestException>(() => ExportAsync(subject, new ReportExportRequest(null, null, null, null), instance));
            _ = await Assert.ThrowsAsync<BadRequestException>(() => ExportAsync(subject, Coded(ExportedReports.PlatformKey) with { Id = 1 }, instance));
        }

        [Fact]
        public async Task A_coded_export_never_widens_access_a_caller_without_the_reports_grant_is_refused()
        {
            await using ServiceProvider instance = CreateInstance();
            string subject = await CallerAsync("No grant", ReadWidgets);

            ForbiddenException refused = await Assert.ThrowsAsync<ForbiddenException>(() => ExportAsync(subject, Coded(ExportedReports.PlatformKey, ("Kind", "\"Plain\"")), instance));

            Assert.Equal(ExportedResource, refused.Resource);
            Assert.Equal(0, instance.GetRequiredService<ExportedRuns>().Platform);
        }

        // --- Authorization by source, on both routes and in the job (spec 0033 §12.1) ---

        [Fact]
        public async Task A_coded_report_exports_without_any_grant_on_the_reports_while_a_stored_and_an_inline_one_are_refused_before_they_load()
        {
            // --- One who reads widgets and runs the coded reports, on an instance that grants no one the reports ---
            await using ServiceProvider instance = CreateInstance(grantReports: false);
            string subject = await CallerAsync("Coded reports only", ReadWidgets, RunExported);
            ReportExportRequest coded = Coded(ExportedReports.PlatformKey, ("Kind", "\"Plain\""));

            // --- The platform's export, its background start and the job's own run, and a custom export ---
            await using (ExportOutcome outcome = await ExportAsync(subject, coded, instance))
            {
                Assert.Equal(3, outcome.Rows);
            }

            _ = await StartAsync(subject, coded, instance);
            await using (ExportOutcome outcome = await RunAsync(subject, coded, instance))
            {
                Assert.Equal(3, outcome.Rows);
            }

            await using (ExportOutcome outcome = await ExportAsync(subject, Coded(ExportedReports.CustomKey), instance))
            {
                Assert.Equal(5, outcome.Rows);
            }

            // --- A stored report everyone is granted, one that does not exist, one through a dashboard, an inline one
            // and one whose document is no report: all refused alike, so none was looked up or read ---
            int stored = await fixture.NextReportIdAsync();
            await fixture.SeedStandardAsync(ConnectDatabase.TenantA, stored, ReportKind.List, Codes);
            ReportExportRequest[] others =
            [
                new(stored, null, null, null),
                new(int.MaxValue, null, null, null),
                new(stored, null, null, null, DashboardId: 1),
                Export(ReportKind.List, Codes),
                Export(ReportKind.List, /*lang=json,strict*/ """{ "formatVersion": 2, "nonesuch": {} }"""),
            ];
            foreach (ReportExportRequest request in others)
            {
                foreach (Func<Task> export in (Func<Task>[])[() => ExportAsync(subject, request, instance), () => StartAsync(subject, request, instance), () => RunAsync(subject, request, instance)])
                {
                    ForbiddenException refused = await Assert.ThrowsAsync<ForbiddenException>(export);
                    Assert.Equal((ReportRunDatabase.Reports, AccessActions.Read), (refused.Resource, refused.Action));
                }
            }

            // --- With the reports' read and nothing else changed, the same caller exports the stored one and the inline one ---
            string reader = await CallerAsync("Report reader", ReadWidgets, (ReportRunDatabase.Reports, AccessActions.Read, null));
            foreach (ReportExportRequest request in (ReportExportRequest[])[others[0], others[3]])
            {
                await using ExportOutcome waited = await ExportAsync(reader, request, instance);
                await using ExportOutcome queued = await RunAsync(reader, request, instance);
                _ = await StartAsync(reader, request, instance);
                Assert.Equal((5, 5), (waited.Rows, queued.Rows));
            }
        }

        [Fact]
        public async Task Reading_the_reports_opens_no_coded_report_whose_own_grant_is_checked_before_its_arguments_and_no_data()
        {
            await using ServiceProvider instance = CreateInstance();

            // --- One who reads every report but runs no coded one: refused the coded report's own securable, though
            // the required argument is missing, which only one who holds the grant is told ---
            string reader = await CallerAsync("Every report reader", ReadWidgets, (ReportRunDatabase.Reports, AccessActions.Read, null));
            ReportExportRequest missing = Coded(ExportedReports.PlatformKey);
            foreach (Func<Task> export in (Func<Task>[])
                [() => ExportAsync(reader, missing, instance), () => StartAsync(reader, missing, instance), () => RunAsync(reader, missing, instance), () => ExportAsync(reader, Coded(ExportedReports.CustomKey), instance)])
            {
                ForbiddenException refused = await Assert.ThrowsAsync<ForbiddenException>(export);
                Assert.Equal((ExportedResource, AccessActions.Read), (refused.Resource, refused.Action));
            }

            ExportedRuns runs = instance.GetRequiredService<ExportedRuns>();
            Assert.Equal((0, 0), (runs.Platform, runs.Custom));

            // --- One who holds both but not the data: every source is refused the widgets ---
            string dataless = await CallerAsync("No data", RunExported, (ReportRunDatabase.Reports, AccessActions.Read, null));
            int stored = await fixture.NextReportIdAsync();
            await fixture.SeedStandardAsync(ConnectDatabase.TenantA, stored, ReportKind.List, Codes);
            foreach (ReportExportRequest request in (ReportExportRequest[])
                [Coded(ExportedReports.PlatformKey, ("Kind", "\"Plain\"")), Coded(ExportedReports.CustomKey), new(stored, null, null, null), Export(ReportKind.List, Codes)])
            {
                ForbiddenException refused = await Assert.ThrowsAsync<ForbiddenException>(() => ExportAsync(dataless, request, instance));
                Assert.Equal((Widgets, AccessActions.Read), (refused.Resource, refused.Action));
            }
        }

        [Fact]
        public async Task An_unknown_key_is_a_bad_request_for_a_caller_with_no_grant_at_all_as_for_any_other()
        {
            await using ServiceProvider instance = CreateInstance(grantReports: false);
            string subject = await CallerAsync("No grant at all");
            ReportExportRequest unknown = Coded("exported-nonesuch");

            _ = await Assert.ThrowsAsync<BadRequestException>(() => ExportAsync(subject, unknown, instance));
            _ = await Assert.ThrowsAsync<BadRequestException>(() => StartAsync(subject, unknown, instance));
            _ = await Assert.ThrowsAsync<BadRequestException>(() => RunAsync(subject, unknown, instance));
        }

        // --- The background: an export's progress (spec 0019 §12.3) ---

        [Fact]
        public async Task A_background_export_reports_its_progress_as_a_percent_of_the_first_pages_count_and_ends_with_the_screens_totals()
        {
            string subject = await CallerAsync("Background progress", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 2, "summary": { "columns": [ { "path": "Code", "label1": "Code" }, { "expr": "sum(Price)", "label1": "Sum" } ], "totals": true } }
                """;

            // --- The job's run, on an instance whose page holds two rows: three pages of five groups ---
            await using ServiceProvider instance = fixture.Connect.CreateInstance(configure: static services =>
                services.PostConfigure<ReportsOptions>(static options => (options.DefaultTake, options.MaxTake) = (2, 2)));
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject, services: instance);
            List<(int Written, int? Total)> reported = [];
            ExportRun run = new(scope.ServiceProvider.GetRequiredService<ExcelContextFactory>().Create(), (written, total) => reported.Add((written, total)));
            await using ExportOutcome outcome = await scope.ServiceProvider.GetRequiredService<ReportExporter>().RunAsync(Export(ReportKind.Summary, Document), run, Token);

            // --- Each page's rows against the first page's count, which the job turns into a percent ---
            Assert.Equal([(2, 5), (4, 5), (5, 5)], reported.Select(static entry => (entry.Written, entry.Total ?? -1)));
            Assert.Equal<byte?>([40, 80, 99], reported.Select(static entry => ExcelJobs.Percent(entry.Written, entry.Total)));

            // --- The workbook ends with the totals over every page ---
            List<Dictionary<string, string>> sheet = Sheet(outcome.Workbook);
            Assert.Equal(["W1", "W2", "W3", "W4", "W5", "Total"], sheet.Skip(1).Select(static row => row["A"]));
            Assert.Equal(80.5m, decimal.Parse(sheet[^1]["B"], NumberStyles.Float, CultureInfo.InvariantCulture));
        }

        [Fact]
        public async Task A_report_runs_in_a_background_exports_entered_localization_rather_than_the_job_scopes_negotiated_one()
        {
            await fixture.SetSecondTenantSecondaryLanguageAsync("ar");
            await using ServiceProvider bilingual = fixture.Connect.CreateInstance(static services => services.Replace(ServiceDescriptor.Singleton(new LanguageDeclaration(["en", "ar"], []))));
            try
            {
                // --- A stored report titled in both languages, and a reader with no stored language: the job scope negotiates English ---
                string subject = await fixture.SeedSecondTenantCallerAsync("Job language", ReadWidgets);
                int id = await fixture.NextReportIdAsync();
                await fixture.SeedStandardAsync(ConnectDatabase.TenantB, id, ReportKind.List, /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Code" } ] } }""");
                await fixture.Connect.ExecuteAsync(ConnectDatabase.TenantB, Invariant($"UPDATE [core].[Reports] SET [Title2] = N'تقرير {id}' WHERE [Id] = {id};"));
                await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject, tenantId: ConnectDatabase.TenantB, services: bilingual);
                IRequestContextAccessor accessor = scope.ServiceProvider.GetRequiredService<IRequestContextAccessor>();
                RequestContext negotiated = accessor.Current;
                Assert.Equal(1, negotiated.ContentLanguageIndex);

                // --- The request asked for Arabic, which the export job enters as its localization: the
                // scope's context still reads English, yet the engine titles the run in slot 2 ---
                ExcelContextFactory contexts = scope.ServiceProvider.GetRequiredService<ExcelContextFactory>();
                LocalizationContext arabic = contexts.Localize(ExcelJobCulture.Of(negotiated) with { Culture = "ar-SA", Language = "ar" });
                Assert.Equal(2, arabic.ContentLanguageIndex);
                using (LocalizationScope.Enter(arabic))
                {
                    Assert.Same(negotiated, accessor.Current);
                    Assert.Equal(Invariant($"تقرير {id}"), (await ReportRunDatabase.RunAsync(scope, new ReportRunRequest(id, null, null))).Title);
                }

                // --- Left, the request's own slot again ---
                Assert.Equal(Invariant($"Standard {id}"), (await ReportRunDatabase.RunAsync(scope, new ReportRunRequest(id, null, null))).Title);
            }
            finally
            {
                await fixture.SetSecondTenantSecondaryLanguageAsync(null);
            }
        }

        [Fact]
        public async Task A_chart_always_fits_even_under_a_synchronous_cap_below_its_points()
        {
            string subject = await CallerAsync("Chart under the cap", ReadWidgets);
            await using ServiceProvider instance = fixture.Connect.CreateInstance(configure: static services =>
                services.PostConfigure<ExcelOptions>(static options => options.MaxSynchronousExportRows = 1));
            const string Chart = /*lang=json,strict*/ """
                { "formatVersion": 2, "chart": { "type": "bar", "dimensions": [ { "path": "Code", "label1": "Code" } ], "measure": { "expr": "count()", "label1": "Count" } } }
                """;

            await using ExportOutcome outcome = await ExportAsync(subject, Export(ReportKind.Chart, Chart), instance);

            Assert.Equal(5, outcome.Rows);
            Assert.Equal(["W1", "W2", "W3", "W4", "W5"], Sheet(outcome.Workbook).Skip(1).Select(static row => row["A"]).Order(StringComparer.Ordinal));
        }

        [Fact]
        public async Task An_export_start_refuses_an_inline_reports_missing_or_unconvertible_argument_at_its_wire_path_before_it_queues()
        {
            string subject = await CallerAsync("Start arguments", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                {
                  "formatVersion": 2,
                  "parameters": [ { "key": "Kind", "type": "String", "required": true }, { "key": "From", "type": "Date" } ],
                  "filter": "Kind = @Kind and (DueOn >= @From or @From = null)",
                  "list": { "columns": [ { "path": "Code" } ] }
                }
                """;
            int jobs = await fixture.Connect.ScalarAsync<int>(ConnectDatabase.TenantA, "SELECT COUNT(*) FROM [core].[Jobs];");

            // --- A required argument missing, and a date that is no date: each at its key, camelCased on the wire ---
            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => StartAsync(subject, Export(ReportKind.List, Document) with
            {
                Arguments = new Dictionary<string, JsonElement>(StringComparer.Ordinal) { ["From"] = JsonSerializer.SerializeToElement("not a date") },
            }));
            Assert.Equal(
                [("arguments.from", ReportValidationCodes.ArgumentInvalid), ("arguments.kind", ReportValidationCodes.ArgumentRequired)],
                refused.Errors.Select(static error => (ValidationPaths.Render(error.Path, ValidationRoot.Body), error.Code)).Order());
            Assert.Equal(jobs, await fixture.Connect.ScalarAsync<int>(ConnectDatabase.TenantA, "SELECT COUNT(*) FROM [core].[Jobs];"));
        }

        // --- The viewer's grants: an export reads exactly what a run would (spec 0033 §12.1) ---

        [Fact]
        public async Task An_export_by_a_filtered_viewer_writes_only_their_rows_and_a_path_they_may_not_read_is_refused()
        {
            string filtered = await CallerAsync("Filtered exporter", (Widgets, AccessActions.Read, "Kind = 'Plain'"));

            await using (ExportOutcome outcome = await ExportAsync(filtered, Export(ReportKind.List, Codes)))
            {
                Assert.Equal(["W1", "W3", "W5"], Sheet(outcome.Workbook).Skip(1).Select(static row => row["A"]));
            }

            // --- A filter through a user's email, which a widget reader may not read ---
            string restricted = await CallerAsync("Restricted exporter", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 2, "filter": "CreatedBy.Email != ''", "list": { "columns": [ { "path": "Code" } ] } }
                """;
            ForbiddenException refused = await Assert.ThrowsAsync<ForbiddenException>(() => ExportAsync(restricted, Export(ReportKind.List, Document)));
            Assert.Equal((ForbiddenReason.RestrictedPath, CoreResources.User, "CreatedBy.Email"), (refused.Reason, refused.Resource, refused.Path));
        }

        [Fact]
        public async Task A_file_column_lays_out_as_its_files_name()
        {
            string subject = await CallerAsync("File layout", (BlobOwners, AccessActions.Read, null));
            int blob = await fixture.Connect.ScalarAsync<int>(ConnectDatabase.TenantA, Invariant($"""
                DECLARE @id int = NEXT VALUE FOR [core].[sq_Blobs];
                INSERT INTO [core].[Blobs] ([Id], [Kind], [State], [ContentType], [FileName], [Size], [Variants], [CreatedAt], [CreatedById], [CommittedAt], [ExpiresAt], [Sha256], [StorageKey])
                VALUES (@id, N'fixture-file', 'Committed', N'application/pdf', N'contract.pdf', 10, N'', SYSUTCDATETIME(), {WellKnownIds.SystemUserId}, SYSUTCDATETIME(), NULL, 0x{new string('0', 64)}, N'fixture-file/' + CONVERT(nvarchar(36), NEWID()));
                SELECT @id;
                """));
            await fixture.Connect.ExecuteAsync(ConnectDatabase.TenantA, DataQueryDatabase.Stamped("[fixture].[BlobOwners]", "[Id], [Name], [FileId]", Invariant($"(1, N'Owner', {blob})")));
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 2, "list": { "columns": [ { "path": "Name", "label1": "Name" }, { "path": "File", "label1": "File" } ] } }
                """;

            (ReportSheet sheet, List<ReportSheetRow> rows) = await LayoutAsync(subject, Run(ReportKind.List, Document, BlobOwners), ReportSheetShape.Compact);

            Assert.Equal([["Name", "File"]], sheet.HeaderRows);
            Assert.Equal(["Owner", "contract.pdf"], Assert.Single(rows).Cells);
        }

        /// <summary>Every widget by code.</summary>
        private const string Codes = /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Code" } ], "orderBy": [ { "term": 0 } ] } }""";

        /// <summary>Widgets by kind down and the year they are due across, counted.</summary>
        private const string KindsByYear = /*lang=json,strict*/ """
            {
              "formatVersion": 2,
              "pivot": {
                "rows": [ { "path": "Kind", "label1": "Kind" } ],
                "columns": [ { "expr": "year(DueOn)", "label1": "Year" } ],
                "measures": [ { "expr": "count()", "label1": "Count" } ],
                "rowTotals": true,
                "columnTotals": true
              }
            }
            """;

        /// <summary>Seeds a caller of the first tenant holding the permissions.</summary>
        /// <param name="name">The caller's name.</param>
        /// <param name="permissions">The permissions.</param>
        /// <returns>The caller's subject.</returns>
        private async Task<string> CallerAsync(string name, params (string Resource, string Action, string? Filter)[] permissions)
        {
            (_, string subject) = await fixture.SeedCallerAsync(name, permissions);
            return subject;
        }

        /// <summary>An instance composing the exported coded reports' feature.</summary>
        /// <param name="grantReports">
        ///     Whether every member reads the reports they own or are granted, as in production. Without
        ///     it only a role's permission reads a report, so a caller may hold no right on them at all.
        /// </param>
        /// <returns>The instance.</returns>
        private ServiceProvider CreateInstance(bool grantReports = true)
        {
            return fixture.Connect.CreateInstance(
                configure: services =>
                {
                    _ = services.AddSingleton<ExportedRuns>();
                    if (!grantReports)
                    {
                        Assert.True(services.Remove(services.Single(static service => service.ImplementationType == typeof(ShareableAccessCriteria<Report, ReportShare>))));
                    }
                },
                compose: static tellma => tellma.AddFeature(new ExportedReportsFeature()));
        }

        /// <summary>Formats a statement in the invariant culture.</summary>
        /// <param name="text">The statement.</param>
        /// <returns>The text.</returns>
        private static string Invariant(FormattableString text)
        {
            return text.ToString(CultureInfo.InvariantCulture);
        }

        /// <summary>Runs a report and lays its one page out.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="request">The run.</param>
        /// <param name="shape">The shape.</param>
        /// <returns>The sheet and its rows.</returns>
        private async Task<(ReportSheet Sheet, List<ReportSheetRow> Rows)> LayoutAsync(string subject, ReportRunRequest request, ReportSheetShape shape)
        {
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject);
            ReportResult result = await ReportRunDatabase.RunAsync(scope, request);
            IReportLayout layout = scope.ServiceProvider.GetRequiredService<IReportLayout>();
            ReportSheet sheet = layout.Plan(result, shape);
            List<ReportSheetRow> rows = [];
            await foreach (ReportSheetRow row in layout.Rows(sheet, One(result)))
            {
                rows.Add(row);
            }

            return (sheet, rows);
        }

        /// <summary>Invokes the reports' <c>export</c> action.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="request">The export.</param>
        /// <param name="services">The instance; the fixture's own when null.</param>
        /// <returns>The workbook.</returns>
        private async Task<ExportOutcome> ExportAsync(string subject, ReportExportRequest request, IServiceProvider? services = null)
        {
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject, services: services);
            return Assert.IsType<ExportOutcome>(await InvokeAsync(scope, "export", request));
        }

        /// <summary>Invokes the reports' <c>export/start</c> action.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="request">The export.</param>
        /// <param name="services">The instance; the fixture's own when null.</param>
        /// <returns>The queued job.</returns>
        private async Task<JobAccepted> StartAsync(string subject, ReportExportRequest request, IServiceProvider? services = null)
        {
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject, services: services);
            return Assert.IsType<JobAccepted>(await InvokeAsync(scope, "export/start", request));
        }

        /// <summary>Runs a report's export as its background job does, as its requester.</summary>
        /// <param name="subject">The requester's subject.</param>
        /// <param name="request">The export, as its start received it.</param>
        /// <param name="services">The instance.</param>
        /// <returns>The workbook.</returns>
        private async Task<ExportOutcome> RunAsync(string subject, ReportExportRequest request, IServiceProvider services)
        {
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject, services: services);
            ExportRun run = new(scope.ServiceProvider.GetRequiredService<ExcelContextFactory>().Create(), static (_, _) => { });
            return await scope.ServiceProvider.GetRequiredService<ReportExporter>().RunAsync(request, run, Token);
        }

        /// <summary>Invokes one of the reports' actions, as its route does.</summary>
        /// <param name="scope">The caller's scope.</param>
        /// <param name="name">The action's name.</param>
        /// <param name="body">The body.</param>
        /// <returns>The action's result.</returns>
        private static async Task<object?> InvokeAsync(AsyncServiceScope scope, string name, object body)
        {
            ApiActionDescriptor action = scope.ServiceProvider.GetRequiredService<IStackRegistry>().Find(ReportRunDatabase.Reports)!.Actions
                .OfType<ApiActionDescriptor>()
                .Single(candidate => candidate.Name == name);
            return await scope.ServiceProvider.GetRequiredService<IApiActionInvoker>().InvokeAsync(action, body, Token);
        }

        /// <summary>A run of an inline report, the default page.</summary>
        /// <param name="kind">The kind.</param>
        /// <param name="document">The definition document.</param>
        /// <param name="root">The root.</param>
        /// <returns>The request.</returns>
        private static ReportRunRequest Run(ReportKind kind, string document, string root = Widgets)
        {
            using var parsed = JsonDocument.Parse(document);
            return new ReportRunRequest(null, new ReportInline(root, kind, parsed.RootElement.Clone(), null, null), null, null, 0, null, false);
        }

        /// <summary>An export of an inline report.</summary>
        /// <param name="kind">The kind.</param>
        /// <param name="document">The definition document.</param>
        /// <returns>The request.</returns>
        private static ReportExportRequest Export(ReportKind kind, string document)
        {
            using var parsed = JsonDocument.Parse(document);
            return new ReportExportRequest(null, new ReportInline(Widgets, kind, parsed.RootElement.Clone(), null, null), null, null);
        }

        /// <summary>An export of a coded report by key.</summary>
        /// <param name="key">The key.</param>
        /// <param name="arguments">The arguments: each key and its JSON text.</param>
        /// <returns>The request.</returns>
        private static ReportExportRequest Coded(string key, params (string Key, string Json)[] arguments)
        {
            Dictionary<string, JsonElement> values = new(StringComparer.Ordinal);
            foreach ((string name, string json) in arguments)
            {
                using var parsed = JsonDocument.Parse(json);
                values[name] = parsed.RootElement.Clone();
            }

            return new ReportExportRequest(null, null, key, values);
        }

        /// <summary>A pivot result of one column dimension of some members and a total, one measure, and no cell.</summary>
        /// <param name="members">The column members besides the total.</param>
        /// <returns>The result.</returns>
        private static ReportResult Wide(int members)
        {
            ReportColumn dimension = new(ReportColumnRole.Dimension, ReportColumnKind.Value, QueryexType.QxNumeric, 0, "Code", null, null, null, "Code", null, null, null, null, null, 0, 1, null);
            ReportColumn measure = new(ReportColumnRole.Measure, ReportColumnKind.Expression, QueryexType.QxNumeric, 0, "Count", null, null, null, null, "count()", null, null, null, null, null, null, null);
            CubeMember total = new(0, null, 0, CubeMemberKind.Total, 0, 0, null, null, null);
            CubeMember[] columns = [total, .. Enumerable.Range(1, members).Select(static id => new CubeMember(id, null, 1, CubeMemberKind.Member, 0, 0, JsonSerializer.SerializeToElement(id), null, null))];
            ReportCube cube = new([], [new CubeLevel(0, 0)], [total], columns, []);
            return new ReportResult(null, ReportKind.Pivot, Widgets, "Wide", [], [dimension, measure], null, cube, null, null, Localized: false, DateTimeOffset.UnixEpoch);
        }

        /// <summary>A result as the one page of a layout.</summary>
        /// <param name="result">The result.</param>
        /// <returns>The pages.</returns>
        private static async IAsyncEnumerable<ReportResult> One(ReportResult result)
        {
            await Task.Yield();
            yield return result;
        }

        /// <summary>A laid-out cell as a number, or null.</summary>
        /// <param name="cell">The cell.</param>
        /// <returns>The number.</returns>
        private static decimal? Number(object? cell)
        {
            return cell is null ? null : Convert.ToDecimal(cell, CultureInfo.InvariantCulture);
        }

        /// <summary>A laid-out cell as invariant text.</summary>
        /// <param name="cell">The cell.</param>
        /// <returns>The text; empty for none.</returns>
        private static string Text(object? cell)
        {
            return cell is IFormattable formattable ? formattable.ToString(null, CultureInfo.InvariantCulture) : cell?.ToString() ?? string.Empty;
        }

        /// <summary>The first sheet's rows, header first, each cell's text by its column letter.</summary>
        /// <param name="workbook">The workbook, which is rewound after reading.</param>
        /// <returns>The rows.</returns>
        private static List<Dictionary<string, string>> Sheet(Stream workbook)
        {
            using MemoryStream copy = new();
            workbook.Position = 0;
            workbook.CopyTo(copy);
            workbook.Position = 0;

            using var document = SpreadsheetDocument.Open(copy, isEditable: false);
            WorkbookPart part = document.WorkbookPart!;
            Sheet sheet = part.Workbook!.Sheets!.Elements<Sheet>().First();
            Worksheet worksheet = ((WorksheetPart)part.GetPartById(sheet.Id!.Value!)).Worksheet!;
            return
            [
                .. worksheet.Descendants<Row>().Select(static row => row.Elements<Cell>().ToDictionary(
                    static cell => new string([.. cell.CellReference!.Value!.TakeWhile(char.IsLetter)]),
                    static cell => cell.InlineString?.InnerText ?? cell.CellValue?.Text ?? string.Empty,
                    StringComparer.Ordinal)),
            ];
        }
    }

    /// <summary>How many times each of the exported coded reports' actions ran on an instance.</summary>
    public sealed class ExportedRuns
    {
        /// <summary>The platform-exported report's action's runs.</summary>
        private int _platform;

        /// <summary>The custom export action's runs.</summary>
        private int _custom;

        /// <summary>The platform-exported report's action's runs.</summary>
        public int Platform => Volatile.Read(ref _platform);

        /// <summary>The custom export action's runs.</summary>
        public int Custom => Volatile.Read(ref _custom);

        /// <summary>Counts a run of the platform-exported report's action.</summary>
        public void RanPlatform()
        {
            _ = Interlocked.Increment(ref _platform);
        }

        /// <summary>Counts a run of the custom export action.</summary>
        public void RanCustom()
        {
            _ = Interlocked.Increment(ref _custom);
        }
    }

    /// <summary>The arguments of the platform-exported report: the required kind of widget.</summary>
    /// <param name="Kind">The kind.</param>
    public sealed record ExportedArguments([property: ReportParameter(required: true, hasDefault: false)] string? Kind);

    /// <summary>The arguments of the numbered report: optionally the highest widget id shown.</summary>
    /// <param name="MaxId">The highest id; every widget when omitted.</param>
    public sealed record NumberedArguments([property: ReportParameter(required: false, hasDefault: false)] int? MaxId);

    /// <summary>
    ///     The exported coded reports' feature, <c>exported</c>: a report the platform exports, one with
    ///     its own export action, and one a client renders, which has no export.
    /// </summary>
    internal sealed class ExportedReportsFeature : ITellmaFeature
    {
        /// <inheritdoc />
        public string Name => "exported";

        /// <inheritdoc />
        public void Declare(FeatureDeclaration declaration)
        {
            ArgumentNullException.ThrowIfNull(declaration);

            // The reports read the fixture's widgets.
            _ = declaration.Requires(FixtureFeature.FeatureName);
        }

        /// <inheritdoc />
        public void Contribute(FeatureContribution contribution)
        {
            ArgumentNullException.ThrowIfNull(contribution);
            _ = contribution.ApiService<ExportedReports>();
            _ = contribution.CodedReport<NoArguments>(ExportedReports.NoneKey, "Exported_None", ReportKind.List, (ExportedReports.Resource, AccessActions.Read));
        }
    }

    /// <summary>The exported coded reports over the widgets, under one securable.</summary>
    /// <param name="results">Builds the results and the custom workbook.</param>
    /// <param name="runs">Counts the actions' runs.</param>
    [ApiRoute(Route)]
    [SuppressMessage("Style", "IDE0060:Remove unused parameter", Justification = "A report action takes its arguments record as its body, whether or not it reads it.")]
    public sealed class ExportedReports(IReportResults results, ExportedRuns runs)
    {
        /// <summary>The service's route.</summary>
        public const string Route = "exported-reports";

        /// <summary>The securable resource.</summary>
        public const string Resource = "exported.Report";

        /// <summary>The key of the report the platform exports.</summary>
        public const string PlatformKey = "exported-platform";

        /// <summary>The key of the report with its own export.</summary>
        public const string CustomKey = "exported-custom";

        /// <summary>The key of the report without an export.</summary>
        public const string NoneKey = "exported-none";

        /// <summary>The key of the report the platform exports whose argument is an integer.</summary>
        public const string NumberedKey = "exported-numbered";

        /// <summary>The widgets of a kind, by code.</summary>
        private const string OfKind = /*lang=json,strict*/ """
            {
              "formatVersion": 2,
              "parameters": [ { "key": "Kind", "type": "String", "required": true } ],
              "filter": "Kind = @Kind",
              "list": { "columns": [ { "path": "Code" } ], "orderBy": [ { "term": 0 } ] }
            }
            """;

        /// <summary>The widgets up to an id, by code.</summary>
        private const string UpTo = /*lang=json,strict*/ """
            {
              "formatVersion": 2,
              "parameters": [ { "key": "MaxId", "type": "Numeric" } ],
              "filter": "Id <= @MaxId",
              "list": { "columns": [ { "path": "Code" } ], "orderBy": [ { "term": 0 } ] }
            }
            """;

        /// <summary>Every widget, by code.</summary>
        private const string Every = /*lang=json,strict*/ """
            { "formatVersion": 2, "list": { "columns": [ { "path": "Code" } ], "orderBy": [ { "term": 0 } ] } }
            """;

        /// <summary>The widgets of a kind; the platform exports it.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <param name="cancellationToken">Cancels the run.</param>
        /// <returns>The list.</returns>
        [ApiAction("platform", Resource = Resource, Action = AccessActions.Read, Mutation = false, Idempotent = true, Long = true)]
        [CodedReport(PlatformKey, "Exported_Platform", ReportKind.List)]
        public Task<ReportResult> PlatformAsync(ExportedArguments arguments, CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(arguments);
            runs.RanPlatform();
            Dictionary<string, JsonElement> values = new(StringComparer.Ordinal) { ["Kind"] = JsonSerializer.SerializeToElement(arguments.Kind, TellmaJson.Options) };
            return results.RunAsync(ReportRunDatabase.Widgets, ReportKind.List, Document(OfKind), values, cancellationToken: cancellationToken);
        }

        /// <summary>The widgets up to an id; the platform exports it.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <param name="cancellationToken">Cancels the run.</param>
        /// <returns>The list, its id echoed as the engine echoes a number.</returns>
        [ApiAction("numbered", Resource = Resource, Action = AccessActions.Read, Mutation = false, Idempotent = true, Long = true)]
        [CodedReport(NumberedKey, "Exported_Numbered", ReportKind.List)]
        public Task<ReportResult> NumberedAsync(NumberedArguments arguments, CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(arguments);
            Dictionary<string, JsonElement> values = new(StringComparer.Ordinal);
            if (arguments.MaxId is int maxId)
            {
                values["MaxId"] = JsonSerializer.SerializeToElement(maxId, TellmaJson.Options);
            }

            return results.RunAsync(ReportRunDatabase.Widgets, ReportKind.List, Document(UpTo), values, cancellationToken: cancellationToken);
        }

        /// <summary>Every widget; exported by <see cref="CustomExportAsync" />.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <param name="cancellationToken">Cancels the run.</param>
        /// <returns>The list.</returns>
        [ApiAction("custom", Resource = Resource, Action = AccessActions.Read, Mutation = false, Idempotent = true, Long = true)]
        [CodedReport(CustomKey, "Exported_Custom", ReportKind.List, ExportAction = nameof(CustomExportAsync))]
        public Task<ReportResult> CustomAsync(NoArguments arguments, CancellationToken cancellationToken = default)
        {
            return results.RunAsync(ReportRunDatabase.Widgets, ReportKind.List, Document(Every), null, cancellationToken: cancellationToken);
        }

        /// <summary>The custom report's own export: its rows read again, written by the platform's workbook writer.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <param name="cancellationToken">Cancels the export.</param>
        /// <returns>The workbook.</returns>
        [ApiAction("custom-export", Resource = Resource, Action = AccessActions.Read, Mutation = false, Idempotent = true, Long = true, Mcp = McpExposure.Hidden)]
        public async Task<ExportOutcome> CustomExportAsync(NoArguments arguments, CancellationToken cancellationToken = default)
        {
            runs.RanCustom();
            ReportResult result = await results.RunAsync(ReportRunDatabase.Widgets, ReportKind.List, Document(Every), null, cancellationToken: cancellationToken);
            return await results.ExportAsync(result, cancellationToken);
        }

        /// <summary>A document from its JSON.</summary>
        /// <param name="json">The JSON.</param>
        /// <returns>The document.</returns>
        private static ReportDocument Document(string json)
        {
            return JsonSerializer.Deserialize<ReportDocument>(json, TellmaJson.Options)!;
        }
    }
}
