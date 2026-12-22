// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Options;
using Tellma.Identity.Options;

namespace Tellma.Identity.Infrastructure
{
    /// <summary>
    ///     Deletes the sign-in cookie an earlier in-proc engine issued for the host's whole origin. The
    ///     engine now issues it under another name, for its own path base alone, and never reads the old
    ///     one; without this a browser would go on sending the old one with every request to the host for
    ///     as long as it lasts, a sign-out included. Installed in in-proc mode only: a standalone
    ///     authority owns its whole origin, and its cookie keeps that name and reach.
    /// </summary>
    /// <param name="next">The next middleware.</param>
    /// <param name="options">The engine's options, for the path base.</param>
    internal sealed class RootSsoCookieCleanupMiddleware(RequestDelegate next, IOptions<TellmaIdentityOptions> options)
    {
        /// <summary>The path base the engine is mounted at.</summary>
        private readonly PathString _pathBase = options.Value.PathBase;

        /// <summary>The framework's cookie manager, which also deletes the parts of a split cookie.</summary>
        private readonly ChunkingCookieManager _cookies = new();

        /// <summary>Processes one request.</summary>
        /// <param name="context">The request context.</param>
        /// <returns>The pipeline task.</returns>
        public Task InvokeAsync(HttpContext context)
        {
            ArgumentNullException.ThrowIfNull(context);

            // --- On the engine's own responses, and only to a browser that still sends the old cookie ---
            if (context.Request.Path.StartsWithSegments(_pathBase, StringComparison.OrdinalIgnoreCase)
                && context.Request.Cookies.ContainsKey(TellmaIdentityConstants.SsoCookieName))
            {
                // A browser matches a cookie to delete by its name, domain and path, and refuses to
                // touch a Secure one from an answer that is not; the other attributes are as issued.
                _cookies.DeleteCookie(context, TellmaIdentityConstants.SsoCookieName, new CookieOptions
                {
                    Path = "/",
                    HttpOnly = true,
                    SameSite = SameSiteMode.Lax,
                    Secure = context.Request.IsHttps,
                });
            }

            return next(context);
        }
    }
}
