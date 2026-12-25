// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.Metrics.Testing;
using Microsoft.Extensions.Logging.Testing;
using System.Diagnostics;
using System.Diagnostics.Metrics;
using System.Globalization;
using System.Text;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Caching;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Jobs;
using Tellma.Core.Abstractions.Notifications;
using Tellma.Core.Abstractions.Realtime;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Caching;
using Tellma.Core.Crud.Validation;
using Tellma.Core.Data;
using Tellma.Core.Data.Batches;
using Tellma.Core.Jobs;
using Tellma.Testing.Entities;
using static Tellma.Core.IntegrationTests.Jobs.JobRunDatabase;

namespace Tellma.Core.IntegrationTests.Jobs
{
    /// <summary>
    ///     Jobs run end to end against a fixture database, one poll at a time through the test-only
    ///     poll driver: the outcomes each handler ending records, the completion transaction that
    ///     carries the handler's statements and enlisted writes with the outcomes or loses them all,
    ///     the completions no handler runs, the stops, the verdicts a flush's renewal reaches, the
    ///     checkpoints, the warnings a job waits on, and the notices and change events that follow a
    ///     commit. The tests run once with read-committed snapshot on and once with it off.
    /// </summary>
    /// <param name="fixture">The class's database, reset before each test.</param>
    public abstract partial class JobRunTests(JobRunDatabase fixture) : IAsyncLifetime
    {
        /// <summary>The first shipment id the tests store.</summary>
        private const long FirstShipment = 7_000;

        /// <summary>A job id no job carries.</summary>
        private const int MissingJob = 999_999;

        /// <summary>The raw table the handlers' statements write, as a declared write.</summary>
        private static readonly IReadOnlySet<TableName> RunLogWrites = new HashSet<TableName> { new("test", "RunLog") };

        private static CancellationToken Token => TestContext.Current.CancellationToken;

        /// <inheritdoc />
        public async ValueTask InitializeAsync()
        {
            await fixture.ResetAsync();
        }

        /// <inheritdoc />
        public ValueTask DisposeAsync()
        {
            GC.SuppressFinalize(this);
            return ValueTask.CompletedTask;
        }

        [Fact]
        public async Task The_database_reads_committed_rows_as_the_class_requires()
        {
            Assert.Equal(
                fixture.ReadCommittedSnapshot,
                await SqlServerFixture.ScalarAsync<bool>(fixture.ConnectionString, "SELECT [is_read_committed_snapshot_on] FROM sys.databases WHERE [name] = DB_NAME();"));
        }

        // --- End to end ---

        [Fact]
        public async Task A_fixture_handlers_job_runs_from_its_enqueue_through_one_poll_to_success_and_tells_its_requester()
        {
            int id = Assert.Single(await EnqueueAsync(new JobRequest(FixtureJobKeys.Probe, null, null, ActiveUserId, ActiveUserId, null)));

            PolledJob polled = Assert.Single(await PollAsync(FixtureJobKeys.Probe));

            Assert.Equal(new PolledJob(id, FixtureJobKeys.Probe, PolledJobEnd.Completed, JobStatus.Succeeded, null), polled);
            JobRow row = await fixture.JobAsync(id);
            Assert.Equal((nameof(JobStatus.Succeeded), 1, 100, null), (row.Status, row.Attempts, row.ProgressPercent, row.LeaseToken));
            Assert.NotNull(row.CompletedAt);
            Assert.Equal([id], ChangedJobs());

            // --- A second poll finds nothing due ---
            Assert.Empty(await PollAsync(FixtureJobKeys.Probe));
        }

        [Fact]
        public async Task A_handler_reports_progress_flushes_it_and_succeeds_with_its_success_notice_and_one_change_per_write()
        {
            int id = Assert.Single(await EnqueueAsync(new JobRequest(JobRunKeys.Probe, new Pages(3), null, ActiveUserId, ActiveUserId, null)));
            JobRow? flushed = null;
            int pages = 0;
            NotificationRequest shipped = new("test.shipped", [ActiveUserId], null, null, null, null, null);
            fixture.Script.Probe = async (batch, _) =>
            {
                JobItem<Job> item = batch.Single;
                pages = item.Arguments<Pages>().Count;
                item.Progress.Report(40, new JobMessage("Test_Reading"), new Checkpoint(2));
                await item.Progress.FlushAsync(Token);
                flushed = await fixture.JobAsync(id);
                item.NotifyOnSuccess(shipped);
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            // --- The flush wrote the report while the job ran ---
            Assert.Equal(3, pages);
            Assert.NotNull(flushed);
            Assert.Equal((nameof(JobStatus.Running), (byte?)40, "Test_Reading", /*lang=json,strict*/ """{"page":2}"""), (flushed.Status, flushed.ProgressPercent, flushed.ProgressKey, flushed.StateJson));

            // --- The completion kept the checkpoint and raised the success notice with the commit ---
            Assert.Equal(JobStatus.Succeeded, polled.Status);
            JobRow row = await fixture.JobAsync(id);
            Assert.Equal((nameof(JobStatus.Succeeded), (byte?)100, /*lang=json,strict*/ """{"page":2}"""), (row.Status, row.ProgressPercent, row.StateJson));
            Assert.Equal([shipped], fixture.Notices.Raised);
            Assert.Equal([id, id], ChangedJobs());
        }

        [Fact]
        public async Task A_flush_after_the_final_renewal_keeps_the_lease_end_that_renewal_wrote()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe);
            (DateTimeOffset? ExpiresAt, DateTimeOffset Now) final = default;
            DateTimeOffset? flushedEnd = null;
            byte? flushedPercent = null;
            fixture.Script.Probe = async (batch, context) =>
            {
                // --- The host's final renewal binds the lease to five seconds ---
                _ = await context.Services.GetRequiredService<IJobRenewal>().RenewFinalAsync(FixtureTenantId, leaseSeconds: 5, Token);
                final = await fixture.LeaseAsync(id);

                // --- The handler reports and flushes once the database's clock moved on, so a flush
                // that extended the lease from its own clock would end it later ---
                await fixture.UntilTheClockPassesAsync(final.Now);
                batch.Single.Progress.Report(50, null, null);
                await batch.Single.Progress.FlushAsync(Token);
                JobRow flushed = await fixture.JobAsync(id);
                (flushedEnd, flushedPercent) = (flushed.LeaseExpiresAt, flushed.ProgressPercent);
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            // --- The final renewal ended the lease within five seconds of its own clock, not the handler's five minutes ---
            DateTimeOffset end = Assert.NotNull(final.ExpiresAt);
            Assert.InRange(end - final.Now, TimeSpan.FromTicks(1), TimeSpan.FromSeconds(5));

            // --- The flush carried the report and left the lease ending exactly where the final renewal ended it ---
            Assert.Equal(((DateTimeOffset?)end, (byte?)50), (flushedEnd, flushedPercent));
            Assert.Equal(JobStatus.Succeeded, polled.Status);
            Assert.Equal((byte?)100, (await fixture.JobAsync(id)).ProgressPercent);
        }

        [Fact]
        public async Task A_flush_after_a_final_renewal_that_failed_ends_the_lease_where_that_renewal_meant_to_not_where_it_was()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe);
            (DateTimeOffset? ExpiresAt, DateTimeOffset Now) claimed = default;
            (DateTimeOffset? ExpiresAt, DateTimeOffset Now) flushed = default;
            fixture.Script.Probe = async (batch, context) =>
            {
                // --- A final renewal that binds the lease, then fails before its round trip: its scope cannot be opened ---
                claimed = await fixture.LeaseAsync(id);
                JobRenewal failing = new(
                    new UnavailableScopes(),
                    context.Services.GetRequiredService<JobLeases>(),
                    context.Services.GetRequiredService<StaleLeaseRenewal>(),
                    context.Services.GetRequiredService<JobsMetrics>(),
                    context.Services.GetRequiredService<Microsoft.Extensions.Logging.ILoggerFactory>());
                _ = await Assert.ThrowsAsync<InvalidOperationException>(() => failing.RenewFinalAsync(FixtureTenantId, leaseSeconds: 5, Token));

                // --- The handler then reports and flushes through the host's own renewal ---
                batch.Single.Progress.Report(50, null, null);
                await batch.Single.Progress.FlushAsync(Token);
                flushed = await fixture.LeaseAsync(id);
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            // --- The claim's lease ran for the handler's own length, well past five seconds ---
            Assert.True(Assert.NotNull(claimed.ExpiresAt) - claimed.Now > TimeSpan.FromSeconds(60), "The claim leased the row for the handler's own length.");

            // --- No end was written to keep, so the flush ended the lease within the five seconds the
            // failed renewal meant to set, from its own clock, rather than keeping the claim's end ---
            Assert.InRange(Assert.NotNull(flushed.ExpiresAt) - flushed.Now, TimeSpan.FromTicks(1), TimeSpan.FromSeconds(5));
            Assert.Equal(JobStatus.Succeeded, polled.Status);
        }

