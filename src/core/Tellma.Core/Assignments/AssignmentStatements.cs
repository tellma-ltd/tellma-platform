// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Data;
using System.Data.Common;
using System.Globalization;
using System.Text;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.TableTypes;
using Tellma.Core.Data.Batches;

namespace Tellma.Core.Assignments
{
    // Spec 0028 §3.2 and §3.3: the assign, close and delete statements. Each ends with two result
    // sets: the users whose assignments changed, then how many rows it wrote per resource, which the
    // metrics and the log read.
    /// <summary>
    ///     The assignment writer's fixed statements, each appended on the batch's internal channel with
    ///     the assignment table declared as its one write, so no caller authority check refuses it
    ///     whichever stack the caller's batch serves.
    /// </summary>
    /// <remarks>
    ///     Ids are reserved from the table's sequence inside the assign statement, never from the
    ///     batch's allocator, so one call's rows take one contiguous range in request order.
    /// </remarks>
    internal static class AssignmentStatements
    {
        /// <summary>The assignment table's sequence, as <c>sp_sequence_get_range</c> names it.</summary>
        public const string AssignmentsSequence = "core.sq_Assignments";

        /// <summary>The assignment table.</summary>
        public static TableName Assignments { get; } = new("core", "Assignments");

        /// <summary>The users table, whose active individuals alone may be assigned a row.</summary>
        private static readonly TableName Users = new("core", "Users");

        /// <summary>The open state, as the statements spell it.</summary>
        private static readonly string Open = $"'{nameof(AssignmentState.Open)}'";

