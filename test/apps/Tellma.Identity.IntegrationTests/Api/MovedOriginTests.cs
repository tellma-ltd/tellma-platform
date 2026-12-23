// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using OpenIddict.Abstractions;
using System.Net;
using System.Text.Json;
using Tellma.Identity.Data;
using Tellma.Identity.Data.Entities;
using Tellma.Identity.IntegrationTests.Flows;
using Tellma.Identity.IntegrationTests.Infrastructure;
using Tellma.Identity.Services.Audit;
using Tellma.Identity.Services.Provisioning;
using Tellma.Identity.TestSupport;

namespace Tellma.Identity.IntegrationTests.Api
{
    /// <summary>
    ///     A distribution that moves to a new origin leaves nothing behind at the old one: the
    ///     control plane and the CLI can no longer name the old origin, nor a tenant under it, and
    ///     the new origin works for both. What was granted for the old origin before the move — a
    ///     refresh token, a code, a device code — is spent, also when the origin is used again, and
    ///     is never turned into a grant for the new one.
    /// </summary>
    [Collection(SqlServerCollectionDefinition.Name)]
    [Trait("Category", "Integration")]
    public sealed class MovedOriginTests(SqlServerFixture fixture)
    {
        private const string ControlPlaneId = "tellma-control-plane";
        private const string ControlPlaneSecret = "control-plane-test-secret-0123456789";
        private const string CliId = "tellma-cli";
        private const string CliRedirectUri = "http://127.0.0.1/callback";
        private const string OldOrigin = "https://acme.app.tellma.com";
        private const string NewOrigin = "https://acme.tellma.example";
        private const string OtherOrigin = "https://globex.app.tellma.com";

        /// <summary>The user whose grants are followed.</summary>
        private const string Email = "mona@example.com";

        /// <summary>The control plane and the CLI, the two kinds of client the distribution-origin list reaches.</summary>
        private static readonly Dictionary<string, string?> Seed = new()
        {
            ["TellmaIdentity:Seed:Clients:0:ClientId"] = ControlPlaneId,
            ["TellmaIdentity:Seed:Clients:0:Kind"] = "ControlPlane",
            ["TellmaIdentity:Seed:Clients:0:ClientSecret"] = ControlPlaneSecret,
            ["TellmaIdentity:Seed:Clients:1:ClientId"] = CliId,
            ["TellmaIdentity:Seed:Clients:1:DisplayName"] = "Tellma CLI",
            ["TellmaIdentity:Seed:Clients:1:Kind"] = "Cli",
            ["TellmaIdentity:Seed:Clients:1:RedirectUris:0"] = CliRedirectUri,
        };

        [Fact]
        public async Task The_old_origin_of_a_moved_distribution_is_refused_and_the_new_one_granted()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idmoved", Seed);
            await OnboardAsync(factory, OldOrigin);
            Assert.Equal(HttpStatusCode.OK, await ControlPlaneTokenStatusAsync(factory, OldOrigin));

            // Re-onboarding the distribution at its new origin moves it.
            await OnboardAsync(factory, NewOrigin);

            using (JsonDocument refused = await ControlPlaneTokenAsync(factory, OldOrigin))
            {
                Assert.Equal("invalid_target", refused.RootElement.GetProperty("error").GetString());
            }

            Assert.Equal(HttpStatusCode.OK, await ControlPlaneTokenStatusAsync(factory, NewOrigin));

            // The CLI is refused the old origin and a tenant under it before any interaction, and
            // is granted the new one (it is sent on to sign in).
            using OidcFlowClient flow = factory.CreateFlowClient();
            foreach (string resource in (string[])[OldOrigin, OldOrigin + "/17/mcp"])
            {
                using HttpResponseMessage response = await AuthorizeCliAsync(flow, resource);
                Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
                Assert.Contains(
                    "invalid_target",
                    await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken),
                    StringComparison.Ordinal);
            }

