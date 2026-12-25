// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Testing;
using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Jobs;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Data.Batches;
using Tellma.Core.Jobs;
using Tellma.Core.Tests.Access;
using Tellma.Core.Tests.Data.Batches;
using Tellma.Core.Tests.Infrastructure;

namespace Tellma.Core.Tests.Jobs
{
    /// <summary>
    ///     The nightly file retention as Core contributes it: its handler options, its built-in
    ///     schedule and the schedule rows it seeds; the golden text of each table's page read; and,
    ///     over fake pages, the run's paging: the exports, then the imports, then the support
    ///     requests, each until a page is short, a full page that deleted nothing ending its table,
    ///     a refused delete read again once, a second refusal failing the run, and a requested cancel
    ///     honoured between pages.
    /// </summary>
    public sealed class FileRetentionHandlerTests : IDisposable
    {
        /// <summary>Collects the handler's logs.</summary>
        private readonly FakeLoggerProvider _logs = new();

        /// <summary>The pages, which answer from a script and record each call.</summary>
        private readonly ScriptedPages _pages = new();

        /// <summary>The progress the handler reports, recorded.</summary>
        private readonly RecordingProgress _progress = new();

        /// <summary>A batch harness with Core's table types.</summary>
        private readonly BatchHarness _harness = new();

        /// <summary>The cancellation token of the running test.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        /// <inheritdoc />
        public void Dispose()
        {
            _harness.Dispose();
            _logs.Dispose();
        }

        // --- The registration ---

        [Fact]
        public void The_handler_runs_one_job_at_a_time_on_a_read_only_tenant_with_the_default_lease_and_attempts()
        {
            using ServiceProvider provider = TestComposition.Compose(static _ => { }).BuildServiceProvider();

            Assert.True(provider.GetRequiredService<JobHandlerRegistry>().TryFind(FileRetentionHandler.Key, out JobHandlerRegistration? handler));
            Assert.Equal("core.file-retention", handler.Key);
            Assert.Equal(typeof(FileRetentionHandler), handler.HandlerType);
            Assert.Null(handler.EntityType);
            Assert.Equal(
                (1, 300, 5, 1, true, false, false, false),
                (handler.Options.BatchSize, handler.Options.LeaseSeconds, handler.Options.MaxAttempts, handler.Options.MaxConcurrency,
                    handler.Options.RunsWhenReadOnly, handler.Options.Schedulable, handler.Options.CommitsInSteps, handler.Options.InboxOnlyFailureNotices));
        }

        [Fact]
        public void Its_built_in_schedule_comes_with_every_composition_at_four_in_the_morning_in_the_platforms_band()
        {
            using ServiceProvider provider = TestComposition.Compose(static _ => { }).BuildServiceProvider();
            IReadOnlyList<BuiltInScheduleSeed> seeds = provider.GetRequiredService<JobHandlerRegistry>().BuiltInSchedules;

            Assert.Equal((3, "core.file-retention", "0 4 * * *"), (FileRetentionHandler.ScheduleId, FileRetentionHandler.Key, FileRetentionHandler.Cron));
            Assert.Contains(new BuiltInScheduleSeed(3, "core.file-retention", "0 4 * * *", null, null), seeds);
            Assert.Equal(500, FileRetentionHandler.PageSize);
        }

        [Fact]
        public void Its_built_in_seeds_a_schedule_row_run_by_the_system_user_that_skips_overlaps_and_coalesces_missed_runs()
        {
            using AccessModel model = new();

            IDictionary<string, object?> row = Assert.Single(model.Table("Schedules").GetSeedData(), static row => Equals(row["Id"], FileRetentionHandler.ScheduleId));
            Assert.Equal(
                ("core.file-retention", "core.file-retention", "core.file-retention", "0 4 * * *"),
                (row["HandlerKey"], row["Code"], row["Name1"], row["CronExpression"]));
            Assert.Equal(
                (MissedPolicy.Coalesce, OverlapPolicy.Skip, WellKnownIds.SystemUserId, true),
                (row["MissedPolicy"], row["OverlapPolicy"], row["RunAsUserId"], row["IsActive"]));
            _ = Assert.Single(model.Table("ScheduleStates").GetSeedData(), static state => Equals(state["ScheduleId"], FileRetentionHandler.ScheduleId));
        }

        // --- The page reads ---

        [Fact]
        public void An_export_page_reads_a_page_of_the_expired_rows_oldest_expiry_first_and_writes_nothing()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Read);

            BatchResult<IReadOnlyList<int>> page = JobStatements.FileRetentionPage(batch, FileRetentionTarget.Exports);

