// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient.Server;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.Metrics.Testing;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Testing;
using Microsoft.Extensions.Options;
using System.Data;
using System.Diagnostics.Metrics;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Realtime;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Assignments;
using Tellma.Core.Calendars;
using Tellma.Core.Data.Batches;
using Tellma.Core.Queryex;
using Tellma.Core.Tests.Data.Batches;
using static Tellma.Core.Tests.Notifications.NotificationTestModel;

namespace Tellma.Core.Tests.Assignments
{
    /// <summary>
    ///     The assignment writer with no database: the statements it appends and their golden text,
    ///     the rows and parameters they bind, every programming error it refuses before appending
    ///     anything, the batches it refuses, the batch's one commit callback fed the result sets a
    ///     round trip would return, and its announcement of a commit only the probe proved.
    /// </summary>
    public sealed class AssignmentsWriterTests : IDisposable
    {
        /// <summary>The scope's user in a user scope.</summary>
        private const int UserId = 7;

        /// <summary>The golden assign statement at ordinal 0.</summary>
        private const string AssignText =
            """
            DECLARE @tb0_now datetimeoffset(3) = SYSUTCDATETIME();
            IF EXISTS (SELECT 1 FROM @tb0_t0 AS [r] LEFT JOIN [core].[Users] AS [u] ON [u].[Id] = [r].[AssigneeId]
                       WHERE [u].[Id] IS NULL OR [u].[IsActive] = 0 OR [u].[Kind] <> 'Individual')
                THROW 50422, N'Assignments.AssigneeInvalid', 1;
            DECLARE @tb0_closed TABLE ([Resource] varchar(128) NOT NULL, [TargetId] bigint NOT NULL, [AssigneeId] int NOT NULL,
                [AssignedById] int NULL, PRIMARY KEY ([Resource], [TargetId]));
            UPDATE [a] SET [State] = 'Handed', [ClosedAt] = @tb0_now, [ClosedById] = [r].[AssignedById]
            OUTPUT [deleted].[Resource], [deleted].[TargetId], [deleted].[AssigneeId], [deleted].[AssignedById] INTO @tb0_closed
            FROM [core].[Assignments] AS [a]
            INNER JOIN @tb0_t0 AS [r] ON [r].[Resource] = [a].[Resource] AND [r].[TargetId] = [a].[TargetId]
            WHERE [a].[State] = 'Open';
            DECLARE @tb0_first sql_variant, @tb0_n int = (SELECT COUNT(*) FROM @tb0_t0);
            EXEC sys.sp_sequence_get_range @sequence_name = N'core.sq_Assignments', @range_size = @tb0_n, @range_first_value = @tb0_first OUTPUT;
            INSERT INTO [core].[Assignments] ([Id], [Resource], [TargetId], [State], [AssigneeId], [AssignedById], [AssignedAt], [IsReturn], [Comment], [CaptionJson])
            SELECT CAST(@tb0_first AS int) + [r].[Ordinal], [r].[Resource], [r].[TargetId], 'Open', [r].[AssigneeId], [r].[AssignedById], @tb0_now,
                CASE WHEN [c].[AssignedById] = [r].[AssigneeId] THEN 1 ELSE 0 END, [r].[Comment], [r].[CaptionJson]
            FROM @tb0_t0 AS [r]
            LEFT JOIN @tb0_closed AS [c] ON [c].[Resource] = [r].[Resource] AND [c].[TargetId] = [r].[TargetId];
            SELECT [AssigneeId] AS [UserId] FROM @tb0_t0
            UNION SELECT [AssignedById] FROM @tb0_t0 WHERE [AssignedById] IS NOT NULL
            UNION SELECT [AssigneeId] FROM @tb0_closed
            UNION SELECT [AssignedById] FROM @tb0_closed WHERE [AssignedById] IS NOT NULL;
            SELECT [r].[Resource], COUNT(*) AS [Written], COUNT([c].[TargetId]) AS [Handed]
            FROM @tb0_t0 AS [r] LEFT JOIN @tb0_closed AS [c] ON [c].[Resource] = [r].[Resource] AND [c].[TargetId] = [r].[TargetId]
            GROUP BY [r].[Resource] ORDER BY [r].[Resource];
            """;

