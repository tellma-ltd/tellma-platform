// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.Metrics.Testing;
using System.Diagnostics.Metrics;
using System.Globalization;
using System.Text.Json;
using System.Xml.Linq;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Realtime;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Assignments;
using Tellma.Core.Data.Batches;
using Tellma.Core.IntegrationTests.Access;
using Tellma.Testing.Entities;
using static Tellma.Core.IntegrationTests.Assignments.AssignmentReadsDatabase;

namespace Tellma.Core.IntegrationTests.Assignments
{
    /// <summary>
    ///     The assignments' read side against tenant databases provisioned as production's are: the
    ///     summary's capped counts, its newest rows of both lists and the users they name, in one
    ///     round trip once warm, its plan seeking only the open-row indexes and the key; the seen mark,
    ///     which stores and returns the database's clock and announces the change to the caller alone,
    ///     a read-only tenant admitting it and a frozen one refusing it; a summary running beside a
    ///     mark not yet committed, which reads the stamp before it instead of waiting; the stack's
    ///     self-scope; and the trail extra, which follows the target's own read and holds a few rows.
    /// </summary>
    /// <param name="fixture">The class's databases and instance.</param>
    [Trait("Category", "Integration")]
    public sealed class AssignmentReadTests(AssignmentReadsDatabase fixture) : IClassFixture<AssignmentReadsDatabase>
    {
        /// <summary>The namespace of an actual plan's elements.</summary>
        private static readonly XNamespace Showplan = "http://schemas.microsoft.com/sqlserver/2004/07/showplan";

        /// <summary>The name of the single column of an actual plan's result set.</summary>
        private const string ShowplanColumn = "Microsoft SQL Server 2005 XML Showplan";

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        // --- The summary ---

        [Fact]
        public async Task The_summary_counts_the_open_rows_the_new_ones_and_those_assigned_to_others_and_lists_the_newest_with_their_users()
        {
            (int caller, string subject) = await fixture.SeedMemberAsync("Summarised");
            (int ada, _) = await fixture.SeedMemberAsync("Ada");
            (int ben, _) = await fixture.SeedMemberAsync("Ben");
            (int dee, _) = await fixture.SeedMemberAsync("Dee");
            await fixture.SetSeenAsync(caller, secondsAgo: 60);

            // --- Open rows to the caller: two new, one before the stamp, one the caller's own, then rows the counts skip ---
            int self = await fixture.InsertAsync(caller, caller, secondsAgo: 10);
            int system = await fixture.InsertAsync(caller, null, secondsAgo: 20, captionJson: /*lang=json,strict*/ """{"code":"N-20"}""");
            int fromAda = await fixture.InsertAsync(caller, ada, secondsAgo: 30, comment: "Please check");
            _ = await fixture.InsertAsync(caller, ben, secondsAgo: 120);
            _ = await fixture.InsertAsync(caller, ada, secondsAgo: 5, state: AssignmentState.Completed, closedById: caller);

            // --- The caller's own hand-offs: one open, one closed ---
            int toDee = await fixture.InsertAsync(dee, caller, secondsAgo: 15);
            _ = await fixture.InsertAsync(dee, caller, secondsAgo: 8, state: AssignmentState.Handed, closedById: dee);

            using MetricCollector<long> summaries = new(fixture.Instance.GetRequiredService<IMeterFactory>(), AssignmentsTelemetryNames.MeterName, AssignmentsTelemetryNames.Summaries);
            AssignmentsSummary summary = await fixture.InvokeAsync<AssignmentsSummary>(subject, AssignmentService.SummaryAction);

            // --- One summary counted, tagged with nothing that names the tenant or the caller ---
            CollectedMeasurement<long> counted = Assert.Single(summaries.GetMeasurementSnapshot());
            Assert.Equal(1, counted.Value);
            Assert.Empty(counted.Tags);

            Assert.Equal((4, 2, 1), (summary.Open, summary.New, summary.OpenByMe));
            Assert.Equal(await fixture.SeenAtAsync(caller), summary.SeenAt);
            Assert.Equal([self, system, fromAda], summary.Latest.Select(static row => row.Id));
            Assert.Equal([toDee], summary.LatestByMe.Select(static row => row.Id));

            // --- The rows carry every column, the caption among them ---
            Assignment captioned = summary.Latest[1];
            Assert.Equal((NodeResource, AssignmentState.Open, caller, null), (captioned.Resource, captioned.State, captioned.AssigneeId, captioned.AssignedById));
            Assert.Equal(/*lang=json,strict*/ """{"code":"N-20"}""", captioned.CaptionJson);
            Assert.Equal("Please check", summary.Latest[2].Comment);

            // --- The users the lists name: the assigners of the rows to the caller and the assignees of theirs ---
            RelatedEntitySet users = Assert.Single(summary.Related.Sets).Value;
            Assert.Equal([caller, ada, dee], users.Entities.Cast<User>().Select(static user => user.Id).Order());
            Assert.Contains(nameof(User.Name1), users.Projection);
        }