            using (HttpResponseMessage granted = await AuthorizeCliAsync(flow, NewOrigin + "/17/mcp"))
            {
                Assert.Equal(HttpStatusCode.Redirect, granted.StatusCode);
            }

            // The registrations agree: the list holds the new origin alone.
            using IServiceScope scope = factory.Services.CreateScope();
            IOpenIddictScopeManager scopes = scope.ServiceProvider.GetRequiredService<IOpenIddictScopeManager>();
            object api = (await scopes.FindByNameAsync("tellma_api", TestContext.Current.CancellationToken))!;
            Assert.Equal([NewOrigin], await scopes.GetResourcesAsync(api, TestContext.Current.CancellationToken));
        }

        [Fact]
        public async Task A_refresh_token_granted_before_the_move_is_spent_and_a_new_authorization_replaces_it()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idmovedrefresh", Seed);
            DistributionClientCredentials acme = await OnboardAsync(factory, OldOrigin);
            await OnboardAsync(factory, OtherOrigin, "globex");
            await TestData.CreateActiveUserAsync(factory, Email);
            using OidcFlowClient flow = factory.CreateFlowClient();

            // --- Before the move: one user's grants, for the origin, a tenant, and another distribution ---
            string bff = await BffRefreshTokenAsync(flow, acme.BffClientSecret, OldOrigin);
            string[] retired =
            [
                await CliRefreshTokenAsync(flow, OldOrigin),
                await CliRefreshTokenAsync(flow, OldOrigin + "/17/mcp"),
            ];
            string other = await CliRefreshTokenAsync(flow, OtherOrigin);

            // A rotation before the move makes the grant no younger.
            using (JsonDocument rotated = await flow.ExchangeAsync(Refresh(retired[0])))
            {
                retired[0] = rotated.RootElement.GetProperty("refresh_token").GetString()!;
            }

            DistributionClientCredentials moved = await OnboardAsync(factory, NewOrigin);

            // --- After it, the old grants renew nothing, name what they may ---
            foreach (string token in retired)
            {
                foreach (string? resource in (string?[])[null, OldOrigin, OldOrigin + "/17/mcp", NewOrigin, NewOrigin + "/17/mcp"])
                {
                    Assert.Equal("invalid_grant", await flow.ExchangeExpectingErrorAsync(Refresh(token, resource)));
                }
            }

            Dictionary<string, string> bffRefresh = Refresh(bff);
            bffRefresh["client_id"] = "acme";
            bffRefresh["client_secret"] = moved.BffClientSecret;
            Assert.Equal("invalid_grant", await flow.ExchangeExpectingErrorAsync(bffRefresh));

            // Each refusal is on record, with what was refused.
            using (IServiceScope scope = factory.Services.CreateScope())
            {
                List<AuditEvent> rows = await scope.ServiceProvider.GetRequiredService<TellmaIdentityDbContext>().Set<AuditEvent>()
                    .Where(static row => row.Action == AuditActions.RetiredGrantRefused)
                    .OrderBy(static row => row.Id)
                    .ToListAsync(TestContext.Current.CancellationToken);
                Assert.Equal(11, rows.Count);
                Assert.Equal((CliId, "acme"), (rows[0].ClientId, rows[^1].ClientId));
                Assert.All(rows, static row => Assert.NotNull(row.Subject));
                using var details = JsonDocument.Parse(rows[5].DetailsJson!);
                Assert.Equal(OldOrigin + "/17/mcp", details.RootElement.GetProperty("resource").GetString());
            }

            // --- The same user's grant for another distribution, on the same authorization, stands ---
            using (JsonDocument unrelated = await flow.ExchangeAsync(Refresh(other)))
            {
                Assert.Equal([OtherOrigin], Audiences(unrelated));
            }

            // --- A new authorization reaches the new origin, and renews ---
            using JsonDocument fresh = await CliTokensAsync(flow, NewOrigin);
            using JsonDocument renewed = await flow.ExchangeAsync(Refresh(fresh.RootElement.GetProperty("refresh_token").GetString()!));
            Assert.Equal([NewOrigin], Audiences(renewed));

            // What the server keeps on the grant reaches neither the client nor the distribution.
            foreach (string name in (string[])["access_token", "id_token"])
            {
                using JsonDocument payload = ClientCredentialsTests.DecodeJwtPayload(fresh.RootElement.GetProperty(name).GetString()!);
                Assert.DoesNotContain("origin_sequence", payload.RootElement.GetRawText(), StringComparison.Ordinal);
            }
        }

        [Fact]
        public async Task An_exchange_begun_before_the_move_yields_no_grant_after_it()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idmovedcode", Seed);
            DistributionClientCredentials acme = await OnboardAsync(factory, OldOrigin);
            await TestData.CreateActiveUserAsync(factory, Email);
            using OidcFlowClient flow = factory.CreateFlowClient();

            // --- Begun before: a code, a pushed request, an approved device code, and one still waiting for approval ---
            Dictionary<string, string> code = await CliCodeAsync(flow, OldOrigin);
            (string approved, string approvedUserCode) = await DeviceCodeAsync(factory, OldOrigin);
            Assert.Equal(HttpStatusCode.Redirect, await ApproveAsync(flow, approvedUserCode));
            (string waiting, string waitingUserCode) = await DeviceCodeAsync(factory, OldOrigin + "/17/mcp");
            string pushed = await flow.PushAuthorizationRequestAsync(new Dictionary<string, string>
            {
                ["client_id"] = "acme",
                ["client_secret"] = acme.BffClientSecret,
                ["redirect_uri"] = OldOrigin + "/signin-oidc",
                ["response_type"] = "code",
                ["scope"] = "openid offline_access tellma_api",
                ["code_challenge"] = OidcFlowClient.CreatePkcePair().Challenge,
                ["code_challenge_method"] = "S256",
            });

            await OnboardAsync(factory, NewOrigin);

            // --- After: neither exchange redeems, and the approval is refused where the user sees it ---
            Assert.Equal("invalid_grant", await flow.ExchangeExpectingErrorAsync(code));
            Assert.Equal("invalid_grant", await flow.ExchangeExpectingErrorAsync(Device(approved)));
            using (HttpResponseMessage authorize = await flow.Browser.GetAsync(
                new Uri("/connect/authorize?client_id=acme&request_uri=" + Uri.EscapeDataString(pushed), UriKind.Relative),
                TestContext.Current.CancellationToken))
            {
                // The request names a callback at the old origin, which the client no longer has.
                Assert.Equal(HttpStatusCode.BadRequest, authorize.StatusCode);
                Assert.Null(authorize.Headers.Location);
            }

            Assert.Equal(HttpStatusCode.OK, await ApproveAsync(flow, waitingUserCode));
            Assert.Equal("authorization_pending", await flow.ExchangeExpectingErrorAsync(Device(waiting)));

            // --- Nor does the origin's return make the request that waited a newer one ---
            await OnboardAsync(factory, OldOrigin);
            Assert.Equal(HttpStatusCode.OK, await ApproveAsync(flow, waitingUserCode));
            Assert.Equal("authorization_pending", await flow.ExchangeExpectingErrorAsync(Device(waiting)));
            Assert.Equal("invalid_grant", await flow.ExchangeExpectingErrorAsync(Device(approved)));
            Assert.Equal("invalid_grant", await flow.ExchangeExpectingErrorAsync(code));

            // --- A device that asks now is served ---
            (string current, string currentUserCode) = await DeviceCodeAsync(factory, OldOrigin);
            Assert.Equal(HttpStatusCode.Redirect, await ApproveAsync(flow, currentUserCode));
            using JsonDocument tokens = await flow.ExchangeAsync(Device(current));
            Assert.Equal([OldOrigin], Audiences(tokens));
        }

        [Fact]
        public async Task An_origin_used_again_revives_no_grant_and_keeps_those_made_since()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idmovedback", Seed);
            await OnboardAsync(factory, OldOrigin);
            await TestData.CreateActiveUserAsync(factory, Email);
            using OidcFlowClient flow = factory.CreateFlowClient();
            string before = await CliRefreshTokenAsync(flow, OldOrigin);

            await OnboardAsync(factory, NewOrigin);
            string between = await CliRefreshTokenAsync(flow, NewOrigin);
            await OnboardAsync(factory, OldOrigin);

            Assert.Equal("invalid_grant", await flow.ExchangeExpectingErrorAsync(Refresh(before)));
            Assert.Equal("invalid_grant", await flow.ExchangeExpectingErrorAsync(Refresh(between)));

            // A start that converges the same registration again spends nothing.
            string since = await CliRefreshTokenAsync(flow, OldOrigin);
            await OnboardAsync(factory, OldOrigin);
            using JsonDocument renewed = await flow.ExchangeAsync(Refresh(since));
            Assert.Equal([OldOrigin], Audiences(renewed));
        }

        [Fact]
        public async Task An_origin_two_distributions_share_keeps_its_grants_until_the_last_one_leaves()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idmovedshared", Seed);
            await OnboardAsync(factory, OldOrigin);
            await OnboardAsync(factory, OldOrigin, "twin");
            await TestData.CreateActiveUserAsync(factory, Email);
            using OidcFlowClient flow = factory.CreateFlowClient();
            string token = await CliRefreshTokenAsync(flow, OldOrigin);

            await OnboardAsync(factory, NewOrigin);
            using (JsonDocument kept = await flow.ExchangeAsync(Refresh(token)))
            {
                Assert.Equal([OldOrigin], Audiences(kept));
                token = kept.RootElement.GetProperty("refresh_token").GetString()!;
            }

            await OnboardAsync(factory, "https://twin.tellma.example", "twin");
            Assert.Equal("invalid_grant", await flow.ExchangeExpectingErrorAsync(Refresh(token)));
        }

        /// <summary>Onboards a distribution at an origin, or moves it there.</summary>
        private static async Task<DistributionClientCredentials> OnboardAsync(
            StandaloneFactory factory, string origin, string slug = "acme")
        {
            using IServiceScope scope = factory.Services.CreateScope();
            return await scope.ServiceProvider.GetRequiredService<IClientProvisioningService>().CreateDistributionAsync(
                slug, new Uri(origin), backchannelLogoutUri: null, allowTokenExchange: false, TestContext.Current.CancellationToken);
        }

        /// <summary>
        ///     Follows an authorization request to its code, signing the user in when the browser has
        ///     no session yet.
        /// </summary>
        private static async Task<string> CodeAsync(OidcFlowClient flow, string authorizeUrl)
        {
            using HttpResponseMessage first = await flow.Browser.GetAsync(
                new Uri(authorizeUrl, UriKind.Relative), TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.Redirect, first.StatusCode);
            string location = first.Headers.Location!.ToString();
            if (!location.Contains("code=", StringComparison.Ordinal))
            {
                string returnUrl = await flow.SignInWithEmailCodeAsync(Email, location);
                using HttpResponseMessage second = await flow.Browser.GetAsync(
                    new Uri(returnUrl, UriKind.RelativeOrAbsolute), TestContext.Current.CancellationToken);
                location = second.Headers.Location!.ToString();
            }

            return (string?)QueryHelpers.ParseQuery(new Uri(location).Query)["code"]
                ?? throw new InvalidOperationException("No code returned: " + location);
        }

        /// <summary>Authorizes the CLI for one resource and returns the token request that redeems the code.</summary>
        private static async Task<Dictionary<string, string>> CliCodeAsync(OidcFlowClient flow, string resource)
        {
            (string verifier, string challenge) = OidcFlowClient.CreatePkcePair();
            string code = await CodeAsync(flow, QueryHelpers.AddQueryString("/connect/authorize", new Dictionary<string, string?>
            {
                ["client_id"] = CliId,
                ["redirect_uri"] = CliRedirectUri,
                ["response_type"] = "code",
                ["scope"] = "openid offline_access tellma_api",
                ["code_challenge"] = challenge,
                ["code_challenge_method"] = "S256",
                ["resource"] = resource,
            }));
            return new Dictionary<string, string>
            {
                ["grant_type"] = "authorization_code",
                ["client_id"] = CliId,
                ["code"] = code,
                ["redirect_uri"] = CliRedirectUri,
                ["code_verifier"] = verifier,
            };
        }

        /// <summary>Signs the CLI in for one resource and returns its tokens.</summary>
        private static async Task<JsonDocument> CliTokensAsync(OidcFlowClient flow, string resource)
        {
            return await flow.ExchangeAsync(await CliCodeAsync(flow, resource));
        }

        /// <summary>Signs the CLI in for one resource and returns its refresh token.</summary>
        private static async Task<string> CliRefreshTokenAsync(OidcFlowClient flow, string resource)
        {
            using JsonDocument tokens = await CliTokensAsync(flow, resource);
            return tokens.RootElement.GetProperty("refresh_token").GetString()!;
        }

        /// <summary>Signs the acme BFF client in, naming no resource, as a distribution does, and returns its refresh token.</summary>
        private static async Task<string> BffRefreshTokenAsync(OidcFlowClient flow, string secret, string origin)
        {
            (string verifier, string challenge) = OidcFlowClient.CreatePkcePair();
            string requestUri = await flow.PushAuthorizationRequestAsync(new Dictionary<string, string>
            {
                ["client_id"] = "acme",
                ["client_secret"] = secret,
                ["redirect_uri"] = origin + "/signin-oidc",
                ["response_type"] = "code",
                ["scope"] = "openid offline_access tellma_api",
                ["code_challenge"] = challenge,
                ["code_challenge_method"] = "S256",
            });
            string code = await CodeAsync(flow, "/connect/authorize?client_id=acme&request_uri=" + Uri.EscapeDataString(requestUri));
            using JsonDocument tokens = await flow.ExchangeAsync(new Dictionary<string, string>
            {
                ["grant_type"] = "authorization_code",
                ["client_id"] = "acme",
                ["client_secret"] = secret,
                ["code"] = code,
                ["redirect_uri"] = origin + "/signin-oidc",
                ["code_verifier"] = verifier,
            });
            Assert.Equal([origin], Audiences(tokens));
            return tokens.RootElement.GetProperty("refresh_token").GetString()!;
        }

        /// <summary>Requests a device code for the CLI naming one resource.</summary>
        private static async Task<(string DeviceCode, string UserCode)> DeviceCodeAsync(StandaloneFactory factory, string resource)
        {
            using HttpClient client = factory.CreateClient();
            using HttpResponseMessage response = await client.PostAsync(
                new Uri("/connect/device", UriKind.Relative),
                new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["client_id"] = CliId,
                    ["scope"] = "openid offline_access tellma_api",
                    ["resource"] = resource,
                }),
                TestContext.Current.CancellationToken);
            string body = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
            Assert.True(response.IsSuccessStatusCode, body);
            using var device = JsonDocument.Parse(body);
            return (device.RootElement.GetProperty("device_code").GetString()!, device.RootElement.GetProperty("user_code").GetString()!);
        }

        /// <summary>
        ///     Approves a user code in the signed-in browser and returns the answer's status: a
        ///     redirect when the device was granted its tokens, the page again when it was refused.
        /// </summary>
        private static async Task<HttpStatusCode> ApproveAsync(OidcFlowClient flow, string userCode)
        {
            using HttpResponseMessage page = await flow.Browser.GetAsync(
                new Uri("/connect/verify?user_code=" + Uri.EscapeDataString(userCode), UriKind.Relative),
                TestContext.Current.CancellationToken);
            using HttpResponseMessage answer = await ConsentTests.AcceptAsync(flow, page);
            if (answer.StatusCode == HttpStatusCode.OK)
            {
                Assert.Contains(
                    "no longer in use",
                    await answer.Content.ReadAsStringAsync(TestContext.Current.CancellationToken),
                    StringComparison.Ordinal);
            }

            return answer.StatusCode;
        }

        /// <summary>A token request that polls for a device code's tokens.</summary>
        private static Dictionary<string, string> Device(string deviceCode)
        {
            return new Dictionary<string, string>
            {
                ["grant_type"] = "urn:ietf:params:oauth:grant-type:device_code",
                ["client_id"] = CliId,
                ["device_code"] = deviceCode,
            };
        }

        /// <summary>A refresh request from the CLI, optionally naming a resource.</summary>
        private static Dictionary<string, string> Refresh(string refreshToken, string? resource = null)
        {
            Dictionary<string, string> parameters = new()
            {
                ["grant_type"] = "refresh_token",
                ["client_id"] = CliId,
                ["refresh_token"] = refreshToken,
            };
            if (resource is not null)
            {
                parameters["resource"] = resource;
            }

            return parameters;
        }

        /// <summary>The access token's audiences.</summary>
        private static string[] Audiences(JsonDocument tokens)
        {
            using JsonDocument payload = ClientCredentialsTests.DecodeJwtPayload(
                tokens.RootElement.GetProperty("access_token").GetString()!);
            return ClientCredentialsTests.ReadSingleOrArray(payload.RootElement, "aud");
        }

        /// <summary>Requests a control-plane token naming a distribution's origin, and returns its status.</summary>
        private static async Task<HttpStatusCode> ControlPlaneTokenStatusAsync(StandaloneFactory factory, string resource)
        {
            using HttpResponseMessage response = await PostControlPlaneTokenRequestAsync(factory, resource);
            return response.StatusCode;
        }

        /// <summary>Requests a control-plane token naming a distribution's origin, and returns the response body.</summary>
        private static async Task<JsonDocument> ControlPlaneTokenAsync(StandaloneFactory factory, string resource)
        {
            using HttpResponseMessage response = await PostControlPlaneTokenRequestAsync(factory, resource);
            return JsonDocument.Parse(await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        }

        /// <summary>Posts a control-plane client-credentials request naming one resource.</summary>
        private static async Task<HttpResponseMessage> PostControlPlaneTokenRequestAsync(StandaloneFactory factory, string resource)
        {
            using HttpClient client = factory.CreateClient();
            return await client.PostAsync(
                new Uri("/connect/token", UriKind.Relative),
                new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["grant_type"] = "client_credentials",
                    ["client_id"] = ControlPlaneId,
                    ["client_secret"] = ControlPlaneSecret,
                    ["scope"] = "tellma_control_plane",
                    ["resource"] = resource,
                }),
                TestContext.Current.CancellationToken);
        }

        /// <summary>Starts a CLI authorization naming one resource, without a session.</summary>
        private static async Task<HttpResponseMessage> AuthorizeCliAsync(OidcFlowClient flow, string resource)
        {
            (_, string challenge) = OidcFlowClient.CreatePkcePair();
            string url = QueryHelpers.AddQueryString("/connect/authorize", new Dictionary<string, string?>
            {
                ["client_id"] = CliId,
                ["redirect_uri"] = CliRedirectUri,
                ["response_type"] = "code",
                ["scope"] = "openid tellma_api",
                ["code_challenge"] = challenge,
                ["code_challenge_method"] = "S256",
                ["resource"] = resource,
            });
            return await flow.Browser.GetAsync(new Uri(url, UriKind.Relative), TestContext.Current.CancellationToken);
        }
    }
}
