// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.ComponentModel.DataAnnotations;
using System.Reflection;
using System.Runtime.CompilerServices;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Jobs;
using Tellma.Core.Tenancy;
using Tellma.Core.Tests.Infrastructure;

namespace Tellma.Core.Tests.Tenancy
{
    /// <summary>
    ///     The one use of a snapshot too stale to serve: renewing the lease of a job already running. The
    ///     registry answers it for the grace past the staleness bound and no longer, only for a tenant
    ///     last known active or read-only in the location the lease was claimed in, while every other
    ///     door stays shut; and one class of the platform alone asks.
    /// </summary>
    public sealed class LeaseRenewalTenantsTests
    {
        /// <summary>Where tenant 1's database lives, as the fake catalog places it.</summary>
        private static readonly TenantLocation Home = new(FakeCatalogReader.Server, "tenant-1", "default");

        /// <summary>The cancellation token of the running test.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        [Theory]
        [InlineData("Active")]
        [InlineData("ReadOnly")]
        public async Task A_held_lease_renews_from_the_last_known_entry_until_the_grace_past_the_staleness_bound_ends(string state)
        {
            using RegistryHarness harness = new();
            await harness.LoadAsync(FakeCatalogReader.Row(1, state));
            TenantInfo known = harness.Registry.Get(1);

            // --- Fresh, stale, and at the last instant of the default grace: five minutes, then fifteen more ---
            Assert.Same(known, Find(harness, 1, Home));
            harness.Time.Advance(TimeSpan.FromMinutes(5) + TimeSpan.FromSeconds(1));
            Assert.False(harness.Registry.IsAvailable);
            Assert.Same(known, Find(harness, 1, Home));
            harness.Time.Advance(TimeSpan.FromMinutes(15) - TimeSpan.FromSeconds(1));
            Assert.Same(known, Find(harness, 1, Home));

            // --- Past it: refused, until the catalog confirms the snapshot again ---
            harness.Time.Advance(TimeSpan.FromMilliseconds(1));
            Assert.Null(Find(harness, 1, Home));
            await harness.Registry.RefreshAsync(force: false, Token);
            Assert.Same(known, Find(harness, 1, Home));
        }

        [Fact]
        public async Task The_grace_counts_from_the_last_confirmation_and_not_from_the_first_failure()
        {
            using RegistryHarness harness = new();
            await harness.LoadAsync(FakeCatalogReader.Row(1));

            // --- A probe confirms the snapshot after four minutes; the outage starts right after ---
            harness.Time.Advance(TimeSpan.FromMinutes(4));
            await harness.Registry.RefreshAsync(force: false, Token);
            harness.Catalog.Failure = new InvalidOperationException("The catalog is unreachable.");

            // --- A failed refresh midway confirms nothing, so it moves neither end ---
            harness.Time.Advance(TimeSpan.FromMinutes(10));
            _ = await Assert.ThrowsAsync<InvalidOperationException>(() => harness.Registry.RefreshAsync(force: false, Token));
            harness.Time.Advance(TimeSpan.FromMinutes(10));
            Assert.NotNull(Find(harness, 1, Home));
            harness.Time.Advance(TimeSpan.FromMilliseconds(1));
            Assert.Null(Find(harness, 1, Home));
        }

        [Theory]
        [InlineData("Suspended")]
        [InlineData("Frozen")]
        [InlineData("Retired")]
        [InlineData("Provisioning")]
        public async Task A_tenant_last_known_in_a_state_that_runs_no_jobs_renews_nothing(string state)
        {
            using RegistryHarness harness = new();
            await harness.LoadAsync(FakeCatalogReader.Row(1));
            harness.Catalog.Write(FakeCatalogReader.Row(1, state));
            await harness.Registry.RefreshAsync(force: false, Token);

            Assert.Null(Find(harness, 1, Home));
            harness.Time.Advance(TimeSpan.FromMinutes(6));
            Assert.Null(Find(harness, 1, Home));
        }

        [Fact]
        public async Task A_tenant_known_to_have_moved_or_left_renews_nothing_claimed_where_it_was()
        {
            using RegistryHarness harness = new();
            await harness.LoadAsync(FakeCatalogReader.Row(1), FakeCatalogReader.Row(2));
            harness.Catalog.Write(FakeCatalogReader.Row(1, database: "tenant-1-moved"));
            await harness.Registry.RefreshAsync(force: false, Token);
            harness.Time.Advance(TimeSpan.FromMinutes(6));

            // --- The lease claimed before the move finds nothing; one claimed after it does ---
            Assert.Null(Find(harness, 1, Home));
            Assert.NotNull(Find(harness, 1, Home with { Database = "tenant-1-moved" }));
            Assert.Null(Find(harness, 1, Home with { Database = "tenant-1-moved", Server = "elsewhere.database.windows.net" }));

            // --- The tenant that left the catalog, and one it never held ---
            Assert.Null(Find(harness, 2, Home with { Database = "tenant-2" }));
            Assert.Null(Find(harness, 3, Home with { Database = "tenant-3" }));
        }