        [Fact]
        public async Task The_summary_says_when_it_was_read_by_the_clock_that_stamps_the_rows()
        {
            (int caller, string subject) = await fixture.SeedMemberAsync("Timed");
            _ = await fixture.InsertAsync(caller, null, secondsAgo: 1);

            DateTimeOffset before = await fixture.ClockAsync();
            AssignmentsSummary summary = await fixture.InvokeAsync<AssignmentsSummary>(subject, AssignmentService.SummaryAction);
            DateTimeOffset after = await fixture.ClockAsync();

            Assert.InRange(summary.AsOf, before, after);
            Assert.InRange(Assert.Single(summary.Latest).AssignedAt, DateTimeOffset.MinValue, summary.AsOf);
        }

        [Fact]
        public async Task A_member_with_no_rows_reads_an_empty_summary_and_no_users()
        {
            (_, string subject) = await fixture.SeedMemberAsync("Idle");

            AssignmentsSummary summary = await fixture.InvokeAsync<AssignmentsSummary>(subject, AssignmentService.SummaryAction);

            Assert.Equal((0, 0, 0, null), (summary.Open, summary.New, summary.OpenByMe, summary.SeenAt));
            Assert.Empty(summary.Latest);
            Assert.Empty(summary.LatestByMe);
            Assert.Empty(summary.Related.Sets);
        }

        [Fact]
        public async Task The_counts_stop_at_their_cap_and_each_list_at_its_length()
        {
            (int caller, string subject) = await fixture.SeedMemberAsync("Swamped");
            (int eve, _) = await fixture.SeedMemberAsync("Eve");
            await fixture.InsertManyAsync(101, caller, eve);
            await fixture.InsertManyAsync(101, eve, caller);

            AssignmentsSummary summary = await fixture.InvokeAsync<AssignmentsSummary>(subject, AssignmentService.SummaryAction);

            Assert.Equal((100, 100, 100), (summary.Open, summary.New, summary.OpenByMe));
            Assert.Equal(LatestCount, summary.Latest.Count);
            Assert.Equal(LatestCount, summary.LatestByMe.Count);
        }

        [Fact]
        public async Task Rows_assigned_at_one_instant_list_the_higher_id_first()
        {
            (int caller, string subject) = await fixture.SeedMemberAsync("Tied");
            int first = await fixture.InsertAsync(caller, null, secondsAgo: 10);
            int second = await fixture.InsertAsync(caller, null, secondsAgo: 10);
            await fixture.Connect.ExecuteAsync(
                ConnectDatabase.TenantA,
                Invariant($"UPDATE [core].[Assignments] SET [AssignedAt] = (SELECT [AssignedAt] FROM [core].[Assignments] WHERE [Id] = {first}) WHERE [Id] = {second};"));

            AssignmentsSummary summary = await fixture.InvokeAsync<AssignmentsSummary>(subject, AssignmentService.SummaryAction);

            Assert.Equal([second, first], summary.Latest.Select(static row => row.Id));
        }

