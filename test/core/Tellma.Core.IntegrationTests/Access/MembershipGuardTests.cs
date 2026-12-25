// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Diagnostics.Metrics.Testing;
using System.Diagnostics.Metrics;
using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Tenancy;

namespace Tellma.Core.IntegrationTests.Access
{
    /// <summary>
    ///     The access guard over the real user connection and a real database: whatever a tenant's
    ///     state or load, a caller who is no active member of it is told what a missing tenant tells,
    ///     takes none of its permits and leaves nothing in its tables, while a member learns the state
    ///     only from a membership read during the request.
    /// </summary>
    /// <param name="fixture">The two tenants' databases.</param>
    [Trait("Category", "Integration")]
    public sealed class MembershipGuardTests(ConnectDatabase fixture) : IClassFixture<ConnectDatabase>, IDisposable
    {
        /// <summary>The prologue round trips, one measurement each.</summary>
        private readonly MetricCollector<double> _prologues = new(
            fixture.Services.GetRequiredService<IMeterFactory>(), AccessTelemetryNames.MeterName, AccessTelemetryNames.ConnectPrologueDuration);

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        /// <summary>How many prologue round trips ran.</summary>
        private int RoundTrips => _prologues.GetMeasurementSnapshot().Count;

        /// <inheritdoc />
        public void Dispose()
        {
            _prologues.Dispose();
        }

        /// <summary>Every state a tenant's front door can meet a caller in, against a read and a write.</summary>
        /// <returns>The state, whether the request writes, and the code a member is refused with; null when served.</returns>
        public static TheoryData<TenantState, bool, string?> States()
        {
            return new TheoryData<TenantState, bool, string?>
            {
                { TenantState.Active, true, null },
                { TenantState.ReadOnly, false, null },
                { TenantState.ReadOnly, true, TenantProblemCodes.ReadOnly },
                { TenantState.Frozen, false, null },
                { TenantState.Frozen, true, TenantProblemCodes.Frozen },
                { TenantState.Suspended, false, TenantProblemCodes.Suspended },
            };
        }

        [Theory]
        [MemberData(nameof(States))]
        public async Task A_stranger_and_a_deactivated_user_find_no_tenant_in_any_state_and_a_member_learns_it(TenantState state, bool mutation, string? code)
        {
            (int memberId, string member) = await fixture.SeedCallerAsync("Member", joined: false);
            (int goneId, string gone) = await fixture.SeedCallerAsync("Gone", joined: false);
            await DeactivateAsync(goneId);
            int taken = 0;

            foreach (string subject in new[] { "nobody-" + Guid.NewGuid().ToString("N"), gone })
            {
                _ = await Assert.ThrowsAsync<TenantNotFoundException>(() => EnterAsync(subject, state, mutation, () => taken++));
            }

            Assert.Equal(0, taken);

            // --- The member: served and charged, or told the state, before anything of theirs is written ---
            if (code is null)
            {
                await EnterAsync(member, state, mutation, () => taken++);
                Assert.Equal(1, taken);
            }
            else
            {
                TenantUnavailableException refused = await Assert.ThrowsAsync<TenantUnavailableException>(() => EnterAsync(member, state, mutation, () => taken++));
                Assert.Equal(code, refused.Code);
                Assert.Equal(0, taken);
            }

            foreach (int userId in new[] { memberId, goneId })
            {
                Assert.Null(await StampAsync(userId));
                Assert.Equal(0, await fixture.ScalarAsync<int>(ConnectDatabase.TenantA, Sql($"SELECT COUNT(*) FROM [core].[Users] WHERE [Id] = {userId} AND [JoinedAt] IS NOT NULL;")));
            }
        }

        [Fact]
        public async Task A_member_deactivated_behind_a_cached_connection_learns_no_state_and_no_load()
        {
            // --- The cached connection stays, as it does on an instance that has yet to hear of the change ---
            foreach (bool busy in new[] { false, true })
            {
                (int userId, string subject) = await fixture.SeedCallerAsync("Leaver");
                await EnterAsync(subject, TenantState.Active, mutation: false, static () => { });
                await DeactivateAsync(userId);
                if (busy)
                {
                    // A verification within the fast-deny window suffices for a busy tenant's refusal.
                    await Task.Delay(TimeSpan.FromSeconds(5.5), Token);
                }

                _ = await Assert.ThrowsAsync<TenantNotFoundException>(
                    () => EnterAsync(subject, busy ? TenantState.Active : TenantState.Suspended, mutation: false, static () => throw new InvalidOperationException("The tenant is busy.")));
            }
        }