        /// <summary>
        ///     Appends one assign call: the refusal of a missing, inactive or non-individual assignee,
        ///     the hand-off of the targets' open rows, the insert of one open row per request, and the
        ///     users whose assignments changed.
        /// </summary>
        /// <remarks>
        ///     A refused assignee throws <see cref="TellmaSqlErrors.Invariant" /> with
        ///     <see cref="AssignmentsValidationCodes.AssigneeInvalid" />, which rolls the batch back.
        ///     Two batches that both find a target with no open row race on the open-target index, and
        ///     the second insert fails with a duplicate key.
        /// </remarks>
        /// <param name="batch">The batch the statement rides.</param>
        /// <param name="requests">The shaped requests, numbered from 0, no target twice.</param>
        /// <returns>What the statement did, once the batch executed and the statement ran.</returns>
        public static BatchResult<AssignmentOutcome> Assign(DataBatch batch, IReadOnlyList<AssignmentRequestList> requests)
        {
            ArgumentNullException.ThrowIfNull(batch);
            ArgumentNullException.ThrowIfNull(requests);

            BatchResult<AssignmentOutcome> result = new();
            StatementDraft draft = batch.Begin();
            try
            {
                // --- The input and the statement's own names ---
                string rows = draft.Table(requests);
                string now = draft.Name(ReservedSqlNames.StatementNames.Now);
                string closed = draft.Name("closed");
                string first = draft.Name(ReservedSqlNames.StatementNames.First);
                string count = draft.Name(ReservedSqlNames.StatementNames.Count);

                StringBuilder text = new();

                // --- The fence: every assignee an active individual, else the whole batch rolls back ---
                _ = text.Append(CultureInfo.InvariantCulture, $"DECLARE {now} datetimeoffset(3) = SYSUTCDATETIME();\n")
                    .Append(CultureInfo.InvariantCulture, $"IF EXISTS (SELECT 1 FROM {rows} AS [r] LEFT JOIN {Users.Delimited} AS [u] ON [u].[Id] = [r].[AssigneeId]\n")
                    .Append(CultureInfo.InvariantCulture, $"           WHERE [u].[Id] IS NULL OR [u].[IsActive] = 0 OR [u].[Kind] <> '{nameof(UserKind.Individual)}')\n")
                    .Append(CultureInfo.InvariantCulture, $"    THROW {TellmaSqlErrors.Invariant}, N'{AssignmentsValidationCodes.AssigneeInvalid}', 1;\n");

                // --- The hand-off: each target's open row closes as Handed, by the new row's assigner ---
                // The update locks the open row, so two hand-offs of one target serialize.
                _ = text.Append(CultureInfo.InvariantCulture, $"DECLARE {closed} TABLE ([Resource] varchar({Assignment.ResourceLength}) NOT NULL, [TargetId] bigint NOT NULL, [AssigneeId] int NOT NULL,\n")
                    .Append("    [AssignedById] int NULL, PRIMARY KEY ([Resource], [TargetId]));\n")
                    .Append(CultureInfo.InvariantCulture, $"UPDATE [a] SET [State] = '{nameof(AssignmentState.Handed)}', [ClosedAt] = {now}, [ClosedById] = [r].[AssignedById]\n")
                    .Append(CultureInfo.InvariantCulture, $"OUTPUT [deleted].[Resource], [deleted].[TargetId], [deleted].[AssigneeId], [deleted].[AssignedById] INTO {closed}\n")
                    .Append(CultureInfo.InvariantCulture, $"FROM {Assignments.Delimited} AS [a]\n")
                    .Append(CultureInfo.InvariantCulture, $"INNER JOIN {rows} AS [r] ON [r].[Resource] = [a].[Resource] AND [r].[TargetId] = [a].[TargetId]\n")
                    .Append(CultureInfo.InvariantCulture, $"WHERE [a].[State] = {Open};\n");

                // --- The insert: one contiguous id range, a row's return flag set when it goes back to its replaced row's assigner ---
                _ = text.Append(CultureInfo.InvariantCulture, $"DECLARE {first} sql_variant, {count} int = (SELECT COUNT(*) FROM {rows});\n")
                    .Append(CultureInfo.InvariantCulture, $"EXEC sys.sp_sequence_get_range @sequence_name = N'{AssignmentsSequence}', @range_size = {count}, @range_first_value = {first} OUTPUT;\n")
                    .Append(CultureInfo.InvariantCulture, $"INSERT INTO {Assignments.Delimited} ([Id], [Resource], [TargetId], [State], [AssigneeId], [AssignedById], [AssignedAt], [IsReturn], [Comment], [CaptionJson])\n")
                    .Append(CultureInfo.InvariantCulture, $"SELECT CAST({first} AS int) + [r].[Ordinal], [r].[Resource], [r].[TargetId], {Open}, [r].[AssigneeId], [r].[AssignedById], {now},\n")
                    .Append("    CASE WHEN [c].[AssignedById] = [r].[AssigneeId] THEN 1 ELSE 0 END, [r].[Comment], [r].[CaptionJson]\n")
                    .Append(CultureInfo.InvariantCulture, $"FROM {rows} AS [r]\n")
                    .Append(CultureInfo.InvariantCulture, $"LEFT JOIN {closed} AS [c] ON [c].[Resource] = [r].[Resource] AND [c].[TargetId] = [r].[TargetId];\n");

                // --- The users to announce to: new and old assignees, and the assigners of new and closed rows; then the counts ---
                _ = text.Append(CultureInfo.InvariantCulture, $"SELECT [AssigneeId] AS [UserId] FROM {rows}\n")
                    .Append(CultureInfo.InvariantCulture, $"UNION SELECT [AssignedById] FROM {rows} WHERE [AssignedById] IS NOT NULL\n")
                    .Append(CultureInfo.InvariantCulture, $"UNION SELECT [AssigneeId] FROM {closed}\n")
                    .Append(CultureInfo.InvariantCulture, $"UNION SELECT [AssignedById] FROM {closed} WHERE [AssignedById] IS NOT NULL;\n")
                    .Append(CultureInfo.InvariantCulture, $"SELECT [r].[Resource], COUNT(*) AS [Written], COUNT([c].[TargetId]) AS [Handed]\n")
                    .Append(CultureInfo.InvariantCulture, $"FROM {rows} AS [r] LEFT JOIN {closed} AS [c] ON [c].[Resource] = [r].[Resource] AND [c].[TargetId] = [r].[TargetId]\n")
                    .Append("GROUP BY [r].[Resource] ORDER BY [r].[Resource];");

                Append(batch, draft, text.ToString(), idempotent: false, result);
                return result;
            }
            catch
            {
                batch.Discard(draft);
                throw;
            }
        }

