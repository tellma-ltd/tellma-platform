// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using OpenIddict.Abstractions;
using System.Collections.Immutable;
using System.Security.Claims;
using System.Text.Json;
using Tellma.Identity.Services.Audit;
using Tellma.Identity.Services.Provisioning;
using static OpenIddict.Abstractions.OpenIddictConstants;

namespace Tellma.Identity.Services
{
    /// <summary>
    ///     One request's <c>resource</c> parameters, with what the decision needs to know about
    ///     where they were sent.
    /// </summary>
    /// <param name="ClientId">The authenticated client that sent the request.</param>
    /// <param name="RequestedResources">The resource indicators the request names.</param>
    /// <param name="Scopes">The scopes the request asks for (already checked against the client's scope permissions).</param>
    /// <param name="GrantType">
    ///     The token request's grant type; null at the authorization, pushed-authorization and
    ///     device-authorization endpoints.
    /// </param>
    /// <param name="StoredResources">
    ///     The resources of the grant a presented authorization code, device code or refresh
    ///     token carries. When set, the request is evaluated against these alone, never against
    ///     the client's own grants, so a later request can narrow the original audience but never
    ///     widen it. A request that then names no resource asks for all of these.
    /// </param>
    public sealed record ResourceGrantRequest(
        string ClientId,
        IReadOnlyCollection<string> RequestedResources,
        IReadOnlyCollection<string> Scopes,
        string? GrantType,
        IReadOnlyCollection<string>? StoredResources);

