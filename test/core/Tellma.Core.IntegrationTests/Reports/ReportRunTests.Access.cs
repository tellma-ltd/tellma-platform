// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Diagnostics.Metrics.Testing;
using System.Diagnostics.Metrics;
using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.IntegrationTests.Access;
using Tellma.Core.Localization;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;

namespace Tellma.Core.IntegrationTests.Reports
{
    /// <summary>The runs' access checks, read-through, plan cache, round trips and abort.</summary>
    public sealed partial class ReportRunTests
    {
        // --- Authorization (spec 0033 §8.2) ---

        [Fact]
        public async Task A_stored_report_runs_for_whoever_may_see_it_and_is_not_found_for_anyone_else()
        {
            (_, string owner) = await fixture.SeedCallerAsync("Owner", ReadWidgets);
            (_, string stranger) = await fixture.SeedCallerAsync("Stranger", ReadWidgets);
            int id = await fixture.SaveAsync(owner, ReportKind.List, Codes);

            ReportResult result = await fixture.RunAsync(owner, new ReportRunRequest(id, null, null));
            NotFoundException missing = await Assert.ThrowsAsync<NotFoundException>(() => fixture.RunAsync(stranger, new ReportRunRequest(id, null, null)));

            Assert.Equal((id, "Run"), (result.Id, result.Title));
            Assert.Equal(["W1", "W2", "W3", "W4", "W5"], Strings(result, 0).Order());
            Assert.Equal(ReportRunDatabase.Reports, missing.Resource);
            Assert.Equal([id.ToString(CultureInfo.InvariantCulture)], missing.Ids);
        }

        [Fact]
        public async Task A_report_over_a_root_the_caller_may_not_read_is_refused_with_no_grant()
        {
            (_, string subject) = await fixture.SeedCallerAsync("No root");

            ForbiddenException refused = await Assert.ThrowsAsync<ForbiddenException>(() => fixture.RunAsync(subject, Inline(ReportKind.List, Codes)));

            Assert.Equal((ForbiddenReason.NoGrant, Widgets, AccessActions.Read), (refused.Reason, refused.Resource, refused.Action));
        }

