// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Logging;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Jobs;

namespace Tellma.Core.Jobs
{
    // Spec 0020 §14.4: the nightly file retention, at 04:00 after the other retentions, as the system
    // user of its built-in schedule. The exports, then the imports, then the support requests: each
    // page reads up to 500 ids of rows whose expiry passed on the database clock (an import whose job
    // may still run left out, so a pass after its job ends deletes it), then deletes them through the
    // table's stack, so the stack's delete rules run and the blob capture releases the files in the
    // delete's transaction, for the sweep to reclaim. Each page commits on its own and reports the
    // counts so far, until a page is short. A row that changes between a page's read and its delete
    // (its owner deletes it, or an administrator retries an import's job) refuses the delete, so the
    // page is read again, once, before the refusal stands.
    /// <summary>
    ///     Deletes the expired exports, imports and support requests, releasing their files; an import
    ///     whose job may still run is kept until its job ends.
    /// </summary>
    /// <param name="pages">Reads each page and deletes it through its table's stack.</param>
    /// <param name="loggers">Creates the job machinery's logger.</param>
    [JobHandler(Key, RunsWhenReadOnly = true)]
    internal sealed class FileRetentionHandler(IFileRetentionPages pages, ILoggerFactory loggers) : IJobHandler
    {
        /// <summary>The handler's key, which its built-in schedule names.</summary>
        public const string Key = "core.file-retention";

        /// <summary>The handler's built-in schedule: its id in the platform's reserved band.</summary>
        public const int ScheduleId = 3;

        /// <summary>The built-in schedule's expression: every day at 04:00, after the other retentions.</summary>
        public const string Cron = "0 4 * * *";

        /// <summary>The key of the progress message, whose arguments count the exports, imports and support requests deleted so far.</summary>
        public const string ProgressKey = "Jobs.FileRetentionProgress";

        /// <summary>The most rows one page deletes.</summary>
        public const int PageSize = JobStatements.FileRetentionPageSize;

        /// <summary>The tables, in the order the run deletes from them.</summary>
        private static readonly FileRetentionTarget[] Targets = [FileRetentionTarget.Exports, FileRetentionTarget.Imports, FileRetentionTarget.SupportRequests];

        /// <summary>Reports a page read again.</summary>
        private readonly ILogger _logger = loggers.CreateLogger(JobsLog.Category);

        /// <inheritdoc />
        public async Task ExecuteAsync(JobBatch<Job> batch)
        {
            ArgumentNullException.ThrowIfNull(batch);

            foreach (JobItem<Job> item in batch.Items)
            {
                // --- Each table in turn, pages until one is short; each read, deleted, counted and reported ---
                int[] deleted = new int[Targets.Length];
                for (int index = 0; index < Targets.Length; index++)
                {
                    while (true)
                    {
                        item.CancellationToken.ThrowIfCancellationRequested();
                        (int read, int count) = await PageAsync(Targets[index], item.CancellationToken).ConfigureAwait(false);
                        deleted[index] += count;
                        Report(item, deleted);

                        // A full page that deleted nothing would read the same page again forever.
                        if (read < PageSize || count == 0)
                        {
                            break;
                        }
                    }
                }
            }
        }

        /// <summary>Reads one page of a table's ids and deletes them, reading the page again once should a row change in between.</summary>
        /// <param name="target">The table.</param>
        /// <param name="cancellationToken">Cancels the read and the delete's rounds.</param>
        /// <returns>How many ids the last read returned, and how many rows the page deleted.</returns>
        private async Task<(int Read, int Deleted)> PageAsync(FileRetentionTarget target, CancellationToken cancellationToken)
        {
            IReadOnlyList<int> ids = await pages.ReadAsync(target, cancellationToken).ConfigureAwait(false);
            if (ids.Count == 0)
            {
                return (0, 0);
            }

            try
            {
                return (ids.Count, await DeleteAsync(target, ids, cancellationToken).ConfigureAwait(false));
            }
            catch (Exception refused) when (refused is ValidationException or NotFoundException)
            {
                JobsLog.FileRetentionPageReread(_logger, refused, target, ids.Count);
            }

            // --- The page again, as it stands now; a second refusal fails the run ---
            ids = await pages.ReadAsync(target, cancellationToken).ConfigureAwait(false);
            return ids.Count == 0
                ? (0, 0)
                : (ids.Count, await DeleteAsync(target, ids, cancellationToken).ConfigureAwait(false));
        }

        // Spec 0020 §3.4 fails a job whose write may have committed, since a new run could repeat it.
        // Here a repeat is harmless: the next attempt reads each page afresh, and finds only the rows
        // that are still there.
        /// <summary>Deletes one page, a delete that may have committed ending the attempt as an ordinary failure of the database, which is retried.</summary>
        /// <param name="target">The table.</param>
        /// <param name="ids">The page's ids.</param>
        /// <param name="cancellationToken">Cancels the delete's rounds.</param>
        /// <returns>How many rows were deleted.</returns>
        private async Task<int> DeleteAsync(FileRetentionTarget target, IReadOnlyList<int> ids, CancellationToken cancellationToken)
        {
            try
            {
                return await pages.DeleteAsync(target, ids, cancellationToken).ConfigureAwait(false);
            }
            catch (DependencyUnavailableException unknown) when (unknown.IsCommitUnknown)
            {
                throw new DependencyUnavailableException(unknown.Dependency, retryAfter: null, unknown);
            }
        }

        /// <summary>Reports the run's counts so far.</summary>
        /// <param name="item">The job item.</param>
        /// <param name="deleted">The rows deleted so far, by table in the order of <see cref="Targets" />.</param>
        private static void Report(JobItem<Job> item, int[] deleted)
        {
            item.Progress.Report(
                null,
                new JobMessage(ProgressKey, new Dictionary<string, object?>(StringComparer.Ordinal)
                {
                    ["exports"] = deleted[0],
                    ["imports"] = deleted[1],
                    ["supportRequests"] = deleted[2],
                }),
                null);
        }
    }
}
