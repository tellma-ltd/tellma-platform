// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Data.Batches;
using Tellma.Core.Tenancy;

namespace Tellma.Core.Jobs
{
    // Spec 0020 §5.2, over the exception of spec 0011 §3.4: while the registry's snapshot is stale
    // beyond its bound no scope opens and no connection is given out, so the renewal alone reaches the
    // tenant's database here, on a connection of its own to the last-known entry, in no tenant scope.
    // It sends the renewal statement and nothing else, under the tokens the leases already hold; what
    // it cannot be handed (a claim, a poll, a completion) it cannot send.
    /// <summary>
    ///     Renews job leases this instance already holds while the tenant registry's snapshot is too
    ///     stale to open a scope, for as long as the registry still answers for lease renewals.
    /// </summary>
    /// <param name="tenants">The registry's last-known entries.</param>
    /// <param name="executor">Runs the renewal's batch.</param>
    /// <param name="scopes">Creates the service scope the batch's contributors are resolved in; no tenant is bound to it.</param>
    internal sealed class StaleLeaseRenewal(ILeaseRenewalTenants tenants, DataExecutor executor, IServiceScopeFactory scopes)
    {
        /// <summary>
        ///     Whether this instance wrote the tenant's state or location and has not reloaded it since:
        ///     no lease of it may be renewed, in a scope or here.
        /// </summary>
        /// <param name="tenantId">The tenant.</param>
        /// <returns>True while it is withheld.</returns>
        public bool IsWithheld(int tenantId)
        {
            return tenants.IsWithheld(tenantId);
        }

        /// <summary>
        ///     The leases that may still be renewed, with the last-known entry to renew them at. A lease
        ///     claimed in another location than the entry's, or in one its claim could not tell, is left
        ///     out and lapses.
        /// </summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="leases">The tenant's leases to renew.</param>
        /// <returns>The entry and its leases, at least one; null when none may be renewed.</returns>
        public (TenantInfo Tenant, IReadOnlyList<JobLease> Leases)? Renewable(int tenantId, IReadOnlyList<JobLease> leases)
        {
            ArgumentNullException.ThrowIfNull(leases);

            // One entry has one location, so at most one group of leases is answered.
            foreach (IGrouping<TenantLocation?, JobLease> claimed in leases.GroupBy(static lease => lease.Location))
            {
                if (claimed.Key is TenantLocation location && tenants.FindForLeaseRenewal(tenantId, location) is TenantInfo tenant)
                {
                    return (tenant, [.. claimed]);
                }
            }

            return null;
        }

        /// <summary>Sends one renewal to the tenant's database, on a connection of its own.</summary>
        /// <param name="tenant">The last-known entry, as <see cref="Renewable" /> answered it.</param>
        /// <param name="renewal">What the renewal carries.</param>
        /// <param name="cancellationToken">Cancels the round trip.</param>
        /// <returns>The rows whose lease the renewal extended.</returns>
        public async Task<IReadOnlyList<RenewedJob>> SendAsync(TenantInfo tenant, JobRenewalRows renewal, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(tenant);
            ArgumentNullException.ThrowIfNull(renewal);
            await using AsyncServiceScope scope = scopes.CreateAsyncScope();
            SqlConnection connection = new(tenant.ConnectionString);

            // The handle owns the connection from here on, and opens it for its first round trip.
            await using TenantDatabaseHandle database = new(executor, scope.ServiceProvider, tenant.Id, connection, tenant.Location);
            var batch = (DataBatch)database.CreateBatch(BatchPurpose.Maintenance);
            return await renewal.SendAsync(batch, cancellationToken).ConfigureAwait(false);
        }
    }
}
