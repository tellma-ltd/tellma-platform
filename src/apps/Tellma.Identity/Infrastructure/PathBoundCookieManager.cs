// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Http;

namespace Tellma.Identity.Infrastructure
{
    /// <summary>
    ///     Reads a cookie on requests under one path alone; on any other request the browser is taken
    ///     to have sent none. Writes and deletes are the framework's own.
    ///     <para>
    ///         An in-proc host authenticates the engine's sign-in scheme on every request, because
    ///         ASP.NET Core Identity makes it the default one. The cookie's own path keeps an honest
    ///         browser from sending it outside the engine, but a path is only a request to the browser:
    ///         this keeps a cookie that arrives anyway from being unprotected and checked against the
    ///         identity store by a request that is not the engine's.
    ///     </para>
    /// </summary>
    /// <param name="pathBase">The path the cookie is read under, itself included.</param>
    internal sealed class PathBoundCookieManager(PathString pathBase) : ICookieManager
    {
        /// <summary>The framework's manager, which splits a long value over several cookies.</summary>
        private readonly ChunkingCookieManager _cookies = new();

        /// <inheritdoc />
        public string? GetRequestCookie(HttpContext context, string key)
        {
            ArgumentNullException.ThrowIfNull(context);
            return context.Request.Path.StartsWithSegments(pathBase, StringComparison.OrdinalIgnoreCase)
                ? _cookies.GetRequestCookie(context, key)
                : null;
        }

        /// <inheritdoc />
        public void AppendResponseCookie(HttpContext context, string key, string? value, CookieOptions options)
        {
            _cookies.AppendResponseCookie(context, key, value, options);
        }

        /// <inheritdoc />
        public void DeleteCookie(HttpContext context, string key, CookieOptions options)
        {
            _cookies.DeleteCookie(context, key, options);
        }
    }
}
