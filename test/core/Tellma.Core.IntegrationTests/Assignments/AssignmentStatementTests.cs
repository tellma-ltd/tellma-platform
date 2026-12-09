// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using System.Globalization;
using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Realtime;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Assignments;
using Tellma.Core.Crud;
using Tellma.Core.Data;
using Tellma.Testing.Entities;
using static Tellma.Core.IntegrationTests.Assignments.AssignmentsDatabase;

namespace Tellma.Core.IntegrationTests.Assignments
{
    /// <summary>
    ///     The assignment writer's statements against a fixture database: one call's rows take one
    ///     contiguous id range in request order; a second assign hands the open row on, closed by the
    ///     new assigner, and flags a return to the previous assigner; an assignee who is not an active
    ///     individual rolls the batch back; the closes leave every row that is not open alone; two
    ///     first assigns of one target race on the open-target index, which the persist pipeline
    ///     reports as concurrent; and the delete of targets removes their rows in every state and
    ///     announces only the parties of those that were open. Every batch's writes are audited
    ///     against change tracking.
    /// </summary>
    /// <param name="fixture">The class's database, reset before each test.</param>
    [Trait("Category", "Integration")]
    public sealed class AssignmentStatementTests(AssignmentsDatabase fixture) : IClassFixture<AssignmentsDatabase>, IAsyncLifetime
    {
        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        /// <inheritdoc />
        public async ValueTask InitializeAsync()
        {
            await fixture.ResetAsync();
        }

        /// <inheritdoc />
        public ValueTask DisposeAsync()
        {
            return ValueTask.CompletedTask;
        }

        // --- The assign ---

        [Fact]
        public async Task One_calls_rows_take_one_contiguous_range_in_request_order_with_every_column_as_requested()
        {
            await AssignAsync(
                null,
                new AssignmentRequest(NodeResource, 30, 103, "First", new AssignmentCaption(Code: "N-30"), AssignedById: 101),
                new AssignmentRequest(NodeResource, 10, 102),
                new AssignmentRequest(NodeResource, 20, 104));

            // --- One row per request, the ids contiguous in request order ---
            IReadOnlyList<Row> rows = await RowsAsync();
            Assert.Equal([30L, 10L, 20L], rows.Select(static row => row.TargetId));
            Assert.Equal(Enumerable.Range(rows[0].Id, 3), rows.Select(static row => row.Id));

            // --- The columns: open, by the named assigner or none in a system scope, at one time ---
            Assert.All(rows, static row => Assert.Equal((NodeResource, "Open", false, null, null), (row.Resource, row.State, row.IsReturn, row.ClosedAt, row.ClosedById)));
            Assert.Equal([103, 102, 104], rows.Select(static row => row.AssigneeId));
            Assert.Equal([101, null, null], rows.Select(static row => row.AssignedById));
            Assert.Equal(("First", /*lang=json,strict*/ """{"code":"N-30"}"""), (rows[0].Comment, rows[0].CaptionJson));
            Assert.Equal((null, null), (rows[1].Comment, rows[1].CaptionJson));
            Assert.Single(rows.Select(static row => row.AssignedAt).Distinct());

            // --- One event to every party ---
            Assert.Equal([101, 102, 103, 104], Assert.Single(Changes()).UserIds);
        }

        [Fact]
        public async Task A_second_assign_hands_the_open_row_on_closed_by_the_new_assigner_at_the_new_rows_time()
        {
            await AssignAsync(101, new AssignmentRequest(NodeResource, 10, 102));
            fixture.Events.Clear();

            await AssignAsync(104, new AssignmentRequest(NodeResource, 10, 103));

            IReadOnlyList<Row> rows = await RowsAsync();
            Assert.Equal(2, rows.Count);
            Assert.Equal(("Handed", 102, 101, 104), (rows[0].State, rows[0].AssigneeId, rows[0].AssignedById, rows[0].ClosedById));
            Assert.Equal(rows[1].AssignedAt, rows[0].ClosedAt);
            Assert.Equal(("Open", 103, 104, false), (rows[1].State, rows[1].AssigneeId, rows[1].AssignedById, rows[1].IsReturn));

            // The new assignee and assigner, and the old ones, whose lists changed.
            Assert.Equal([101, 102, 103, 104], Assert.Single(Changes()).UserIds);
        }

