// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.AspNetCore.Surfaces
{
    /// <summary>
    ///     One support request as the admin surface lists it for the provider's support team: the
    ///     row's columns but the diagnostic document, which its own route serves, with the sender's
    ///     name and address.
    /// </summary>
    /// <param name="Id">The request's number.</param>
    /// <param name="CreatedAt">When it was sent.</param>
    /// <param name="CreatedByName">The sender's name in the tenant's primary language.</param>
    /// <param name="CreatedByEmail">The sender's sign-in address; null for a user without one.</param>
    /// <param name="Message">What the sender wrote; null when they wrote nothing.</param>
    /// <param name="UiVersion">The version of the web client it was sent from.</param>
    /// <param name="ServerVersion">The distribution's version on the server that stored it.</param>
    /// <param name="RouteTemplate">The client route's template it was sent from; null for none.</param>
    /// <param name="PageUrl">The page's address as stored; null for none.</param>
    /// <param name="TraceIds">The trace ids of the requests the sender's tab recorded.</param>
    /// <param name="UserAgent">The browser's <c>User-Agent</c> as stored; null for none.</param>
    /// <param name="IncludesPageData">Whether the diagnostic document carries the data the page showed.</param>
    /// <param name="HasScreenshot">Whether the request carries a screenshot, which its own route serves.</param>
    /// <param name="DumpBytes">The stored diagnostic document's size, in the bytes the database stores it in.</param>
    /// <param name="ExpiresAt">When the request and its screenshot expire.</param>
    public sealed record AdminSupportRequest(
        int Id,
        DateTimeOffset CreatedAt,
        string CreatedByName,
        string? CreatedByEmail,
        string? Message,
        string UiVersion,
        string ServerVersion,
        string? RouteTemplate,
        string? PageUrl,
        IReadOnlyList<string> TraceIds,
        string? UserAgent,
        bool IncludesPageData,
        bool HasScreenshot,
        long DumpBytes,
        DateTimeOffset ExpiresAt);
}