    /// <summary>
    ///     The single request-time decision point for <c>resource</c> parameters (RFC 8707). Every
    ///     endpoint that accepts one — authorization, pushed authorization, device authorization,
    ///     and the token endpoint for every grant — asks this service, which works out what the
    ///     requester holds and asks <see cref="IResourceGrantEvaluator" /> whether each requested
    ///     resource is covered. A refusal is audited here, once, whichever endpoint asked.
    /// </summary>
    /// <remarks>
    ///     <para>What a request is evaluated against, deny by default:</para>
    ///     <list type="bullet">
    ///         <item>
    ///             A request presenting a stored grant (an authorization code, device code or
    ///             refresh token) is evaluated against that grant's resources alone.
    ///         </item>
    ///         <item>
    ///             A stored grant that carries a distribution origin retired since the grant was
    ///             made, or a tenant's resource under one, is refused whole before that
    ///             (<see cref="FindRetiredAsync" />).
    ///         </item>
    ///         <item>
    ///             Any other request is evaluated against the client's resource permissions. A
    ///             document client is also granted every origin in the distribution-origin list.
    ///         </item>
    ///         <item>
    ///             A control-plane client — one permitted the control-plane scope — never gets the
    ///             per-tenant pattern. A <c>client_credentials</c> request of its that asks for the
    ///             control-plane scope may also name any origin in the distribution-origin list,
    ///             matched exactly.
    ///         </item>
    ///         <item>
    ///             A tenant's MCP resource is a token's only audience: whatever the grant type, a
    ///             request naming one names no other resource, neither its distribution's origin nor
    ///             another tenant's. A request presenting a stored grant is held to this too, both
    ///             for what it names and, when it names nothing, for the grant it would redeem
    ///             whole; naming one resource still narrows such a grant to it.
    ///         </item>
    ///         <item>
    ///             One token for a distribution is valid in one place: a machine request naming a
    ///             distribution's resource names no other resource, and an interactive request
    ///             naming one neither asks for the management scope nor names a second
    ///             distribution's resource.
    ///         </item>
    ///     </list>
    /// </remarks>
    /// <param name="applicationManager">Resolves the client and its permissions.</param>
    /// <param name="scopeManager">Reads the distribution-origin list (the distribution API scope's resources).</param>
    /// <param name="evaluator">The grant rule.</param>
    /// <param name="auditLogger">Records refusals.</param>
    /// <param name="httpContextAccessor">The request, for the audit row's client address.</param>
    /// <param name="logger">Logs refusals.</param>
    public sealed class ResourceGrantValidator(
        IOpenIddictApplicationManager applicationManager,
        IOpenIddictScopeManager scopeManager,
        IResourceGrantEvaluator evaluator,
        IAuditLogger auditLogger,
        IHttpContextAccessor httpContextAccessor,
        ILogger<ResourceGrantValidator> logger)
    {
        /// <summary>The error description a refused resource is answered with.</summary>
        public const string RefusedDescription = "The requested resource is not granted to this client.";

        /// <summary>The error description a grant for a retired origin is answered with.</summary>
        public const string RetiredDescription = "An address this grant was made for is no longer in use; authorize again.";

        /// <summary>
        ///     The longest requested resource an audit row or log line quotes; a longer value is cut
        ///     there, so a caller cannot fill the audit trail with one oversized parameter.
        /// </summary>
        public const int MaxQuotedResourceLength = 512;

        /// <summary>
        ///     Finds the first resource the requester may not have in its token, because it does not
        ///     hold it or because it cannot ride with the others, and audits it. A request that
        ///     names no resource has nothing to refuse, unless it redeems a stored grant whose own
        ///     resources cannot share a token.
        /// </summary>
        /// <param name="request">The request's resources and context.</param>
        /// <param name="cancellationToken">Aborts the operation.</param>
        /// <returns>The refused resource, or null when the token may carry every one of them.</returns>
        public async Task<string?> FindRefusedAsync(ResourceGrantRequest request, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(request);

            // --- One resource named twice is one resource ---
            request = request with { RequestedResources = [.. request.RequestedResources.Distinct(StringComparer.Ordinal)] };

            // --- Naming none asks for the stored grant's own resources, or for nothing to be checked ---
            string? refused = request.RequestedResources.Count > 0
                ? await FindRefusedCoreAsync(request, cancellationToken)
                : FindRefusedBesideTenantResource([.. (request.StoredResources ?? []).Distinct(StringComparer.Ordinal)]);
            if (refused is not null)
            {
                await RecordRefusalAsync(request, refused, cancellationToken);
            }

            return refused;
        }

        /// <summary>
        ///     Finds the first resource of a presented grant whose origin was retired after the grant
        ///     was made, and audits it. Such a grant is spent as a whole, whatever the request names:
        ///     it is not narrowed to what is left of it, nor moved to the distribution's new origin.
        /// </summary>
        /// <param name="clientId">The authenticated client that presented the grant.</param>
        /// <param name="grantType">The token request's grant type.</param>
        /// <param name="stored">The principal of the presented code or refresh token.</param>
        /// <param name="cancellationToken">Aborts the operation.</param>
        /// <returns>The retired resource, or null when the grant is still good.</returns>
        public async Task<string?> FindRetiredAsync(
            string clientId, string? grantType, ClaimsPrincipal stored, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(clientId);
            ArgumentNullException.ThrowIfNull(stored);

            ImmutableArray<string> resources = stored.GetResources();
            if (resources.IsEmpty)
            {
                return null;
            }

            OriginRetirements retirements = await OriginRetirements.ReadAsync(scopeManager, cancellationToken);
            if (retirements.FindRetired(resources, OriginRetirements.SequenceOf(stored)) is not { } retired)
            {
                return null;
            }

            ResourceGrantValidatorLog.Retired(logger, clientId, retired, grantType);
            await auditLogger.LogAsync(
                new AuditEventEntry
                {
                    Action = AuditActions.RetiredGrantRefused,
                    Subject = stored.GetClaim(Claims.Subject),
                    ClientId = clientId,
                    IpAddress = httpContextAccessor.HttpContext?.Connection.RemoteIpAddress?.ToString(),
                    Outcome = "failure",
                    DetailsJson = JsonSerializer.Serialize(new { resource = retired, grantType }),
                },
                cancellationToken);
            return retired;
        }

        /// <summary>Applies the rules of <see cref="ResourceGrantValidator" /> without recording anything.</summary>
        private async Task<string?> FindRefusedCoreAsync(ResourceGrantRequest request, CancellationToken cancellationToken)
        {
            // The client sent the request and was authenticated before this runs. A client that
            // cannot be found now holds nothing, so everything it names is refused.
            object? application = string.IsNullOrEmpty(request.ClientId)
                ? null
                : await applicationManager.FindByClientIdAsync(request.ClientId, cancellationToken);
            if (application is null)
            {
                return request.RequestedResources.First();
            }

            // The control plane is recognized by the one permission no other client holds, read
            // from the stored registration, never from anything the request asserts.
            bool isControlPlane = await applicationManager.HasPermissionAsync(
                application, Permissions.Prefixes.Scope + TellmaIdentityConstants.ControlPlaneScope, cancellationToken);

            // What the request is evaluated against: a stored grant's own resources, or the
            // client's grants (pattern-capable) plus, for the control plane, origins it may only
            // name exactly.
            IReadOnlySet<string> granted;
            IReadOnlySet<string> exactOnly = ImmutableHashSet<string>.Empty;
            if (request.StoredResources is not null)
            {
                granted = request.StoredResources.ToHashSet(StringComparer.Ordinal);
            }
            else
            {
                HashSet<string> clientGrants = await ListResourcePermissionsAsync(application, cancellationToken);

                ImmutableDictionary<string, JsonElement> properties =
                    await applicationManager.GetPropertiesAsync(application, cancellationToken);
                if (!isControlPlane && TellmaClientProperties.IsSet(properties, TellmaClientProperties.DocumentClient))
                {
                    clientGrants.UnionWith(await ListDistributionOriginsAsync(cancellationToken));
                }

                if (isControlPlane
                    && string.Equals(request.GrantType, GrantTypes.ClientCredentials, StringComparison.Ordinal)
                    && request.Scopes.Contains(TellmaIdentityConstants.ControlPlaneScope, StringComparer.Ordinal))
                {
                    exactOnly = await ListDistributionOriginsAsync(cancellationToken);
                }

                granted = clientGrants;
            }

            foreach (string resource in request.RequestedResources)
            {
                bool isGranted = isControlPlane
                    ? evaluator.IsGrantedExactly(granted, resource) || evaluator.IsGrantedExactly(exactOnly, resource)
                    : evaluator.IsGranted(granted, resource);
                if (!isGranted)
                {
                    return resource;
                }
            }

            // Every resource is held; the combination must also be one place. A tenant's MCP
            // resource stands alone for every grant type, a stored grant's included: an origin
            // grant covers every tenant under it, so holding each is no reason to combine them.
            if (FindRefusedBesideTenantResource([.. request.RequestedResources]) is { } beside)
            {
                return beside;
            }

            // Past that, a request against a stored grant only narrows a combination that was
            // itself accepted, so the rules below are not asked again.
            return request.StoredResources is null
                ? await FindRefusedCombinationAsync(request, cancellationToken)
                : null;
        }

        /// <summary>
        ///     Refuses a tenant's MCP resource beside any other: its endpoint accepts only a token
        ///     whose whole audience is itself, and one that also opened the distribution's API or
        ///     another tenant would give each of them a credential to the others. The shape alone
        ///     decides, whichever distribution it names.
        /// </summary>
        /// <param name="resources">The distinct resources one token would carry.</param>
        /// <returns>The resource that completes the refused combination, or null.</returns>
        private static string? FindRefusedBesideTenantResource(string[] resources)
        {
            int tenant = resources.Length > 1
                ? Array.FindIndex(resources, static resource => ResourceGrantEvaluator.TryParseTenantResource(resource, out _, out _))
                : -1;
            return tenant < 0 ? null : resources[Math.Max(tenant, 1)];
        }

        /// <summary>
        ///     Refuses the combinations that would make one token valid in more than one place. A
        ///     machine token (client credentials, token exchange) that names a distribution's
        ///     resource names nothing else: not a second distribution, not the control-plane
        ///     audience, not the management one. An interactive grant that names a distribution's
        ///     resource never also asks for the management scope, and never names a resource of a
        ///     second distribution. A client that needs more asks for more tokens. A tenant's MCP
        ///     resource beside another never reaches this: it was already refused.
        /// </summary>
        /// <returns>The resource that completes a refused combination, or null.</returns>
        private async Task<string?> FindRefusedCombinationAsync(ResourceGrantRequest request, CancellationToken cancellationToken)
        {
            bool machine = string.Equals(request.GrantType, GrantTypes.ClientCredentials, StringComparison.Ordinal)
                || string.Equals(request.GrantType, GrantTypes.TokenExchange, StringComparison.Ordinal);
            bool interactive = request.GrantType is null;
            bool several = request.RequestedResources.Count > 1;
            bool asksForManagement = request.Scopes.Contains(TellmaIdentityConstants.IdentityScope, StringComparer.Ordinal);
            if (!(machine && several) && !(interactive && (several || asksForManagement)))
            {
                return null;
            }

            HashSet<string> origins = await ListDistributionOriginsAsync(cancellationToken);
            string? distribution = request.RequestedResources
                .FirstOrDefault(resource => DistributionOf(resource, origins) is not null);
            if (distribution is null)
            {
                return null;
            }

            // A machine token: report the other resource the distribution's cannot ride with.
            if (machine)
            {
                return request.RequestedResources.First(resource => !string.Equals(resource, distribution, StringComparison.Ordinal));
            }

            // An interactive grant asking for the management scope: the distribution's own.
            if (asksForManagement)
            {
                return distribution;
            }

            // An interactive grant naming several resources: the first under another distribution.
            string place = DistributionOf(distribution, origins)!;
            return request.RequestedResources.FirstOrDefault(resource =>
                DistributionOf(resource, origins) is { } other && !string.Equals(other, place, StringComparison.Ordinal));
        }

        /// <summary>
        ///     The distribution a resource belongs to — the origin of the distribution-origin list it
        ///     is, or the one its tenant resource sits under — or null when it belongs to none.
        /// </summary>
        private static string? DistributionOf(string resource, HashSet<string> distributionOrigins)
        {
            return distributionOrigins.Contains(resource)
                ? resource
                : ResourceGrantEvaluator.TryParseTenantResource(resource, out string origin, out _) && distributionOrigins.Contains(origin)
                    ? origin
                    : null;
        }

        /// <summary>The client's resource permissions, without their <c>rsrc:</c> prefix.</summary>
        private async Task<HashSet<string>> ListResourcePermissionsAsync(object application, CancellationToken cancellationToken)
        {
            HashSet<string> resources = new(StringComparer.Ordinal);
            foreach (string permission in await applicationManager.GetPermissionsAsync(application, cancellationToken))
            {
                if (permission.StartsWith(Permissions.Prefixes.Resource, StringComparison.Ordinal)
                    && permission.Length > Permissions.Prefixes.Resource.Length)
                {
                    resources.Add(permission[Permissions.Prefixes.Resource.Length..]);
                }
            }

            return resources;
        }

        /// <summary>
        ///     The distribution-origin list: the distribution API scope's resources, as onboarding
        ///     appends every distribution's origin to them. Only canonical origins count, so a
        ///     malformed entry can never anchor anything.
        /// </summary>
        private async Task<HashSet<string>> ListDistributionOriginsAsync(CancellationToken cancellationToken)
        {
            HashSet<string> origins = new(StringComparer.Ordinal);
            object? scope = await scopeManager.FindByNameAsync(TellmaIdentityConstants.ApiScope, cancellationToken);
            if (scope is null)
            {
                return origins;
            }

            foreach (string resource in await scopeManager.GetResourcesAsync(scope, cancellationToken))
            {
                if (ResourceGrantEvaluator.IsOrigin(resource))
                {
                    origins.Add(resource);
                }
            }

            return origins;
        }

        /// <summary>Audits and logs one refused resource, quoting at most <see cref="MaxQuotedResourceLength" /> characters of it.</summary>
        private async Task RecordRefusalAsync(ResourceGrantRequest request, string refused, CancellationToken cancellationToken)
        {
            bool truncated = refused.Length > MaxQuotedResourceLength;
            string quoted = truncated ? refused[..MaxQuotedResourceLength] : refused;

            ResourceGrantValidatorLog.Refused(logger, request.ClientId, quoted, request.GrantType);

            await auditLogger.LogAsync(
                new AuditEventEntry
                {
                    Action = AuditActions.ResourceRefused,
                    ClientId = request.ClientId,
                    IpAddress = httpContextAccessor.HttpContext?.Connection.RemoteIpAddress?.ToString(),
                    Outcome = "failure",
                    DetailsJson = JsonSerializer.Serialize(new
                    {
                        requested = quoted,
                        truncated,
                        grantType = request.GrantType,
                        storedGrant = request.StoredResources is not null,
                    }),
                },
                cancellationToken);
        }
    }

