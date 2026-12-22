// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using System.Threading.RateLimiting;
using Tellma.Core.AspNetCore.Api;
using Tellma.Core.AspNetCore.Problems;
using Tellma.Core.AspNetCore.Routing;

namespace Tellma.Core.AspNetCore.Limits
{
    // Spec 0016 §8.2 and §7.5: every refusal is 429 rate-limited with Retry-After, counted on
    // tellma.api.requests.rejected{reason = rate_limited} with the lane on the report policy, logged
    // as §10.1's ApiRequestRejected(reason) with the policy and lane in its scope, and written by the
    // problem writer, so its body and headers are those of every other refusal. Ahead of the tenant
    // the refusal is written here, and reads the same for a tenant that does not exist and one the
    // caller is not a member of; inside it, a member's refusal is thrown to the problem mapping, or
    // to the agent tools' own.

    /// <summary>Answers a request a rate or concurrency policy refused.</summary>
    internal static class RateRejection
    {
        /// <summary>The log scope's member naming the policy that refused.</summary>
        public const string PolicyScopeKey = "RatePolicy";

        /// <summary>The log scope's member naming the report lane that refused, or <c>none</c>.</summary>
        public const string LaneScopeKey = "RateLane";

        /// <summary>Counts and logs a refusal inside the tenant, and builds the exception that carries it.</summary>
        /// <param name="context">The refused request.</param>
        /// <param name="lease">The lease that refused it.</param>
        /// <returns>The exception to throw.</returns>
        public static RateLimitedException Refuse(HttpContext context, RateLimitLease lease)
        {
            ArgumentNullException.ThrowIfNull(context);
            ArgumentNullException.ThrowIfNull(lease);
            Record(context, lease);
            var refusal = lease as RefusedLease;
            return new RateLimitedException(refusal?.Policy ?? "unknown", refusal?.Lane, RetryAfterOf(lease));
        }

        /// <summary>Writes the refusal: the problem, its <c>Retry-After</c>, the count and the log line.</summary>
        /// <param name="rejected">The refused request and the lease that refused it.</param>
        /// <returns>A task that completes when the refusal is written.</returns>
        public static ValueTask OnRejectedAsync(OnRejectedContext rejected)
        {
            ArgumentNullException.ThrowIfNull(rejected);
            Record(rejected.HttpContext, rejected.Lease);

            // --- The wait: a window's own, or a moment for a concurrency limit, which names none ---
            return new ValueTask(ProblemWriter.WriteAsync(
                rejected.HttpContext,
                ProblemMapper.Named(StatusCodes.Status429TooManyRequests, ProblemMapper.RateLimitedCode) with { RetryAfter = RetryAfterOf(rejected.Lease) }));
        }

        /// <summary>Counts and logs a refusal, wherever its answer is written.</summary>
        /// <param name="context">The refused request.</param>
        /// <param name="lease">The lease that refused it.</param>
        private static void Record(HttpContext context, RateLimitLease lease)
        {
            var refusal = lease as RefusedLease;

            // --- Counted by reason and lane; logged as every refusal before the endpoint is, the policy and lane in its scope ---
            IServiceProvider services = context.RequestServices;
            services.GetService<ApiMetrics>()?.RecordRejection(ApiMetrics.RateLimitedReason, refusal?.Lane);
            if (services.GetService<ILoggerFactory>()?.CreateLogger(ApiLog.Category) is ILogger logger)
            {
                Endpoint? endpoint = context.GetEndpoint();
                KeyValuePair<string, object?>[] scope =
                [
                    new(PolicyScopeKey, refusal?.Policy ?? "unknown"),
                    new(LaneScopeKey, refusal?.Lane ?? "none"),
                ];
                using (logger.BeginScope(scope))
                {
                    ApiLog.RequestRejected(
                        logger,
                        ApiMetrics.RateLimitedReason,
                        endpoint is RouteEndpoint route ? TellmaEndpointAudit.Describe(route) : endpoint?.DisplayName ?? "(unnamed endpoint)");
                }
            }
        }

        /// <summary>The wait a refusal names: its lease's, at least a second, else a second.</summary>
        /// <param name="lease">The failed lease.</param>
        /// <returns>The wait.</returns>
        internal static TimeSpan RetryAfterOf(RateLimitLease lease)
        {
            ArgumentNullException.ThrowIfNull(lease);
            return lease.TryGetMetadata(MetadataName.RetryAfter, out TimeSpan wait) && wait > ProblemMapper.DefaultRetryAfter
                ? wait
                : ProblemMapper.DefaultRetryAfter;
        }
    }
}
