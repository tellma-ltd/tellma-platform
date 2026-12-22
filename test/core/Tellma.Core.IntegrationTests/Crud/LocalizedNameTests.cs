// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;
using Microsoft.Extensions.DependencyInjection;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Sharing;
using Tellma.Core.IntegrationTests.Access;
using Tellma.Core.IntegrationTests.Data;
using Tellma.Core.IntegrationTests.Reports;
using Tellma.Testing.Entities;

namespace Tellma.Core.IntegrationTests.Crud
{
    /// <summary>
    ///     A record's name read as <c>Name</c>, in the reader's language, beside its numbered slots,
    ///     over a tenant of two languages: what a reader's own filter, order and columns see follows
    ///     the reader's language and says so, a slot is the same for everyone, one text compiled in
    ///     two languages never answers in the other one, and no access decision moves with the
    ///     language, whatever a stored grant reads.
    /// </summary>
    /// <param name="fixture">The seeded tenant.</param>
    [Trait("Category", "Integration")]
    public sealed class LocalizedNameTests(BilingualDatabase fixture) : IClassFixture<BilingualDatabase>
    {
        /// <summary>The widgets' resource.</summary>
        private const string Widgets = "fixture.Widget";

        /// <summary>Every seeded widget's id.</summary>
        private static readonly int[] All = [.. Enumerable.Range(1, BilingualDatabase.WidgetCount)];

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        // --- What the reader wrote follows the reader's language ---

        [Fact]
        public async Task A_name_filters_orders_and_reads_in_the_readers_language_and_a_slot_alike_for_every_reader()
        {
            string subject = await fixture.SeedCallerAsync((Widgets, AccessActions.Read, null));
            QueryRequest arabicName = new() { Select = "Id, Name, Name1, Name2", Filters = [$"Name = '{BilingualDatabase.ArabicWord} 1'"], OrderBy = "Id" };

            // --- The Arabic text finds rows for the Arabic reader alone ---
            RowPage arabic = await QueryAsync(subject, "ar", arabicName);
            Assert.Equal(All.Where(static id => id % 2 == 1), Ids(arabic));
            Assert.Empty(Ids(await QueryAsync(subject, "en", arabicName)));
            Assert.All(Strings(arabic, 1), static name => Assert.Equal($"{BilingualDatabase.ArabicWord} 1", name));

            // --- Where a row has no Arabic name the first slot stands in, in the filter, the order and the column; the slot stays empty ---
            RowPage fallback = await QueryAsync(subject, "ar", new QueryRequest { Select = "Id, Name, Name2", Filters = ["startsWith(Name, 'Board')"], OrderBy = "Name desc, Id" });
            int[] unnamed = [.. All.Where(static id => BilingualDatabase.Arabic(id) is null).OrderByDescending(BilingualDatabase.English, StringComparer.Ordinal).ThenBy(static id => id)];
            Assert.Equal(unnamed, Ids(fallback));
            Assert.Equal(unnamed.Select(BilingualDatabase.English), Strings(fallback, 1));
            Assert.All(Strings(fallback, 2), Assert.Null);

            // --- The slots answer every reader alike, and only a page that read the name says it depends on the language ---
            QueryRequest slots = new() { Select = "Id, Name1, Name2", Filters = ["Name1 = 'Board 1'"], OrderBy = "Name2, Id" };
            RowPage english = await QueryAsync(subject, "en", slots);
            Assert.Equal(Ids(english), Ids(await QueryAsync(subject, "ar", slots)));
            Assert.Equal((true, true, false), (arabic.Localized, fallback.Localized, english.Localized));
        }