        [Fact]
        public async Task A_warm_summary_is_one_round_trip_and_stamps_no_activity_of_its_own()
        {
            (int caller, string subject) = await fixture.SeedMemberAsync("Polled");
            (int ada, _) = await fixture.SeedMemberAsync("Polling Ada");
            _ = await fixture.InsertAsync(caller, ada, secondsAgo: 10);
            _ = await fixture.InvokeAsync<AssignmentsSummary>(subject, AssignmentService.SummaryAction);

            await using AsyncServiceScope scope = await fixture.ScopeAsync(subject, background: true);
            DataAccessScope access = scope.ServiceProvider.GetRequiredService<DataAccessScope>();
            int start = access.RoundTrips;
            AssignmentsSummary summary = await InvokeAsync<AssignmentsSummary>(scope, AssignmentService.SummaryAction);

            Assert.Equal(1, access.RoundTrips - start);
            Assert.Equal(1, summary.Open);
            Assert.Single(Assert.Single(summary.Related.Sets).Value.Entities);
        }

        [Fact]
        public async Task The_summary_seeks_only_the_open_row_indexes_and_the_key()
        {
            // --- A table whose closed rows far outnumber the open ones, the caller's own among them ---
            (int caller, string subject) = await fixture.SeedMemberAsync("Planned");
            (int ada, _) = await fixture.SeedMemberAsync("Planned Ada");
            await fixture.InsertManyAsync(6000, caller, ada, AssignmentState.Completed);
            await fixture.InsertManyAsync(6000, ada, caller, AssignmentState.Withdrawn);
            await fixture.InsertManyAsync(5, caller, ada);
            await fixture.InsertManyAsync(5, ada, caller);
            await fixture.Connect.ExecuteAsync(ConnectDatabase.TenantA, "UPDATE STATISTICS [core].[Assignments] WITH FULLSCAN;");

            // --- The statement as the batch sends it, under the caller's id as the prologue declares it,
            // run once with the actual plans returned after each statement's own results ---
            await using SqlConnection connection = new(fixture.Connect.ConnectionString(ConnectDatabase.TenantA));
            await connection.OpenAsync(Token);
            await using (SqlCommand on = new("SET STATISTICS XML ON;", connection))
            {
                _ = await on.ExecuteNonQueryAsync(Token);
            }

            List<XDocument> plans = [];
            await using (SqlCommand summary = await SummaryCommandAsync(connection, subject, caller))
            {
                await using SqlDataReader reader = await summary.ExecuteReaderAsync(Token);
                do
                {
                    bool plan = reader.FieldCount == 1 && reader.GetName(0) == ShowplanColumn;
                    while (await reader.ReadAsync(Token))
                    {
                        if (plan)
                        {
                            plans.Add(XDocument.Parse(reader.GetString(0)));
                        }
                    }
                }
                while (await reader.NextResultAsync(Token));
            }

            // --- Both open-row indexes are sought, and every access to the table is a seek of those or of the key ---
            XElement[] accesses = [.. plans.SelectMany(static plan => plan.Descendants(Showplan + "RelOp"))
                .Where(static op => op.Elements().Any(static child => child.Elements(Showplan + "Object").Any(static target => (string?)target.Attribute("Table") == "[Assignments]")))];
            string?[] indexes = [.. accesses.Select(static op => (string?)op.Elements().SelectMany(static child => child.Elements(Showplan + "Object")).First().Attribute("Index"))];
            Assert.Contains("[IX_Assignments_AssigneeOpen]", indexes);
            Assert.Contains("[IX_Assignments_AssignerOpen]", indexes);
            Assert.All(indexes, static index => Assert.True(index is "[IX_Assignments_AssigneeOpen]" or "[IX_Assignments_AssignerOpen]" || (index?.StartsWith("[PK_", StringComparison.Ordinal) ?? false), index));
            Assert.All(accesses, static op => Assert.Contains("Seek", (string?)op.Attribute("PhysicalOp") ?? string.Empty, StringComparison.Ordinal));
        }

