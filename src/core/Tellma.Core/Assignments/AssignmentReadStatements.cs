// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Data;
using System.Data.Common;
using System.Globalization;
using System.Text;
using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Access;
using Tellma.Core.Data.Batches;

namespace Tellma.Core.Assignments
{
    // The statements are spec 0028 §4.2 and §4.3, appended on the batch's internal channel: seen
    // writes core.UserStamps, which no stack owns, on the caller's behalf, and the summary declares
    // the users' table the users' entity query restricts on. Each names the caller as the connect
    // prologue declared them (@tm_UserId), so its own predicates are the authorization. Every count
    // and list of the summary is a capped seek on one of the open-row indexes (spec 0028 §2.1), so
    // closed history never lengthens it.
    /// <summary>The tray's fixed statements: the summary of the caller's assignments, and the mark that the tray was seen.</summary>
    internal static class AssignmentReadStatements
    {
        /// <summary>The word the summary's users table is named by, within the statement's namespace.</summary>
        private const string UsersWord = "users";

        /// <summary>The list number of the open rows assigned to the caller.</summary>
        private const byte ToMeList = 0;

        /// <summary>The list number of the open rows the caller assigned to someone else.</summary>
        private const byte ByMeList = 1;

        /// <summary>The open state, as the statements spell it.</summary>
        private static readonly string Open = $"'{nameof(AssignmentState.Open)}'";

        /// <summary>Every column of a row, in the order the summary's list reads them.</summary>
        private static readonly string Columns = string.Join(
            ", ",
            new[]
            {
                nameof(Assignment.Id), nameof(Assignment.Resource), nameof(Assignment.TargetId), nameof(Assignment.State), nameof(Assignment.AssigneeId),
                nameof(Assignment.AssignedById), nameof(Assignment.AssignedAt), nameof(Assignment.IsReturn), nameof(Assignment.Comment),
                nameof(Assignment.CaptionJson), nameof(Assignment.ClosedAt), nameof(Assignment.ClosedById),
            }.Select(static column => $"[a].[{column}]"));

