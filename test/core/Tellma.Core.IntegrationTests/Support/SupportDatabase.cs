// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Testing;
using System.Collections.Concurrent;
using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Support;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Composition;
using Tellma.Core.IntegrationTests.Access;
using Tellma.Core.Jobs;
using Tellma.Core.Tenancy;
using Tellma.Core.Testing.Blobs;

namespace Tellma.Core.IntegrationTests.Support
{
    /// <summary>
    ///     Two tenant databases of their own with a platform instance that takes support requests: the
    ///     requests enabled with a small daily limit, blobs in memory, every log record collected (the
    ///     job machinery's debug records too, which carry a run's progress), a tenant registry whose
    ///     states a test sets for the admin reads and the jobs' polls, and a persist effect a test arms
    ///     to roll a submit back.
    /// </summary>
    /// <param name="sql">The SQL Server the databases are created on.</param>
    public sealed class SupportDatabase(SqlServerFixture sql) : IAsyncLifetime
    {
        /// <summary>The most requests one user stores in a day on this instance.</summary>
        public const int DailyLimit = 3;

        /// <summary>The instance; set once the databases exist.</summary>
        private ServiceProvider? _instance;

        /// <summary>The two tenant databases and their users.</summary>
        public ConnectDatabase Connect { get; } = new(sql);

        /// <summary>The instance that takes support requests.</summary>
        public IServiceProvider Instance => _instance ?? throw new InvalidOperationException("The databases are not created yet.");

        /// <summary>The instance's blob store.</summary>
        public InMemoryBlobStore Blobs { get; private set; } = null!;

        /// <summary>The instance's tenant registry, whose states a test sets.</summary>
        public StateRegistry Registry { get; } = new();

        /// <summary>The switch that makes every support request's persist fail.</summary>
        public RollbackSwitch Rollback { get; } = new();

        /// <summary>The instance's log records.</summary>
        public FakeLogCollector Logs => Instance.GetFakeLogCollector();

        /// <inheritdoc />
        public async ValueTask InitializeAsync()
        {
            await Connect.InitializeAsync();
            foreach (int tenantId in new[] { ConnectDatabase.TenantA, ConnectDatabase.TenantB })
            {
                SqlConnectionStringBuilder connection = new(Connect.ConnectionString(tenantId));
                Registry.Add(new TenantInfo(
                    ConnectDatabase.Descriptor(tenantId), new TenantLocation(connection.DataSource, connection.InitialCatalog, "default"), connection.ConnectionString, null, Guid.Empty));
            }

            _instance = Connect.CreateInstance(
                configure: services =>
                {
                    Blobs = services.AddInMemoryBlobs();
                    _ = services.AddFakeLogging();
                    _ = services.AddLogging(static logging => logging.AddFilter(JobsLog.Category, LogLevel.Debug));
                    _ = services.Configure<SupportOptions>(static options => (options.Enabled, options.MaxRequestsPerUserPerDay) = (true, DailyLimit));
                    _ = services.Replace(ServiceDescriptor.Singleton<ITenantRegistry>(Registry));
                    _ = services.AddSingleton(Rollback);
                },
                compose: static tellma => tellma.AddFeature(new RollbackFeature()));
        }

        /// <inheritdoc />
        public async ValueTask DisposeAsync()
        {
            if (_instance is not null)
            {
                await _instance.DisposeAsync();
            }

            await Connect.DisposeAsync();
        }

        /// <summary>A member's scope on the instance, its browser named by a user agent.</summary>
        /// <param name="subject">The member's subject.</param>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="userAgent">The browser's user agent; none when null.</param>
        /// <returns>The scope.</returns>
        public async Task<AsyncServiceScope> ScopeAsync(string subject, int tenantId = ConnectDatabase.TenantA, string? userAgent = null)
        {
            AsyncServiceScope scope = await Connect.ScopeAsync(subject, tenantId: tenantId, services: Instance);
            IRequestContextHolder holder = scope.ServiceProvider.GetRequiredService<IRequestContextHolder>();
            holder.Set(holder.Current with { UserAgent = userAgent });
            return scope;
        }

        /// <summary>The system user's scope on the instance, as a retention handler's is.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <returns>The scope.</returns>
        public Task<AsyncServiceScope> SystemScopeAsync(int tenantId)
        {
            return Connect.ScopeAsync(
                subject: null, userId: WellKnownIds.SystemUserId, kind: PrincipalKind.System, tenantId: tenantId, background: true, services: Instance);
        }

