// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using System.Data.Common;
using System.Diagnostics.Metrics;
using System.Globalization;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Data.Batches;
using Tellma.Core.Tenancy;

namespace Tellma.Core.IntegrationTests.Users
{
    /// <summary>
    ///     Takes the connection of an instance's first persist that writes the users away from it:
    ///     while the server still holds the batch short of its commit, by ending its session, or once
    ///     the server committed it, by closing the client's connection before the response was read.
    ///     Every later attempt runs through.
    /// </summary>
    internal sealed class PersistFault : IAsyncDisposable
    {
        /// <summary>
        ///     Sends the session id at once, then waits where the test holds the gate. It is the
        ///     batch's last statement but the platform's own epilogue, so every write came before it.
        /// </summary>
        private const string Text =
            "SELECT @@SPID AS [Spid];\nRAISERROR(N'', 0, 1) WITH NOWAIT;\nDECLARE @fxGate int;\nEXEC @fxGate = sp_getapplock N'fx-persist-fault', 'Shared', 'Transaction', 60000;";

        /// <summary>The database.</summary>
        private readonly string _connectionString;

        /// <summary>Whether the first attempt has committed; null when it is to be ended before its commit.</summary>
        private readonly Func<Task<bool>>? _committed;

        /// <summary>The connection holding the gate; null when it is open.</summary>
        private SqlConnection? _gate;

        /// <summary>Creates the fault; see <see cref="BeforeCommitAsync" /> and <see cref="AfterCommit" />.</summary>
        /// <param name="connectionString">The database.</param>
        /// <param name="committed">Whether the first attempt has committed; null when it is to be ended before its commit.</param>
        private PersistFault(string connectionString, Func<Task<bool>>? committed)
        {
            _connectionString = connectionString;
            _committed = committed;
        }

        /// <summary>How many attempts reached the end of their writes.</summary>
        public int Attempts { get; private set; }

        /// <summary>What another writer does once the first attempt was lost; nothing when null.</summary>
        public Func<Task>? OnLost { get; init; }

        /// <summary>The connection the instance's scope opened last.</summary>
        private SqlConnection? Current { get; set; }

        /// <summary>A fault that ends the first attempt's session while the server holds it short of its commit.</summary>
        /// <param name="connectionString">The database.</param>
        /// <param name="onLost">What another writer does once the attempt was lost; nothing when null.</param>
        /// <returns>The fault.</returns>
        public static async Task<PersistFault> BeforeCommitAsync(string connectionString, Func<Task>? onLost = null)
        {
            // Unpooled, so closing it ends the session and with it the lock.
            SqlConnection gate = new(new SqlConnectionStringBuilder(connectionString) { Pooling = false }.ConnectionString);
            await gate.OpenAsync(TestContext.Current.CancellationToken);
            await using SqlCommand close = gate.CreateCommand();
            close.CommandText = "EXEC sp_getapplock N'fx-persist-fault', 'Exclusive', 'Session';";
            _ = await close.ExecuteNonQueryAsync(TestContext.Current.CancellationToken);
            return new PersistFault(connectionString, committed: null) { _gate = gate, OnLost = onLost };
        }

        /// <summary>A fault that closes the first attempt's connection once the server committed it.</summary>
        /// <param name="connectionString">The database.</param>
        /// <param name="committed">Whether the attempt has committed.</param>
        /// <returns>The fault.</returns>
        public static PersistFault AfterCommit(string connectionString, Func<Task<bool>> committed)
        {
            return new PersistFault(connectionString, committed);
        }

        /// <summary>Runs an action whenever an instance's commit probe answers that nothing committed, before the batch runs again.</summary>
        /// <param name="meters">The instance's meters.</param>
        /// <param name="action">The action.</param>
        /// <returns>The listener, which stops when disposed.</returns>
        public static MeterListener OnNotCommitted(IMeterFactory meters, Action action)
        {
            MeterListener listener = new()
            {
                InstrumentPublished = (instrument, listening) =>
                {
                    if (ReferenceEquals(instrument.Meter.Scope, meters) && instrument.Name == DataTelemetryNames.CommitProbes)
                    {
                        listening.EnableMeasurementEvents(instrument);
                    }
                },
            };
            listener.SetMeasurementEventCallback<long>((_, _, tags, _) =>
            {
                foreach (KeyValuePair<string, object?> tag in tags)
                {
                    if (tag.Key == DataTelemetryNames.OutcomeTag && Equals(tag.Value, DataMetrics.ProbeNotCommitted))
                    {
                        action();
                    }
                }
            });
            listener.Start();
            return listener;
        }

