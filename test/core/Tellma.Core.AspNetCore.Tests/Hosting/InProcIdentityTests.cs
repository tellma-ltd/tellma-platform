// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using System.Collections.Concurrent;
using System.Net;
using System.Reflection;
using System.Security.Claims;
using System.Text.RegularExpressions;
using Tellma.Core.Abstractions.Email;
using Tellma.Core.AspNetCore.Hosting;
using Tellma.Core.Email;
using Tellma.Core.Testing.Email;
using Tellma.Identity;
using Tellma.Identity.Data;
using Tellma.Identity.Data.Entities;
using Tellma.Identity.Services.Audit;
using Tellma.Identity.Services.BackchannelLogout;
using Tellma.Identity.Services.Email;
using Tellma.Identity.Services.Sessions;
using Tellma.Testing.WebHost;

namespace Tellma.Core.AspNetCore.Tests.Hosting
{
    /// <summary>
    ///     The in-proc identity mode against the real engine: its protocol endpoints and pages are
    ///     reachable under its path base without a session cookie, the platform's CSRF control leaves
    ///     its forms to the engine's own antiforgery, its own sign-in and the platform's session never
    ///     stand in for each other, its sign-in cookie is read and its session store asked under its
    ///     path base alone, and its mail goes through the platform's email pipeline live, outside any
    ///     tenant.
    /// </summary>
    public sealed partial class InProcIdentityTests(InProcIdentityTests.Host fixture) : IClassFixture<InProcIdentityTests.Host>
    {
        [Fact]
        public async Task The_authorize_endpoint_reaches_the_engine_without_a_session()
        {
            using HttpResponseMessage response = await fixture.Client.GetAsync(new Uri("/id/connect/authorize", UriKind.Relative), TestContext.Current.CancellationToken);

            // The engine's own refusal of a request that names no client (invalid_client), not the
            // platform's session challenge, which answers a problem document.
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
            Assert.NotEqual("application/problem+json", response.Content.Headers.ContentType?.MediaType);
            Assert.Contains("frame-ancestors 'none'", response.Headers.GetValues("Content-Security-Policy").Single(), StringComparison.Ordinal);
        }

        [Fact]
        public async Task The_token_endpoint_answers_the_protocol_s_own_error_to_a_form_from_no_browser()
        {
            using FormUrlEncodedContent content = new([new KeyValuePair<string, string>("grant_type", "urn:tellma:unknown")]);
            using HttpResponseMessage response = await fixture.Client.PostAsync(new Uri("/id/connect/token", UriKind.Relative), content, TestContext.Current.CancellationToken);

            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            string body = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
            Assert.Contains("\"error\"", body, StringComparison.Ordinal);
        }

        [Fact]
        public async Task The_discovery_document_names_the_issuer_under_the_path_base()
        {
            using HttpResponseMessage response = await fixture.Client.GetAsync(new Uri("/id/.well-known/openid-configuration", UriKind.Relative), TestContext.Current.CancellationToken);

            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            string body = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
            Assert.Contains($"\"issuer\": \"{TellmaTestHost.PublicOrigin}/id\"", body.Replace("\":\"", "\": \"", StringComparison.Ordinal), StringComparison.Ordinal);
        }

        [Fact]
        public async Task An_engine_page_is_served_without_a_session()
        {
            using HttpResponseMessage response = await fixture.Client.GetAsync(new Uri("/id/Identity/Account/Login", UriKind.Relative), TestContext.Current.CancellationToken);

            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        }

        [Fact]
        public async Task An_engine_form_post_is_left_to_the_engine_s_antiforgery()
        {
            // A browser form: same-origin provenance, no Tellma-Client header, a form body.
            using HttpRequestMessage request = new(HttpMethod.Post, "/id/Identity/Account/Login")
            {
                Content = new FormUrlEncodedContent([new KeyValuePair<string, string>("Input.Email", "jane@example.com")]),
            };
            request.Headers.Add("Sec-Fetch-Site", "same-origin");
            request.Headers.Add("Origin", TellmaTestHost.PublicOrigin);

            using HttpResponseMessage response = await fixture.Client.SendAsync(request, TestContext.Current.CancellationToken);

            // The engine's antiforgery refuses the form without its token; the platform's CSRF
            // control, which would answer 403 or 415, never sees it.
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        }

