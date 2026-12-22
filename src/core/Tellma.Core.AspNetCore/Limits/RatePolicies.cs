// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.AspNetCore.Routing;

namespace Tellma.Core.AspNetCore.Limits
{
    // Spec 0016 §8.2: the policies, their partitions and the two chains an endpoint takes. The limits
    // that need no tenant run ahead of it, in the framework's limiter: the client address's, the
    // telemetry rate, and on every tenant endpoint an implied cap on one account's requests to all
    // tenants together, which bounds an account that walks tenant ids. The others run inside the
    // access guard, once the caller is known to be a member of a tenant whose state serves the
    // request: the route's own policy first (so a request queued there holds no tenant permit), then
    // tellma-user, then tellma-tenant. An agent's tool call takes that same second chain for the
    // action it runs, beside the tellma-mcp its endpoint charged.

    /// <summary>What a policy partitions its callers by.</summary>
    internal enum RatePartitionKind
    {
        /// <summary>One user in one tenant: <c>{tenantId}:{sub}</c>.</summary>
        TenantSubject,

        /// <summary>One tenant: <c>{tenantId}</c>.</summary>
        Tenant,

        /// <summary>One user across tenants: <c>{sub}</c>.</summary>
        Subject,

        /// <summary>One client address.</summary>
        ClientAddress,
    }

    /// <summary>When a policy's permit is taken.</summary>
    internal enum RateStage
    {
        /// <summary>Ahead of the tenant, for every caller: the policy needs to know no tenant.</summary>
        BeforeTenant,

        /// <summary>Inside the tenant's access guard, for its members alone.</summary>
        InTenant,
    }

    /// <summary>One rate or concurrency policy: its name, its place in a chain and its partition.</summary>
    /// <param name="Name">The policy's name, one of <see cref="TellmaRatePolicies" />.</param>
    /// <param name="Order">Its place in a chain, lowest first.</param>
    /// <param name="Partition">What it partitions its callers by.</param>
    /// <param name="HasLanes">Whether it runs the interactive and batch lanes.</param>
    /// <param name="ReplacesUserAndTenant">Whether an endpoint under it runs under neither <c>tellma-user</c> nor <c>tellma-tenant</c>.</param>
    internal sealed record RatePolicyDefinition(string Name, int Order, RatePartitionKind Partition, bool HasLanes, bool ReplacesUserAndTenant)
    {
        /// <summary>Whether its partition names a tenant, so only a tenant route can take it.</summary>
        public bool NeedsTenant => Partition is RatePartitionKind.TenantSubject or RatePartitionKind.Tenant;

        /// <summary>When its permit is taken. A route policy of a tenant's endpoint waits for the tenant even when its partition names none.</summary>
        public RateStage Stage => Partition == RatePartitionKind.ClientAddress || Name is TellmaRatePolicies.Telemetry or RatePolicies.UserAcrossTenants
            ? RateStage.BeforeTenant
            : RateStage.InTenant;

        /// <summary>Whether it is a route's own policy rather than one the tenant groups stamp on every endpoint.</summary>
        public bool IsRoutePolicy => Name is not (TellmaRatePolicies.User or TellmaRatePolicies.Tenant or RatePolicies.UserAcrossTenants or RatePolicies.BlobsPerUser);
    }

    /// <summary>The policies one endpoint chains in one stage, in order, and whether its report lane follows the priority.</summary>
    /// <param name="Policies">The policies, in chain order.</param>
    /// <param name="HonorsPriority">Whether <c>Tellma-Priority</c> chooses the report lane.</param>
    internal sealed record RateChainSpec(IReadOnlyList<RatePolicyDefinition> Policies, bool HonorsPriority)
    {
        /// <summary>No policy: the endpoint is not limited.</summary>
        public static RateChainSpec None { get; } = new([], HonorsPriority: false);

