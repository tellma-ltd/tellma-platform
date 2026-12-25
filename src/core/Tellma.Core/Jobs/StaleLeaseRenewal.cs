// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Jobs;
using Tellma.Core.Abstractions.TableTypes;
using Tellma.Core.Data;
using Tellma.Core.Data.Batches;
using Tellma.Core.Tenancy;

namespace Tellma.Core.Jobs
{
    // Spec 0020 §5.2, over the exception of spec 0011 §3.4: while the registry's snapshot is stale
    // beyond its bound no scope opens and no connection is given out, so two statements alone reach the
    // tenant's database here, on a connection of their own to the last-known entry, in no tenant scope:
    // the renewal, and the completion that records that a job ended, both under the tokens the leases
    // already hold. What it cannot be handed (a claim, a poll, a handler's write, a notice) it cannot send.
    /// <summary>
    ///     Renews job leases this instance already holds, and records on them that a job ended, while the
    ///     tenant registry's snapshot is too stale to open a scope, for as long as the registry still
    ///     answers for lease renewals.
    /// </summary>
    /// <param name="tenants">The registry's last-known entries.</param>
    /// <param name="executor">Runs the batches.</param>
    /// <param name="scopes">Creates the service scope a batch's contributors are resolved in; no tenant is bound to it.</param>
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
            ArgumentNullException.ThrowIfNull(renewal);
            return await RunAsync(tenant, batch => renewal.SendAsync(batch, cancellationToken)).ConfigureAwait(false);
        }

        // The completion statement is fenced by the lease's token as the renewal is, and its whole
        // batch rolls back when a row is no longer leased under it. That makes a second send safe when
        // the first one's response was lost: it finds the rows as they were, or reads as a lost lease
        // because the first recorded them.
        /// <summary>Records on jobs of a held lease that they ended, on a connection of its own, and nothing else.</summary>
        /// <param name="lease">The lease the jobs are held under.</param>
        /// <param name="outcomes">The outcomes, one row per job, each of which ends its job.</param>
        /// <returns>True once recorded; false when the registry no longer answers for the lease, so nothing was sent.</returns>
        /// <exception cref="ArgumentException">An outcome would queue its job again.</exception>
        public async Task<bool> CompleteAsync(JobLease lease, IReadOnlyList<JobOutcomeList> outcomes)
        {
            ArgumentNullException.ThrowIfNull(lease);
            ArgumentNullException.ThrowIfNull(outcomes);
            if (outcomes.Any(static outcome => outcome.Status is not (JobStatus.Succeeded or JobStatus.Failed or JobStatus.Cancelled)))
            {
                throw new ArgumentException("Only an outcome that ends its job is recorded while the tenant registry is stale.", nameof(outcomes));
            }

            try
            {
                return await SendAsync().ConfigureAwait(false);
            }
            catch (DataAccessAmbiguousException)
            {
                return await SendAsync().ConfigureAwait(false);
            }

            async Task<bool> SendAsync()
            {
                return Renewable(lease.TenantId, [lease]) is (TenantInfo tenant, _)
                    && await RunAsync(
                        tenant,
                        async batch =>
                        {
                            _ = JobStatements.Complete(batch, lease.Token, outcomes);
                            _ = await batch.ExecuteAsync(CancellationToken.None).ConfigureAwait(false);
                            return true;
                        }).ConfigureAwait(false);
            }
        }

        /// <summary>Runs one batch against the tenant's database, on a connection of its own.</summary>
        /// <typeparam name="TResult">What the batch answers.</typeparam>
        /// <param name="tenant">The last-known entry.</param>
        /// <param name="send">Composes and sends the batch.</param>
        /// <returns>What the batch answered.</returns>
        private async Task<TResult> RunAsync<TResult>(TenantInfo tenant, Func<DataBatch, Task<TResult>> send)
        {
            ArgumentNullException.ThrowIfNull(tenant);
            await using AsyncServiceScope scope = scopes.CreateAsyncScope();
            SqlConnection connection = new(tenant.ConnectionString);

            // The handle owns the connection from here on, and opens it for its first round trip.
            await using TenantDatabaseHandle database = new(executor, scope.ServiceProvider, tenant.Id, connection, tenant.Location);
            return await send((DataBatch)database.CreateBatch(BatchPurpose.Maintenance)).ConfigureAwait(false);
        }
    }
}