        [Fact]
        public async Task A_warm_request_verifies_nothing_unless_it_is_refused_and_a_refusal_costs_one_round_trip()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Warm");
            await EnterAsync(subject, TenantState.Active, mutation: false, static () => { });
            Assert.Equal(1, RoundTrips);

            // --- Served from the cache: the membership rides its first business batch ---
            await EnterAsync(subject, TenantState.Active, mutation: true, static () => { });
            Assert.Equal(1, RoundTrips);

            // --- Refused by the state: verified first, once ---
            _ = await Assert.ThrowsAsync<TenantUnavailableException>(() => EnterAsync(subject, TenantState.Suspended, mutation: false, static () => { }));
            Assert.Equal(2, RoundTrips);

            // --- Refused by the load right after: the verification just made suffices ---
            _ = await Assert.ThrowsAsync<InvalidOperationException>(
                () => EnterAsync(subject, TenantState.Active, mutation: false, static () => throw new InvalidOperationException("The tenant is busy.")));
            Assert.Equal(2, RoundTrips);
        }

        [Fact]
        public async Task A_schema_behind_the_application_is_told_to_an_active_member_alone()
        {
            (_, string member) = await fixture.SeedCallerAsync("Early");
            (int warmId, string warm) = await fixture.SeedCallerAsync("Warm leaver");
            (int goneId, string gone) = await fixture.SeedCallerAsync("Gone");
            await DeactivateAsync(goneId);
            await using AsyncServiceScope connected = Scope(warm, TenantState.Active);
            await EnterAsync(connected, mutation: false, static () => { });
            await DeactivateAsync(warmId);

            await fixture.ExecuteAsync(ConnectDatabase.TenantA, "UPDATE [dbo].[__TellmaSchema] SET [Fingerprint] = REVERSE([Fingerprint]);");
            try
            {
                TenantUnavailableException refused = await Assert.ThrowsAsync<TenantUnavailableException>(() => EnterAsync(member, TenantState.Active, mutation: false, static () => { }));
                Assert.Equal(TenantProblemCodes.SchemaBehind, refused.Code);
                foreach (string subject in new[] { "nobody-" + Guid.NewGuid().ToString("N"), gone })
                {
                    _ = await Assert.ThrowsAsync<TenantNotFoundException>(() => EnterAsync(subject, TenantState.Active, mutation: false, static () => { }));
                }

                // --- Past the door on a cached connection, the first batch asks the same question ---
                _ = await Assert.ThrowsAsync<TenantNotFoundException>(() => connected.ServiceProvider.GetRequiredService<IGuardedBatchRunner>().RunAsync(
                    BatchPurpose.Read,
                    static (user, batch) =>
                    {
                        _ = batch.Sql($"SELECT 1 AS [One];", new SqlOptions(resultSets: 1));
                        return ValueTask.CompletedTask;
                    },
                    static (_, outcome) => outcome.RoundTrips,
                    Token));
            }
            finally
            {
                await fixture.ExecuteAsync(ConnectDatabase.TenantA, "UPDATE [dbo].[__TellmaSchema] SET [Fingerprint] = REVERSE([Fingerprint]);");
            }
        }

        [Fact]
        public async Task A_database_out_of_reach_is_told_only_to_a_caller_whose_own_list_shows_the_tenant()
        {
            // --- Two members of the tenant, so a check that ran after all would admit them both ---
            (int listedId, string listed) = await fixture.SeedCallerAsync("Listed");
            (int unlistedId, string unlisted) = await fixture.SeedCallerAsync("Unlisted");
            await fixture.SeedUserAsync(ConnectDatabase.TenantB, listedId, listed, "Listed");
            await fixture.SeedUserAsync(ConnectDatabase.TenantB, unlistedId, unlisted, "Unlisted");
            await using ServiceProvider instance = fixture.CreateInstance(services =>
            {
                _ = services.Replace(ServiceDescriptor.Singleton<ITenantMembershipDirectory>(new Hints(listed)));
                _ = services.Configure<AccessOptions>(static access => access.MembershipCheckTimeout = TimeSpan.FromMilliseconds(500));
            });

            // --- Another session is altering the schema's table, which every batch reads first, so the check
            // outlasts its time. Only a schema lock blocks a reader under read-committed snapshot ---
            await using SqlConnection holder = new(fixture.ConnectionString(ConnectDatabase.TenantB));
            await holder.OpenAsync(Token);
            await using SqlTransaction held = holder.BeginTransaction();
            await using (SqlCommand hold = new("ALTER TABLE [dbo].[__TellmaSchema] ADD [Held] int NULL;", holder, held))
            {
                _ = await hold.ExecuteNonQueryAsync(Token);
            }

            DependencyUnavailableException told = await Assert.ThrowsAsync<DependencyUnavailableException>(
                () => EnterAsync(listed, TenantState.Active, mutation: false, static () => { }, ConnectDatabase.TenantB, instance));
            Assert.Equal("database", told.Dependency);
            _ = await Assert.ThrowsAsync<TenantNotFoundException>(
                () => EnterAsync(unlisted, TenantState.Active, mutation: false, static () => { }, ConnectDatabase.TenantB, instance));
        }

