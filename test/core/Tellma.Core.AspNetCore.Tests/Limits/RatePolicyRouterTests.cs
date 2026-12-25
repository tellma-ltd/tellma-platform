// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.Routing.Patterns;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using System.ComponentModel.DataAnnotations;
using System.Net;
using System.Threading.RateLimiting;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.AspNetCore.Hosting;
using Tellma.Core.AspNetCore.Limits;

namespace Tellma.Core.AspNetCore.Tests.Limits
{
    /// <summary>
    ///     The policies an endpoint chains and the router that runs the chain: a fixed order, the
    ///     per-user and per-tenant policies dropped under a policy that stands alone, one account's
    ///     cap across tenant ids, a refusal that releases what earlier links granted, lanes kept
    ///     apart, and a startup audit that refuses a policy no limiter would run.
    /// </summary>
    public sealed class RatePolicyRouterTests
    {
        [Fact]
        public void An_endpoint_without_a_policy_is_not_limited()
        {
            Assert.Same(RateChainSpec.None, RatePolicies.Resolve(new EndpointMetadataCollection(), RateStage.BeforeTenant));
            Assert.Same(RateChainSpec.None, RatePolicies.Resolve(new EndpointMetadataCollection(), RateStage.InTenant));
        }

        [Fact]
        public void The_account_runs_ahead_of_the_tenant_and_then_the_route_policy_the_user_and_the_tenant()
        {
            EndpointMetadataCollection metadata = Metadata(TellmaRatePolicies.Tenant, TellmaRatePolicies.User, TellmaRatePolicies.Export);

            Assert.Equal([RatePolicies.UserAcrossTenants], Names(metadata, RateStage.BeforeTenant));
            Assert.Equal([TellmaRatePolicies.Export, TellmaRatePolicies.User, TellmaRatePolicies.Tenant], Names(metadata, RateStage.InTenant));
        }

        [Fact]
        public void A_policy_named_twice_runs_once()
        {
            Assert.Equal([TellmaRatePolicies.User], Names(Metadata(TellmaRatePolicies.User, TellmaRatePolicies.User), RateStage.InTenant));
        }

        [Fact]
        public void The_cap_across_tenants_runs_on_every_tenant_endpoint_whatever_it_names_and_on_no_other()
        {
            foreach (string[] named in new string[][] { [], [TellmaRatePolicies.Tenant], [TellmaRatePolicies.Blobs], [TellmaRatePolicies.Mcp] })
            {
                Assert.Equal([RatePolicies.UserAcrossTenants], Names(Metadata(named), RateStage.BeforeTenant));
            }

            EndpointMetadataCollection tenantless = new(new RatePolicyAttribute(TellmaRatePolicies.Anonymous));
            Assert.Equal([TellmaRatePolicies.Anonymous], Names(tenantless, RateStage.BeforeTenant));
            Assert.DoesNotContain(RatePolicies.UserAcrossTenants, RatePolicies.All.Keys);
        }

        [Fact]
        public async Task One_account_walking_tenant_ids_is_refused_by_its_cap_across_them()
        {
            using RatePolicyRouter router = Router(static api =>
            {
                api.RequestsPerMinutePerUser = 1;
                api.RequestsPerMinutePerUserAcrossTenants = 2;
            });
            string[] chain = [TellmaRatePolicies.User, TellmaRatePolicies.Tenant];

            // --- Two tenant ids spend the account's cap, each with a window of its own to spare ---
            using RateLimitLease first = await AcquireAsync(router, ContextOf("1", "sub-1", chain));
            using RateLimitLease second = await AcquireAsync(router, ContextOf("2", "sub-1", chain));
            using RateLimitLease third = await AcquireAsync(router, ContextOf("3", "sub-1", chain));

            Assert.True(first.IsAcquired);
            Assert.True(second.IsAcquired);
            RefusedLease refused = Assert.IsType<RefusedLease>(third);
            Assert.Equal(RatePolicies.UserAcrossTenants, refused.Policy);
            Assert.True(refused.TryGetMetadata(MetadataName.RetryAfter, out TimeSpan retryAfter));
            Assert.Equal(TimeSpan.FromSeconds(10), retryAfter);

            // --- The cap is the account's own: another account reaches tenant 3 ---
            using RateLimitLease other = await AcquireAsync(router, ContextOf("3", "sub-2", chain));
            Assert.True(other.IsAcquired);
        }

