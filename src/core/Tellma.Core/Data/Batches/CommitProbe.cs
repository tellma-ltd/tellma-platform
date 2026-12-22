// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using System.Data;
using System.Globalization;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.TableTypes;
using Tellma.Core.Data.TableTypes;

namespace Tellma.Core.Data.Batches
{
    // The probe is spec 0012 §6.5's, with FORCESEEK added: a locking scan would wait on every row a
    // concurrent writer holds, not only on the first attempt's keys.
    /// <summary>
    ///     Answers whether a persist round trip that lost its connection committed: the rows it
    ///     inserted into its first root table exist exactly when it did, because a batch commits as
    ///     one transaction. The probe reads them under <c>READCOMMITTEDLOCK</c>, so while the first
    ///     attempt still runs on the server, holding its inserted keys under exclusive locks, the
    ///     probe waits for it to commit or roll back instead of reading past it as read-committed
    ///     snapshot would. It seeks the primary key (<c>FORCESEEK</c>), so it waits only on those
    ///     keys and never on the rows other writers hold.
    /// </summary>
    /// <remarks>
    ///     A batch may leave out a row whose reference is gone (<see cref="LeftOutRows" />), so finding
    ///     none of the rows does not by itself prove that it did not commit. The probe then also asks
    ///     whether a referenced row still exists. Ids are never reused, so such a row existed whenever
    ///     the batch ran, and the row that references it would have been written. That read comes
    ///     second, in a statement of its own: a reference gone between the two reads counts as gone.
    ///     It takes no locking hint, or it could wait on the very lock the batch timed out on.
    /// </remarks>
    internal sealed class CommitProbe
    {
        /// <summary>The name the probe binds the ids under.</summary>
        public static readonly string IdsName = ReservedSqlNames.Statement(0, ReservedSqlNames.StatementNames.TableValued(0));

        /// <summary>The name the probe binds the ids of the referenced rows under.</summary>
        public static readonly string ReferencesName = ReservedSqlNames.Statement(0, ReservedSqlNames.StatementNames.TableValued(1));

        /// <summary>Why the batch may have left rows out; null when it writes every row it declared.</summary>
        private readonly LeftOutRows? _leftOut;

        /// <summary>Creates the probe; see <see cref="ForIds(TableName, IReadOnlyList{int}, TableTypeBinder, LeftOutRows)" />.</summary>
        /// <param name="table">The root table.</param>
        /// <param name="count">How many distinct ids it probes for.</param>
        /// <param name="parameter">Creates the ids' parameter for one command.</param>
        /// <param name="leftOut">Why the batch may have left rows out; null when it writes them all.</param>
        /// <param name="binder">The table-type binder.</param>
        private CommitProbe(TableName table, int count, Func<SqlParameter> parameter, LeftOutRows? leftOut, TableTypeBinder binder)
        {
            Table = table;
            Count = count;
            Parameter = parameter;
            _leftOut = leftOut;
            Text = $"SELECT COUNT_BIG(*) FROM {table.Delimited} WITH (READCOMMITTEDLOCK, FORCESEEK) WHERE [Id] IN (SELECT [Id] FROM {IdsName});";

            // --- The second read, needed only when any of the rows may have been left out ---
            if (leftOut is { AnyUnconditional: false })
            {
                References = ReferencesParameter(leftOut, binder);
                Text += $"\nSELECT CASE WHEN EXISTS (SELECT 1 FROM {leftOut.Target.Delimited} WHERE [Id] IN (SELECT [Id] FROM {ReferencesName})) THEN 1 ELSE 0 END;";
            }
        }

        /// <summary>The root table the batch inserted into.</summary>
        public TableName Table { get; }

        /// <summary>How many distinct ids the batch inserted.</summary>
        public int Count { get; }

        /// <summary>Whether the batch may have left some of the rows out, so any row found proves the commit.</summary>
        public bool Partial => _leftOut is not null;