        // --- The seen mark ---

        [Fact]
        public async Task Seen_stores_the_databases_clock_returns_it_and_tells_the_callers_other_tabs_and_nobody_else()
        {
            (int caller, string subject) = await fixture.SeedMemberAsync("Seer");
            (int ada, _) = await fixture.SeedMemberAsync("Seen Ada");
            _ = await fixture.InsertAsync(caller, ada, secondsAgo: 5);
            Assert.Equal(1, (await fixture.InvokeAsync<AssignmentsSummary>(subject, AssignmentService.SummaryAction)).New);
            DateTimeOffset before = DateTimeOffset.UtcNow.AddMinutes(-1);

            AssignmentsSeenResult seen = await fixture.InvokeAsync<AssignmentsSeenResult>(subject, AssignmentService.SeenAction);

            Assert.InRange(seen.SeenAt, before, DateTimeOffset.UtcNow.AddMinutes(1));
            Assert.Equal(seen.SeenAt, await fixture.SeenAtAsync(caller));
            ClientEvent announced = Assert.Single(fixture.Events.Published, published => published.UserIds.Contains(caller));
            Assert.Equal(AssignmentsWriter.ChangedEvent, announced.Name);
            Assert.Equal([caller], announced.UserIds);
            Assert.DoesNotContain(fixture.Events.Published, published => published.UserIds.Contains(ada));

            // --- The row stays open but is no longer new ---
            AssignmentsSummary summary = await fixture.InvokeAsync<AssignmentsSummary>(subject, AssignmentService.SummaryAction);
            Assert.Equal((1, 0, (DateTimeOffset?)seen.SeenAt), (summary.Open, summary.New, summary.SeenAt));
        }

        [Fact]
        public async Task A_read_only_tenant_admits_the_mark_and_a_frozen_one_refuses_it()
        {
            (int caller, string subject) = await fixture.SeedMemberAsync("Frozen seer");

            AssignmentsSeenResult seen = await fixture.InvokeAsync<AssignmentsSeenResult>(subject, AssignmentService.SeenAction, TenantState.ReadOnly);
            Assert.Equal(seen.SeenAt, await fixture.SeenAtAsync(caller));

            _ = await Assert.ThrowsAsync<TenantUnavailableException>(() => fixture.InvokeAsync<AssignmentsSeenResult>(subject, AssignmentService.SeenAction, TenantState.Frozen));
            Assert.Equal(seen.SeenAt, await fixture.SeenAtAsync(caller));
        }

        [Fact]
        public async Task A_summary_beside_a_mark_not_yet_committed_reads_the_stamp_before_it_without_waiting()
        {
            (int caller, string subject) = await fixture.SeedMemberAsync("Concurrent");
            await fixture.SetSeenAsync(caller, secondsAgo: 600);
            DateTimeOffset? committed = await fixture.SeenAtAsync(caller);

            // --- A mark holds the caller's stamp row, uncommitted, on a connection of its own ---
            await using SqlConnection marking = new(fixture.Connect.ConnectionString(ConnectDatabase.TenantA));
            await marking.OpenAsync(Token);
            await using var transaction = (SqlTransaction)await marking.BeginTransactionAsync(Token);
            await using (SqlCommand mark = new(Invariant($"UPDATE [core].[UserStamps] SET [AssignmentsSeenAt] = SYSUTCDATETIME() WHERE [UserId] = {caller};"), marking, transaction))
            {
                Assert.Equal(1, await mark.ExecuteNonQueryAsync(Token));
            }

            // --- The summary reads the committed stamp from the row version rather than waiting on the lock ---
            await using AsyncServiceScope scope = await fixture.ScopeAsync(subject, background: true);
            AssignmentsSummary summary = await InvokeAsync<AssignmentsSummary>(scope, AssignmentService.SummaryAction);

            Assert.Equal(committed, summary.SeenAt);
            await transaction.RollbackAsync(Token);
        }

        // --- The stack ---

