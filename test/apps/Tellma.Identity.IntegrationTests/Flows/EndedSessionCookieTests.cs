// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Primitives;
using System.Net;
using Tellma.Identity.Data;
using Tellma.Identity.Data.Entities;
using Tellma.Identity.IntegrationTests.Infrastructure;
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
    ///     starts a new session instead of reviving the ended one. A live session's cookie is
    ///     untouched.
    /// </summary>
    [Collection(SqlServerCollectionDefinition.Name)]
    [Trait("Category", "Integration")]
    public sealed class EndedSessionCookieTests(SqlServerFixture fixture)
    {
        /// <summary>An account page, which needs a signed-in session and issues no token.</summary>
        private const string AccountPage = "/Identity/Manage/Index";

        /// <summary>The sign-in page the cookie's challenge redirects to.</summary>
        private const string LoginPath = "/Identity/Account/Login";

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
                Assert.Contains(
                    refused.Headers.TryGetValues("Set-Cookie", out IEnumerable<string>? cookies) ? cookies : [],
                    cookie => cookie.StartsWith(TellmaIdentityConstants.SsoCookieName + "=;", StringComparison.Ordinal));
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
            Assert.Equal(registered, await RegistrationsAsync(factory, sid));

            // --- A silent authorization, which may not show the sign-in page, is told the user must sign in ---
            using HttpResponseMessage silent = await AuthorizeAsync(flow, distribution, prompt: "none");
            Assert.Equal(HttpStatusCode.Redirect, silent.StatusCode);
            Dictionary<string, StringValues> query = QueryHelpers.ParseQuery(silent.Headers.Location!.Query);
            Assert.False(query.ContainsKey("code"), "A code was issued under the ended session.");
            Assert.Equal("login_required", (string?)query["error"]);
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

            string requestUri = await flow.PushAuthorizationRequestAsync(parameters);
            return await GetAsync(flow, "/connect/authorize?client_id=acme&request_uri=" + Uri.EscapeDataString(requestUri));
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