    /// <summary>Source-generated log messages for <see cref="ResourceGrantValidator" />.</summary>
    internal static partial class ResourceGrantValidatorLog
    {
        /// <summary>A requested resource was refused.</summary>
        /// <param name="logger">The logger.</param>
        /// <param name="clientId">The requesting client.</param>
        /// <param name="resource">The refused resource, possibly cut short.</param>
        /// <param name="grantType">The token request's grant type, when at the token endpoint.</param>
        [LoggerMessage(
            Level = LogLevel.Information,
            Message = "Refused resource {Resource} for client {ClientId} (grant type {GrantType}).")]
        public static partial void Refused(ILogger logger, string clientId, string resource, string? grantType);

        /// <summary>A stored grant was refused because an origin it carries was retired since it was made.</summary>
        /// <param name="logger">The logger.</param>
        /// <param name="clientId">The client that presented the grant.</param>
        /// <param name="resource">The retired resource.</param>
        /// <param name="grantType">The token request's grant type.</param>
        [LoggerMessage(
            Level = LogLevel.Information,
            Message = "Refused a grant of client {ClientId} for {Resource}, whose origin was retired after the grant was made (grant type {GrantType}).")]
        public static partial void Retired(ILogger logger, string clientId, string resource, string? grantType);
    }
}