        [Fact]
        public async Task Test_messages_take_an_hourly_window_of_the_account_across_tenants_apart_from_the_users_rate()
        {
            using RatePolicyRouter router = Router(static api => api.TestNotificationsPerHourPerUser = 2);
            string[] chain = [TellmaRatePolicies.TestNotifications, TellmaRatePolicies.User, TellmaRatePolicies.Tenant];

            // --- Two sends from two tenants spend the account's hour ---
            using RateLimitLease first = await AcquireAsync(router, ContextOf("1", "sub-1", chain));
            using RateLimitLease second = await AcquireAsync(router, ContextOf("2", "sub-1", chain));
            using RateLimitLease third = await AcquireAsync(router, ContextOf("1", "sub-1", chain));

            Assert.True(first.IsAcquired);
            Assert.True(second.IsAcquired);
            RefusedLease refused = Assert.IsType<RefusedLease>(third);
            Assert.Equal(TellmaRatePolicies.TestNotifications, refused.Policy);
            Assert.True(refused.TryGetMetadata(MetadataName.RetryAfter, out TimeSpan retryAfter));
            Assert.InRange(retryAfter, TimeSpan.FromMinutes(59), TimeSpan.FromHours(1));

            // --- The user's own rate still admits the account's other requests, and another account sends ---
            using RateLimitLease other = await AcquireAsync(router, ContextOf("1", "sub-1", TellmaRatePolicies.User, TellmaRatePolicies.Tenant));
            using RateLimitLease another = await AcquireAsync(router, ContextOf("1", "sub-2", chain));
            Assert.True(other.IsAcquired);
            Assert.True(another.IsAcquired);
        }

        [Fact]
        public async Task Sign_ins_take_a_sliding_window_of_300_a_minute_per_address_apart_from_the_anonymous_rate()
        {
            using RatePolicyRouter router = Router(static _ => { });

            // --- An office's 300 sign-ins in one minute, from one address ---
            for (int i = 0; i < 300; i++)
            {
                using RateLimitLease lease = await AcquireAsync(router, FromAddress("203.0.113.7", TellmaRatePolicies.Login));
                Assert.True(lease.IsAcquired, $"Sign-in {i + 1} was refused.");
            }

            using RateLimitLease next = await AcquireAsync(router, FromAddress("203.0.113.7", TellmaRatePolicies.Login));
            RefusedLease refused = Assert.IsType<RefusedLease>(next);
            Assert.Equal(TellmaRatePolicies.Login, refused.Policy);

            // A sliding window's refusal names its segment's wait, never a whole minute.
            Assert.True(refused.TryGetMetadata(MetadataName.RetryAfter, out TimeSpan retryAfter));
            Assert.Equal(TimeSpan.FromSeconds(10), retryAfter);

            // --- The address keeps its anonymous rate, and another address its sign-ins ---
            using RateLimitLease document = await AcquireAsync(router, FromAddress("203.0.113.7", TellmaRatePolicies.Anonymous));
            using RateLimitLease other = await AcquireAsync(router, FromAddress("203.0.113.8", TellmaRatePolicies.Login));
            Assert.True(document.IsAcquired);
            Assert.True(other.IsAcquired);
        }

        [Fact]
        public async Task Sign_ins_from_one_IPv6_network_share_a_window()
        {
            using RatePolicyRouter router = Router(static api => api.LoginRequestsPerMinutePerIp = 1);

            // One client holds a whole /64, so walking its addresses buys no fresh window.
            using RateLimitLease first = await AcquireAsync(router, FromAddress("2001:db8:1:2::1", TellmaRatePolicies.Login));
            using RateLimitLease walked = await AcquireAsync(router, FromAddress("2001:db8:1:2:ffff::9", TellmaRatePolicies.Login));
            using RateLimitLease other = await AcquireAsync(router, FromAddress("2001:db8:1:3::1", TellmaRatePolicies.Login));

            Assert.True(first.IsAcquired);
            Assert.False(walked.IsAcquired);
            Assert.True(other.IsAcquired);
        }

        [Fact]
        public void A_sign_in_limit_that_admits_none_is_refused_by_the_options()
        {
            ApiOptions api = new() { LoginRequestsPerMinutePerIp = 0 };

            ValidationResult result = Assert.Single(api.Validate(new ValidationContext(api)));

            Assert.Contains("Tellma:Api:LoginRequestsPerMinutePerIp", result.ErrorMessage, StringComparison.Ordinal);
        }