        /// <summary>
        ///     Appends one complete or withdraw call: the targets' open rows close in the given state,
        ///     then the users whose assignments changed. A target with no open row is left alone.
        /// </summary>
        /// <param name="batch">The batch the statement rides.</param>
        /// <param name="resource">The targets' entity name.</param>
        /// <param name="state">The closed state: <see cref="AssignmentState.Completed" /> or <see cref="AssignmentState.Withdrawn" />.</param>
        /// <param name="targetIds">The distinct target ids.</param>
        /// <param name="actor">Who closes the rows; null for the system.</param>
        /// <returns>What the statement did, once the batch executed and the statement ran.</returns>
        public static BatchResult<AssignmentOutcome> Close(DataBatch batch, string resource, AssignmentState state, IReadOnlyList<BigIdList> targetIds, int? actor)
        {
            ArgumentNullException.ThrowIfNull(batch);
            ArgumentNullException.ThrowIfNull(resource);
            ArgumentNullException.ThrowIfNull(targetIds);

            BatchResult<AssignmentOutcome> result = new();
            StatementDraft draft = batch.Begin();
            try
            {
                // --- The input, in the order the statement numbers it ---
                string targets = draft.Table(targetIds);
                string resourceName = draft.Scalar(SqlDbType.VarChar, resource, Assignment.ResourceLength);
                string closedState = draft.Scalar(SqlDbType.VarChar, state.ToString(), Assignment.StateLength);
                string closer = draft.Scalar(SqlDbType.Int, actor);
                string users = draft.Name("users");

                // --- The close, then the parties of the rows it closed, then the count ---
                StringBuilder text = new();
                _ = text.Append(CultureInfo.InvariantCulture, $"DECLARE {users} TABLE ([AssigneeId] int NOT NULL, [AssignedById] int NULL);\n")
                    .Append(CultureInfo.InvariantCulture, $"UPDATE [a] SET [State] = {closedState}, [ClosedAt] = SYSUTCDATETIME(), [ClosedById] = {closer}\n")
                    .Append(CultureInfo.InvariantCulture, $"OUTPUT [deleted].[AssigneeId], [deleted].[AssignedById] INTO {users}\n")
                    .Append(CultureInfo.InvariantCulture, $"FROM {Assignments.Delimited} AS [a] INNER JOIN {targets} AS [t] ON [t].[Id] = [a].[TargetId]\n")
                    .Append(CultureInfo.InvariantCulture, $"WHERE [a].[Resource] = {resourceName} AND [a].[State] = {Open};\n")
                    .Append(CultureInfo.InvariantCulture, $"SELECT [AssigneeId] AS [UserId] FROM {users} UNION SELECT [AssignedById] FROM {users} WHERE [AssignedById] IS NOT NULL;\n")
                    .Append(CultureInfo.InvariantCulture, $"SELECT {resourceName} AS [Resource], COUNT(*) AS [Written], 0 AS [Handed] FROM {users};");

                Append(batch, draft, text.ToString(), idempotent: true, result);
                return result;
            }
            catch
            {
                batch.Discard(draft);
                throw;
            }
        }

