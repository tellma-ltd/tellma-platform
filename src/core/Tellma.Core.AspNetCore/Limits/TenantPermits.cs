// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Timeouts;
using Microsoft.Extensions.DependencyInjection;
using System.Threading.RateLimiting;
using Tellma.Core.Data;

namespace Tellma.Core.AspNetCore.Limits
{
    // Spec 0016 §5.1 and §8.2: the second of the limiter's two stages. The access guard calls it once
    // the caller is an active member of a tenant whose state serves the request, so a caller outside
    // the tenant never spends or holds one of its permits.

    /// <summary>
    ///     The permits a request holds of its tenant: the endpoint's route policy, the user's rate and
    ///     the tenant's concurrency. They are taken inside the access guard and released by the tenant
    ///     middleware when the request ends, however it ends.
    /// </summary>
    internal static class TenantPermits
    {
        /// <summary>The request item that holds the leases.</summary>
        private static readonly object LeaseKey = new();

        /// <summary>Takes the permits of a request's endpoint, waiting in a policy's queue when it has one.</summary>
        /// <param name="http">The request.</param>
        /// <param name="cancellationToken">Cancels the wait, which leaves the queue.</param>
        /// <returns>A task that completes when the permits are held.</returns>
        /// <exception cref="RateLimitedException">A policy refused the request; the permits taken before it are released.</exception>
        public static async Task TakeAsync(HttpContext http, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(http);
            RatePolicyRouter router = http.RequestServices.GetRequiredService<RatePolicyRouter>();

            // --- Taken at once, or after a wait that stops the request's clock ---
            ValueTask<RateLimitLease> taking = router.AcquireInTenantAsync(http, cancellationToken);
            RateLimitLease lease;
            if (taking.IsCompleted)
            {
                lease = await taking.ConfigureAwait(false);
            }
            else
            {
                var clock = http.Features.Get<IHttpRequestTimeoutFeature>() as RequestClock;
                clock?.DisableTimeout();
                lease = await taking.ConfigureAwait(false);
                if (clock is not null)
                {
                    // The restarted clock cancels through a token of its own, which the scope's data
                    // access must follow from here on.
                    clock.Restart();
                    http.RequestServices.GetRequiredService<DataCancellation>().Token = http.RequestAborted;
                }
            }

            if (!lease.IsAcquired)
            {
                using (lease)
                {
                    throw RateRejection.Refuse(http, lease);
                }
            }

            http.Items[LeaseKey] = lease;
        }

        /// <summary>Releases the permits a request holds; nothing when it holds none.</summary>
        /// <param name="http">The request.</param>
        public static void Release(HttpContext http)
        {
            ArgumentNullException.ThrowIfNull(http);
            if (http.Items.Remove(LeaseKey, out object? held))
            {
                ((RateLimitLease)held!).Dispose();
            }
        }
    }
}