        // --- Helpers ---

        /// <summary>Formats a statement in the invariant culture.</summary>
        /// <param name="sql">The statement.</param>
        /// <returns>The text.</returns>
        private static string Sql(FormattableString sql)
        {
            return sql.ToString(CultureInfo.InvariantCulture);
        }

        /// <summary>A request's scope, its tenant and caller bound and nothing initialized.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="state">The state the request sees the tenant in.</param>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="services">The instance; the fixture's own when null.</param>
        /// <returns>The scope.</returns>
        private AsyncServiceScope Scope(string subject, TenantState state, int tenantId = ConnectDatabase.TenantA, IServiceProvider? services = null)
        {
            AsyncServiceScope scope = (services ?? fixture.Services).CreateAsyncScope();
            IRequestContextHolder holder = scope.ServiceProvider.GetRequiredService<IRequestContextHolder>();
            holder.Set(holder.Current with { Tenant = ConnectDatabase.Descriptor(tenantId, state), Kind = PrincipalKind.User, Subject = subject });
            return scope;
        }

        /// <summary>Sends a caller through the guard in a scope of their own.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="state">The state the request sees the tenant in.</param>
        /// <param name="mutation">Whether the request writes.</param>
        /// <param name="takePermits">Runs when the guard takes the tenant's permits.</param>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="services">The instance; the fixture's own when null.</param>
        /// <returns>A task that completes when the caller was admitted.</returns>
        private async Task EnterAsync(string subject, TenantState state, bool mutation, Action takePermits, int tenantId = ConnectDatabase.TenantA, IServiceProvider? services = null)
        {
            await using AsyncServiceScope scope = Scope(subject, state, tenantId, services);
            await EnterAsync(scope, mutation, takePermits);
        }

        /// <summary>Sends a scope's caller through the guard.</summary>
        /// <param name="scope">The scope.</param>
        /// <param name="mutation">Whether the request writes.</param>
        /// <param name="takePermits">Runs when the guard takes the tenant's permits.</param>
        /// <returns>A task that completes when the caller was admitted.</returns>
        private static Task EnterAsync(AsyncServiceScope scope, bool mutation, Action takePermits)
        {
            return scope.ServiceProvider.GetRequiredService<ITenantAccessGuard>().EnsureAccessAsync(
                new TenantAccessRequirement(mutation, null),
                RequestContextInputs.Empty,
                _ =>
                {
                    takePermits();
                    return Task.CompletedTask;
                },
                Token);
        }

        /// <summary>Deactivates a user behind every cache's back.</summary>
        /// <param name="userId">The user.</param>
        /// <returns>A task that completes when the row changed.</returns>
        private Task DeactivateAsync(int userId)
        {
            return fixture.ExecuteAsync(ConnectDatabase.TenantA, Sql($"UPDATE [core].[Users] SET [IsActive] = 0 WHERE [Id] = {userId};"));
        }

        /// <summary>A user's activity stamp as stored.</summary>
        /// <param name="userId">The user.</param>
        /// <returns>The stamp; null when never stamped.</returns>
        private Task<DateTimeOffset?> StampAsync(int userId)
        {
            return fixture.ScalarAsync<DateTimeOffset?>(ConnectDatabase.TenantA, Sql($"SELECT [LastActiveAt] FROM [core].[UserStamps] WHERE [UserId] = {userId};"));
        }

        /// <summary>The tenant list of one subject, which holds the second tenant.</summary>
        /// <param name="listed">The subject.</param>
        private sealed class Hints(string listed) : ITenantMembershipDirectory
        {
            /// <inheritdoc />
            public Task<IReadOnlyList<TenantMembership>> ListAsync(string subject, CancellationToken cancellationToken = default)
            {
                return Task.FromResult<IReadOnlyList<TenantMembership>>(
                    subject == listed ? [new TenantMembership(ConnectDatabase.Descriptor(ConnectDatabase.TenantB), true, DateTimeOffset.UnixEpoch)] : []);
            }

            /// <inheritdoc />
            public Task RecordAsync(IReadOnlyList<TenantMembershipRecord> records, CancellationToken cancellationToken = default)
            {
                return Task.CompletedTask;
            }
        }
    }
}
