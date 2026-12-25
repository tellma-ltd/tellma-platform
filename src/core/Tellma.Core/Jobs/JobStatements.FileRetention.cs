// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Data.Common;
using System.Globalization;
using System.Text;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Data.Batches;

namespace Tellma.Core.Jobs
{
    // Spec 0020 §14.4, spec 0019 §12.1 and spec 0026 §12.8: the file retention's read of one page of
    // expired rows, the cut-off taken from the database clock inside the statement. The page seeks the
    // table's ExpiresAt index in expiry order, so the oldest rows go first; an import whose job may
    // still run is left out, and a pass after its job ends deletes it. The read writes nothing: each
    // page is deleted through its table's stack, whose blob capture releases the files.
    internal static partial class JobStatements
    {
        /// <summary>The most rows one page of the file retention reads and deletes.</summary>
        public const int FileRetentionPageSize = 500;

        /// <summary>The exports' table.</summary>
        public static TableName Exports { get; } = new("core", "Exports");

        /// <summary>The imports' table.</summary>
        public static TableName Imports { get; } = new("core", "Imports");

        /// <summary>The support requests' table.</summary>
        public static TableName SupportRequests { get; } = new("core", "SupportRequests");

        /// <summary>
        ///     Appends the read of one page of the file retention: the ids of up to
        ///     <see cref="FileRetentionPageSize" /> rows of the target's table whose expiry has passed on
        ///     the database clock, oldest expiry first; for the imports, only those whose job, if any,
        ///     has ended.
        /// </summary>
        /// <param name="batch">The read batch.</param>
        /// <param name="target">The table the page reads.</param>
        /// <returns>The ids, once the batch executed and the statement ran.</returns>
        /// <exception cref="ArgumentOutOfRangeException"><paramref name="target" /> is not a defined table.</exception>
        public static BatchResult<IReadOnlyList<int>> FileRetentionPage(DataBatch batch, FileRetentionTarget target)
        {
            ArgumentNullException.ThrowIfNull(batch);
            TableName table = target switch
            {
                FileRetentionTarget.Exports => Exports,
                FileRetentionTarget.Imports => Imports,
                FileRetentionTarget.SupportRequests => SupportRequests,
                _ => throw new ArgumentOutOfRangeException(nameof(target), target, "The file retention reads the exports, the imports and the support requests."),
            };

            BatchResult<IReadOnlyList<int>> result = new();
            StatementDraft draft = batch.Begin();
            try
            {
                // --- The page: a seek on the table's ExpiresAt index, the import's live job a residual ---
                StringBuilder text = new();
                _ = text.Append(CultureInfo.InvariantCulture, $"SELECT TOP ({FileRetentionPageSize}) [r].[Id]\n")
                    .Append(CultureInfo.InvariantCulture, $"FROM {table.Delimited} AS [r]\n")
                    .Append("WHERE [r].[ExpiresAt] < SYSUTCDATETIME()");
                if (target == FileRetentionTarget.Imports)
                {
                    _ = text.Append(CultureInfo.InvariantCulture, $"\n  AND NOT EXISTS (SELECT 1 FROM {Jobs.Delimited} AS [j] WHERE [j].[Id] = [r].[JobId] AND [j].[Status] IN ({ActiveStatuses}))");
                }

                _ = text.Append("\nORDER BY [r].[ExpiresAt], [r].[Id];");

                // --- The reader: the ids ---
                int ordinal = draft.Ordinal;
                batch.Append(draft, text.ToString(), writes: null, idempotent: true, reader: async (cursor, cancellationToken) =>
                {
                    DbDataReader set = await cursor.NextAsync(ordinal, cancellationToken).ConfigureAwait(false);
                    List<int> ids = [];
                    while (await set.ReadAsync(cancellationToken).ConfigureAwait(false))
                    {
                        ids.Add(set.GetInt32(0));
                    }

                    cursor.CountRows(ids.Count);
                    cursor.Complete(result, ids);
                });
                return result;
            }
            catch
            {
                batch.Discard(draft);
                throw;
            }
        }
    }
}