        [Fact]
        public async Task A_path_into_an_entity_the_caller_may_not_read_is_refused_as_a_restricted_path_naming_it()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Restricted path", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 1, "filter": "CreatedBy.Email != ''", "list": { "columns": [ { "path": "Code" } ] } }
                """;

            ForbiddenException refused = await Assert.ThrowsAsync<ForbiddenException>(() => fixture.RunAsync(subject, Inline(ReportKind.List, Document)));

            Assert.Equal((ForbiddenReason.RestrictedPath, CoreResources.User, AccessActions.Read, "CreatedBy.Email"), (refused.Reason, refused.Resource, refused.Action, refused.Path));
        }

        [Fact]
        public async Task Every_row_group_total_and_point_counts_only_the_rows_the_viewer_may_read()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Filtered", (Widgets, AccessActions.Read, "Kind = 'Plain'"));
            const string Summary = /*lang=json,strict*/ """
                { "formatVersion": 1, "summary": { "columns": [ { "path": "Kind" }, { "expr": "count()" } ], "totals": true } }
                """;
            const string Chart = /*lang=json,strict*/ """
                { "formatVersion": 1, "chart": { "type": "pie", "dimensions": [ { "path": "Kind" } ], "measure": { "expr": "sum(Price)" } } }
                """;

            ReportResult list = await fixture.RunAsync(subject, Inline(ReportKind.List, Codes, includeCount: true));
            ReportResult summary = await fixture.RunAsync(subject, Inline(ReportKind.Summary, Summary));
            ReportResult chart = await fixture.RunAsync(subject, Inline(ReportKind.Chart, Chart));

            Assert.Equal(["W1", "W3", "W5"], Strings(list, 0).Order());
            Assert.Equal(3, list.Table!.Count);
            Assert.Equal(["Plain"], Strings(summary, 0));
            Assert.Equal(3m, TotalOf(summary, 1));
            Assert.Equal<decimal?>([40.5m], Numbers(chart, 1));
        }

        // --- The dashboard read-through (spec 0033 §8.2) ---

        [Fact]
        public async Task Without_dashboards_a_dashboard_admits_no_one_the_report_itself_does_not()
        {
            (_, string owner) = await fixture.SeedCallerAsync("Null owner", ReadWidgets);
            (_, string stranger) = await fixture.SeedCallerAsync("Null stranger", ReadWidgets);
            int id = await fixture.SaveAsync(owner, ReportKind.List, Codes);

            ReportResult own = await fixture.RunAsync(owner, new ReportRunRequest(id, null, null, DashboardId: 1));

            Assert.Equal(5, own.Table!.Rows.RowCount);
            _ = await Assert.ThrowsAsync<NotFoundException>(() => fixture.RunAsync(stranger, new ReportRunRequest(id, null, null, DashboardId: 1)));
        }

        [Theory]
        [InlineData(ThroughMode.Visible, true, true)]
        [InlineData(ThroughMode.Visible, false, true)]
        [InlineData(ThroughMode.Visible, true, false)]
        [InlineData(ThroughMode.Unrestricted, true, false)]
        [InlineData(ThroughMode.Unrestricted, false, true)]
        [InlineData(ThroughMode.Invisible, true, true)]
        public async Task A_dashboard_admits_a_report_it_shows_when_its_viewer_may_read_it_as_a_two_step_check_does(ThroughMode mode, bool shown, bool dashboardReadable)
        {
            await using ServiceProvider instance = fixture.Connect.CreateInstance(
                services => services.Replace(ServiceDescriptor.Scoped<IDashboardReadThrough>(_ => new ScriptedReadThrough(mode))));
            (_, string owner) = await fixture.SeedCallerAsync("Through owner", ReadWidgets);
            (_, string stranger) = await fixture.SeedCallerAsync("Through stranger", ReadWidgets);
            int id = await fixture.SaveAsync(owner, ReportKind.List, Codes);

            // --- A "dashboard" is a role here: it shows the reports shared with it, and is readable while the role is active ---
            int dashboard = await fixture.Connect.SeedRoleAsync();
            int other = await fixture.Connect.SeedRoleAsync();
            int system = WellKnownIds.SystemUserId;
            await fixture.Connect.ExecuteAsync(
                ConnectDatabase.TenantA,
                string.Create(
                    CultureInfo.InvariantCulture,
                    $"""
                    INSERT INTO [core].[ReportShares] ([Id], [ReportId], [UserId], [RoleId], [Access], [SharedById], [SharedAt])
                    VALUES (NEXT VALUE FOR [core].[sq_ReportShares], {id}, NULL, {(shown ? dashboard : other)}, 'View', {system}, SYSDATETIMEOFFSET());
                    UPDATE [core].[Roles] SET [IsActive] = {(dashboardReadable ? 1 : 0)} WHERE [Id] = {dashboard};
                    """));

            // --- The reference: seen directly, else shown on a dashboard the viewer reads ---
            bool direct = await AdmitsAsync(() => fixture.RunAsync(stranger, new ReportRunRequest(id, null, null), services: instance));
            bool expected = direct || (shown && mode switch
            {
                ThroughMode.Visible => dashboardReadable,
                ThroughMode.Unrestricted => true,
                ThroughMode.Invisible => false,
                _ => throw new ArgumentOutOfRangeException(nameof(mode)),
            });

            Assert.False(direct);
            Assert.Equal(expected, await AdmitsAsync(() => fixture.RunAsync(stranger, new ReportRunRequest(id, null, null, DashboardId: dashboard), services: instance)));

            // --- The owner sees it whatever the dashboard ---
            Assert.True(await AdmitsAsync(() => fixture.RunAsync(owner, new ReportRunRequest(id, null, null, DashboardId: other), services: instance)));
        }

        // --- The plan cache (spec 0033 §8.10) ---

        [Fact]
        public async Task One_report_id_in_two_tenants_reads_each_tenants_own_rows()
        {
            int id = await fixture.NextReportIdAsync();
            await fixture.SeedStandardAsync(ConnectDatabase.TenantA, id, ReportKind.List, Codes);
            await fixture.SeedStandardAsync(ConnectDatabase.TenantB, id, ReportKind.List, Codes);
            (_, string first) = await fixture.SeedCallerAsync("First tenant", ReadWidgets);
            string second = await fixture.SeedSecondTenantCallerAsync("Second tenant", ReadWidgets);

            ReportResult a = await fixture.RunAsync(first, new ReportRunRequest(id, null, null));
            ReportResult b = await fixture.RunAsync(second, new ReportRunRequest(id, null, null), tenantId: ConnectDatabase.TenantB);
            ReportResult again = await fixture.RunAsync(first, new ReportRunRequest(id, null, null));

            Assert.Equal(["W1", "W2", "W3", "W4", "W5"], Strings(a, 0).Order());
            Assert.Equal(["B1", "B2"], Strings(b, 0).Order());
            Assert.Equal(Strings(a, 0).Order(), Strings(again, 0).Order());
        }

        [Fact]
        public async Task One_report_run_by_two_viewers_with_different_read_filters_reads_each_viewers_rows()
        {
            int id = await fixture.NextReportIdAsync();
            await fixture.SeedStandardAsync(ConnectDatabase.TenantA, id, ReportKind.List, Codes);
            (_, string everything) = await fixture.SeedCallerAsync("Every widget", ReadWidgets);
            (_, string fancy) = await fixture.SeedCallerAsync("Fancy widgets", (Widgets, AccessActions.Read, "Kind = 'Fancy'"));

            ReportResult all = await fixture.RunAsync(everything, new ReportRunRequest(id, null, null));
            ReportResult some = await fixture.RunAsync(fancy, new ReportRunRequest(id, null, null));

            Assert.Equal(["W1", "W2", "W3", "W4", "W5"], Strings(all, 0).Order());
            Assert.Equal(["W2", "W4"], Strings(some, 0).Order());
        }

        [Fact]
        public async Task An_inline_document_re_sent_with_other_whitespace_and_member_order_is_planned_once()
        {
            await using ServiceProvider instance = fixture.Connect.CreateInstance();
            ReportPlanCache plans = instance.GetRequiredService<ReportPlanCache>();
            (_, string subject) = await fixture.SeedCallerAsync("Plan cache", ReadWidgets);
            const string Compact = /*lang=json,strict*/ """{"formatVersion":1,"list":{"columns":[{"path":"Code"},{"path":"Name"}],"top":10}}""";
            const string Reordered = /*lang=json,strict*/ """
                {
                  "list": {
                    "top": 10,
                    "columns": [ { "path": "Code" }, { "path": "Name" } ]
                  },
                  "formatVersion": 1
                }
                """;

            _ = await fixture.RunAsync(subject, Inline(ReportKind.List, Compact), services: instance);
            int planned = plans.Count;
            _ = await fixture.RunAsync(subject, Inline(ReportKind.List, Reordered), services: instance);
            int replanned = plans.Count;
            _ = await fixture.RunAsync(subject, Inline(ReportKind.List, Codes), services: instance);

            Assert.Equal((1, 1, 2), (planned, replanned, plans.Count));
        }

        [Fact]
        public async Task A_saved_report_misses_the_plan_cache_once_its_stamp_moves()
        {
            await using ServiceProvider instance = fixture.Connect.CreateInstance();
            ReportPlanCache plans = instance.GetRequiredService<ReportPlanCache>();
            (_, string subject) = await fixture.SeedCallerAsync("Saved", ReadWidgets);
            int id = await fixture.SaveAsync(subject, ReportKind.List, Codes);

            _ = await fixture.RunAsync(subject, new ReportRunRequest(id, null, null), services: instance);
            _ = await fixture.RunAsync(subject, new ReportRunRequest(id, null, null), services: instance);
            int once = plans.Count;
            await fixture.Connect.ExecuteAsync(ConnectDatabase.TenantA, $"UPDATE [core].[Reports] SET [ModifiedAt] = DATEADD(second, 1, [ModifiedAt]) WHERE [Id] = {id};");
            _ = await fixture.RunAsync(subject, new ReportRunRequest(id, null, null), services: instance);

            Assert.Equal((1, 2), (once, plans.Count));
        }

        [Fact]
        public async Task A_language_added_to_the_tenant_and_a_request_in_another_content_language_each_miss_the_plan_cache()
        {
            await using ServiceProvider instance = fixture.Connect.CreateInstance(
                static services => services.Replace(ServiceDescriptor.Singleton(new LanguageDeclaration(["en", "ar"], []))));
            ReportPlanCache plans = instance.GetRequiredService<ReportPlanCache>();
            int id = await fixture.NextReportIdAsync();
            await fixture.SeedStandardAsync(ConnectDatabase.TenantB, id, ReportKind.List, /*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "path": "Name" } ] } }""");
            string english = await fixture.SeedSecondTenantCallerAsync("Cache English", ReadWidgets);
            string arabic = await fixture.SeedSecondTenantCallerAsync("Cache Arabic", "ar", ReadWidgets);
            ReportRunRequest request = new(id, null, null);
            try
            {
                // --- One language: planned once however often run ---
                await fixture.SetSecondTenantSecondaryLanguageAsync(null);
                _ = await fixture.RunAsync(english, request, tenantId: ConnectDatabase.TenantB, services: instance);
                _ = await fixture.RunAsync(english, request, tenantId: ConnectDatabase.TenantB, services: instance);
                int planned = plans.Count;

                // --- Arabic added: another shape once the moved tag is seen, which the next request is; an Arabic reader: another content slot ---
                await fixture.SetSecondTenantSecondaryLanguageAsync("ar");
                _ = await fixture.RunAsync(english, request, tenantId: ConnectDatabase.TenantB, services: instance);
                _ = await fixture.RunAsync(english, request, tenantId: ConnectDatabase.TenantB, services: instance);
                int reshaped = plans.Count;
                ReportResult read = await fixture.RunAsync(arabic, request, tenantId: ConnectDatabase.TenantB, services: instance);

                Assert.Equal((1, 2, 3), (planned, reshaped, plans.Count));
                Assert.Equal(["Bravo", "Charlie"], Strings(read, 0).Order());
            }
            finally
            {
                await fixture.SetSecondTenantSecondaryLanguageAsync(null);
            }
        }

        // --- Round trips (spec 0033 §8.3) ---

        [Theory]
        [InlineData(false, false, false, 1)]
        [InlineData(false, true, false, 2)]
        [InlineData(true, false, false, 2)]
        [InlineData(true, true, false, 3)]
        [InlineData(false, false, true, 1)]
        [InlineData(true, false, true, 2)]
        public async Task A_run_takes_one_round_trip_plus_one_to_load_a_stored_report_and_one_to_evaluate_defaults(bool stored, bool defaults, bool trees, int expected)
        {
            (_, string subject) = await fixture.SeedCallerAsync("Round trips", ReadWidgets, ReadLinks, ReadNodes);

            // A pivot of links by their two trees reads each tree's member statement beside its leaf statement.
            (ReportKind kind, string root, string document) = trees
                ? (ReportKind.Pivot, ReportRunDatabase.Links, /*lang=json,strict*/ """{ "formatVersion": 1, "pivot": { "rows": [ { "path": "Node" } ], "columns": [ { "path": "OtherNode" } ], "measures": [ { "expr": "count()" } ] } }""")
                : (ReportKind.List, Widgets, defaults
                    ? /*lang=json,strict*/ """{ "formatVersion": 1, "parameters": [ { "key": "From", "type": "Date", "default": "startOfYear(today())" } ], "filter": "DueOn >= @From or DueOn = null", "list": { "columns": [ { "path": "Code" } ] } }"""
                    : Codes);
            ReportRunRequest request = stored
                ? new ReportRunRequest(await fixture.SaveAsync(subject, kind, document, root), null, null)
                : Inline(kind, document, root: root);

            // The first scope warms the caller's connection and set, and the plan.
            _ = await fixture.RunAsync(subject, request);

            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject);
            DataAccessScope access = scope.ServiceProvider.GetRequiredService<DataAccessScope>();
            int before = access.RoundTrips;
            _ = await ReportRunDatabase.RunAsync(scope, request);

            Assert.Equal(expected, access.RoundTrips - before);
        }

        // --- Cancellation (spec 0033 §8.9) ---

        [Fact]
        public async Task An_aborted_run_cancels_its_statement_on_the_server_and_counts_the_cancellation()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Abort", ReadWidgets);
            ReportRunRequest request = Inline(ReportKind.List, Codes);
            _ = await fixture.RunAsync(subject, request);
            using MetricCollector<long> cancelled = new(fixture.Connect.Services.GetRequiredService<IMeterFactory>(), ReportTelemetryNames.MeterName, ReportTelemetryNames.Cancelled);

            // --- A schema change held open blocks every read of the widgets ---
            await using SqlConnection holder = new(fixture.Connect.ConnectionString(ConnectDatabase.TenantA));
            await holder.OpenAsync(Token);
            await using var transaction = (SqlTransaction)await holder.BeginTransactionAsync(Token);
            await using (SqlCommand hold = new("ALTER TABLE [fixture].[Widgets] ADD CONSTRAINT [CK_Widgets_Held] CHECK (1 = 1); SELECT @@SPID;", holder, transaction))
            {
                int spid = Convert.ToInt32(await hold.ExecuteScalarAsync(Token), CultureInfo.InvariantCulture);
                using var abort = CancellationTokenSource.CreateLinkedTokenSource(Token);
                Task<ReportResult> run = fixture.RunAsync(subject, request, cancellationToken: abort.Token);

                // --- Once its statement waits on the change, the client aborts ---
                await WaitUntilAsync(async () => await BlockedByAsync(spid) > 0);
                await abort.CancelAsync();
                _ = await Assert.ThrowsAnyAsync<OperationCanceledException>(() => run);

                // --- The server stopped it, though the change still holds ---
                await WaitUntilAsync(async () => await BlockedByAsync(spid) == 0);
            }

            await transaction.RollbackAsync(Token);
            Assert.Equal(1, cancelled.GetMeasurementSnapshot().Sum(static measurement => measurement.Value));
        }

        // --- Helpers ---

        /// <summary>Whether a run admits its caller: true when it returns, false when the report is not found.</summary>
        /// <param name="run">The run.</param>
        /// <returns>Whether it returned.</returns>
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

        /// <summary>The requests waiting on a session's locks.</summary>
        /// <param name="spid">The session.</param>
        /// <returns>How many.</returns>
        private async Task<int> BlockedByAsync(int spid)
        {
            return await fixture.Connect.ScalarAsync<int>(
                ConnectDatabase.TenantA,
                string.Create(CultureInfo.InvariantCulture, $"SELECT COUNT(*) FROM sys.dm_exec_requests WHERE [blocking_session_id] = {spid};"));
        }

        /// <summary>Polls a condition until it holds, failing after thirty seconds.</summary>
        /// <param name="condition">The condition.</param>
        /// <returns>A task that completes when it holds.</returns>
        private static async Task WaitUntilAsync(Func<Task<bool>> condition)
        {
            DateTime deadline = DateTime.UtcNow.AddSeconds(30);
            while (!await condition())
            {
                Assert.True(DateTime.UtcNow < deadline, "The condition did not hold within thirty seconds.");
                await Task.Delay(50, Token);
            }
        }

        /// <summary>How the scripted read-through answers.</summary>
        public enum ThroughMode
        {
            /// <summary>The caller reads a dashboard through a filter on it.</summary>
            Visible,

            /// <summary>The caller reads every dashboard.</summary>
            Unrestricted,

            /// <summary>The caller reads no dashboard.</summary>
            Invisible,
        }

        /// <summary>
        ///     A read-through whose dashboards are roles: dashboard <c>@d</c> shows the reports shared
        ///     with role <c>@d</c>, and the caller reads it while the role is active, or always when
        ///     unrestricted. Its tree has the real one's shape: an exists over the pointing rows, with
        ///     the dashboard's filter inside a via.
        /// </summary>
        /// <param name="mode">How it answers.</param>
        private sealed class ScriptedReadThrough(ThroughMode mode) : IDashboardReadThrough
        {
            /// <inheritdoc />
            public Task<FilterTree?> ReadThroughAsync(string dashboardParameter)
            {
                var shows = FilterTree.Leaf("RoleId = " + dashboardParameter);
                FilterTree? tree = mode switch
                {
                    ThroughMode.Visible => FilterTree.Exists("core.ReportShare", "Report", FilterTree.And([shows, FilterTree.Via("Role", FilterTree.Leaf("IsActive = true"))])),
                    ThroughMode.Unrestricted => FilterTree.Exists("core.ReportShare", "Report", shows),
                    ThroughMode.Invisible => null,
                    _ => throw new InvalidOperationException($"No read-through mode {mode}."),
                };
                return Task.FromResult(tree);
            }

            /// <inheritdoc />
            public Task<IReadOnlyList<(int ReportId, int Id, string? Title)>> DashboardsUsing(IReadOnlyList<int> reportIds)
            {
                return Task.FromResult<IReadOnlyList<(int ReportId, int Id, string? Title)>>([]);
            }
        }
    }
}