        /// <summary>
        ///     Appends the summary statement: the clock and the caller's seen stamp first, then the
        ///     capped counts, the stamp and the clock, then the newest rows of both lists, and the
        ///     table of the users they name.
        /// </summary>
        /// <remarks>
        ///     The stamp is read in the first statement: under read-committed snapshot every later
        ///     statement sees at least what that stamp covers, so a summary at or after a mark's stamp
        ///     counts nothing the mark covered as new.
        /// </remarks>
        /// <param name="batch">The batch, which carries the caller's connect prologue.</param>
        /// <param name="countCap">The cap of the counts.</param>
        /// <param name="latestCount">How many rows each list holds at most.</param>
        /// <param name="users">The batch-local table of the users the lists name, for the users' entity query.</param>
        /// <returns>The summary's rows, once the batch executed and the statement ran.</returns>
        public static BatchResult<AssignmentsSummaryRows> Summary(DataBatch batch, int countCap, int latestCount, out string users)
        {
            ArgumentNullException.ThrowIfNull(batch);

            BatchResult<AssignmentsSummaryRows> result = new();
            StatementDraft draft = batch.Begin();
            try
            {
                // --- The parameters and the statement's own names ---
                string cap = draft.Scalar(SqlDbType.Int, countCap);
                string latestTop = draft.Scalar(SqlDbType.Int, latestCount);
                string seenAt = draft.Name("seenAt");
                string asOf = draft.Name("asOf");
                string rows = draft.Name("rows");
                users = draft.Name(UsersWord);
                string user = ReservedSqlNames.UserId;
                string assignments = AssignmentStatements.Assignments.Delimited;

                // Each statement names its open-row index: the caller's id is a local the optimizer cannot
                // sniff, so on its averages it may otherwise pick the unfiltered assignee's or assigner's
                // index, whose seek walks every closed row before the open ones. Every predicate implies
                // its index's filter, so the hint always compiles.
                string toMe = $"{assignments} WITH (INDEX([{AssignmentConfiguration.AssigneeOpenIndex}]))";
                string byMe = $"{assignments} WITH (INDEX([{AssignmentConfiguration.AssignerOpenIndex}]))";

                StringBuilder text = new();

                // --- First: the clock that stamps the rows, as early as it can be read, then the seen stamp ---
                _ = text.Append(CultureInfo.InvariantCulture, $"DECLARE {asOf} datetimeoffset(3) = SYSUTCDATETIME();\n");
                _ = text.Append(CultureInfo.InvariantCulture, $"DECLARE {seenAt} datetimeoffset(3) = (SELECT [AssignmentsSeenAt] FROM {UserStampConfiguration.Table.Delimited} WHERE [UserId] = {user});\n");

                // --- The capped counts, each a seek on an open-row index ---
                // The assigner's index is filtered on a non-null assigner, which the explicit test lets
                // every compilation match whatever the caller's id.
                _ = text.Append("SELECT\n")
                    .Append(CultureInfo.InvariantCulture, $"  (SELECT COUNT(*) FROM (SELECT TOP ({cap}) 1 AS [x] FROM {toMe}\n")
                    .Append(CultureInfo.InvariantCulture, $"     WHERE [AssigneeId] = {user} AND [State] = {Open}) AS [o]) AS [Open],\n")
                    .Append(CultureInfo.InvariantCulture, $"  (SELECT COUNT(*) FROM (SELECT TOP ({cap}) 1 AS [x] FROM {toMe}\n")
                    .Append(CultureInfo.InvariantCulture, $"     WHERE [AssigneeId] = {user} AND [State] = {Open} AND [AssignedAt] > COALESCE({seenAt}, '0001-01-01')\n")
                    .Append(CultureInfo.InvariantCulture, $"       AND ([AssignedById] IS NULL OR [AssignedById] <> {user})) AS [n]) AS [New],\n")
                    .Append(CultureInfo.InvariantCulture, $"  (SELECT COUNT(*) FROM (SELECT TOP ({cap}) 1 AS [x] FROM {byMe}\n")
                    .Append(CultureInfo.InvariantCulture, $"     WHERE [AssignedById] = {user} AND [AssignedById] IS NOT NULL AND [State] = {Open} AND [AssigneeId] <> {user}) AS [b]) AS [OpenByMe],\n")
                    .Append(CultureInfo.InvariantCulture, $"  {seenAt} AS [SeenAt], {asOf} AS [AsOf];\n");

                // --- The newest rows of each list, then the rows themselves, then the users they name ---
                _ = text.Append(CultureInfo.InvariantCulture, $"DECLARE {rows} TABLE ([List] tinyint NOT NULL, [Id] int NOT NULL PRIMARY KEY, [UserId] int NULL);\n")
                    .Append(CultureInfo.InvariantCulture, $"INSERT INTO {rows} ([List], [Id], [UserId])\n")
                    .Append(CultureInfo.InvariantCulture, $"SELECT TOP ({latestTop}) {ToMeList}, [Id], [AssignedById] FROM {toMe}\n")
                    .Append(CultureInfo.InvariantCulture, $"WHERE [AssigneeId] = {user} AND [State] = {Open} ORDER BY [AssignedAt] DESC, [Id] DESC;\n")
                    .Append(CultureInfo.InvariantCulture, $"INSERT INTO {rows} ([List], [Id], [UserId])\n")
                    .Append(CultureInfo.InvariantCulture, $"SELECT TOP ({latestTop}) {ByMeList}, [Id], [AssigneeId] FROM {byMe}\n")
                    .Append(CultureInfo.InvariantCulture, $"WHERE [AssignedById] = {user} AND [AssignedById] IS NOT NULL AND [State] = {Open} AND [AssigneeId] <> {user} ORDER BY [AssignedAt] DESC, [Id] DESC;\n")
                    .Append(CultureInfo.InvariantCulture, $"SELECT [r].[List], {Columns}\n")
                    .Append(CultureInfo.InvariantCulture, $"FROM {rows} AS [r] INNER JOIN {assignments} AS [a] ON [a].[Id] = [r].[Id]\n")
                    .Append("ORDER BY [r].[List], [a].[AssignedAt] DESC, [a].[Id] DESC;\n")
                    .Append(CultureInfo.InvariantCulture, $"DECLARE {users} TABLE ([Id] int NOT NULL PRIMARY KEY);\n")
                    .Append(CultureInfo.InvariantCulture, $"INSERT INTO {users} ([Id]) SELECT DISTINCT [UserId] FROM {rows} WHERE [UserId] IS NOT NULL;");

                // --- The reader: the counts and the stamp, then both lists ---
                int ordinal = draft.Ordinal;
                batch.Append(draft, text.ToString(), writes: null, idempotent: true, reader: async (cursor, cancellationToken) =>
                {
                    DbDataReader counts = await cursor.NextAsync(ordinal, cancellationToken).ConfigureAwait(false);
                    if (!await counts.ReadAsync(cancellationToken).ConfigureAwait(false))
                    {
                        throw new InvalidOperationException("The assignments summary's counts returned no row.");
                    }

                    int open = counts.GetInt32(counts.GetOrdinal("Open"));
                    int fresh = counts.GetInt32(counts.GetOrdinal("New"));
                    int openByMe = counts.GetInt32(counts.GetOrdinal("OpenByMe"));
                    int seenOrdinal = counts.GetOrdinal("SeenAt");
                    DateTimeOffset? seen = counts.IsDBNull(seenOrdinal) ? null : counts.GetFieldValue<DateTimeOffset>(seenOrdinal);
                    DateTimeOffset readAt = counts.GetFieldValue<DateTimeOffset>(counts.GetOrdinal("AsOf"));
                    cursor.CountRows(1);

                    (IReadOnlyList<Assignment> toMe, IReadOnlyList<Assignment> byMe) = await ReadListsAsync(cursor, ordinal, cancellationToken).ConfigureAwait(false);
                    cursor.Complete(result, new AssignmentsSummaryRows(open, fresh, openByMe, seen, toMe, byMe, readAt));
                });
                return result;
            }
            catch
            {
                batch.Discard(draft);
                throw;
            }
        }