        [Fact]
        public void Test_messages_chain_ahead_of_the_users_rate_and_the_tenant()
        {
            EndpointMetadataCollection metadata = Metadata(TellmaRatePolicies.User, TellmaRatePolicies.Tenant, TellmaRatePolicies.TestNotifications);

            Assert.Equal([TellmaRatePolicies.TestNotifications, TellmaRatePolicies.User, TellmaRatePolicies.Tenant], Names(metadata, RateStage.InTenant));
        }

        [Fact]
        public void A_cap_across_tenants_below_one_tenants_rate_is_refused_by_the_options()
        {
            ApiOptions api = new() { RequestsPerMinutePerUser = 600, RequestsPerMinutePerUserAcrossTenants = 599 };

            ValidationResult result = Assert.Single(api.Validate(new ValidationContext(api)));

            Assert.Equal("Tellma:Api:RequestsPerMinutePerUserAcrossTenants is 599; it must be at least RequestsPerMinutePerUser, 600.", result.ErrorMessage);
        }

        [Theory]
        [InlineData(TellmaRatePolicies.Blobs)]
        [InlineData(TellmaRatePolicies.Telemetry)]
        [InlineData(TellmaRatePolicies.Anonymous)]
        [InlineData(TellmaRatePolicies.Login)]
        [InlineData(TellmaRatePolicies.Mcp)]
        public void A_policy_that_stands_alone_replaces_the_user_and_the_tenant(string policy)
        {
            EndpointMetadataCollection metadata = Metadata(TellmaRatePolicies.User, TellmaRatePolicies.Tenant, policy);

            Assert.Equal(
                [policy],
                Names(metadata, RateStage.BeforeTenant).Concat(Names(metadata, RateStage.InTenant)).Where(static name => name is not (RatePolicies.UserAcrossTenants or RatePolicies.BlobsPerUser)));
        }

        [Fact]
        public void The_priority_is_honored_only_on_the_report_policy()
        {
            Assert.True(RatePolicies.Resolve(new EndpointMetadataCollection(new RatePolicyAttribute(TellmaRatePolicies.Reports) { HonorsPriority = true }), RateStage.InTenant).HonorsPriority);
            Assert.False(RatePolicies.Resolve(new EndpointMetadataCollection(new RatePolicyAttribute(TellmaRatePolicies.Export) { HonorsPriority = true }), RateStage.InTenant).HonorsPriority);
            Assert.False(RatePolicies.Resolve(Metadata(TellmaRatePolicies.Reports), RateStage.InTenant).HonorsPriority);
        }

        [Fact]
        public void An_unknown_policy_is_refused_at_resolution()
        {
            _ = Assert.Throws<InvalidOperationException>(() => RatePolicies.Resolve(Metadata("tellma-nope"), RateStage.InTenant));
        }

        [Fact]
        public void The_audit_passes_the_tenant_groups_stamp_and_a_route_policy()
        {
            List<CompositionProblem> problems = [];

            RatePolicies.Audit(Endpoint("/{tenantId}/api/web/x", TellmaRatePolicies.User, TellmaRatePolicies.Tenant, TellmaRatePolicies.Export), "GET x", problems);
            RatePolicies.Audit(Endpoint("/api/distribution-info", TellmaRatePolicies.Anonymous), "GET y", problems);

            Assert.Empty(problems);
        }

        [Fact]
        public void The_audit_refuses_an_unknown_policy()
        {
            List<CompositionProblem> problems = [];

            RatePolicies.Audit(Endpoint("/{tenantId}/api/web/x", "tellma-nope"), "GET x", problems);

            Assert.Contains("'tellma-nope', which does not exist", Assert.Single(problems).Problem, StringComparison.Ordinal);
        }

        [Fact]
        public void The_audit_refuses_two_route_policies_on_one_endpoint()
        {
            List<CompositionProblem> problems = [];

            RatePolicies.Audit(Endpoint("/{tenantId}/api/web/x", TellmaRatePolicies.Export, TellmaRatePolicies.Reports), "GET x", problems);

            Assert.Contains("an endpoint takes at most one", Assert.Single(problems).Problem, StringComparison.Ordinal);
        }