        [Fact]
        public void A_missing_engine_and_an_engine_of_another_release_are_told_apart()
        {
            (Type? absentType, MethodInfo? absent) = InProcIdentity.EntryPoint("Tellma.Identity.Hosting.Absent", "AddTellmaIdentity", typeof(IServiceCollection), typeof(IConfiguration));
            Assert.Null(absentType);
            Assert.Null(absent);

            (Type? type, MethodInfo? mismatched) = InProcIdentity.EntryPoint("Tellma.Identity.Hosting.TellmaIdentityServiceCollectionExtensions", "AddTellmaIdentity", typeof(IServiceCollection), typeof(string));
            Assert.NotNull(type);
            Assert.Null(mismatched);
        }

        // ------------------------------------------------------------------------------------------
        // The engine's own sign-in and the platform's session
        // ------------------------------------------------------------------------------------------

        [Fact]
        public async Task An_engine_page_that_requires_a_sign_in_challenges_with_the_engine_s_own_scheme()
        {
            using HttpResponseMessage response = await fixture.Client.GetAsync(new Uri("/id/Identity/Manage/Index", UriKind.Relative), TestContext.Current.CancellationToken);

            // The engine's sign-in page, not the platform's 401 problem.
            Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
            Assert.Contains("/id/Identity/Account/Login", response.Headers.Location!.ToString(), StringComparison.Ordinal);
        }

        [Fact]
        public async Task A_platform_session_does_not_sign_its_user_in_to_the_engine()
        {
            using HttpRequestMessage request = new(HttpMethod.Get, "/id/Identity/Manage/Index");
            request.Headers.Add("Cookie", fixture.Test.Cookie());

            using HttpResponseMessage response = await fixture.Client.SendAsync(request, TestContext.Current.CancellationToken);

            Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
            Assert.Contains("/id/Identity/Account/Login", response.Headers.Location!.ToString(), StringComparison.Ordinal);
        }

        [Fact]
        public async Task A_form_post_to_an_engine_page_that_requires_a_sign_in_answers_the_engine_s_challenge_not_the_platform_s_refusal()
        {
            // A browser form carrying the platform's session: no Tellma-Client header, a form body.
            using HttpRequestMessage request = new(HttpMethod.Post, "/id/Identity/Manage/Index")
            {
                Content = new FormUrlEncodedContent([new KeyValuePair<string, string>("Input.DisplayName", "Jane")]),
            };
            request.Headers.Add("Cookie", fixture.Test.Cookie());
            request.Headers.Add("Sec-Fetch-Site", "same-origin");
            request.Headers.Add("Origin", "https://localhost");

            using HttpResponseMessage response = await fixture.Client.SendAsync(request, TestContext.Current.CancellationToken);

            Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
            Assert.Contains("/id/Identity/Account/Login", response.Headers.Location!.ToString(), StringComparison.Ordinal);
        }

        [Fact]
        public async Task An_engine_sign_in_alone_does_not_authenticate_the_platform_s_session_surfaces()
        {
            // --- A sign-in cookie the engine itself accepts ---
            string cookie = fixture.EngineCookie("sid-1", new Claim(ClaimTypes.NameIdentifier, "sub-1"), new Claim("sub", "sub-1"));
            await using (AsyncServiceScope scope = fixture.Test.Services.CreateAsyncScope())
            {
                DefaultHttpContext probe = new() { RequestServices = scope.ServiceProvider };
                probe.Request.Path = "/id/Identity/Account/Login";
                probe.Request.Headers.Cookie = cookie;
                AuthenticateResult accepted = await probe.AuthenticateAsync(IdentityConstants.ApplicationScheme);
                Assert.True(accepted.Succeeded);
            }

            // --- It is not a session of the platform's ---
            using HttpRequestMessage request = TellmaTestHost.SpaRequest(HttpMethod.Get, "/bff/user", cookie);
            using HttpResponseMessage response = await fixture.Client.SendAsync(request, TestContext.Current.CancellationToken);

            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        }

        [Fact]
        public async Task The_engine_s_sign_out_page_ends_the_engine_s_session_when_a_platform_session_is_also_present()
        {
            // --- The engine's sign-in and the platform's session, both held by one browser ---
            string cookies = fixture.EngineCookie("sid-2", new Claim(ClaimTypes.NameIdentifier, "sub-2"))
                + "; " + fixture.Test.Cookie();

            using HttpResponseMessage response = await SignOutAsync(cookies);

            // The page saw the engine's user, not the platform's session, so that session ended
            // and the engine's distributions are told.
            Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
            Assert.Contains(("sid-2", "sub-2"), fixture.Logouts.Terminated);
        }

        // ------------------------------------------------------------------------------------------
        // The reach of the engine's sign-in cookie
        // ------------------------------------------------------------------------------------------