            BatchStatement statement = Assert.Single(batch.Statements);
            Assert.Equal(
                """
                SELECT TOP (500) [r].[Id]
                FROM [core].[Exports] AS [r]
                WHERE [r].[ExpiresAt] < SYSUTCDATETIME()
                ORDER BY [r].[ExpiresAt], [r].[Id];
                """,
                statement.Text,
                ignoreLineEndingDifferences: true);
            AssertReadOnly(statement);
            Assert.False(page.IsCompleted);
        }

        [Fact]
        public void An_import_page_leaves_out_every_expired_import_whose_job_may_still_run()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Read);

            _ = JobStatements.FileRetentionPage(batch, FileRetentionTarget.Imports);

            BatchStatement statement = Assert.Single(batch.Statements);
            Assert.Equal(
                """
                SELECT TOP (500) [r].[Id]
                FROM [core].[Imports] AS [r]
                WHERE [r].[ExpiresAt] < SYSUTCDATETIME()
                  AND NOT EXISTS (SELECT 1 FROM [core].[Jobs] AS [j] WHERE [j].[Id] = [r].[JobId] AND [j].[Status] IN ('Pending', 'Running', 'Held', 'PendingConfirmation'))
                ORDER BY [r].[ExpiresAt], [r].[Id];
                """,
                statement.Text,
                ignoreLineEndingDifferences: true);
            AssertReadOnly(statement);
        }

        [Fact]
        public void A_support_request_page_reads_a_page_of_the_expired_requests()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Read);

            _ = JobStatements.FileRetentionPage(batch, FileRetentionTarget.SupportRequests);

            BatchStatement statement = Assert.Single(batch.Statements);
            Assert.Equal(
                """
                SELECT TOP (500) [r].[Id]
                FROM [core].[SupportRequests] AS [r]
                WHERE [r].[ExpiresAt] < SYSUTCDATETIME()
                ORDER BY [r].[ExpiresAt], [r].[Id];
                """,
                statement.Text,
                ignoreLineEndingDifferences: true);
            AssertReadOnly(statement);
        }

        [Fact]
        public void A_target_outside_the_three_tables_is_refused_before_anything_is_appended()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Read);

            _ = Assert.Throws<ArgumentOutOfRangeException>(() => JobStatements.FileRetentionPage(batch, (FileRetentionTarget)3));

            Assert.Empty(batch.Statements);
        }

        // --- The run ---

        [Fact]
        public async Task Each_table_is_read_and_deleted_page_by_page_until_a_short_page_and_the_counts_so_far_reported_after_each()
        {
            _pages.Reads[FileRetentionTarget.Exports].Enqueue(Ids(1, FileRetentionHandler.PageSize));
            _pages.Reads[FileRetentionTarget.Exports].Enqueue(Ids(1001, 2));
            _pages.Reads[FileRetentionTarget.Imports].Enqueue(Ids(1, 3));
            _pages.Reads[FileRetentionTarget.SupportRequests].Enqueue(Ids(1, FileRetentionHandler.PageSize));
            _pages.Reads[FileRetentionTarget.SupportRequests].Enqueue(Ids(1001, FileRetentionHandler.PageSize));

            await Handler().ExecuteAsync(Batch());

            // --- The exports in two pages, the imports in one, the support requests in two full pages and an empty one ---
            Assert.Equal(
            [
                "read Exports", "delete Exports 500", "read Exports", "delete Exports 2",
                "read Imports", "delete Imports 3",
                "read SupportRequests", "delete SupportRequests 500", "read SupportRequests", "delete SupportRequests 500", "read SupportRequests",
            ],
                _pages.Calls);
            Assert.Equal([(500, 0, 0), (502, 0, 0), (502, 3, 0), (502, 3, 500), (502, 3, 1000), (502, 3, 1000)], _progress.Counts);
            Assert.Equal(FileRetentionHandler.ProgressKey, Assert.Single(_progress.Keys.Distinct()));
        }

        [Fact]
        public async Task A_full_page_that_deleted_nothing_ends_its_table_rather_than_being_read_again_and_the_next_table_follows()
        {
            _pages.Reads[FileRetentionTarget.Exports].Enqueue(Ids(1, FileRetentionHandler.PageSize));
            _pages.Deletes.Enqueue(static _ => 0);
            _pages.Reads[FileRetentionTarget.Imports].Enqueue(Ids(1, 1));

            await Handler().ExecuteAsync(Batch());

            Assert.Equal(["read Exports", "delete Exports 500", "read Imports", "delete Imports 1", "read SupportRequests"], _pages.Calls);
            Assert.Equal([(0, 0, 0), (0, 1, 0), (0, 1, 0)], _progress.Counts);
        }

        [Fact]
        public async Task A_refused_delete_reads_the_page_once_more_and_deletes_it_as_it_stands_now()
        {
            // The import whose job an administrator retried after the read is left out of the second read.
            _pages.Reads[FileRetentionTarget.Imports].Enqueue(Ids(1, 4));
            _pages.Reads[FileRetentionTarget.Imports].Enqueue(Ids(2, 3));
            _pages.Deletes.Enqueue(static _ => throw Refusal());

            await Handler().ExecuteAsync(Batch());

            Assert.Equal(["read Exports", "read Imports", "delete Imports 4", "read Imports", "delete Imports 3", "read SupportRequests"], _pages.Calls);
            Assert.Equal([(0, 0, 0), (0, 3, 0), (0, 3, 0)], _progress.Counts);
            FakeLogRecord reread = Assert.Single(_logs.Collector.GetSnapshot(), static record => record.Id.Name == "FileRetentionPageReread");
            Assert.IsType<ValidationException>(reread.Exception);
            Assert.Equal(LogLevel.Information, reread.Level);
            Assert.Contains("4 row(s) of Imports", reread.Message, StringComparison.Ordinal);
        }

        [Fact]
        public async Task A_row_deleted_by_its_owner_after_the_read_has_the_page_read_again_and_a_page_now_empty_ends_the_table()
        {
            _pages.Reads[FileRetentionTarget.Exports].Enqueue(Ids(7, 1));
            _pages.Deletes.Enqueue(static ids => throw new NotFoundException("core.Export", [ids[0].ToString(CultureInfo.InvariantCulture)]));

            await Handler().ExecuteAsync(Batch());

            Assert.Equal(["read Exports", "delete Exports 1", "read Exports", "read Imports", "read SupportRequests"], _pages.Calls);
            Assert.Equal([(0, 0, 0), (0, 0, 0), (0, 0, 0)], _progress.Counts);
            Assert.IsType<NotFoundException>(Assert.Single(_logs.Collector.GetSnapshot(), static record => record.Id.Name == "FileRetentionPageReread").Exception);
        }

        [Fact]
        public async Task A_delete_refused_again_after_the_page_was_read_again_fails_the_run()
        {
            _pages.Reads[FileRetentionTarget.SupportRequests].Enqueue(Ids(1, 4));
            _pages.Reads[FileRetentionTarget.SupportRequests].Enqueue(Ids(1, 4));
            _pages.Deletes.Enqueue(static ids => throw new NotFoundException("core.SupportRequest", [ids[0].ToString(CultureInfo.InvariantCulture)]));
            _pages.Deletes.Enqueue(static _ => throw Refusal());

            _ = await Assert.ThrowsAsync<ValidationException>(() => Handler().ExecuteAsync(Batch()));

            Assert.Equal(["read Exports", "read Imports", "read SupportRequests", "delete SupportRequests 4", "read SupportRequests", "delete SupportRequests 4"], _pages.Calls);
            Assert.Equal([(0, 0, 0), (0, 0, 0)], _progress.Counts);
        }

        [Fact]
        public async Task A_delete_that_may_have_committed_ends_the_run_as_an_ordinary_failure_which_is_retried()
        {
            _pages.Reads[FileRetentionTarget.Exports].Enqueue(Ids(1, 2));
            _pages.Deletes.Enqueue(static _ => throw DependencyUnavailableException.CommitUnknown("database", new TimeoutException()));

            DependencyUnavailableException failed = await Assert.ThrowsAsync<DependencyUnavailableException>(() => Handler().ExecuteAsync(Batch()));

            Assert.Equal(("database", false), (failed.Dependency, failed.IsCommitUnknown));
            Assert.Equal(["read Exports", "delete Exports 2"], _pages.Calls);
        }

        [Fact]
        public async Task Any_other_failure_of_a_delete_fails_the_run_without_reading_the_page_again()
        {
            _pages.Reads[FileRetentionTarget.Exports].Enqueue(Ids(1, 2));
            _pages.Deletes.Enqueue(static _ => throw new InvalidOperationException("The database is gone."));

            _ = await Assert.ThrowsAsync<InvalidOperationException>(() => Handler().ExecuteAsync(Batch()));

            Assert.Equal(["read Exports", "delete Exports 2"], _pages.Calls);
            Assert.Empty(_logs.Collector.GetSnapshot());
        }

        [Fact]
        public async Task A_requested_cancel_stops_the_run_before_its_next_page()
        {
            using var cancel = CancellationTokenSource.CreateLinkedTokenSource(Token);
            _pages.Reads[FileRetentionTarget.Exports].Enqueue(Ids(1, FileRetentionHandler.PageSize));
            _pages.Reads[FileRetentionTarget.Exports].Enqueue(Ids(1001, FileRetentionHandler.PageSize));
            _pages.Deletes.Enqueue(ids =>
            {
                cancel.Cancel();
                return ids.Count;
            });

            _ = await Assert.ThrowsAnyAsync<OperationCanceledException>(() => Handler().ExecuteAsync(Batch(cancel.Token)));

            // The committed page is counted and reported; no later page is read.
            Assert.Equal(["read Exports", "delete Exports 500"], _pages.Calls);
            Assert.Equal([(500, 0, 0)], _progress.Counts);
        }

        /// <summary>The handler over the fakes.</summary>
        /// <returns>The handler.</returns>
        private FileRetentionHandler Handler()
        {
            return new FileRetentionHandler(_pages, new LoggerFactory([_logs]));
        }

        /// <summary>The run's batch: one item, the scheduled job, reporting to the recorded progress.</summary>
        /// <param name="cancellationToken">The item's token; the test's when none.</param>
        /// <returns>The batch.</returns>
        private JobBatch<Job> Batch(CancellationToken? cancellationToken = null)
        {
            Job job = new() { Id = 1, HandlerKey = FileRetentionHandler.Key, Attempts = 1 };
            JobItem<Job> item = new() { Job = job, Item = job, Progress = _progress, CancellationToken = cancellationToken ?? Token };
            return new JobBatch<Job> { Items = [item], Batch = Refusing.Of<IDataBatch>() };
        }

        /// <summary>A run of consecutive ids.</summary>
        /// <param name="first">The first id.</param>
        /// <param name="count">How many.</param>
        /// <returns>The ids.</returns>
        private static int[] Ids(int first, int count)
        {
            return [.. Enumerable.Range(first, count)];
        }

        /// <summary>The imports' refusal of a row whose job may run again since its page was read.</summary>
        /// <returns>The refusal.</returns>
        private static ValidationException Refusal()
        {
            return new ValidationException([new ValidationError(ValidationPath.Root, ExcelErrorCodes.ImportsJobActive, new Dictionary<string, object?>())]);
        }

        /// <summary>Asserts a page read writes nothing, may run twice and reads its ids.</summary>
        /// <param name="statement">The statement.</param>
        private static void AssertReadOnly(BatchStatement statement)
        {
            Assert.Empty(statement.Writes);
            Assert.True(statement.MayRunTwice);
            Assert.NotNull(statement.Reader);
            Assert.Empty(statement.Parameters);
        }

        /// <summary>Pages that answer each read and each delete from a script, recording each call.</summary>
        private sealed class ScriptedPages : IFileRetentionPages
        {
            /// <summary>The pages each table's reads answer, in order; an empty page once they run out.</summary>
            public Dictionary<FileRetentionTarget, Queue<int[]>> Reads { get; } = Enum.GetValues<FileRetentionTarget>().ToDictionary(static target => target, static _ => new Queue<int[]>());

            /// <summary>What the deletes do with their ids, in order; each deletes every id once they run out.</summary>
            public Queue<Func<IReadOnlyList<int>, int>> Deletes { get; } = new();

            /// <summary>Each call: a read with its table, or a delete with its table and how many ids it named.</summary>
            public List<string> Calls { get; } = [];

            /// <inheritdoc />
            public Task<IReadOnlyList<int>> ReadAsync(FileRetentionTarget target, CancellationToken cancellationToken)
            {
                Calls.Add($"read {target}");
                return Task.FromResult<IReadOnlyList<int>>(Reads[target].TryDequeue(out int[]? page) ? page : []);
            }

            /// <inheritdoc />
            public Task<int> DeleteAsync(FileRetentionTarget target, IReadOnlyList<int> ids, CancellationToken cancellationToken)
            {
                Calls.Add(string.Create(CultureInfo.InvariantCulture, $"delete {target} {ids.Count}"));
                return Task.FromResult(Deletes.TryDequeue(out Func<IReadOnlyList<int>, int>? delete) ? delete(ids) : ids.Count);
            }
        }

        /// <summary>A progress that records the counts each report carries.</summary>
        private sealed class RecordingProgress : IJobProgress
        {
            /// <summary>The exports, imports and support requests deleted so far, by report.</summary>
            public List<(int Exports, int Imports, int SupportRequests)> Counts { get; } = [];

            /// <summary>The message key of each report.</summary>
            public List<string> Keys { get; } = [];

            /// <inheritdoc />
            public void Report(byte? percent, JobMessage? message, object? state)
            {
                Assert.Null(percent);
                Assert.Null(state);
                Keys.Add(message!.Key);
                Counts.Add(((int)message.Arguments["exports"]!, (int)message.Arguments["imports"]!, (int)message.Arguments["supportRequests"]!));
            }

            /// <inheritdoc />
            public Task FlushAsync(CancellationToken cancellationToken = default)
            {
                return Task.CompletedTask;
            }

            /// <inheritdoc />
            public void Append(IDataBatch batch, byte? percent, JobMessage? message, object? state)
            {
            }
        }
    }
}