        [Fact]
        public async Task A_hand_off_back_to_the_previous_assigner_is_a_return_and_one_onwards_is_not()
        {
            await AssignAsync(101, new AssignmentRequest(NodeResource, 10, 102));
            await AssignAsync(102, new AssignmentRequest(NodeResource, 10, 101));
            await AssignAsync(101, new AssignmentRequest(NodeResource, 10, 103));

            IReadOnlyList<Row> rows = await RowsAsync();
            Assert.Equal([false, true, false], rows.Select(static row => row.IsReturn));
            Assert.Equal(["Handed", "Handed", "Open"], rows.Select(static row => row.State));
        }

        [Theory]
        [InlineData(InactiveUserId)]
        [InlineData(ServiceUserId)]
        [InlineData(UnknownUserId)]
        public async Task An_assignee_who_is_not_an_active_individual_rolls_the_batch_back(int assigneeId)
        {
            await AssignAsync(101, new AssignmentRequest(NodeResource, 10, 102));
            fixture.Events.Clear();

            BatchAssertionFailedException exception = await Assert.ThrowsAsync<BatchAssertionFailedException>(
                () => AssignAsync(101, new AssignmentRequest(NodeResource, 20, 103), new AssignmentRequest(NodeResource, 10, assigneeId)));

            // Nothing written, the open row not handed on, and no one told.
            Assert.Equal((TellmaSqlErrors.Invariant, AssignmentsValidationCodes.AssigneeInvalid), (exception.Number, exception.Code));
            Row row = Assert.Single(await RowsAsync());
            Assert.Equal(("Open", 102), (row.State, row.AssigneeId));
            Assert.Empty(Changes());
        }

        // --- The closes ---

        [Fact]
        public async Task A_close_ends_the_open_rows_alone_by_the_scopes_user_and_running_it_again_changes_nothing()
        {
            await AssignAsync(101, new AssignmentRequest(NodeResource, 10, 102), new AssignmentRequest(NodeResource, 20, 103));
            await AssignAsync(101, new AssignmentRequest(NodeResource, 20, 104));
            fixture.Events.Clear();

            // --- Complete 10 and 20, and 30, which has no row ---
            await CloseAsync(102, AssignmentState.Completed, 10, 20, 30);
            IReadOnlyList<Row> completed = await RowsAsync();
            Assert.Equal(
                [("Completed", 102), ("Handed", 101), ("Completed", 102)],
                completed.Select(static row => (row.State, row.ClosedById)));
            Assert.Equal([101, 102, 104], Assert.Single(Changes()).UserIds);

            // --- Again, and a withdrawal of the closed rows: nothing changes, no one is told ---
            fixture.Events.Clear();
            await CloseAsync(103, AssignmentState.Completed, 10, 20);
            await CloseAsync(103, AssignmentState.Withdrawn, 10, 20);
            Assert.Equal(completed, await RowsAsync());
            Assert.Empty(Changes());
        }

        [Fact]
        public async Task A_withdrawal_in_a_system_scope_is_closed_by_no_user()
        {
            await AssignAsync(101, new AssignmentRequest(NodeResource, 10, 102));

            await CloseAsync(null, AssignmentState.Withdrawn, 10);

            Row row = Assert.Single(await RowsAsync());
            Assert.Equal(("Withdrawn", null), (row.State, row.ClosedById));
            Assert.NotNull(row.ClosedAt);
        }

        // --- The race ---

        [Fact]
        public async Task Two_first_assigns_of_one_target_race_on_the_open_target_index_which_the_pipeline_reports_as_concurrent()
        {
            // --- The first transaction holds the id sequence, so the second assign stops between its
            // hand-off, which finds no open row, and its insert; an open row's own lock would instead
            // make the hand-off wait for it and hand it on ---
            await using SqlConnection first = new(fixture.ConnectionString);
            await first.OpenAsync(Token);
            await using SqlTransaction transaction = first.BeginTransaction();
            int session = await ScalarAsync<short>(first, transaction, "SELECT @@SPID;");
            await ExecuteAsync(first, transaction, $"ALTER SEQUENCE [{AssignmentStatements.AssignmentsSequence.Replace(".", "].[", StringComparison.Ordinal)}] INCREMENT BY 1;");
            Task second = AssignAsync(102, new AssignmentRequest(NodeResource, 10, 103));
            await BlockedAsync(session);

            // --- The first opens the target's row and commits; the second's insert then meets it ---
            await ExecuteAsync(
                first,
                transaction,
                $"INSERT INTO [core].[Assignments] ([Id], [Resource], [TargetId], [State], [AssigneeId], [AssignedAt]) VALUES (900001, '{NodeResource}', 10, 'Open', 101, SYSDATETIMEOFFSET());");
            await transaction.CommitAsync(Token);

            UniqueConstraintViolationException unique = await Assert.ThrowsAsync<UniqueConstraintViolationException>(() => second);
            Assert.Equal("UX_Assignments_OpenTarget", unique.IndexName);
            Assert.Equal([900001], (await RowsAsync()).Select(static row => row.Id));

            // --- The persist pipeline's translation: the concurrent error at the root ---
            IEntityMetadataProvider metadata = fixture.Tenant.Services.GetRequiredService<IEntityMetadataProvider>();
            Exception? translated = PersistFailures.Translate(
                unique,
                new PersistFailureContext(NodeResource, "assign", metadata.Get(typeof(Node)), [], 0),
                fixture.Tenant.Services.GetRequiredService<CrudMetrics>());
            ValidationError error = Assert.Single(Assert.IsType<ValidationException>(translated).Errors);
            Assert.Equal((ValidationPath.Root, AssignmentsValidationCodes.Concurrent), (error.Path, error.Code));
        }

