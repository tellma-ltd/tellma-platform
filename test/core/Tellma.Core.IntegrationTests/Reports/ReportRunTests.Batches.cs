// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using System.Collections.Concurrent;
using System.Globalization;
using System.Reflection;
using System.Runtime.ExceptionServices;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Access;
using Tellma.Core.Data;
using Tellma.Core.IntegrationTests.Access;

namespace Tellma.Core.IntegrationTests.Reports
{
    /// <summary>What a run asks of its batches: the reports' own command timeout, and the report's own Queryex version.</summary>
    public sealed partial class ReportRunTests
    {
        // --- The run's batches (spec 0033 §8.3 steps 3 and 5, §8.8) ---

        [Fact]
        public async Task Every_batch_of_a_run_carries_the_reports_timeout_and_its_defaults_and_statement_compile_under_the_reports_version()
        {
            BatchLog log = new();
            await using ServiceProvider instance = fixture.Connect.CreateInstance(services => services.Replace(ServiceDescriptor.Scoped<IGuardedBatchRunner>(
                provider => new WatchingRunner(ActivatorUtilities.CreateInstance<GuardedBatchRunner>(provider), log))));
            (_, string subject) = await fixture.SeedCallerAsync("Batches", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                {
                  "formatVersion": 1,
                  "parameters": [ { "key": "Least", "type": "Numeric", "default": "20" } ],
                  "filter": "Price >= @Least",
                  "summary": { "columns": [ { "path": "Kind" }, { "expr": "sum(Price) / count()" } ], "totals": true }
                }
                """;
            int id = await fixture.SaveAsync(subject, ReportKind.Summary, Document);
            int stored = await fixture.Connect.ScalarAsync<int>(
                ConnectDatabase.TenantA,
                string.Create(CultureInfo.InvariantCulture, $"SELECT [QueryexVersion] FROM [core].[Reports] WHERE [Id] = {id};"));

            ReportResult result = await fixture.RunAsync(subject, new ReportRunRequest(id, null, null), services: instance);

            // --- Three batches, each under the reports' 120 seconds: the load, the defaults and the statement ---
            TimeSpan timeout = new ReportsOptions().CommandTimeout;
            Assert.Equal(TimeSpan.FromSeconds(120), timeout);
            Assert.Equal([timeout, timeout, timeout], log.Timeouts);

            // --- The defaults and the statement under the version the report was saved under; the totals fold the statement's partials ---
            Assert.Equal([stored], log.ConstantVersions);
            RowQueryOptions? options = Assert.Single(log.RowOptions);
            Assert.Equal(stored, options?.QueryexVersion);
            Assert.Equal<decimal?>([40m, 30m], Numbers(result, 1));
            Assert.Equal(35m, TotalOf(result, 1));
        }

        [Fact]
        public async Task A_runs_statement_outwaits_the_hosts_command_timeout_under_the_reports_own()
        {
            await using ServiceProvider instance = fixture.Connect.CreateInstance(
                static services => services.PostConfigure<DataOptions>(static options => options.CommandTimeout = TimeSpan.FromSeconds(1)));
            (_, string subject) = await fixture.SeedCallerAsync("Long statement", ReadWidgets);
            ReportRunRequest request = Inline(ReportKind.List, Codes);
            _ = await fixture.RunAsync(subject, request, services: instance);

            // --- A schema change held open blocks the statement for three of the host's timeouts ---
            await using SqlConnection holder = new(fixture.Connect.ConnectionString(ConnectDatabase.TenantA));
            await holder.OpenAsync(Token);
            await using var transaction = (SqlTransaction)await holder.BeginTransactionAsync(Token);
            await using SqlCommand hold = new("ALTER TABLE [fixture].[Widgets] ADD CONSTRAINT [CK_Widgets_Long] CHECK (1 = 1); SELECT @@SPID;", holder, transaction);
            int spid = Convert.ToInt32(await hold.ExecuteScalarAsync(Token), CultureInfo.InvariantCulture);
            Task<ReportResult> run = fixture.RunAsync(subject, request, services: instance);
            await WaitUntilAsync(async () => await BlockedByAsync(spid) > 0);
            await Task.Delay(TimeSpan.FromSeconds(3), Token);
            Assert.False(run.IsCompleted);

            // --- Released, the same statement returns: it was never timed out and re-run ---
            await transaction.RollbackAsync(Token);
            ReportResult result = await run;
            Assert.Equal(["W1", "W2", "W3", "W4", "W5"], Strings(result, 0).Order());
        }

        /// <summary>What the run asked of the batches it composed.</summary>
        public sealed class BatchLog
        {
            /// <summary>Each composed batch's command timeout, as the batch ran with it.</summary>
            public ConcurrentQueue<TimeSpan?> Timeouts { get; } = new();

            /// <summary>The options of each rows query composed.</summary>
            public ConcurrentQueue<RowQueryOptions?> RowOptions { get; } = new();

            /// <summary>The Queryex version of each constant statement composed.</summary>
            public ConcurrentQueue<int> ConstantVersions { get; } = new();
        }

        /// <summary>A guarded runner that composes through a watching view of each batch, then records the batch's timeout.</summary>
        /// <param name="inner">The runner that runs the batches.</param>
        /// <param name="log">Where the calls are recorded.</param>
        private sealed class WatchingRunner(IGuardedBatchRunner inner, BatchLog log) : IGuardedBatchRunner
        {
            /// <inheritdoc />
            public Task<TResult> RunAsync<TResult>(
                BatchPurpose purpose,
                Func<ConnectedUser, IDataBatch, ValueTask> compose,
                Func<ConnectedUser, BatchOutcome, TResult> read,
                CancellationToken cancellationToken = default)
            {
                return inner.RunAsync(
                    purpose,
                    async (user, batch) =>
                    {
                        await compose(user, WatchedBatch.Over(batch, log));
                        log.Timeouts.Enqueue(batch.CommandTimeout);
                    },
                    read,
                    cancellationToken);
            }
        }

        /// <summary>A view of a batch that passes every call through, recording the rows queries' options and the constant statements' versions.</summary>
        public class WatchedBatch : DispatchProxy
        {
            /// <summary>The batch the calls reach.</summary>
            private IDataBatch? _inner;

            /// <summary>Where the calls are recorded.</summary>
            private BatchLog? _log;

            /// <summary>A watching view of a batch.</summary>
            /// <param name="inner">The batch.</param>
            /// <param name="log">Where the calls are recorded.</param>
            /// <returns>The view.</returns>
            internal static IDataBatch Over(IDataBatch inner, BatchLog log)
            {
                IDataBatch view = Create<IDataBatch, WatchedBatch>();
                var watched = (WatchedBatch)view;
                (watched._inner, watched._log) = (inner, log);
                return view;
            }

            /// <inheritdoc />
            protected override object? Invoke(MethodInfo? targetMethod, object?[]? args)
            {
                ArgumentNullException.ThrowIfNull(targetMethod);
                if (targetMethod.Name == nameof(IDataBatch.Rows))
                {
                    _log!.RowOptions.Enqueue((RowQueryOptions?)args![2]);
                }
                else if (targetMethod.Name == nameof(IDataBatch.EvaluateConstant))
                {
                    _log!.ConstantVersions.Enqueue((int)args![1]!);
                }

                try
                {
                    return targetMethod.Invoke(_inner, args);
                }
                catch (TargetInvocationException thrown) when (thrown.InnerException is Exception inner)
                {
                    ExceptionDispatchInfo.Capture(inner).Throw();
                    throw;
                }
            }
        }
    }
}