        [Fact]
        public void The_audit_refuses_a_tenant_partition_on_a_route_without_a_tenant()
        {
            List<CompositionProblem> problems = [];

            RatePolicies.Audit(Endpoint("/api/x", TellmaRatePolicies.Export), "GET x", problems);

            Assert.Contains("on a route that names no tenant", Assert.Single(problems).Problem, StringComparison.Ordinal);
        }

        [Fact]
        public void The_audit_refuses_a_policy_only_the_tenant_s_guard_enforces_on_a_route_without_a_tenant()
        {
            List<CompositionProblem> problems = [];

            // Its partition is the caller, whom a tenantless route knows; its permit is the guard's to take.
            RatePolicies.Audit(Endpoint("/api/x", TellmaRatePolicies.TestNotifications), "GET x", problems);
            Assert.Contains("so nothing would ever enforce it", Assert.Single(problems).Problem, StringComparison.Ordinal);

            // --- Served on a tenant's route; and a policy enforced ahead of the tenant is served on either ---
            problems.Clear();
            RatePolicies.Audit(Endpoint("/{tenantId}/api/web/x", TellmaRatePolicies.TestNotifications), "GET x", problems);
            RatePolicies.Audit(Endpoint("/api/x", TellmaRatePolicies.Telemetry), "GET x", problems);
            Assert.Empty(problems);
        }

        [Fact]
        public void The_audit_refuses_a_priority_on_a_policy_without_lanes()
        {
            List<CompositionProblem> problems = [];
            RouteEndpoint endpoint = new(
                static _ => Task.CompletedTask,
                RoutePatternFactory.Parse("/{tenantId}/api/web/x"),
                0,
                new EndpointMetadataCollection(new RatePolicyAttribute(TellmaRatePolicies.Export) { HonorsPriority = true }),
                "x");

            RatePolicies.Audit(endpoint, "GET x", problems);

            Assert.Contains("which has no lanes", Assert.Single(problems).Problem, StringComparison.Ordinal);
        }

        [Fact]
        public async Task A_limited_endpoints_attempt_defers_so_a_window_is_charged_once()
        {
            using RatePolicyRouter router = Router(static api => api.RequestsPerMinutePerUser = api.RequestsPerMinutePerUserAcrossTenants = 1);
            DefaultHttpContext context = Context(TellmaRatePolicies.User);

            // The middleware attempts first and waits after; the attempt must take nothing.
            using RateLimitLease attempt = router.AttemptAcquire(context);
            Assert.False(attempt.IsAcquired);
            using RateLimitLease first = await AcquireAsync(router, context);
            using RateLimitLease second = await AcquireAsync(router, context);

            Assert.True(first.IsAcquired);
            Assert.False(second.IsAcquired);
            Assert.Equal(RatePolicies.UserAcrossTenants, Assert.IsType<RefusedLease>(second).Policy);
            Assert.True(second.TryGetMetadata(MetadataName.RetryAfter, out TimeSpan retryAfter));
            Assert.Equal(TimeSpan.FromSeconds(10), retryAfter);
        }

        [Fact]
        public void An_endpoint_no_policy_limits_is_granted_at_the_attempt()
        {
            using RatePolicyRouter router = Router(static _ => { });
            DefaultHttpContext context = new();
            context.SetEndpoint(new Endpoint(null, new EndpointMetadataCollection(), "unlimited"));

            using RateLimitLease attempt = router.AttemptAcquire(context);

            Assert.True(attempt.IsAcquired);
        }

        [Fact]
        public async Task A_refusal_later_in_the_chain_releases_the_permits_taken_before_it()
        {
            using RatePolicyRouter router = Router(static api =>
            {
                api.ConcurrentExportsPerUser = 1;
                api.RequestsPerMinutePerUser = 1;
            });
            DefaultHttpContext export = Context(TellmaRatePolicies.Export, TellmaRatePolicies.User);

            // --- The first export spends the user's window, and its export permit is returned ---
            using (RateLimitLease first = await AcquireAsync(router, export))
            {
                Assert.True(first.IsAcquired);
            }

            // --- The second takes the export permit, then the spent window refuses it ---
            using RateLimitLease refused = await AcquireAsync(router, export);
            Assert.Equal(TellmaRatePolicies.User, Assert.IsType<RefusedLease>(refused).Policy);

            // --- The export permit the refusal took was released: the one permit is free ---
            using RateLimitLease free = await AcquireAsync(router, Context(TellmaRatePolicies.Export));
            Assert.True(free.IsAcquired);
        }

