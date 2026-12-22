// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Time.Testing;
using Quartz;
using Serilog.Core;
using Serilog.Events;
using System.Net;
using System.Reflection;
using System.Text.Json;
using Tellma.Identity.Data;
using Tellma.Identity.Data.Entities;
using Tellma.Identity.IntegrationTests.Infrastructure;
using Tellma.Identity.Services.BackchannelLogout;
using Tellma.Identity.Services.Provisioning;
using Tellma.Identity.Services.Sessions;
using Tellma.Identity.TestSupport;

namespace Tellma.Identity.IntegrationTests.Flows
{
    /// <summary>
    ///     A client that keeps renewing its tokens is its session in use, whether or not the browser
    ///     visits the authority. These cover the mark a renewal leaves on the session: it keeps the
    ///     session out of the sweep and within the reach of "sign out everywhere" after the sign-in
    ///     cookie has lapsed, it never brings an ended session back, it is written at most once a
    ///     minute, and a store that cannot take it costs the client nothing.
    /// </summary>
    [Collection(SqlServerCollectionDefinition.Name)]
    [Trait("Category", "Integration")]
    public sealed class SessionRenewalTests(SqlServerFixture fixture)
    {
        /// <summary>The distribution's address for back-channel logout tokens.</summary>
        private static readonly Uri BackchannelLogoutUri = new("https://acme.app.tellma.com/backchannel-logout");

        /// <summary>The host's clock, which only a test moves. It starts at the real time, which certificates are checked against.</summary>
        private readonly FakeTimeProvider _clock = new(DateTimeOffset.UtcNow);

        private static CancellationToken Token => TestContext.Current.CancellationToken;

        [Fact]
        public async Task A_session_whose_client_keeps_renewing_outlives_the_cookie_and_sign_out_everywhere_reaches_its_client()
        {
            using StandaloneFactory factory = CreateHost("idrenew1");
            TellmaIdentityUser user = await TestData.CreateActiveUserAsync(factory, "renew1@example.com");
            DistributionClientCredentials distribution = await TestData.ProvisionDistributionAsync(factory, backchannelLogoutUri: BackchannelLogoutUri);
            using OidcFlowClient flow = factory.CreateFlowClient();
            string refreshToken = await SignInAsync(flow, distribution, "renew1@example.com");
            string sid = (await SingleSessionAsync(factory, user.Id)).Sid;

            // --- A second session of the same user, which nothing uses again ---
            await WithRegistryAsync(factory, registry => registry.UpsertSessionAsync("idle1", user.Id, "agent", "203.0.113.7", Token));

            // --- Twenty days of renewals and no visit, past the cookie's fourteen ---
            for (int renewal = 0; renewal < 4; renewal++)
            {
                _clock.Advance(TimeSpan.FromDays(5));
                refreshToken = await RenewAsync(factory, distribution, refreshToken);
            }

            using (HttpResponseMessage visit = await flow.Browser.GetAsync(new Uri("/Identity/Manage", UriKind.Relative), Token))
            {
                Assert.Equal(HttpStatusCode.Redirect, visit.StatusCode);
                Assert.Contains("/Identity/Account/Login", visit.Headers.Location!.ToString(), StringComparison.Ordinal);
            }

            // --- The sweep ends the idle session and spares the renewed one ---
            await SweepAsync(factory);
            Assert.Equal(sid, (await SingleSessionAsync(factory, user.Id)).Sid);

            // --- "Sign out everywhere" tells the client, by its session, and stops its renewals ---
            using (IServiceScope scope = factory.Services.CreateScope())
            {
                await scope.ServiceProvider.GetRequiredService<IBackchannelLogoutService>().TerminateAllSessionsAsync(user.Id, Token);
            }

            using JsonDocument logoutToken = ClientCredentialsTests.DecodeJwtPayload(Assert.Single(factory.BackchannelLogouts.LogoutTokens));
            Assert.Equal("acme", logoutToken.RootElement.GetProperty("aud").GetString());
            Assert.Equal(sid, logoutToken.RootElement.GetProperty("sid").GetString());
            Assert.Equal("invalid_grant", await RenewalErrorAsync(factory, distribution, refreshToken));
        }

