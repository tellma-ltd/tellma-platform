// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Http;
using Microsoft.Net.Http.Headers;
using Tellma.Identity.Infrastructure;

namespace Tellma.Identity.Tests.Infrastructure
{
    /// <summary>
    ///     The cookie reader an in-proc host gives the engine's sign-in: a cookie is seen under the
    ///     engine's path base alone, whole or split, and is written and deleted wherever asked.
    /// </summary>
    public sealed class PathBoundCookieManagerTests
    {
        private const string Name = "sign-in";

        private readonly PathBoundCookieManager _cookies = new("/id");

        [Theory]
        [InlineData("/id", true)]
        [InlineData("/id/", true)]
        [InlineData("/id/connect/authorize", true)]
        [InlineData("/ID/Identity/Account/Login", true)]
        [InlineData("/", false)]
        [InlineData("", false)]
        [InlineData("/idle", false)]
        [InlineData("/id-other/page", false)]
        [InlineData("/1/api/web/customers/query", false)]
        [InlineData("/1/id/connect/authorize", false)]
        [InlineData("//id/connect/authorize", false)]
        public void A_cookie_is_seen_under_the_path_base_alone(string path, bool seen)
        {
            Assert.Equal(seen ? "value" : null, _cookies.GetRequestCookie(Request(path, Name + "=value"), Name));
        }

        [Theory]
        [InlineData("/id/connect/authorize", "first-second")]
        [InlineData("/1/api/web/customers/query", null)]
        public void A_split_cookie_is_put_together_under_the_path_base_alone(string path, string? expected)
        {
            string cookies = $"{Name}=chunks-2; {Name}C1=first-; {Name}C2=second";
            Assert.Equal(expected, _cookies.GetRequestCookie(Request(path, cookies), Name));
        }

        [Fact]
        public void Of_two_cookies_of_one_name_the_last_sent_is_read()
        {
            // A browser sends the longer path's cookie first, so an older cookie of the whole origin
            // under the same name would hide the engine's own: the in-proc cookie has a name of its own.
            Assert.Equal("origin", _cookies.GetRequestCookie(Request("/id/connect/authorize", $"{Name}=engine; {Name}=origin"), Name));
        }

        [Fact]
        public void A_cookie_is_written_and_deleted_on_any_request()
        {
            HttpContext context = Request("/elsewhere", string.Empty);
            _cookies.AppendResponseCookie(context, Name, "value", new CookieOptions { Path = "/id" });
            Assert.Equal(Name + "=value; path=/id", context.Response.Headers[HeaderNames.SetCookie].ToString());

            _cookies.DeleteCookie(context, Name, new CookieOptions { Path = "/id" });
            Assert.Equal(Name + "=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/id", context.Response.Headers[HeaderNames.SetCookie].ToString());
        }

        /// <summary>A request for a path, carrying cookies.</summary>
        /// <param name="path">The path.</param>
        /// <param name="cookies">The <c>Cookie</c> header's value.</param>
        /// <returns>The request's context.</returns>
        private static DefaultHttpContext Request(string path, string cookies)
        {
            DefaultHttpContext context = new();
            context.Request.Path = path;
            context.Request.Headers.Cookie = cookies;
            return context;
        }
    }
}