        [Fact]
        public async Task One_text_answers_in_each_readers_language_in_turn_and_at_once()
        {
            string subject = await fixture.SeedCallerAsync((Widgets, AccessActions.Read, null));
            QueryRequest request = new() { Select = "Id, Name", OrderBy = "Id" };

            // --- In turn: English, Arabic, then English from the caches both filled ---
            foreach (string language in new[] { "en", "ar", "en" })
            {
                Assert.Equal(Names(language), Strings(await QueryAsync(subject, language, request), 1));
            }

            // --- At once, on the one instance ---
            string[] readers = [.. Enumerable.Range(0, 16).Select(static reader => reader % 2 == 0 ? "en" : "ar")];
            RowPage[] pages = await Task.WhenAll(readers.Select(language => QueryAsync(subject, language, request)));
            Assert.All(readers.Zip(pages), static read => Assert.Equal(Names(read.First), Strings(read.Second, 1)));
        }

        [Fact]
        public async Task A_display_export_writes_the_name_in_the_readers_language_and_each_slot_as_stored()
        {
            string subject = await fixture.SeedCallerAsync((Widgets, AccessActions.Read, null));

            foreach (string language in new[] { "en", "ar" })
            {
                List<string[]> rows = await ExportAsync(subject, language, "Id", "Name", "Name1", "Name2");
                Assert.Equal(
                    All.Zip(Names(language), static (id, name) => $"{id}|{name}|{BilingualDatabase.English(id)}|{BilingualDatabase.Arabic(id)}"),
                    rows.Select(static row => string.Join('|', row)));
            }
        }

        // --- What the caller may do does not ---

        [Fact]
        public async Task A_caller_reads_exports_reports_and_deletes_the_same_rows_in_every_language()
        {
            // --- One grant over the first slot and one over the second, and a narrower one to delete ---
            string subject = await fixture.SeedCallerAsync(
                (Widgets, AccessActions.Read, $"Name1 = 'Board 1' or Name2 = '{BilingualDatabase.ArabicWord} 0'"),
                (Widgets, AccessActions.Delete, "Name1 = 'Board 1'"));
            int[] readable = [.. All.Where(static id => id % 3 == 1 || (id % 2 == 0 && id % 4 != 0))];
            int hidden = All.Except(readable).First();
            int undeletable = readable.First(static id => id % 3 != 1);

            foreach (string language in new[] { "en", "ar" })
            {
                // --- The query, the record, the workbook and the report ---
                Assert.Equal(readable, Ids(await QueryAsync(subject, language, new QueryRequest { Select = "Id", OrderBy = "Id" })));
                Assert.Equal(
                    readable,
                    await fixture.InAsync(subject, language, async scope => (await Service(scope).GetByIdsAsync(readable, DetailsRequest.None, Token)).Entities.Select(static widget => widget.Id).Order().ToArray()));
                _ = await Assert.ThrowsAsync<NotFoundException>(() => fixture.InAsync(subject, language, scope => Service(scope).GetByIdAsync(hidden, DetailsRequest.None, Token)));
                Assert.Equal(readable.Select(static id => $"{id}"), (await ExportAsync(subject, language, "Id")).Select(static row => row[0]));
                ReportResult report = await ReportAsync(subject, language, ReportKind.List, /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Id" } ] } }""");
                Assert.Equal(readable.Length, report.Table!.Rows.RowCount);

                // --- The delete: a hidden row is not found, a readable one outside the grant is forbidden ---
                _ = await Assert.ThrowsAsync<NotFoundException>(() => fixture.InAsync(subject, language, scope => Service(scope).DeleteByIdsAsync([hidden], null, Token)));
                _ = await Assert.ThrowsAsync<ForbiddenException>(() => fixture.InAsync(subject, language, scope => Service(scope).DeleteByIdsAsync([undeletable], null, Token)));
            }
        }

        [Fact]
        public async Task A_stored_grant_that_reads_the_name_in_the_readers_language_admits_no_reader()
        {
            string subject = await fixture.SeedCallerAsync((Widgets, AccessActions.Read, "Name = 'Board 1'"));

            foreach (string language in new[] { "en", "ar" })
            {
                _ = await Assert.ThrowsAsync<ForbiddenException>(() => QueryAsync(subject, language, new QueryRequest { Select = "Id" }));
            }
        }

