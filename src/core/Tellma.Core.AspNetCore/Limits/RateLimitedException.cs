// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.AspNetCore.Limits
{
    /// <summary>
    ///     A rate or concurrency policy refused a member's request, or an agent's tool call, once the
    ///     tenant was known to serve it. Maps to 429 with the problem code <c>rate-limited</c> and a
    ///     <c>Retry-After</c> header, as a refusal ahead of the tenant is answered.
    /// </summary>
    /// <param name="policy">The policy that refused.</param>
    /// <param name="lane">The report lane that refused, as its tag value; null off the report policy.</param>
    /// <param name="retryAfter">How long the caller should wait before trying again.</param>
    internal sealed class RateLimitedException(string policy, string? lane, TimeSpan retryAfter)
        : Exception($"The rate policy '{policy}' refused the request.")
    {
        /// <summary>The policy that refused.</summary>
        public string Policy { get; } = policy;

        /// <summary>The report lane that refused, as its tag value; null off the report policy.</summary>
        public string? Lane { get; } = lane;

        /// <summary>How long the caller should wait before trying again.</summary>
        public TimeSpan RetryAfter { get; } = retryAfter;
    }
}
