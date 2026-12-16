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
using System.Globalization;
using System.Text;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Notifications;
using Tellma.Core.Abstractions.Realtime;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Calendars;
using Tellma.Core.Data.Batches;
using Tellma.Core.Jobs;
using Tellma.Core.Notifications;
using Tellma.Core.Queryex;
using Tellma.Core.Tests.Data.Batches;
using static Tellma.Core.Tests.Notifications.NotificationTestModel;

namespace Tellma.Core.Tests.Notifications
{
    /// <summary>
    ///     The notifier with no database: the statements it appends and their golden text, the
    ///     parameters and rows they bind, the slices and the delivery condition, every programming
    ///     error it refuses before appending anything, the batch's one commit callback, fed the result
    ///     sets a round trip would return, and its announcement of a commit only the probe proved.
    /// </summary>
    public sealed class NotifierTests : IDisposable
    {
        /// <summary>The scope's user in a user scope.</summary>
        private const int UserId = 7;

        /// <summary>The tenant the harness's connection reports.</summary>
        private const int TenantId = 1;

        /// <summary>The golden insert of a statement at ordinal 0, under Suppress and Replace.</summary>
        private const string Insert =
            """
            DECLARE @tb0_n int = (SELECT COUNT(*) FROM @tb0_t1);
            DECLARE @tb0_first sql_variant;
            EXEC sys.sp_sequence_get_range @sequence_name = N'core.sq_Notifications', @range_size = @tb0_n, @range_first_value = @tb0_first OUTPUT;
            INSERT INTO [core].[Notifications] ([Id], [UserId], [Type], [Severity], [ArgumentsJson], [TargetResource], [TargetId], [ActorUserId], [DedupKey], [CreatedAt])
            OUTPUT [inserted].[UserId]
            SELECT CAST(@tb0_first AS int) + [r].[Ordinal], [r].[UserId], @tb0_p0, [q].[Severity], [q].[ArgumentsJson], [q].[TargetResource], [q].[TargetId], [q].[ActorUserId], [q].[DedupKey], SYSUTCDATETIME()
            FROM @tb0_t1 AS [r] JOIN @tb0_t0 AS [q] ON [q].[RequestOrdinal] = [r].[RequestOrdinal]
            WHERE EXISTS (SELECT 1 FROM [core].[Users] AS [u] WHERE [u].[Id] = [r].[UserId] AND [u].[IsActive] = 1)
              AND (@tb0_p1 = 0 OR NOT EXISTS (SELECT 1 FROM [core].[NotificationPreferences] AS [p] WHERE [p].[UserId] = [r].[UserId] AND [p].[Type] = @tb0_p0 AND [p].[Channel] = 'inbox' AND [p].[Enabled] = 0))
              AND ([q].[DedupKey] IS NULL OR NOT EXISTS (SELECT 1 FROM [core].[Notifications] AS [n] WHERE [n].[UserId] = [r].[UserId] AND [n].[DedupKey] = [q].[DedupKey] AND [n].[ReadAt] IS NULL));
            """;

        /// <summary>The golden delivery enqueue of a statement at ordinal 0 under the delivering composition's condition.</summary>
        private const string Enqueue =
            """
            DECLARE @tb0_qualified TABLE ([SliceOrdinal] int NOT NULL PRIMARY KEY);
            INSERT INTO @tb0_qualified ([SliceOrdinal])
            SELECT [s].[SliceOrdinal] FROM {3} AS [s]
            WHERE EXISTS (SELECT 1 FROM {2} AS [r] INNER JOIN [core].[Users] AS [u] ON [u].[Id] = [r].[UserId] AND [u].[IsActive] = 1
                WHERE [r].[Ordinal] BETWEEN [s].[FirstOrdinal] AND [s].[LastOrdinal]
                  AND (COALESCE((SELECT [p].[Enabled] FROM [core].[NotificationPreferences] AS [p] WHERE [p].[UserId] = [r].[UserId] AND [p].[Type] = {0} AND [p].[Channel] = 'email'), 0) = 1
                    OR COALESCE((SELECT [p].[Enabled] FROM [core].[NotificationPreferences] AS [p] WHERE [p].[UserId] = [r].[UserId] AND [p].[Type] = {0} AND [p].[Channel] = 'push'), 1) = 1));
            DECLARE @tb0_jobFirst sql_variant, @tb0_jobN int = (SELECT COUNT(*) FROM @tb0_qualified);
            IF @tb0_jobN > 0 EXEC sys.sp_sequence_get_range @sequence_name = N'core.sq_Jobs', @range_size = @tb0_jobN, @range_first_value = @tb0_jobFirst OUTPUT;
            INSERT INTO [core].[Jobs] ([Id], [HandlerKey], [Status], [DueAt], [Attempts], [ArgumentsJson], [TraceParent], [RunAsUserId], [RequestedById], [CreatedAt])
            OUTPUT [inserted].[Id]
            SELECT CAST(@tb0_jobFirst AS int) + ROW_NUMBER() OVER (ORDER BY [s].[SliceOrdinal]) - 1, N'core.notification-delivery', 'Pending',
                SYSUTCDATETIME(), 0, [s].[ArgumentsJson], {1}, 1, NULL, SYSUTCDATETIME()
            FROM {3} AS [s] INNER JOIN @tb0_qualified AS [q] ON [q].[SliceOrdinal] = [s].[SliceOrdinal];
            """;

        /// <summary>The first line of every statement that enqueues.</summary>
        private const string Guard = "IF @@TRANCOUNT = 0 THROW 50422, N'Jobs.EnqueueOutsideTransaction', 1;";

        /// <summary><see cref="Enqueue" /> as a format: the type's parameter, the trace parent's, the recipients' and the slices'.</summary>
        private static readonly CompositeFormat EnqueueFormat = CompositeFormat.Parse(Enqueue);

        /// <summary>Arguments that serialise to a JSON array.</summary>
        private static readonly int[] NotAnObject = [1, 2];

        /// <summary>The composition with no sender, the platform's own removed.</summary>
        private readonly BatchHarness _plain = new(compose: Compose, configure: WithoutSenders);

        /// <summary>The composition with senders for email and push.</summary>
        private readonly BatchHarness _delivering = new(compose: ComposeDelivering);