        [Fact]
        public async Task A_stored_grant_that_reads_the_name_adds_no_row_to_any_operation_beside_one_over_a_slot()
        {
            // --- The name's grants match rows in both languages: widget 4 has no Arabic name ---
            const int NamedAlone = 4;
            string subject = await fixture.SeedCallerAsync(
                (Widgets, AccessActions.Read, "Name = 'Board 1'"),
                (Widgets, AccessActions.Read, "Name1 = 'Board 2'"),
                (Widgets, AccessActions.Delete, "Name in ('Board 1', 'Board 2')"));
            int[] readable = [.. All.Where(static id => BilingualDatabase.English(id) == "Board 2")];
            int unnamed = readable.Single(static id => BilingualDatabase.Arabic(id) is null);

            foreach (string language in new[] { "en", "ar" })
            {
                // --- The query, the record, the workbook and the report read the slot's rows alone ---
                Assert.Equal(readable, Ids(await QueryAsync(subject, language, new QueryRequest { Select = "Id", OrderBy = "Id" })));
                _ = await Assert.ThrowsAsync<NotFoundException>(() => fixture.InAsync(subject, language, scope => Service(scope).GetByIdAsync(NamedAlone, DetailsRequest.None, Token)));
                Assert.Equal(readable.Select(static id => $"{id}"), (await ExportAsync(subject, language, "Id")).Select(static row => row[0]));
                ReportResult report = await ReportAsync(subject, language, ReportKind.List, /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Id" } ] } }""");
                Assert.Equal(readable.Length, report.Table!.Rows.RowCount);

                // --- The delete, granted by the name alone, is granted over nothing ---
                _ = await Assert.ThrowsAsync<ForbiddenException>(() => fixture.InAsync(subject, language, scope => Service(scope).DeleteByIdsAsync([unnamed], null, Token)));
                _ = await Assert.ThrowsAsync<ForbiddenException>(() => fixture.InAsync(subject, language, scope => Service(scope).DeleteByQueryAsync(new DeleteByQueryRequest($"Id = {unnamed}", null, 1), Token)));
            }

            Assert.Equal(BilingualDatabase.WidgetCount, await fixture.Connect.ScalarAsync<int>(ConnectDatabase.TenantA, "SELECT COUNT(*) FROM [fixture].[Widgets];"));
        }

        [Fact]
        public async Task A_report_shared_with_a_reader_is_theirs_in_every_language_and_a_grant_that_reads_the_title_adds_none()
        {
            // --- Two reports of one owner, one shared; the reader's own grant reads the title ---
            string owner = await fixture.SeedCallerAsync();
            (int reader, string subject) = await fixture.Connect.SeedCallerAsync("Shared with");
            await fixture.Connect.SeedMembershipAsync(reader, await fixture.Connect.SeedRoleAsync((CoreResources.Report, AccessActions.Read, "Title = 'Boards'")));
            await fixture.Connect.BumpPermissionsAsync(reader);
            long[] ids = await fixture.InAsync(owner, "en", async scope =>
            {
                Report[] reports = [.. Enumerable.Range(0, 2).Select(static _ => new Report
                {
                    Title1 = "Boards",
                    Root = Widgets,
                    Kind = ReportKind.List,
                    DefinitionJson = /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Name" } ] } }""",
                })];
                EntityService<Report, int> service = scope.ServiceProvider.GetRequiredService<EntityService<Report, int>>();
                EntitiesResult<Report> saved = await service.SaveAsync(reports, new SaveOptions { ReturnEntities = false }, Token);
                int shared = checked((int)saved.Ids[0]);
                _ = await service.ExecuteActionAsync(ShareableNames.ShareAction, [shared], new ShareArguments([new UserGrant(reader, ShareAccess.View)], null), new ActionOptions(), Token);
                return saved.Ids.ToArray();
            });

            foreach (string language in new[] { "en", "ar" })
            {
                RowPage page = await fixture.InAsync(subject, language, scope =>
                    scope.ServiceProvider.GetRequiredService<EntityService<Report, int>>().QueryAsync(new QueryRequest { Select = "Id, Title", Filters = ["Title = 'Boards'"] }, Token));
                Assert.Equal([checked((int)ids[0])], Ids(page));
            }
        }