        [Fact]
        public async Task A_renewal_for_an_ended_session_is_refused_and_leaves_it_ended()
        {
            using StandaloneFactory factory = CreateHost("idrenew2");
            TellmaIdentityUser user = await TestData.CreateActiveUserAsync(factory, "renew2@example.com");
            DistributionClientCredentials distribution = await TestData.ProvisionDistributionAsync(factory, backchannelLogoutUri: BackchannelLogoutUri);
            using OidcFlowClient flow = factory.CreateFlowClient();
            string refreshToken = await SignInAsync(flow, distribution, "renew2@example.com");
            string sid = (await SingleSessionAsync(factory, user.Id)).Sid;

            // --- The session ends, then its client tries to renew an hour later ---
            using (IServiceScope scope = factory.Services.CreateScope())
            {
                await scope.ServiceProvider.GetRequiredService<IBackchannelLogoutService>().TerminateSessionAsync(sid, user.Id, Token);
            }

            IdentitySession ended = await SessionAsync(factory, sid);
            _clock.Advance(TimeSpan.FromHours(1));
            Assert.Equal("invalid_grant", await RenewalErrorAsync(factory, distribution, refreshToken));

            // --- The session is as its end left it ---
            await AssertUntouchedAsync(factory, ended);
        }

        [Fact]
        public async Task A_renewal_let_through_while_its_session_ends_leaves_it_ended()
        {
            using StandaloneFactory factory = CreateHost("idrenew3");
            TellmaIdentityUser user = await TestData.CreateActiveUserAsync(factory, "renew3@example.com");
            DistributionClientCredentials distribution = await TestData.ProvisionDistributionAsync(factory);
            using OidcFlowClient flow = factory.CreateFlowClient();
            string refreshToken = await SignInAsync(flow, distribution, "renew3@example.com");
            string sid = (await SingleSessionAsync(factory, user.Id)).Sid;

            // --- The moment between a sign-out's two writes: the session has ended, its grant is not yet revoked ---
            await WithRegistryAsync(factory, registry => registry.TerminateAsync(sid, Token));
            IdentitySession ended = await SessionAsync(factory, sid);
            _clock.Advance(TimeSpan.FromHours(1));

            // --- The renewal reaches the mark, which finds no active session to update ---
            _ = await RenewAsync(factory, distribution, refreshToken);
            await AssertUntouchedAsync(factory, ended);
        }

        [Fact]
        public async Task A_session_is_marked_as_seen_at_most_once_a_minute()
        {
            using StandaloneFactory factory = CreateHost("idrenew4");
            TellmaIdentityUser user = await TestData.CreateActiveUserAsync(factory, "renew4@example.com");
            await WithRegistryAsync(factory, registry => registry.UpsertSessionAsync("busy", user.Id, "agent", "203.0.113.7", Token));
            DateTimeOffset started = (await SessionAsync(factory, "busy")).LastSeenUtc;

            // --- Within the minute: left as it is ---
            _clock.Advance(TimeSpan.FromSeconds(59));
            await WithRegistryAsync(factory, registry => registry.TouchAsync("busy", Token));
            Assert.Equal(started, (await SessionAsync(factory, "busy")).LastSeenUtc);

            // --- At the minute: marked ---
            _clock.Advance(TimeSpan.FromSeconds(1));
            await WithRegistryAsync(factory, registry => registry.TouchAsync("busy", Token));
            Assert.Equal(started.AddMinutes(1), (await SessionAsync(factory, "busy")).LastSeenUtc);
        }