        /// <summary>The meter factory and the logs, Debug included.</summary>
        private readonly ServiceProvider _services = new ServiceCollection()
            .AddMetrics()
            .AddLogging(static logging => logging.SetMinimumLevel(LogLevel.Trace))
            .AddFakeLogging()
            .BuildServiceProvider();

        /// <summary>The events the notifiers publish.</summary>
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

        /// <summary>The limits the tests run under: small, so slicing and the caps are cheap to reach.</summary>
        private static NotificationsOptions Limits { get; } = new() { DeliverySliceSize = 2, MaxRecipientsPerRequest = 6, MaxArgumentsChars = 60 };

        /// <inheritdoc />
        public void Dispose()
        {
            _plain.Dispose();
            _delivering.Dispose();
            _services.Dispose();
        }

        // --- The insert, the replace, and what they bind ---

        [Fact]
        public void A_request_appends_one_insert_that_writes_the_notification_table()
        {
            DataBatch batch = _plain.Batch(BatchPurpose.Persist);

            Notifier(_plain).Notify(batch, [Order([5, 6])]);

            BatchStatement statement = Assert.Single(batch.Statements);
            Assert.Equal(Insert, statement.Text, ignoreLineEndingDifferences: true);
            Assert.Equal([new TableName("core", "Notifications")], statement.Writes);
            Assert.False(statement.MayRunTwice);
            Assert.NotNull(statement.Reader);
        }

        [Fact]
        public void The_type_and_the_muting_bind_as_scalars_and_each_requests_values_as_a_row()
        {
            DataBatch batch = _plain.Batch(BatchPurpose.Persist);

            Notifier(_plain).Notify(batch, [Order([5], dedupKey: "acme.Order:42")]);

            BatchStatement statement = Assert.Single(batch.Statements);
            List<ScalarParameter> scalars = [.. statement.Parameters.OfType<ScalarParameter>()];
            Assert.Equal(
                [
                    ("@tb0_p0", SqlDbType.NVarChar, (object?)Shipped, 64),
                    ("@tb0_p1", SqlDbType.Bit, true, null),
                ],
                scalars.Select(static scalar => (scalar.Name, scalar.Type, scalar.Value, scalar.Size)));
            IReadOnlyDictionary<string, object?> request = Assert.Single(Rows(statement, "@tb0_t0"));
            object?[] expected = [0, "Info", /*lang=json,strict*/ """{"number":"SO-42"}""", OrderResource, 42L, UserId, "acme.Order:42"];
            object?[] actual = [request["RequestOrdinal"], request["Severity"], request["ArgumentsJson"], request["TargetResource"], request["TargetId"], request["ActorUserId"], request["DedupKey"]];
            Assert.Equal(expected, actual);
        }

        [Fact]
        public void Repeated_recipients_collapse_and_are_numbered_in_first_seen_order()
        {
            DataBatch batch = _plain.Batch(BatchPurpose.Persist);

            Notifier(_plain).Notify(batch, [Order([9, 5, 9, 6, 5])]);

            List<IReadOnlyDictionary<string, object?>> rows = Rows(Assert.Single(batch.Statements), "@tb0_t1");
            Assert.Equal([(0, 0, 9), (1, 0, 5), (2, 0, 6)], rows.Select(static row => ((int)row["Ordinal"]!, (int)row["RequestOrdinal"]!, (int)row["UserId"]!)));
        }

        [Fact]
        public void Replace_refreshes_the_unread_duplicates_ahead_of_the_insert()
        {
            DataBatch batch = _plain.Batch(BatchPurpose.Persist);

            Notifier(_plain).Notify(batch, [Order([5], dedupKey: "acme.Order:42", policy: DuplicatePolicy.Replace)]);

            Assert.Equal(
                """
                UPDATE [n] SET [Type] = @tb0_p0, [Severity] = [q].[Severity], [ArgumentsJson] = [q].[ArgumentsJson], [TargetResource] = [q].[TargetResource],
                    [TargetId] = [q].[TargetId], [ActorUserId] = [q].[ActorUserId], [CreatedAt] = SYSUTCDATETIME()
                OUTPUT [inserted].[UserId]
                FROM [core].[Notifications] AS [n] JOIN @tb0_t1 AS [r] ON [r].[UserId] = [n].[UserId]
                    JOIN @tb0_t0 AS [q] ON [q].[RequestOrdinal] = [r].[RequestOrdinal]
                WHERE [n].[DedupKey] = [q].[DedupKey] AND [n].[ReadAt] IS NULL
                  AND EXISTS (SELECT 1 FROM [core].[Users] AS [u] WHERE [u].[Id] = [r].[UserId] AND [u].[IsActive] = 1)
                  AND (@tb0_p1 = 0 OR NOT EXISTS (SELECT 1 FROM [core].[NotificationPreferences] AS [p] WHERE [p].[UserId] = [r].[UserId] AND [p].[Type] = @tb0_p0 AND [p].[Channel] = 'inbox' AND [p].[Enabled] = 0));

                """ + Insert,
                Assert.Single(batch.Statements).Text,
                ignoreLineEndingDifferences: true);
        }

        [Fact]
        public void Ongoing_counts_a_read_row_as_a_duplicate_too()
        {
            DataBatch batch = _plain.Batch(BatchPurpose.Persist);

            Notifier(_plain).Notify(batch, [Order([5], dedupKey: "acme.Order:42", policy: DuplicatePolicy.Ongoing)]);

            Assert.EndsWith(
                "AND ([q].[DedupKey] IS NULL OR NOT EXISTS (SELECT 1 FROM [core].[Notifications] AS [n] WHERE [n].[UserId] = [r].[UserId] AND [n].[DedupKey] = [q].[DedupKey]));",
                Assert.Single(batch.Statements).Text,
                StringComparison.Ordinal);
        }

        [Fact]
        public void The_severity_is_the_types_unless_the_request_overrides_it()
        {
            DataBatch batch = _plain.Batch(BatchPurpose.Persist);

            Notifier(_plain).Notify(batch,
            [
                new NotificationRequest(Held, [5], null, null, null, null, null),
                new NotificationRequest(Held, [5], null, null, null, null, null, Severity: NotificationSeverity.Error),
            ]);

            Assert.Equal(["Warning", "Error"], Rows(Assert.Single(batch.Statements), "@tb0_t0").Select(static request => request["Severity"]));
        }

