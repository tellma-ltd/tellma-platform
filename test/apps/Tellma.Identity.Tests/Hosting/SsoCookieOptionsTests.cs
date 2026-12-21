// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Tellma.Identity.Hosting;
using Tellma.Identity.Options;

namespace Tellma.Identity.Tests.Hosting
{
    /// <summary>
    ///     The sign-in cookie's name and reach in each hosting shape: a standalone authority's covers
    ///     its whole origin, and an in-proc one's covers its path base alone, under a name of its own.
    /// </summary>
    public sealed class SsoCookieOptionsTests
    {
        [Fact]
        public void A_standalone_authority_issues_its_cookie_for_its_whole_origin()
        {
            CookieAuthenticationOptions cookie = Compose(new TellmaIdentityOptions { Issuer = new Uri("https://identity.example.com") });

            Assert.Equal("tellma.identity.sso", cookie.Cookie.Name);
            Assert.Equal("/", cookie.Cookie.Build(new DefaultHttpContext()).Path);
            Assert.Equal("value", Read(cookie, "/connect/authorize"));
            Assert.Equal("value", Read(cookie, "/"));
        }

        [Fact]
        public void An_in_proc_authority_issues_and_reads_its_cookie_under_its_path_base_alone()
        {
            CookieAuthenticationOptions cookie = Compose(new TellmaIdentityOptions
            {
                Mode = TellmaIdentityDeploymentMode.InProc,
                PathBase = "/id",
                Issuer = new Uri("https://acme.example.com/id"),
            });

            Assert.Equal("tellma.identity.sso.inproc", cookie.Cookie.Name);
            CookieOptions built = cookie.Cookie.Build(new DefaultHttpContext());
            Assert.Equal("/id", built.Path);
            Assert.True(built.HttpOnly);
            Assert.True(built.Secure);
            Assert.Equal("value", Read(cookie, "/id/connect/authorize"));
            Assert.Null(Read(cookie, "/1/api/web/customers/query"));
        }

        /// <summary>The sign-in cookie's options as the engine composes them.</summary>
        /// <param name="options">The engine's options.</param>
        /// <returns>The cookie's options.</returns>
        private static CookieAuthenticationOptions Compose(TellmaIdentityOptions options)
        {
            ServiceCollection services = new();
            services.AddLogging();
            services.AddDataProtection();
            IdentityConfigurator.Configure(services, options);
            using ServiceProvider provider = services.BuildServiceProvider();
            return provider.GetRequiredService<IOptionsMonitor<CookieAuthenticationOptions>>().Get(IdentityConstants.ApplicationScheme);
        }

        /// <summary>Reads the sign-in cookie from a request that carries it.</summary>
        /// <param name="options">The cookie's options.</param>
        /// <param name="path">The request's path.</param>
        /// <returns>The value the scheme sees.</returns>
        private static string? Read(CookieAuthenticationOptions options, string path)
        {
            DefaultHttpContext context = new();
            context.Request.Path = path;
            context.Request.Headers.Cookie = options.Cookie.Name + "=value";
            return options.CookieManager.GetRequestCookie(context, options.Cookie.Name!);
        }
    }
}
