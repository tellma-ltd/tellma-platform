// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Options;
using System.Collections.Concurrent;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Data;

namespace Tellma.Core.Access
{
    // Spec 0011 §4.3 verifies membership before any permit partitioned by tenant is taken, so nothing
    // of the tenant's bounds this work: the gate does, by count and by time.
    /// <summary>
    ///     Bounds the round trips that only verify a caller's membership of a tenant: how many run
    ///     together against one tenant's database, and how long one may take with its wait. They run
    ///     before the tenant's own limits, for callers who may be nobody there, so these bounds are
    ///     apart from every limit the tenant's members share.
    /// </summary>
    /// <param name="options">The access options: the two bounds.</param>
    /// <param name="time">The clock the time bound runs on.</param>
    internal sealed class MembershipCheckGate(IOptions<AccessOptions> options, TimeProvider time)
    {
        /// <summary>The tenants' slots. One small entry per tenant the process served, so none is ever removed.</summary>
        private readonly ConcurrentDictionary<int, SemaphoreSlim> _slots = new();

        /// <summary>Runs one check within both bounds.</summary>
        /// <typeparam name="T">What the check returns.</typeparam>
        /// <param name="tenantId">The tenant whose database the check reads.</param>
        /// <param name="check">The check.</param>
        /// <param name="cancellationToken">Cancels the wait and the check.</param>
        /// <returns>What the check returned.</returns>
        /// <exception cref="DependencyUnavailableException">The check did not finish within its time, its wait for a slot included.</exception>
        public async Task<T> RunAsync<T>(int tenantId, Func<CancellationToken, Task<T>> check, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(check);

            // --- One clock over the wait and the round trip, so a caller's answer is bounded either way ---
            using CancellationTokenSource timer = new(options.Value.MembershipCheckTimeout, time);
            using var bounded = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, timer.Token);
            SemaphoreSlim slots = _slots.GetOrAdd(
                tenantId, static (_, count) => new SemaphoreSlim(count, count), options.Value.ConcurrentMembershipChecksPerTenant);
            try
            {
                await slots.WaitAsync(bounded.Token).ConfigureAwait(false);
                try
                {
                    return await check(bounded.Token).ConfigureAwait(false);
                }
                finally
                {
                    _ = slots.Release();
                }
            }
            catch (Exception failure) when (failure is not TenantNotFoundException
                && timer.IsCancellationRequested && !cancellationToken.IsCancellationRequested)
            {
                // The check's own time ran out; the caller did not leave. A verdict that arrived as it
                // did stands.
                throw DataAccessTranslation.Unavailable(new TimeoutException("The caller's membership could not be verified in time.", failure));
            }
        }
    }
}
