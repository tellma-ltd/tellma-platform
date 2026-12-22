// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Timeouts;
using Microsoft.Extensions.DependencyInjection;
using System.Threading.RateLimiting;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Data;

namespace Tellma.Core.AspNetCore.Limits
{
    // Spec 0016 §5.1 and §8.2: the second of the limiter's two stages. The access guard calls it once
    // the caller is an active member of a tenant whose state serves the request, so a caller outside
    // the tenant never spends or holds one of its permits. An agent's tool call takes a second chain
    // once the server knows what it runs.

    /// <summary>
    ///     The permits a request holds of its tenant: the endpoint's route policy, the user's rate and
    ///     the tenant's concurrency. They are taken inside the access guard and released by the tenant
    ///     middleware when the request ends, however it ends.
    /// </summary>
    internal static class TenantPermits
    {
        /// <summary>The request item that holds the leases, a <see cref="HeldPermits" />.</summary>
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

            HeldBy(http).Add(lease);
        }

        /// <summary>
        ///     Takes the permits an agent's tool call owes for its work, beside the one its endpoint
        ///     took: those of the action the tool runs, the user's and the tenant's. They are held until
        ///     the call's answer is written, as the endpoint's are.
        /// </summary>
        /// <remarks>
        ///     A wait in a policy's queue counts towards the call's own timeout, which bounds the whole
        ///     call: a call the timeout ends while it waits leaves the queue.
        /// </remarks>
        /// <param name="http">The request the call came in.</param>
        /// <param name="action">The policies the action the tool runs declares; empty for a tool that runs none.</param>
        /// <param name="cancellationToken">Cancels the wait, which leaves the queue.</param>
        /// <returns>A task that completes when the permits are held.</returns>
        /// <exception cref="RateLimitedException">A policy refused the call; the permits taken before it are released.</exception>
        public static async Task TakeForToolCallAsync(HttpContext http, IReadOnlyList<IRatePolicyMetadata> action, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(http);

            // The request's own holder, found before the wait: the call runs on the server's task, and
            // the request may be over when the wait ends.
            HeldPermits held = HeldBy(http);
            RateLimitLease lease = await http.RequestServices.GetRequiredService<RatePolicyRouter>()
                .AcquireForToolCallAsync(http, action, cancellationToken)
                .ConfigureAwait(false);
            if (!lease.IsAcquired)
            {
                using (lease)
                {
                    throw RateRejection.Refuse(http, lease);
                }
            }

            held.Add(lease);
        }

        /// <summary>
        ///     Releases the permits a request holds, at its end. A permit granted to it later, to work
        ///     it left behind, is released at once.
        /// </summary>
        /// <param name="http">The request.</param>
        public static void Release(HttpContext http)
        {
            ArgumentNullException.ThrowIfNull(http);

            // The released holder stays, or is left where there was none: a tool call that outlives its
            // request finds it, and not a new one that nothing would ever release.
            HeldBy(http).Dispose();
        }

        /// <summary>The leases a request holds, empty at first.</summary>
        /// <param name="http">The request.</param>
        /// <returns>The holder, which the request's end disposes.</returns>
        private static HeldPermits HeldBy(HttpContext http)
        {
            if (http.Items.TryGetValue(LeaseKey, out object? held))
            {
                return (HeldPermits)held!;
            }

            HeldPermits created = new();
            http.Items[LeaseKey] = created;
            return created;
        }

        /// <summary>The leases one request holds, released together at its end.</summary>
        private sealed class HeldPermits : IDisposable
        {
            private readonly Lock _gate = new();
            private readonly List<RateLimitLease> _leases = [];
            private bool _released;

            /// <summary>Holds one more lease, or releases it at once when the request is over.</summary>
            /// <param name="lease">The lease.</param>
            /// <exception cref="OperationCanceledException">The request ended while the lease was being taken.</exception>
            public void Add(RateLimitLease lease)
            {
                lock (_gate)
                {
                    if (!_released)
                    {
                        _leases.Add(lease);
                        return;
                    }
                }

                lease.Dispose();
                throw new OperationCanceledException("The request ended before its permits were held.");
            }

            /// <summary>Releases every lease, the last taken first.</summary>
            public void Dispose()
            {
                lock (_gate)
                {
                    _released = true;
                    for (int i = _leases.Count - 1; i >= 0; i--)
                    {
                        _leases[i].Dispose();
                    }

                    _leases.Clear();
                }
            }
        }
    }
}
