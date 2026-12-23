// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Security.Claims;

namespace Tellma.Identity.Services.Provisioning
{
    /// <summary>The credentials produced by provisioning a distribution; secrets are returned exactly once.</summary>
    /// <param name="BffClientId">The BFF client id (the distribution slug).</param>
    /// <param name="BffClientSecret">The BFF's secret; written to the distribution's secret store by the caller.</param>
    /// <param name="ServiceClientId">The backend machine client id (<c>&lt;slug&gt;-svc</c>).</param>
    /// <param name="ServiceClientSecret">The backend machine client's secret.</param>
    public sealed record DistributionClientCredentials(
        string BffClientId, string BffClientSecret, string ServiceClientId, string ServiceClientSecret);

    /// <summary>A created service account's credentials; the secret is returned exactly once.</summary>
    /// <param name="ClientId">The generated client id.</param>
    /// <param name="ClientSecret">The generated secret.</param>
    public sealed record ServiceAccountCredentials(string ClientId, string ClientSecret);

    /// <summary>Service-account metadata; never includes the secret.</summary>
    /// <param name="ClientId">The client id.</param>
    /// <param name="DisplayName">Human-readable name.</param>
    /// <param name="CreatedUtc">When the account was created.</param>
    /// <param name="TenantId">The tenant the account was created for; null when none is recorded.</param>
    public sealed record ServiceAccountDetails(string ClientId, string? DisplayName, DateTimeOffset? CreatedUtc, int? TenantId);

    /// <summary>
    ///     Registers OAuth clients at runtime — the platform's dynamic-client-registration
    ///     surface, built over the OpenIddict application manager. A service account records the
    ///     distribution that created it and the tenant it was created for, which scopes who may
    ///     read and delete it; the server resolves no membership from the pair, and distributions
    ///     keep their own record of the association.
    /// </summary>
    public interface IClientProvisioningService
    {
        /// <summary>
        ///     Provisions (or re-provisions, rotating secrets) a distribution's confidential BFF
        ///     client and its backend machine client, registers the distribution's origin as a
        ///     requestable audience, and grants the origin to the seeded platform clients.
        /// </summary>
        /// <param name="slug">The distribution slug (= BFF client id).</param>
        /// <param name="origin">The distribution's browser origin.</param>
        /// <param name="backchannelLogoutUri">The BFF's back-channel logout endpoint.</param>
        /// <param name="allowTokenExchange">Grant the backend client token exchange, which lets it narrow
        ///     one of its own machine tokens for a single downstream call. It never acts for a user:
        ///     exchanging a token issued to one is refused.</param>
        /// <param name="cancellationToken">Aborts the operation.</param>
        /// <returns>The generated credentials; secrets are not retrievable afterwards.</returns>
        Task<DistributionClientCredentials> CreateDistributionAsync(
            string slug, Uri origin, Uri? backchannelLogoutUri, bool allowTokenExchange, CancellationToken cancellationToken);

        /// <summary>
        ///     Creates a service account for one tenant of the calling distribution and returns its
        ///     credentials once. The caller's origin and the tenant are recorded as its owner.
        /// </summary>
        /// <param name="tenantId">The calling distribution's tenant the account is for; positive.</param>
        /// <param name="displayName">Human-readable name recorded on the registration.</param>
        /// <param name="resources">The audiences the account may request.</param>
        /// <param name="createdByClientId">The calling client, for audit.</param>
        /// <param name="cancellationToken">Aborts the operation.</param>
        /// <returns>The generated credentials.</returns>
        /// <exception cref="ProvisioningValidationException">
        ///     The tenant id is not positive, the caller has no distribution origin, or a resource is
        ///     not the caller's own audience.
        /// </exception>
        /// <exception cref="DistributionMovingException">
        ///     The caller's origin is not in use, because its distribution is being moved or
        ///     registered. No account is left behind.
        /// </exception>
        Task<ServiceAccountCredentials> CreateServiceAccountAsync(
            int tenantId,
            string displayName,
            IReadOnlyCollection<string> resources,
            string? createdByClientId,
            CancellationToken cancellationToken);

        /// <summary>
        ///     Reads a service account's metadata (never the secret). Ownership-scoped: an account
        ///     created by a different distribution, or for a different tenant of the caller's own, is
        ///     not found, exactly as an unknown id is not; the refusal is logged and audited.
        /// </summary>
        /// <param name="clientId">The service-account client id.</param>
        /// <param name="tenantId">
        ///     The tenant whose account is asked for. A distribution must name one. The control plane
        ///     may leave it null, which matches whatever tenant the account records, or none; a tenant
        ///     it does name must match.
        /// </param>
        /// <param name="caller">
        ///     The validated principal of the calling client. The named tenant's accounts of its own
        ///     distribution are visible; control-plane authority makes every account visible, which is
        ///     the only path to one whose owning distribution is gone or which records no tenant.
        ///     Taking the principal rather than a flag keeps that decision here, where the scope is
        ///     read from a token the server issued, instead of at a call site that could simply pass
        ///     true.
        /// </param>
        /// <param name="cancellationToken">Aborts the operation.</param>
        /// <returns>The details, or null when the caller may not see that service account.</returns>
        /// <exception cref="ProvisioningValidationException">A distribution named no tenant.</exception>
        /// <exception cref="DistributionMovingException">
        ///     The caller sees no such account, and its distribution is being moved or registered: the
        ///     account may be on its way, so this is not the answer of an unknown id.
        /// </exception>
        Task<ServiceAccountDetails?> GetServiceAccountAsync(
            string clientId, int? tenantId, ClaimsPrincipal caller, CancellationToken cancellationToken);

        /// <summary>
        ///     Deletes a service account (the lost-secret path is delete and recreate).
        ///     Ownership-scoped as the read is: a mismatched delete changes nothing, answers as an
        ///     unknown id does, and is logged and audited.
        /// </summary>
        /// <param name="clientId">The service-account client id.</param>
        /// <param name="tenantId">The tenant whose account is deleted (see the read overload).</param>
        /// <param name="caller">The validated principal of the calling client (see the read overload).</param>
        /// <param name="cancellationToken">Aborts the operation.</param>
        /// <returns>Whether such a service account was visible to the caller and was deleted.</returns>
        /// <exception cref="ProvisioningValidationException">A distribution named no tenant.</exception>
        /// <exception cref="DistributionMovingException">
        ///     The caller sees no such account, and its distribution is being moved or registered: the
        ///     account may be on its way, so this is not the answer of an unknown id.
        /// </exception>
        Task<bool> DeleteServiceAccountAsync(
            string clientId, int? tenantId, ClaimsPrincipal caller, CancellationToken cancellationToken);
    }
}