        [Fact]
        public async Task A_concurrency_permit_is_held_for_the_lease_and_released_with_it()
        {
            using RatePolicyRouter router = Router(static api => api.ConcurrentRequestsPerTenant = 1);
            DefaultHttpContext context = Context(TellmaRatePolicies.Tenant);

            RateLimitLease held = await AcquireAsync(router, context);
            using (RateLimitLease refused = await AcquireAsync(router, context))
            {
                Assert.Equal(TellmaRatePolicies.Tenant, Assert.IsType<RefusedLease>(refused).Policy);
            }

            held.Dispose();
            using RateLimitLease again = await AcquireAsync(router, context);
            Assert.True(again.IsAcquired);
        }

        [Fact]
        public async Task Tenants_and_users_hold_separate_partitions()
        {
            using RatePolicyRouter router = Router(static api =>
            {
                api.ConcurrentRequestsPerTenant = 1;
                api.RequestsPerMinutePerUser = 1;
            });

            using RateLimitLease tenant1 = await AcquireAsync(router, Context(TellmaRatePolicies.Tenant));
            using RateLimitLease tenant2 = await AcquireAsync(router, ContextOf("2", "sub-1", TellmaRatePolicies.Tenant));
            using RateLimitLease user1 = await AcquireAsync(router, Context(TellmaRatePolicies.User));
            using RateLimitLease user2 = await AcquireAsync(router, ContextOf("1", "sub-2", TellmaRatePolicies.User));
            using RateLimitLease otherTenant = await AcquireAsync(router, ContextOf("2", "sub-1", TellmaRatePolicies.User));

            Assert.All([tenant1, tenant2, user1, user2, otherTenant], static lease => Assert.True(lease.IsAcquired));
        }

        [Fact]
        public async Task The_batch_lane_runs_beside_a_full_interactive_lane_and_its_refusal_names_the_lane()
        {
            using RatePolicyRouter router = Router(static api =>
            {
                api.ConcurrentReportsPerUser = 1;
                api.ReportQueuePerUser = 0;
                api.ConcurrentBatchReportsPerUser = 1;
                api.BatchReportQueuePerUser = 0;
            });
            DefaultHttpContext interactive = Report(low: false);
            DefaultHttpContext batch = Report(low: true);

            using RateLimitLease looking = await AcquireAsync(router, interactive);
            using RateLimitLease tile = await AcquireAsync(router, batch);
            using RateLimitLease secondLook = await AcquireAsync(router, interactive);
            using RateLimitLease secondTile = await AcquireAsync(router, batch);

            Assert.True(looking.IsAcquired);
            Assert.True(tile.IsAcquired);
            Assert.Equal("interactive", Assert.IsType<RefusedLease>(secondLook).Lane);
            Assert.Equal("batch", Assert.IsType<RefusedLease>(secondTile).Lane);
        }

        [Fact]
        public void A_blob_read_takes_its_callers_own_permit_and_then_the_tenants()
        {
            Assert.Equal([RatePolicies.BlobsPerUser, TellmaRatePolicies.Blobs], Names(Metadata(TellmaRatePolicies.User, TellmaRatePolicies.Tenant, TellmaRatePolicies.Blobs), RateStage.InTenant));
            Assert.DoesNotContain(RatePolicies.BlobsPerUser, RatePolicies.All.Keys);
        }