        /// <summary>The probe's text: one autocommit statement, and a second one when the batch may have left every row out.</summary>
        public string Text { get; }

        /// <summary>Creates the ids' parameter for one command.</summary>
        public Func<SqlParameter> Parameter { get; }

        /// <summary>Creates the referenced ids' parameter for one command; null when the probe does not read them.</summary>
        public Func<SqlParameter>? References { get; }

        /// <summary>A probe for the <c>int</c> ids a batch inserted into a root table.</summary>
        /// <param name="table">The root table.</param>
        /// <param name="ids">The ids, at least one.</param>
        /// <param name="binder">The table-type binder.</param>
        /// <param name="leftOut">Why the batch may leave rows out; null when it writes them all.</param>
        /// <returns>The probe.</returns>
        public static CommitProbe ForIds(TableName table, IReadOnlyList<int> ids, TableTypeBinder binder, LeftOutRows? leftOut = null)
        {
            ArgumentNullException.ThrowIfNull(table);
            ArgumentNullException.ThrowIfNull(ids);
            ArgumentNullException.ThrowIfNull(binder);
            ArgumentOutOfRangeException.ThrowIfZero(ids.Count);

            List<IdList> rows = [.. ids.Distinct().Select(static id => new IdList { Id = id })];
            TableTypeBinding binding = binder.Binding(typeof(IdList));
            return new CommitProbe(table, rows.Count, () => binding.Parameter(IdsName, rows), leftOut, binder);
        }

        /// <summary>A probe for the <c>bigint</c> ids a batch inserted into a root table.</summary>
        /// <param name="table">The root table.</param>
        /// <param name="ids">The ids, at least one.</param>
        /// <param name="binder">The table-type binder.</param>
        /// <param name="leftOut">Why the batch may leave rows out; null when it writes them all.</param>
        /// <returns>The probe.</returns>
        public static CommitProbe ForIds(TableName table, IReadOnlyList<long> ids, TableTypeBinder binder, LeftOutRows? leftOut = null)
        {
            ArgumentNullException.ThrowIfNull(table);
            ArgumentNullException.ThrowIfNull(ids);
            ArgumentNullException.ThrowIfNull(binder);
            ArgumentOutOfRangeException.ThrowIfZero(ids.Count);

            List<BigIdList> rows = [.. ids.Distinct().Select(static id => new BigIdList { Id = id })];
            TableTypeBinding binding = binder.Binding(typeof(BigIdList));
            return new CommitProbe(table, rows.Count, () => binding.Parameter(IdsName, rows), leftOut, binder);
        }

        /// <summary>The verdict a count of the inserted rows found gives.</summary>
        /// <param name="found">The rows found.</param>
        /// <param name="expected">The rows the batch inserted.</param>
        /// <returns>
        ///     <see cref="CommitVerdict.Committed" /> when all exist, <see cref="CommitVerdict.NotCommitted" />
        ///     when none does, and <see cref="CommitVerdict.Unknown" /> for a part, which one transaction
        ///     cannot leave and so means the ids were not the batch's own.
        /// </returns>
        public static CommitVerdict Verdict(long found, int expected)
        {
            return found == expected ? CommitVerdict.Committed
                : found == 0 ? CommitVerdict.NotCommitted
                : CommitVerdict.Unknown;
        }

        /// <summary>The verdict for a batch that may have left rows out.</summary>
        /// <param name="found">The rows found.</param>
        /// <param name="anyCertain">Whether at least one of the rows cannot have been left out: it references no row, or one that still exists.</param>
        /// <returns>
        ///     <see cref="CommitVerdict.Committed" /> when any row exists. When none does,
        ///     <see cref="CommitVerdict.NotCommitted" /> if one is certain to have been written by a
        ///     commit, else <see cref="CommitVerdict.Unknown" />: the batch may have left them all out.
        /// </returns>
        public static CommitVerdict PartialVerdict(long found, bool anyCertain)
        {
            return found > 0 ? CommitVerdict.Committed
                : anyCertain ? CommitVerdict.NotCommitted
                : CommitVerdict.Unknown;
        }