        [Fact]
        public void The_actor_defaults_to_the_scopes_user_and_to_none_in_a_system_scope_and_the_system_user_stores_none()
        {
            DataBatch user = _plain.Batch(BatchPurpose.Persist);
            DataBatch system = _plain.Batch(BatchPurpose.Persist);

            Notifier(_plain, UserScope).Notify(user, [Order([5], actor: null), Order([5], actor: 12), Order([5], actor: WellKnownIds.SystemUserId)]);
            Notifier(_plain, SystemScope).Notify(system, [Order([5], actor: null), Order([5], actor: 12), Order([5], actor: WellKnownIds.SystemUserId)]);

            Assert.Equal([UserId, 12, null], Rows(Assert.Single(user.Statements), "@tb0_t0").Select(static request => request["ActorUserId"]));
            Assert.Equal([null, 12, null], Rows(Assert.Single(system.Statements), "@tb0_t0").Select(static request => request["ActorUserId"]));
        }

        [Fact]
        public void A_request_with_no_recipients_appends_nothing()
        {
            DataBatch batch = _delivering.Batch(BatchPurpose.Persist);

            Notifier(_delivering).Notify(batch, [Order([])]);

            Assert.Empty(batch.Statements);
            Assert.Empty(batch.CommittedCallbacks);
        }

        // --- The delivery enqueue ---

        [Fact]
        public void With_a_channel_that_delivers_the_enqueue_follows_the_insert_inside_a_transaction()
        {
            DataBatch batch = _delivering.Batch(BatchPurpose.Persist);

            Notifier(_delivering).Notify(batch, [Order([5, 6, 7])]);

            BatchStatement statement = Assert.Single(batch.Statements);
            Assert.Equal(
                Guard + "\n" + Insert + "\n" + string.Format(CultureInfo.InvariantCulture, EnqueueFormat, "@tb0_p0", "@tb0_p2", "@tb0_t1", "@tb0_t2"),
                statement.Text,
                ignoreLineEndingDifferences: true);
            Assert.Equal(
                [new TableName("core", "Jobs"), new TableName("core", "Notifications")],
                statement.Writes.OrderBy(static table => table.Delimited, StringComparer.Ordinal));
            Assert.Equal(6, statement.Parameters.Count);
            Assert.Equal(SqlDbType.NVarChar, Assert.IsType<ScalarParameter>(statement.Parameters.Single(static parameter => parameter.Name == "@tb0_p2")).Type);
        }

        [Fact]
        public void The_recipients_are_cut_into_slices_each_carrying_its_delivery_arguments()
        {
            DataBatch batch = _delivering.Batch(BatchPurpose.Persist);

            Notifier(_delivering).Notify(batch, [Order([5, 6, 5, 7, 8, 9], severity: NotificationSeverity.Success)]);

            List<IReadOnlyDictionary<string, object?>> slices = Rows(Assert.Single(batch.Statements), "@tb0_t2");
            Assert.Equal([(0, 0, 1), (1, 2, 3), (2, 4, 4)], slices.Select(static slice => ((int)slice["SliceOrdinal"]!, (int)slice["FirstOrdinal"]!, (int)slice["LastOrdinal"]!)));
            List<NotificationDeliveryArguments> arguments = [.. slices.Select(static slice => JsonSerializer.Deserialize<NotificationDeliveryArguments>((string)slice["ArgumentsJson"]!, TellmaJson.Options)!)];
            Assert.Equal([[5, 6], [7, 8], [9]], arguments.Select(static argument => argument.RecipientIds.ToArray()));
            NotificationDeliveryArguments first = arguments[0];
            Assert.Equal(
                (Shipped, NotificationSeverity.Success, /*lang=json,strict*/ """{"number":"SO-42"}""", OrderResource, 42L, UserId),
                (first.Type, first.Severity, first.ArgumentsJson, first.TargetResource, first.TargetId, first.ActorUserId));
        }

        [Fact]
        public void An_inbox_only_request_enqueues_no_delivery()
        {
            DataBatch batch = _delivering.Batch(BatchPurpose.Persist);

            Notifier(_delivering).Notify(batch, [Order([5]) with { InboxOnly = true }]);

            BatchStatement statement = Assert.Single(batch.Statements);
            Assert.Equal(Insert, statement.Text, ignoreLineEndingDifferences: true);
            Assert.Equal([new TableName("core", "Notifications")], statement.Writes);
        }

        [Fact]
        public void Without_a_channel_that_delivers_no_request_enqueues_a_delivery()
        {
            Assert.Empty(_plain.Services.GetRequiredService<NotificationDeliveryChannels>().Channels);
            Assert.Null(_plain.Services.GetRequiredService<NotificationDeliveryChannels>().Condition);
        }

        [Fact]
        public void The_delivering_channels_are_the_registered_ones_with_a_sender_in_registration_order()
        {
            NotificationDeliveryChannels channels = _delivering.Services.GetRequiredService<NotificationDeliveryChannels>();

            Assert.Equal(["email", Push], channels.Channels.Select(static channel => channel.Key));
        }

        [Fact]
        public void The_condition_inlines_each_channels_key_and_default()
        {
            string? condition = NotificationDeliveryChannels.BuildCondition([new("sms", DefaultEnabled: false), new("push", DefaultEnabled: true)]);

            Assert.Equal(
                """
                COALESCE((SELECT [p].[Enabled] FROM [core].[NotificationPreferences] AS [p] WHERE [p].[UserId] = [r].[UserId] AND [p].[Type] = {0} AND [p].[Channel] = 'sms'), 0) = 1
                        OR COALESCE((SELECT [p].[Enabled] FROM [core].[NotificationPreferences] AS [p] WHERE [p].[UserId] = [r].[UserId] AND [p].[Type] = {0} AND [p].[Channel] = 'push'), 1) = 1
                """,
                condition,
                ignoreLineEndingDifferences: true);
            Assert.Null(NotificationDeliveryChannels.BuildCondition([]));
        }