        [Fact]
        public async Task A_blob_read_waiting_its_callers_turn_holds_no_place_of_the_tenants()
        {
            using RatePolicyRouter router = Router(static api =>
            {
                api.ConcurrentBlobReadsPerUser = 1;
                api.BlobReadQueuePerUser = 1;
                api.ConcurrentBlobReadsPerTenant = 2;
                api.BlobReadQueuePerTenant = 0;
            });
            RateLimitLease reading = await AcquireAsync(router, Context(TellmaRatePolicies.Blobs));
            Task<RateLimitLease> waiting = AcquireAsync(router, Context(TellmaRatePolicies.Blobs));

            // --- One user at their cap: a third read of theirs is refused by their own queue ---
            using RateLimitLease refused = await AcquireAsync(router, Context(TellmaRatePolicies.Blobs));
            Assert.False(waiting.IsCompleted);
            Assert.Equal(RatePolicies.BlobsPerUser, Assert.IsType<RefusedLease>(refused).Policy);

            // --- The tenant's other permit is free for another user, and then the tenant is full ---
            using RateLimitLease other = await AcquireAsync(router, ContextOf("1", "sub-2", TellmaRatePolicies.Blobs));
            using RateLimitLease full = await AcquireAsync(router, ContextOf("1", "sub-3", TellmaRatePolicies.Blobs));
            Assert.True(other.IsAcquired);
            Assert.Equal(TellmaRatePolicies.Blobs, Assert.IsType<RefusedLease>(full).Policy);

            // --- The finished read frees both of its permits, which the waiting one takes ---
            reading.Dispose();
            using RateLimitLease admitted = await waiting;
            Assert.True(admitted.IsAcquired);
        }

        [Fact]
        public async Task A_blob_read_cancelled_in_the_tenants_queue_gives_back_its_callers_permit_and_its_place()
        {
            using RatePolicyRouter router = Router(static api =>
            {
                api.ConcurrentBlobReadsPerUser = 1;
                api.BlobReadQueuePerUser = 0;
                api.ConcurrentBlobReadsPerTenant = 1;
                api.BlobReadQueuePerTenant = 1;
            });
            RateLimitLease reading = await AcquireAsync(router, ContextOf("1", "sub-2", TellmaRatePolicies.Blobs));
            using CancellationTokenSource client = new();
            Task<RateLimitLease> left = router.AcquireInTenantAsync(Context(TellmaRatePolicies.Blobs), client.Token).AsTask();
            Assert.False(left.IsCompleted);

            await client.CancelAsync();
            _ = await Assert.ThrowsAnyAsync<OperationCanceledException>(() => left);

            // --- The same user waits again, in the one place the cancelled read left ---
            Task<RateLimitLease> again = AcquireAsync(router, Context(TellmaRatePolicies.Blobs));
            Assert.False(again.IsCompleted);
            reading.Dispose();
            using RateLimitLease admitted = await again;
            Assert.True(admitted.IsAcquired);
        }

        [Fact]
        public void A_users_blob_reads_above_the_tenants_or_a_negative_queue_are_refused_by_the_options()
        {
            ApiOptions above = new() { ConcurrentBlobReadsPerUser = 5, ConcurrentBlobReadsPerTenant = 4 };
            ApiOptions none = new() { ConcurrentBlobReadsPerUser = 0 };
            ApiOptions negative = new() { BlobReadQueuePerUser = -1 };

            Assert.Equal(
                "Tellma:Api:ConcurrentBlobReadsPerUser is 5; it must be at most ConcurrentBlobReadsPerTenant, 4.",
                Assert.Single(above.Validate(new ValidationContext(above))).ErrorMessage);
            Assert.Contains("Tellma:Api:ConcurrentBlobReadsPerUser", Assert.Single(none.Validate(new ValidationContext(none))).ErrorMessage, StringComparison.Ordinal);
            Assert.Contains("Tellma:Api:BlobReadQueuePerUser", Assert.Single(negative.Validate(new ValidationContext(negative))).ErrorMessage, StringComparison.Ordinal);
            Assert.Empty(new ApiOptions { ConcurrentBlobReadsPerUser = 32, BlobReadQueuePerUser = 0 }.Validate(new ValidationContext(new ApiOptions())));
        }

        [Fact]
        public async Task A_tool_call_waiting_in_the_reports_queue_holds_no_tenant_permit()
        {
            using RatePolicyRouter router = Router(static api =>
            {
                api.ConcurrentReportsPerUser = 1;
                api.ReportQueuePerUser = 1;
                api.ConcurrentRequestsPerTenant = 2;
            });
            IRatePolicyMetadata[] report = [new RatePolicyAttribute(TellmaRatePolicies.Reports) { HonorsPriority = true }];

            // --- A web request runs a report; an agent's report waits behind it, in the interactive lane whatever its headers ---
            RateLimitLease running = await AcquireAsync(router, Context(TellmaRatePolicies.User, TellmaRatePolicies.Tenant, TellmaRatePolicies.Reports));
            HttpContext call = Context(TellmaRatePolicies.Mcp);
            call.Request.Headers[TellmaHeaders.Priority] = "low";
            Task<RateLimitLease> waiting = router.AcquireForToolCallAsync(call, report, TestContext.Current.CancellationToken).AsTask();
            Assert.False(waiting.IsCompleted);

            // --- The tenant's second permit is still free, for another call; then the tenant is full ---
            using (RateLimitLease other = await router.AcquireForToolCallAsync(Context(TellmaRatePolicies.Mcp), [], TestContext.Current.CancellationToken))
            {
                Assert.True(other.IsAcquired);
                using RateLimitLease full = await router.AcquireForToolCallAsync(Context(TellmaRatePolicies.Mcp), [], TestContext.Current.CancellationToken);
                Assert.Equal(TellmaRatePolicies.Tenant, Assert.IsType<RefusedLease>(full).Policy);
            }

            running.Dispose();
            using RateLimitLease admitted = await waiting;
            Assert.True(admitted.IsAcquired);
        }