        /// <summary>A key that two endpoints with the same chain share.</summary>
        public string Signature => string.Join('|', Policies.Select(static policy => policy.Name)) + (HonorsPriority ? "|priority" : string.Empty);
    }

    /// <summary>The policies, and how an endpoint's metadata selects and orders them.</summary>
    internal static class RatePolicies
    {
        /// <summary>
        ///     The name of the implied cap on one account's requests to every tenant together, which
        ///     runs on every tenant endpoint and which no endpoint names.
        /// </summary>
        public const string UserAcrossTenants = "tellma-user-across-tenants";

        /// <summary>The implied cap across tenants, ahead of the tenant so a refusal there asks nothing of one and creates no per-tenant partition.</summary>
        public static readonly RatePolicyDefinition AcrossTenants = new(UserAcrossTenants, 9, RatePartitionKind.Subject, HasLanes: false, ReplacesUserAndTenant: false);

        /// <summary>
        ///     The name of the implied cap on one user's blob reads in a tenant, which runs wherever
        ///     <see cref="TellmaRatePolicies.Blobs" /> does and which no endpoint names.
        /// </summary>
        public const string BlobsPerUser = "tellma-blobs-user";

        /// <summary>The implied cap on a user's blob reads, ahead of the tenant's so a read waiting its user's turn holds no place of the tenant's.</summary>
        public static readonly RatePolicyDefinition UsersBlobs = new(BlobsPerUser, 3, RatePartitionKind.TenantSubject, HasLanes: false, ReplacesUserAndTenant: true);

        /// <summary>The user's rate, as every tool call names it.</summary>
        private static readonly RatePolicyAttribute ToolCallUser = new(TellmaRatePolicies.User);

        /// <summary>The tenant's concurrency, as every tool call names it.</summary>
        private static readonly RatePolicyAttribute ToolCallTenant = new(TellmaRatePolicies.Tenant);

        /// <summary>Every policy, by name.</summary>
        public static readonly IReadOnlyDictionary<string, RatePolicyDefinition> All = new RatePolicyDefinition[]
        {
            // --- The route policies, each ahead of the per-user and per-tenant ones ---
            new(TellmaRatePolicies.Anonymous, 0, RatePartitionKind.ClientAddress, HasLanes: false, ReplacesUserAndTenant: true),
            new(TellmaRatePolicies.Login, 0, RatePartitionKind.ClientAddress, HasLanes: false, ReplacesUserAndTenant: true),
            new(TellmaRatePolicies.Telemetry, 1, RatePartitionKind.Subject, HasLanes: false, ReplacesUserAndTenant: true),
            // The agents' endpoint takes its own alone; a tool call then takes the user's and the tenant's (ForToolCall).
            new(TellmaRatePolicies.Mcp, 2, RatePartitionKind.TenantSubject, HasLanes: false, ReplacesUserAndTenant: true),
            new(TellmaRatePolicies.Blobs, 4, RatePartitionKind.Tenant, HasLanes: false, ReplacesUserAndTenant: true),
            new(TellmaRatePolicies.Export, 5, RatePartitionKind.TenantSubject, HasLanes: false, ReplacesUserAndTenant: false),
            new(TellmaRatePolicies.Import, 6, RatePartitionKind.TenantSubject, HasLanes: false, ReplacesUserAndTenant: false),
            new(TellmaRatePolicies.Reports, 7, RatePartitionKind.TenantSubject, HasLanes: true, ReplacesUserAndTenant: false),
            new(TellmaRatePolicies.TestNotifications, 8, RatePartitionKind.Subject, HasLanes: false, ReplacesUserAndTenant: false),

            // --- Then the user's rate and the tenant's concurrency, the last permit taken ---
            new(TellmaRatePolicies.User, 10, RatePartitionKind.TenantSubject, HasLanes: false, ReplacesUserAndTenant: false),
            new(TellmaRatePolicies.Tenant, 11, RatePartitionKind.Tenant, HasLanes: false, ReplacesUserAndTenant: false),
        }.ToDictionary(static policy => policy.Name, StringComparer.Ordinal);