        [Fact]
        public void A_channel_only_request_is_the_delivery_enqueue_alone()
        {
            DataBatch batch = _delivering.Batch(BatchPurpose.Persist);

            Notifier(_delivering).Notify(batch, [new NotificationRequest(SmsOnly, [5, 6], new { number = "SO-42" }, null, null, null, null)]);

            BatchStatement statement = Assert.Single(batch.Statements);
            Assert.Equal(
                Guard + "\n" + string.Format(CultureInfo.InvariantCulture, EnqueueFormat, "@tb0_p0", "@tb0_p1", "@tb0_t0", "@tb0_t1"),
                statement.Text,
                ignoreLineEndingDifferences: true);
            Assert.Equal([new TableName("core", "Jobs")], statement.Writes);
            Assert.Equal(["@tb0_t0", "@tb0_t1", "@tb0_p0", "@tb0_p1"], statement.Parameters.Select(static parameter => parameter.Name));
        }

        [Fact]
        public void A_channel_only_request_with_no_channel_that_delivers_appends_nothing()
        {
            DataBatch batch = _plain.Batch(BatchPurpose.Persist);

            Notifier(_plain).Notify(batch, [new NotificationRequest(SmsOnly, [5, 6], null, null, null, null, null)]);

            Assert.Empty(batch.Statements);
            Assert.Empty(batch.CommittedCallbacks);
        }

        // --- The runs: one statement for consecutive requests of one shape ---

        [Fact]
        public void Consecutive_requests_of_one_shape_share_one_statement_their_recipients_and_slices_numbered_across_it()
        {
            DataBatch batch = _delivering.Batch(BatchPurpose.Persist);

            Notifier(_delivering).Notify(batch, [Order([5, 6, 7]), Order([6, 8], severity: NotificationSeverity.Success)]);

            // --- One statement: each recipient names its request, the ordinals run on across them ---
            BatchStatement statement = Assert.Single(batch.Statements);
            Assert.Equal(6, statement.Parameters.Count);
            Assert.Equal([(0, "Info"), (1, "Success")], Rows(statement, "@tb0_t0").Select(static request => ((int)request["RequestOrdinal"]!, (string?)request["Severity"])));
            Assert.Equal(
                [(0, 0, 5), (1, 0, 6), (2, 0, 7), (3, 1, 6), (4, 1, 8)],
                Rows(statement, "@tb0_t1").Select(static row => ((int)row["Ordinal"]!, (int)row["RequestOrdinal"]!, (int)row["UserId"]!)));

            // --- Each request's slices cover its own recipients' ordinals and carry its own values ---
            List<IReadOnlyDictionary<string, object?>> slices = Rows(statement, "@tb0_t2");
            Assert.Equal([(0, 0, 1), (1, 2, 2), (2, 3, 4)], slices.Select(static slice => ((int)slice["SliceOrdinal"]!, (int)slice["FirstOrdinal"]!, (int)slice["LastOrdinal"]!)));
            List<NotificationDeliveryArguments> arguments = [.. slices.Select(static slice => JsonSerializer.Deserialize<NotificationDeliveryArguments>((string)slice["ArgumentsJson"]!, TellmaJson.Options)!)];
            Assert.Equal([[5, 6], [7], [6, 8]], arguments.Select(static argument => argument.RecipientIds.ToArray()));
            Assert.Equal([NotificationSeverity.Info, NotificationSeverity.Info, NotificationSeverity.Success], arguments.Select(static argument => argument.Severity));
        }

        [Fact]
        public void A_request_naming_a_recipient_under_a_key_the_run_names_them_under_starts_the_next_statement()
        {
            DataBatch batch = _plain.Batch(BatchPurpose.Persist);

            // The second key differs in case and a trailing space only, which the database's
            // comparison ignores: 7 is new to the run, so it joins; 6 again under the key does not.
            Notifier(_plain).Notify(batch,
            [
                Order([5, 6], dedupKey: "acme.Order:42"),
                Order([7], dedupKey: "ACME.order:42 "),
                Order([6], dedupKey: "Acme.Order:42"),
                Order([6], dedupKey: "acme.Order:43"),
            ]);

            Assert.Equal(2, batch.Statements.Count);
            Assert.Equal(["acme.Order:42", "ACME.order:42 "], Rows(batch.Statements[0], "@tb0_t0").Select(static request => request["DedupKey"]));
            Assert.Equal(["Acme.Order:42", "acme.Order:43"], Rows(batch.Statements[1], "@tb1_t0").Select(static request => request["DedupKey"]));
        }

        [Fact]
        public void A_request_whose_key_leaves_printable_ascii_gets_a_statement_of_its_own()
        {
            DataBatch batch = _plain.Batch(BatchPurpose.Persist);

            // The superscript two may compare equal to a plain two in the database whatever this
            // process says, so that request shares with neither neighbour, even across recipients.
            Notifier(_plain).Notify(batch,
            [
                Order([5], dedupKey: "acme.Order:42"),
                Order([6], dedupKey: "acme.Order:4\u00B2"),
                Order([7], dedupKey: "acme.Order:43"),
                Order([8]),
            ]);

            Assert.Equal(3, batch.Statements.Count);
            Assert.Equal(["acme.Order:42"], Rows(batch.Statements[0], "@tb0_t0").Select(static request => request["DedupKey"]));
            Assert.Equal(["acme.Order:4\u00B2"], Rows(batch.Statements[1], "@tb1_t0").Select(static request => request["DedupKey"]));
            Assert.Equal(["acme.Order:43", null], Rows(batch.Statements[2], "@tb2_t0").Select(static request => request["DedupKey"]));
        }

        [Fact]
        public void A_request_of_another_type_policy_or_delivery_starts_the_next_statement()
        {
            DataBatch batch = _delivering.Batch(BatchPurpose.Persist);

            Notifier(_delivering).Notify(batch,
            [
                Order([5]),
                Order([5]),
                Order([5]) with { InboxOnly = true },
                Order([5], dedupKey: "acme.Order:42", policy: DuplicatePolicy.Replace),
                new NotificationRequest(Held, [5], null, null, null, null, null),
            ]);

            Assert.Equal(4, batch.Statements.Count);
            Assert.Equal(2, Rows(batch.Statements[0], "@tb0_t0").Count);
        }