        [Fact]
        public async Task The_stack_reads_only_the_rows_assigned_to_the_caller_or_by_them()
        {
            (int caller, string subject) = await fixture.SeedMemberAsync("Scoped");
            (int ada, _) = await fixture.SeedMemberAsync("Scoped Ada");
            (int ben, _) = await fixture.SeedMemberAsync("Scoped Ben");
            int toCaller = await fixture.InsertAsync(caller, ada, secondsAgo: 30);
            int byCaller = await fixture.InsertAsync(ada, caller, secondsAgo: 20, state: AssignmentState.Completed, closedById: ada);
            int others = await fixture.InsertAsync(ben, ada, secondsAgo: 10);

            await using AsyncServiceScope scope = await fixture.ScopeAsync(subject);
            EntityService<Assignment, int> service = scope.ServiceProvider.GetRequiredService<EntityService<Assignment, int>>();
            EntitiesResult<Assignment> read = await service.GetByIdsAsync([others, byCaller, toCaller], DetailsRequest.None, Token);

            Assert.Equal([byCaller, toCaller], read.Entities.Select(static row => row.Id));
            _ = await Assert.ThrowsAsync<NotFoundException>(() => service.GetByIdAsync(others, DetailsRequest.None, Token));
        }

        // --- The trail ---

        [Fact]
        public async Task The_trail_holds_the_newest_rows_of_the_visible_targets_in_every_state_without_captions_and_the_users_they_name()
        {
            (int caller, string subject) = await fixture.SeedMemberAsync("Trail reader");
            (int ada, _) = await fixture.SeedMemberAsync("Trail Ada");
            (int ben, _) = await fixture.SeedMemberAsync("Trail Ben");
            (int old, _) = await fixture.SeedMemberAsync("Trail Old");
            (int hidden, _) = await fixture.SeedMemberAsync("Trail Hidden");
            int[] nodes = await fixture.SeedNodesAsync(2);
            await fixture.GrantAsync(caller, (NodeResource, AccessActions.Read, Invariant($"Id = {nodes[0]}")));

            // --- The visible node's rows: an old one, one the caller closed and an open one none of whose parties is the caller ---
            _ = await fixture.InsertAsync(old, old, secondsAgo: 90, AssignmentState.Completed, nodes[0], closedById: old);
            int closed = await fixture.InsertAsync(caller, ben, secondsAgo: 60, AssignmentState.Handed, nodes[0], captionJson: /*lang=json,strict*/ """{"code":"N-1"}""", closedById: caller);
            int open = await fixture.InsertAsync(ben, ada, secondsAgo: 30, AssignmentState.Open, nodes[0], comment: "Over to you", captionJson: /*lang=json,strict*/ """{"code":"N-1"}""");

            // The newest two share one instant, as two writes of one batch do: the higher id comes first.
            await fixture.Connect.ExecuteAsync(
                ConnectDatabase.TenantA,
                Invariant($"UPDATE [core].[Assignments] SET [AssignedAt] = (SELECT [AssignedAt] FROM [core].[Assignments] WHERE [Id] = {closed}) WHERE [Id] = {open};"));

            // --- The hidden node's row, which no trail shows ---
            _ = await fixture.InsertAsync(hidden, hidden, secondsAgo: 10, AssignmentState.Open, nodes[1]);

            await using AsyncServiceScope scope = await fixture.ScopeAsync(subject);
            EntitiesResult<Node> read = await scope.ServiceProvider.GetRequiredService<EntityService<Node, int>>()
                .GetByIdsAsync([nodes[0], nodes[1]], new DetailsRequest { Include = [AssignmentTrail.ExtraName] }, Token);

            Assert.Equal([nodes[0]], read.Entities.Select(static node => node.Id));
            JsonElement trail = read.Extras![AssignmentTrail.ExtraName];
            JsonElement[] rows = [.. trail.GetProperty("rows").EnumerateArray()];
            Assert.Equal([open, closed], rows.Select(static row => row.GetProperty("id").GetInt32()));
            Assert.True(trail.GetProperty("hasMore").GetBoolean());
            Assert.Equal(["Open", "Handed"], rows.Select(static row => row.GetProperty("state").GetString()));
            Assert.Equal("Over to you", rows[0].GetProperty("comment").GetString());
            Assert.All(rows, static row => Assert.True(!row.TryGetProperty("captionJson", out JsonElement caption) || caption.ValueKind == JsonValueKind.Null));

            // --- The users of the rows the trail holds, and nobody else's ---
            JsonProperty users = Assert.Single(trail.GetProperty("related").EnumerateObject());
            Assert.Equal([caller, ada, ben], users.Value.EnumerateArray().Select(static user => user.GetProperty("id").GetInt32()).Order());

            // --- They stay with the trail: the read's own related entities name none of them ---
            int[] alsoRelated = [.. (read.Related?.Sets.Values ?? []).SelectMany(static set => set.Entities).OfType<User>().Select(static user => user.Id)];
            Assert.DoesNotContain(ada, alsoRelated);
            Assert.DoesNotContain(ben, alsoRelated);
        }

