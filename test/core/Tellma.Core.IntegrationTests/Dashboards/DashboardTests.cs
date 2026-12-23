// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using System.Diagnostics;
using System.Globalization;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Caching;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Dashboards;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Sharing;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Dashboards;
using Tellma.Core.IntegrationTests.Access;
using Tellma.Core.IntegrationTests.Reports;
using Tellma.Core.Localization;

namespace Tellma.Core.IntegrationTests.Dashboards
{
    /// <summary>
    ///     The stored dashboards against a real tenant database: a save with its widgets and a later
    ///     save that syncs them; the default title in each content slot; shares beside the save; a
    ///     report a dashboard shows refused deletion; the dashboards that show a report, capped per
    ///     report; a run admitted through a dashboard, as a two-step check admits it, and an export
    ///     admitted the same way; the view extra
    ///     with each tile's report summary, parameters, readability and missing access in the read's own round
    ///     trip; and the audience's per-tile data.
    ///     The class has its own databases, so it alone seeds their users, roles, reports and dashboards.
    /// </summary>
    /// <param name="fixture">The tenants, their widgets and the report seams.</param>
    [Trait("Category", "Integration")]
    public sealed class DashboardTests(ReportRunDatabase fixture) : IClassFixture<ReportRunDatabase>
    {
        /// <summary>The dashboards' resource.</summary>
        private const string Resource = "core.Dashboard";

        /// <summary>A list of the widgets' codes.</summary>
        private const string Codes = /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Code" } ] } }""";

        /// <summary>A list of the widget parts' ordinals, a report over a child root.</summary>
        private const string Parts = /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Ordinal" } ] } }""";

        /// <summary>A list of widgets due by an <c>AsOf</c> that is required with no default.</summary>
        private const string Dated = /*lang=json,strict*/ """{ "formatVersion": 2, "parameters": [ { "key": "AsOf", "type": "Date", "required": true, "label1": "As of" } ], "filter": "DueOn <= @AsOf or DueOn = null", "list": { "columns": [ { "path": "Code" } ] } }""";

        /// <summary>The coded report the composed feature declares, and its securable's resource.</summary>
        private const string CodedKey = "coded-widgets";

        /// <summary>The coded reports' securable resource.</summary>
        private const string CodedResource = "coded.WidgetReport";

        /// <summary>A grant to read every widget.</summary>
        private static readonly (string, string, string?) ReadWidgets = (ReportRunDatabase.Widgets, AccessActions.Read, null);

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        // --- The save: widgets, sync and the default title ---

        [Fact]
        public async Task A_dashboard_saves_its_widgets_and_a_later_save_updates_keeps_adds_and_removes_them()
        {
            (_, string owner) = await fixture.SeedCallerAsync("Sync owner", ReadWidgets);
            int report = await fixture.SaveAsync(owner, ReportKind.List, Codes);
            int id = await CreateAsync(owner, "Board", Widget(WidgetTypeKeys.Recents, x: 0), Report(report, x: 4));

            // --- Read back with its widgets, in their order ---
            Dashboard read = await GetAsync(owner, id);
            Assert.Equal([(WidgetTypeKeys.Recents, null), (WidgetTypeKeys.Report, report)], read.Widgets!.Select(static widget => (widget.Type, widget.ReportId)));
            int kept = read.Widgets![0].Id;

            // --- Resized, one dropped and one added ---
            DashboardWidget resized = Widget(WidgetTypeKeys.Recents, x: 0, w: 3);
            resized.Id = kept;
            await SaveAsync(owner, id, "Board", [resized, Widget(WidgetTypeKeys.AssignmentsToMe, x: 6)]);

            Assert.Equal(
                [(kept, WidgetTypeKeys.Recents, 3), (0, WidgetTypeKeys.AssignmentsToMe, 4)],
                (await GetAsync(owner, id)).Widgets!.Select(widget => (widget.Id == kept ? kept : 0, widget.Type, widget.W)));
            Assert.Equal(0, await ScalarAsync<int>($"SELECT COUNT(*) FROM [core].[DashboardWidgets] WHERE [DashboardId] = {id} AND [ReportId] IS NOT NULL"));
        }

        [Fact]
        public async Task A_save_that_leaves_the_widgets_out_keeps_them()
        {
            (_, string owner) = await fixture.SeedCallerAsync("Kept owner");
            int id = await CreateAsync(owner, "Board", Widget(WidgetTypeKeys.Recents), Widget(WidgetTypeKeys.AssignmentsByMe, x: 6));

            await SaveAsync(owner, id, "Renamed", null);

            Assert.Equal(2, await ScalarAsync<int>($"SELECT COUNT(*) FROM [core].[DashboardWidgets] WHERE [DashboardId] = {id}"));
            Assert.Equal("Renamed", await ScalarAsync<string>($"SELECT [Title1] FROM [core].[Dashboards] WHERE [Id] = {id}"));
        }

        [Fact]
        public async Task A_save_refuses_a_report_widget_with_unknown_bindings_at_its_settings()
        {
            (_, string owner) = await fixture.SeedCallerAsync("Bindings owner", ReadWidgets);
            int report = await fixture.SaveAsync(owner, ReportKind.List, Codes);
            DashboardWidget widget = Report(report);
            widget.SettingsJson = /*lang=json,strict*/ """{ "bindings": { "Nope": { "value": 1 } } }""";

            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => CreateAsync(owner, "Board", widget));

            ValidationError error = Assert.Single(refused.Errors);
            Assert.Equal(("[0].Widgets[0].SettingsJson", DashboardValidationCodes.BindingUnknown), (error.Path.ToString(), error.Code));
        }