        // --- The delete of targets ---

        [Fact]
        public async Task The_delete_of_targets_removes_their_rows_in_every_state_and_announces_only_the_open_rows_parties()
        {
            // --- Target 10: handed, then open; 20: completed; 30: withdrawn; 40, kept: open ---
            await AssignAsync(101, new AssignmentRequest(NodeResource, 10, 102), new AssignmentRequest(NodeResource, 20, 103), new AssignmentRequest(NodeResource, 30, 103));
            await AssignAsync(102, new AssignmentRequest(NodeResource, 10, 104), new AssignmentRequest(NodeResource, 40, 101));
            await CloseAsync(103, AssignmentState.Completed, 20);
            await CloseAsync(103, AssignmentState.Withdrawn, 30);
            fixture.Events.Clear();

            await using (AsyncServiceScope scope = fixture.CreateScope())
            {
                IDataBatch batch = scope.ServiceProvider.GetRequiredService<ITenantDatabase>().CreateBatch(BatchPurpose.Persist);
                SqlIdentifier targets = batch.DeclareIdTable();
                _ = batch.Sql($"INSERT INTO {targets} ([Id]) VALUES (10), (20), (30);", null);
                ((AssignmentsWriter)scope.ServiceProvider.GetRequiredService<IAssignments>()).DeleteTargets(batch, NodeResource, targets);
                _ = await batch.ExecuteAsync(Token);
            }

            // Target 10's open row was 104's, by 102; the closed rows' parties hear nothing.
            Assert.Equal([40L], (await RowsAsync()).Select(static row => row.TargetId));
            Assert.Equal([102, 104], Assert.Single(Changes()).UserIds);
        }

        // --- Helpers ---

        /// <summary>Assigns in a batch of its own.</summary>
        /// <param name="userId">The scope's user; null for the platform's own principal.</param>
        /// <param name="requests">The requests.</param>
        /// <returns>A task that completes once the batch committed.</returns>
        private async Task AssignAsync(int? userId, params AssignmentRequest[] requests)
        {
            await using AsyncServiceScope scope = fixture.CreateScope(userId);
            await scope.ServiceProvider.GetRequiredService<IAssignments>().AssignAsync(requests, Token);
        }

        /// <summary>Completes or withdraws the fixture nodes' assignments in a batch of its own.</summary>
        /// <param name="userId">The scope's user; null for the platform's own principal.</param>
        /// <param name="state">The closed state.</param>
        /// <param name="targetIds">The nodes' ids.</param>
        /// <returns>A task that completes once the batch committed.</returns>
        private async Task CloseAsync(int? userId, AssignmentState state, params long[] targetIds)
        {
            await using AsyncServiceScope scope = fixture.CreateScope(userId);
            IAssignments assignments = scope.ServiceProvider.GetRequiredService<IAssignments>();
            await (state == AssignmentState.Completed
                ? assignments.CompleteAsync(NodeResource, targetIds, Token)
                : assignments.WithdrawAsync(NodeResource, targetIds, Token));
        }

        /// <summary>The <c>assignments.changed</c> events since the last reset or clear.</summary>
        /// <returns>The events, in order.</returns>
        private IReadOnlyList<ClientEvent> Changes()
        {
            return [.. fixture.Events.Published.Where(static published => published.Name == AssignmentsWriter.ChangedEvent)];
        }

