// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Logging;
using OpenIddict.Abstractions;
using System.Buffers.Text;
using System.Collections.Immutable;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Tellma.Identity.Infrastructure;
using Tellma.Identity.Services.Audit;
using static OpenIddict.Abstractions.OpenIddictConstants;

namespace Tellma.Identity.Services.Provisioning
{
    /// <summary>
    ///     The runtime client-registration surface over <see cref="IOpenIddictApplicationManager" />.
    ///     Secrets are generated from a CSPRNG, hashed at rest by OpenIddict, and returned to the
    ///     caller exactly once.
    /// </summary>
    /// <param name="applicationManager">The OpenIddict application manager.</param>
    /// <param name="converger">The registration write path onboarding shares with startup seeding.</param>
    /// <param name="auditLogger">Audit emission.</param>
    /// <param name="timeProvider">The clock.</param>
    /// <param name="logger">Logs the service-account calls that asked for another owner's account.</param>
    public sealed class ClientProvisioningService(
        IOpenIddictApplicationManager applicationManager,
        ClientRegistrationConverger converger,
        IAuditLogger auditLogger,
        TimeProvider timeProvider,
        ILogger<ClientProvisioningService> logger) : IClientProvisioningService
    {
        /// <summary>Prefix distinguishing runtime-created service accounts from platform clients.</summary>
        public const string ServiceAccountClientIdPrefix = "svc_";

        /// <inheritdoc />
        public async Task<DistributionClientCredentials> CreateDistributionAsync(
            string slug, Uri origin, Uri? backchannelLogoutUri, bool allowTokenExchange, CancellationToken cancellationToken)
        {
            ArgumentException.ThrowIfNullOrWhiteSpace(slug);
            ArgumentNullException.ThrowIfNull(origin);

            // Onboarding always rotates: fresh secrets make every run a create or an update.
            DistributionClientRegistration registration = new(
                slug, origin, backchannelLogoutUri, GenerateSecret(), GenerateSecret(), allowTokenExchange);
            DistributionConvergence convergence = await converger.ConvergeDistributionAsync(registration, cancellationToken);

            // A re-onboarding that moved the distribution names the origin it retired.
            await auditLogger.LogAsync(
                new AuditEventEntry
                {
                    Action = AuditActions.ClientCreated,
                    ClientId = slug,
                    DetailsJson = JsonSerializer.Serialize(new
                    {
                        origin = origin.GetLeftPart(UriPartial.Authority),
                        kind = "distribution",
                        retiredOrigin = convergence.RetiredOrigin,
                    }),
                },
                cancellationToken);

            return new DistributionClientCredentials(
                slug, registration.ClientSecret, registration.ServiceClientId, registration.ServiceClientSecret);
        }

        /// <inheritdoc />
        public async Task<ServiceAccountCredentials> CreateServiceAccountAsync(
            int tenantId,
            string displayName,
            IReadOnlyCollection<string> resources,
            string? createdByClientId,
            CancellationToken cancellationToken)
        {
            ArgumentException.ThrowIfNullOrWhiteSpace(displayName);
            ArgumentNullException.ThrowIfNull(resources);

            // An account without a tenant would be one its own distribution could never delete.
            if (tenantId <= 0)
            {
                throw new ProvisioningValidationException("A service account needs the id of the tenant it is for, a positive integer.");
            }

            // Audience least-privilege: a service account may only name audiences its creating
            // client owns. Resolving the caller's own origin and rejecting anything else stops one
            // distribution's backend from minting tokens whose `aud` is a foreign distribution.
            string callerOrigin = await ResolveClientOriginAsync(createdByClientId, cancellationToken)
                ?? throw new ProvisioningValidationException(
                    "The calling client has no distribution origin, so it cannot create service accounts.");

            foreach (string resource in resources)
            {
                if (!string.Equals(resource, callerOrigin, StringComparison.Ordinal))
                {
                    throw new ProvisioningValidationException(
                        $"A service account may only be granted its own distribution's audience ('{callerOrigin}').");
                }
            }

            string clientId = ServiceAccountClientIdPrefix + Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(16));
            string secret = GenerateSecret();

            object account = await applicationManager.CreateAsync(
                ClientDescriptorFactory.ServiceAccount(
                    clientId, displayName, secret, [callerOrigin], callerOrigin, tenantId, timeProvider.GetUtcNow()),
                cancellationToken);

            // The caller's distribution may be moving, and an account that lands on the origin it
            // leaves after its accounts were taken along would stay there, out of its owner's reach
            // and good for tokens. A move takes the origin off the list before it looks for
            // accounts, so asking after the insert misses none: either the origin is off the list
            // and the account is withdrawn, or the move has yet to look and finds it.
            if (!await converger.IsOriginListedAsync(callerOrigin, cancellationToken))
            {
                try
                {
                    await applicationManager.DeleteAsync(account, cancellationToken);
                }
                catch (OpenIddictExceptions.ConcurrencyException)
                {
                    // The move took this very account along. It stays unused: nobody was told its
                    // id or its secret.
                }

                throw Moving("create", createdByClientId, callerOrigin);
            }

            await auditLogger.LogAsync(
                new AuditEventEntry
                {
                    Action = AuditActions.ServiceAccountCreated,
                    ClientId = clientId,
                    DetailsJson = JsonSerializer.Serialize(new { displayName, tenantId, createdBy = createdByClientId }),
                },
                cancellationToken);

            return new ServiceAccountCredentials(clientId, secret);
        }

