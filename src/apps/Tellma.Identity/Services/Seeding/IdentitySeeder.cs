// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using OpenIddict.Abstractions;
using System.Collections.Immutable;
using System.Text.Json;
using Tellma.Identity.Data;
using Tellma.Identity.Options;
using Tellma.Identity.Services.Audit;
using Tellma.Identity.Services.Provisioning;

namespace Tellma.Identity.Services.Seeding
{
    /// <summary>
    ///     Idempotent startup seeding: the store check (with pending migrations applied first when
    ///     enabled), the fixed scope catalog with its platform audiences, the seeded platform
    ///     clients, the seeded distributions, and the bootstrap identities (dev admin in
    ///     Development; break-glass admin into an empty store).
    /// </summary>
    /// <param name="context">The identity store.</param>
    /// <param name="storeCheck">The store check that runs before anything is written.</param>
    /// <param name="converger">
    ///     The registration write path onboarding shares, which distribution entries, platform
    ///     clients and scopes all converge through, safe against instances starting together.
    /// </param>
    /// <param name="userManager">The Identity user manager.</param>
    /// <param name="applicationManager">
    ///     Reads the store's clients, to name disabled entries that still have one and service
    ///     accounts that record no tenant.
    /// </param>
    /// <param name="options">The engine options.</param>
    /// <param name="environment">The host environment (gates the dev admin).</param>
    /// <param name="auditLogger">Audit emission.</param>
    /// <param name="timeProvider">The clock.</param>
    /// <param name="logger">Progress logging.</param>
    public sealed class IdentitySeeder(
        TellmaIdentityDbContext context,
        IdentityStoreCheck storeCheck,
        ClientRegistrationConverger converger,
        UserManager<TellmaIdentityUser> userManager,
        IOpenIddictApplicationManager applicationManager,
        IOptions<TellmaIdentityOptions> options,
        IHostEnvironment environment,
        IAuditLogger auditLogger,
        TimeProvider timeProvider,
        ILogger<IdentitySeeder> logger)
    {
        /// <summary>Runs the full seed pass.</summary>
        /// <param name="cancellationToken">Aborts seeding.</param>
        /// <returns>A task that completes when seeding finishes.</returns>
        /// <exception cref="IdentityStoreCheckException">The store failed the check; nothing was written.</exception>
        public async Task SeedAsync(CancellationToken cancellationToken)
        {
            TellmaIdentityOptions engineOptions = options.Value;

            // The store check comes first, so a store in the wrong collation, or one that is
            // missing or behind, stops the host before any row is written (spec 0010 §A.11).
            await storeCheck.CheckAsync(cancellationToken);

            await EnsureScopesAsync(engineOptions, cancellationToken);

            // Platform clients first — the client list's and the interim agent clients — and
            // distributions after: a distribution grants its origin to the seeded clients that
            // call distribution APIs, so those must exist by then, in whatever order the
            // configuration lists the entries. A disabled entry is skipped, never deleted.
            TellmaIdentitySeedClientOptions[] enabled =
                [.. engineOptions.Seed.ListEntries().Select(static entry => entry.Client).Where(static client => client.Enabled)];
            foreach (TellmaIdentitySeedClientOptions client in enabled)
            {
                if (client.Kind != TellmaIdentitySeedClientKind.Distribution)
                {
                    await EnsureClientAsync(client, cancellationToken);
                }
            }

            foreach (TellmaIdentitySeedClientOptions client in enabled)
            {
                if (client.Kind == TellmaIdentitySeedClientKind.Distribution)
                {
                    await EnsureDistributionAsync(client, cancellationToken);
                }
            }

            await WarnOfDisabledClientsStillRegisteredAsync(engineOptions.Seed, cancellationToken);
            await WarnOfServiceAccountsWithoutTenantAsync(cancellationToken);

            await EnsureDevAdminAsync(engineOptions, cancellationToken);
            await EnsureDevUsersAsync(engineOptions, cancellationToken);
            await EnsureBootstrapAdminAsync(engineOptions, cancellationToken);
        }

        /// <summary>
        ///     Warns of every disabled entry whose client is still in the store. Disabling an entry
        ///     only stops seeding it — the seeder never deletes an application — so the client still
        ///     authenticates and, when it calls distribution APIs, still receives every new
        ///     distribution's origin, until an operator deletes it.
        /// </summary>
        private async Task WarnOfDisabledClientsStillRegisteredAsync(
            TellmaIdentitySeedOptions seed, CancellationToken cancellationToken)
        {
            foreach ((string path, TellmaIdentitySeedClientOptions client, _) in seed.ListEntries())
            {
                if (client.Enabled || string.IsNullOrWhiteSpace(client.ClientId))
                {
                    continue;
                }

                IEnumerable<string> clientIds = client.Kind == TellmaIdentitySeedClientKind.Distribution
                    ? [client.ClientId, client.ClientId + DistributionClientRegistration.ServiceClientIdSuffix]
                    : [client.ClientId];
                foreach (string clientId in clientIds)
                {
                    if (await applicationManager.FindByClientIdAsync(clientId, cancellationToken) is not null)
                    {
                        IdentitySeederLog.DisabledClientStillRegistered(logger, path, clientId);
                    }
                }
            }
        }

        /// <summary>
        ///     Warns of every service account that records no tenant. It was created before the
        ///     tenant was recorded, so no distribution can read or delete it any more, yet it still
        ///     authenticates; the operator finds it here, and deletes it through the control plane.
        /// </summary>
        private async Task WarnOfServiceAccountsWithoutTenantAsync(CancellationToken cancellationToken)
        {
            // Reading an application's own fields issues no query, so the store may stream the list.
            await foreach (object application in applicationManager.ListAsync(cancellationToken: cancellationToken))
            {
                ImmutableDictionary<string, JsonElement> properties =
                    await applicationManager.GetPropertiesAsync(application, cancellationToken);
                if (TellmaClientProperties.IsSet(properties, TellmaClientProperties.ServiceAccount)
                    && TellmaClientProperties.GetTenantId(properties) is null)
                {
                    IdentitySeederLog.ServiceAccountWithoutTenant(
                        logger,
                        await applicationManager.GetClientIdAsync(application, cancellationToken),
                        TellmaClientProperties.Get(properties, TellmaClientProperties.Origin));
                }
            }
        }

        /// <summary>Seeds the fixed scope catalog and its platform audiences.</summary>
        private async Task EnsureScopesAsync(TellmaIdentityOptions engineOptions, CancellationToken cancellationToken)
        {
            string issuerOrigin = engineOptions.Issuer!.GetLeftPart(UriPartial.Authority);

            // In in-proc mode the single distribution's API audience is its own origin and is
            // known at startup; in standalone mode per-distribution audiences arrive through
            // provisioning.
            string[] apiResources = engineOptions.Mode == TellmaIdentityDeploymentMode.InProc ? [issuerOrigin] : [];

            await EnsureScopeAsync(TellmaIdentityConstants.ApiScope, "Call a distribution API", apiResources, exact: false, cancellationToken);

            // The platform scopes' audiences are fixed URNs, never an origin, so in neither mode can
            // one equal a distribution's origin; they converge exactly, dropping a retired value.
            await EnsureScopeAsync(
                TellmaIdentityConstants.IdentityScope,
                "Call the identity server management API",
                [TellmaIdentityConstants.IdentityAudience],
                exact: true,
                cancellationToken);

            // The control-plane scope and its audience exist only in standalone mode, where the
            // operator surface lives; in-proc deployments never advertise or grant it.
            if (engineOptions.Mode != TellmaIdentityDeploymentMode.InProc)
            {
                await EnsureScopeAsync(
                    TellmaIdentityConstants.ControlPlaneScope,
                    "Call the control-plane admin surface",
                    [TellmaIdentityConstants.ControlPlaneAudience],
                    exact: true,
                    cancellationToken);
            }
        }

        /// <summary>
        ///     Creates a scope, or converges an existing one's resources: unioned (resources
        ///     appended at runtime, the per-distribution audiences, are preserved) or exact.
        /// </summary>
        private async Task EnsureScopeAsync(
            string name, string displayName, IReadOnlyList<string> resources, bool exact, CancellationToken cancellationToken)
        {
            await converger.ConvergeScopeAsync(name, displayName, resources, cancellationToken, exact);
        }

        /// <summary>Creates or refreshes one seeded platform client, keeping the audiences onboarding granted it.</summary>
        private async Task EnsureClientAsync(TellmaIdentitySeedClientOptions seed, CancellationToken cancellationToken)
        {
            if (await converger.ConvergeSeededClientAsync(seed, cancellationToken) == ClientConvergence.Created)
            {
                IdentitySeederLog.SeededClient(logger, seed.ClientId!);
            }
        }

        /// <summary>
        ///     Converges one distribution entry's two clients through onboarding's own steps, and
        ///     records an audit event when that changed anything.
        /// </summary>
        private async Task EnsureDistributionAsync(TellmaIdentitySeedClientOptions seed, CancellationToken cancellationToken)
        {
            DistributionClientRegistration registration = ClientDescriptorFactory.SeededDistribution(seed);
            DistributionConvergence convergence = await converger.ConvergeDistributionAsync(registration, cancellationToken);

            string origin = registration.Origin.GetLeftPart(UriPartial.Authority);
            if (!convergence.Changed)
            {
                IdentitySeederLog.DistributionUnchanged(logger, registration.Slug);
                return;
            }

            IdentitySeederLog.DistributionApplied(
                logger, registration.Slug, origin, convergence.Client, convergence.ServiceClient);

            // The outcome per client and per grant, never a secret: a rotation shows as an update
            // of the client whose secret changed.
            await auditLogger.LogAsync(
                new AuditEventEntry
                {
                    Action = AuditActions.DistributionSeedApplied,
                    ClientId = registration.Slug,
                    DetailsJson = JsonSerializer.Serialize(new
                    {
                        origin,
                        client = ConvergenceName(convergence.Client),
                        serviceClient = ConvergenceName(convergence.ServiceClient),
                        audienceAdded = convergence.AudienceAdded,
                        grantsAdded = convergence.GrantsAdded,
                        retiredOrigin = convergence.RetiredOrigin,
                    }),
                },
                cancellationToken);
        }

        /// <summary>The audit-detail spelling of a convergence outcome.</summary>
        private static string ConvergenceName(ClientConvergence convergence)
        {
            return convergence switch
            {
                ClientConvergence.Unchanged => "unchanged",
                ClientConvergence.Created => "created",
                ClientConvergence.Updated => "updated",
                _ => throw new ArgumentOutOfRangeException(nameof(convergence), convergence, null),
            };
        }

        /// <summary>Seeds the Development-only admin identity with its fixed subject.</summary>
        private async Task EnsureDevAdminAsync(TellmaIdentityOptions engineOptions, CancellationToken cancellationToken)
        {
            // Strictly Development: the seeded admin (and its sign-in-page enrollment affordance)
            // is the only way local authentication differs from a deployed instance.
            if (!engineOptions.Seed.DevAdmin.Enabled || !environment.IsDevelopment())
            {
                return;
            }

            string email = engineOptions.Seed.DevAdmin.Email;
            if (await userManager.FindByEmailAsync(email) is not null)
            {
                return;
            }

            TellmaIdentityUser user = new()
            {
                Id = engineOptions.Seed.DevAdmin.Subject,
                UserName = email,
                Email = email,
                EmailConfirmed = true,
                DisplayName = "Development Administrator",
                Locale = "en",
                LifecycleState = UserLifecycleState.Active,
                CreatedUtc = timeProvider.GetUtcNow(),
            };

            IdentityResult result = await userManager.CreateAsync(user);
            if (!result.Succeeded)
            {
                throw new InvalidOperationException(
                    "Failed to seed the development admin: " + string.Join("; ", result.Errors.Select(static e => e.Description)));
            }

            await auditLogger.LogAsync(
                new AuditEventEntry { Action = AuditActions.DevAdminSeeded, Subject = user.Id },
                cancellationToken);
        }

        /// <summary>
        ///     Seeds the Development-only user identities, each with its fixed subject: an account
        ///     whose email address the store already holds is left as it is, as the dev admin's is.
        /// </summary>
        private async Task EnsureDevUsersAsync(TellmaIdentityOptions engineOptions, CancellationToken cancellationToken)
        {
            // Strictly Development, like the dev admin: no deployed store ever holds these accounts.
            if (engineOptions.Seed.DevUsers.Count == 0 || !environment.IsDevelopment())
            {
                return;
            }

            foreach (TellmaIdentityDevUserOptions entry in engineOptions.Seed.DevUsers)
            {
                // The options validator requires both; a direct caller that skipped it fails here.
                string email = entry.Email ?? throw new InvalidOperationException("A development user seed entry has no email address.");
                string subject = entry.Subject ?? throw new InvalidOperationException($"The development user seed entry '{email}' has no subject.");
                if (await userManager.FindByEmailAsync(email) is not null)
                {
                    continue;
                }

                int at = email.LastIndexOf('@');
                TellmaIdentityUser user = new()
                {
                    Id = subject,
                    UserName = email,
                    Email = email,
                    EmailConfirmed = true,
                    DisplayName = string.IsNullOrWhiteSpace(entry.DisplayName) ? (at > 0 ? email[..at] : email) : entry.DisplayName,
                    Locale = "en",
                    LifecycleState = UserLifecycleState.Active,
                    CreatedUtc = timeProvider.GetUtcNow(),
                };

                IdentityResult result = await userManager.CreateAsync(user);
                if (!result.Succeeded)
                {
                    throw new InvalidOperationException(
                        $"Failed to seed the development user '{email}': " + string.Join("; ", result.Errors.Select(static e => e.Description)));
                }

                await auditLogger.LogAsync(
                    new AuditEventEntry { Action = AuditActions.DevUserSeeded, Subject = user.Id },
                    cancellationToken);
            }
        }

        /// <summary>Seeds the break-glass administrator into an empty user store.</summary>
        private async Task EnsureBootstrapAdminAsync(TellmaIdentityOptions engineOptions, CancellationToken cancellationToken)
        {
            string? email = engineOptions.Seed.Bootstrap.AdminEmail;
            if (string.IsNullOrWhiteSpace(email))
            {
                return;
            }

            // Only ever into an empty store: once anyone exists, administration happens through
            // the normal surfaces and the setup token is dead.
            if (await context.Users.AnyAsync(cancellationToken))
            {
                return;
            }

            TellmaIdentityUser user = new()
            {
                UserName = email,
                Email = email,
                EmailConfirmed = true,
                DisplayName = "Administrator",
                Locale = "en",
                LifecycleState = UserLifecycleState.Active,
                CreatedUtc = timeProvider.GetUtcNow(),
            };

            IdentityResult result = await userManager.CreateAsync(user);
            if (!result.Succeeded)
            {
                throw new InvalidOperationException(
                    "Failed to seed the break-glass administrator: " + string.Join("; ", result.Errors.Select(static e => e.Description)));
            }

            await auditLogger.LogAsync(
                new AuditEventEntry { Action = AuditActions.BootstrapAdminSeeded, Subject = user.Id },
                cancellationToken);
        }
    }