        /// <summary>The golden complete or withdraw statement at ordinal 0.</summary>
        private const string CloseText =
            """
            DECLARE @tb0_users TABLE ([AssigneeId] int NOT NULL, [AssignedById] int NULL);
            UPDATE [a] SET [State] = @tb0_p1, [ClosedAt] = SYSUTCDATETIME(), [ClosedById] = @tb0_p2
            OUTPUT [deleted].[AssigneeId], [deleted].[AssignedById] INTO @tb0_users
            FROM [core].[Assignments] AS [a] INNER JOIN @tb0_t0 AS [t] ON [t].[Id] = [a].[TargetId]
            WHERE [a].[Resource] = @tb0_p0 AND [a].[State] = 'Open';
            SELECT [AssigneeId] AS [UserId] FROM @tb0_users UNION SELECT [AssignedById] FROM @tb0_users WHERE [AssignedById] IS NOT NULL;
            SELECT @tb0_p0 AS [Resource], COUNT(*) AS [Written], 0 AS [Handed] FROM @tb0_users;
            """;

        /// <summary>The assignment model's composition.</summary>
        private readonly BatchHarness _harness = new(compose: AssignmentTestModel.Compose);

        /// <summary>The meter factory and the logs, Debug included.</summary>
        private readonly ServiceProvider _services = new ServiceCollection()
            .AddMetrics()
            .AddLogging(static logging => logging.SetMinimumLevel(LogLevel.Trace))
            .AddFakeLogging()
            .BuildServiceProvider();

        /// <summary>The events the writers publish.</summary>
        private readonly RecordingPublisher _publisher = new();

        /// <summary>A user scope's context.</summary>
        private static RequestContext UserScope { get; } = RequestContext.Tenantless(new GregorianCalendarSystem(), DateTimeOffset.UnixEpoch) with
        {
            Kind = PrincipalKind.User,
            UserId = UserId,
        };

        /// <summary>A system scope's context.</summary>
        private static RequestContext SystemScope { get; } = RequestContext.Tenantless(new GregorianCalendarSystem(), DateTimeOffset.UnixEpoch) with
        {
            Kind = PrincipalKind.System,
        };

        /// <summary>The limits the tests run under: small, so the caps are cheap to reach.</summary>
        private static AssignmentsOptions Limits { get; } = new() { MaxRequestsPerCall = 3, MaxCommentChars = 10, MaxCaptionChars = 40 };

        /// <inheritdoc />
        public void Dispose()
        {
            _harness.Dispose();
            _services.Dispose();
        }

        // --- The statements and what they bind ---

        [Fact]
        public void An_assign_call_appends_one_statement_that_writes_the_assignment_table()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);

            Writer().Assign(batch, [Task(41, 5), Task(42, 6)]);