        [Fact]
        public void A_snapshot_never_loaded_renews_nothing()
        {
            using RegistryHarness harness = new();

            Assert.Null(Find(harness, 1, Home));
        }

        [Fact]
        public async Task A_grace_of_zero_ends_the_renewals_with_the_staleness_bound()
        {
            using RegistryHarness harness = new();
            harness.CatalogOptions.LeaseRenewalGrace = TimeSpan.Zero;
            await harness.LoadAsync(FakeCatalogReader.Row(1));

            harness.Time.Advance(TimeSpan.FromMinutes(5));
            Assert.NotNull(Find(harness, 1, Home));
            harness.Time.Advance(TimeSpan.FromMilliseconds(1));
            Assert.Null(Find(harness, 1, Home));
        }

        [Fact]
        public async Task Within_the_grace_every_other_door_to_the_tenant_stays_shut()
        {
            await using TenantContextHarness harness = await TenantContextHarness.CreateAsync(
                [FakeCatalogReader.Row(1)],
                static services => services.AddConnectingInitializer());
            harness.Time.Advance(TimeSpan.FromMinutes(6));
            Assert.NotNull(harness.Services.GetRequiredService<ILeaseRenewalTenants>().FindForLeaseRenewal(1, Home));

            // --- The registry's own lookups, the connections, and the system scope a claim, a poll and a completion open ---
            ITenantConnectionFactory connections = harness.Services.GetRequiredService<ITenantConnectionFactory>();
            AssertRefused(Assert.Throws<TenantUnavailableException>(() => harness.Registry.Find(1)));
            AssertRefused(Assert.Throws<TenantUnavailableException>(() => harness.Registry.Get(1)));
            AssertRefused(Assert.Throws<TenantUnavailableException>(() => connections.GetConnectionString(1)));
            AssertRefused(await Assert.ThrowsAsync<TenantUnavailableException>(() => connections.OpenAsync(1, Token)));
            AssertRefused(await Assert.ThrowsAsync<TenantUnavailableException>(() => harness.Scopes.CreateScopeAsync(JobScopes.System(1), cancellationToken: Token)));
        }

        [Fact]
        public void The_stale_lease_renewal_alone_takes_the_door_and_the_renewal_alone_takes_it()
        {
            // --- Every class of the platform that is handed the door, or the class behind it ---
            Assert.Equal([typeof(StaleLeaseRenewal)], TakersOf(typeof(ILeaseRenewalTenants)));
            Assert.Equal([typeof(JobRenewal)], TakersOf(typeof(StaleLeaseRenewal)));

            // --- No public contract offers it: the registry's own interface has no such member ---
            Assert.False(typeof(ILeaseRenewalTenants).IsPublic);
            Assert.DoesNotContain(typeof(ILeaseRenewalTenants), typeof(ITenantRegistry).GetInterfaces());
        }

        [Theory]
        [InlineData(-1, false)]
        [InlineData(0, true)]
        [InlineData(3600, true)]
        [InlineData(3601, false)]
        public void The_grace_lies_between_zero_and_an_hour(int seconds, bool valid)
        {
            TellmaCatalogOptions options = new() { ConnectionString = "Data Source=catalog", LeaseRenewalGrace = TimeSpan.FromSeconds(seconds) };

            string[] problems = [.. options.Validate(new ValidationContext(options)).Select(static result => result.ErrorMessage!)];

            if (valid)
            {
                Assert.Empty(problems);
            }
            else
            {
                Assert.StartsWith("Tellma:Catalog:LeaseRenewalGrace is", Assert.Single(problems), StringComparison.Ordinal);
            }
        }

        /// <summary>Asks the registry for the entry that renews a lease.</summary>
        /// <param name="harness">The registry's harness.</param>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="claimedIn">Where the lease was claimed.</param>
        /// <returns>The entry, or null.</returns>
        private static TenantInfo? Find(RegistryHarness harness, int tenantId, TenantLocation claimedIn)
        {
            return ((ILeaseRenewalTenants)harness.Registry).FindForLeaseRenewal(tenantId, claimedIn);
        }

        /// <summary>Asserts a refusal is the stale catalog's.</summary>
        /// <param name="refused">The refusal.</param>
        private static void AssertRefused(TenantUnavailableException refused)
        {
            Assert.Equal(TenantProblemCodes.CatalogUnavailable, refused.Code);
        }

        /// <summary>The platform's classes, an async method's state machine aside, with a constructor parameter or a field of a type.</summary>
        /// <param name="taken">The type.</param>
        /// <returns>The classes.</returns>
        private static IEnumerable<Type> TakersOf(Type taken)
        {
            const BindingFlags Any = BindingFlags.Instance | BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic;
            return typeof(TenantRegistry).Assembly.GetTypes()
                .Where(static type => !type.IsDefined(typeof(CompilerGeneratedAttribute), inherit: false))
                .Where(type => type.GetConstructors(Any).SelectMany(static constructor => constructor.GetParameters()).Any(parameter => parameter.ParameterType == taken)
                    || type.GetFields(Any).Any(field => field.FieldType == taken));
        }
    }
}