        /// <summary>Every policy the limiter runs: those an endpoint names, and the two implied caps.</summary>
        public static IEnumerable<RatePolicyDefinition> Running => [.. All.Values, AcrossTenants, UsersBlobs];

        /// <summary>
        ///     The chain an endpoint's metadata selects in one stage: each policy it names once, the
        ///     per-user and per-tenant ones dropped under a route policy that replaces them, the user's
        ///     own cap added under the blobs' policy and the cap across tenants on every tenant
        ///     endpoint, in chain order.
        /// </summary>
        /// <param name="metadata">The endpoint's metadata.</param>
        /// <param name="stage">The stage.</param>
        /// <returns>The chain; <see cref="RateChainSpec.None" /> when no policy of the stage applies.</returns>
        /// <exception cref="InvalidOperationException">The metadata names a policy that does not exist, which the startup audit refuses.</exception>
        public static RateChainSpec Resolve(EndpointMetadataCollection metadata, RateStage stage)
        {
            ArgumentNullException.ThrowIfNull(metadata);
            return Resolve(metadata.GetOrderedMetadata<IRatePolicyMetadata>(), metadata.GetMetadata<TenantEndpointMetadata>() is not null, stage);
        }

        /// <summary>
        ///     The chain an agent's tool call takes inside its tenant, which is the one its work would
        ///     take over the web surface: the policies of the action it runs, then the user's and the
        ///     tenant's. An agent's report runs in the interactive lane, whatever headers its client sends.
        /// </summary>
        /// <param name="action">The policies the action declares; empty for a tool that runs none.</param>
        /// <returns>The chain.</returns>
        public static RateChainSpec ForToolCall(IReadOnlyList<IRatePolicyMetadata> action)
        {
            ArgumentNullException.ThrowIfNull(action);

            // The endpoint already charged the cap across tenants and tellma-mcp, once each.
            RateChainSpec chain = Resolve([.. action, ToolCallUser, ToolCallTenant], tenantEndpoint: false, RateStage.InTenant);
            return chain with { HonorsPriority = false };
        }

        /// <summary>The chain a set of named policies makes in one stage.</summary>
        /// <param name="named">The policies named.</param>
        /// <param name="tenantEndpoint">Whether an endpoint of a tenant names them, which brings the cap across tenants.</param>
        /// <param name="stage">The stage.</param>
        /// <returns>The chain; <see cref="RateChainSpec.None" /> when no policy of the stage applies.</returns>
        /// <exception cref="InvalidOperationException">A policy named does not exist.</exception>
        private static RateChainSpec Resolve(IReadOnlyList<IRatePolicyMetadata> named, bool tenantEndpoint, RateStage stage)
        {
            // --- Each named policy once; a priority is honored where any metadata of the report policy honors it ---
            Dictionary<string, RatePolicyDefinition> policies = new(StringComparer.Ordinal);
            bool honorsPriority = false;
            foreach (IRatePolicyMetadata item in named)
            {
                RatePolicyDefinition definition = All.GetValueOrDefault(item.Policy ?? string.Empty)
                    ?? throw new InvalidOperationException($"The endpoint names the rate policy '{item.Policy}', which does not exist.");
                policies[definition.Name] = definition;
                honorsPriority |= item.HonorsPriority && definition.HasLanes;
            }

            // --- A policy that stands alone takes the place of the user's and the tenant's ---
            if (policies.Values.Any(static policy => policy.ReplacesUserAndTenant))
            {
                _ = policies.Remove(TellmaRatePolicies.User);
                _ = policies.Remove(TellmaRatePolicies.Tenant);
            }

            // --- The blobs' policy brings the caller's own allowance of the tenant's reads ---
            if (policies.ContainsKey(TellmaRatePolicies.Blobs))
            {
                policies[BlobsPerUser] = UsersBlobs;
            }

            // --- Every endpoint of a tenant brings the account's cap across tenants, whatever it names ---
            if (tenantEndpoint)
            {
                policies[UserAcrossTenants] = AcrossTenants;
            }

            RatePolicyDefinition[] staged = [.. policies.Values.Where(policy => policy.Stage == stage).OrderBy(static policy => policy.Order)];
            return staged.Length == 0 ? RateChainSpec.None : new RateChainSpec(staged, honorsPriority && staged.Any(static policy => policy.HasLanes));
        }