        [Fact]
        public void Five_hundred_requests_of_one_type_bind_one_statements_parameters()
        {
            DataBatch batch = _delivering.Batch(BatchPurpose.Persist);

            // One statement per request would bind past the batch's 2,000 parameters.
            Notifier(_delivering).Notify(batch, [.. Enumerable.Range(0, 500).Select(static index => Order([5, 6, 7], dedupKey: string.Create(CultureInfo.InvariantCulture, $"acme.Order:{index}")))]);

            BatchStatement statement = Assert.Single(batch.Statements);
            Assert.Equal(6, statement.Parameters.Count);
            Assert.Equal(1500, Rows(statement, "@tb0_t1").Count);
            Assert.Equal(1000, Rows(statement, "@tb0_t2").Count);
        }

        // --- The withdrawal ---

        [Fact]
        public void A_withdrawal_deletes_every_row_of_its_key()
        {
            DataBatch batch = _plain.Batch(BatchPurpose.Persist);

            Notifier(_plain).Withdraw(batch, [new WithdrawRequest("acme.Order:42")]);

            BatchStatement statement = Assert.Single(batch.Statements);
            Assert.Equal(
                """
                DELETE [n] OUTPUT [deleted].[UserId], [deleted].[Type]
                FROM [core].[Notifications] AS [n] WHERE [n].[DedupKey] = @tb0_p0;
                """,
                statement.Text,
                ignoreLineEndingDifferences: true);
            Assert.Equal([new TableName("core", "Notifications")], statement.Writes);
            Assert.True(statement.MayRunTwice);
            ScalarParameter key = Assert.IsType<ScalarParameter>(Assert.Single(statement.Parameters));
            Assert.Equal((SqlDbType.NVarChar, (object?)"acme.Order:42", 128), (key.Type, key.Value, key.Size));
        }

        [Fact]
        public void A_withdrawal_for_named_recipients_deletes_their_rows_alone()
        {
            DataBatch batch = _plain.Batch(BatchPurpose.Persist);

            Notifier(_plain).Withdraw(batch, [new WithdrawRequest("acme.Order:42", [6, 5, 6])]);

            BatchStatement statement = Assert.Single(batch.Statements);
            Assert.Equal(
                """
                DELETE [n] OUTPUT [deleted].[UserId], [deleted].[Type]
                FROM [core].[Notifications] AS [n] WHERE [n].[DedupKey] = @tb0_p0 AND [n].[UserId] IN (SELECT [Id] FROM @tb0_t0);
                """,
                statement.Text,
                ignoreLineEndingDifferences: true);
            Assert.Equal([6, 5], Rows(statement, "@tb0_t0").Select(static row => (int)row["Id"]!));
        }

        [Fact]
        public void A_withdrawal_for_no_recipients_appends_nothing()
        {
            DataBatch batch = _plain.Batch(BatchPurpose.Persist);

            Notifier(_plain).Withdraw(batch, [new WithdrawRequest("acme.Order:42", [])]);

            Assert.Empty(batch.Statements);
        }

        [Fact]
        public void A_withdrawal_rides_an_autocommit_batch()
        {
            DataBatch batch = _plain.Batch(BatchPurpose.Maintenance);
            batch.TransactionMode = TransactionMode.None;

            Notifier(_plain).Withdraw(batch, [new WithdrawRequest("acme.Order:42")]);

            _ = Assert.Single(batch.Statements);
        }

        // --- Programming errors, each refused before anything is appended ---

        [Fact]
        public void An_unregistered_type_is_refused()
        {
            AssertRefused<InvalidOperationException>([new NotificationRequest("acme.unknown", [5], null, null, null, null, null)], "The notification type 'acme.unknown' is not registered.");
        }

        [Fact]
        public void A_missing_recipient_list_is_refused()
        {
            AssertRefused<InvalidOperationException>([new NotificationRequest(Held, null!, null, null, null, null, null)], "has no recipient list");
        }

        [Fact]
        public void Too_many_recipients_are_refused_even_when_they_repeat()
        {
            AssertRefused<InvalidOperationException>([new NotificationRequest(Held, [5, 5, 5, 5, 5, 5, 5], null, null, null, null, null)], "names 7 recipients; a request names at most 6");
        }

        [Theory]
        [InlineData(DuplicatePolicy.Replace)]
        [InlineData(DuplicatePolicy.Ongoing)]
        public void Replace_and_ongoing_without_a_key_are_refused(DuplicatePolicy policy)
        {
            AssertRefused<InvalidOperationException>([Order([5], policy: policy)], $"is {policy} without a DedupKey");
        }

        [Theory]
        [InlineData(0)]
        [InlineData(129)]
        public void A_key_that_is_empty_or_too_long_is_refused(int length)
        {
            AssertRefused<InvalidOperationException>([Order([5], dedupKey: new string('k', length))], $"has a DedupKey of {length} characters; a key takes 1 to 128");
        }

        [Fact]
        public void An_undefined_policy_or_severity_is_refused()
        {
            AssertRefused<InvalidOperationException>([Order([5], policy: (DuplicatePolicy)9)], "has the duplicate policy 9, which is not defined");
            AssertRefused<InvalidOperationException>([Order([5], severity: (NotificationSeverity)9)], "has the severity 9, which is not defined");
        }

        [Fact]
        public void An_inbox_only_request_or_a_key_on_a_channel_only_type_is_refused()
        {
            AssertRefused<InvalidOperationException>([new NotificationRequest(SmsOnly, [5], null, null, null, null, null, InboxOnly: true)], "is InboxOnly, but the type is channel-only");
            AssertRefused<InvalidOperationException>([new NotificationRequest(SmsOnly, [5], null, null, null, null, "acme.sms")], "carries a DedupKey, but the type is channel-only");
        }

        [Fact]
        public void A_target_other_than_the_types_is_refused()
        {
            AssertRefused<InvalidOperationException>([Order([5]) with { TargetId = null }], "must target the type's resource 'acme.Order' with a TargetId");
            AssertRefused<InvalidOperationException>([Order([5]) with { TargetResource = "acme.Invoice" }], "must target the type's resource 'acme.Order' with a TargetId, but it targets 'acme.Invoice'");
            AssertRefused<InvalidOperationException>([new NotificationRequest(Held, [5], null, OrderResource, 42, null, null)], "carries a target, but the type declares none");
            AssertRefused<InvalidOperationException>([new NotificationRequest(Held, [5], null, null, 42, null, null)], "carries a target, but the type declares none");
        }

