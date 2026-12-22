// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Access;

namespace Tellma.Core.Tests.Access
{
    /// <summary>
    ///     The bound on the round trips that only verify a membership: so many at once per tenant, each
    ///     within its time with its wait, and a caller who leaves gives the place back.
    /// </summary>
    public sealed class MembershipCheckGateTests
    {
        private readonly FakeTimeProvider _time = new();

        private static CancellationToken Token => TestContext.Current.CancellationToken;

        [Fact]
        public async Task A_tenant_runs_so_many_checks_at_once_and_another_tenant_is_not_held_up()
        {
            MembershipCheckGate gate = Gate(concurrent: 1);
            TaskCompletionSource<int> first = new(TaskCreationOptions.RunContinuationsAsynchronously);
            Task<int> running = gate.RunAsync(1, _ => first.Task, Token);
            bool started = false;
            Task<int> waiting = gate.RunAsync(
                1,
                _ =>
                {
                    started = true;
                    return Task.FromResult(2);
                },
                Token);

            // --- The second check of the tenant waits; another tenant's runs ---
            Assert.False(started);
            Assert.Equal(3, await gate.RunAsync(2, static _ => Task.FromResult(3), Token));

            first.SetResult(1);
            Assert.Equal(1, await running);
            Assert.Equal(2, await waiting);
        }

        [Fact]
        public async Task A_check_that_outlasts_its_time_and_one_still_waiting_end_as_an_unavailable_database()
        {
            MembershipCheckGate gate = Gate(concurrent: 1);
            TaskCompletionSource<int> held = new(TaskCreationOptions.RunContinuationsAsynchronously);
            CancellationToken given = default;
            Task<int> running = gate.RunAsync(
                1,
                token =>
                {
                    given = token;
                    return held.Task;
                },
                Token);
            Task<int> waiting = gate.RunAsync(1, static _ => Task.FromResult(2), Token);

            // --- The running check keeps its place past its time, so the other times out still waiting ---
            _time.Advance(TimeSpan.FromSeconds(10));
            await AssertUnavailableAsync(waiting);
            Assert.True(given.IsCancellationRequested);
            Assert.False(running.IsCompleted);

            held.SetException(new OperationCanceledException(given));
            await AssertUnavailableAsync(running);

            // The place came back.
            Assert.Equal(4, await gate.RunAsync(1, static _ => Task.FromResult(4), Token));
        }

        [Fact]
        public async Task A_caller_who_leaves_is_cancelled_and_gives_the_place_back()
        {
            MembershipCheckGate gate = Gate(concurrent: 1);
            using CancellationTokenSource caller = new();
            Task<int> running = gate.RunAsync(1, ForeverAsync, caller.Token);

            await caller.CancelAsync();

            _ = await Assert.ThrowsAnyAsync<OperationCanceledException>(() => running);
            Assert.Equal(4, await gate.RunAsync(1, static _ => Task.FromResult(4), Token));
        }

        [Fact]
        public async Task A_verdict_that_arrives_as_the_time_runs_out_stands()
        {
            MembershipCheckGate gate = Gate(concurrent: 1);
            TaskCompletionSource<int> check = new(TaskCreationOptions.RunContinuationsAsynchronously);
            Task<int> running = gate.RunAsync(1, _ => check.Task, Token);

            _time.Advance(TimeSpan.FromSeconds(10));
            check.SetException(new TenantNotFoundException(1));

            _ = await Assert.ThrowsAsync<TenantNotFoundException>(() => running);
        }

        /// <summary>Asserts a check ended as a database that did not answer in time.</summary>
        /// <param name="check">The check.</param>
        /// <returns>A task that completes when the assertions have run.</returns>
        private static async Task AssertUnavailableAsync(Task<int> check)
        {
            DependencyUnavailableException refused = await Assert.ThrowsAsync<DependencyUnavailableException>(() => check);
            Assert.Equal("database", refused.Dependency);
            _ = Assert.IsType<TimeoutException>(refused.InnerException);
        }

        /// <summary>A check that ends only when it is cancelled.</summary>
        /// <param name="cancellationToken">Cancels it.</param>
        /// <returns>Never a value.</returns>
        private static async Task<int> ForeverAsync(CancellationToken cancellationToken)
        {
            await Task.Delay(Timeout.InfiniteTimeSpan, cancellationToken);
            return 0;
        }

        /// <summary>A gate over the fake clock, with the default ten seconds.</summary>
        /// <param name="concurrent">The checks of one tenant that run together.</param>
        /// <returns>The gate.</returns>
        private MembershipCheckGate Gate(int concurrent)
        {
            return new MembershipCheckGate(Options.Create(new AccessOptions { ConcurrentMembershipChecksPerTenant = concurrent }), _time);
        }
    }
}
