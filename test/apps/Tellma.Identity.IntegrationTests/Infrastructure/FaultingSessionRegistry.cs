// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Tellma.Identity.Data.Entities;
using Tellma.Identity.Services.Sessions;

namespace Tellma.Identity.IntegrationTests.Infrastructure
{
    /// <summary>
    ///     The faults a test arms on the session registry: on its active-session check, per request,
    ///     each a predicate over the request that runs the check, and on its activity mark. An
    ///     unarmed fault never fires.
    /// </summary>
    public sealed class SessionRegistryFaults
    {
        /// <summary>Requests whose check fails, as a store that cannot answer does.</summary>
        public Func<HttpContext, bool>? FailCheck { get; set; }

        /// <summary>
        ///     Requests whose session ends right after their check answered "active", as a sign-out
        ///     on another device that lands between the check and the rest of the request.
        /// </summary>
        public Func<HttpContext, bool>? EndAfterCheck { get; set; }

        /// <summary>Whether every activity mark fails, as a store that cannot take the write does.</summary>
        public bool FailTouch { get; set; }

        /// <summary>How many active-session checks ran, faulted or not.</summary>
        public int Checks => _checks;

        /// <summary>The count behind <see cref="Checks" />.</summary>
        private int _checks;

        /// <summary>Counts one check.</summary>
        internal void CountCheck()
        {
            Interlocked.Increment(ref _checks);
        }

        /// <summary>Replaces the host's session registry with one that applies these faults.</summary>
        /// <param name="services">The host's services.</param>
        public void Install(IServiceCollection services)
        {
            ArgumentNullException.ThrowIfNull(services);
            services.AddScoped<SqlSessionRegistry>();
            services.RemoveAll<ISessionRegistry>();
            services.AddScoped<ISessionRegistry>(provider => new FaultingSessionRegistry(
                provider.GetRequiredService<SqlSessionRegistry>(),
                this,
                provider.GetRequiredService<IHttpContextAccessor>()));
        }
    }

    /// <summary>
    ///     The SQL session registry with test faults on its active-session check and its activity
    ///     mark; every other member passes through unchanged.
    /// </summary>
    /// <param name="inner">The real registry.</param>
    /// <param name="faults">The armed faults.</param>
    /// <param name="httpContextAccessor">The request running the check.</param>
    internal sealed class FaultingSessionRegistry(
        SqlSessionRegistry inner, SessionRegistryFaults faults, IHttpContextAccessor httpContextAccessor) : ISessionRegistry
    {
        /// <inheritdoc />
        public async Task<bool> IsActiveAsync(string sid, CancellationToken cancellationToken)
        {
            faults.CountCheck();
            HttpContext? request = httpContextAccessor.HttpContext;
            if (request is not null && faults.FailCheck?.Invoke(request) == true)
            {
                throw new InvalidOperationException("The session store is unavailable (test fault).");
            }

            bool active = await inner.IsActiveAsync(sid, cancellationToken);
            if (active && request is not null && faults.EndAfterCheck?.Invoke(request) == true)
            {
                _ = await inner.TerminateAsync(sid, cancellationToken);
            }

            return active;
        }

        /// <inheritdoc />
        public Task<bool> UpsertSessionAsync(string sid, string userId, string? userAgent, string? ipAddress, CancellationToken cancellationToken)
        {
            return inner.UpsertSessionAsync(sid, userId, userAgent, ipAddress, cancellationToken);
        }

        /// <inheritdoc />
        public Task<bool> RegisterClientAsync(string sid, string clientId, string? authorizationId, CancellationToken cancellationToken)
        {
            return inner.RegisterClientAsync(sid, clientId, authorizationId, cancellationToken);
        }

        /// <inheritdoc />
        public Task<IReadOnlyList<IdentitySessionClient>> TerminateAsync(string sid, CancellationToken cancellationToken)
        {
            return inner.TerminateAsync(sid, cancellationToken);
        }

        /// <inheritdoc />
        public Task<IReadOnlyList<IdentitySessionClient>> TerminateAllAsync(string userId, CancellationToken cancellationToken)
        {
            return inner.TerminateAllAsync(userId, cancellationToken);
        }

        /// <inheritdoc />
        public Task<IReadOnlyList<IdentitySession>> GetActiveSessionsAsync(string userId, CancellationToken cancellationToken)
        {
            return inner.GetActiveSessionsAsync(userId, cancellationToken);
        }

        /// <inheritdoc />
        public Task MarkNotifiedAsync(string sid, string clientId, CancellationToken cancellationToken)
        {
            return inner.MarkNotifiedAsync(sid, clientId, cancellationToken);
        }

        /// <inheritdoc />
        public Task TouchAsync(string sid, CancellationToken cancellationToken)
        {
            return faults.FailTouch
                ? Task.FromException(new InvalidOperationException("The session store is unavailable (test fault)."))
                : inner.TouchAsync(sid, cancellationToken);
        }

        /// <inheritdoc />
        public Task<SessionPruneResult> PruneAsync(DateTimeOffset idleSince, DateTimeOffset terminatedSince, CancellationToken cancellationToken)
        {
            return inner.PruneAsync(idleSince, terminatedSince, cancellationToken);
        }
    }
}