        // --- The one destructive operation whose rows the reader's own filter names ---

        [Theory]
        [InlineData("en", new[] { 101, 103 })]
        [InlineData("ar", new[] { 102, 103 })]
        public async Task A_delete_by_the_name_deletes_the_rows_that_show_it_to_the_reader(string language, int[] deleted)
        {
            // --- The name in slot 1, in slot 2, in slot 1 with no Arabic, and in neither ---
            string subject = await fixture.SeedCallerAsync((Widgets, AccessActions.Read, null), (Widgets, AccessActions.Delete, null));
            await fixture.Connect.ExecuteAsync(ConnectDatabase.TenantA, DataQueryDatabase.Stamped(
                "[fixture].[Widgets]",
                "[Id], [Code], [Kind], [Name1], [Name2], [Subject], [Price]",
                "(101, 'D101', 'Plain', N'Old', N'Kept', N'd101', 1)",
                "(102, 'D102', 'Plain', N'Kept', N'Old', N'd102', 1)",
                "(103, 'D103', 'Plain', N'Old', NULL, N'd103', 1)",
                "(104, 'D104', 'Plain', N'Kept', N'Kept', N'd104', 1)"));
            try
            {
                int[] left = await fixture.InAsync(subject, language, async scope =>
                {
                    // --- One more or one fewer than the reader was shown deletes nothing ---
                    _ = await Assert.ThrowsAnyAsync<TellmaException>(() => Service(scope).DeleteByQueryAsync(new DeleteByQueryRequest("Name = 'Old'", null, deleted.Length + 1), Token));
                    _ = await Service(scope).DeleteByQueryAsync(new DeleteByQueryRequest("Name = 'Old'", null, deleted.Length), Token);
                    return Ids(await Service(scope).QueryAsync(new QueryRequest { Select = "Id", Filters = ["Id > 100"], OrderBy = "Id" }, Token));
                });

                Assert.Equal(Enumerable.Range(101, 4).Except(deleted), left);
            }
            finally
            {
                await fixture.Connect.ExecuteAsync(ConnectDatabase.TenantA, "DELETE FROM [fixture].[Widgets] WHERE [Id] > 100;");
            }
        }

        // --- A report's group ---

        [Fact]
        public async Task A_report_grouped_by_the_names_field_counts_the_same_groups_in_every_language_and_by_its_text_the_readers()
        {
            string subject = await fixture.SeedCallerAsync((Widgets, AccessActions.Read, null));

            // --- By the field: one group per name, whatever language shows it ---
            const string ByField = /*lang=json,strict*/ """{ "formatVersion": 2, "summary": { "columns": [ { "path": "Name" }, { "expr": "count()" } ] } }""";
            ReportResult english = await ReportAsync(subject, "en", ReportKind.Summary, ByField);
            ReportResult arabic = await ReportAsync(subject, "ar", ReportKind.Summary, ByField);
            int groups = All.Select(static id => (BilingualDatabase.English(id), BilingualDatabase.Arabic(id))).Distinct().Count();
            Assert.Equal((groups, groups), (english.Table!.Rows.RowCount, arabic.Table!.Rows.RowCount));

            // --- Each result is in the order of its reader's names, so it says so ---
            Assert.True(english.Localized && arabic.Localized);

            // --- By the text a reader sees: as many groups as that reader has texts, and the result says so ---
            const string ByText = /*lang=json,strict*/ """{ "formatVersion": 2, "summary": { "columns": [ { "expr": "Name" }, { "expr": "count()" } ] } }""";
            foreach (string language in new[] { "en", "ar" })
            {
                ReportResult texts = await ReportAsync(subject, language, ReportKind.Summary, ByText);
                Assert.Equal(Names(language).Distinct().Count(), texts.Table!.Rows.RowCount);
                Assert.True(texts.Localized);
            }
        }