        [Theory]
        [InlineData("GET", "/1/api/web/probe", HttpStatusCode.OK)]
        [InlineData("POST", "/1/api/web/probe", HttpStatusCode.OK)]
        [InlineData("GET", "/1/blobs/probe/image/7", HttpStatusCode.OK)]
        [InlineData("POST", "/1/hub/negotiate", HttpStatusCode.OK)]
        [InlineData("GET", "/bff/user", HttpStatusCode.OK)]
        [InlineData("GET", "/api/distribution-info", HttpStatusCode.OK)]
        [InlineData("GET", "/health/live", HttpStatusCode.OK)]
        [InlineData("GET", "/idle", null)]
        public async Task A_request_outside_the_engine_never_reads_its_sessions_whatever_sign_in_cookies_arrive(string method, string path, HttpStatusCode? expected)
        {
            // --- The platform's session, the engine's cookie as a hostile or broken client may send it anywhere, and one an earlier engine issued for the whole origin ---
            // Both of the engine's are old enough for the security stamp's check too, which reads the
            // user from a database this host does not have.
            DateTimeOffset issued = fixture.Test.Time.GetUtcNow().AddMinutes(-30);
            string cookies = string.Join(
                "; ",
                fixture.EngineCookie("sid-api", issued, new Claim(ClaimTypes.NameIdentifier, "sub-1")),
                fixture.RootEngineCookie("sid-api-root", issued, new Claim(ClaimTypes.NameIdentifier, "sub-1")),
                fixture.Test.Cookie());
            int calls = fixture.Sessions.Calls;

            using HttpRequestMessage request = TellmaTestHost.SpaRequest(new HttpMethod(method), path, cookies, method == "POST" ? "{}" : null);
            using HttpResponseMessage response = await fixture.Client.SendAsync(request, TestContext.Current.CancellationToken);

            // --- Answered as without them, with no call to the engine's session store and no change to its cookies ---
            if (expected is { } status)
            {
                Assert.Equal(status, response.StatusCode);
            }

            Assert.True((int)response.StatusCode < 500, $"{method} {path} answered {(int)response.StatusCode}.");
            Assert.Equal(calls, fixture.Sessions.Calls);
            Assert.DoesNotContain(SetCookies(response), static header => header.StartsWith(TellmaIdentityConstants.SsoCookieName, StringComparison.Ordinal));
        }

        [Fact]
        public async Task A_bearer_request_that_carries_the_engine_s_cookies_never_reads_its_sessions()
        {
            string cookies = fixture.EngineCookie("sid-bearer", new Claim(ClaimTypes.NameIdentifier, "sub-1"))
                + "; " + fixture.RootEngineCookie("sid-bearer-root", null, new Claim(ClaimTypes.NameIdentifier, "sub-1"));
            int calls = fixture.Sessions.Calls;

            using HttpRequestMessage request = TellmaTestHost.BearerRequest(HttpMethod.Get, "/1/api/v1/probe", TellmaTestHost.UserToken());
            request.Headers.Add("Cookie", cookies);
            using HttpResponseMessage response = await fixture.Client.SendAsync(request, TestContext.Current.CancellationToken);

            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal(calls, fixture.Sessions.Calls);
        }

        [Theory]
        [InlineData("/id/Identity/Account/Logout")]
        [InlineData("/ID/Identity/Account/Logout")]
        public async Task An_engine_request_checks_the_session_of_its_cookie_once(string path)
        {
            string cookie = fixture.EngineCookie("sid-engine", new Claim(ClaimTypes.NameIdentifier, "sub-1"));
            int checks = fixture.Sessions.Checks;

            using HttpResponseMessage response = await GetAsync(path, cookie);

            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal(checks + 1, fixture.Sessions.Checks);
        }

        [Fact]
        public async Task An_engine_request_with_an_ended_session_signs_no_one_in_and_deletes_the_cookie_under_the_path_base()
        {
            string cookie = fixture.EngineCookie("sid-ended", new Claim(ClaimTypes.NameIdentifier, "sub-1"));
            _ = await fixture.Sessions.TerminateAsync("sid-ended", TestContext.Current.CancellationToken);

            using HttpResponseMessage response = await GetAsync("/id/Identity/Manage/Index", cookie);

            Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
            Assert.Contains("/id/Identity/Account/Login", response.Headers.Location!.ToString(), StringComparison.Ordinal);
            AssertDeleted(response, TellmaIdentityConstants.InProcSsoCookieName, "/id");
        }