        [Fact]
        public async Task A_store_that_cannot_take_the_mark_is_logged_and_the_renewal_goes_on()
        {
            using StandaloneFactory factory = CreateHost("idrenew5");
            SessionRegistryFaults faults = new();
            CapturingLogSink logs = new();
            factory.ServiceOverrides.Add(faults.Install);
            factory.ServiceOverrides.Add(services => _ = services.AddSingleton<ILogEventSink>(logs));
            TellmaIdentityUser user = await TestData.CreateActiveUserAsync(factory, "renew5@example.com");
            DistributionClientCredentials distribution = await TestData.ProvisionDistributionAsync(factory);
            using OidcFlowClient flow = factory.CreateFlowClient();
            string refreshToken = await SignInAsync(flow, distribution, "renew5@example.com");
            string sid = (await SingleSessionAsync(factory, user.Id)).Sid;

            // --- The mark fails; the client still gets its tokens ---
            faults.FailTouch = true;
            _clock.Advance(TimeSpan.FromMinutes(10));
            _ = await RenewAsync(factory, distribution, refreshToken);
            _ = Assert.Single(
                logs.Messages(LogEventLevel.Warning),
                message => message.Contains("Could not record activity for session", StringComparison.Ordinal)
                    && message.Contains(sid, StringComparison.Ordinal));
        }

        /// <summary>A standalone host over a fresh store, on the test's clock.</summary>
        private StandaloneFactory CreateHost(string prefix)
        {
            StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, prefix);
            factory.ServiceOverrides.Add(services =>
            {
                _ = services.RemoveAll<TimeProvider>();
                _ = services.AddSingleton<TimeProvider>(_clock);
            });
            return factory;
        }

        /// <summary>Signs a user in through a distribution, with an emailed code, and returns the refresh token.</summary>
        private static async Task<string> SignInAsync(OidcFlowClient flow, DistributionClientCredentials distribution, string email)
        {
            // --- The authorization request, which stops at the sign-in page ---
            (string verifier, string challenge) = OidcFlowClient.CreatePkcePair();
            string requestUri = await flow.PushAuthorizationRequestAsync(new Dictionary<string, string>
            {
                ["client_id"] = "acme",
                ["client_secret"] = distribution.BffClientSecret,
                ["redirect_uri"] = "https://acme.app.tellma.com/signin-oidc",
                ["response_type"] = "code",
                ["scope"] = "openid offline_access tellma_api",
                ["code_challenge"] = challenge,
                ["code_challenge_method"] = "S256",
            });
            string loginUrl;
            using (HttpResponseMessage asked = await flow.Browser.GetAsync(
                new Uri("/connect/authorize?client_id=acme&request_uri=" + Uri.EscapeDataString(requestUri), UriKind.Relative), Token))
            {
                loginUrl = asked.Headers.Location!.ToString();
            }

            // --- The emailed code, then the authorization it returns to ---
            string returnUrl = await flow.SignInWithEmailCodeAsync(email, loginUrl);
            string code;
            using (HttpResponseMessage authorized = await flow.Browser.GetAsync(new Uri(returnUrl, UriKind.RelativeOrAbsolute), Token))
            {
                code = (string?)QueryHelpers.ParseQuery(authorized.Headers.Location!.Query)["code"]
                    ?? throw new InvalidOperationException($"No code returned: {authorized.Headers.Location}");
            }

            using JsonDocument tokens = await flow.ExchangeAsync(new Dictionary<string, string>
            {
                ["grant_type"] = "authorization_code",
                ["client_id"] = "acme",
                ["client_secret"] = distribution.BffClientSecret,
                ["code"] = code,
                ["redirect_uri"] = "https://acme.app.tellma.com/signin-oidc",
                ["code_verifier"] = verifier,
            });
            return tokens.RootElement.GetProperty("refresh_token").GetString()!;
        }

        /// <summary>Redeems a refresh token, without the browser and its cookies, and returns the rotated one.</summary>
        private static async Task<string> RenewAsync(StandaloneFactory factory, DistributionClientCredentials distribution, string refreshToken)
        {
            using JsonDocument answer = await PostRefreshAsync(factory, distribution, refreshToken, HttpStatusCode.OK);
            return answer.RootElement.GetProperty("refresh_token").GetString()!;
        }