        [Fact]
        public async Task A_list_ordered_by_the_names_field_is_in_each_readers_order_and_says_so_and_an_unordered_one_does_not()
        {
            string subject = await fixture.SeedCallerAsync((Widgets, AccessActions.Read, null));
            const string Ordered = /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Name" }, { "path": "Id" } ], "orderBy": [ { "term": 0 }, { "term": 1 } ] } }""";
            const string Unordered = /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Name" }, { "path": "Id" } ] } }""";

            Dictionary<string, int[]> orders = [];
            foreach (string language in new[] { "en", "ar" })
            {
                ReportResult result = await ReportAsync(subject, language, ReportKind.List, Ordered);
                Assert.True(result.Localized);
                Assert.False((await ReportAsync(subject, language, ReportKind.List, Unordered)).Localized);
                orders[language] = (int[])result.Table!.Rows.GetBuffer(result.Table.Identity!.IdOrdinal);
            }

            Assert.Equal(All.OrderBy(BilingualDatabase.English, StringComparer.Ordinal).ThenBy(static id => id), orders["en"]);
            Assert.Equal(All.Order(), orders["ar"].Order());
            Assert.NotEqual(orders["en"], orders["ar"]);
        }

        [Fact]
        public async Task A_chart_by_the_names_field_is_cut_in_each_readers_order_and_says_so_and_one_by_its_measure_is_the_same_for_all()
        {
            string subject = await fixture.SeedCallerAsync((Widgets, AccessActions.Read, null));
            const string ByName = /*lang=json,strict*/ """{ "formatVersion": 2, "chart": { "type": "bar", "dimensions": [ { "path": "Name" } ], "measure": { "expr": "count()" }, "order": "desc", "top": 1 } }""";

            // Several names hold as many widgets, so the ties, which the cut falls among, are broken by the names' columns.
            const string ByMeasure = /*lang=json,strict*/ """{ "formatVersion": 2, "chart": { "type": "bar", "dimensions": [ { "path": "Name" } ], "measure": { "expr": "count()" }, "orderBy": "measure", "top": 2 } }""";

            ReportResult english = await ReportAsync(subject, "en", ReportKind.Chart, ByName);
            ReportResult arabic = await ReportAsync(subject, "ar", ReportKind.Chart, ByName);
            Assert.True(english.Localized && arabic.Localized);
            Assert.Equal(All.Max(BilingualDatabase.English), Assert.Single(Points(english)).English);
            Assert.Equal(All.Max(BilingualDatabase.Arabic), Assert.Single(Points(arabic)).Arabic);
            Assert.NotEqual(Points(english), Points(arabic));

            ReportResult first = await ReportAsync(subject, "en", ReportKind.Chart, ByMeasure);
            ReportResult second = await ReportAsync(subject, "ar", ReportKind.Chart, ByMeasure);
            Assert.False(first.Localized || second.Localized);
            Assert.Equal(2, Points(first).Length);
            Assert.Equal(Points(first), Points(second));

            // The names of each point, in the order of the rows.
            static (string? English, string? Arabic)[] Points(ReportResult chart)
            {
                QueryRowSet rows = chart.Table!.Rows;
                return [.. ((string?[])rows.GetBuffer(0)).Zip((string?[])rows.GetBuffer(1))];
            }
        }

        // --- Helpers ---

        /// <summary>The widgets' names as a reader reads them, in id order.</summary>
        /// <param name="language">The reader's language.</param>
        /// <returns>The names.</returns>
        private static IEnumerable<string> Names(string language)
        {
            return All.Select(id => (language == "ar" ? BilingualDatabase.Arabic(id) : null) ?? BilingualDatabase.English(id));
        }