        [Fact]
        public void Arguments_that_are_not_an_object_or_too_long_are_refused()
        {
            AssertRefused<InvalidOperationException>([Order([5]) with { Arguments = NotAnObject }], "serialise to JSON that is not an object");
            AssertRefused<InvalidOperationException>([Order([5]) with { Arguments = new { note = new string('x', 60) } }], "has arguments of 71 characters once serialised; a notification carries at most 60");
        }

        [Fact]
        public void A_null_request_is_refused()
        {
            AssertRefused<ArgumentNullException>([Order([5]), null!], "The notification request at 1 is null.");
        }

        [Fact]
        public void A_batch_that_autocommits_or_does_not_write_is_refused()
        {
            DataBatch autocommit = _plain.Batch(BatchPurpose.Maintenance);
            autocommit.TransactionMode = TransactionMode.None;
            DataBatch read = _plain.Batch(BatchPurpose.Read);

            ArgumentException none = Assert.Throws<ArgumentException>(() => Notifier(_plain).Notify(autocommit, [Order([5])]));
            ArgumentException reading = Assert.Throws<ArgumentException>(() => Notifier(_plain).Withdraw(read, [new WithdrawRequest("acme.Order:42")]));

            Assert.Contains("runs in None mode", none.Message, StringComparison.Ordinal);
            Assert.Contains("A Read batch does not write", reading.Message, StringComparison.Ordinal);
            Assert.Empty(autocommit.Statements);
            Assert.Empty(read.Statements);
        }

        [Fact]
        public void A_withdrawal_without_a_key_or_with_too_many_recipients_is_refused()
        {
            DataBatch batch = _plain.Batch(BatchPurpose.Persist);

            InvalidOperationException keyless = Assert.Throws<InvalidOperationException>(() => Notifier(_plain).Withdraw(batch, [new WithdrawRequest(null!)]));
            InvalidOperationException crowded = Assert.Throws<InvalidOperationException>(() => Notifier(_plain).Withdraw(batch, [new WithdrawRequest("k", [1, 2, 3, 4, 5, 6, 7])]));

            Assert.Contains("The withdrawal has no DedupKey", keyless.Message, StringComparison.Ordinal);
            Assert.Contains("The withdrawal of 'k' names 7 recipients", crowded.Message, StringComparison.Ordinal);
            Assert.Empty(batch.Statements);
        }

        [Fact]
        public void A_call_that_would_pass_the_batchs_parameter_cap_appends_nothing()
        {
            DataBatch batch = _plain.Batch(BatchPurpose.Persist);

            // Four parameters a statement: 499 statements and the fingerprint take 1,997, so a 500th
            // passes the 2,000. The types alternate, so each request is a statement of its own.
            InvalidOperationException exception = Assert.Throws<InvalidOperationException>(
                () => Notifier(_plain).Notify(batch, [.. Enumerable.Range(0, 500).Select(static index => index % 2 == 0 ? new NotificationRequest(Held, [5], null, null, null, null, null) : Order([5]))]));

            Assert.Contains("more than the 2000 one batch may declare", exception.Message, StringComparison.Ordinal);
            Assert.Empty(batch.Statements);
            Assert.Empty(batch.CommittedCallbacks);
        }

        // --- After commit ---

        [Fact]
        public void One_callback_serves_every_request_on_the_batch_raised_or_withdrawn()
        {
            DataBatch batch = _plain.Batch(BatchPurpose.Persist);
            Notifier notifier = Notifier(_plain);

            notifier.Notify(batch, [Order([5])]);
            notifier.Withdraw(batch, [new WithdrawRequest("acme.Order:41")]);
            notifier.Notify(batch, [new NotificationRequest(Held, [6], null, null, null, null, null)]);

            Assert.Equal(3, batch.Statements.Count);
            _ = Assert.Single(batch.CommittedCallbacks);
        }

        [Fact]
        public async Task After_commit_each_changed_inbox_receives_one_event_and_the_poller_is_woken()
        {
            TenantPollerWake wake = _delivering.Services.GetRequiredService<TenantPollerWake>();
            int woken = 0;
            using IDisposable subscription = wake.Subscribe(TenantId, () => woken++);
            DataBatch batch = _delivering.Batch(BatchPurpose.Persist);
            Notifier notifier = Notifier(_delivering);
            notifier.Notify(batch, [Order([5, 6, 7], dedupKey: "acme.Order:42", policy: DuplicatePolicy.Replace)]);
            notifier.Withdraw(batch, [new WithdrawRequest("acme.Order:41")]);

            // The replace refreshed 7, the insert wrote 5, one slice enqueued, and the withdrawal deleted 5's and 8's rows.
            await ReadAsync(batch, Ids(7), Ids(5), Ids(1001), Withdrawn((5, Shipped), (8, Held)));
            Assert.Equal(0, woken);
            Assert.Single(batch.CommittedCallbacks)(null!);

            ClientEvent published = Assert.Single(_publisher.Published);
            Assert.Equal("inbox.changed", published.Name);
            Assert.Equal([5, 7, 8], published.UserIds);
            Assert.Null(published.Payload);
            Assert.Equal(1, woken);
        }

        [Fact]
        public async Task A_batch_whose_requests_changed_no_inbox_publishes_nothing_and_wakes_no_poller()
        {
            TenantPollerWake wake = _delivering.Services.GetRequiredService<TenantPollerWake>();
            int woken = 0;
            using IDisposable subscription = wake.Subscribe(TenantId, () => woken++);
            DataBatch batch = _delivering.Batch(BatchPurpose.Persist);
            Notifier(_delivering).Notify(batch, [Order([5])]);

            await ReadAsync(batch, Ids(), Ids());
            Assert.Single(batch.CommittedCallbacks)(null!);

            Assert.Empty(_publisher.Published);
            Assert.Equal(0, woken);
        }

        // --- After a commit only the probe proved ---