        [Theory]
        [InlineData(true)]
        [InlineData(false)]
        public async Task A_tool_call_that_outlives_its_request_gives_its_permits_back_at_once(bool held)
        {
            using RatePolicyRouter router = Router(static api => api.ConcurrentRequestsPerTenant = 1);
            using ServiceProvider services = new ServiceCollection().AddSingleton(router).BuildServiceProvider();
            HttpContext call = Context(TellmaRatePolicies.Mcp);
            call.RequestServices = services;

            // --- The request ends, whether or not it held a permit; its call asks for one only then ---
            if (held)
            {
                await TenantPermits.TakeForToolCallAsync(call, [], TestContext.Current.CancellationToken);
            }

            TenantPermits.Release(call);
            _ = await Assert.ThrowsAsync<OperationCanceledException>(() => TenantPermits.TakeForToolCallAsync(call, [], TestContext.Current.CancellationToken));

            // --- The tenant's one permit is free ---
            using RateLimitLease next = await router.AcquireForToolCallAsync(Context(TellmaRatePolicies.Mcp), [], TestContext.Current.CancellationToken);
            Assert.True(next.IsAcquired);
        }

        [Fact]
        public void A_tool_call_takes_its_actions_policy_and_then_the_users_and_the_tenants()
        {
            Assert.Equal([TellmaRatePolicies.User, TellmaRatePolicies.Tenant], RatePolicies.ForToolCall([]).Policies.Select(static policy => policy.Name));
            RateChainSpec report = RatePolicies.ForToolCall([new RatePolicyAttribute(TellmaRatePolicies.Reports) { HonorsPriority = true }]);
            Assert.Equal([TellmaRatePolicies.Reports, TellmaRatePolicies.User, TellmaRatePolicies.Tenant], report.Policies.Select(static policy => policy.Name));
            Assert.False(report.HonorsPriority);
        }

        [Fact]
        public async Task A_queued_report_is_admitted_when_the_permit_ahead_of_it_is_released()
        {
            using RatePolicyRouter router = Router(static api =>
            {
                api.ConcurrentReportsPerUser = 1;
                api.ReportQueuePerUser = 1;
            });
            DefaultHttpContext context = Report(low: false);

            RateLimitLease running = await AcquireAsync(router, context);
            Task<RateLimitLease> queued = AcquireAsync(router, context);
            Assert.False(queued.IsCompleted);

            running.Dispose();
            using RateLimitLease admitted = await queued;
            Assert.True(admitted.IsAcquired);
        }

        [Fact]
        public async Task No_two_routers_share_a_partition()
        {
            // Each instance's limits live in its own memory: a request one refuses, another admits.
            using RatePolicyRouter first = Router(static api => api.RequestsPerMinutePerUser = 1);
            using RatePolicyRouter second = Router(static api => api.RequestsPerMinutePerUser = 1);
            DefaultHttpContext context = Context(TellmaRatePolicies.User);

            using RateLimitLease a = await AcquireAsync(first, context);
            using RateLimitLease b = await AcquireAsync(second, context);

            Assert.True(a.IsAcquired);
            Assert.True(b.IsAcquired);
        }

        /// <summary>A router over the given limits.</summary>
        /// <param name="configure">Changes to the default limits.</param>
        /// <returns>The router.</returns>
        private static RatePolicyRouter Router(Action<ApiOptions> configure)
        {
            ApiOptions api = new();
            configure(api);
            return new RatePolicyRouter(Options.Create(api), Options.Create(new McpLimitOptions()));
        }

