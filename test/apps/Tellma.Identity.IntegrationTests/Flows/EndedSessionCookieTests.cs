// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Primitives;
using System.Net;
using System.Security.Claims;
using Tellma.Identity.Data;
using Tellma.Identity.Data.Entities;
using Tellma.Identity.IntegrationTests.Infrastructure;
using Tellma.Identity.Services.AuthenticationPolicy;
using Tellma.Identity.Services.Provisioning;
using Tellma.Identity.Services.Sessions;
using Tellma.Identity.TestSupport;

namespace Tellma.Identity.IntegrationTests.Flows
{
    /// <summary>
    ///     A sign-out ends the session in the registry, but a browser that kept the session's cookie
    ///     (another device after "sign out everywhere", a restored tab) still presents it. The
    ///     cookie is checked against the registry on every use: one whose session has ended, or
    ///     whose row the sweep removed, signs no one in, is deleted from the browser, and sends the
    ///     next authorization to the sign-in page rather than refusing it; a new sign-in over it
    ///     starts a new session instead of reviving the ended one, as does a step-up that completes
    ///     after its session ended. A cookie that names no session is refused too, a store that
    ///     cannot answer fails the request rather than admitting the cookie, and a static asset is
    ///     served without the check. A live session's cookie is untouched.
    /// </summary>
    [Collection(SqlServerCollectionDefinition.Name)]
    [Trait("Category", "Integration")]
    public sealed class EndedSessionCookieTests(SqlServerFixture fixture)
    {
        /// <summary>An account page, which needs a signed-in session and issues no token.</summary>
        private const string AccountPage = "/Identity/Manage/Index";

        /// <summary>The sign-in page the cookie's challenge redirects to.</summary>
        private const string LoginPath = "/Identity/Account/Login";

        /// <summary>The page a sign-out ends on.</summary>
        private const string LoggedOutPath = "/Identity/Account/LoggedOut";

        /// <summary>The authorization endpoint, ready for a pushed request's <c>request_uri</c>.</summary>
        private const string AuthorizePath = "/connect/authorize?client_id=acme&request_uri=";

        /// <summary>The engine's stylesheet, a static asset.</summary>
        private const string StylesheetPath = "/_content/Tellma.Identity/css/identity.css";

        /// <summary>The distribution's registered sign-in callback.</summary>
        private const string RedirectUri = "https://acme.app.tellma.com/signin-oidc";

        [Fact]
        public async Task A_cookie_whose_session_was_signed_out_everywhere_is_refused_and_deleted()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idended1");
            DistributionClientCredentials distribution = await TestData.ProvisionDistributionAsync(factory);
            TellmaIdentityUser user = await TestData.CreateActiveUserAsync(factory, "ended1@example.com");
            using OidcFlowClient flow = factory.CreateFlowClient();
            await SignInAsync(flow, distribution, "ended1@example.com");

            // --- The live session's cookie opens the account pages ---
            using (HttpResponseMessage live = await GetAsync(flow, AccountPage))
            {
                Assert.Equal(HttpStatusCode.OK, live.StatusCode);
            }

            // --- Another device signs out everywhere: the registry ends the session, the browser keeps its cookie ---
            await TerminateAllAsync(factory, user.Id);

            // --- The kept cookie signs no one in: the page asks for a sign-in, and the cookie is deleted ---
            using (HttpResponseMessage refused = await GetAsync(flow, AccountPage))
            {
                AssertSignInAsked(refused);
                AssertCookieDeleted(refused);
            }

            // --- Nothing revived the ended session on the way ---
            Assert.Empty(await ActiveSidsAsync(factory, user.Id));
        }

        [Fact]
        public async Task An_authorization_under_an_ended_sessions_cookie_goes_to_the_sign_in_page_and_records_nothing()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idended2");
            DistributionClientCredentials distribution = await TestData.ProvisionDistributionAsync(factory);
            TellmaIdentityUser user = await TestData.CreateActiveUserAsync(factory, "ended2@example.com");
            using OidcFlowClient flow = factory.CreateFlowClient();
            await SignInAsync(flow, distribution, "ended2@example.com");
            string sid = Assert.Single(await ActiveSidsAsync(factory, user.Id));
            int registered = await RegistrationsAsync(factory, sid);

            // --- The session ends elsewhere ---
            await TerminateAllAsync(factory, user.Id);