        /// <summary>
        ///     Audits an endpoint's rate policies: each names a policy that exists, at most one is a
        ///     route's own, only the report policy honors a priority, and a policy partitioned by
        ///     tenant sits on a tenant route.
        /// </summary>
        /// <param name="endpoint">The endpoint.</param>
        /// <param name="where">Its description.</param>
        /// <param name="problems">The problems found so far.</param>
        public static void Audit(RouteEndpoint endpoint, string where, List<CompositionProblem> problems)
        {
            ArgumentNullException.ThrowIfNull(endpoint);
            ArgumentNullException.ThrowIfNull(problems);
            IReadOnlyList<IRatePolicyMetadata> named = endpoint.Metadata.GetOrderedMetadata<IRatePolicyMetadata>();
            HashSet<string> routePolicies = new(StringComparer.Ordinal);
            bool tenantRoute = TellmaEndpointAudit.BeginsWithTenantId(endpoint.RoutePattern);
            foreach (IRatePolicyMetadata item in named)
            {
                // --- A name the limiter knows ---
                if (item.Policy is null || !All.TryGetValue(item.Policy, out RatePolicyDefinition? definition))
                {
                    problems.Add(Problem(where, $"names the rate policy '{item.Policy}', which does not exist.", $"Name one of {string.Join(", ", All.Keys)}."));
                    continue;
                }

                if (definition.IsRoutePolicy)
                {
                    _ = routePolicies.Add(definition.Name);
                }

                // --- A priority only where lanes exist ---
                if (item.HonorsPriority && !definition.HasLanes)
                {
                    problems.Add(Problem(where, $"lets Tellma-Priority choose a lane of the rate policy '{definition.Name}', which has no lanes.", $"Honor the priority on {TellmaRatePolicies.Reports} alone."));
                }

                // --- A tenant's partition needs the tenant the route names; a permit taken inside the
                // tenant's guard needs the guard, which no other route runs ---
                if (definition.NeedsTenant && !tenantRoute)
                {
                    problems.Add(Problem(where, $"takes the rate policy '{definition.Name}', whose partition is the tenant, on a route that names no tenant.", "Map the endpoint on a tenant group, or take a tenantless policy."));
                }
                else if (definition.Stage == RateStage.InTenant && !tenantRoute)
                {
                    problems.Add(Problem(where, $"takes the rate policy '{definition.Name}', whose permit the tenant's access guard takes, on a route that names no tenant, so nothing would ever enforce it.", "Map the endpoint on a tenant group, or take a policy enforced ahead of the tenant."));
                }
            }

            // --- One route policy: a request waits in one queue, never two ---
            if (routePolicies.Count > 1)
            {
                problems.Add(Problem(where, $"takes the rate policies {string.Join(", ", routePolicies.Order(StringComparer.Ordinal))}; an endpoint takes at most one besides {TellmaRatePolicies.User} and {TellmaRatePolicies.Tenant}.", "Keep the one policy the endpoint's work calls for."));
            }
        }

        /// <summary>A problem naming an endpoint.</summary>
        /// <param name="where">The endpoint's description.</param>
        /// <param name="description">What is wrong.</param>
        /// <param name="fix">How to fix it.</param>
        /// <returns>The problem.</returns>
        private static CompositionProblem Problem(string where, string description, string fix)
        {
            return new CompositionProblem(TellmaEndpointAudit.CheckName, $"{where} {description}", fix);
        }
    }
}