        /// <summary>A scope's widget service.</summary>
        /// <param name="scope">The scope.</param>
        /// <returns>The service.</returns>
        private static EntityService<Widget, int> Service(AsyncServiceScope scope)
        {
            return scope.ServiceProvider.GetRequiredService<EntityService<Widget, int>>();
        }

        /// <summary>Queries the widgets as a caller in a language.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="language">The language.</param>
        /// <param name="request">The request.</param>
        /// <returns>The page.</returns>
        private Task<RowPage> QueryAsync(string subject, string language, QueryRequest request)
        {
            return fixture.InAsync(subject, language, scope => Service(scope).QueryAsync(request, Token));
        }

        /// <summary>Runs an inline report over the widgets as a caller in a language.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="language">The language.</param>
        /// <param name="kind">The report's kind.</param>
        /// <param name="definition">The report's document.</param>
        /// <returns>The result.</returns>
        private Task<ReportResult> ReportAsync(string subject, string language, ReportKind kind, string definition)
        {
            using var document = JsonDocument.Parse(definition);
            ReportRunRequest request = new(null, new ReportInline(Widgets, kind, document.RootElement.Clone(), Name: null, Title: "Names"), null);
            return fixture.InAsync(subject, language, scope => ReportRunDatabase.RunAsync(scope, request));
        }

        /// <summary>Exports columns of the widgets as a caller in a language, in id order.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="language">The language.</param>
        /// <param name="columns">The columns' expressions.</param>
        /// <returns>The rows below the header, each a text per column.</returns>
        private Task<List<string[]>> ExportAsync(string subject, string language, params string[] columns)
        {
            return fixture.InAsync(subject, language, async scope =>
            {
                ApiActionDescriptor export = scope.ServiceProvider.GetRequiredService<IStackRegistry>().Find(Widgets)!.Actions
                    .OfType<ApiActionDescriptor>()
                    .Single(static action => action.Name == "export");
                ExportRequest request = new() { OrderBy = "Id", Columns = [.. columns.Select(static column => new ExportColumn(column, Header: null))] };
                await using ExportOutcome outcome = Assert.IsType<ExportOutcome>(
                    await scope.ServiceProvider.GetRequiredService<IApiActionInvoker>().InvokeAsync(export, request, Token));

                // --- Each cell by its column letter, since an empty one may be left out ---
                using MemoryStream copy = new();
                await outcome.Workbook.CopyToAsync(copy, Token);
                using var workbook = SpreadsheetDocument.Open(copy, isEditable: false);
                return workbook.WorkbookPart!.WorksheetParts.First().Worksheet!.Descendants<Row>().Skip(1)
                    .Select(row =>
                    {
                        string[] cells = new string[columns.Length];
                        Array.Fill(cells, string.Empty);
                        foreach (Cell cell in row.Elements<Cell>())
                        {
                            cells[cell.CellReference!.Value![0] - 'A'] = cell.InlineString?.InnerText ?? cell.CellValue?.Text ?? string.Empty;
                        }

                        return cells;
                    })
                    .ToList();
            });
        }

        /// <summary>A page's ids, its first column.</summary>
        /// <param name="page">The page.</param>
        /// <returns>The ids.</returns>
        private static int[] Ids(RowPage page)
        {
            return (int[])page.Rows.GetBuffer(0);
        }

        /// <summary>A text column's values, nulls included.</summary>
        /// <param name="page">The page.</param>
        /// <param name="column">The column.</param>
        /// <returns>The values.</returns>
        private static List<string?> Strings(RowPage page, int column)
        {
            string?[] values = (string?[])page.Rows.GetBuffer(column);
            return [.. values.Select((value, row) => page.Rows.IsNull(column, row) ? null : value)];
        }
    }
}