        [Fact]
        public async Task While_the_catalog_is_unavailable_a_running_jobs_lease_is_still_renewed_and_no_scope_opens_for_the_tenant()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe);
            ITenantScopeFactory scopes = fixture.Tenant.Services.GetRequiredService<ITenantScopeFactory>();
            (DateTimeOffset? ExpiresAt, DateTimeOffset Now) renewed = default;
            (DateTimeOffset? ExpiresAt, DateTimeOffset Now) final = default;
            JobRow? flushed = null;
            IReadOnlyList<PolledJob>? elsewhere = null;
            fixture.Script.Probe = async (batch, context) =>
            {
                // --- The lease is about to lapse when the catalog's outage outlasts the staleness bound ---
                await fixture.SetJobAsync(id, "[LeaseExpiresAt] = DATEADD(second, 2, SYSUTCDATETIME())");
                fixture.Tenant.CatalogUnavailable = true;

                // --- No scope opens, so nothing is polled or claimed for the tenant ---
                TenantUnavailableException refused = await Assert.ThrowsAsync<TenantUnavailableException>(() => scopes.CreateScopeAsync(JobScopes.System(FixtureTenantId), cancellationToken: Token));
                Assert.Equal(TenantProblemCodes.CatalogUnavailable, refused.Code);
                Assert.Equal(refused.Code, (await Assert.ThrowsAsync<TenantUnavailableException>(() => PollAsync(JobRunKeys.Probe))).Code);

                // --- The renewal goes through, with the handler's progress ---
                batch.Single.Progress.Report(50, null, new Checkpoint(4));
                await batch.Single.Progress.FlushAsync(Token);
                renewed = await fixture.LeaseAsync(id);
                flushed = await fixture.JobAsync(id);

                // --- An instance whose catalog answers finds no lapsed lease once the old end has passed ---
                await fixture.UntilTheClockPassesAsync(renewed.Now.AddSeconds(3));
                fixture.Tenant.CatalogUnavailable = false;
                elsewhere = await PollAsync(JobRunKeys.Probe);

                // --- The final renewal of a host that stops during the outage goes through too ---
                fixture.Tenant.CatalogUnavailable = true;
                _ = await context.Services.GetRequiredService<IJobRenewal>().RenewFinalAsync(FixtureTenantId, leaseSeconds: 30, Token);
                final = await fixture.LeaseAsync(id);
                fixture.Tenant.CatalogUnavailable = false;
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            Assert.True(Assert.NotNull(renewed.ExpiresAt) - renewed.Now > TimeSpan.FromSeconds(60), "The renewal extended the lease by the handler's own length.");
            Assert.Equal(((byte?)50, /*lang=json,strict*/ """{"page":4}"""), (flushed?.ProgressPercent, flushed?.StateJson));
            Assert.Empty(Assert.IsAssignableFrom<IReadOnlyList<PolledJob>>(elsewhere));
            Assert.InRange(Assert.NotNull(final.ExpiresAt) - final.Now, TimeSpan.FromTicks(1), TimeSpan.FromSeconds(30));

            // --- The flush, the final renewal, and the early renewal the report itself arms when it runs in time ---
            Assert.InRange(fixture.Log.GetSnapshot().Count(static record => record.Id.Name == "JobLeasesRenewedOnStaleCatalog"), 2, 3);

            // --- The run kept its lease throughout, so it completes once ---
            Assert.Equal((id, PolledJobEnd.Completed, JobStatus.Succeeded), (polled.JobId, polled.End, polled.Status));
            Assert.Equal(1, (await fixture.JobAsync(id)).Attempts);
        }

        [Theory]
        [InlineData(false, false, JobStatus.Succeeded, null)]
        [InlineData(true, true, JobStatus.Failed, JobErrorCodes.CommittedResultLost)]
        [InlineData(false, true, null, null)]
        public async Task A_job_that_ends_while_the_catalog_is_unavailable_records_that_it_ended_unless_running_it_again_is_safe_and_needed(
            bool acts, bool composes, JobStatus? status, string? error)
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe, runAs: WellKnownIds.SystemUserId);
            await fixture.InsertShipmentAsync(FirstShipment, await fixture.InsertJobAsync(JobRunKeys.Inbox, dueSecondsAgo: -3600), "stored");
            fixture.Script.Probe = async (batch, context) =>
            {
                if (acts)
                {
                    _ = await context.Services.GetRequiredService<EntityService<Shipment, long>>()
                        .ExecuteActionAsync(RunShipmentService.Forward, [FirstShipment], null, new ActionOptions(), Token);
                }

                if (composes)
                {
                    Note(batch.Batch, id, "probed");
                }

                // --- The outage outlasts the staleness bound before the handler returns ---
                fixture.Tenant.CatalogUnavailable = true;
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));
            fixture.Tenant.CatalogUnavailable = false;

            // --- Only that the job ended was written: no statement of the handler, no notice, no event ---
            Assert.Equal(new PolledJob(id, JobRunKeys.Probe, status is null ? PolledJobEnd.Lapsed : PolledJobEnd.Completed, status, error), polled);
            JobRow row = await fixture.JobAsync(id);
            Assert.Equal(((status ?? JobStatus.Running).ToString(), error, status is null), (row.Status, row.ErrorCode, row.LeaseToken is not null));
            Assert.Empty(await fixture.RunLogAsync());
            Assert.Empty(fixture.Notices.Raised);
            Assert.Empty(fixture.Events.Published);
            Assert.Equal(status is null ? 0 : 1, fixture.Log.GetSnapshot().Count(static record => record.Id.Name == "JobsCompletedOnStaleCatalog"));

            // --- Once the lease would have lapsed, a job that ended does not run again, so its action ran once ---
            await fixture.SetJobAsync(id, "[LeaseExpiresAt] = CASE WHEN [LeaseToken] IS NULL THEN NULL ELSE DATEADD(second, -1, SYSUTCDATETIME()) END");
            fixture.Script.Probe = null;
            Assert.Equal(status is null ? 1 : 0, (await PollAsync(JobRunKeys.Probe)).Count);
            Assert.Equal(acts ? 1 : 0, fixture.Script.Dispatched.Count);
            Assert.Equal([acts ? "stored+forwarded" : "stored"], await PayloadsAsync());
        }

        [Fact]
        public async Task A_job_the_outage_stops_right_after_its_action_committed_fails_rather_than_run_the_action_again()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe, runAs: WellKnownIds.SystemUserId);
            await fixture.InsertShipmentAsync(FirstShipment, await fixture.InsertJobAsync(JobRunKeys.Inbox, dueSecondsAgo: -3600), "stored");
            fixture.Script.Probe = async (batch, context) =>
            {
                EntityService<Shipment, long> shipments = context.Services.GetRequiredService<EntityService<Shipment, long>>();
                _ = await shipments.ExecuteActionAsync(RunShipmentService.Forward, [FirstShipment], null, new ActionOptions(), Token);

                // --- The outage outlasts the staleness bound, and the handler's next call is refused ---
                fixture.Tenant.CatalogUnavailable = true;
                _ = await shipments.ExecuteActionAsync(RunShipmentService.Forward, [FirstShipment], null, new ActionOptions(), Token);
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));
            fixture.Tenant.CatalogUnavailable = false;

            Assert.Equal(new PolledJob(id, JobRunKeys.Probe, PolledJobEnd.Completed, JobStatus.Failed, JobErrorCodes.CommittedResultLost), polled);
            Assert.Equal(nameof(JobStatus.Failed), (await fixture.JobAsync(id)).Status);
            Assert.Empty(await PollAsync(JobRunKeys.Probe));
            Assert.Equal(["stored+forwarded"], await PayloadsAsync());
        }

        [Theory]
        [InlineData(true)]
        [InlineData(false)]
        public async Task A_job_stopped_while_the_catalog_is_unavailable_is_left_to_the_next_claim_when_what_it_wrote_of_the_stop_is_lost(bool written)
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe);
            fixture.Script.Probe = async (batch, context) =>
            {
                await fixture.SetJobAsync(id, "[CancelRequestedAt] = SYSUTCDATETIME()");
                await context.Services.GetRequiredService<IJobRenewal>().RenewAsync(FixtureTenantId, Token);
                if (written)
                {
                    Note(batch.Batch, id, "stopped");
                    fixture.Tenant.CatalogUnavailable = true;
                    return;
                }

                // The outage comes first, and refuses the write itself.
                fixture.Tenant.CatalogUnavailable = true;
                IDataBatch record = context.Services.GetRequiredService<ITenantDatabase>().CreateBatch(BatchPurpose.Persist);
                Note(record, id, "stopped");
                _ = await record.ExecuteAsync(Token);
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));
            fixture.Tenant.CatalogUnavailable = false;

            Assert.Equal(new PolledJob(id, JobRunKeys.Probe, PolledJobEnd.Lapsed, null, null), polled);
            Assert.Equal(nameof(JobStatus.Running), (await fixture.JobAsync(id)).Status);

            // --- The next claim records the stop, and runs no handler for it ---
            await fixture.SetJobAsync(id, "[LeaseExpiresAt] = DATEADD(second, -1, SYSUTCDATETIME())");
            fixture.Script.Probe = static (_, _) => throw new InvalidOperationException("A stopped job is not run again.");
            Assert.Equal((id, JobStatus.Cancelled), Assert.Single((await PollAsync(JobRunKeys.Probe)).Select(static job => (job.JobId, job.Status))));
        }

        [Theory]
        [InlineData(true)]
        [InlineData(false)]
        public async Task The_record_that_a_job_ended_during_an_outage_is_sent_once_more_when_its_own_response_is_lost(bool committed)
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe);
            fixture.Script.Probe = (_, _) =>
            {
                fixture.Tenant.CatalogUnavailable = true;
                if (committed)
                {
                    fixture.Audit.LoseResponse(JobStatements.Jobs, CommitVerdict.Unknown);
                }
                else
                {
                    // The composed completion begins first, and the registry refuses it a connection.
                    fixture.Audit.LoseSend(batchesAhead: 1);
                }

                return Task.CompletedTask;
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));
            fixture.Tenant.CatalogUnavailable = false;

            // --- Recorded either way; the second send of one that had committed finds the lease gone ---
            Assert.Equal(1, fixture.Audit.ResponsesLost);
            Assert.Equal(nameof(JobStatus.Succeeded), (await fixture.JobAsync(id)).Status);
            Assert.Equal(committed ? PolledJobEnd.LostLease : PolledJobEnd.Completed, polled.End);
        }

        [Theory]
        [InlineData(true)]
        [InlineData(false)]
        public async Task A_partial_failure_is_recorded_while_the_catalog_is_unavailable_but_never_over_a_lost_lease(bool held)
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe, runAs: WellKnownIds.SystemUserId);
            var other = Guid.NewGuid();
            fixture.Script.Probe = async (_, _) =>
            {
                if (!held)
                {
                    // Another instance took the row over, under a token of its own.
                    await fixture.SetJobAsync(id, $"[LeaseToken] = '{other}'");
                }

                fixture.Tenant.CatalogUnavailable = true;
                throw new PartialFailureException(RunShipmentService.PartialCode, Array.Empty<int>(), ["7001"]);
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));
            fixture.Tenant.CatalogUnavailable = false;

            JobRow row = await fixture.JobAsync(id);
            if (held)
            {
                Assert.Equal((PolledJobEnd.Completed, JobStatus.Failed, RunShipmentService.PartialCode), (polled.End, polled.Status, polled.ErrorCode));
                Assert.Equal((nameof(JobStatus.Failed), RunShipmentService.PartialCode, null), (row.Status, row.ErrorCode, row.LeaseToken));
            }
            else
            {
                Assert.Equal(PolledJobEnd.LostLease, polled.End);
                Assert.Equal((nameof(JobStatus.Running), null, other), (row.Status, row.ErrorCode, row.LeaseToken));
            }
        }

        [Fact]
        public async Task A_job_that_ends_while_its_tenant_is_withheld_records_nothing()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe);
            fixture.Script.Probe = (_, _) =>
            {
                fixture.Tenant.Withheld = true;
                fixture.Tenant.CatalogUnavailable = true;
                return Task.CompletedTask;
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));
            fixture.Tenant.CatalogUnavailable = false;
            fixture.Tenant.Withheld = false;

            Assert.Equal(new PolledJob(id, JobRunKeys.Probe, PolledJobEnd.Lapsed, null, null), polled);
            Assert.Equal(nameof(JobStatus.Running), (await fixture.JobAsync(id)).Status);
        }

        [Fact]
        public async Task A_job_whose_write_may_have_committed_fails_at_once_and_is_not_retried()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe);
            fixture.Script.Probe = static (_, _) => throw DependencyUnavailableException.CommitUnknown("database", new TimeoutException());

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            Assert.Equal(new PolledJob(id, JobRunKeys.Probe, PolledJobEnd.Completed, JobStatus.Failed, JobErrorCodes.CommitUnknown), polled);
            Assert.Equal(1, (await fixture.JobAsync(id)).Attempts);
            Assert.Equal(JobNotices.FailedType, Assert.Single(fixture.Notices.Raised).Type);
            Assert.Empty(await PollAsync(JobRunKeys.Probe));

            // --- What the write threw is logged, for whoever follows the job's trace ---
            FakeLogRecord logged = Assert.Single(fixture.Log.GetSnapshot(), static record => record.Id.Name == "JobWriteUnconfirmed");
            Assert.True(Assert.IsType<DependencyUnavailableException>(logged.Exception).IsCommitUnknown);
        }

        [Theory]
        [InlineData(true)]
        [InlineData(false)]
        public async Task A_suspension_or_a_relocation_the_registry_learned_of_wins_over_the_renewal_of_a_held_lease(bool suspended)
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe);
            (DateTimeOffset? ExpiresAt, DateTimeOffset Now) before = default;
            (DateTimeOffset? ExpiresAt, DateTimeOffset Now) after = default;
            TenantUnavailableException? refused = null;
            fixture.Script.Probe = async (batch, _) =>
            {
                before = await fixture.LeaseAsync(id);
                if (suspended)
                {
                    fixture.Tenant.State = TenantState.Suspended;
                }
                else
                {
                    fixture.Tenant.Relocate("elsewhere");
                }

                // --- Then the catalog goes out of reach: the entry known last refuses the renewal ---
                fixture.Tenant.CatalogUnavailable = true;
                await fixture.UntilTheClockPassesAsync(before.Now);
                batch.Single.Progress.Report(50, null, null);
                refused = await Assert.ThrowsAsync<TenantUnavailableException>(() => batch.Single.Progress.FlushAsync(Token));
                after = await fixture.LeaseAsync(id);
                fixture.Tenant.CatalogUnavailable = false;
                fixture.Tenant.State = TenantState.Active;
            };

            _ = Assert.Single(await PollAsync(JobRunKeys.Probe));

            Assert.Equal(TenantProblemCodes.CatalogUnavailable, Assert.IsType<TenantUnavailableException>(refused).Code);
            Assert.Equal(Assert.NotNull(before.ExpiresAt), after.ExpiresAt);
            Assert.DoesNotContain(fixture.Log.GetSnapshot(), static record => record.Id.Name == "JobLeasesRenewedOnStaleCatalog");
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public async Task A_tenant_this_instance_wrote_and_has_not_reloaded_renews_no_lease_in_a_scope_or_without_one(bool stale)
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe);
            (DateTimeOffset? ExpiresAt, DateTimeOffset Now) before = default;
            (DateTimeOffset? ExpiresAt, DateTimeOffset Now) withheld = default;
            (DateTimeOffset? ExpiresAt, DateTimeOffset Now) released = default;
            TenantUnavailableException? refused = null;
            fixture.Script.Probe = async (batch, _) =>
            {
                before = await fixture.LeaseAsync(id);
                await fixture.UntilTheClockPassesAsync(before.Now);

                // --- The registry still shows the tenant active where the lease was claimed ---
                fixture.Tenant.Withheld = true;
                fixture.Tenant.CatalogUnavailable = stale;
                refused = await Assert.ThrowsAsync<TenantUnavailableException>(() => batch.Single.Progress.FlushAsync(Token));
                withheld = await fixture.LeaseAsync(id);

                // --- Reloaded: the lease renews again ---
                fixture.Tenant.CatalogUnavailable = false;
                fixture.Tenant.Withheld = false;
                await batch.Single.Progress.FlushAsync(Token);
                released = await fixture.LeaseAsync(id);
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            Assert.Equal(TenantProblemCodes.CatalogUnavailable, Assert.IsType<TenantUnavailableException>(refused).Code);
            Assert.Equal(Assert.NotNull(before.ExpiresAt), withheld.ExpiresAt);
            Assert.True(released.ExpiresAt > before.ExpiresAt, "The renewal after the reload extended the lease.");
            Assert.Equal(JobStatus.Succeeded, polled.Status);
        }

        [Fact]
        public async Task A_renewal_that_may_extend_only_the_leases_claimed_where_the_tenant_is_now_extends_them_and_fails_for_the_rest()
        {
            int moved = await fixture.InsertJobAsync(JobRunKeys.Probe);
            int here = await fixture.InsertJobAsync(JobRunKeys.Inbox);
            (DateTimeOffset? ExpiresAt, DateTimeOffset Now) movedBefore = default;
            (DateTimeOffset? ExpiresAt, DateTimeOffset Now) movedAfter = default;
            (DateTimeOffset? ExpiresAt, DateTimeOffset Now) hereBefore = default;
            (DateTimeOffset? ExpiresAt, DateTimeOffset Now) hereAfter = default;
            Exception? refused = null;

            // --- One lease is claimed, the tenant moves, and another is claimed where it moved to ---
            fixture.Script.Probe = async (_, _) =>
            {
                fixture.Tenant.Relocate("elsewhere");
                _ = Assert.Single(await PollAsync(JobRunKeys.Inbox));
            };
            fixture.Script.Inbox = async (_, context) =>
            {
                movedBefore = await fixture.LeaseAsync(moved);
                hereBefore = await fixture.LeaseAsync(here);
                await fixture.UntilTheClockPassesAsync(hereBefore.Now);

                // --- The catalog goes out of reach, and the tenant's one renewal carries both ---
                fixture.Tenant.CatalogUnavailable = true;
                refused = await Record.ExceptionAsync(() => context.Services.GetRequiredService<IJobRenewal>().RenewAsync(FixtureTenantId, Token));
                movedAfter = await fixture.LeaseAsync(moved);
                hereAfter = await fixture.LeaseAsync(here);
                fixture.Tenant.CatalogUnavailable = false;
            };

            _ = Assert.Single(await PollAsync(JobRunKeys.Probe));

            // --- The lease claimed here was extended, the other was not, and the caller hears of it ---
            Assert.True(hereAfter.ExpiresAt > hereBefore.ExpiresAt, "The lease claimed where the tenant is now was extended.");
            Assert.Equal(Assert.NotNull(movedBefore.ExpiresAt), movedAfter.ExpiresAt);
            Assert.Equal(TenantProblemCodes.CatalogUnavailable, Assert.IsType<TenantUnavailableException>(refused).Code);
            _ = Assert.Single(fixture.Log.GetSnapshot(), static record => record.Id.Name == "JobLeasesRenewedOnStaleCatalog");
        }

        [Fact]
        public async Task A_last_attempt_that_throws_fails_its_jobs_and_raises_the_failure_notice_in_the_inbox_alone()
        {
            int requested = await fixture.InsertJobAsync(JobRunKeys.Inbox);
            int unrequested = await fixture.InsertJobAsync(JobRunKeys.Inbox, requestedBy: null);
            fixture.Script.Inbox = static (_, _) => throw new InvalidOperationException("The test handler breaks.");

            IReadOnlyList<PolledJob> polled = await PollAsync(JobRunKeys.Inbox);

            // --- One attempt allowed: the retry an exception earns fails the jobs instead ---
            Assert.Equal([(requested, JobStatus.Failed, JobErrorCodes.Internal), (unrequested, JobStatus.Failed, JobErrorCodes.Internal)], polled.Select(static job => (job.JobId, job.Status, job.ErrorCode)));
            Assert.Equal(nameof(JobStatus.Failed), (await fixture.JobAsync(requested)).Status);

            // --- The requester is told, else the administrators, in the inbox alone ---
            Assert.Equal(
                [(JobNotices.FailedType, ActiveUserId, true), (JobNotices.FailedType, AdministratorId, true)],
                fixture.Notices.Raised.Select(static notice => (notice.Type, Assert.Single(notice.RecipientIds), notice.InboxOnly)));
            Assert.Equal(new JobFailedArguments(JobRunKeys.Inbox, JobErrorCodes.Internal), fixture.Notices.Raised[0].Arguments);
            Assert.Equal([requested], ChangedJobs());
            Assert.Contains(fixture.Log.GetSnapshot(), static record => record.Id.Name == "JobHandlerFailed" && record.Exception is InvalidOperationException);
        }

        [Fact]
        public async Task An_unexpected_exception_retries_with_the_internal_code_and_the_trace_id_of_the_invocation()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe);
            string? traceId = null;
            using ActivityListener listener = new()
            {
                ShouldListenTo = static source => source.Name == JobsTelemetryNames.ActivitySourceName,
                Sample = static (ref _) => ActivitySamplingResult.AllDataAndRecorded,
            };
            ActivitySource.AddActivityListener(listener);
            fixture.Script.Probe = (_, _) =>
            {
                traceId = Activity.Current?.TraceId.ToHexString();
                throw new InvalidOperationException("The test handler breaks.");
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            // --- The first of three attempts: a retry under the backoff, the error traced to the invocation ---
            Assert.Equal((JobStatus.Pending, JobErrorCodes.Internal), (polled.Status, polled.ErrorCode));
            JobRow row = await fixture.JobAsync(id);
            Assert.NotNull(traceId);
            Assert.Equal((1, JobErrorCodes.Internal, traceId), (row.Attempts, row.ErrorCode, row.ErrorTraceId));
            Assert.Null(row.CompletedAt);
            Assert.Empty(fixture.Notices.Raised);

            // --- The failure's log record carries the trace the row names ---
            FakeLogRecord failed = Assert.Single(fixture.Log.GetSnapshot(), static record => record.Id.Name == "JobHandlerFailed");
            Assert.Equal(row.ErrorTraceId, TraceIdOf(failed));
        }

        // --- The completions no handler runs ---

        [Fact]
        public async Task Rows_past_their_last_attempt_cancelled_without_their_entity_or_of_an_inactive_user_complete_without_the_handler()
        {
            int cancelled = await fixture.InsertJobAsync(JobRunKeys.Probe, cancelRequested: true);
            int exhausted = await fixture.InsertJobAsync(JobRunKeys.Probe, attempts: 3);
            int exhaustedWithError = await fixture.InsertJobAsync(JobRunKeys.Probe, attempts: 3, errorCode: "Test.Earlier");
            int inactive = await fixture.InsertJobAsync(JobRunKeys.Probe, runAs: InactiveUserId);
            int missing = await fixture.InsertJobAsync(JobRunKeys.Ship);

            IReadOnlyList<PolledJob> polled = await PollAsync(JobRunKeys.Probe, JobRunKeys.Ship);

            // --- Each row ends by the first rule that applies; no handler ran ---
            Assert.Empty(fixture.Script.Invocations);
            var ends = polled.ToDictionary(static job => job.JobId, static job => (job.Status, job.ErrorCode));
            Assert.Equal((JobStatus.Cancelled, JobErrorCodes.Cancelled), ends[cancelled]);
            Assert.Equal((JobStatus.Failed, JobErrorCodes.AttemptsExhausted), ends[exhausted]);
            Assert.Equal((JobStatus.Failed, "Test.Earlier"), ends[exhaustedWithError]);
            Assert.Equal((JobStatus.Failed, JobErrorCodes.UserInactive), ends[inactive]);
            Assert.Equal((JobStatus.Cancelled, JobErrorCodes.EntityMissing), ends[missing]);

            // --- The rows as stored: ended, unleased, and the attempt the claim counted kept ---
            JobRow exhaustedRow = await fixture.JobAsync(exhausted);
            Assert.Equal((nameof(JobStatus.Failed), 4, null), (exhaustedRow.Status, exhaustedRow.Attempts, exhaustedRow.LeaseToken));
            Assert.NotNull(exhaustedRow.CompletedAt);
            JobRow missingRow = await fixture.JobAsync(missing);
            Assert.Equal((nameof(JobStatus.Cancelled), JobErrorCodes.EntityMissing), (missingRow.Status, missingRow.ErrorCode));

            // --- Each failure tells the requester; a cancel tells nobody ---
            Assert.Equal(
                [exhausted, exhaustedWithError, inactive],
                fixture.Notices.Raised.Where(static notice => notice.Type == JobNotices.FailedType).Select(static notice => (int)notice.TargetId!.Value).Order());
        }

        // --- A completion whose commit only the probe proved ---

        [Fact]
        public async Task A_completion_whose_response_is_lost_after_its_commit_still_wakes_the_poller_and_tells_the_requester_and_the_recipients()
        {
            int requested = await fixture.InsertJobAsync(JobRunKeys.Inbox);
            int unrequested = await fixture.InsertJobAsync(JobRunKeys.Inbox, requestedBy: null);
            fixture.Script.Inbox = (_, _) =>
            {
                // The completion is the next batch to end.
                fixture.Audit.LoseResponse(batchesAhead: 0);
                throw new InvalidOperationException("The test handler breaks.");
            };

            IReadOnlyList<PolledJob> polled = await PollAsync(JobRunKeys.Inbox);

            // --- The outcomes committed, and no commit callback ran: the recording notifier heard nothing ---
            Assert.Equal([(requested, JobStatus.Failed), (unrequested, JobStatus.Failed)], polled.Select(static job => (job.JobId, job.Status)));
            Assert.Equal(nameof(JobStatus.Failed), (await fixture.JobAsync(requested)).Status);
            Assert.Equal(1, fixture.Audit.ResponsesLost);
            Assert.Empty(fixture.Notices.Raised);

            // --- What the callbacks would have done is done anyway ---
            AssertAnnouncedAfterLostResponse(requested, [ActiveUserId, AdministratorId]);
        }

        [Fact]
        public async Task A_completion_without_the_handler_whose_response_is_lost_after_its_commit_still_wakes_the_poller_and_tells_the_requester()
        {
            int exhausted = await fixture.InsertJobAsync(JobRunKeys.Probe, attempts: 3);

            // The claim's maintenance batch ends first, then the completion.
            fixture.Audit.LoseResponse(batchesAhead: 1);
            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            Assert.Equal((exhausted, JobStatus.Failed, JobErrorCodes.AttemptsExhausted), (polled.JobId, polled.Status, polled.ErrorCode));
            Assert.Equal(nameof(JobStatus.Failed), (await fixture.JobAsync(exhausted)).Status);
            Assert.Empty(fixture.Script.Invocations);
            Assert.Equal(1, fixture.Audit.ResponsesLost);
            Assert.Empty(fixture.Notices.Raised);
            AssertAnnouncedAfterLostResponse(exhausted, [ActiveUserId]);
        }

        [Fact]
        public async Task A_completion_whose_response_is_lost_after_its_commit_still_sends_the_events_its_enlisted_writes_announce()
        {
            int id = await ShipmentJobAsync(0, "stored-0");

            // --- The enlisted save's effect publishes an event and bumps the settings tag on the completion batch ---
            fixture.Script.ShipmentEffect = static (context, publisher) =>
            {
                publisher.Publish(context.Batch, new ClientEvent(JobRunKeys.ShippedEvent, [ActiveUserId], null));
                context.Batch.BumpVersionTag(VersionTagNames.Settings);
                return Task.CompletedTask;
            };
            fixture.Script.Ship = async (batch, context, writer) =>
            {
                batch.Single.Item.Payload = "shipped";
                _ = await writer.EnlistSaveAsync(context.Host, [batch.Single.Item]);
                _ = await context.Host.PersistAsync(Token);

                // The validation rounds have ended: the completion is the next batch to end.
                fixture.Audit.LoseResponse(batchesAhead: 0);
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Ship));

            // --- The outcome and the enlisted write committed, and only the probe said so ---
            Assert.Equal((id, JobStatus.Succeeded), (polled.JobId, polled.Status));
            Assert.Equal(["shipped"], await PayloadsAsync());
            Assert.Equal(1, fixture.Audit.ResponsesLost);

            // --- The effect's event, the bump's announcement and the requester's change all went out, each once ---
            ClientEvent shipped = Assert.Single(fixture.Events.Published, static published => published.Name == JobRunKeys.ShippedEvent);
            Assert.Equal([ActiveUserId], shipped.UserIds);
            Guid settings = await SqlServerFixture.ScalarAsync<Guid>(fixture.ConnectionString, $"SELECT [Tag] FROM [core].[VersionTags] WHERE [Name] = N'{VersionTagNames.Settings}';");
            ClientEvent cache = Assert.Single(fixture.Events.Published, static published => published.Name == VersionTagBumpContributor.CacheChangedEvent);
            Assert.Empty(cache.UserIds);
            Assert.Equal(new CacheChangedPayload(VersionTagNames.Settings, VersionTagWire.Settings(new VersionTag(settings))), cache.Payload);
            ClientEvent changed = Assert.Single(fixture.Events.Published, static published => published.Name == JobNotices.ChangedEvent);
            Assert.Equal((ActiveUserId, id), (Assert.Single(changed.UserIds), Assert.IsType<JobChangedPayload>(changed.Payload).JobId));
        }

        [Fact]
        public async Task A_claim_reports_its_jobs_in_claim_order_whichever_completion_ended_them()
        {
            // Two run-as users interleaved, and a row past its last attempt between them.
            int first = await fixture.InsertJobAsync(JobRunKeys.Probe, runAs: ActiveUserId);
            int second = await fixture.InsertJobAsync(JobRunKeys.Probe, runAs: AdministratorId);
            int exhausted = await fixture.InsertJobAsync(JobRunKeys.Probe, attempts: 3);
            int fourth = await fixture.InsertJobAsync(JobRunKeys.Probe, runAs: ActiveUserId);
            List<(int JobId, PrincipalKind Kind, int? ScopeUser)> ran = [];
            fixture.Script.Probe = (batch, context) =>
            {
                RequestContext scope = context.Services.GetRequiredService<IRequestContextAccessor>().Current;
                ran.AddRange(batch.Items.Select(item => (item.Job.Id, scope.Kind, scope.UserId)));
                return Task.CompletedTask;
            };

            IReadOnlyList<PolledJob> polled = await PollAsync(JobRunKeys.Probe);

            Assert.Equal(
                [(first, JobStatus.Succeeded), (second, JobStatus.Succeeded), (exhausted, JobStatus.Failed), (fourth, JobStatus.Succeeded)],
                polled.Select(static job => (job.JobId, job.Status)));

            // --- Each partition ran in a scope of its own run-as user, in the order of its first row ---
            Assert.Equal<(int, PrincipalKind, int?)>(
                [(first, PrincipalKind.User, ActiveUserId), (fourth, PrincipalKind.User, ActiveUserId), (second, PrincipalKind.User, AdministratorId)],
                ran);
        }

        [Fact]
        public async Task Jobs_of_one_user_that_carry_different_consent_run_in_scopes_of_their_own()
        {
            int confirmed = await fixture.InsertJobAsync(JobRunKeys.Probe, confirmedKeys: JobRunKeys.Backdated);
            int unconfirmed = await fixture.InsertJobAsync(JobRunKeys.Probe);
            fixture.Script.Probe = static async (batch, context) =>
            {
                context.Host.Confirmations.Require(JobRunKeys.Backdated, [1]);
                _ = await context.Host.PersistAsync(Token);
            };

            IReadOnlyList<PolledJob> polled = await PollAsync(JobRunKeys.Probe);

            // --- The consent one job carries passes its warning and never covers its neighbour's ---
            Assert.Equal([[confirmed], [unconfirmed]], fixture.Script.Invocations.Select(static invocation => invocation.JobIds));
            Assert.Equal([(confirmed, JobStatus.Succeeded), (unconfirmed, JobStatus.PendingConfirmation)], polled.Select(static job => (job.JobId, job.Status)));
        }

        // --- The completion transaction ---

        [Fact]
        public async Task An_enlisted_write_and_the_handlers_statement_commit_with_the_outcomes()
        {
            (int first, int second) = (await ShipmentJobAsync(0, "stored-0"), await ShipmentJobAsync(1, "stored-1"));
            fixture.Script.Ship = static async (batch, context, writer) =>
            {
                foreach (JobItem<Shipment> item in batch.Items)
                {
                    item.Item.Payload = $"shipped-{item.Job.Id}";
                    Note(batch.Batch, item.Job.Id, "shipped");
                }

                _ = await writer.EnlistSaveAsync(context.Host, [.. batch.Items.Select(static item => item.Item)]);
                _ = await context.Host.PersistAsync(Token);
            };

            IReadOnlyList<PolledJob> polled = await PollAsync(JobRunKeys.Ship);

            Assert.Equal([(first, JobStatus.Succeeded), (second, JobStatus.Succeeded)], polled.Select(static job => (job.JobId, job.Status)));
            Assert.Equal([$"shipped-{first}", $"shipped-{second}"], await PayloadsAsync());
            Assert.Equal(["shipped", "shipped"], await fixture.RunLogAsync());
            Assert.Equal([first, second], ChangedJobs());
        }

        [Fact]
        public async Task A_handler_receives_each_owning_row_with_every_column_as_stored()
        {
            int id = await ShipmentJobAsync(0, "stored-0");
            List<(int? JobId, string? Payload)> seen = [];
            fixture.Script.Ship = (batch, _, _) =>
            {
                seen.AddRange(batch.Items.Select(static item => (item.Item.JobId, item.Item.Payload)));
                return Task.CompletedTask;
            };

            _ = Assert.Single(await PollAsync(JobRunKeys.Ship));

            Assert.Equal([(id, "stored-0")], seen);
        }

        [Fact]
        public async Task A_lease_taken_by_another_instance_rolls_back_the_handlers_statements_and_enlisted_writes_and_records_nothing()
        {
            int id = await ShipmentJobAsync(0, "stored-0");
            var other = Guid.NewGuid();
            fixture.Script.Ship = async (batch, context, writer) =>
            {
                JobItem<Shipment> item = batch.Single;
                item.Item.Payload = "shipped";
                Note(batch.Batch, item.Job.Id, "shipped");
                _ = await writer.EnlistSaveAsync(context.Host, [item.Item]);
                _ = await context.Host.PersistAsync(Token);

                // Another instance takes the row once this one's lease lapsed.
                await SqlServerFixture.ExecuteAsync(fixture.ConnectionString, Invariant($"UPDATE [core].[Jobs] SET [LeaseToken] = '{other}' WHERE [Id] = {id};"));
            };
            using JobInstruments instruments = new(fixture);

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Ship));

            Assert.Equal(new PolledJob(id, JobRunKeys.Ship, PolledJobEnd.LostLease, null, null), polled);
            JobRow row = await fixture.JobAsync(id);
            Assert.Equal((nameof(JobStatus.Running), (Guid?)other, 1), (row.Status, row.LeaseToken, row.Attempts));
            Assert.Equal(["stored-0"], await PayloadsAsync());
            Assert.Empty(await fixture.RunLogAsync());
            Assert.Empty(fixture.Events.Published);
            Assert.Contains(fixture.Log.GetSnapshot(), static record => record.Id.Name == "JobLeaseLost");

            // --- The lost batch is counted once, under its handler; nothing completed ---
            Assert.Equal([(JobRunKeys.Ship, 1L)], JobInstruments.ByHandler(instruments.LeaseLost));
            Assert.Empty(instruments.Completed.GetMeasurementSnapshot());
        }

        [Fact]
        public async Task A_constraint_an_enlisted_write_breaks_fails_every_item_with_its_translated_error_and_writes_nothing()
        {
            (int first, int second) = (await ShipmentJobAsync(0, "stored-0"), await ShipmentJobAsync(1, "stored-1"));
            fixture.Script.Ship = static async (batch, context, writer) =>
            {
                // A new shipment names a job that does not exist; the database refuses it. An update
                // never writes a server-owned member, so the reference rides an insert.
                Note(batch.Batch, batch.Items[0].Job.Id, "shipped");
                _ = await writer.EnlistSaveAsync(
                    context.Host,
                    [new Shipment { Payload = "orphan", JobId = MissingJob }],
                    new EnlistSaveOptions { ServerOwned = new HashSet<string>(StringComparer.Ordinal) { nameof(Shipment.JobId) } });
                _ = await context.Host.PersistAsync(Token);
            };

            IReadOnlyList<PolledJob> polled = await PollAsync(JobRunKeys.Ship);

            // --- Both items fail at once with the translated first error; the handler's work is gone ---
            Assert.Equal([(first, JobStatus.Failed, ValidationCodes.FkNotFound), (second, JobStatus.Failed, ValidationCodes.FkNotFound)], polled.Select(static job => (job.JobId, job.Status, job.ErrorCode)));
            Assert.Equal(["stored-0", "stored-1"], await PayloadsAsync());
            Assert.Empty(await fixture.RunLogAsync());
            Assert.Equal(2, fixture.Notices.Raised.Count(static notice => notice.Type == JobNotices.FailedType));
            Assert.Contains(fixture.Log.GetSnapshot(), static record => record.Id.Name == "JobCompletionFailed");
        }

        [Fact]
        public async Task A_guard_that_fails_at_the_completion_interrupts_every_item_without_the_handlers_statements_or_an_attempt_spent()
        {
            // The second job is on the last of its three attempts, which the interruption gives back.
            int first = await fixture.InsertJobAsync(JobRunKeys.Probe);
            int second = await fixture.InsertJobAsync(JobRunKeys.Probe, attempts: 2, stateJson: /*lang=json,strict*/ """{"page":7}""");
            fixture.Script.Probe = async (batch, _) =>
            {
                foreach (JobItem<Job> item in batch.Items)
                {
                    Note(batch.Batch, item.Job.Id, "probed");
                }

                // The tenant's permissions move while the handler runs.
                await SqlServerFixture.ExecuteAsync(fixture.ConnectionString, "UPDATE [core].[VersionTags] SET [Tag] = NEWID() WHERE [Name] = N'permissions';");
            };

            IReadOnlyList<PolledJob> polled = await PollAsync(JobRunKeys.Probe);

            Assert.Equal([(first, JobStatus.Pending, null), (second, JobStatus.Pending, null)], polled.Select(static job => (job.JobId, job.Status, job.ErrorCode)));
            JobRow row = await fixture.JobAsync(first);
            Assert.Equal((0, 1, null, null), (row.Attempts, row.Interruptions, row.ErrorCode, row.LeaseToken));
            Assert.InRange(row.DueAt, DateTimeOffset.UtcNow.AddMinutes(-1), DateTimeOffset.UtcNow.AddMinutes(1));
            JobRow last = await fixture.JobAsync(second);
            Assert.Equal((2, 1, /*lang=json,strict*/ """{"page":7}"""), (last.Attempts, last.Interruptions, last.StateJson));
            Assert.Empty(await fixture.RunLogAsync());
            Assert.Empty(fixture.Notices.Raised);

            // --- The same work completes once the permissions rest: the last attempt was not spent ---
            fixture.Script.Probe = null;
            Assert.All(await PollAsync(JobRunKeys.Probe), static job => Assert.Equal(JobStatus.Succeeded, job.Status));
            Assert.Equal((nameof(JobStatus.Succeeded), 3, 1), ((await fixture.JobAsync(second)).Status, (await fixture.JobAsync(second)).Attempts, (await fixture.JobAsync(second)).Interruptions));
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public async Task The_twentieth_interruption_fails_the_job_with_attempts_left_and_the_nineteenth_does_not(bool hostStops)
        {
            int limit = await fixture.InsertJobAsync(JobRunKeys.Probe, attempts: 1);
            int below = await fixture.InsertJobAsync(JobRunKeys.Probe, attempts: 1);
            await fixture.SetJobAsync(limit, "[Interruptions] = 19");
            await fixture.SetJobAsync(below, "[Interruptions] = 18");
            using CancellationTokenSource host = new();
            fixture.Script.Probe = async (batch, _) =>
            {
                foreach (JobItem<Job> item in batch.Items)
                {
                    item.Progress.Report(10, null, new Checkpoint(1));
                }

                if (hostStops)
                {
                    await host.CancelAsync();
                    batch.Items[0].CancellationToken.ThrowIfCancellationRequested();
                }

                // The tenant's permissions move while the handler runs.
                await SqlServerFixture.ExecuteAsync(fixture.ConnectionString, "UPDATE [core].[VersionTags] SET [Tag] = NEWID() WHERE [Name] = N'permissions';");
            };

            IReadOnlyList<PolledJob> polled = await JobPollDriver.PollOnceAsync(fixture.Tenant, [JobRunKeys.Probe], host.Token, Token);

            Assert.Equal(
                [(limit, JobStatus.Failed, JobErrorCodes.InterruptionsExhausted), (below, JobStatus.Pending, null)],
                polled.Select(static job => (job.JobId, job.Status, job.ErrorCode)));

            // --- The interruption is counted and spends no attempt, the last one included; the failure tells the requester ---
            JobRow failed = await fixture.JobAsync(limit);
            Assert.Equal((1, 20, /*lang=json,strict*/ """{"page":1}"""), (failed.Attempts, failed.Interruptions, failed.StateJson));
            Assert.NotNull(failed.CompletedAt);
            JobRow again = await fixture.JobAsync(below);
            Assert.Equal((1, 19), (again.Attempts, again.Interruptions));
            Assert.Equal((JobNotices.FailedType, limit), (Assert.Single(fixture.Notices.Raised).Type, (int)fixture.Notices.Raised.Single().TargetId!.Value));
        }

        [Fact]
        public async Task A_run_that_a_crash_ended_spends_its_attempt_and_counts_no_interruption()
        {
            // The row a dead instance left: running, its first attempt counted, its lease lapsed.
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe, attempts: 1);
            await fixture.SetJobAsync(id, "[Status] = 'Running', [LeaseToken] = NEWID(), [LeaseExpiresAt] = DATEADD(second, -5, SYSUTCDATETIME()), [LeaseOwner] = 'dead'");

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            Assert.Equal(JobStatus.Succeeded, polled.Status);
            JobRow row = await fixture.JobAsync(id);
            Assert.Equal((2, 0), (row.Attempts, row.Interruptions));
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public async Task An_action_that_lost_its_result_stays_failed_through_a_completion_whose_guard_fails(bool escapes)
        {
            int first = await fixture.InsertJobAsync(JobRunKeys.Probe);
            int second = await fixture.InsertJobAsync(JobRunKeys.Probe);
            fixture.Script.Probe = async (batch, _) =>
            {
                // The tenant's permissions move while the handler runs.
                await SqlServerFixture.ExecuteAsync(fixture.ConnectionString, "UPDATE [core].[VersionTags] SET [Tag] = NEWID() WHERE [Name] = N'permissions';");
                if (escapes)
                {
                    throw new CommittedResultLostException(new OperationCanceledException());
                }

                batch.Items[0].Fail(new JobError(JobErrorCodes.CommittedResultLost));
            };

            IReadOnlyList<PolledJob> polled = await PollAsync(JobRunKeys.Probe);

            // --- Escaped, it may be either item's, so neither runs again; marked, only the other item does ---
            Assert.Equal(
                [(first, JobStatus.Failed, JobErrorCodes.CommittedResultLost), escapes ? (second, JobStatus.Failed, JobErrorCodes.CommittedResultLost) : (second, JobStatus.Pending, null)],
                polled.Select(static job => (job.JobId, job.Status, job.ErrorCode)));
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public async Task An_action_that_committed_only_part_of_its_work_fails_its_job_with_its_code_and_results_and_never_runs_again(bool guardFails)
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe, runAs: WellKnownIds.SystemUserId);
            foreach (int offset in (int[])[0, 1, 2])
            {
                await fixture.InsertShipmentAsync(FirstShipment + offset, await fixture.InsertJobAsync(JobRunKeys.Inbox, dueSecondsAgo: -3600), $"stored-{offset}");
            }

            fixture.Script.Probe = async (batch, context) =>
            {
                if (guardFails)
                {
                    // The tenant's permissions move while the handler runs, so the completion's guard fails.
                    await SqlServerFixture.ExecuteAsync(fixture.ConnectionString, "UPDATE [core].[VersionTags] SET [Tag] = NEWID() WHERE [Name] = N'permissions';");
                }

                _ = await context.Services.GetRequiredService<EntityService<Shipment, long>>()
                    .ExecuteActionAsync(RunShipmentService.Dispatch, [FirstShipment, FirstShipment + 1, FirstShipment + 2], null, new ActionOptions(), Token);
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            // --- The action committed its part; the job fails with what it answered ---
            Assert.Equal(new PolledJob(id, JobRunKeys.Probe, PolledJobEnd.Completed, JobStatus.Failed, RunShipmentService.PartialCode), polled);
            JobRow row = await fixture.JobAsync(id);
            Assert.Equal(/*lang=json,strict*/ """{"count":2,"failed":["7001","7002"],"results":["7000"]}""", row.ErrorArgumentsJson);
            FakeLogRecord logged = Assert.Single(fixture.Log.GetSnapshot(), static record => record.Id.Name == "JobActionPartiallyFailed");
            Assert.Equal(row.ErrorTraceId, TraceIdOf(logged));
            Assert.Equal(JobNotices.FailedType, Assert.Single(fixture.Notices.Raised).Type);

            // --- Nothing is due again, and the action ran once ---
            Assert.Empty(await PollAsync(JobRunKeys.Probe));
            Assert.Equal([FirstShipment, FirstShipment + 1, FirstShipment + 2], Assert.Single(fixture.Script.Dispatched));
            Assert.Equal(["stored-0+dispatched", "stored-1", "stored-2"], await PayloadsAsync());
        }

        [Fact]
        public async Task A_tag_the_transactions_recheck_finds_moved_interrupts_every_item_without_the_handlers_statements_or_an_attempt_spent()
        {
            int first = await fixture.InsertJobAsync(JobRunKeys.Probe);
            int second = await fixture.InsertJobAsync(JobRunKeys.Probe);
            fixture.Script.Probe = static (batch, context) =>
            {
                foreach (JobItem<Job> item in batch.Items)
                {
                    Note(batch.Batch, item.Job.Id, "probed");
                }

                // The work rests on a settings tag the tenant has moved since: the prologue's guard
                // passes, and the transaction's re-check of the batch's dependencies refuses the persist.
                batch.Batch.DependsOn([new VersionTagDependency(VersionTagNames.Settings, new VersionTag(Guid.NewGuid()), VersionTagMismatchPolicy.Rerun)]);
                return Task.CompletedTask;
            };
            using MetricCollector<long> stale = new(fixture.Tenant.Services.GetRequiredService<IMeterFactory>(), CacheTelemetryNames.MeterName, CacheTelemetryNames.Stale);

            IReadOnlyList<PolledJob> polled = await PollAsync(JobRunKeys.Probe);

            Assert.Equal([(first, JobStatus.Pending, null), (second, JobStatus.Pending, null)], polled.Select(static job => (job.JobId, job.Status, job.ErrorCode)));
            JobRow row = await fixture.JobAsync(first);
            Assert.Equal((0, 1, null, null), (row.Attempts, row.Interruptions, row.ErrorCode, row.LeaseToken));
            Assert.InRange(row.DueAt, DateTimeOffset.UtcNow.AddMinutes(-1), DateTimeOffset.UtcNow.AddMinutes(1));
            Assert.Empty(await fixture.RunLogAsync());

            // --- The refusal came from the transaction's re-check, not from the prologue's guard ---
            CollectedMeasurement<long> measured = Assert.Single(stale.GetMeasurementSnapshot());
            Assert.Equal("write-guard", measured.Tags[CacheTelemetryNames.StalePhaseTag]);
        }

        [Fact]
        public async Task A_completion_whose_fresh_batch_fails_too_records_nothing_and_leaves_the_lease_to_lapse()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe);
            fixture.Notices.Refuses = true;
            fixture.Script.Probe = (batch, _) =>
            {
                Note(batch.Batch, id, "probed");
                throw new JobFailedException(new JobError("Test.Broken"));
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            // --- The failure's notice can be appended neither to the composed batch nor to the fresh one ---
            Assert.Equal(new PolledJob(id, JobRunKeys.Probe, PolledJobEnd.Lapsed, null, null), polled);
            JobRow row = await fixture.JobAsync(id);
            Assert.Equal((nameof(JobStatus.Running), 1, null), (row.Status, row.Attempts, row.ErrorCode));
            Assert.NotNull(row.LeaseToken);
            Assert.Empty(await fixture.RunLogAsync());
            Assert.Empty(fixture.Events.Published);
            Assert.Equal(2, fixture.Log.GetSnapshot().Count(static record => record.Id.Name == "JobCompletionFailed"));
        }

        [Fact]
        public async Task A_handler_that_executes_its_invocations_batch_is_refused_and_the_worker_sends_it_with_the_outcomes()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe);
            InvalidOperationException? refused = null;
            fixture.Script.Probe = async (batch, _) =>
            {
                Note(batch.Batch, id, "probed");
                refused = await Assert.ThrowsAsync<InvalidOperationException>(() => batch.Batch.ExecuteAsync(Token));
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            Assert.NotNull(refused);
            Assert.Contains("sent by the worker", refused.Message, StringComparison.Ordinal);
            Assert.Equal(new PolledJob(id, JobRunKeys.Probe, PolledJobEnd.Completed, JobStatus.Succeeded, null), polled);
            Assert.Equal(["probed"], await fixture.RunLogAsync());
        }

        [Fact]
        public async Task A_caller_statement_writing_the_job_table_is_refused_while_the_completions_own_write_passes()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe);
            InvalidOperationException? refused = null;
            fixture.Script.Probe = (batch, _) =>
            {
                // The test writes the job table from a type that owns no stack, deliberately, as a
                // handler's own statement would; the batch refuses it at append.
#pragma warning disable TELLMA0006
                refused = Assert.Throws<InvalidOperationException>(() => batch.Batch.Sql(
                    $"UPDATE [core].[Jobs] SET [LabelKey] = NULL WHERE [Id] = {id};",
                    new SqlOptions(writes: new HashSet<TableName> { JobStatements.Jobs })));
#pragma warning restore TELLMA0006
                return Task.CompletedTask;
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            Assert.NotNull(refused);
            Assert.Contains("owns", refused.Message, StringComparison.Ordinal);
            Assert.Equal(JobStatus.Succeeded, polled.Status);
        }

        [Fact]
        public async Task A_run_as_user_deactivated_while_the_handler_runs_fails_the_jobs_as_inactive_without_the_work_and_keeps_the_checkpoint()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe, runAs: DeactivatedUserId);
            fixture.Script.Probe = async (batch, _) =>
            {
                JobItem<Job> item = batch.Single;
                item.Progress.Report(30, null, new Checkpoint(3));
                Note(batch.Batch, id, "probed");

                // The user leaves the tenant while the handler runs; the completion's connect finds them inactive.
                await SqlServerFixture.ExecuteAsync(fixture.ConnectionString, Invariant($"UPDATE [core].[Users] SET [IsActive] = 0 WHERE [Id] = {DeactivatedUserId};"));
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            _ = Assert.Single(fixture.Script.Invocations);
            Assert.Equal(new PolledJob(id, JobRunKeys.Probe, PolledJobEnd.Completed, JobStatus.Failed, JobErrorCodes.UserInactive), polled);
            JobRow row = await fixture.JobAsync(id);
            Assert.Equal((nameof(JobStatus.Failed), JobErrorCodes.UserInactive, /*lang=json,strict*/ """{"page":3}""", null), (row.Status, row.ErrorCode, row.StateJson, row.LeaseToken));
            Assert.Empty(await fixture.RunLogAsync());
            Assert.Equal(
                [(JobNotices.FailedType, ActiveUserId)],
                fixture.Notices.Raised.Select(static notice => (notice.Type, Assert.Single(notice.RecipientIds))));
        }

        [Fact]
        public async Task A_handler_statement_failing_with_no_translation_retries_with_the_internal_code_and_writes_nothing()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe);
            fixture.Script.Probe = (batch, context) =>
            {
                Note(batch.Batch, id, "probed");
                _ = batch.Batch.Sql($"DECLARE @zero int = 0, @broken int; SET @broken = 1 / @zero;", SqlOptions.None);
                return Task.CompletedTask;
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            // --- The work is gone, and the outcomes alone record a retry of the unexpected failure ---
            Assert.Equal((PolledJobEnd.Completed, JobStatus.Pending, JobErrorCodes.Internal), (polled.End, polled.Status, polled.ErrorCode));
            JobRow row = await fixture.JobAsync(id);
            Assert.Equal((nameof(JobStatus.Pending), 1, JobErrorCodes.Internal, null), (row.Status, row.Attempts, row.ErrorCode, row.LeaseToken));
            Assert.Empty(await fixture.RunLogAsync());
            Assert.Contains(fixture.Log.GetSnapshot(), static record => record.Id.Name == "JobCompletionFailed");
        }

        // --- Releases and stops ---

        [Fact]
        public async Task A_host_already_stopping_releases_the_claimed_rows_uncounted_without_running_the_handler()
        {
            int first = await fixture.InsertJobAsync(JobRunKeys.Probe);
            int second = await fixture.InsertJobAsync(JobRunKeys.Probe);
            using CancellationTokenSource host = new();
            await host.CancelAsync();

            IReadOnlyList<PolledJob> polled = await JobPollDriver.PollOnceAsync(fixture.Tenant, [JobRunKeys.Probe], host.Token, Token);

            Assert.Equal([(first, JobStatus.Pending), (second, JobStatus.Pending)], polled.Select(static job => (job.JobId, job.Status)));
            Assert.Empty(fixture.Script.Invocations);
            JobRow row = await fixture.JobAsync(first);
            Assert.Equal((0, 0, null, null, null), (row.Attempts, row.Interruptions, row.LeaseToken, row.ErrorCode, row.StateJson));
            Assert.Empty(fixture.Notices.Raised);
        }

        [Fact]
        public async Task A_stop_while_the_handler_runs_releases_an_untouched_item_and_interrupts_an_observed_one_on_its_last_attempt()
        {
            int observed = await fixture.InsertJobAsync(JobRunKeys.Probe, attempts: 2);
            int untouched = await fixture.InsertJobAsync(JobRunKeys.Probe);
            using CancellationTokenSource host = new();
            fixture.Script.Probe = async (batch, _) =>
            {
                batch.Items[0].Progress.Report(10, null, new Checkpoint(1));
                await host.CancelAsync();
                batch.Items[0].CancellationToken.ThrowIfCancellationRequested();
            };

            IReadOnlyList<PolledJob> polled = await JobPollDriver.PollOnceAsync(fixture.Tenant, [JobRunKeys.Probe], host.Token, Token);

            Assert.Equal([(observed, JobStatus.Pending), (untouched, JobStatus.Pending)], polled.Select(static job => (job.JobId, job.Status)));
            JobRow retried = await fixture.JobAsync(observed);
            Assert.Equal((2, 1, /*lang=json,strict*/ """{"page":1}""", null), (retried.Attempts, retried.Interruptions, retried.StateJson, retried.ErrorCode));
            JobRow released = await fixture.JobAsync(untouched);
            Assert.Equal((0, 0), (released.Attempts, released.Interruptions));
        }

        // --- Renewals ---

        [Fact]
        public async Task A_flush_that_finds_the_row_claimed_elsewhere_stops_the_item_and_the_scope_and_records_nothing()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe);
            (bool Cancelled, JobCancellationReason Reason)? seen = null;
            Exception? scopeStatement = null;
            fixture.Script.Probe = async (batch, context) =>
            {
                JobItem<Job> item = batch.Single;
                Note(batch.Batch, id, "probed");

                // Another instance takes the row once this one's lease lapsed; the flush's renewal finds it gone.
                await SqlServerFixture.ExecuteAsync(fixture.ConnectionString, Invariant($"UPDATE [core].[Jobs] SET [LeaseToken] = NEWID() WHERE [Id] = {id};"));
                await item.Progress.FlushAsync(Token);
                seen = (item.CancellationToken.IsCancellationRequested, item.CancellationReason);

                // The scope stops with the lease: its next statement is cancelled before it is sent.
                IDataBatch chunk = context.Services.GetRequiredService<ITenantDatabase>().CreateBatch(BatchPurpose.Persist);
                Note(chunk, id, "chunk");
                scopeStatement = await Record.ExceptionAsync(() => chunk.ExecuteAsync(Token));
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            Assert.Equal((true, JobCancellationReason.LeaseLost), seen);
            _ = Assert.IsAssignableFrom<OperationCanceledException>(scopeStatement);
            Assert.Equal(new PolledJob(id, JobRunKeys.Probe, PolledJobEnd.LostLease, null, null), polled);
            JobRow row = await fixture.JobAsync(id);
            Assert.Equal((nameof(JobStatus.Running), 1, null), (row.Status, row.Attempts, row.ErrorCode));
            Assert.Empty(await fixture.RunLogAsync());
            Assert.Empty(fixture.Events.Published);
            Assert.Contains(fixture.Log.GetSnapshot(), static record => record.Id.Name == "JobLeaseLost");
        }

        [Fact]
        public async Task A_flush_that_finds_a_cancel_requested_stops_the_item_alone_and_the_job_ends_cancelled()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe);
            (bool Cancelled, JobCancellationReason Reason)? seen = null;
            fixture.Script.Probe = async (batch, context) =>
            {
                JobItem<Job> item = batch.Single;
                await SqlServerFixture.ExecuteAsync(fixture.ConnectionString, Invariant($"UPDATE [core].[Jobs] SET [CancelRequestedAt] = SYSUTCDATETIME() WHERE [Id] = {id};"));
                await item.Progress.FlushAsync(Token);
                seen = (item.CancellationToken.IsCancellationRequested, item.CancellationReason);

                // The scope still runs: the handler's own chunk commits before it honours the stop.
                IDataBatch chunk = context.Services.GetRequiredService<ITenantDatabase>().CreateBatch(BatchPurpose.Persist);
                Note(chunk, id, "chunk");
                _ = await chunk.ExecuteAsync(Token);
                item.CancellationToken.ThrowIfCancellationRequested();
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            Assert.Equal((true, JobCancellationReason.CancelRequested), seen);
            Assert.Equal(["chunk"], await fixture.RunLogAsync());
            Assert.Equal((PolledJobEnd.Completed, JobStatus.Cancelled, JobErrorCodes.Cancelled), (polled.End, polled.Status, polled.ErrorCode));
            JobRow row = await fixture.JobAsync(id);
            Assert.Equal((nameof(JobStatus.Cancelled), null), (row.Status, row.LeaseToken));
            Assert.Empty(fixture.Notices.Raised);
        }

        // --- Checkpoints ---

        [Fact]
        public async Task A_resumed_item_reads_the_checkpoint_its_claim_returned_and_the_completion_keeps_it()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe, attempts: 1, stateJson: /*lang=json,strict*/ """{"page":7}""");
            int? resumedAt = null;
            fixture.Script.Probe = (batch, _) =>
            {
                resumedAt = batch.Single.State<Checkpoint>()?.Page;
                return Task.CompletedTask;
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            Assert.Equal(7, resumedAt);
            Assert.Equal(JobStatus.Succeeded, polled.Status);
            JobRow row = await fixture.JobAsync(id);
            Assert.Equal((2, /*lang=json,strict*/ """{"page":7}"""), (row.Attempts, row.StateJson));
        }

        [Fact]
        public async Task An_appended_checkpoint_counts_and_tells_the_requester_only_once_its_chunk_committed()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe, stateJson: /*lang=json,strict*/ """{"page":1}""");
            List<int?> seen = [];
            int changesBeforeRollback = -1;
            fixture.Script.Probe = async (batch, context) =>
            {
                JobItem<Job> item = batch.Single;
                ITenantDatabase database = context.Services.GetRequiredService<ITenantDatabase>();

                // --- The first chunk commits with its checkpoint ---
                IDataBatch first = database.CreateBatch(BatchPurpose.Persist);
                Note(first, id, "chunk-1");
                item.Progress.Append(first, 50, null, new Checkpoint(2));
                seen.Add(item.State<Checkpoint>()?.Page);
                _ = await first.ExecuteAsync(Token);
                seen.Add(item.State<Checkpoint>()?.Page);
                changesBeforeRollback = fixture.Events.Published.Count;

                // --- The second chunk breaks, and its checkpoint rolls back with it ---
                IDataBatch second = database.CreateBatch(BatchPurpose.Persist);
                Note(second, id, "chunk-2");
                item.Progress.Append(second, 75, null, new Checkpoint(3));
                _ = second.Sql($"DECLARE @zero int = 0, @broken int; SET @broken = 1 / @zero;", SqlOptions.None);
                _ = await Assert.ThrowsAnyAsync<Exception>(() => second.ExecuteAsync(Token));
                seen.Add(item.State<Checkpoint>()?.Page);
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            Assert.Equal([1, 2, 2], seen);
            Assert.Equal(1, changesBeforeRollback);
            Assert.Equal(JobStatus.Succeeded, polled.Status);
            Assert.Equal(/*lang=json,strict*/ """{"page":2}""", (await fixture.JobAsync(id)).StateJson);
            Assert.Equal(["chunk-1"], await fixture.RunLogAsync());
            Assert.Equal([id, id], ChangedJobs());
        }

        [Fact]
        public async Task A_checkpoint_whose_commit_only_the_probe_proved_is_the_items_and_the_completion_keeps_it()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe, stateJson: /*lang=json,strict*/ """{"page":1}""");
            int? page = null;
            fixture.Script.Probe = async (batch, context) =>
            {
                JobItem<Job> item = batch.Single;
                IDataBatch chunk = context.Services.GetRequiredService<ITenantDatabase>().CreateBatch(BatchPurpose.Persist);
                Note(chunk, id, "chunk-1");
                item.Progress.Append(chunk, 50, null, new Checkpoint(2));
                fixture.Audit.LoseResponse(batchesAhead: 0);
                _ = await Assert.ThrowsAsync<DataAccessAmbiguousException>(() => chunk.ExecuteAsync(Token));
                Assert.IsAssignableFrom<IBatchProvenCommit>(chunk).RunProvenCommitCallbacks(static (_, failure) => throw failure);
                page = item.State<Checkpoint>()?.Page;
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            Assert.Equal((JobStatus.Succeeded, 2, 1), (polled.Status, page, fixture.Audit.ResponsesLost));
            Assert.Equal(/*lang=json,strict*/ """{"page":2}""", (await fixture.JobAsync(id)).StateJson);
        }

        [Theory]
        [InlineData(false, 0)]
        [InlineData(true, 0)]
        [InlineData(false, 9)]
        public async Task The_completion_never_puts_an_older_checkpoint_over_one_whose_chunk_lost_its_response(bool escapes, int reportedSince)
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe, stateJson: /*lang=json,strict*/ """{"page":1}""");
            int? page = null;
            fixture.Script.Probe = async (batch, context) =>
            {
                JobItem<Job> item = batch.Single;
                IDataBatch chunk = context.Services.GetRequiredService<ITenantDatabase>().CreateBatch(BatchPurpose.Persist);
                Note(chunk, id, "chunk-1");
                item.Progress.Append(chunk, 50, null, new Checkpoint(2));
                fixture.Audit.LoseResponse(JobStatements.Jobs, CommitVerdict.Unknown);
                Exception? lost = await Record.ExceptionAsync(() => chunk.ExecuteAsync(Token));
                page = item.State<Checkpoint>()?.Page;
                if (reportedSince > 0)
                {
                    item.Progress.Report(null, null, new Checkpoint(reportedSince));
                }

                if (escapes)
                {
                    throw new InvalidOperationException("The handler gave up.", lost);
                }
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            // --- The run cannot know, so the item keeps its own; the stored one moved with the chunk and stays ---
            Assert.Equal((escapes ? JobStatus.Pending : JobStatus.Succeeded, 1, 1), (polled.Status, page, fixture.Audit.ResponsesLost));
            Assert.Equal(["chunk-1"], await fixture.RunLogAsync());

            // --- One the handler reported afterwards is newer than both ---
            Assert.Equal(Invariant($"{{\"page\":{(reportedSince > 0 ? reportedSince : 2)}}}"), (await fixture.JobAsync(id)).StateJson);
        }

        [Fact]
        public async Task A_checkpoint_appended_under_a_lost_lease_rolls_its_chunk_back()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe);
            Exception? refused = null;
            fixture.Script.Probe = async (batch, context) =>
            {
                await SqlServerFixture.ExecuteAsync(fixture.ConnectionString, Invariant($"UPDATE [core].[Jobs] SET [LeaseToken] = NEWID() WHERE [Id] = {id};"));
                IDataBatch chunk = context.Services.GetRequiredService<ITenantDatabase>().CreateBatch(BatchPurpose.Persist);
                Note(chunk, id, "chunk-1");
                batch.Single.Progress.Append(chunk, 50, null, new Checkpoint(2));
                refused = await Record.ExceptionAsync(() => chunk.ExecuteAsync(Token));
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            Assert.True(refused is not null && JobCompletionFailures.IsLeaseLost(refused), $"The chunk fails on the fence: {refused}");
            Assert.Equal(PolledJobEnd.LostLease, polled.End);
            Assert.Empty(await fixture.RunLogAsync());
            Assert.Empty(fixture.Events.Published);
            Assert.Null((await fixture.JobAsync(id)).StateJson);
        }

        [Fact]
        public async Task A_checkpoint_appended_to_the_completion_batch_is_refused_and_a_reported_one_completes_with_the_job()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe);
            ArgumentException? refused = null;
            fixture.Script.Probe = (batch, _) =>
            {
                JobItem<Job> item = batch.Single;
                Note(batch.Batch, id, "probed");
                refused = Assert.Throws<ArgumentException>(() => item.Progress.Append(batch.Batch, 100, null, new Checkpoint(4)));

                // The final checkpoint is reported instead; the completion records it.
                item.Progress.Report(100, null, new Checkpoint(4));
                return Task.CompletedTask;
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            Assert.NotNull(refused);
            Assert.Equal("batch", refused.ParamName);
            Assert.Equal(new PolledJob(id, JobRunKeys.Probe, PolledJobEnd.Completed, JobStatus.Succeeded, null), polled);
            JobRow row = await fixture.JobAsync(id);
            Assert.Equal((nameof(JobStatus.Succeeded), /*lang=json,strict*/ """{"page":4}"""), (row.Status, row.StateJson));
            Assert.Equal(["probed"], await fixture.RunLogAsync());
        }

        // --- Warnings ---

        [Fact]
        public async Task A_warning_the_enqueuing_scope_confirmed_is_stored_with_the_job_and_passes_its_run()
        {
            Shipment shipment = new() { Id = FirstShipment };
            await SqlServerFixture.ExecuteAsync(
                fixture.ConnectionString,
                Invariant($"INSERT INTO [fixture].[Shipments] ([Id], [State], [Payload], [CreatedAt], [CreatedById], [ModifiedAt], [ModifiedById]) VALUES ({FirstShipment}, 'Pending', N'stored-0', SYSDATETIMEOFFSET(), 1, SYSDATETIMEOFFSET(), 1);"));

            // --- The user's scope confirmed the warning, and enqueues ---
            TenantScope scope = await fixture.Tenant.Services.GetRequiredService<ITenantScopeFactory>().CreateScopeAsync(
                JobScopes.RunAs(FixtureTenant.TenantId, ActiveUserId, traceParent: null), cancellationToken: Token);
            int id;
            await using (scope)
            {
                scope.Services.GetRequiredService<Confirmations>().Seed([JobRunKeys.Backdated]);
                id = Assert.Single(await scope.Services.GetRequiredService<IJobQueue>().EnqueueAsync([new JobRequest(JobRunKeys.Ship, null, null, ActiveUserId, null, shipment)], Token));
            }

            Assert.Equal(JobRunKeys.Backdated, (await fixture.JobAsync(id)).ConfirmedKeys);
            fixture.Script.Ship = static async (batch, context, writer) =>
            {
                batch.Single.Item.Payload = "backdated";
                _ = await writer.EnlistSaveAsync(context.Host, [batch.Single.Item]);
                context.Host.Confirmations.Require(JobRunKeys.Backdated, [batch.Single.Item.Id]);
                _ = await context.Host.PersistAsync(Token);
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Ship));

            Assert.Equal(JobStatus.Succeeded, polled.Status);
            Assert.Equal(["backdated"], await PayloadsAsync());
        }

        [Fact]
        public async Task An_unconfirmed_warning_leaves_its_jobs_waiting_with_their_checkpoint_and_tells_the_requester_or_the_administrators()
        {
            int requested = await fixture.InsertJobAsync(JobRunKeys.Probe);
            int unrequested = await fixture.InsertJobAsync(JobRunKeys.Probe, requestedBy: null);
            fixture.Script.Probe = static async (batch, context) =>
            {
                foreach (JobItem<Job> item in batch.Items)
                {
                    item.Progress.Report(null, null, new Checkpoint(4));
                }

                context.Host.Confirmations.Require(JobRunKeys.Backdated, [1, 2], new Dictionary<string, object?> { ["date"] = "2026-01-31" });
                context.Host.Confirmations.Require(JobRunKeys.Negative, [3]);
                _ = await context.Host.PersistAsync(Token);
            };

            IReadOnlyList<PolledJob> polled = await PollAsync(JobRunKeys.Probe);

            // --- Waiting, without an error, the checkpoint kept and due at once ---
            Assert.Equal([JobStatus.PendingConfirmation, JobStatus.PendingConfirmation], polled.Select(static job => job.Status));
            JobRow row = await fixture.JobAsync(requested);
            Assert.Equal((nameof(JobStatus.PendingConfirmation), null, null, null, /*lang=json,strict*/ """{"page":4}"""), (row.Status, row.ErrorCode, row.ErrorArgumentsJson, row.ErrorTraceId, row.StateJson));
            Assert.InRange(row.DueAt, DateTimeOffset.UtcNow.AddMinutes(-1), DateTimeOffset.UtcNow.AddMinutes(1));

            // --- Every warning and the total count ---
            using var pending = JsonDocument.Parse(row.PendingConfirmationsJson!);
            Assert.Equal(2, pending.RootElement.GetProperty("count").GetInt32());
            Assert.Equal(
                [JobRunKeys.Backdated, JobRunKeys.Negative],
                pending.RootElement.GetProperty("items").EnumerateArray().Select(static item => item.GetProperty("key").GetString()));

            // --- The notice, once per job, to the requester or to the administrators ---
            Assert.Equal(
                [(JobNotices.PendingConfirmationType, ActiveUserId), (JobNotices.PendingConfirmationType, AdministratorId)],
                fixture.Notices.Raised.Select(static notice => (notice.Type, Assert.Single(notice.RecipientIds))));
            Assert.Equal(new JobPendingConfirmationArguments(JobRunKeys.Probe, 2), fixture.Notices.Raised[0].Arguments);
            Assert.Equal(Invariant($"{JobNotices.PendingConfirmationType}:{unrequested}"), fixture.Notices.Raised[1].DedupKey);
        }

        [Fact]
        public async Task Seventeen_distinct_warnings_fail_the_job_as_too_many_to_confirm()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe);
            fixture.Script.Probe = static async (batch, context) =>
            {
                foreach (string key in JobRunKeys.Numbered)
                {
                    context.Host.Confirmations.Require(key, [1]);
                }

                _ = await context.Host.PersistAsync(Token);
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            Assert.Equal((JobStatus.Failed, JobErrorCodes.TooManyConfirmations), (polled.Status, polled.ErrorCode));
            JobRow row = await fixture.JobAsync(id);
            Assert.Equal((/*lang=json,strict*/ """{"count":17}""", null), (row.ErrorArgumentsJson, row.PendingConfirmationsJson));
        }

        [Fact]
        public async Task A_warning_that_would_take_the_confirmed_keys_past_their_column_fails_the_job()
        {
            // The stored keys take 1,994 characters; one more key takes them past 2,000.
            string stored = string.Join(',', Enumerable.Range(0, 133).Select(static index => string.Create(CultureInfo.InvariantCulture, $"Test.Filler{index:D3}")));
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe, confirmedKeys: stored);
            fixture.Script.Probe = static async (batch, context) =>
            {
                context.Host.Confirmations.Require(JobRunKeys.Negative, [1]);
                _ = await context.Host.PersistAsync(Token);
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            Assert.Equal(1_994, stored.Length);
            Assert.Equal((JobStatus.Failed, JobErrorCodes.TooManyConfirmations), (polled.Status, polled.ErrorCode));
            Assert.Equal(/*lang=json,strict*/ """{"count":1}""", (await fixture.JobAsync(id)).ErrorArgumentsJson);
        }

        [Fact]
        public async Task Warnings_past_sixty_four_kilobytes_keep_the_first_of_every_key_and_the_total_count()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Probe);
            fixture.Script.Probe = static async (batch, context) =>
            {
                // Sixty warnings of about 2 KB each take the record to some 120 KB.
                Dictionary<string, object?> bulky = new(StringComparer.Ordinal) { ["text"] = new string('x', 2_000) };
                for (int index = 0; index < 60; index++)
                {
                    context.Host.Confirmations.Require(JobRunKeys.Backdated, [index], bulky);
                }

                context.Host.Confirmations.Require(JobRunKeys.Negative, [1], bulky);
                _ = await context.Host.PersistAsync(Token);
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Probe));

            Assert.Equal(JobStatus.PendingConfirmation, polled.Status);
            string record = (await fixture.JobAsync(id)).PendingConfirmationsJson!;
            Assert.InRange(Encoding.UTF8.GetByteCount(record), 0, JobLimits.MaxPendingConfirmationsBytes);
            using var pending = JsonDocument.Parse(record);
            Assert.Equal(61, pending.RootElement.GetProperty("count").GetInt32());
            string?[] keys = [.. pending.RootElement.GetProperty("items").EnumerateArray().Select(static item => item.GetProperty("key").GetString())];
            Assert.True(keys.Length < 61);
            Assert.Equal((JobRunKeys.Backdated, JobRunKeys.Negative), (keys[0], keys[^1]));
        }

        [Fact]
        public async Task A_cancelled_row_of_a_handler_that_commits_in_steps_runs_with_its_token_cancelled_records_its_stop_and_ends_cancelled()
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Steps, attempts: 1, stateJson: /*lang=json,strict*/ """{"page":5}""", cancelRequested: true);
            await fixture.InsertShipmentAsync(FirstShipment, id, "stored-0");
            (bool Cancelled, JobCancellationReason Reason)? seen = null;
            fixture.Script.Steps = async (batch, context, writer) =>
            {
                JobItem<Shipment> item = batch.Single;
                seen = (item.CancellationToken.IsCancellationRequested, item.CancellationReason);

                // The stop is recorded on the owning row, under the scope's own token, which still runs.
                item.Item.Payload = "stopped";
                _ = await writer.EnlistSaveAsync(context.Host, [item.Item]);
                _ = await context.Host.PersistAsync(Token);
            };

            PolledJob polled = Assert.Single(await PollAsync(JobRunKeys.Steps));

            Assert.Equal((true, JobCancellationReason.CancelRequested), seen);
            Assert.Equal((JobStatus.Cancelled, JobErrorCodes.Cancelled), (polled.Status, polled.ErrorCode));
            Assert.Equal(["stopped"], await PayloadsAsync());
            JobRow row = await fixture.JobAsync(id);
            Assert.Equal((nameof(JobStatus.Cancelled), /*lang=json,strict*/ """{"page":5}"""), (row.Status, row.StateJson));
        }

        /// <summary>Enqueues jobs in a system scope.</summary>
        /// <param name="requests">The requests.</param>
        /// <returns>The new jobs' ids.</returns>
        private async Task<IReadOnlyList<int>> EnqueueAsync(params JobRequest[] requests)
        {
            await using AsyncServiceScope scope = fixture.Tenant.CreateScope(WellKnownIds.SystemUserId);
            return await scope.ServiceProvider.GetRequiredService<IJobQueue>().EnqueueAsync(requests, Token);
        }

        /// <summary>Runs one poll of the given handlers.</summary>
        /// <param name="keys">The handler keys.</param>
        /// <returns>The polled jobs.</returns>
        private Task<IReadOnlyList<PolledJob>> PollAsync(params string[] keys)
        {
            return JobPollDriver.PollOnceAsync(fixture.Tenant, keys, cancellationToken: Token);
        }

        /// <summary>Stores a job of the shipment handler and the shipment that owns it.</summary>
        /// <param name="offset">The shipment's offset past the first id.</param>
        /// <param name="payload">The shipment's payload.</param>
        /// <returns>The job's id.</returns>
        private async Task<int> ShipmentJobAsync(int offset, string payload)
        {
            int id = await fixture.InsertJobAsync(JobRunKeys.Ship, dueSecondsAgo: 30 - offset);
            await fixture.InsertShipmentAsync(FirstShipment + offset, id, payload);
            return id;
        }

        /// <summary>The shipments' payloads, in id order.</summary>
        /// <returns>The payloads.</returns>
        private async Task<IReadOnlyList<string?>> PayloadsAsync()
        {
            List<string?> payloads = [];
            await using Microsoft.Data.SqlClient.SqlConnection connection = new(fixture.ConnectionString);
            await connection.OpenAsync(Token);
            await using Microsoft.Data.SqlClient.SqlCommand command = connection.CreateCommand();
            command.CommandText = "SELECT [Payload] FROM [fixture].[Shipments] ORDER BY [Id];";
            await using Microsoft.Data.SqlClient.SqlDataReader reader = await command.ExecuteReaderAsync(Token);
            while (await reader.ReadAsync(Token))
            {
                payloads.Add(reader.IsDBNull(0) ? null : reader.GetString(0));
            }

            return payloads;
        }

        /// <summary>Appends a handler's own statement: a note in the raw table.</summary>
        /// <param name="batch">The batch.</param>
        /// <param name="jobId">The job the note is for.</param>
        /// <param name="note">The note.</param>
        private static void Note(IDataBatch batch, int jobId, string note)
        {
            _ = batch.Sql($"INSERT INTO [test].[RunLog] ([JobId], [Note]) VALUES ({jobId}, {note});", new SqlOptions(writes: RunLogWrites));
        }

        /// <summary>The jobs the change events published so far name, in order, each event checked to reach the requester alone.</summary>
        /// <returns>The jobs' ids.</returns>
        private IReadOnlyList<int> ChangedJobs()
        {
            return [.. fixture.Events.Published.Select(static published =>
            {
                Assert.Equal((JobNotices.ChangedEvent, ActiveUserId), (published.Name, Assert.Single(published.UserIds)));
                return Assert.IsType<JobChangedPayload>(published.Payload).JobId;
            })];
        }

        /// <summary>
        ///     Asserts what a completion whose response was lost announced: the poller woken, the job's
        ///     change to its requester, and its notices handed to the notifier's announcement of a proven
        ///     commit, which tells their recipients' inboxes.
        /// </summary>
        /// <param name="jobId">The requested job.</param>
        /// <param name="recipients">The notices' recipients, in ascending order.</param>
        private void AssertAnnouncedAfterLostResponse(int jobId, int[] recipients)
        {
            Assert.True(fixture.Wakes > 0);
            ClientEvent changed = Assert.Single(fixture.Events.Published, static published => published.Name == JobNotices.ChangedEvent);
            Assert.Equal((ActiveUserId, jobId), (Assert.Single(changed.UserIds), Assert.IsType<JobChangedPayload>(changed.Payload).JobId));
            Assert.Equal(recipients, fixture.Notices.Proven.SelectMany(static notice => notice.RecipientIds).Distinct().Order());
        }

        /// <summary>The trace id a log record's scopes carry, as the logger factory adds it from the current activity.</summary>
        /// <param name="record">The record.</param>
        /// <returns>The trace id; null when the record was logged outside any activity.</returns>
        private static string? TraceIdOf(FakeLogRecord record)
        {
            return record.Scopes
                .OfType<IEnumerable<KeyValuePair<string, object?>>>()
                .SelectMany(static scope => scope)
                .Where(static pair => pair.Key == "TraceId")
                .Select(static pair => pair.Value?.ToString())
                .FirstOrDefault();
        }

        /// <summary>Formats a string with the invariant culture.</summary>
        /// <param name="text">The text.</param>
        /// <returns>The string.</returns>
        private static string Invariant(FormattableString text)
        {
            return FormattableString.Invariant(text);
        }

        /// <summary>A probe job's arguments.</summary>
        /// <param name="Count">The pages to read.</param>
        private sealed record Pages(int Count);

        /// <summary>A handler's checkpoint.</summary>
        /// <param name="Page">The page reached.</param>
        private sealed record Checkpoint(int Page);

        /// <summary>A scope factory that opens no scope, so a renewal through it fails once it has bound its leases.</summary>
        private sealed class UnavailableScopes : ITenantScopeFactory
        {
            /// <inheritdoc />
            public Task<TenantScope> CreateScopeAsync(RequestContextSnapshot snapshot, bool allowNonActive = false, CancellationToken cancellationToken = default)
            {
                return Task.FromException<TenantScope>(new InvalidOperationException("The test's renewal scope is unavailable."));
            }
        }
    }

    /// <summary>Jobs run with read-committed snapshot on, as provisioning creates a tenant database.</summary>
    /// <param name="fixture">The class's database.</param>
    [Trait("Category", "Integration")]
    public sealed class JobRunSnapshotTests(JobRunDatabase fixture) : JobRunTests(fixture), IClassFixture<JobRunDatabase>;

    /// <summary>Jobs run with read-committed snapshot off, where readers take shared locks.</summary>
    /// <param name="fixture">The class's database.</param>
    [Trait("Category", "Integration")]
    public sealed class JobRunLockingTests(LockingJobRunDatabase fixture) : JobRunTests(fixture), IClassFixture<LockingJobRunDatabase>;
}
