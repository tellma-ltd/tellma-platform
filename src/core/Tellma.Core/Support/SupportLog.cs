// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Logging;

namespace Tellma.Core.Support
{
    /// <summary>Source-generated log messages of the support requests, in the <c>Tellma.Core.Support</c> category.</summary>
    /// <remarks>
    ///     The events carry the tenant, the requests' numbers and the reading client, never a
    ///     message, a page's address or a diagnostic document.
    /// </remarks>
    internal static partial class SupportLog
    {
        /// <summary>The logger category of the support requests' events.</summary>
        public const string Category = "Tellma.Core.Support";

        /// <summary>A member's support request was stored.</summary>
        /// <param name="logger">The logger.</param>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="requestId">The stored request.</param>
        [LoggerMessage(
            EventName = "SupportRequestSubmitted",
            Level = LogLevel.Information,
            Message = "Support request {RequestId} was stored in tenant {TenantId}.")]
        public static partial void SupportRequestSubmitted(ILogger logger, int tenantId, int requestId);

        /// <summary>The provider's support team read support requests over the admin surface.</summary>
        /// <param name="logger">The logger.</param>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="requestIds">The requests read, comma-separated; empty for a page that held none.</param>
        /// <param name="clientId">The control plane's client that read them.</param>
        [LoggerMessage(
            EventName = "SupportRequestRead",
            Level = LogLevel.Information,
            Message = "Support requests [{RequestIds}] of tenant {TenantId} were read by the control-plane client {ClientId}.")]
        public static partial void SupportRequestRead(ILogger logger, int tenantId, string requestIds, string clientId);
    }
}