        /// <summary>Redeems a refresh token that must be refused, and returns the error.</summary>
        private static async Task<string?> RenewalErrorAsync(StandaloneFactory factory, DistributionClientCredentials distribution, string refreshToken)
        {
            using JsonDocument answer = await PostRefreshAsync(factory, distribution, refreshToken, HttpStatusCode.BadRequest);
            return answer.RootElement.GetProperty("error").GetString();
        }

        /// <summary>Posts a refresh token to the token endpoint and checks the answer's status.</summary>
        private static async Task<JsonDocument> PostRefreshAsync(
            StandaloneFactory factory, DistributionClientCredentials distribution, string refreshToken, HttpStatusCode expected)
        {
            using HttpClient client = factory.CreateClient();
            using HttpResponseMessage response = await client.PostAsync(
                new Uri("/connect/token", UriKind.Relative),
                new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["grant_type"] = "refresh_token",
                    ["client_id"] = "acme",
                    ["client_secret"] = distribution.BffClientSecret,
                    ["refresh_token"] = refreshToken,
                }),
                Token);
            string body = await response.Content.ReadAsStringAsync(Token);
            Assert.True(response.StatusCode == expected, $"{response.StatusCode}: {body}");
            return JsonDocument.Parse(body);
        }

        /// <summary>Runs the host's own sweep once, at the clock's time.</summary>
        private static async Task SweepAsync(StandaloneFactory factory)
        {
            using IServiceScope scope = factory.Services.CreateScope();
            await ActivatorUtilities.CreateInstance<SessionPruneJob>(scope.ServiceProvider).Execute(JobContext.Create());
        }

        /// <summary>Runs one operation on the session registry, in a scope of its own.</summary>
        private static async Task WithRegistryAsync(StandaloneFactory factory, Func<ISessionRegistry, Task> operation)
        {
            using IServiceScope scope = factory.Services.CreateScope();
            await operation(scope.ServiceProvider.GetRequiredService<ISessionRegistry>());
        }

        /// <summary>The user's one active session, failing the test when there is not exactly one.</summary>
        private static async Task<IdentitySession> SingleSessionAsync(StandaloneFactory factory, string userId)
        {
            using IServiceScope scope = factory.Services.CreateScope();
            return Assert.Single(await scope.ServiceProvider.GetRequiredService<ISessionRegistry>().GetActiveSessionsAsync(userId, Token));
        }

        /// <summary>A session's row as the store holds it now.</summary>
        private static async Task<IdentitySession> SessionAsync(StandaloneFactory factory, string sid)
        {
            using IServiceScope scope = factory.Services.CreateScope();
            return await scope.ServiceProvider.GetRequiredService<TellmaIdentityDbContext>()
                .Set<IdentitySession>().AsNoTracking().SingleAsync(session => session.Sid == sid, Token);
        }

        /// <summary>Asserts that an ended session's row still holds the end and the activity it was read with.</summary>
        private static async Task AssertUntouchedAsync(StandaloneFactory factory, IdentitySession ended)
        {
            Assert.NotNull(ended.TerminatedUtc);
            IdentitySession now = await SessionAsync(factory, ended.Sid);
            Assert.Equal(ended.TerminatedUtc, now.TerminatedUtc);
            Assert.Equal(ended.LastSeenUtc, now.LastSeenUtc);
        }

        /// <summary>
        ///     The execution context of a job run outside the scheduler. It answers the abort token
        ///     and nothing else, which is all the sweep reads.
        /// </summary>
        public class JobContext : DispatchProxy
        {
            /// <summary>Creates a context.</summary>
            /// <returns>The context.</returns>
            public static IJobExecutionContext Create()
            {
                return Create<IJobExecutionContext, JobContext>();
            }

            /// <inheritdoc />
            protected override object? Invoke(MethodInfo? targetMethod, object?[]? args)
            {
                return targetMethod?.Name == "get_" + nameof(IJobExecutionContext.CancellationToken)
                    ? Token
                    : throw new NotSupportedException($"The job read {targetMethod?.Name}, which a run outside the scheduler does not have.");
            }
        }
    }
}