        /// <summary>Puts the fault into an instance's persists.</summary>
        /// <param name="services">The instance's services.</param>
        public void AddTo(IServiceCollection services)
        {
            ArgumentNullException.ThrowIfNull(services);
            Func<IServiceProvider, object> open = services.Last(static descriptor => descriptor.ServiceType == typeof(ITenantConnectionProvider)).ImplementationFactory
                ?? throw new InvalidOperationException("The fixture composes its tenant connection provider from a factory.");
            _ = services.Replace(ServiceDescriptor.Scoped<ITenantConnectionProvider>(scope => new Watched((ITenantConnectionProvider)open(scope), this)));
            _ = services.AddSingleton<IDataBatchContributor>(new Contributor(this));
        }

        /// <inheritdoc />
        public async ValueTask DisposeAsync()
        {
            await OpenGateAsync();
        }

        /// <summary>Lets every attempt past the gate.</summary>
        /// <returns>A task that completes when the gate is open.</returns>
        private async Task OpenGateAsync()
        {
            if (_gate is SqlConnection gate)
            {
                _gate = null;
                await gate.DisposeAsync();
            }
        }

        /// <summary>Loses the connection of the first attempt; a later one runs through.</summary>
        /// <param name="session">The attempt's session.</param>
        /// <returns>A task that completes when it is lost.</returns>
        private async Task ReachedAsync(int session)
        {
            if (++Attempts > 1)
            {
                await OpenGateAsync();
                return;
            }

            if (_committed is null)
            {
                await SqlServerFixture.ExecuteAsync(_connectionString, string.Create(CultureInfo.InvariantCulture, $"KILL {session};"));
                await (OnLost?.Invoke() ?? Task.CompletedTask);
                return;
            }

            // --- The server runs on to its commit without the client, which then goes away unread ---
            while (!await _committed())
            {
                await Task.Delay(TimeSpan.FromMilliseconds(25), TestContext.Current.CancellationToken);
            }

            await Current!.CloseAsync();
        }

        /// <summary>Appends the fault's statement to every persist that writes the users.</summary>
        /// <param name="fault">The fault.</param>
        private sealed class Contributor(PersistFault fault) : IDataBatchContributor
        {
            /// <inheritdoc />
            public int Order => 0;

            /// <inheritdoc />
            public void Contribute(IDataBatch batch, DataBatchStage stage)
            {
                if (stage != DataBatchStage.Epilogue || batch is not DataBatch { Purpose: BatchPurpose.Persist } persist || !persist.WrittenTables.Contains(PersistChecks.Users))
                {
                    return;
                }

                StatementDraft draft = persist.Begin();
                int ordinal = draft.Ordinal;
                persist.Append(draft, Text, reader: async (cursor, cancellationToken) =>
                {
                    DbDataReader set = await cursor.NextAsync(ordinal, cancellationToken);
                    _ = await set.ReadAsync(cancellationToken);
                    int session = Convert.ToInt32(set.GetValue(0), CultureInfo.InvariantCulture);
                    cursor.CountRows(1);
                    await fault.ReachedAsync(session);
                });
            }
        }

        /// <summary>A scope's connections, the last of which the fault can close.</summary>
        /// <param name="inner">The fixture's provider.</param>
        /// <param name="fault">The fault.</param>
        private sealed class Watched(ITenantConnectionProvider inner, PersistFault fault) : ITenantConnectionProvider
        {
            /// <inheritdoc />
            public TenantInfo Tenant => inner.Tenant;

            /// <inheritdoc />
            public async Task<SqlConnection> OpenAsync(CancellationToken cancellationToken = default)
            {
                return fault.Current = await inner.OpenAsync(cancellationToken);
            }
        }
    }
}