        /// <inheritdoc />
        public async Task<ServiceAccountDetails?> GetServiceAccountAsync(
            string clientId, int? tenantId, ClaimsPrincipal caller, CancellationToken cancellationToken)
        {
            (object? application, ImmutableDictionary<string, JsonElement> properties) =
                await FindVisibleServiceAccountAsync("read", clientId, tenantId, caller, cancellationToken);
            if (application is null)
            {
                return null;
            }

            string? created = TellmaClientProperties.Get(properties, TellmaClientProperties.CreatedUtc);

            return new ServiceAccountDetails(
                clientId,
                await applicationManager.GetDisplayNameAsync(application, cancellationToken),
                DateTimeOffset.TryParse(created, out DateTimeOffset createdUtc) ? createdUtc : null,
                TellmaClientProperties.GetTenantId(properties));
        }

        /// <inheritdoc />
        public async Task<bool> DeleteServiceAccountAsync(
            string clientId, int? tenantId, ClaimsPrincipal caller, CancellationToken cancellationToken)
        {
            (object? application, ImmutableDictionary<string, JsonElement> properties) =
                await FindVisibleServiceAccountAsync("delete", clientId, tenantId, caller, cancellationToken);
            if (application is null)
            {
                return false;
            }

            await applicationManager.DeleteAsync(application, cancellationToken);

            await auditLogger.LogAsync(
                new AuditEventEntry
                {
                    Action = AuditActions.ServiceAccountDeleted,
                    ClientId = clientId,
                    DetailsJson = JsonSerializer.Serialize(new
                    {
                        tenantId = TellmaClientProperties.GetTenantId(properties),
                        deletedBy = CallerClientId(caller),
                    }),
                },
                cancellationToken);

            return true;
        }

        /// <summary>The calling client's id, from the validated token.</summary>
        private static string? CallerClientId(ClaimsPrincipal caller)
        {
            return caller.GetClaim(Claims.ClientId) ?? caller.GetClaim(Claims.Subject);
        }

        /// <summary>Resolves a client's distribution origin from its stored properties.</summary>
        private async Task<string?> ResolveClientOriginAsync(string? clientId, CancellationToken cancellationToken)
        {
            if (string.IsNullOrWhiteSpace(clientId)
                || await applicationManager.FindByClientIdAsync(clientId, cancellationToken) is not { } client)
            {
                return null;
            }

            ImmutableDictionary<string, JsonElement> properties =
                await applicationManager.GetPropertiesAsync(client, cancellationToken);
            return TellmaClientProperties.Get(properties, TellmaClientProperties.Origin);
        }

        /// <summary>
        ///     Logs and builds the refusal of a call from a distribution whose origin is not in the
        ///     distribution-origin list, because its move or its registration is not finished.
        /// </summary>
        private DistributionMovingException Moving(string operation, string? callerClientId, string callerOrigin)
        {
            ClientProvisioningServiceLog.DistributionMoving(logger, operation, callerClientId, callerOrigin);
            return new DistributionMovingException(
                $"The origin '{callerOrigin}' of the calling distribution is not in use while the distribution is being moved or registered; try again once that is done.");
        }