        /// <summary>
        ///     Appends the delete of every assignment, in any state, of the targets a delete removed,
        ///     then the parties of the rows that were open, whose lists change.
        /// </summary>
        /// <param name="batch">The batch the statement rides.</param>
        /// <param name="resource">The targets' entity name.</param>
        /// <param name="targetIds">The batch table of the deleted targets' ids, in its <c>Id</c> column.</param>
        /// <returns>What the statement did, once the batch executed and the statement ran.</returns>
        public static BatchResult<AssignmentOutcome> Delete(DataBatch batch, string resource, SqlIdentifier targetIds)
        {
            ArgumentNullException.ThrowIfNull(batch);
            ArgumentNullException.ThrowIfNull(resource);
            ArgumentNullException.ThrowIfNull(targetIds);

            BatchResult<AssignmentOutcome> result = new();
            StatementDraft draft = batch.Begin();
            try
            {
                // --- The resource and the statement's own name ---
                string resourceName = draft.Scalar(SqlDbType.VarChar, resource, Assignment.ResourceLength);
                string users = draft.Name("users");

                // --- The delete on the target index, then the open rows' parties, then the count ---
                StringBuilder text = new();
                _ = text.Append(CultureInfo.InvariantCulture, $"DECLARE {users} TABLE ([State] varchar({Assignment.StateLength}) NOT NULL, [AssigneeId] int NOT NULL, [AssignedById] int NULL);\n")
                    .Append(CultureInfo.InvariantCulture, $"DELETE [a] OUTPUT [deleted].[State], [deleted].[AssigneeId], [deleted].[AssignedById] INTO {users}\n")
                    .Append(CultureInfo.InvariantCulture, $"FROM {Assignments.Delimited} AS [a] INNER JOIN {targetIds} AS [t] ON [t].[Id] = [a].[TargetId]\n")
                    .Append(CultureInfo.InvariantCulture, $"WHERE [a].[Resource] = {resourceName};\n")
                    .Append(CultureInfo.InvariantCulture, $"SELECT [AssigneeId] AS [UserId] FROM {users} WHERE [State] = {Open}\n")
                    .Append(CultureInfo.InvariantCulture, $"UNION SELECT [AssignedById] FROM {users} WHERE [State] = {Open} AND [AssignedById] IS NOT NULL;\n")
                    .Append(CultureInfo.InvariantCulture, $"SELECT {resourceName} AS [Resource], COUNT(*) AS [Written], 0 AS [Handed] FROM {users};");

                Append(batch, draft, text.ToString(), idempotent: true, result);
                return result;
            }
            catch
            {
                batch.Discard(draft);
                throw;
            }
        }

        /// <summary>Appends a composed statement whose reader reads the users, then the counts.</summary>
        /// <param name="batch">The batch.</param>
        /// <param name="draft">The statement's draft.</param>
        /// <param name="text">The statement's text.</param>
        /// <param name="idempotent">Whether running the statement twice does what running it once does.</param>
        /// <param name="result">The result the reader completes.</param>
        private static void Append(DataBatch batch, StatementDraft draft, string text, bool idempotent, BatchResult<AssignmentOutcome> result)
        {
            int ordinal = draft.Ordinal;
            HashSet<TableName> writes = [Assignments];
            batch.Append(draft, text, writes, idempotent, reader: async (cursor, cancellationToken) =>
            {
                // --- The users, in the order returned ---
                DbDataReader users = await cursor.NextAsync(ordinal, cancellationToken).ConfigureAwait(false);
                List<int> userIds = [];
                while (await users.ReadAsync(cancellationToken).ConfigureAwait(false))
                {
                    userIds.Add(users.GetInt32(0));
                }

                cursor.CountRows(userIds.Count);

                // --- The counts, one row per resource the statement named ---
                DbDataReader counts = await cursor.NextAsync(ordinal, cancellationToken).ConfigureAwait(false);
                List<AssignmentCount> written = [];
                while (await counts.ReadAsync(cancellationToken).ConfigureAwait(false))
                {
                    written.Add(new AssignmentCount(counts.GetString(0), counts.GetInt32(1), counts.GetInt32(2)));
                }

                cursor.CountRows(written.Count);
                cursor.Complete(result, new AssignmentOutcome(written, userIds));
            });
        }
    }
}