        [Fact]
        public async Task A_session_store_that_cannot_answer_fails_the_engine_s_request_and_no_other()
        {
            string cookies = fixture.EngineCookie("sid-fault", new Claim(ClaimTypes.NameIdentifier, "sub-1")) + "; " + fixture.Test.Cookie();
            fixture.Sessions.Failing = true;
            try
            {
                // --- The engine never admits a session it could not check, and leaves the cookie for the store's return ---
                using HttpResponseMessage engine = await GetAsync("/id/Identity/Account/Logout", cookies);
                Assert.Equal(HttpStatusCode.InternalServerError, engine.StatusCode);
                Assert.DoesNotContain(SetCookies(engine), static header => header.StartsWith(TellmaIdentityConstants.InProcSsoCookieName, StringComparison.Ordinal));

                // --- The distribution's own API does not depend on it ---
                using HttpRequestMessage request = TellmaTestHost.SpaRequest(HttpMethod.Get, "/1/api/web/probe", cookies);
                using HttpResponseMessage api = await fixture.Client.SendAsync(request, TestContext.Current.CancellationToken);
                Assert.Equal(HttpStatusCode.OK, api.StatusCode);
            }
            finally
            {
                fixture.Sessions.Failing = false;
            }

            using HttpResponseMessage recovered = await GetAsync("/id/Identity/Account/Logout", cookies);
            Assert.Equal(HttpStatusCode.OK, recovered.StatusCode);
        }

        [Fact]
        public async Task A_cookie_issued_for_the_whole_origin_signs_no_one_in_and_goes_with_the_engine_s_next_answer()
        {
            // --- Alone: a live session's cookie, which the engine no longer reads ---
            string root = fixture.RootEngineCookie("sid-root", null, new Claim(ClaimTypes.NameIdentifier, "sub-root"));
            int calls = fixture.Sessions.Calls;
            using HttpResponseMessage response = await GetAsync("/id/Identity/Manage/Index", root);

            Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
            Assert.Contains("/id/Identity/Account/Login", response.Headers.Location!.ToString(), StringComparison.Ordinal);
            Assert.Equal(calls, fixture.Sessions.Calls);
            AssertDeleted(response, TellmaIdentityConstants.SsoCookieName, "/");
        }

        [Fact]
        public async Task A_split_cookie_issued_for_the_whole_origin_goes_with_all_its_parts()
        {
            string name = TellmaIdentityConstants.SsoCookieName;
            using HttpResponseMessage response = await GetAsync("/id/Identity/Account/Login", $"{name}=chunks-2; {name}C1=first; {name}C2=second");

            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            AssertDeleted(response, name, "/");
            AssertDeleted(response, name + "C1", "/");
            AssertDeleted(response, name + "C2", "/");
        }

        [Theory]
        [InlineData(true)]
        [InlineData(false)]
        public async Task A_sign_out_with_both_cookies_ends_the_engine_s_own_session_and_deletes_both(bool rootLast)
        {
            // --- A browser sends the longer path first; no order lets the old cookie stand in for the engine's own ---
            string suffix = rootLast ? "last" : "first";
            string own = fixture.EngineCookie("sid-own-" + suffix, new Claim(ClaimTypes.NameIdentifier, "sub-own"));
            string root = fixture.RootEngineCookie("sid-old-" + suffix, null, new Claim(ClaimTypes.NameIdentifier, "sub-old"));

            using HttpResponseMessage response = await SignOutAsync(rootLast ? own + "; " + root : root + "; " + own);

            Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
            Assert.Contains(("sid-own-" + suffix, "sub-own"), fixture.Logouts.Terminated);
            Assert.DoesNotContain(fixture.Logouts.Terminated, static ended => ended.Subject == "sub-old");
            AssertDeleted(response, TellmaIdentityConstants.InProcSsoCookieName, "/id");
            AssertDeleted(response, TellmaIdentityConstants.SsoCookieName, "/");
        }

        // ------------------------------------------------------------------------------------------
        // The engine's mail
        // ------------------------------------------------------------------------------------------

        [Fact]
        public async Task The_engine_s_sign_in_code_goes_through_the_email_pipeline_live_outside_any_tenant()
        {
            // --- A sign-in code, composed by the engine and queued as its sign-in path queues it ---
            string reference = "code-" + Guid.NewGuid().ToString("N");
            EmailMessage message;
            await using (AsyncServiceScope scope = fixture.Test.Services.CreateAsyncScope())
            {
                message = scope.ServiceProvider.GetRequiredService<EmailTemplateService>()
                    .SignInCode(new TellmaIdentityUser { Email = "jane@example.com", DisplayName = "Jane Doe" }, "123456", reference);
            }

            fixture.Test.Services.GetRequiredService<IEmailDispatcher>().Enqueue([message]);

            // --- The engine's worker sent it, in a scope bound to no tenant, through the router to the transport ---
            IReadOnlyList<CapturedEmail> captured = await fixture.Capture.WaitForAsync(
                all => all.Any(email => email.Message.Correlation?.Reference == reference),
                TimeSpan.FromSeconds(30));
            CapturedEmail sent = captured.Single(email => email.Message.Correlation?.Reference == reference);
            Assert.Equal("identity", sent.Message.Correlation!.OwnerKey);
            Assert.Null(sent.Message.Correlation.TenantId);
            Assert.DoesNotContain("[Sandbox]", sent.Message.Subject, StringComparison.Ordinal);
            Assert.Contains("123456", sent.Message.TextBody, StringComparison.Ordinal);

            // --- The outcome the engine recorded is a live send ---
            EmailSendResult recorded = await fixture.Recorder.WaitForAsync(reference);
            Assert.Equal(EmailSendOutcome.Sent, recorded.Outcome);
        }