        [Fact]
        public async Task A_trail_within_its_length_has_no_more_and_a_target_never_assigned_has_an_empty_one()
        {
            (int caller, string subject) = await fixture.SeedMemberAsync("Short trail reader");
            int[] nodes = await fixture.SeedNodesAsync(2);
            await fixture.GrantAsync(caller, (NodeResource, AccessActions.Read, null));
            int only = await fixture.InsertAsync(caller, null, secondsAgo: 30, AssignmentState.Open, nodes[0]);

            await using AsyncServiceScope scope = await fixture.ScopeAsync(subject);
            EntityService<Node, int> service = scope.ServiceProvider.GetRequiredService<EntityService<Node, int>>();
            DetailsRequest request = new() { Include = [AssignmentTrail.ExtraName] };
            JsonElement assigned = (await service.GetByIdAsync(nodes[0], request, Token)).Extras![AssignmentTrail.ExtraName];
            JsonElement never = (await service.GetByIdAsync(nodes[1], request, Token)).Extras![AssignmentTrail.ExtraName];

            Assert.Equal([only], assigned.GetProperty("rows").EnumerateArray().Select(static row => row.GetProperty("id").GetInt32()));
            Assert.False(assigned.GetProperty("hasMore").GetBoolean());
            Assert.Empty(never.GetProperty("rows").EnumerateArray());
            Assert.False(never.GetProperty("hasMore").GetBoolean());
        }

        /// <summary>
        ///     The summary statement as a caller's batch sends it, on a connection of the test's own,
        ///     preceded by the declaration of the caller's id that the connect prologue makes.
        /// </summary>
        /// <param name="connection">The connection.</param>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="userId">The caller's id.</param>
        /// <returns>The command.</returns>
        private async Task<SqlCommand> SummaryCommandAsync(SqlConnection connection, string subject, int userId)
        {
            await using AsyncServiceScope scope = await fixture.ScopeAsync(subject);
            var batch = (DataBatch)scope.ServiceProvider.GetRequiredService<ITenantDatabase>().CreateBatch(BatchPurpose.Read);
            _ = AssignmentReadStatements.Summary(batch, countCap: 100, latestCount: LatestCount, out _);
            BatchStatement statement = Assert.Single(batch.Statements, static statement => statement.Text.Contains("[AssignmentsSeenAt]", StringComparison.Ordinal));
            SqlCommand command = new(Invariant($"DECLARE {ReservedSqlNames.UserId} int = {userId};\n") + statement.Text, connection);
            foreach (BatchParameter parameter in statement.Parameters)
            {
                _ = command.Parameters.Add(parameter.Create());
            }

            return command;
        }

        /// <summary>Formats text in the invariant culture.</summary>
        /// <param name="text">The text.</param>
        /// <returns>The formatted text.</returns>
        private static string Invariant(FormattableString text)
        {
            return text.ToString(CultureInfo.InvariantCulture);
        }
    }
}