        /// <summary>Seeds a joined member of a tenant who holds only the users' read.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="name">The member's name.</param>
        /// <param name="administrator">Whether the member is also an administrator.</param>
        /// <returns>The member's id and subject.</returns>
        public async Task<(int UserId, string Subject)> SeedMemberAsync(int tenantId, string name, bool administrator = false)
        {
            int userId = Connect.NextUserId();
            string subject = string.Create(CultureInfo.InvariantCulture, $"sub-{userId}");
            await Connect.SeedUserAsync(tenantId, userId, subject, name);
            if (administrator)
            {
                await Connect.SeedMembershipAsync(userId, WellKnownIds.AdministratorRoleId, tenantId: tenantId);
            }

            return (userId, subject);
        }

        /// <summary>A tenant registry over the two tenants, whose states a test sets.</summary>
        public sealed class StateRegistry : ITenantRegistry
        {
            /// <summary>The tenants as the registry holds them now.</summary>
            private readonly ConcurrentDictionary<int, TenantInfo> _tenants = new();

            /// <inheritdoc />
            public IReadOnlyList<TenantInfo> Tenants => [.. _tenants.Values.OrderBy(static tenant => tenant.Descriptor.Id)];

            /// <inheritdoc />
            public Guid SnapshotVersion { get; } = Guid.NewGuid();

            /// <inheritdoc />
            public DateTimeOffset? SnapshotLoadedAt => DateTimeOffset.UtcNow;

            /// <inheritdoc />
            public bool IsAvailable => true;

            /// <summary>Adds a tenant.</summary>
            /// <param name="tenant">The tenant.</param>
            public void Add(TenantInfo tenant)
            {
                _tenants[tenant.Descriptor.Id] = tenant;
            }

            /// <summary>Sets a tenant's state.</summary>
            /// <param name="tenantId">The tenant.</param>
            /// <param name="state">The state.</param>
            public void Set(int tenantId, TenantState state)
            {
                TenantInfo tenant = _tenants[tenantId];
                _tenants[tenantId] = tenant with { Descriptor = tenant.Descriptor with { State = state } };
            }

            /// <inheritdoc />
            public TenantInfo? Find(int tenantId)
            {
                return _tenants.TryGetValue(tenantId, out TenantInfo? tenant) ? tenant : null;
            }

            /// <inheritdoc />
            public TenantInfo Get(int tenantId)
            {
                return Find(tenantId) ?? throw new TenantNotFoundException(tenantId);
            }

            /// <inheritdoc />
            public Task RefreshAsync(bool force, CancellationToken cancellationToken = default)
            {
                return Task.CompletedTask;
            }
        }

        /// <summary>The switch the rollback effect reads.</summary>
        public sealed class RollbackSwitch
        {
            /// <summary>Whether a support request's persist fails.</summary>
            public bool Armed { get; set; }
        }

        /// <summary>
        ///     A persist effect on the support requests that, while armed, appends a statement that
        ///     fails after the insert and the notices, so the transaction rolls back.
        /// </summary>
        /// <param name="rollback">The switch.</param>
        public sealed class RollbackEffect(RollbackSwitch rollback) : IPersistEffect<SupportRequest>
        {
            /// <inheritdoc />
            public Task ContributeAsync(PersistContext<SupportRequest> context)
            {
                ArgumentNullException.ThrowIfNull(context);
                if (rollback.Armed)
                {
                    _ = context.Batch.Sql($"THROW 50600, N'The test rolls the submit back.', 1;", options: null);
                }

                return Task.CompletedTask;
            }
        }

        /// <summary>The feature that adds the rollback effect to the support requests' stack.</summary>
        private sealed class RollbackFeature : ITellmaFeature
        {
            /// <inheritdoc />
            public string Name => "support-rollback";

            /// <inheritdoc />
            public void Declare(FeatureDeclaration declaration)
            {
                ArgumentNullException.ThrowIfNull(declaration);
                _ = declaration.Requires(CoreFeature.FeatureName);
            }

            /// <inheritdoc />
            public void Contribute(FeatureContribution contribution)
            {
                ArgumentNullException.ThrowIfNull(contribution);
                _ = contribution.PersistEffect<SupportRequest, RollbackEffect>();
            }
        }
    }
}