        /// <summary>Appends the mark that the caller saw the tray: the caller's seen stamp set to the database's clock, and returned.</summary>
        /// <param name="batch">The persist batch, which carries the caller's connect prologue.</param>
        /// <returns>The stamp written, once the batch executed and the statement ran.</returns>
        public static BatchResult<AssignmentsSeenResult> Seen(DataBatch batch)
        {
            ArgumentNullException.ThrowIfNull(batch);

            BatchResult<AssignmentsSeenResult> result = new();
            StatementDraft draft = batch.Begin();
            try
            {
                // --- The stamp, the update, and the stamp with the rows the update changed ---
                string seenAt = draft.Name("seenAt");
                string count = draft.Name(ReservedSqlNames.StatementNames.Count);
                string text = string.Create(
                    CultureInfo.InvariantCulture,
                    $"""
                    DECLARE {seenAt} datetimeoffset(3) = SYSUTCDATETIME();
                    UPDATE {UserStampConfiguration.Table.Delimited} SET [AssignmentsSeenAt] = {seenAt} WHERE [UserId] = {ReservedSqlNames.UserId};
                    DECLARE {count} int = @@ROWCOUNT;
                    SELECT {seenAt} AS [SeenAt], {count} AS [Count];
                    """);

                // --- The reader: the one row of the stamp; a caller with no stamp row stored nothing ---
                int ordinal = draft.Ordinal;
                HashSet<TableName> writes = [UserStampConfiguration.Table];
                batch.Append(draft, text, writes, idempotent: true, reader: async (cursor, cancellationToken) =>
                {
                    DbDataReader set = await cursor.NextAsync(ordinal, cancellationToken).ConfigureAwait(false);
                    if (!await set.ReadAsync(cancellationToken).ConfigureAwait(false))
                    {
                        throw new InvalidOperationException("The assignments seen mark returned no row.");
                    }

                    DateTimeOffset stamp = set.GetFieldValue<DateTimeOffset>(0);
                    if (set.GetInt32(1) == 0)
                    {
                        throw new InvalidOperationException("The caller has no stamp row, so the assignments seen mark stored nothing.");
                    }

                    cursor.CountRows(1);
                    cursor.Complete(result, new AssignmentsSeenResult(stamp));
                });
                return result;
            }
            catch
            {
                batch.Discard(draft);
                throw;
            }
        }