        /// <summary>Generates a 256-bit URL-safe client secret.</summary>
        internal static string GenerateSecret()
        {
            return Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(32));
        }

        /// <summary>
        ///     Finds an application only if it is a runtime-created service account the caller may
        ///     see: one its own distribution created for the named tenant, or — for a control-plane
        ///     caller — any of them. One that exists but belongs to another owner is refused as an
        ///     unknown id is, and the refusal is recorded for the operator. While the caller's
        ///     distribution is being moved, its accounts and its own client are on different origins
        ///     for a moment, so an account it does not find is no answer yet: that is thrown, and
        ///     never told as an unknown id, which the caller would take for deleted. The application's
        ///     stored properties come back with it, so a caller that needs them (the read path wants the creation
        ///     timestamp) does not pay for a second round trip to re-read what the visibility check
        ///     already loaded.
        /// </summary>
        /// <param name="operation">What the caller is doing, <c>read</c> or <c>delete</c>, for the refusal's record.</param>
        /// <param name="clientId">The service-account client id.</param>
        /// <param name="tenantId">The tenant whose account is asked for; the control plane may name none.</param>
        /// <param name="caller">The validated principal of the calling client.</param>
        /// <param name="cancellationToken">Aborts the operation.</param>
        /// <returns>The application and its properties, or nulls when the caller may not see it.</returns>
        private async Task<(object? Application, ImmutableDictionary<string, JsonElement> Properties)>
            FindVisibleServiceAccountAsync(
                string operation, string clientId, int? tenantId, ClaimsPrincipal caller, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(caller);

            // The control plane administers every service account — including one whose owning
            // distribution is gone, and one that records no tenant, which no distribution can
            // claim. The scope and the control-plane audience are read from the token the server
            // itself issued and validated, so this cannot be asserted by a caller, and a
            // control-plane token minted for a distribution never carries it.
            bool isControlPlane = ApiPolicies.HasControlPlaneAuthority(caller);

            // Decided before anything is looked up, so the answer says nothing about the account.
            if (tenantId is null && !isControlPlane)
            {
                throw new ProvisioningValidationException("The 'tenantId' query parameter is required.");
            }

            (object?, ImmutableDictionary<string, JsonElement>) invisible = (null, []);
            if (string.IsNullOrWhiteSpace(clientId) || !clientId.StartsWith(ServiceAccountClientIdPrefix, StringComparison.Ordinal))
            {
                return invisible;
            }

            // The API must never read or delete arbitrary platform clients, whoever asks.
            object? application = await applicationManager.FindByClientIdAsync(clientId, cancellationToken);
            ImmutableDictionary<string, JsonElement> properties = application is null
                ? []
                : await applicationManager.GetPropertiesAsync(application, cancellationToken);
            bool isServiceAccount = TellmaClientProperties.IsSet(properties, TellmaClientProperties.ServiceAccount);

            // The tenant: the recorded one, exactly. An account that records none matches no named
            // tenant; only a control-plane caller that names none reaches it.
            int? ownerTenantId = TellmaClientProperties.GetTenantId(properties);
            bool tenantMatches = tenantId is null || tenantId == ownerTenantId;

            // The distribution: one must never read or delete another's, so the account's recorded
            // owner origin must match the caller's. Tenant ids are each distribution's own, so the
            // tenant alone would never do.
            string? ownerOrigin = TellmaClientProperties.Get(properties, TellmaClientProperties.Origin);
            string? callerOrigin = isControlPlane
                ? null
                : await ResolveClientOriginAsync(CallerClientId(caller), cancellationToken);
            bool distributionMatches = isControlPlane
                || (ownerOrigin is not null && string.Equals(ownerOrigin, callerOrigin, StringComparison.Ordinal));
            if (isServiceAccount && tenantMatches && distributionMatches)
            {
                return (application, properties);
            }

            // Asked whether or not the account exists, so the answer says nothing about it. The
            // list is read after the account: a move takes the origin off it before it moves any.
            string? callerClientId = CallerClientId(caller);
            if (callerOrigin is not null && !await converger.IsOriginListedAsync(callerOrigin, cancellationToken))
            {
                throw Moving(operation, callerClientId, callerOrigin);
            }

            if (!isServiceAccount)
            {
                return invisible;
            }

            // The caller is told nothing it would not be told of an unknown id. The operator is:
            // a distribution naming another owner's account is a clone that kept its original's
            // client ids, a defect, or an intrusion.
            ClientProvisioningServiceLog.ServiceAccountRefused(logger, operation, clientId, tenantId, callerClientId);
            await auditLogger.LogAsync(
                new AuditEventEntry
                {
                    Action = AuditActions.ServiceAccountRefused,
                    ClientId = clientId,
                    Outcome = "failure",
                    DetailsJson = JsonSerializer.Serialize(new
                    {
                        operation,
                        requestedBy = callerClientId,
                        requestedOrigin = callerOrigin,
                        requestedTenantId = tenantId,
                        ownerOrigin,
                        ownerTenantId,
                    }),
                },
                cancellationToken);

            return invisible;
        }
    }

    /// <summary>Source-generated log messages for <see cref="ClientProvisioningService" />.</summary>
    internal static partial class ClientProvisioningServiceLog
    {
        /// <summary>A caller asked for a service account that another tenant or distribution owns, and was answered as for an unknown id.</summary>
        /// <param name="logger">The logger.</param>
        /// <param name="operation">What the caller asked for, <c>read</c> or <c>delete</c>.</param>
        /// <param name="clientId">The service account's client id.</param>
        /// <param name="tenantId">The tenant the caller named.</param>
        /// <param name="callerClientId">The calling client.</param>
        [LoggerMessage(
            Level = LogLevel.Warning,
            Message = "Refused to {Operation} service account {ClientId} for tenant {TenantId} of client {CallerClientId}: another tenant or distribution owns it. The caller was answered as for an unknown id; the audit row names the owner.")]
        public static partial void ServiceAccountRefused(
            ILogger logger, string operation, string clientId, int? tenantId, string? callerClientId);

        /// <summary>A service-account call was refused for now, because its distribution's origin is not in the distribution-origin list.</summary>
        /// <param name="logger">The logger.</param>
        /// <param name="operation">What the caller asked for, <c>create</c>, <c>read</c> or <c>delete</c>.</param>
        /// <param name="callerClientId">The calling client.</param>
        /// <param name="origin">The caller's origin.</param>
        [LoggerMessage(
            Level = LogLevel.Warning,
            Message = "Refused to {Operation} a service account for client {CallerClientId} for now: its origin {Origin} is not among the distribution API's audiences, because the distribution is being moved or registered. If this persists, that did not finish: run it again.")]
        public static partial void DistributionMoving(ILogger logger, string operation, string? callerClientId, string origin);
    }
}