            // --- The next authorization is asked to sign in, not refused with login_required, and gets no code ---
            using HttpResponseMessage response = await AuthorizeAsync(flow, distribution, prompt: null);
            AssertSignInAsked(response);
            AssertCookieDeleted(response);
            Assert.Equal(registered, await RegistrationsAsync(factory, sid));
        }

        [Fact]
        public async Task A_silent_authorization_under_an_ended_sessions_cookie_is_told_to_sign_in_and_records_nothing()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idended5");
            DistributionClientCredentials distribution = await TestData.ProvisionDistributionAsync(factory);
            TellmaIdentityUser user = await TestData.CreateActiveUserAsync(factory, "ended5@example.com");
            using OidcFlowClient flow = factory.CreateFlowClient();
            await SignInAsync(flow, distribution, "ended5@example.com");
            string sid = Assert.Single(await ActiveSidsAsync(factory, user.Id));
            int registered = await RegistrationsAsync(factory, sid);

            // --- The session ends elsewhere, and the browser's first request after it is the silent one ---
            await TerminateAllAsync(factory, user.Id);

            // --- It may not show the sign-in page: it is told the user must sign in, with no code, and the cookie goes ---
            using HttpResponseMessage silent = await AuthorizeAsync(flow, distribution, prompt: "none");
            Assert.Equal(HttpStatusCode.Redirect, silent.StatusCode);
            Dictionary<string, StringValues> query = QueryHelpers.ParseQuery(silent.Headers.Location!.Query);
            Assert.False(query.ContainsKey("code"), "A code was issued under the ended session.");
            Assert.Equal("login_required", (string?)query["error"]);
            AssertCookieDeleted(silent);
            Assert.Equal(registered, await RegistrationsAsync(factory, sid));
        }

        [Fact]
        public async Task Signing_in_again_over_an_ended_sessions_cookie_starts_a_new_session()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idended3");
            DistributionClientCredentials distribution = await TestData.ProvisionDistributionAsync(factory);
            TellmaIdentityUser user = await TestData.CreateActiveUserAsync(factory, "ended3@example.com");
            using OidcFlowClient flow = factory.CreateFlowClient();
            await SignInAsync(flow, distribution, "ended3@example.com");
            string ended = Assert.Single(await ActiveSidsAsync(factory, user.Id));
            await TerminateAllAsync(factory, user.Id);

            // --- The same browser signs in again, still holding the ended session's cookie until the first request ---
            await SignInAsync(flow, distribution, "ended3@example.com");

            // --- A new session, and the ended one stays ended: a sign-in never resumes it ---
            string current = Assert.Single(await ActiveSidsAsync(factory, user.Id));
            Assert.NotEqual(ended, current);
            using HttpResponseMessage page = await GetAsync(flow, AccountPage);
            Assert.Equal(HttpStatusCode.OK, page.StatusCode);
        }

        [Fact]
        public async Task A_cookie_whose_session_row_was_pruned_is_refused()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idended4");
            DistributionClientCredentials distribution = await TestData.ProvisionDistributionAsync(factory);
            TellmaIdentityUser user = await TestData.CreateActiveUserAsync(factory, "ended4@example.com");
            using OidcFlowClient flow = factory.CreateFlowClient();
            await SignInAsync(flow, distribution, "ended4@example.com");

            // --- The session ends and the sweep removes its row once it is past retention ---
            await TerminateAllAsync(factory, user.Id);
            using (IServiceScope scope = factory.Services.CreateScope())
            {
                DateTimeOffset now = DateTimeOffset.UtcNow;
                SessionPruneResult pruned = await scope.ServiceProvider.GetRequiredService<ISessionRegistry>().PruneAsync(
                    idleSince: now.AddDays(-1), terminatedSince: now.AddMinutes(1), TestContext.Current.CancellationToken);
                Assert.Equal(1, pruned.Removed);
            }

            // --- The cookie of the removed session signs no one in ---
            using HttpResponseMessage refused = await GetAsync(flow, AccountPage);
            AssertSignInAsked(refused);
        }

        [Fact]
        public async Task A_session_store_that_cannot_answer_fails_the_request_and_keeps_the_cookie()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idended6");
            SessionRegistryFaults faults = new();
            factory.ServiceOverrides.Add(faults.Install);
            DistributionClientCredentials distribution = await TestData.ProvisionDistributionAsync(factory);
            _ = await TestData.CreateActiveUserAsync(factory, "ended6@example.com");
            using OidcFlowClient flow = factory.CreateFlowClient();
            await SignInAsync(flow, distribution, "ended6@example.com");

            // --- The store fails the check on the account pages and the authorization endpoint ---
            faults.FailCheck = static request =>
                request.Request.Path.StartsWithSegments("/Identity/Manage", StringComparison.Ordinal)
                || request.Request.Path.StartsWithSegments("/connect/authorize", StringComparison.Ordinal);

            // --- Neither is served, sent to the sign-in page, nor given a code, and the cookie stays ---
            await AssertFailedAsync(() => GetAsync(flow, AccountPage));
            string requestUri = await PushAsync(flow, distribution, prompt: null);
            await AssertFailedAsync(() => GetAsync(flow, AuthorizePath + Uri.EscapeDataString(requestUri)));

            // --- Once the store answers again, the same cookie opens the account pages ---
            faults.FailCheck = null;
            using HttpResponseMessage recovered = await GetAsync(flow, AccountPage);
            Assert.Equal(HttpStatusCode.OK, recovered.StatusCode);
        }

        [Fact]
        public async Task A_cookie_without_a_session_identifier_is_refused_and_deleted()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idended7");
            TellmaIdentityUser user = await TestData.CreateActiveUserAsync(factory, "ended7@example.com");
            string cookie = await CookieWithoutSidAsync(factory, user.Id);

            // --- The engine never issues such a cookie; one that arrives signs no one in, and goes ---
            using HttpClient browser = factory.CreateClient(new WebApplicationFactoryClientOptions
            {
                AllowAutoRedirect = false,
                HandleCookies = false,
            });
            using HttpRequestMessage request = new(HttpMethod.Get, AccountPage);
            request.Headers.Add("Cookie", TellmaIdentityConstants.SsoCookieName + "=" + cookie);
            using HttpResponseMessage refused = await browser.SendAsync(request, TestContext.Current.CancellationToken);
            AssertSignInAsked(refused);
            AssertCookieDeleted(refused);
        }

        [Fact]
        public async Task A_static_asset_is_served_without_reading_the_session_store()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idended8");
            SessionRegistryFaults faults = new();
            factory.ServiceOverrides.Add(faults.Install);
            DistributionClientCredentials distribution = await TestData.ProvisionDistributionAsync(factory);
            _ = await TestData.CreateActiveUserAsync(factory, "ended8@example.com");
            using OidcFlowClient flow = factory.CreateFlowClient();
            await SignInAsync(flow, distribution, "ended8@example.com");

            // --- With the store down for every request, the signed-in browser still gets the engine's stylesheet ---
            faults.FailCheck = static _ => true;
            int checks = faults.Checks;
            using HttpResponseMessage asset = await GetAsync(flow, StylesheetPath);
            Assert.Equal(HttpStatusCode.OK, asset.StatusCode);
            Assert.Equal(checks, faults.Checks);
            Assert.False(asset.Headers.Contains("Set-Cookie"), "The asset's answer changed the sign-in cookie.");
        }

        [Fact]
        public async Task A_step_up_that_completes_after_its_session_ended_elsewhere_starts_a_new_session()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idended9");
            SessionRegistryFaults faults = new();
            factory.ServiceOverrides.Add(faults.Install);
            DistributionClientCredentials distribution = await TestData.ProvisionDistributionAsync(factory);
            TellmaIdentityUser user = await TestData.CreateActiveUserAsync(factory, "ended9@example.com");
            using OidcFlowClient flow = factory.CreateFlowClient();
            await SignInAsync(flow, distribution, "ended9@example.com");
            string ended = Assert.Single(await ActiveSidsAsync(factory, user.Id));

            // --- A step-up: an authorization that demands a fresh sign-in on the live session ---
            string requestUri = await PushAsync(flow, distribution, prompt: "login");
            string authorizeUrl = AuthorizePath + Uri.EscapeDataString(requestUri);
            string loginUrl;
            using (HttpResponseMessage stepUp = await GetAsync(flow, authorizeUrl))
            {
                AssertSignInAsked(stepUp);
                loginUrl = stepUp.Headers.Location!.ToString();
            }

            // --- The code's POST passes the cookie check, then another device signs the session out ---
            faults.EndAfterCheck = static request =>
                HttpMethods.IsPost(request.Request.Method)
                && request.Request.Path.StartsWithSegments("/Identity/Account/EmailCode", StringComparison.Ordinal);
            string returnUrl = await flow.SignInWithEmailCodeAsync("ended9@example.com", loginUrl);
            faults.EndAfterCheck = null;

            // --- The step-up's sign-in is a new session; the ended one stays ended ---
            string current = Assert.Single(await ActiveSidsAsync(factory, user.Id));
            Assert.NotEqual(ended, current);
            Assert.NotNull(await TerminatedAsync(factory, ended));
            using HttpResponseMessage authorized = await GetAsync(flow, returnUrl);
            Assert.Equal(HttpStatusCode.Redirect, authorized.StatusCode);
            Assert.True(
                QueryHelpers.ParseQuery(authorized.Headers.Location!.Query).ContainsKey("code"),
                $"The step-up's authorization issued no code: {authorized.Headers.Location}");
        }

        [Fact]
        public async Task Recording_a_sign_in_on_an_ended_session_leaves_it_ended()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idended10");
            TellmaIdentityUser user = await TestData.CreateActiveUserAsync(factory, "ended10@example.com");
            using IServiceScope scope = factory.Services.CreateScope();
            ISessionRegistry registry = scope.ServiceProvider.GetRequiredService<ISessionRegistry>();
            CancellationToken cancellationToken = TestContext.Current.CancellationToken;

            // --- A live session is refreshed; an ended one is not revived, and says so ---
            Assert.True(await registry.UpsertSessionAsync("upserted", user.Id, "agent", "203.0.113.7", cancellationToken));
            Assert.True(await registry.UpsertSessionAsync("upserted", user.Id, "agent", "203.0.113.7", cancellationToken));
            _ = await registry.TerminateAsync("upserted", cancellationToken);
            Assert.False(await registry.UpsertSessionAsync("upserted", user.Id, "agent", "203.0.113.7", cancellationToken));
            Assert.False(await registry.IsActiveAsync("upserted", cancellationToken));
        }

        [Fact]
        public async Task A_sign_out_posted_from_a_page_rendered_before_the_session_ended_answers_signed_out()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idended11");
            DistributionClientCredentials distribution = await TestData.ProvisionDistributionAsync(factory);
            TellmaIdentityUser user = await TestData.CreateActiveUserAsync(factory, "ended11@example.com");
            using OidcFlowClient flow = factory.CreateFlowClient();
            await SignInAsync(flow, distribution, "ended11@example.com");
            string sid = Assert.Single(await ActiveSidsAsync(factory, user.Id));

            // --- An account page is open, with its sign-out form; the session ends on another device ---
            string action;
            Dictionary<string, string> fields;
            using (HttpResponseMessage page = await GetAsync(flow, AccountPage))
            {
                Assert.Equal(HttpStatusCode.OK, page.StatusCode);
                (action, fields) = await OidcFlowClient.ParseFormAsync(page, "form.tmi-topbar-signout");
            }

            await TerminateAllAsync(factory, user.Id);
            DateTimeOffset? terminated = await TerminatedAsync(factory, sid);
            int logouts = factory.BackchannelLogouts.LogoutTokens.Count;

            // --- Signing out in the open tab answers signed out, not a bad request, and changes nothing ---
            using HttpResponseMessage signedOut = await flow.PostFormAsync(action, fields);
            Assert.Equal(HttpStatusCode.Redirect, signedOut.StatusCode);
            Uri location = signedOut.Headers.Location!;
            Assert.Equal(LoggedOutPath, location.IsAbsoluteUri ? location.AbsolutePath : location.OriginalString.Split('?')[0]);
            Assert.Equal(terminated, await TerminatedAsync(factory, sid));
            Assert.Equal(logouts, factory.BackchannelLogouts.LogoutTokens.Count);
            Assert.Empty(await ActiveSidsAsync(factory, user.Id));
        }

        /// <summary>Asserts that a request failed with a server error, or threw, rather than being answered.</summary>
        /// <param name="send">Sends the request.</param>
        /// <returns>A task that completes when the request has been checked.</returns>
        private static async Task AssertFailedAsync(Func<Task<HttpResponseMessage>> send)
        {
            HttpResponseMessage response;
            try
            {
                response = await send();
            }
            catch (InvalidOperationException)
            {
                // The test server hands the host's unhandled exception to the caller.
                return;
            }

            using (response)
            {
                Assert.True(
                    (int)response.StatusCode >= 500,
                    $"A request whose session could not be checked was answered {(int)response.StatusCode} {response.Headers.Location}.");
                Assert.DoesNotContain(
                    response.Headers.TryGetValues("Set-Cookie", out IEnumerable<string>? cookies) ? cookies : [],
                    cookie => cookie.StartsWith(TellmaIdentityConstants.SsoCookieName + "=", StringComparison.Ordinal));
            }
        }

        /// <summary>Asserts that an answer deletes the sign-in cookie, which a standalone authority issues for its whole origin.</summary>
        /// <param name="response">The answer.</param>
        private static void AssertCookieDeleted(HttpResponseMessage response)
        {
            Assert.Contains(
                response.Headers.TryGetValues("Set-Cookie", out IEnumerable<string>? cookies) ? cookies : [],
                cookie => cookie.StartsWith(TellmaIdentityConstants.SsoCookieName + "=;", StringComparison.Ordinal)
                    && cookie.Split("; ").Contains("path=/", StringComparer.Ordinal));
        }

        /// <summary>
        ///     A sign-in cookie of a user with no session identifier, protected as the host protects
        ///     its own: one the engine never issues.
        /// </summary>
        /// <param name="factory">The host.</param>
        /// <param name="userId">The user.</param>
        /// <returns>The cookie's value.</returns>
        private static async Task<string> CookieWithoutSidAsync(StandaloneFactory factory, string userId)
        {
            using IServiceScope scope = factory.Services.CreateScope();
            IServiceProvider services = scope.ServiceProvider;
            UserManager<TellmaIdentityUser> users = services.GetRequiredService<UserManager<TellmaIdentityUser>>();
            TellmaIdentityUser user = await users.FindByIdAsync(userId) ?? throw new InvalidOperationException("The user is missing.");
            ClaimsPrincipal principal = await services.GetRequiredService<IUserClaimsPrincipalFactory<TellmaIdentityUser>>().CreateAsync(user);
            Assert.Null(principal.FindFirst(TellmaClaims.Sid));

            CookieAuthenticationOptions options = services.GetRequiredService<IOptionsMonitor<CookieAuthenticationOptions>>()
                .Get(IdentityConstants.ApplicationScheme);
            DateTimeOffset now = DateTimeOffset.UtcNow;
            AuthenticationTicket ticket = new(
                principal,
                new AuthenticationProperties { IssuedUtc = now, ExpiresUtc = now.AddHours(1) },
                IdentityConstants.ApplicationScheme);
            return options.TicketDataFormat.Protect(ticket);
        }

        /// <summary>When a session ended, or null while it is active.</summary>
        /// <param name="factory">The host.</param>
        /// <param name="sid">The session.</param>
        /// <returns>The end, read from the store.</returns>
        private static async Task<DateTimeOffset?> TerminatedAsync(StandaloneFactory factory, string sid)
        {
            using IServiceScope scope = factory.Services.CreateScope();
            TellmaIdentityDbContext context = scope.ServiceProvider.GetRequiredService<TellmaIdentityDbContext>();
            IdentitySession session = await context.Set<IdentitySession>().AsNoTracking()
                .SingleAsync(row => row.Sid == sid, TestContext.Current.CancellationToken);
            return session.TerminatedUtc;
        }

        /// <summary>Signs the browser in through the distribution's authorization-code flow, with an email code.</summary>
        /// <param name="flow">The browser.</param>
        /// <param name="distribution">The distribution's credentials.</param>
        /// <param name="email">The user's email.</param>
        private static async Task SignInAsync(OidcFlowClient flow, DistributionClientCredentials distribution, string email)
        {
            string loginUrl;
            using (HttpResponseMessage challenge = await AuthorizeAsync(flow, distribution, prompt: null))
            {
                loginUrl = challenge.Headers.Location!.ToString();
            }

            string returnUrl = await flow.SignInWithEmailCodeAsync(email, loginUrl);
            using HttpResponseMessage authorized = await GetAsync(flow, returnUrl);
            Assert.Equal(HttpStatusCode.Redirect, authorized.StatusCode);
            Assert.True(
                QueryHelpers.ParseQuery(authorized.Headers.Location!.Query).ContainsKey("code"),
                $"The sign-in's authorization issued no code: {authorized.Headers.Location}");
        }

        /// <summary>Pushes an authorization request for the distribution's sign-in and opens it in the browser.</summary>
        /// <param name="flow">The browser.</param>
        /// <param name="distribution">The distribution's credentials.</param>
        /// <param name="prompt">The request's <c>prompt</c>, or null for none.</param>
        /// <returns>The authorization endpoint's answer.</returns>
        private static async Task<HttpResponseMessage> AuthorizeAsync(OidcFlowClient flow, DistributionClientCredentials distribution, string? prompt)
        {
            string requestUri = await PushAsync(flow, distribution, prompt);
            return await GetAsync(flow, AuthorizePath + Uri.EscapeDataString(requestUri));
        }

        /// <summary>Pushes an authorization request for the distribution's sign-in.</summary>
        /// <param name="flow">The browser.</param>
        /// <param name="distribution">The distribution's credentials.</param>
        /// <param name="prompt">The request's <c>prompt</c>, or null for none.</param>
        /// <returns>The pushed request's <c>request_uri</c>.</returns>
        private static Task<string> PushAsync(OidcFlowClient flow, DistributionClientCredentials distribution, string? prompt)
        {
            Dictionary<string, string> parameters = new()
            {
                ["client_id"] = "acme",
                ["client_secret"] = distribution.BffClientSecret,
                ["redirect_uri"] = RedirectUri,
                ["response_type"] = "code",
                ["scope"] = "openid tellma_api",
                ["code_challenge"] = OidcFlowClient.CreatePkcePair().Challenge,
                ["code_challenge_method"] = "S256",
            };
            if (prompt is not null)
            {
                parameters["prompt"] = prompt;
            }

            return flow.PushAuthorizationRequestAsync(parameters);
        }

        /// <summary>Requests a page in the browser.</summary>
        /// <param name="flow">The browser.</param>
        /// <param name="url">The page's address, relative or absolute.</param>
        /// <returns>The answer, which is never followed.</returns>
        private static Task<HttpResponseMessage> GetAsync(OidcFlowClient flow, string url)
        {
            return flow.Browser.GetAsync(new Uri(url, UriKind.RelativeOrAbsolute), TestContext.Current.CancellationToken);
        }

        /// <summary>Asserts that an answer sends the browser to the sign-in page, with no code.</summary>
        /// <param name="response">The answer.</param>
        private static void AssertSignInAsked(HttpResponseMessage response)
        {
            Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
            Uri location = response.Headers.Location!;
            string path = location.IsAbsoluteUri ? location.AbsolutePath : location.OriginalString.Split('?')[0];
            Assert.Equal(LoginPath, path);
        }

        /// <summary>Ends every session of a user, as "sign out everywhere" on another device does.</summary>
        /// <param name="factory">The host.</param>
        /// <param name="userId">The user.</param>
        private static async Task TerminateAllAsync(StandaloneFactory factory, string userId)
        {
            using IServiceScope scope = factory.Services.CreateScope();
            IReadOnlyList<IdentitySessionClient> ended = await scope.ServiceProvider.GetRequiredService<ISessionRegistry>()
                .TerminateAllAsync(userId, TestContext.Current.CancellationToken);
            Assert.NotNull(ended);
        }

        /// <summary>The user's active sessions' identifiers.</summary>
        /// <param name="factory">The host.</param>
        /// <param name="userId">The user.</param>
        /// <returns>The identifiers.</returns>
        private static async Task<List<string>> ActiveSidsAsync(StandaloneFactory factory, string userId)
        {
            using IServiceScope scope = factory.Services.CreateScope();
            IReadOnlyList<IdentitySession> sessions = await scope.ServiceProvider.GetRequiredService<ISessionRegistry>()
                .GetActiveSessionsAsync(userId, TestContext.Current.CancellationToken);
            return [.. sessions.Select(static session => session.Sid)];
        }

        /// <summary>How many authorizations the session's client registrations hold.</summary>
        /// <param name="factory">The host.</param>
        /// <param name="sid">The session.</param>
        /// <returns>The count.</returns>
        private static async Task<int> RegistrationsAsync(StandaloneFactory factory, string sid)
        {
            using IServiceScope scope = factory.Services.CreateScope();
            TellmaIdentityDbContext context = scope.ServiceProvider.GetRequiredService<TellmaIdentityDbContext>();
            return await context.Set<IdentitySessionClientAuthorization>()
                .CountAsync(authorization => authorization.Sid == sid, TestContext.Current.CancellationToken);
        }
    }
}