        /// <summary>Reads both lists, every column by name, each newest first.</summary>
        /// <param name="cursor">The round trip's cursor.</param>
        /// <param name="ordinal">The statement's ordinal.</param>
        /// <param name="cancellationToken">Cancels the read.</param>
        /// <returns>The open rows assigned to the caller, then those the caller assigned to someone else.</returns>
        private static async Task<(IReadOnlyList<Assignment> ToMe, IReadOnlyList<Assignment> ByMe)> ReadListsAsync(
            ResultSetCursor cursor, int ordinal, CancellationToken cancellationToken)
        {
            DbDataReader set = await cursor.NextAsync(ordinal, cancellationToken).ConfigureAwait(false);
            int list = set.GetOrdinal("List");
            int id = set.GetOrdinal(nameof(Assignment.Id));
            int resource = set.GetOrdinal(nameof(Assignment.Resource));
            int targetId = set.GetOrdinal(nameof(Assignment.TargetId));
            int state = set.GetOrdinal(nameof(Assignment.State));
            int assigneeId = set.GetOrdinal(nameof(Assignment.AssigneeId));
            int assignedById = set.GetOrdinal(nameof(Assignment.AssignedById));
            int assignedAt = set.GetOrdinal(nameof(Assignment.AssignedAt));
            int isReturn = set.GetOrdinal(nameof(Assignment.IsReturn));
            int comment = set.GetOrdinal(nameof(Assignment.Comment));
            int caption = set.GetOrdinal(nameof(Assignment.CaptionJson));
            int closedAt = set.GetOrdinal(nameof(Assignment.ClosedAt));
            int closedById = set.GetOrdinal(nameof(Assignment.ClosedById));

            List<Assignment> toMe = [];
            List<Assignment> byMe = [];
            while (await set.ReadAsync(cancellationToken).ConfigureAwait(false))
            {
                Assignment row = new()
                {
                    Id = set.GetInt32(id),
                    Resource = set.GetString(resource),
                    TargetId = set.GetInt64(targetId),
                    State = Enum.Parse<AssignmentState>(set.GetString(state)),
                    AssigneeId = set.GetInt32(assigneeId),
                    AssignedById = set.IsDBNull(assignedById) ? null : set.GetInt32(assignedById),
                    AssignedAt = set.GetFieldValue<DateTimeOffset>(assignedAt),
                    IsReturn = set.GetBoolean(isReturn),
                    Comment = set.IsDBNull(comment) ? null : set.GetString(comment),
                    CaptionJson = set.IsDBNull(caption) ? null : set.GetString(caption),
                    ClosedAt = set.IsDBNull(closedAt) ? null : set.GetFieldValue<DateTimeOffset>(closedAt),
                    ClosedById = set.IsDBNull(closedById) ? null : set.GetInt32(closedById),
                };
                (set.GetByte(list) == ToMeList ? toMe : byMe).Add(row);
            }

            cursor.CountRows(toMe.Count + byMe.Count);
            return (toMe, byMe);
        }
    }

    /// <summary>What the summary statement read, before the users' query fills the related entities.</summary>
    /// <param name="Open">The capped count of the open rows assigned to the caller.</param>
    /// <param name="New">The capped count of those new since the seen stamp, assigned by someone else.</param>
    /// <param name="OpenByMe">The capped count of the open rows the caller assigned to someone else.</param>
    /// <param name="SeenAt">The caller's seen stamp, read first; null when never.</param>
    /// <param name="Latest">The newest open rows assigned to the caller, newest first.</param>
    /// <param name="LatestByMe">The newest open rows the caller assigned to someone else, newest first.</param>
    /// <param name="AsOf">The database's clock, read before the rest.</param>
    internal sealed record AssignmentsSummaryRows(
        int Open,
        int New,
        int OpenByMe,
        DateTimeOffset? SeenAt,
        IReadOnlyList<Assignment> Latest,
        IReadOnlyList<Assignment> LatestByMe,
        DateTimeOffset AsOf);
}