        [Fact]
        public async Task Any_other_send_outside_a_tenant_still_fails()
        {
            await using AsyncServiceScope scope = fixture.Test.Services.CreateAsyncScope();
            IEmailSender sender = scope.ServiceProvider.GetRequiredService<IEmailSender>();
            EmailMessage message = new()
            {
                To = [new EmailAddress("jane@example.com")],
                Subject = "Hello",
                TextBody = "Hello.",
                Audience = EmailAudience.External,
            };

            _ = await Assert.ThrowsAsync<InvalidOperationException>(() => sender.SendAsync([message], TestContext.Current.CancellationToken));
            Assert.DoesNotContain(fixture.Capture.Captured, email => ReferenceEquals(email.Message, message));
        }

        /// <summary>Reads a page as a browser holding cookies does.</summary>
        /// <param name="path">The page's path.</param>
        /// <param name="cookies">The <c>Cookie</c> header's value.</param>
        /// <returns>The answer.</returns>
        private async Task<HttpResponseMessage> GetAsync(string path, string cookies)
        {
            using HttpRequestMessage request = new(HttpMethod.Get, path);
            request.Headers.Add("Cookie", cookies);
            return await fixture.Client.SendAsync(request, TestContext.Current.CancellationToken);
        }

        /// <summary>Signs a browser out at the engine's sign-out page: opens its form, then posts it.</summary>
        /// <param name="cookies">The browser's cookies.</param>
        /// <returns>The answer to the posted form.</returns>
        private async Task<HttpResponseMessage> SignOutAsync(string cookies)
        {
            // --- The page's form and its antiforgery cookie, without the cookies the page deletes ---
            using HttpResponseMessage page = await GetAsync("/id/Identity/Account/Logout", cookies);
            Assert.Equal(HttpStatusCode.OK, page.StatusCode);
            string html = await page.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
            string token = AntiforgeryField().Match(html).Groups["value"].Value;
            string antiforgery = SetCookies(page).Select(static header => header.Split(';')[0]).Single(static cookie => cookie.Contains("Antiforgery", StringComparison.Ordinal));

            // --- The sign-out, posted as the browser posts it ---
            using HttpRequestMessage post = new(HttpMethod.Post, "/id/Identity/Account/Logout")
            {
                Content = new FormUrlEncodedContent([new KeyValuePair<string, string>("__RequestVerificationToken", WebUtility.HtmlDecode(token))]),
            };
            post.Headers.Add("Cookie", cookies + "; " + antiforgery);
            post.Headers.Add("Sec-Fetch-Site", "same-origin");
            post.Headers.Add("Origin", TellmaTestHost.PublicOrigin);
            return await fixture.Client.SendAsync(post, TestContext.Current.CancellationToken);
        }

        /// <summary>The cookies an answer sets or deletes.</summary>
        /// <param name="response">The answer.</param>
        /// <returns>The <c>Set-Cookie</c> headers.</returns>
        private static string[] SetCookies(HttpResponseMessage response)
        {
            return response.Headers.TryGetValues("Set-Cookie", out IEnumerable<string>? headers) ? [.. headers] : [];
        }

        /// <summary>Asserts that an answer deletes a cookie at the path it was issued for.</summary>
        /// <param name="response">The answer.</param>
        /// <param name="name">The cookie's name.</param>
        /// <param name="path">The path.</param>
        private static void AssertDeleted(HttpResponseMessage response, string name, string path)
        {
            string header = Assert.Single(SetCookies(response), header => header.StartsWith(name + "=", StringComparison.Ordinal));
            string[] parts = header.Split("; ");
            Assert.Equal(name + "=", parts[0]);
            Assert.Contains("path=" + path, parts);
            Assert.Contains("expires=Thu, 01 Jan 1970 00:00:00 GMT", parts);
        }