    /// <summary>Source-generated log messages for <see cref="IdentitySeeder" />.</summary>
    internal static partial class IdentitySeederLog
    {
        /// <summary>A platform client was seeded.</summary>
        /// <param name="logger">The logger.</param>
        /// <param name="clientId">The seeded client id.</param>
        [LoggerMessage(Level = LogLevel.Information, Message = "Seeded platform client {ClientId}.")]
        public static partial void SeededClient(ILogger logger, string clientId);

        /// <summary>A distribution entry changed the store.</summary>
        /// <param name="logger">The logger.</param>
        /// <param name="slug">The distribution slug.</param>
        /// <param name="origin">The distribution origin.</param>
        /// <param name="clientOutcome">The BFF client's outcome.</param>
        /// <param name="serviceClientOutcome">The backend client's outcome.</param>
        [LoggerMessage(
            Level = LogLevel.Information,
            Message = "Applied distribution seed {Slug} at {Origin}: client {ClientOutcome}, service client {ServiceClientOutcome}.")]
        public static partial void DistributionApplied(
            ILogger logger, string slug, string origin, ClientConvergence clientOutcome, ClientConvergence serviceClientOutcome);

        /// <summary>A disabled seed entry's client is still registered, and still works.</summary>
        /// <param name="logger">The logger.</param>
        /// <param name="path">The entry's configuration path.</param>
        /// <param name="clientId">The client still in the store.</param>
        [LoggerMessage(
            Level = LogLevel.Warning,
            Message = "Seed entry {Path} is disabled, but client {ClientId} is still registered: it still signs in and still receives every new distribution's origin. Delete the application from the identity store to retire it.")]
        public static partial void DisabledClientStillRegistered(ILogger logger, string path, string clientId);

        /// <summary>A service account records no tenant, so only the control plane can manage it.</summary>
        /// <param name="logger">The logger.</param>
        /// <param name="clientId">The service account's client id.</param>
        /// <param name="origin">The origin of the distribution that created it, when recorded.</param>
        [LoggerMessage(
            Level = LogLevel.Warning,
            Message = "Service account {ClientId} of {Origin} records no tenant: it still authenticates, but no distribution can read or delete it. Delete it with the control plane's token, and issue the tenant's credentials again if it is in use.")]
        public static partial void ServiceAccountWithoutTenant(ILogger logger, string? clientId, string? origin);

        /// <summary>A distribution entry was already converged.</summary>
        /// <param name="logger">The logger.</param>
        /// <param name="slug">The distribution slug.</param>
        [LoggerMessage(Level = LogLevel.Debug, Message = "Distribution seed {Slug} is already converged.")]
        public static partial void DistributionUnchanged(ILogger logger, string slug);
    }
}