        [Fact]
        public async Task An_editor_keeps_a_report_it_reads_only_through_the_dashboard_but_cannot_add_it_again()
        {
            (_, string owner) = await fixture.SeedCallerAsync("Kept reference owner", ReadWidgets);
            (int editor, string editorSubject) = await fixture.SeedCallerAsync("Kept reference editor", ReadWidgets);
            int report = await fixture.SaveAsync(owner, ReportKind.List, Codes);
            int id = await CreateAsync(owner, "Board", Report(report));
            await ActAsync(owner, ShareableNames.ShareAction, [id], new ShareArguments([new UserGrant(editor, ShareAccess.Edit)], null));
            DashboardWidget kept = Assert.Single((await GetAsync(editorSubject, id)).Widgets!);

            // --- The kept tile moves and resizes ---
            DashboardWidget moved = Report(report, x: 2);
            moved.Id = kept.Id;
            moved.W = 6;
            await SaveAsync(editorSubject, id, "Board", [moved]);

            // --- A second tile of the same report is one the editor does not read ---
            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => SaveAsync(editorSubject, id, "Board", [moved, Report(report, x: 8)]));
            ValidationError error = Assert.Single(refused.Errors);
            Assert.Equal(("[0].Widgets[1].ReportId", ValidationCodes.FkNotFound), (error.Path.ToString(), error.Code));
        }

        [Fact]
        public async Task A_report_the_saver_cannot_read_is_refused_exactly_as_one_that_does_not_exist()
        {
            (_, string owner) = await fixture.SeedCallerAsync("Oracle owner", ReadWidgets);
            (_, string prober) = await fixture.SeedCallerAsync("Oracle prober", ReadWidgets);
            int hidden = await fixture.SaveAsync(owner, ReportKind.List, Dated);

            // --- A guessed binding on a report with a required parameter, and on no report at all ---
            ValidationError unreadable = await ProbeAsync(prober, hidden);
            ValidationError missing = await ProbeAsync(prober, 999_999);

            Assert.Equal(("[0].Widgets[0].ReportId", ValidationCodes.FkNotFound), (unreadable.Path.ToString(), unreadable.Code));
            Assert.Equal(
                (missing.Path.ToString(), missing.Code, string.Join(',', missing.Arguments.Keys.Order(StringComparer.Ordinal))),
                (unreadable.Path.ToString(), unreadable.Code, string.Join(',', unreadable.Arguments.Keys.Order(StringComparer.Ordinal))));
        }

        [Fact]
        public async Task A_kept_tile_of_a_report_the_saver_no_longer_reads_still_saves_and_has_its_bindings_judged()
        {
            (_, string owner) = await fixture.SeedCallerAsync("Lapsed owner", ReadWidgets);
            (int builder, string builderSubject) = await fixture.SeedCallerAsync("Lapsed builder", ReadWidgets);
            int report = await fixture.SaveAsync(owner, ReportKind.List, Dated);
            await ShareReportAsync(owner, report, builder);
            DashboardWidget tile = Report(report);
            tile.SettingsJson = /*lang=json,strict*/ """{ "bindings": { "AsOf": { "value": "2026-12-31" } } }""";
            int id = await CreateAsync(builderSubject, "Board", tile);

            // --- The report's share withdrawn, the kept tile moves ---
            await UnshareReportAsync(owner, report, builder);
            DashboardWidget kept = Assert.Single((await GetAsync(builderSubject, id)).Widgets!);
            DashboardWidget moved = Report(report, x: 4);
            moved.Id = kept.Id;
            moved.SettingsJson = kept.SettingsJson;
            await SaveAsync(builderSubject, id, "Board", [moved]);
            Assert.Equal(4, await ScalarAsync<int>($"SELECT [X] FROM [core].[DashboardWidgets] WHERE [Id] = {kept.Id}"));

            // --- Its bindings are still judged: the required parameter left unbound is refused ---
            moved.SettingsJson = null;
            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => SaveAsync(builderSubject, id, "Board", [moved]));
            ValidationError error = Assert.Single(refused.Errors);
            Assert.Equal(("[0].Widgets[0].SettingsJson", DashboardValidationCodes.WidgetParameterRequired), (error.Path.ToString(), error.Code));
        }

        [Fact]
        public async Task A_parameters_change_that_leaves_the_widgets_out_rejudges_the_stored_tiles_bindings()
        {
            (_, string owner) = await fixture.SeedCallerAsync("Rebind owner", ReadWidgets);
            int report = await fixture.SaveAsync(owner, ReportKind.List, Dated);
            const string Required = /*lang=json,strict*/ """[ { "key": "Period", "type": "Date", "required": true } ]""";
            const string Optional = /*lang=json,strict*/ """[ { "key": "Period", "type": "Date" } ]""";
            DashboardWidget tile = Report(report);
            tile.SettingsJson = /*lang=json,strict*/ """{ "bindings": { "AsOf": { "parameter": "Period" } } }""";
            int id;
            await using (AsyncServiceScope scope = await fixture.Connect.ScopeAsync(owner))
            {
                EntitiesResult<Dashboard> saved = await Dashboards(scope).SaveAsync([new Dashboard { Title1 = "Board", ParametersJson = Required, Widgets = [tile] }], new SaveOptions { ReturnEntities = false }, Token);
                id = checked((int)Assert.Single(saved.Ids));
            }

            // --- The parameters unchanged: a rename leaves the widgets out and saves ---
            await SaveParametersAsync(owner, id, "Renamed", Required);

            // --- The parameter made optional: the stored tile's required parameter would be fed nothing ---
            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => SaveParametersAsync(owner, id, "Renamed", Optional));
            ValidationError error = Assert.Single(refused.Errors);
            Assert.Equal(("[0].Widgets[0].SettingsJson", DashboardValidationCodes.WidgetParameterRequired, "AsOf"), (error.Path.ToString(), error.Code, error.Arguments["key"]));
        }

        [Fact]
        public async Task A_parameters_type_is_stored_in_its_canonical_spelling()
        {
            (_, string owner) = await fixture.SeedCallerAsync("Canonical owner");
            int id;
            await using (AsyncServiceScope scope = await fixture.Connect.ScopeAsync(owner))
            {
                Dashboard board = new() { Title1 = "Board", ParametersJson = /*lang=json,strict*/ """[ { "key": "AsOf", "type": "date", "label1": "As of" } ]""", Widgets = [] };
                EntitiesResult<Dashboard> saved = await Dashboards(scope).SaveAsync([board], new SaveOptions { ReturnEntities = false }, Token);
                id = checked((int)Assert.Single(saved.Ids));
            }

            using var stored = JsonDocument.Parse((await ScalarAsync<string>($"SELECT [ParametersJson] FROM [core].[Dashboards] WHERE [Id] = {id}"))!);
            JsonElement parameter = Assert.Single(stored.RootElement.EnumerateArray());
            Assert.Equal(("AsOf", "Date", "As of"), (parameter.GetProperty("key").GetString(), parameter.GetProperty("type").GetString(), parameter.GetProperty("label1").GetString()));
        }

        [Fact]
        public async Task An_empty_title_takes_the_default_in_each_of_the_tenants_content_slots()
        {
            // --- The first tenant: one content language ---
            (_, string owner) = await fixture.SeedCallerAsync("Default owner");
            int id = await CreateAsync(owner, "");
            Assert.Equal(("Untitled dashboard", null), (await ScalarAsync<string>($"SELECT [Title1] FROM [core].[Dashboards] WHERE [Id] = {id}"), await ScalarAsync<string>($"SELECT [Title2] FROM [core].[Dashboards] WHERE [Id] = {id}")));

            // --- The second tenant: English, then Arabic, on an instance that offers both ---
            await fixture.SetSecondTenantSecondaryLanguageAsync("ar");
            await using ServiceProvider bilingual = fixture.Connect.CreateInstance(static services => services.Replace(ServiceDescriptor.Singleton(new LanguageDeclaration(["en", "ar"], []))));
            try
            {
                string second = await fixture.SeedSecondTenantCallerAsync("Default second");
                int other;
                await using (AsyncServiceScope scope = await fixture.Connect.ScopeAsync(second, tenantId: ConnectDatabase.TenantB, services: bilingual))
                {
                    EntitiesResult<Dashboard> saved = await Dashboards(scope).SaveAsync([new Dashboard { Title1 = "" }], new SaveOptions { ReturnEntities = false }, Token);
                    other = checked((int)Assert.Single(saved.Ids));
                }

                Assert.Equal(
                    ("Untitled dashboard", "لوحة معلومات بلا عنوان"),
                    (await fixture.Connect.ScalarAsync<string>(ConnectDatabase.TenantB, $"SELECT [Title1] FROM [core].[Dashboards] WHERE [Id] = {other}"),
                     await fixture.Connect.ScalarAsync<string>(ConnectDatabase.TenantB, $"SELECT [Title2] FROM [core].[Dashboards] WHERE [Id] = {other}")));
            }
            finally
            {
                await fixture.SetSecondTenantSecondaryLanguageAsync(null);
            }
        }

        [Fact]
        public async Task A_share_is_no_part_of_the_save_and_never_stamps_the_dashboard()
        {
            (_, string owner) = await fixture.SeedCallerAsync("Share owner");
            (int grantee, string granteeSubject) = await fixture.SeedCallerAsync("Share grantee");
            int id = await CreateAsync(owner, "Board", Widget(WidgetTypeKeys.Recents));
            string stamp = $"SELECT CONVERT(nvarchar(40), [ModifiedAt], 127) FROM [core].[Dashboards] WHERE [Id] = {id}";
            string? before = await ScalarAsync<string>(stamp);

            // --- The share writes a grant beside the row, never the row; the grantee reads it ---
            await ActAsync(owner, ShareableNames.ShareAction, [id], new ShareArguments([new UserGrant(grantee, ShareAccess.View)], null));
            Assert.Equal(before, await ScalarAsync<string>(stamp));
            Assert.Equal(id, (await GetAsync(granteeSubject, id)).Id);

            // --- A save of the row leaves its grants alone ---
            await SaveAsync(owner, id, "Renamed", null);
            Assert.Equal(1, await ScalarAsync<int>($"SELECT COUNT(*) FROM [core].[DashboardShares] WHERE [DashboardId] = {id}"));
            Assert.Equal(1, await ScalarAsync<int>($"SELECT COUNT(*) FROM [core].[Notifications] WHERE [Type] = N'{DashboardNotices.SharedType}' AND [DedupKey] = N'{Resource}:{id}'"));

            // --- Removing the grant withdraws its notice ---
            await ActAsync(owner, ShareableNames.ShareAction, [id], new ShareArguments(null, [grantee]));
            Assert.Equal(0, await ScalarAsync<int>($"SELECT COUNT(*) FROM [core].[Notifications] WHERE [Type] = N'{DashboardNotices.SharedType}' AND [DedupKey] = N'{Resource}:{id}'"));
        }

        // --- The reports a dashboard shows ---

        [Fact]
        public async Task Deleting_a_report_a_dashboard_shows_is_refused_naming_the_readable_dashboard_and_counting_the_other()
        {
            (_, string owner) = await fixture.SeedCallerAsync("In use owner", ReadWidgets);
            (int other, string otherSubject) = await fixture.SeedCallerAsync("In use other", ReadWidgets);
            int report = await fixture.SaveAsync(owner, ReportKind.List, Codes);
            await ShareReportAsync(owner, report, other);
            _ = await CreateAsync(owner, "Mine", Report(report));
            _ = await CreateAsync(otherSubject, "Theirs", Report(report));

            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(owner);
            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => scope.ServiceProvider.GetRequiredService<EntityService<Report, int>>().DeleteByIdsAsync([report], null, Token));

            ValidationError error = Assert.Single(refused.Errors);
            Assert.Equal(("Ids[0]", ReportValidationCodes.InUse), (error.Path.ToString(), error.Code));
            Assert.Equal(("Mine", 1, 1), (error.Arguments["dashboards"], error.Arguments["others"], error.Arguments["named"]));
            Assert.Equal(1, await ScalarAsync<int>($"SELECT COUNT(*) FROM [core].[Reports] WHERE [Id] = {report}"));
        }

        [Fact]
        public async Task The_dashboards_usingsa_report_are_titled_when_readable_and_capped_per_report()
        {
            (_, string owner) = await fixture.SeedCallerAsync("Using owner", ReadWidgets);
            (int other, string otherSubject) = await fixture.SeedCallerAsync("Using other", ReadWidgets);
            int shown = await fixture.SaveAsync(owner, ReportKind.List, Codes);
            int crowded = await fixture.SaveAsync(owner, ReportKind.List, Codes);
            int unused = await fixture.SaveAsync(owner, ReportKind.List, Codes);
            await ShareReportAsync(owner, shown, other);
            int mine = await CreateAsync(owner, "Mine", Report(shown));
            int theirs = await CreateAsync(otherSubject, "Theirs", Report(shown));

            // --- Twenty-one dashboards show one report; one save writes them all ---
            int[] many;
            await using (AsyncServiceScope scope = await fixture.Connect.ScopeAsync(owner))
            {
                Dashboard[] rows = [.. Enumerable.Range(0, 21).Select(index => new Dashboard { Title1 = string.Create(CultureInfo.InvariantCulture, $"Many {index}"), Widgets = [Report(crowded)] })];
                EntitiesResult<Dashboard> saved = await Dashboards(scope).SaveAsync(rows, new SaveOptions { ReturnEntities = false }, Token);
                many = [.. saved.Ids.Select(static id => checked((int)id)).Order()];
            }

            await using AsyncServiceScope reading = await fixture.Connect.ScopeAsync(owner);
            IReadOnlyList<(int ReportId, int Id, string? Title)> usings = await reading.ServiceProvider.GetRequiredService<IDashboardReadThrough>().DashboardsUsing([shown, crowded, unused]);

            Assert.Equal(
                [(shown, mine, "Mine"), (shown, theirs, null)],
                usings.Where(entry => entry.ReportId == shown).OrderBy(static entry => entry.Id));
            Assert.Equal(many.Take(20), usings.Where(entry => entry.ReportId == crowded).Select(static entry => entry.Id).Order());
            Assert.DoesNotContain(usings, entry => entry.ReportId == unused);
        }

        [Fact]
        public async Task A_run_through_a_dashboard_is_admitted_exactly_when_a_two_step_check_admits_it()
        {
            (_, string owner) = await fixture.SeedCallerAsync("Through owner", ReadWidgets);
            (int viewer, string viewerSubject) = await fixture.SeedCallerAsync("Through viewer", ReadWidgets);
            int role = await fixture.Connect.SeedRoleAsync();
            await fixture.Connect.SeedMembershipAsync(viewer, role);
            int first = await fixture.SaveAsync(owner, ReportKind.List, Codes);
            int second = await fixture.SaveAsync(owner, ReportKind.List, Codes);
            int third = await fixture.SaveAsync(owner, ReportKind.List, Codes);
            int seen = await fixture.SaveAsync(owner, ReportKind.List, Codes);
            await ShareReportAsync(owner, seen, viewer);

            // --- Shared with the viewer, through a role, not at all, and one that shows nothing ---
            int direct = await CreateAsync(owner, "Direct", Report(first), Report(second, x: 6));
            int byRole = await CreateAsync(owner, "By role", Report(third));
            int hidden = await CreateAsync(owner, "Hidden", Report(first), Report(third, x: 6));
            int empty = await CreateAsync(owner, "Empty", Widget(WidgetTypeKeys.Recents));
            await ActAsync(owner, ShareableNames.ShareAction, [direct, empty], new ShareArguments([new UserGrant(viewer, ShareAccess.View)], null));
            await fixture.Connect.ExecuteAsync(
                ConnectDatabase.TenantA,
                string.Create(
                    CultureInfo.InvariantCulture,
                    $"INSERT INTO [core].[DashboardShares] ([Id], [DashboardId], [UserId], [RoleId], [Access], [SharedById], [SharedAt]) VALUES (NEXT VALUE FOR [core].[sq_DashboardShares], {byRole}, NULL, {role}, 'View', {WellKnownIds.SystemUserId}, SYSDATETIMEOFFSET());"));

            // --- Every report through every dashboard, and through none ---
            int[] reports = [first, second, third, seen];
            int?[] dashboards = [null, direct, byRole, hidden, empty, 999_999];
            IReadOnlyList<int> readable = await VisibleDashboardsAsync(viewerSubject, [direct, byRole, hidden, empty]);
            Assert.Equal([direct, byRole, empty], readable);
            foreach (int report in reports)
            {
                foreach (int? dashboard in dashboards)
                {
                    // The reference: seen directly, else shown on a dashboard the viewer reads, in two steps.
                    bool shows = dashboard is int board && await ScalarAsync<int>($"SELECT COUNT(*) FROM [core].[DashboardWidgets] WHERE [DashboardId] = {board} AND [ReportId] = {report}") > 0;
                    bool expected = report == seen || (shows && readable.Contains(dashboard!.Value));

                    bool admitted = await AdmitsAsync(() => fixture.RunAsync(viewerSubject, new ReportRunRequest(report, null, null, DashboardId: dashboard)));

                    Assert.True(expected == admitted, string.Create(CultureInfo.InvariantCulture, $"Report {report} through dashboard {dashboard}: expected {expected}, admitted {admitted}."));
                }
            }

            // --- The vectors the table holds, named ---
            Assert.True(await AdmitsAsync(() => fixture.RunAsync(viewerSubject, new ReportRunRequest(second, null, null, DashboardId: direct))));
            Assert.True(await AdmitsAsync(() => fixture.RunAsync(viewerSubject, new ReportRunRequest(third, null, null, DashboardId: byRole))));
            Assert.False(await AdmitsAsync(() => fixture.RunAsync(viewerSubject, new ReportRunRequest(third, null, null, DashboardId: direct))));
            Assert.False(await AdmitsAsync(() => fixture.RunAsync(viewerSubject, new ReportRunRequest(first, null, null, DashboardId: hidden))));
        }

        [Fact]
        public async Task A_viewer_exports_a_report_through_a_dashboard_that_shows_it_and_not_without_it()
        {
            (_, string owner) = await fixture.SeedCallerAsync("Exported owner", ReadWidgets);
            (int viewer, string viewerSubject) = await fixture.SeedCallerAsync("Exported viewer", ReadWidgets);
            (_, string stranger) = await fixture.SeedCallerAsync("Exported stranger", ReadWidgets);
            int shown = await fixture.SaveAsync(owner, ReportKind.List, Codes);
            int other = await fixture.SaveAsync(owner, ReportKind.List, Codes);
            int board = await CreateAsync(owner, "Exported", Report(shown));
            await ActAsync(owner, ShareableNames.ShareAction, [board], new ShareArguments([new UserGrant(viewer, ShareAccess.View)], null));

            // --- The dashboard admits the report it shows, on both routes ---
            Assert.Equal(5, await ExportAsync(viewerSubject, "export", shown, board));
            Assert.Null(await ExportAsync(viewerSubject, "export/start", shown, board));

            // --- Without the dashboard, for a report it does not show, and for one who may not view it: not found ---
            foreach (string route in (string[])["export", "export/start"])
            {
                _ = await Assert.ThrowsAsync<NotFoundException>(() => ExportAsync(viewerSubject, route, shown, null));
                _ = await Assert.ThrowsAsync<NotFoundException>(() => ExportAsync(viewerSubject, route, other, board));
                _ = await Assert.ThrowsAsync<NotFoundException>(() => ExportAsync(stranger, route, shown, board));
            }
        }

        [Fact]
        public async Task A_reader_of_every_dashboard_runs_a_report_through_any_that_shows_it()
        {
            (_, string owner) = await fixture.SeedCallerAsync("Unrestricted owner", ReadWidgets);
            (int readerId, string reader) = await fixture.SeedCallerAsync("Unrestricted reader", ReadWidgets, (Resource, AccessActions.Read, null));
            int shown = await fixture.SaveAsync(owner, ReportKind.List, Codes);
            int other = await fixture.SaveAsync(owner, ReportKind.List, Codes);
            int board = await CreateAsync(owner, "Unshared", Report(shown));

            try
            {
                // --- No share of the dashboard is needed, but the dashboard must show the report ---
                Assert.True(await AdmitsAsync(() => fixture.RunAsync(reader, new ReportRunRequest(shown, null, null, DashboardId: board))));
                Assert.False(await AdmitsAsync(() => fixture.RunAsync(reader, new ReportRunRequest(other, null, null, DashboardId: board))));
                Assert.False(await AdmitsAsync(() => fixture.RunAsync(reader, new ReportRunRequest(shown, null, null, DashboardId: null))));
            }
            finally
            {
                // A reader of every dashboard is in every dashboard's audience: the grant goes with the case.
                await fixture.Connect.ExecuteAsync(
                    ConnectDatabase.TenantA,
                    string.Create(
                        CultureInfo.InvariantCulture,
                        $"DELETE FROM [core].[RoleMemberships] WHERE [UserId] = {readerId}; UPDATE [core].[VersionTags] SET [Tag] = NEWID() WHERE [Name] = N'{VersionTagNames.Permissions}';"));
            }
        }

        [Fact]
        public async Task A_dashboard_admits_its_reports_but_never_their_data_beyond_the_viewers_own_grants()
        {
            (_, string owner) = await fixture.SeedCallerAsync("Data owner", ReadWidgets);
            (int viewer, string viewerSubject) = await fixture.SeedCallerAsync("Data viewer");
            int report = await fixture.SaveAsync(owner, ReportKind.List, Codes);
            int id = await CreateAsync(owner, "Board", Report(report));
            await ActAsync(owner, ShareableNames.ShareAction, [id], new ShareArguments([new UserGrant(viewer, ShareAccess.View)], null));

            ForbiddenException refused = await Assert.ThrowsAsync<ForbiddenException>(() => fixture.RunAsync(viewerSubject, new ReportRunRequest(report, null, null, DashboardId: id)));

            Assert.Equal((ReportRunDatabase.Widgets, AccessActions.Read), (refused.Resource, refused.Action));
        }

        // --- The view extra ---

        [Fact]
        public async Task The_view_extra_summarises_each_tiles_report_with_its_readability_and_the_access_a_viewer_lacks()
        {
            (_, string owner) = await fixture.SeedCallerAsync("View owner", ReadWidgets);
            (int viewer, string viewerSubject) = await fixture.SeedCallerAsync("View viewer");
            (int reader, string readerSubject) = await fixture.SeedCallerAsync("View reader", ReadWidgets);
            int widgets = await fixture.SaveAsync(owner, ReportKind.List, Codes);
            int parts = await fixture.SaveAsync(owner, ReportKind.List, Parts, root: "fixture.WidgetPart");
            int id = await CreateAsync(owner, "Board", Report(widgets, x: 0), Report(parts, x: 4), Widget(WidgetTypeKeys.Recents, x: 8));
            await ActAsync(owner, ShareableNames.ShareAction, [id], new ShareArguments([new UserGrant(viewer, ShareAccess.View), new UserGrant(reader, ShareAccess.View)], null));
            Dashboard stored = await GetAsync(owner, id);
            int[] tiles = [.. stored.Widgets!.Select(static widget => widget.Id)];

            // --- The owner reads both reports and lacks nothing ---
            JsonElement[] ownerView = await ViewAsync(owner, id);
            Assert.Equal(tiles, ownerView.Select(static tile => tile.GetProperty("widgetId").GetInt32()));
            Assert.Equal([true, true], ownerView.Take(2).Select(static tile => tile.GetProperty("report").GetProperty("readable").GetBoolean()));
            Assert.All(ownerView, static tile => Assert.Null(Member(tile, "missingAccess")));
            Assert.Null(Member(ownerView[2], "report"));
            JsonElement summary = ownerView[0].GetProperty("report");
            Assert.Equal((widgets, "Run", "List", ReportRunDatabase.Widgets, true), (summary.GetProperty("id").GetInt32(), summary.GetProperty("title1").GetString(), summary.GetProperty("kind").GetString(), summary.GetProperty("root").GetString(), summary.GetProperty("isActive").GetBoolean()));

            // --- A viewer with no share of the reports sees their summaries, unreadable, and lacks the widgets for both, a child root included ---
            JsonElement[] viewerView = await ViewAsync(viewerSubject, id);
            Assert.Equal([false, false], viewerView.Take(2).Select(static tile => tile.GetProperty("report").GetProperty("readable").GetBoolean()));
            Assert.Equal("Run", viewerView[1].GetProperty("report").GetProperty("title1").GetString());
            JsonElement missing = viewerView[0].GetProperty("missingAccess");
            Assert.Equal((ReportRunDatabase.Widgets, AccessActions.Read), (missing.GetProperty("resource").GetString(), missing.GetProperty("action").GetString()));
            JsonElement childMissing = viewerView[1].GetProperty("missingAccess");
            Assert.Equal(("fixture.WidgetPart", AccessActions.Read), (childMissing.GetProperty("resource").GetString(), childMissing.GetProperty("action").GetString()));
            Assert.Null(Member(viewerView[2], "missingAccess"));

            // --- A reader of the widgets lacks nothing, though the reports stay unreadable to it directly ---
            JsonElement[] readerView = await ViewAsync(readerSubject, id);
            Assert.All(readerView, static tile => Assert.Null(Member(tile, "missingAccess")));
            Assert.Equal([false, false], readerView.Take(2).Select(static tile => tile.GetProperty("report").GetProperty("readable").GetBoolean()));
        }

        [Fact]
        public async Task The_view_extra_lists_each_stored_reports_parameters_from_its_document()
        {
            (_, string owner) = await fixture.SeedCallerAsync("Parameters owner", ReadWidgets);
            (int viewer, string viewerSubject) = await fixture.SeedCallerAsync("Parameters viewer", ReadWidgets);
            int dated = await fixture.SaveAsync(owner, ReportKind.List, Dated);
            int plain = await fixture.SaveAsync(owner, ReportKind.List, Codes);
            DashboardWidget bound = Report(dated, x: 0);
            bound.SettingsJson = /*lang=json,strict*/ """{ "bindings": { "AsOf": { "value": "2026-12-31" } } }""";
            int id = await CreateAsync(owner, "Board", bound, Report(plain, x: 4));
            await ActAsync(owner, ShareableNames.ShareAction, [id], new ShareArguments([new UserGrant(viewer, ShareAccess.View)], null));

            // --- The document's parameter, as it declares it; a report that declares none lists none ---
            JsonElement[] view = await ViewAsync(owner, id);
            AssertParameters(view);

            // --- A viewer who reads the reports only through the dashboard is told the same parameters ---
            JsonElement[] viewerView = await ViewAsync(viewerSubject, id);
            Assert.Equal([false, false], viewerView.Select(static tile => tile.GetProperty("report").GetProperty("readable").GetBoolean()));
            AssertParameters(viewerView);

            // The parameter the dated report declares, and none for the other.
            static void AssertParameters(JsonElement[] tiles)
            {
                JsonElement parameter = Assert.Single(tiles[0].GetProperty("report").GetProperty("parameters").EnumerateArray());
                Assert.Equal(
                    ("AsOf", "Date", true, "As of"),
                    (parameter.GetProperty("key").GetString(), parameter.GetProperty("type").GetString(), parameter.GetProperty("required").GetBoolean(), parameter.GetProperty("label1").GetString()));
                Assert.Empty(tiles[1].GetProperty("report").GetProperty("parameters").EnumerateArray());
            }
        }

        [Fact]
        public async Task The_view_extra_adds_no_round_trip_to_the_read()
        {
            (_, string owner) = await fixture.SeedCallerAsync("Trip owner", ReadWidgets);
            int report = await fixture.SaveAsync(owner, ReportKind.List, Codes);
            int id = await CreateAsync(owner, "Board", Report(report));

            // --- Warm: the permissions and settings are cached before either read is counted ---
            _ = await GetAsync(owner, id);

            int plain = await CountCommandsAsync(() => GetAsync(owner, id));
            int viewed = await CountCommandsAsync(() => ViewAsync(owner, id));

            Assert.Equal(plain, viewed);
        }

        // --- The audience ---

        [Fact]
        public async Task The_audience_counts_per_tile_who_cannot_read_a_stored_and_a_coded_reports_data()
        {
            await using ServiceProvider instance = fixture.Connect.CreateInstance(compose: static tellma => tellma.AddFeature(new CodedReportsFeature()));
            (_, string owner) = await fixture.SeedCallerAsync("Audience owner", ReadWidgets, (CodedResource, AccessActions.Read, null));
            (int viewer, _) = await fixture.SeedCallerAsync("Audience viewer");
            (int reader, _) = await fixture.SeedCallerAsync("Audience reader", ReadWidgets);
            int report = await fixture.SaveAsync(owner, ReportKind.List, Codes);
            DashboardWidget coded = Widget(WidgetTypeKeys.Report, x: 6);
            coded.ReportKey = CodedKey;
            coded.SettingsJson = /*lang=json,strict*/ """{ "bindings": { "Kind": { "value": "Plain" } } }""";
            int id = await CreateAsync(owner, "Board", instance, Report(report), coded, Widget(WidgetTypeKeys.Recents, y: 6));
            await ActAsync(owner, ShareableNames.ShareAction, [id], new ShareArguments([new UserGrant(viewer, ShareAccess.View), new UserGrant(reader, ShareAccess.View)], null), instance);

            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(owner, services: instance);
            ApiActionDescriptor action = scope.ServiceProvider.GetRequiredService<IStackRegistry>().Find(Resource)!.Actions
                .OfType<ApiActionDescriptor>().Single(static candidate => candidate.Name == "audience");
            ShareAudience audience = Assert.IsType<ShareAudience>(await scope.ServiceProvider.GetRequiredService<IApiActionInvoker>().InvokeAsync(action, new IdRequest(id), Token));

            // --- The stored tile's root, then the coded tile's securable: the viewer lacks both, the reader the second ---
            Assert.Equal(3, audience.Total);
            Assert.Equal([1, 2], audience.CannotRead);
        }

        // --- Helpers ---

        /// <summary>The dashboards' service of a scope.</summary>
        /// <param name="scope">The scope.</param>
        /// <returns>The service.</returns>
        private static EntityService<Dashboard, int> Dashboards(AsyncServiceScope scope)
        {
            return scope.ServiceProvider.GetRequiredService<EntityService<Dashboard, int>>();
        }

        /// <summary>A widget of a type with no subject.</summary>
        /// <param name="type">The type.</param>
        /// <param name="x">Its column.</param>
        /// <param name="y">Its row.</param>
        /// <param name="w">Its width.</param>
        /// <returns>The widget.</returns>
        private static DashboardWidget Widget(string type, int x = 0, int y = 0, int w = 4)
        {
            return new DashboardWidget { Type = type, X = x, Y = y, W = w, H = 4 };
        }

        /// <summary>A report widget of a stored report.</summary>
        /// <param name="reportId">The report.</param>
        /// <param name="x">Its column.</param>
        /// <returns>The widget.</returns>
        private static DashboardWidget Report(int reportId, int x = 0)
        {
            DashboardWidget widget = Widget(WidgetTypeKeys.Report, x: x);
            widget.ReportId = reportId;
            return widget;
        }

        /// <summary>Creates a dashboard as a caller on the fixture's instance.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="title">The title; empty for the default one.</param>
        /// <param name="widgets">Its widgets.</param>
        /// <returns>The dashboard's id.</returns>
        private Task<int> CreateAsync(string subject, string title, params DashboardWidget[] widgets)
        {
            return CreateAsync(subject, title, null, widgets);
        }

        /// <summary>Creates a dashboard as a caller.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="title">The title; empty for the default one.</param>
        /// <param name="services">The instance; the fixture's own when null.</param>
        /// <param name="widgets">Its widgets.</param>
        /// <returns>The dashboard's id.</returns>
        private async Task<int> CreateAsync(string subject, string title, IServiceProvider? services, params DashboardWidget[] widgets)
        {
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject, services: services);
            EntitiesResult<Dashboard> saved = await Dashboards(scope).SaveAsync([new Dashboard { Title1 = title, Widgets = widgets }], new SaveOptions { ReturnEntities = false }, Token);
            return checked((int)Assert.Single(saved.Ids));
        }

        /// <summary>Saves a dashboard as a caller, echoing its stamp.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="id">The dashboard.</param>
        /// <param name="title">Its title.</param>
        /// <param name="widgets">Its widgets; null to leave them untouched.</param>
        /// <returns>A task that completes when the save does.</returns>
        private async Task SaveAsync(string subject, int id, string title, IReadOnlyList<DashboardWidget>? widgets)
        {
            DateTimeOffset stamp = await fixture.Connect.ScalarAsync<DateTimeOffset>(ConnectDatabase.TenantA, $"SELECT [ModifiedAt] FROM [core].[Dashboards] WHERE [Id] = {id}");
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject);
            _ = await Dashboards(scope).SaveAsync([new Dashboard { Id = id, Title1 = title, Widgets = widgets, ModifiedAt = stamp }], new SaveOptions { ReturnEntities = false }, Token);
        }

        /// <summary>Saves a dashboard's title and parameters as a caller, leaving its widgets out, echoing its stamp.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="id">The dashboard.</param>
        /// <param name="title">Its title.</param>
        /// <param name="parameters">Its parameters document.</param>
        /// <returns>A task that completes when the save does.</returns>
        private async Task SaveParametersAsync(string subject, int id, string title, string parameters)
        {
            DateTimeOffset stamp = await fixture.Connect.ScalarAsync<DateTimeOffset>(ConnectDatabase.TenantA, $"SELECT [ModifiedAt] FROM [core].[Dashboards] WHERE [Id] = {id}");
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject);
            _ = await Dashboards(scope).SaveAsync([new Dashboard { Id = id, Title1 = title, ParametersJson = parameters, ModifiedAt = stamp }], new SaveOptions { ReturnEntities = false }, Token);
        }

        /// <summary>Saves a new dashboard showing a report with a guessed binding, as a caller, and returns its one refusal.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="reportId">The report.</param>
        /// <returns>The refusal.</returns>
        private async Task<ValidationError> ProbeAsync(string subject, int reportId)
        {
            DashboardWidget probe = Report(reportId);
            probe.SettingsJson = /*lang=json,strict*/ """{ "bindings": { "Guess": { "value": 1 } } }""";
            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => CreateAsync(subject, "Probe", probe));
            return Assert.Single(refused.Errors);
        }

        /// <summary>Reads a dashboard with its widgets as a caller.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="id">The dashboard.</param>
        /// <returns>The dashboard.</returns>
        private async Task<Dashboard> GetAsync(string subject, int id)
        {
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject);
            EntitiesResult<Dashboard> read = await Dashboards(scope).GetByIdAsync(id, DetailsRequest.None, Token);
            return Assert.Single(read.Entities);
        }

        /// <summary>Reads a dashboard's view extra as a caller.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="id">The dashboard.</param>
        /// <returns>The extra's tiles.</returns>
        private async Task<JsonElement[]> ViewAsync(string subject, int id)
        {
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject);
            EntitiesResult<Dashboard> read = await Dashboards(scope).GetByIdAsync(id, new DetailsRequest { Include = [DashboardView.ExtraName] }, Token);
            return [.. read.Extras![DashboardView.ExtraName].GetProperty("widgets").EnumerateArray()];
        }

        /// <summary>The ids among some dashboards that a caller's query reads.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="ids">The dashboards.</param>
        /// <returns>The ids read, in order.</returns>
        private async Task<IReadOnlyList<int>> VisibleDashboardsAsync(string subject, int[] ids)
        {
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject);
            RowPage page = await Dashboards(scope).QueryAsync(
                new QueryRequest { Select = "Id", Filters = ["Id in (" + string.Join(", ", ids.Select(static id => id.ToString(CultureInfo.InvariantCulture))) + ")"], OrderBy = "Id", IncludeInactive = true },
                Token);
            int[] buffer = (int[])page.Rows.GetBuffer(0);
            return [.. buffer.Take(page.Rows.RowCount)];
        }

        /// <summary>Shares a report with a user at view access, as its owner.</summary>
        /// <param name="subject">The owner's subject.</param>
        /// <param name="report">The report.</param>
        /// <param name="user">The grantee.</param>
        /// <returns>A task that completes when the action does.</returns>
        private async Task ShareReportAsync(string subject, int report, int user)
        {
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject);
            _ = await scope.ServiceProvider.GetRequiredService<EntityService<Report, int>>()
                .ExecuteActionAsync(ShareableNames.ShareAction, [report], new ShareArguments([new UserGrant(user, ShareAccess.View)], null), new ActionOptions(), Token);
        }

        /// <summary>Withdraws a user's share of a report, as its owner.</summary>
        /// <param name="subject">The owner's subject.</param>
        /// <param name="report">The report.</param>
        /// <param name="user">The former grantee.</param>
        /// <returns>A task that completes when the action does.</returns>
        private async Task UnshareReportAsync(string subject, int report, int user)
        {
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject);
            _ = await scope.ServiceProvider.GetRequiredService<EntityService<Report, int>>()
                .ExecuteActionAsync(ShareableNames.ShareAction, [report], new ShareArguments(null, [user]), new ActionOptions(), Token);
        }

        /// <summary>Runs a dashboards' action as a caller.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="action">The action.</param>
        /// <param name="ids">The targets.</param>
        /// <param name="arguments">The arguments.</param>
        /// <param name="services">The instance; the fixture's own when null.</param>
        /// <returns>A task that completes when the action does.</returns>
        private async Task ActAsync(string subject, string action, IReadOnlyList<int> ids, object arguments, IServiceProvider? services = null)
        {
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject, services: services);
            _ = await Dashboards(scope).ExecuteActionAsync(action, ids, arguments, new ActionOptions(), Token);
        }

        /// <summary>Whether a run is admitted: it returns, or it is refused for anything but not finding the report.</summary>
        /// <param name="run">The run.</param>
        /// <returns>False when the report is not found.</returns>
        private static async Task<bool> AdmitsAsync(Func<Task<ReportResult>> run)
        {
            try
            {
                _ = await run();
                return true;
            }
            catch (NotFoundException)
            {
                return false;
            }
        }

        /// <summary>Exports a stored report through one of the reports' two routes.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="route">The route: <c>export</c> or <c>export/start</c>.</param>
        /// <param name="report">The report.</param>
        /// <param name="dashboard">The dashboard it is read through; null for none.</param>
        /// <returns>The workbook's rows; null for a started job.</returns>
        private async Task<int?> ExportAsync(string subject, string route, int report, int? dashboard)
        {
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject);
            ApiActionDescriptor action = scope.ServiceProvider.GetRequiredService<IStackRegistry>().Find(ReportRunDatabase.Reports)!.Actions
                .OfType<ApiActionDescriptor>()
                .Single(candidate => candidate.Name == route);
            object? answered = await scope.ServiceProvider.GetRequiredService<IApiActionInvoker>().InvokeAsync(action, new ReportExportRequest(report, null, null, null, dashboard), Token);
            if (answered is ExportOutcome outcome)
            {
                await using (outcome)
                {
                    return outcome.Rows;
                }
            }

            _ = Assert.IsType<JobAccepted>(answered);
            return null;
        }

        /// <summary>A member of a JSON object, null when it is absent or null.</summary>
        /// <param name="element">The object.</param>
        /// <param name="name">The member.</param>
        /// <returns>The member.</returns>
        private static JsonElement? Member(JsonElement element, string name)
        {
            return element.TryGetProperty(name, out JsonElement value) && value.ValueKind != JsonValueKind.Null ? value : null;
        }

        /// <summary>A scalar from tenant A.</summary>
        /// <typeparam name="T">The scalar's type.</typeparam>
        /// <param name="query">The query.</param>
        /// <returns>The scalar.</returns>
        private Task<T?> ScalarAsync<T>(string query)
        {
            return fixture.Connect.ScalarAsync<T>(ConnectDatabase.TenantA, query);
        }

        /// <summary>The commands the SQL client sends from this flow while an operation runs.</summary>
        /// <param name="operation">The operation.</param>
        /// <returns>How many.</returns>
        private static async Task<int> CountCommandsAsync(Func<Task> operation)
        {
            using CommandCounter counter = new();
            counter.Start();
            await operation();
            return counter.Count;
        }

        /// <summary>Counts the commands the SQL client sends from the flow that started the count, through the client's diagnostic events.</summary>
        private sealed class CommandCounter : IObserver<DiagnosticListener>, IObserver<KeyValuePair<string, object?>>, IDisposable
        {
            /// <summary>The SQL client's diagnostic listener's name.</summary>
            private const string ListenerName = "SqlClientDiagnosticListener";

            /// <summary>The event raised before a command is sent.</summary>
            private const string BeforeCommand = "Microsoft.Data.SqlClient.WriteCommandBefore";

            /// <summary>Marks the flows whose commands are counted.</summary>
            private static readonly AsyncLocal<CommandCounter?> Current = new();

            /// <summary>The subscriptions, released on disposal.</summary>
            private readonly List<IDisposable> _subscriptions = [];

            /// <summary>The commands counted.</summary>
            private int _count;

            /// <summary>The commands counted so far.</summary>
            public int Count => Volatile.Read(ref _count);

            /// <summary>Starts counting the commands of the current flow.</summary>
            public void Start()
            {
                Current.Value = this;
                _subscriptions.Add(DiagnosticListener.AllListeners.Subscribe(this));
            }

            /// <inheritdoc />
            public void OnNext(DiagnosticListener value)
            {
                if (value.Name == ListenerName)
                {
                    lock (_subscriptions)
                    {
                        _subscriptions.Add(value.Subscribe(this));
                    }
                }
            }

            /// <inheritdoc />
            public void OnNext(KeyValuePair<string, object?> value)
            {
                if (value.Key == BeforeCommand && ReferenceEquals(Current.Value, this) && value.Value?.GetType().GetProperty("Command")?.GetValue(value.Value) is SqlCommand)
                {
                    _ = Interlocked.Increment(ref _count);
                }
            }

            /// <inheritdoc />
            public void OnCompleted()
            {
            }

            /// <inheritdoc />
            public void OnError(Exception error)
            {
            }

            /// <inheritdoc />
            public void Dispose()
            {
                Current.Value = null;
                lock (_subscriptions)
                {
                    foreach (IDisposable subscription in _subscriptions)
                    {
                        subscription.Dispose();
                    }

                    _subscriptions.Clear();
                }
            }
        }
    }
}