        /// <summary>One in-proc host for the suite, its database-bound background services removed.</summary>
        public sealed class Host : IAsyncLifetime
        {
            private TellmaTestHost? _host;

            /// <summary>The started host.</summary>
            internal TellmaTestHost Test => _host ?? throw new InvalidOperationException("The host has not started.");

            /// <summary>A client over TLS, which the engine's protocol endpoints require.</summary>
            internal HttpClient Client { get; private set; } = null!;

            /// <summary>The email pipeline's transport: every message the router sent on.</summary>
            internal CapturingEmailSender Capture { get; private set; } = null!;

            /// <summary>The send outcomes the engine recorded.</summary>
            internal RecordingDispatchRecorder Recorder { get; } = new();

            /// <summary>The sessions the engine's sign-out ended.</summary>
            internal RecordingLogoutService Logouts { get; } = new();

            /// <summary>The engine's sessions, without its database: the ones this suite started are active.</summary>
            internal InMemorySessionRegistry Sessions { get; } = new();

            /// <summary>
            ///     A sign-in cookie the engine accepts, issued now, for a principal of the given claims in
            ///     a session the engine holds as active, as every cookie of its sign-in names one.
            /// </summary>
            /// <param name="sid">The session the cookie belongs to.</param>
            /// <param name="claims">The principal's other claims.</param>
            /// <returns>The cookie, as a <c>Cookie</c> header carries it.</returns>
            internal string EngineCookie(string sid, params Claim[] claims)
            {
                return EngineCookie(sid, null, claims);
            }

            /// <summary>A sign-in cookie the engine accepts, issued at a given time.</summary>
            /// <param name="sid">The session the cookie belongs to.</param>
            /// <param name="issued">When it was issued; now when null.</param>
            /// <param name="claims">The principal's other claims.</param>
            /// <returns>The cookie, as a <c>Cookie</c> header carries it.</returns>
            internal string EngineCookie(string sid, DateTimeOffset? issued, params Claim[] claims)
            {
                CookieAuthenticationOptions engine = Test.Services.GetRequiredService<IOptionsMonitor<CookieAuthenticationOptions>>().Get(IdentityConstants.ApplicationScheme);
                return $"{engine.Cookie.Name}={Ticket(engine, sid, issued, claims)}";
            }

            /// <summary>
            ///     A sign-in cookie as an earlier engine issued it, for the whole of the host's origin:
            ///     the same ticket, under that cookie's name.
            /// </summary>
            /// <param name="sid">The session the cookie belongs to, held as active.</param>
            /// <param name="issued">When it was issued; now when null.</param>
            /// <param name="claims">The principal's other claims.</param>
            /// <returns>The cookie, as a <c>Cookie</c> header carries it.</returns>
            internal string RootEngineCookie(string sid, DateTimeOffset? issued, params Claim[] claims)
            {
                CookieAuthenticationOptions engine = Test.Services.GetRequiredService<IOptionsMonitor<CookieAuthenticationOptions>>().Get(IdentityConstants.ApplicationScheme);
                return $"{TellmaIdentityConstants.SsoCookieName}={Ticket(engine, sid, issued, claims)}";
            }

            /// <summary>A protected ticket of the engine's sign-in, its session held as active.</summary>
            /// <param name="engine">The engine's cookie options.</param>
            /// <param name="sid">The session.</param>
            /// <param name="issued">When it was issued; now when null.</param>
            /// <param name="claims">The principal's other claims.</param>
            /// <returns>The cookie's value.</returns>
            private string Ticket(CookieAuthenticationOptions engine, string sid, DateTimeOffset? issued, Claim[] claims)
            {
                DateTimeOffset now = Test.Time.GetUtcNow();
                Sessions.Start(sid);
                ClaimsPrincipal principal = new(new ClaimsIdentity([.. claims, new Claim("sid", sid)], IdentityConstants.ApplicationScheme));
                return engine.TicketDataFormat.Protect(new AuthenticationTicket(
                    principal,
                    new AuthenticationProperties { IssuedUtc = issued ?? now, ExpiresUtc = now.AddHours(1) },
                    IdentityConstants.ApplicationScheme));
            }