        /// <summary>Waits until a request waits on a session's locks.</summary>
        /// <param name="session">The blocking session.</param>
        /// <returns>A task that completes once a request is blocked by it.</returns>
        private async Task BlockedAsync(int session)
        {
            string query = string.Create(CultureInfo.InvariantCulture, $"SELECT COUNT(*) FROM sys.dm_exec_requests WHERE [blocking_session_id] = {session};");
            for (int attempt = 0; attempt < 300; attempt++)
            {
                if (await SqlServerFixture.ScalarAsync<int>(fixture.ConnectionString, query) > 0)
                {
                    return;
                }

                await Task.Delay(100, Token);
            }

            Assert.Fail("The second assign never waited on the first transaction.");
        }

        /// <summary>Runs a scalar query on a connection inside its transaction.</summary>
        /// <typeparam name="T">The scalar's type.</typeparam>
        /// <param name="connection">The connection.</param>
        /// <param name="transaction">The transaction.</param>
        /// <param name="sql">The query.</param>
        /// <returns>The scalar.</returns>
        private static async Task<T> ScalarAsync<T>(SqlConnection connection, SqlTransaction transaction, string sql)
        {
            await using SqlCommand command = connection.CreateCommand();
            command.Transaction = transaction;
            command.CommandText = sql;
            return (T)await command.ExecuteScalarAsync(Token);
        }

        /// <summary>Runs a statement on a connection inside its transaction.</summary>
        /// <param name="connection">The connection.</param>
        /// <param name="transaction">The transaction.</param>
        /// <param name="sql">The statement.</param>
        /// <returns>A task that completes when the statement ran.</returns>
        private static async Task ExecuteAsync(SqlConnection connection, SqlTransaction transaction, string sql)
        {
            await using SqlCommand command = connection.CreateCommand();
            command.Transaction = transaction;
            command.CommandText = sql;
            _ = await command.ExecuteNonQueryAsync(Token);
        }

        /// <summary>Every assignment row, in id order.</summary>
        /// <returns>The rows.</returns>
        private async Task<IReadOnlyList<Row>> RowsAsync()
        {
            List<Row> rows = [];
            await using SqlConnection connection = new(fixture.ConnectionString);
            await connection.OpenAsync(Token);
            await using SqlCommand command = connection.CreateCommand();
            command.CommandText = "SELECT [Id], [Resource], [TargetId], [State], [AssigneeId], [AssignedById], [AssignedAt], [IsReturn], [Comment], [CaptionJson], [ClosedAt], [ClosedById] FROM [core].[Assignments] ORDER BY [Id];";
            await using SqlDataReader reader = await command.ExecuteReaderAsync(Token);
            while (await reader.ReadAsync(Token))
            {
                rows.Add(new Row(
                    reader.GetInt32(0),
                    reader.GetString(1),
                    reader.GetInt64(2),
                    reader.GetString(3),
                    reader.GetInt32(4),
                    reader.IsDBNull(5) ? null : reader.GetInt32(5),
                    reader.GetDateTimeOffset(6),
                    reader.GetBoolean(7),
                    reader.IsDBNull(8) ? null : reader.GetString(8),
                    reader.IsDBNull(9) ? null : reader.GetString(9),
                    reader.IsDBNull(10) ? null : reader.GetDateTimeOffset(10),
                    reader.IsDBNull(11) ? null : reader.GetInt32(11)));
            }

            return rows;
        }

        /// <summary>An assignment row as stored.</summary>
        /// <param name="Id">The row's id.</param>
        /// <param name="Resource">The target's entity name.</param>
        /// <param name="TargetId">The target's id.</param>
        /// <param name="State">The state's name.</param>
        /// <param name="AssigneeId">The assignee.</param>
        /// <param name="AssignedById">The assigner; null for the system.</param>
        /// <param name="AssignedAt">When the row was written.</param>
        /// <param name="IsReturn">Whether the row went back to the previous row's assigner.</param>
        /// <param name="Comment">The comment.</param>
        /// <param name="CaptionJson">The caption.</param>
        /// <param name="ClosedAt">When the row closed.</param>
        /// <param name="ClosedById">Who closed it; null for the system.</param>
        private sealed record Row(
            int Id,
            string Resource,
            long TargetId,
            string State,
            int AssigneeId,
            int? AssignedById,
            DateTimeOffset AssignedAt,
            bool IsReturn,
            string? Comment,
            string? CaptionJson,
            DateTimeOffset? ClosedAt,
            int? ClosedById);
    }
}