        [Fact]
        public async Task After_a_proven_commit_every_inbox_a_request_may_have_changed_receives_one_event_and_the_poller_is_woken()
        {
            TenantPollerWake wake = _delivering.Services.GetRequiredService<TenantPollerWake>();
            int woken = 0;
            using IDisposable subscription = wake.Subscribe(TenantId, () => woken++);
            DataBatch batch = _delivering.Batch(BatchPurpose.Persist);
            Notifier notifier = Notifier(_delivering);
            notifier.Notify(batch, [Order([7, 5])]);
            notifier.Withdraw(batch, [new WithdrawRequest("acme.Order:41", [8, 5])]);

            // --- The batch is sent and its response lost: no outcome is read, the announcement runs ---
            _ = await BatchHarness.SealAsync(batch);
            batch.RunProvenCommitCallbacks(static (_, failure) => Assert.Fail(failure.ToString()));

            // Every recipient the requests named, whether or not its row was written; the enqueue's nudge.
            ClientEvent published = Assert.Single(_publisher.Published);
            Assert.Equal("inbox.changed", published.Name);
            Assert.Null(published.Payload);
            Assert.Equal([5, 7, 8], published.UserIds);
            Assert.Equal(1, woken);
        }

        [Fact]
        public async Task After_a_proven_commit_a_withdrawal_from_every_recipient_announces_to_the_whole_tenant_and_no_enqueue_wakes_no_poller()
        {
            TenantPollerWake wake = _plain.Services.GetRequiredService<TenantPollerWake>();
            int woken = 0;
            using IDisposable subscription = wake.Subscribe(TenantId, () => woken++);
            DataBatch batch = _plain.Batch(BatchPurpose.Persist);
            Notifier notifier = Notifier(_plain);
            notifier.Notify(batch, [Order([5])]);
            notifier.Withdraw(batch, [new WithdrawRequest("acme.Order:41")]);

            _ = await BatchHarness.SealAsync(batch);
            batch.RunProvenCommitCallbacks(static (_, failure) => Assert.Fail(failure.ToString()));

            // The withdrawn users are unknown, so every user of the tenant hears of it.
            ClientEvent published = Assert.Single(_publisher.Published);
            Assert.Equal("inbox.changed", published.Name);
            Assert.Empty(published.UserIds);
            Assert.Equal(0, woken);
        }

        [Fact]
        public void A_statement_that_never_completed_counts_nothing()
        {
            DataBatch batch = _plain.Batch(BatchPurpose.Persist);
            Notifier(_plain).Notify(batch, [Order([5])]);

            Assert.Single(batch.CommittedCallbacks)(null!);

            Assert.Empty(_publisher.Published);
        }

        [Fact]
        public async Task The_counters_record_what_each_committed_statement_did_by_type()
        {
            IMeterFactory meters = _services.GetRequiredService<IMeterFactory>();
            using MetricCollector<long> created = new(meters, NotificationsTelemetryNames.MeterName, NotificationsTelemetryNames.Created);
            using MetricCollector<long> suppressed = new(meters, NotificationsTelemetryNames.MeterName, NotificationsTelemetryNames.Suppressed);
            using MetricCollector<long> replaced = new(meters, NotificationsTelemetryNames.MeterName, NotificationsTelemetryNames.Replaced);
            using MetricCollector<long> withdrawn = new(meters, NotificationsTelemetryNames.MeterName, NotificationsTelemetryNames.Withdrawn);
            using MetricCollector<long> enqueued = new(meters, NotificationsTelemetryNames.MeterName, NotificationsTelemetryNames.DeliveryEnqueued);
            DataBatch batch = _delivering.Batch(BatchPurpose.Persist);
            Notifier notifier = Notifier(_delivering);
            notifier.Notify(batch, [Order([5, 6, 7, 8], dedupKey: "acme.Order:42", policy: DuplicatePolicy.Replace)]);
            notifier.Notify(batch, [new NotificationRequest(SmsOnly, [5], null, null, null, null, null)]);
            notifier.Withdraw(batch, [new WithdrawRequest("acme.Order:41")]);

            await ReadAsync(batch, Ids(7), Ids(5, 6), Ids(1001, 1002), Ids(1003), Withdrawn((5, Shipped), (6, Shipped), (8, Held)));
            Assert.Single(batch.CommittedCallbacks)(null!);

            Assert.Equal([(2L, Shipped)], Points(created));
            Assert.Equal([(1L, Shipped)], Points(replaced));
            Assert.Equal([(1L, Shipped)], Points(suppressed));
            Assert.Equal([(2L, Shipped), (1L, SmsOnly)], Points(enqueued));
            Assert.Equal([(2L, Shipped), (1L, Held)], Points(withdrawn));
        }

        [Fact]
        public async Task The_outcomes_are_logged_at_debug_level()
        {
            DataBatch batch = _plain.Batch(BatchPurpose.Persist);
            Notifier notifier = Notifier(_plain);
            notifier.Notify(batch, [Order([5, 6])]);
            notifier.Withdraw(batch, [new WithdrawRequest("acme.Order:41")]);

            await ReadAsync(batch, Ids(5), Withdrawn((6, Shipped)));
            Assert.Single(batch.CommittedCallbacks)(null!);

            FakeLogRecord inserted = Assert.Single(Logs("NotificationsInserted"));
            FakeLogRecord withdrawnLog = Assert.Single(Logs("NotificationsWithdrawn"));
            Assert.Equal(LogLevel.Debug, inserted.Level);
            Assert.Equal($"The notification {Shipped} named 2 recipients, wrote 1 rows and enqueued 0 delivery jobs.", inserted.Message);
            Assert.Equal("The withdrawal of acme.Order:41 deleted 1 notifications.", withdrawnLog.Message);
        }

        [Fact]
        public async Task A_publish_that_fails_is_logged_and_never_thrown()
        {
            _publisher.Failure = new InvalidOperationException("The hub is down.");
            DataBatch batch = _plain.Batch(BatchPurpose.Persist);
            Notifier(_plain).Notify(batch, [Order([5])]);
            await ReadAsync(batch, Ids(5));

            Assert.Single(batch.CommittedCallbacks)(null!);

            FakeLogRecord failed = Assert.Single(Logs("InboxEventFailed"));
            Assert.Equal(LogLevel.Warning, failed.Level);
            Assert.Equal("The hub is down.", failed.Exception?.Message);
        }