            /// <inheritdoc />
            public async ValueTask InitializeAsync()
            {
                _host = await TellmaTestHost.StartAsync(options =>
                {
                    // --- The in-proc mode, in Development with the engine's development keys ---
                    options.Environment = "Development";
                    _ = options.Settings.Remove("Tellma:Identity:Authority");
                    options.Settings["Tellma:Identity:Mode"] = "InProc";
                    options.Settings["Tellma:Identity:ServiceClientSecret"] = "test-service-secret";
                    options.Settings["TellmaIdentity:Keys:Signing:Source"] = "DevelopmentSelfSigned";
                    options.Settings["TellmaIdentity:Keys:Encryption:Source"] = "DevelopmentSelfSigned";
                    options.Settings["TellmaIdentity:Development:AllowDevelopmentCertificates"] = "true";
                    options.Settings["Email:Provider"] = CapturingEmailServiceCollectionExtensions.TransportName;

                    // --- The engine's store seeding and scheduler need its database, which this suite has none of ---
                    options.ConfigureServices = services =>
                    {
                        // The distribution's email pipeline, which the engine sends through, with a
                        // capturing transport behind the router; the engine's claim and record of
                        // each send, which need its database, stand in for by a recorder.
                        _ = services.AddTellmaEmail();
                        Capture = services.AddCapturingEmail(CapturingEmailMode.Transport);
                        services.RemoveAll<IEmailDispatchRecorder>();
                        _ = services.AddSingleton<IEmailDispatchRecorder>(Recorder);

                        // The session store every use of the engine's sign-in cookie reads, which
                        // needs the database, held in memory.
                        services.RemoveAll<ISessionRegistry>();
                        _ = services.AddSingleton<ISessionRegistry>(Sessions);

                        // The sign-out's fan-out and audit, which need the database, recorded or dropped.
                        services.RemoveAll<IBackchannelLogoutService>();
                        _ = services.AddSingleton<IBackchannelLogoutService>(Logouts);
                        services.RemoveAll<IAuditLogger>();
                        _ = services.AddSingleton<IAuditLogger, DiscardingAuditLogger>();

                        foreach (ServiceDescriptor descriptor in services
                            .Where(static descriptor => descriptor.ServiceType == typeof(IHostedService)
                                && descriptor.ImplementationType?.Name is "IdentitySeedHostedService" or "QuartzHostedService")
                            .ToList())
                        {
                            _ = services.Remove(descriptor);
                        }
                    };
                });
                Client = _host.CreateHttpsClient();
            }

            /// <inheritdoc />
            public async ValueTask DisposeAsync()
            {
                Client?.Dispose();
                if (_host is not null)
                {
                    await _host.DisposeAsync();
                }
            }
        }

        /// <summary>The antiforgery field a form of the engine's carries, with its value.</summary>
        /// <returns>The pattern.</returns>
        [GeneratedRegex("name=\"__RequestVerificationToken\"[^>]*value=\"(?<value>[^\"]+)\"", RegexOptions.CultureInvariant)]
        private static partial Regex AntiforgeryField();

        /// <summary>The engine's session termination, without its database: every terminated session is kept.</summary>
        internal sealed class RecordingLogoutService : IBackchannelLogoutService
        {
            /// <summary>The sessions terminated, with their users.</summary>
            public ConcurrentQueue<(string Sid, string Subject)> Terminated { get; } = new();

            /// <inheritdoc />
            public Task TerminateSessionAsync(string sid, string subject, CancellationToken cancellationToken)
            {
                Terminated.Enqueue((sid, subject));
                return Task.CompletedTask;
            }

            /// <inheritdoc />
            public Task TerminateAllSessionsAsync(string subject, CancellationToken cancellationToken)
            {
                return Task.CompletedTask;
            }
        }

        /// <summary>
        ///     The engine's session store, without its database: a session the suite or a sign-in
        ///     started is active until it is terminated, and an ended session never resumes.
        /// </summary>
        internal sealed class InMemorySessionRegistry : ISessionRegistry
        {
            /// <summary>Every session started, by identifier: true while it is active, false once it has ended.</summary>
            private readonly ConcurrentDictionary<string, bool> _active = new(StringComparer.Ordinal);

            /// <summary>The count behind <see cref="Checks" />.</summary>
            private int _checks;

            /// <summary>The count behind <see cref="Calls" />.</summary>
            private int _calls;

            /// <summary>How many times a cookie's session was checked, failed checks included.</summary>
            public int Checks => Volatile.Read(ref _checks);

            /// <summary>How many times the store was read or written for a request that presented a cookie: its checks and its activity marks.</summary>
            public int Calls => Volatile.Read(ref _calls);

            /// <summary>Whether every check fails, as a store that cannot answer does.</summary>
            public bool Failing { get; set; }

            /// <summary>Holds a session as active.</summary>
            /// <param name="sid">The session's identifier.</param>
            public void Start(string sid)
            {
                _active[sid] = true;
            }