        /// <summary>
        ///     Runs a request's two chains as the pipeline does: ahead of the tenant, then inside it for
        ///     a caller found to be a member. The framework releases the first with the request; none of
        ///     its policies holds a permit, so the second's lease or refusal is the whole answer.
        /// </summary>
        /// <param name="router">The router.</param>
        /// <param name="context">The request.</param>
        /// <returns>The first refusal, or the lease of the chain inside the tenant.</returns>
        private static async Task<RateLimitLease> AcquireAsync(RatePolicyRouter router, HttpContext context)
        {
            RateLimitLease before = await router.AcquireAsync(context, cancellationToken: TestContext.Current.CancellationToken);
            if (!before.IsAcquired)
            {
                return before;
            }

            before.Dispose();
            return await router.AcquireInTenantAsync(context, TestContext.Current.CancellationToken);
        }

        /// <summary>The names of the policies an endpoint's metadata chains in one stage, in order.</summary>
        /// <param name="metadata">The metadata.</param>
        /// <param name="stage">The stage.</param>
        /// <returns>The names.</returns>
        private static string[] Names(EndpointMetadataCollection metadata, RateStage stage)
        {
            return [.. RatePolicies.Resolve(metadata, stage).Policies.Select(static policy => policy.Name)];
        }

        /// <summary>The metadata of a tenant's endpoint naming policies.</summary>
        /// <param name="policies">The policies.</param>
        /// <returns>The metadata.</returns>
        private static EndpointMetadataCollection Metadata(params string[] policies)
        {
            return new EndpointMetadataCollection([new TenantEndpointMetadata(TenantSurface.Web, IsMutation: false, AllowWhenReadOnly: false), .. policies.Select(static policy => new RatePolicyAttribute(policy))]);
        }

        /// <summary>A route endpoint naming policies.</summary>
        /// <param name="pattern">The route.</param>
        /// <param name="policies">The policies.</param>
        /// <returns>The endpoint.</returns>
        private static RouteEndpoint Endpoint(string pattern, params string[] policies)
        {
            return new RouteEndpoint(static _ => Task.CompletedTask, RoutePatternFactory.Parse(pattern), 0, Metadata(policies), pattern);
        }

        /// <summary>Tenant 1's <c>sub-1</c> on an endpoint naming policies.</summary>
        /// <param name="policies">The policies.</param>
        /// <returns>The request.</returns>
        private static DefaultHttpContext Context(params string[] policies)
        {
            return ContextOf("1", "sub-1", policies);
        }

        /// <summary>An anonymous request from an address on an endpoint naming policies.</summary>
        /// <param name="address">The client's address.</param>
        /// <param name="policies">The policies.</param>
        /// <returns>The request.</returns>
        private static DefaultHttpContext FromAddress(string address, params string[] policies)
        {
            DefaultHttpContext context = new();
            context.Connection.RemoteIpAddress = IPAddress.Parse(address);
            context.SetEndpoint(new Endpoint(static _ => Task.CompletedTask, Metadata(policies), "anonymous"));
            return context;
        }

        /// <summary>A user in a tenant on an endpoint naming policies.</summary>
        /// <param name="tenant">The tenant segment.</param>
        /// <param name="subject">The user's subject.</param>
        /// <param name="policies">The policies.</param>
        /// <returns>The request.</returns>
        private static DefaultHttpContext ContextOf(string tenant, string subject, params string[] policies)
        {
            DefaultHttpContext context = RatePartitionKeysTests.Request(tenant);
            context.User = RatePartitionKeysTests.Principal(("sub", subject));
            context.SetEndpoint(new Endpoint(null, Metadata(policies), "test"));
            return context;
        }

        /// <summary>A report request on an endpoint that honors the priority.</summary>
        /// <param name="low">Whether it asks for the batch lane.</param>
        /// <returns>The request.</returns>
        private static DefaultHttpContext Report(bool low)
        {
            DefaultHttpContext context = Context();
            context.SetEndpoint(new Endpoint(null, new EndpointMetadataCollection(new RatePolicyAttribute(TellmaRatePolicies.Reports) { HonorsPriority = true }), "report"));
            if (low)
            {
                context.Request.Headers[TellmaHeaders.Priority] = "low";
            }

            return context;
        }
    }
}
