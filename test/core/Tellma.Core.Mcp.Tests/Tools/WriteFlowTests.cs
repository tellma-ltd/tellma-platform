// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Calendars;
using Tellma.Core.Data;
using Tellma.Core.Mcp.Confirmations;
using Tellma.Core.Mcp.Hosting;
using Tellma.Core.Mcp.Tools;
using Tellma.Core.Tenancy;

namespace Tellma.Core.Mcp.Tests.Tools
{
    /// <summary>A write's answer against the check of the caller's membership: a commit, proven or possible, is never hidden behind one.</summary>
    public sealed class WriteFlowTests
    {
        /// <summary>The call the writes run for.</summary>
        private static readonly ConfirmationBinding Binding = new("sub-1", 1, McpToolNames.Save, "fx.Widget", Action: null, "hash", WithDescendants: false);

        [Fact]
        public async Task A_committed_write_is_answered_though_the_membership_no_longer_stands()
        {
            // The caller is deactivated once the write is sent, and its answer may be lost with the connection.
            GoneGuard guard = new();
            using ServiceProvider services = Services(guard);

            string result = await WriteFlow.RunAsync(services, Binding, check: null, commits: true, static () => Task.FromResult("saved"));
            await services.GetRequiredService<McpRequestAccess>().RequireConfirmedAsync(TestContext.Current.CancellationToken);

            Assert.Equal("saved", result);
            Assert.Equal(0, guard.Checks);
        }

        [Fact]
        public async Task An_action_that_commits_nothing_vouches_for_nobody()
        {
            GoneGuard guard = new();
            using ServiceProvider services = Services(guard);

            _ = await WriteFlow.RunAsync(services, Binding, check: null, commits: false, static () => Task.FromResult("read"));

            _ = await Assert.ThrowsAsync<TenantNotFoundException>(
                () => services.GetRequiredService<McpRequestAccess>().RequireConfirmedAsync(TestContext.Current.CancellationToken));
            Assert.Equal(1, guard.Checks);
        }

        [Theory]
        [InlineData(CommitVerdict.Unknown, true)]
        [InlineData(CommitVerdict.Committed, true)]
        [InlineData(CommitVerdict.NotCommitted, false)]
        [InlineData(null, false)]
        public async Task A_failed_write_that_may_have_committed_is_told_so_and_any_other_failure_waits_for_the_membership(CommitVerdict? verdict, bool told)
        {
            // The caller is deactivated while the connection is lost, so every check finds them gone.
            GoneGuard guard = new();
            using ServiceProvider services = Services(guard);
            Exception cause = verdict is CommitVerdict found
                ? new DataAccessAmbiguousException(new IOException("The connection was lost."), found)
                : new DataAccessRetryExhaustedException(new TimeoutException(), attempts: 3);
            DependencyUnavailableException failure = await Assert.ThrowsAsync<DependencyUnavailableException>(
                () => WriteFlow.RunAsync(services, Binding, check: null, commits: true, () => Task.FromException<string>(new DependencyUnavailableException("database", TimeSpan.FromSeconds(1), cause))));

            Exception answer = await McpToolCallFilter.ConfirmedAsync(services.GetRequiredService<McpRequestAccess>(), failure, TestContext.Current.CancellationToken);

            if (told)
            {
                Assert.Same(failure, answer);
                Assert.Equal(0, guard.Checks);
            }
            else
            {
                _ = Assert.IsType<TenantNotFoundException>(answer);
                Assert.Equal(1, guard.Checks);
            }
        }

        /// <summary>The services of one request behind a guard.</summary>
        /// <param name="guard">The guard.</param>
        /// <returns>The services.</returns>
        private static ServiceProvider Services(ITenantAccessGuard guard)
        {
            HttpContextAccessor http = new() { HttpContext = new DefaultHttpContext() };
            McpRequestAccess access = new(new FixedAccessor(new RequestContext { CalendarSystem = new GregorianCalendarSystem() }), http, guard, Options.Create(new McpOptions()));
            return new ServiceCollection().AddSingleton(access).BuildServiceProvider();
        }

        /// <summary>A guard that admits the caller, as a cached connection does, and finds their membership gone on every check.</summary>
        private sealed class GoneGuard : ITenantAccessGuard
        {
            /// <summary>How many times the membership was checked.</summary>
            public int Checks { get; private set; }

            /// <inheritdoc />
            public Task EnsureAccessAsync(TenantAccessRequirement requirement, RequestContextInputs inputs, Func<CancellationToken, Task>? takePermits, CancellationToken cancellationToken)
            {
                return Task.CompletedTask;
            }

            /// <inheritdoc />
            public Task TakePermitsAsync(Func<CancellationToken, Task> takePermits, CancellationToken cancellationToken)
            {
                return Task.CompletedTask;
            }

            /// <inheritdoc />
            public Task ConfirmMembershipAsync(bool acceptRecent, CancellationToken cancellationToken)
            {
                Checks++;
                throw new TenantNotFoundException(1);
            }
        }

        /// <summary>A scope's context, fixed.</summary>
        /// <param name="context">The context.</param>
        private sealed class FixedAccessor(RequestContext context) : IRequestContextAccessor
        {
            /// <inheritdoc />
            public RequestContext Current => context;
        }
    }
}