            /// <inheritdoc />
            public Task<bool> UpsertSessionAsync(string sid, string userId, string? userAgent, string? ipAddress, CancellationToken cancellationToken)
            {
                // An ended session stays ended; any other is recorded as active.
                return Task.FromResult(_active.GetOrAdd(sid, true));
            }

            /// <inheritdoc />
            public Task<bool> RegisterClientAsync(string sid, string clientId, string? authorizationId, CancellationToken cancellationToken)
            {
                return Task.FromResult(_active.GetValueOrDefault(sid));
            }

            /// <inheritdoc />
            public Task<IReadOnlyList<IdentitySessionClient>> TerminateAsync(string sid, CancellationToken cancellationToken)
            {
                if (_active.ContainsKey(sid))
                {
                    _active[sid] = false;
                }

                return Task.FromResult<IReadOnlyList<IdentitySessionClient>>([]);
            }

            /// <inheritdoc />
            public Task<IReadOnlyList<IdentitySessionClient>> TerminateAllAsync(string userId, CancellationToken cancellationToken)
            {
                return Task.FromResult<IReadOnlyList<IdentitySessionClient>>([]);
            }

            /// <inheritdoc />
            public Task<IReadOnlyList<IdentitySession>> GetActiveSessionsAsync(string userId, CancellationToken cancellationToken)
            {
                return Task.FromResult<IReadOnlyList<IdentitySession>>([]);
            }

            /// <inheritdoc />
            public Task MarkNotifiedAsync(string sid, string clientId, CancellationToken cancellationToken)
            {
                return Task.CompletedTask;
            }

            /// <inheritdoc />
            public Task<bool> IsActiveAsync(string sid, CancellationToken cancellationToken)
            {
                _ = Interlocked.Increment(ref _checks);
                _ = Interlocked.Increment(ref _calls);
                return Failing
                    ? Task.FromException<bool>(new InvalidOperationException("The session store is unavailable (test fault)."))
                    : Task.FromResult(_active.GetValueOrDefault(sid));
            }

            /// <inheritdoc />
            public Task TouchAsync(string sid, CancellationToken cancellationToken)
            {
                _ = Interlocked.Increment(ref _calls);
                return Task.CompletedTask;
            }

            /// <inheritdoc />
            public Task<SessionPruneResult> PruneAsync(DateTimeOffset idleSince, DateTimeOffset terminatedSince, CancellationToken cancellationToken)
            {
                return Task.FromResult(new SessionPruneResult(0, 0));
            }
        }

        /// <summary>The engine's audit, without its database: every entry is dropped.</summary>
        internal sealed class DiscardingAuditLogger : IAuditLogger
        {
            /// <inheritdoc />
            public Task LogAsync(AuditEventEntry entry, CancellationToken cancellationToken = default)
            {
                return Task.CompletedTask;
            }
        }

        /// <summary>The engine's claim and record of each send, without its database: every message is claimed, every outcome kept.</summary>
        internal sealed class RecordingDispatchRecorder : IEmailDispatchRecorder
        {
            /// <summary>The outcomes recorded, by the message's correlation reference.</summary>
            private readonly ConcurrentDictionary<string, TaskCompletionSource<EmailSendResult>> _outcomes = new(StringComparer.Ordinal);

            /// <summary>Waits for the outcome recorded for a message.</summary>
            /// <param name="reference">The message's correlation reference.</param>
            /// <returns>The outcome.</returns>
            public Task<EmailSendResult> WaitForAsync(string reference)
            {
                return Patience.WaitAsync(Pending(reference).Task);
            }

            /// <inheritdoc />
            public Task<IReadOnlyList<EmailMessage>> ClaimAsync(IReadOnlyList<EmailMessage> messages, CancellationToken cancellationToken)
            {
                return Task.FromResult(messages);
            }

            /// <inheritdoc />
            public Task RecordAsync(IReadOnlyList<EmailMessage> messages, IReadOnlyList<EmailSendResult> results, CancellationToken cancellationToken)
            {
                for (int i = 0; i < messages.Count; i++)
                {
                    if (messages[i].Correlation?.Reference is string reference)
                    {
                        _ = Pending(reference).TrySetResult(results[i]);
                    }
                }

                return Task.CompletedTask;
            }

            /// <summary>The outcome's completion for a reference, created on first use.</summary>
            /// <param name="reference">The message's correlation reference.</param>
            /// <returns>The completion.</returns>
            private TaskCompletionSource<EmailSendResult> Pending(string reference)
            {
                return _outcomes.GetOrAdd(reference, static _ => new TaskCompletionSource<EmailSendResult>(TaskCreationOptions.RunContinuationsAsynchronously));
            }
        }
    }
}