        // --- Helpers ---

        [Fact]
        public async Task A_call_of_its_own_that_appends_a_statement_sends_its_batch()
        {
            // The control for the empty forms below: the harness's connection refuses every send.
            HarnessDatabase database = new(_plain);

            _ = await Assert.ThrowsAsync<BatchHarness.RefusedConnection.RefusedException>(
                () => Notifier(_plain, database: database).NotifyAsync([Order([5])], TestContext.Current.CancellationToken));
            _ = await Assert.ThrowsAsync<BatchHarness.RefusedConnection.RefusedException>(
                () => Notifier(_plain, database: database).WithdrawAsync([new WithdrawRequest("acme.Order:42")], TestContext.Current.CancellationToken));
        }

        [Fact]
        public async Task A_call_of_its_own_with_nothing_to_append_sends_nothing()
        {
            HarnessDatabase database = new(_plain);
            Notifier notifier = Notifier(_plain, database: database);
            CancellationToken token = TestContext.Current.CancellationToken;

            // --- An empty recipient list, and a channel-only type no channel delivers on this instance ---
            await notifier.NotifyAsync([Order([])], token);
            await notifier.NotifyAsync([new NotificationRequest(SmsOnly, [5, 7], null, null, null, null, null)], token);

            // --- A withdrawal for an empty recipient list ---
            await notifier.WithdrawAsync([new WithdrawRequest("acme.Order:42", [])], token);

            // Each call created its batch, appended nothing and never sent it, so no prologue ran.
            Assert.Equal(3, database.Created.Count);
            Assert.All(database.Created, static batch =>
            {
                Assert.Empty(batch.Statements);
                Assert.Empty(batch.CommittedCallbacks);
            });
            Assert.Empty(_publisher.Published);
        }

        /// <summary>A request of the targeted mutable type.</summary>
        /// <param name="recipients">The recipients.</param>
        /// <param name="dedupKey">The duplicate key.</param>
        /// <param name="policy">The duplicate policy.</param>
        /// <param name="severity">The severity override.</param>
        /// <param name="actor">The actor.</param>
        private static NotificationRequest Order(
            int[] recipients, string? dedupKey = null, DuplicatePolicy policy = DuplicatePolicy.Suppress, NotificationSeverity? severity = null, int? actor = null)
        {
            return new NotificationRequest(Shipped, recipients, new { number = "SO-42" }, OrderResource, 42, actor, dedupKey, policy, Severity: severity);
        }

        /// <summary>Asserts a call is refused before anything is appended.</summary>
        /// <typeparam name="TException">The exception expected.</typeparam>
        /// <param name="requests">The requests.</param>
        /// <param name="message">A fragment of the expected message.</param>
        private void AssertRefused<TException>(IReadOnlyList<NotificationRequest> requests, string message)
            where TException : Exception
        {
            DataBatch batch = _delivering.Batch(BatchPurpose.Persist);

            TException exception = Assert.Throws<TException>(() => Notifier(_delivering).Notify(batch, requests));

            Assert.Contains(message, exception.Message, StringComparison.Ordinal);
            Assert.Empty(batch.Statements);
            Assert.Empty(batch.CommittedCallbacks);
        }

        /// <summary>A notifier over a harness's composition for one scope.</summary>
        /// <param name="harness">The harness.</param>
        /// <param name="context">The scope's context; a user scope when null.</param>
        /// <param name="database">The scope's tenant database; one the test never reaches when null.</param>
        private Notifier Notifier(BatchHarness harness, RequestContext? context = null, ITenantDatabase? database = null)
        {
            return new Notifier(
                database ?? new UnusedDatabase(),
                new FixedContext(context ?? UserScope),
                harness.Services.GetRequiredService<INotificationTypeRegistry>(),
                Options.Create(Limits),
                harness.Services.GetRequiredService<NotificationDeliveryChannels>(),
                _publisher,
                harness.Services.GetRequiredService<TenantPollerWake>(),
                new NotificationsMetrics(_services.GetRequiredService<IMeterFactory>()),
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

        /// <summary>A result set of one <c>int</c> column.</summary>
        /// <param name="ids">The rows.</param>
        private static DataTable Ids(params int[] ids)
        {
            DataTable table = new();
            _ = table.Columns.Add("Id", typeof(int));
            foreach (int id in ids)
            {
                _ = table.Rows.Add(id);
            }

            return table;
        }

        /// <summary>A withdrawal's result set: the deleted rows' users and types.</summary>
        /// <param name="rows">The rows.</param>
        private static DataTable Withdrawn(params (int UserId, string Type)[] rows)
        {
            DataTable table = new();
            _ = table.Columns.Add("UserId", typeof(int));
            _ = table.Columns.Add("Type", typeof(string));
            foreach ((int userId, string type) in rows)
            {
                _ = table.Rows.Add(userId, type);
            }

            return table;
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

        /// <summary>A counter's recorded points as value and type tag, in recording order.</summary>
        /// <param name="collector">The collector.</param>
        private static List<(long Value, string? Type)> Points(MetricCollector<long> collector)
        {
            return [.. collector.GetMeasurementSnapshot().Select(static point => (point.Value, point.Tags[NotificationsTelemetryNames.TypeTag] as string))];
        }

        /// <summary>The notifier's log records of one event.</summary>
        /// <param name="name">The event's name.</param>
        private List<FakeLogRecord> Logs(string name)
        {
            return [.. _services.GetFakeLogCollector().GetSnapshot().Where(record => record.Id.Name == name)];
        }

        /// <summary>A request context accessor that answers one fixed context.</summary>
        /// <param name="context">The context.</param>
        private sealed class FixedContext(RequestContext context) : IRequestContextAccessor
        {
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

        /// <summary>A tenant database the tests never reach: every request here rides a batch the test holds.</summary>
        private sealed class UnusedDatabase : ITenantDatabase
        {
            public QueryexSchema Schema => throw new NotSupportedException();

            public QueryexContextValues Context => throw new NotSupportedException();

            public IDataBatch CreateBatch(BatchPurpose purpose)
            {
                throw new NotSupportedException();
            }
        }
    }
}