        /// <summary>
        ///     Whether an error is the duplicate key of the probed table's primary key: on the re-run
        ///     after a <see cref="CommitVerdict.NotCommitted" /> verdict it means the first attempt
        ///     reached its insert after the probe and committed.
        /// </summary>
        /// <param name="error">The re-run's error.</param>
        /// <returns>True for a 2627 on <c>PK_&lt;Table&gt;</c>.</returns>
        public bool IsOwnPrimaryKeyViolation(SqlErrorInfo error)
        {
            return error.Number == 2627
                && DataErrors.IndexName(error.Number, error.Message) is string index
                && string.Equals(index, $"PK_{Table.Name}", StringComparison.Ordinal);
        }

        /// <summary>Runs the probe as one autocommit round trip.</summary>
        /// <param name="connection">An open connection, not the lost one.</param>
        /// <param name="timeoutSeconds">The command timeout.</param>
        /// <returns>The verdict.</returns>
        public async Task<CommitVerdict> RunAsync(SqlConnection connection, int timeoutSeconds)
        {
            ArgumentNullException.ThrowIfNull(connection);

            // Never cancelled: the answer decides whether a write that may have committed is reported as one.
            await using SqlCommand command = connection.CreateCommand();
            command.CommandType = CommandType.Text;
            command.CommandText = Text;
            command.CommandTimeout = timeoutSeconds;
            _ = command.Parameters.Add(Parameter());
            if (References is not null)
            {
                _ = command.Parameters.Add(References());
            }

            await using SqlDataReader reader = await command.ExecuteReaderAsync(CancellationToken.None).ConfigureAwait(false);
            long found = await ScalarAsync(reader).ConfigureAwait(false);
            if (_leftOut is null)
            {
                return Verdict(found, Count);
            }

            // --- Whether a commit is certain to have written one of the rows ---
            bool certain = _leftOut.AnyUnconditional;
            if (References is not null)
            {
                certain = await reader.NextResultAsync(CancellationToken.None).ConfigureAwait(false)
                    ? await ScalarAsync(reader).ConfigureAwait(false) != 0
                    : throw new InvalidOperationException("The commit probe did not answer whether a referenced row exists.");
            }

            return PartialVerdict(found, certain);
        }

        /// <summary>Creates the parameter of the ids the declared rows reference.</summary>
        /// <param name="leftOut">The references.</param>
        /// <param name="binder">The table-type binder.</param>
        /// <returns>Creates the parameter for one command.</returns>
        private static Func<SqlParameter> ReferencesParameter(LeftOutRows leftOut, TableTypeBinder binder)
        {
            // Bound as the referenced key's own type, so the read seeks it.
            if (leftOut.IsLong)
            {
                List<BigIdList> longs = [.. leftOut.Ids.Distinct().Select(static id => new BigIdList { Id = id })];
                TableTypeBinding big = binder.Binding(typeof(BigIdList));
                return () => big.Parameter(ReferencesName, longs);
            }

            List<IdList> ints = [.. leftOut.Ids.Distinct().Select(static id => new IdList { Id = checked((int)id) })];
            TableTypeBinding binding = binder.Binding(typeof(IdList));
            return () => binding.Parameter(ReferencesName, ints);
        }

        /// <summary>Reads the one value of a result set.</summary>
        /// <param name="reader">The reader, on the set.</param>
        /// <returns>The value.</returns>
        private static async Task<long> ScalarAsync(SqlDataReader reader)
        {
            return await reader.ReadAsync(CancellationToken.None).ConfigureAwait(false)
                ? Convert.ToInt64(reader.GetValue(0), CultureInfo.InvariantCulture)
                : throw new InvalidOperationException("The commit probe returned an empty result.");
        }
    }
}