            BatchStatement statement = Assert.Single(batch.Statements);
            Assert.Equal(AssignText, statement.Text, ignoreLineEndingDifferences: true);
            Assert.Equal([new TableName("core", "Assignments")], statement.Writes);
            Assert.False(statement.MayRunTwice);
            Assert.NotNull(statement.Reader);
        }

        [Fact]
        public void The_requests_bind_as_rows_numbered_in_request_order()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);

            Writer().Assign(batch,
            [
                Task(41, 5, comment: "Please"),
                new AssignmentRequest(AssignmentTestModel.TicketResource, 9_000_000_000, 6, Caption: new AssignmentCaption(Code: "T-9"), AssignedById: 12),
            ]);

            List<IReadOnlyDictionary<string, object?>> rows = Rows(Assert.Single(batch.Statements), "@tb0_t0");
            Assert.Equal(
                [
                    (0, AssignmentTestModel.TaskResource, 41L, 5, UserId, "Please", null),
                    (1, AssignmentTestModel.TicketResource, 9_000_000_000L, 6, 12, null, /*lang=json,strict*/ """{"code":"T-9"}"""),
                ],
                rows.Select(static row => (
                    (int)row["Ordinal"]!,
                    (string)row["Resource"]!,
                    (long)row["TargetId"]!,
                    (int)row["AssigneeId"]!,
                    (int?)row["AssignedById"],
                    (string?)row["Comment"],
                    (string?)row["CaptionJson"])));
        }

        [Fact]
        public void A_complete_call_appends_one_idempotent_close_with_its_scalars()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);

            Writer().Complete(batch, AssignmentTestModel.TaskResource, [41, 42]);

            BatchStatement statement = Assert.Single(batch.Statements);
            Assert.Equal(CloseText, statement.Text, ignoreLineEndingDifferences: true);
            Assert.Equal([new TableName("core", "Assignments")], statement.Writes);
            Assert.True(statement.MayRunTwice);
            Assert.Equal(
                [
                    ("@tb0_p0", SqlDbType.VarChar, (object?)AssignmentTestModel.TaskResource, 128),
                    ("@tb0_p1", SqlDbType.VarChar, "Completed", 9),
                    ("@tb0_p2", SqlDbType.Int, UserId, null),
                ],
                statement.Parameters.OfType<ScalarParameter>().Select(static scalar => (scalar.Name, scalar.Type, scalar.Value, (int?)scalar.Size)));
            Assert.Equal([41L, 42L], Rows(statement, "@tb0_t0").Select(static row => (long)row["Id"]!));
        }

        [Fact]
        public void A_withdraw_call_closes_as_withdrawn()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);

            Writer().Withdraw(batch, AssignmentTestModel.TaskResource, [41]);

            Assert.Equal("Withdrawn", Scalar(Assert.Single(batch.Statements), 1));
        }

        [Fact]
        public void The_actor_defaults_to_the_scopes_user_and_to_none_in_a_system_scope_and_the_system_user_stores_none()
        {
            DataBatch user = _harness.Batch(BatchPurpose.Persist);
            DataBatch system = _harness.Batch(BatchPurpose.Persist);

            foreach ((DataBatch batch, RequestContext scope) in new[] { (user, UserScope), (system, SystemScope) })
            {
                AssignmentsWriter writer = Writer(scope);
                writer.Assign(batch, [Task(41, 5), Task(42, 5) with { AssignedById = 12 }, Task(43, 5) with { AssignedById = WellKnownIds.SystemUserId }]);
                writer.Complete(batch, AssignmentTestModel.TaskResource, [41]);
            }

            Assert.Equal([UserId, 12, null], Rows(user.Statements[0], "@tb0_t0").Select(static row => (int?)row["AssignedById"]));
            Assert.Equal([null, 12, null], Rows(system.Statements[0], "@tb0_t0").Select(static row => (int?)row["AssignedById"]));
            Assert.Equal(UserId, Scalar(user.Statements[1], 2));
            Assert.Null(Scalar(system.Statements[1], 2));
        }

        [Fact]
        public void A_caption_serialises_under_the_platforms_rules_and_an_empty_one_stores_none()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);

            Writer().Assign(batch,
            [
                Task(41, 5) with { Caption = new AssignmentCaption(Amount: 12.5m, Currency: "USD") },
                Task(42, 5) with { Caption = new AssignmentCaption() },
            ]);

            Assert.Equal(
                [/*lang=json,strict*/ """{"amount":"12.5","currency":"USD"}""", null],
                Rows(Assert.Single(batch.Statements), "@tb0_t0").Select(static row => (string?)row["CaptionJson"]));
        }

        [Fact]
        public void A_caption_detail_holding_localized_text_stores_its_three_slots_with_an_empty_one_as_null()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);

            // The client renders the detail in the reader's content language, so the stored form is
            // the three slots in order, a missing one null; the default limits admit it.
            Writer(options: new AssignmentsOptions()).Assign(batch,
            [
                Task(41, 5) with { Caption = new AssignmentCaption(Code: "SI-7", Detail: new { customer = new LocalizedText("Acme Trading", "أكمي للتجارة") }) },
            ]);

            Assert.Equal(
                /*lang=json,strict*/ """{"code":"SI-7","detail":{"customer":["Acme Trading","أكمي للتجارة",null]}}""",
                (string?)Assert.Single(Rows(Assert.Single(batch.Statements), "@tb0_t0"))["CaptionJson"]);
        }

        [Fact]
        public void An_empty_call_appends_nothing()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);
            AssignmentsWriter writer = Writer();

            writer.Assign(batch, []);
            writer.Complete(batch, AssignmentTestModel.TaskResource, []);
            writer.Withdraw(batch, AssignmentTestModel.TaskResource, []);

            Assert.Empty(batch.Statements);
            Assert.Empty(batch.CommittedCallbacks);
        }

        [Fact]
        public void A_call_on_a_recording_view_is_checked_at_once_and_appended_on_every_replay()
        {
            var recording = RecordingBatch.Deferred();
            AssignmentsWriter writer = Writer();

            writer.Assign(recording, [Task(41, 5)]);
            _ = Assert.Throws<InvalidOperationException>(() => writer.Assign(recording, [Task(-1, 5)]));
            Assert.Equal(1, recording.Recorded);

            // --- Each replay appends the statement, and registers that batch's callback ---
            DataBatch first = _harness.Batch(BatchPurpose.Persist);
            DataBatch second = _harness.Batch(BatchPurpose.Persist);
            recording.Replay(first);
            recording.Replay(second);
            Assert.Equal(AssignText, Assert.Single(first.Statements).Text, ignoreLineEndingDifferences: true);
            Assert.Equal(AssignText, Assert.Single(second.Statements).Text, ignoreLineEndingDifferences: true);
            _ = Assert.Single(first.CommittedCallbacks, static callback => callback.Target is not RecordingBatch);
            _ = Assert.Single(second.CommittedCallbacks, static callback => callback.Target is not RecordingBatch);
        }

        // --- The programming errors ---

        [Fact]
        public void A_null_request_is_refused()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);

            ArgumentNullException exception = Assert.Throws<ArgumentNullException>(() => Writer().Assign(batch, [Task(41, 5), null!]));

            Assert.Contains("The assignment request at 1 is null.", exception.Message, StringComparison.Ordinal);
            Assert.Empty(batch.Statements);
        }

        [Fact]
        public void A_call_over_the_request_limit_is_refused()
        {
            AssertRefused([Task(1, 5), Task(2, 5), Task(3, 5), Task(4, 5)], "The assign call carries 4 requests; a call carries at most 3.");
        }

        [Fact]
        public void A_request_with_no_resource_is_refused()
        {
            AssertRefused([Task(41, 5) with { Resource = null! }], "The assignment request at 0 names no resource;");
        }

        [Fact]
        public void A_resource_that_is_no_stacks_is_refused()
        {
            AssertRefused([Task(41, 5) with { Resource = "asg.Missing" }], "names 'asg.Missing', which is no stack's resource;");
        }

        [Fact]
        public void A_resource_whose_entity_is_not_assignable_is_refused()
        {
            AssertRefused([Task(41, 5) with { Resource = AssignmentTestModel.NoteResource }], "whose entity AsNote is not marked [Assignable]");
        }

        [Fact]
        public void A_target_id_that_is_not_positive_is_refused()
        {
            AssertRefused([Task(0, 5)], "names a target id that is not positive.");
        }

        [Fact]
        public void A_target_requested_twice_in_one_call_is_refused()
        {
            AssertRefused([Task(41, 5), Task(41, 6)], "The assignment of 'asg.AsTask' 41 is requested twice in one call;");
        }

        [Fact]
        public void An_assignee_that_is_not_positive_is_refused()
        {
            AssertRefused([Task(41, 0)], "names the assignee 0; a user id is positive.");
        }

        [Fact]
        public void A_named_assigner_that_is_not_positive_is_refused()
        {
            AssertRefused([Task(41, 5) with { AssignedById = -3 }], "names the assigner -3; a user id is positive");
        }

        [Fact]
        public void A_comment_over_its_limit_is_refused()
        {
            AssertRefused([Task(41, 5, comment: new string('x', 11))], "has a comment of 11 characters; a comment takes at most 10.");
        }

        [Fact]
        public void A_caption_over_its_limit_once_serialised_is_refused()
        {
            AssertRefused(
                [Task(41, 5) with { Caption = new AssignmentCaption(Code: new string('x', 30)) }],
                "has a caption of 41 characters once serialised; a caption takes at most 40.");
        }

        [Fact]
        public void A_close_naming_a_target_id_that_is_not_positive_or_twice_or_too_many_is_refused()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);
            AssignmentsWriter writer = Writer();

            Assert.Contains("names the target id 0; a target id is positive.", Assert.Throws<InvalidOperationException>(() => writer.Complete(batch, AssignmentTestModel.TaskResource, [41, 0])).Message, StringComparison.Ordinal);
            Assert.Contains("names the target 41 twice;", Assert.Throws<InvalidOperationException>(() => writer.Withdraw(batch, AssignmentTestModel.TaskResource, [41, 41])).Message, StringComparison.Ordinal);
            Assert.Contains("carries 4 target ids; a call carries at most 3.", Assert.Throws<InvalidOperationException>(() => writer.Complete(batch, AssignmentTestModel.TaskResource, [1, 2, 3, 4])).Message, StringComparison.Ordinal);
            Assert.Contains("is not marked [Assignable]", Assert.Throws<InvalidOperationException>(() => writer.Complete(batch, AssignmentTestModel.NoteResource, [41])).Message, StringComparison.Ordinal);
            Assert.Empty(batch.Statements);
            Assert.Empty(batch.CommittedCallbacks);
        }

        [Fact]
        public void A_batch_that_does_not_write_is_refused()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Read);

            ArgumentException exception = Assert.Throws<ArgumentException>(() => Writer().Assign(batch, [Task(41, 5)]));

            Assert.Contains("A Read batch does not write;", exception.Message, StringComparison.Ordinal);
            Assert.Empty(batch.Statements);
        }

        [Fact]
        public void A_batch_whose_statements_autocommit_is_refused()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);
            batch.TransactionMode = TransactionMode.None;

            ArgumentException exception = Assert.Throws<ArgumentException>(() => Writer().Complete(batch, AssignmentTestModel.TaskResource, [41]));

            Assert.Contains("The batch runs in None mode", exception.Message, StringComparison.Ordinal);
            Assert.Empty(batch.Statements);
        }

        [Fact]
        public async Task A_batch_that_already_executed_is_refused()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);
            _ = await BatchHarness.SealAsync(batch);

            InvalidOperationException exception = Assert.Throws<InvalidOperationException>(() => Writer().Assign(batch, [Task(41, 5)]));

            Assert.Contains("The batch already executed", exception.Message, StringComparison.Ordinal);
        }

        // --- The commit callback and the announcement ---

        [Fact]
        public async Task Every_call_on_a_batch_joins_its_one_callback_which_announces_the_union_of_the_parties()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);
            AssignmentsWriter writer = Writer();
            writer.Assign(batch, [Task(41, 5)]);
            writer.Complete(batch, AssignmentTestModel.TaskResource, [42]);
            writer.Withdraw(batch, AssignmentTestModel.TicketResource, [43]);

            // --- One callback and one announcement for the batch, whatever the calls ---
            Assert.Single(batch.CommittedCallbacks);
            await ReadAsync(
                batch,
                Users(5, 7, 9),
                Counts((AssignmentTestModel.TaskResource, 1, 1)),
                Users(7, 8),
                Counts((AssignmentTestModel.TaskResource, 1, 0)),
                Users(),
                Counts((AssignmentTestModel.TicketResource, 0, 0)));
            Assert.Single(batch.CommittedCallbacks)(null!);

            ClientEvent published = Assert.Single(_publisher.Published);
            Assert.Equal("assignments.changed", published.Name);
            Assert.Null(published.Payload);
            Assert.Equal([5, 7, 8, 9], published.UserIds);
        }

        [Fact]
        public async Task A_batch_whose_calls_changed_no_assignment_announces_nothing()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);
            Writer().Complete(batch, AssignmentTestModel.TaskResource, [42]);

            await ReadAsync(batch, Users(), Counts((AssignmentTestModel.TaskResource, 0, 0)));
            Assert.Single(batch.CommittedCallbacks)(null!);

            Assert.Empty(_publisher.Published);
        }

        [Fact]
        public async Task A_batch_that_committed_on_a_re_run_after_an_attempt_of_unknown_outcome_announces_to_the_whole_tenant()
        {
            using MetricCollector<long> written = new(_services.GetRequiredService<IMeterFactory>(), AssignmentsTelemetryNames.MeterName, AssignmentsTelemetryNames.Written);
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);
            AssignmentsWriter writer = Writer();
            writer.Complete(batch, AssignmentTestModel.TaskResource, [42]);
            writer.DeleteTargets(batch, AssignmentTestModel.TaskResource, new SqlIdentifier("@deleted"));

            // --- The lost attempt closed and deleted the rows, so the re-run finds none and names no party ---
            await ReadAsync(batch, Users(), Counts((AssignmentTestModel.TaskResource, 0, 0)), Users(), Counts((AssignmentTestModel.TaskResource, 0, 0)));
            batch.ReportRanAfterUnknownOutcome();
            Assert.Single(batch.CommittedCallbacks)(null!);

            // --- The event reaches every user, and the counter records what the committed attempt reports ---
            ClientEvent published = Assert.Single(_publisher.Published);
            Assert.Equal("assignments.changed", published.Name);
            Assert.Empty(published.UserIds);
            Assert.All(written.GetMeasurementSnapshot(), static measurement => Assert.Equal(0L, measurement.Value));
        }

        [Fact]
        public void A_statement_that_never_completed_counts_nothing()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);
            Writer().Assign(batch, [Task(41, 5)]);

            Assert.Single(batch.CommittedCallbacks)(null!);

            Assert.Empty(_publisher.Published);
        }

        [Fact]
        public async Task After_a_proven_commit_the_event_reaches_the_whole_tenant()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);
            AssignmentsWriter writer = Writer();
            writer.Assign(batch, [Task(41, 5)]);
            writer.Complete(batch, AssignmentTestModel.TaskResource, [42]);

            // --- The batch is sent and its response lost: no outcome is read, the announcement runs once ---
            _ = await BatchHarness.SealAsync(batch);
            batch.RunProvenCommitCallbacks(static (_, failure) => Assert.Fail(failure.ToString()));

            ClientEvent published = Assert.Single(_publisher.Published);
            Assert.Equal("assignments.changed", published.Name);
            Assert.Empty(published.UserIds);
        }

        [Fact]
        public async Task The_counter_records_each_committed_statements_rows_by_operation_and_resource()
        {
            using MetricCollector<long> written = new(_services.GetRequiredService<IMeterFactory>(), AssignmentsTelemetryNames.MeterName, AssignmentsTelemetryNames.Written);
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);
            AssignmentsWriter writer = Writer();
            writer.Assign(batch, [Task(41, 5), Task(42, 5), new AssignmentRequest(AssignmentTestModel.TicketResource, 7, 5)]);
            writer.Complete(batch, AssignmentTestModel.TaskResource, [44, 45]);
            writer.Withdraw(batch, AssignmentTestModel.TaskResource, [46]);

            await ReadAsync(
                batch,
                Users(5),
                Counts((AssignmentTestModel.TaskResource, 2, 1), (AssignmentTestModel.TicketResource, 1, 1)),
                Users(5),
                Counts((AssignmentTestModel.TaskResource, 2, 0)),
                Users(),
                Counts((AssignmentTestModel.TaskResource, 0, 0)));
            Assert.Single(batch.CommittedCallbacks)(null!);

            // An assign's rows that replaced an open row are hand-offs; a count of zero records no point.
            Assert.Equal(
                [
                    (1L, "assign", AssignmentTestModel.TaskResource),
                    (1L, "hand-off", AssignmentTestModel.TaskResource),
                    (1L, "hand-off", AssignmentTestModel.TicketResource),
                    (2L, "complete", AssignmentTestModel.TaskResource),
                ],
                written.GetMeasurementSnapshot().Select(static point => (
                    point.Value,
                    point.Tags[AssignmentsTelemetryNames.OperationTag] as string,
                    point.Tags[AssignmentsTelemetryNames.ResourceTag] as string)));
        }

        [Fact]
        public async Task The_outcomes_are_logged_at_debug_level()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);
            Writer().Assign(batch, [Task(41, 5), Task(42, 6)]);

            await ReadAsync(batch, Users(5, 6, 7), Counts((AssignmentTestModel.TaskResource, 2, 1)));
            Assert.Single(batch.CommittedCallbacks)(null!);

            FakeLogRecord record = Assert.Single(Logs("AssignmentsWritten"));
            Assert.Equal(LogLevel.Debug, record.Level);
            Assert.Equal("The assign of asg.AsTask assignments wrote 2 rows and handed on 1.", record.Message);
        }

        [Fact]
        public async Task A_publish_that_fails_is_logged_and_never_thrown()
        {
            _publisher.Failure = new InvalidOperationException("The hub is down.");
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);
            Writer().Assign(batch, [Task(41, 5)]);
            await ReadAsync(batch, Users(5, 7), Counts((AssignmentTestModel.TaskResource, 1, 0)));

            Assert.Single(batch.CommittedCallbacks)(null!);

            FakeLogRecord failed = Assert.Single(Logs("AssignmentsEventFailed"));
            Assert.Equal(LogLevel.Warning, failed.Level);
            Assert.Equal("The hub is down.", failed.Exception?.Message);
        }

        // --- The calls of their own ---

        [Fact]
        public async Task A_call_of_its_own_that_appends_a_statement_sends_its_batch()
        {
            // The control for the empty forms below: the harness's connection refuses every send.
            HarnessDatabase database = new(_harness);
            AssignmentsWriter writer = Writer(database: database);
            CancellationToken token = TestContext.Current.CancellationToken;

            _ = await Assert.ThrowsAsync<BatchHarness.RefusedConnection.RefusedException>(() => writer.AssignAsync([Task(41, 5)], token));
            _ = await Assert.ThrowsAsync<BatchHarness.RefusedConnection.RefusedException>(() => writer.CompleteAsync(AssignmentTestModel.TaskResource, [41], token));
            _ = await Assert.ThrowsAsync<BatchHarness.RefusedConnection.RefusedException>(() => writer.WithdrawAsync(AssignmentTestModel.TaskResource, [41], token));
            Assert.All(database.Created, static batch => Assert.Equal(BatchPurpose.Persist, batch.Purpose));
        }

        [Fact]
        public async Task A_call_of_its_own_with_nothing_to_append_sends_nothing()
        {
            HarnessDatabase database = new(_harness);
            AssignmentsWriter writer = Writer(database: database);
            CancellationToken token = TestContext.Current.CancellationToken;

            await writer.AssignAsync([], token);
            await writer.CompleteAsync(AssignmentTestModel.TaskResource, [], token);
            await writer.WithdrawAsync(AssignmentTestModel.TaskResource, [], token);

            // Each call created its batch, appended nothing and never sent it, so no prologue ran.
            Assert.Equal(3, database.Created.Count);
            Assert.All(database.Created, static batch => Assert.Empty(batch.Statements));
        }

        // --- Helpers ---

        /// <summary>A request to assign a task.</summary>
        /// <param name="targetId">The task's id.</param>
        /// <param name="assigneeId">The assignee.</param>
        /// <param name="comment">The comment.</param>
        private static AssignmentRequest Task(long targetId, int assigneeId, string? comment = null)
        {
            return new AssignmentRequest(AssignmentTestModel.TaskResource, targetId, assigneeId, comment);
        }

        /// <summary>Asserts an assign call is refused before anything is appended.</summary>
        /// <param name="requests">The requests.</param>
        /// <param name="message">A fragment of the expected message.</param>
        private void AssertRefused(IReadOnlyList<AssignmentRequest> requests, string message)
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);

            InvalidOperationException exception = Assert.Throws<InvalidOperationException>(() => Writer().Assign(batch, requests));

            Assert.Contains(message, exception.Message, StringComparison.Ordinal);
            Assert.Empty(batch.Statements);
            Assert.Empty(batch.CommittedCallbacks);
        }

        /// <summary>A writer over the model's stacks for one scope.</summary>
        /// <param name="context">The scope's context; a user scope when null.</param>
        /// <param name="database">The scope's tenant database; one the test never reaches when null.</param>
        /// <param name="options">The writer's options; the tests' tight limits when null.</param>
        private AssignmentsWriter Writer(RequestContext? context = null, ITenantDatabase? database = null, AssignmentsOptions? options = null)
        {
            return new AssignmentsWriter(
                database ?? new UnusedDatabase(),
                new FixedContext(context ?? UserScope),
                _harness.Services.GetRequiredService<IStackRegistry>(),
                Options.Create(options ?? Limits),
                _publisher,
                new AssignmentsMetrics(_services.GetRequiredService<IMeterFactory>()),
                _services.GetRequiredService<ILoggerFactory>());
        }

        /// <summary>Feeds the batch's statements the result sets a round trip would return, and applies their completions.</summary>
        /// <param name="batch">The batch.</param>
        /// <param name="sets">The result sets, in the order the statements read them.</param>
        private static async Task ReadAsync(DataBatch batch, params DataTable[] sets)
        {
            using DataSet data = new();
            data.Tables.AddRange(sets);
            using DataTableReader reader = data.CreateDataReader();
            ResultSetCursor cursor = new(reader);
            foreach (BatchStatement statement in batch.Statements)
            {
                await statement.Reader!(cursor, TestContext.Current.CancellationToken);
            }

            await cursor.EndAsync(TestContext.Current.CancellationToken);
            cursor.ApplyCompletions();
        }

        /// <summary>A statement's users result set.</summary>
        /// <param name="ids">The users.</param>
        private static DataTable Users(params int[] ids)
        {
            DataTable table = new();
            _ = table.Columns.Add("UserId", typeof(int));
            foreach (int id in ids)
            {
                _ = table.Rows.Add(id);
            }

            return table;
        }

        /// <summary>A statement's counts result set.</summary>
        /// <param name="rows">One row per resource.</param>
        private static DataTable Counts(params (string Resource, int Written, int Handed)[] rows)
        {
            DataTable table = new();
            _ = table.Columns.Add("Resource", typeof(string));
            _ = table.Columns.Add("Written", typeof(int));
            _ = table.Columns.Add("Handed", typeof(int));
            foreach ((string resource, int written, int handed) in rows)
            {
                _ = table.Rows.Add(resource, written, handed);
            }

            return table;
        }

        /// <summary>The value of a statement's scalar <c>p{index}</c>.</summary>
        /// <param name="statement">The statement.</param>
        /// <param name="index">The scalar's index.</param>
        private static object? Scalar(BatchStatement statement, int index)
        {
            string name = ReservedSqlNames.Statement(statement.Ordinal, ReservedSqlNames.StatementNames.Scalar(index));
            return Assert.IsType<ScalarParameter>(statement.Parameters.Single(parameter => parameter.Name == name)).Value;
        }

        /// <summary>The rows one of a statement's table parameters binds, each copied column by column.</summary>
        /// <param name="statement">The statement.</param>
        /// <param name="name">The parameter's name.</param>
        private static List<IReadOnlyDictionary<string, object?>> Rows(BatchStatement statement, string name)
        {
            TableParameter table = Assert.IsType<TableParameter>(statement.Parameters.Single(parameter => parameter.Name == name));
            List<IReadOnlyDictionary<string, object?>> rows = [];

            // The binder streams one record it refills per row, so each is copied as it passes.
            foreach (SqlDataRecord record in (IEnumerable<SqlDataRecord>)table.Create().Value)
            {
                Dictionary<string, object?> row = new(StringComparer.Ordinal);
                for (int ordinal = 0; ordinal < record.FieldCount; ordinal++)
                {
                    row[record.GetName(ordinal)] = record.IsDBNull(ordinal) ? null : record.GetValue(ordinal);
                }

                rows.Add(row);
            }

            return rows;
        }

        /// <summary>The writer's log records of one event.</summary>
        /// <param name="name">The event's name.</param>
        private List<FakeLogRecord> Logs(string name)
        {
            return [.. _services.GetFakeLogCollector().GetSnapshot().Where(record => record.Id.Name == name)];
        }

        /// <summary>A request context accessor that answers one fixed context.</summary>
        /// <param name="context">The context.</param>
        private sealed class FixedContext(RequestContext context) : IRequestContextAccessor
        {
            /// <inheritdoc />
            public RequestContext Current => context;
        }

        /// <summary>A tenant database whose batches are the harness's, whose connection refuses every send.</summary>
        /// <param name="harness">The harness.</param>
        private sealed class HarnessDatabase(BatchHarness harness) : ITenantDatabase
        {
            /// <summary>The batches created, in order.</summary>
            public List<DataBatch> Created { get; } = [];

            /// <inheritdoc />
            public QueryexSchema Schema => throw new NotSupportedException();

            /// <inheritdoc />
            public QueryexContextValues Context => throw new NotSupportedException();

            /// <inheritdoc />
            public IDataBatch CreateBatch(BatchPurpose purpose)
            {
                DataBatch batch = harness.Batch(purpose);
                Created.Add(batch);
                return batch;
            }
        }

        /// <summary>A tenant database the tests never reach: every call here rides a batch the test holds.</summary>
        private sealed class UnusedDatabase : ITenantDatabase
        {
            /// <inheritdoc />
            public QueryexSchema Schema => throw new NotSupportedException();

            /// <inheritdoc />
            public QueryexContextValues Context => throw new NotSupportedException();

            /// <inheritdoc />
            public IDataBatch CreateBatch(BatchPurpose purpose)
            {
                throw new NotSupportedException();
            }
        }
    }
}
