// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;
using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Tellma.Core.AspNetCore;
using Tellma.Core.Mcp.IntegrationTests.Infrastructure;
using Tellma.Distro.Acme.TestSupport;

namespace Tellma.Core.Mcp.IntegrationTests.Live
{
    /// <summary>
    ///     The tenant MCP server's trust in a running platform identity server, named by
    ///     <see cref="AuthorityVariable" />: the server's discovery document names itself as the issuer
    ///     and a key set it signs with; and Acme's web host, its bearer pointed at that server, answers
    ///     the tenant endpoint's own challenge, naming the tenant's resource metadata, to a request
    ///     without a token, to a token under the live issuer's name signed by another key, and to a
    ///     token naming another issuer. Skipped, naming the variable, when it is not set.
    /// </summary>
    [Trait("Category", "Integration")]
    [Trait("Live", "true")]
    public sealed class LiveIssuerTests
    {
        /// <summary>The variable naming the identity server's authority, such as <c>https://id.example.com</c>.</summary>
        public const string AuthorityVariable = "TELLMA_MCP_LIVE_AUTHORITY";

        /// <summary>Why the cases are skipped without the variable.</summary>
        private const string SkipReason = "Set " + AuthorityVariable + " to a running platform identity server's authority to run the live issuer cases.";

        /// <summary>The tenant whose endpoint the host case calls.</summary>
        private const int Tenant = McpDeployment.LiveTenant;

        /// <summary>Whether a live identity server is named.</summary>
        public static bool HasAuthority => !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(AuthorityVariable));

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        /// <summary>The authority as configured, without a trailing slash.</summary>
        private static string Authority => Environment.GetEnvironmentVariable(AuthorityVariable)!.Trim().TrimEnd('/');

        [Fact(Skip = SkipReason, SkipUnless = nameof(HasAuthority), SkipType = typeof(LiveIssuerTests))]
        public async Task The_discovery_document_names_the_authority_as_issuer_and_publishes_signing_keys()
        {
            (JsonElement discovery, JsonWebKeySet keys) = await DiscoverAsync();

            Assert.Equal(Authority, discovery.GetProperty("issuer").GetString()!.TrimEnd('/'));
            Assert.NotEmpty(keys.GetSigningKeys());
            Assert.All(keys.Keys, static key => Assert.False(string.IsNullOrEmpty(key.Kid)));
        }

        [Fact(Skip = SkipReason, SkipUnless = nameof(HasAuthority), SkipType = typeof(LiveIssuerTests))]
        public async Task The_tenant_endpoint_trusting_the_live_issuer_challenges_a_missing_a_forged_and_a_foreign_token()
        {
            (JsonElement discovery, _) = await DiscoverAsync();
            string issuer = discovery.GetProperty("issuer").GetString()!;
            string metadata = $"{AcmeMigrator.PublicOrigin}/.well-known/oauth-protected-resource/{Tenant}/mcp";

            // --- A deployment of Acme whose bearer reads its metadata and keys from the live server ---
            SqlServerFixture sql = new();
            await sql.InitializeAsync();
            try
            {
                AcmeMigrator acme = new(sql, "mcp_live");
                _ = await acme.MigrateAsync();
                using HttpClient backchannel = new();
                await using AcmeHost host = await AcmeHost.StartAsync(acme.Values, new AcmeHostOptions
                {
                    Services = services => _ = services.PostConfigure<JwtBearerOptions>(TellmaAuthentication.BearerScheme, bearer =>
                    {
                        // Registered after the framework's own, so this manager replaces the one it
                        // built over the in-process engine and the test server.
                        bearer.Authority = Authority;
                        bearer.MetadataAddress = Authority + "/.well-known/openid-configuration";
                        bearer.ConfigurationManager = new ConfigurationManager<OpenIdConnectConfiguration>(
                            bearer.MetadataAddress,
                            new OpenIdConnectConfigurationRetriever(),
                            new HttpDocumentRetriever(backchannel) { RequireHttps = bearer.MetadataAddress.StartsWith("https://", StringComparison.OrdinalIgnoreCase) });
                    }),
                });
                using HttpClient client = host.Server.CreateClient();

                // --- No token: the challenge names the tenant's metadata and no error ---
                using (HttpResponseMessage none = await PostAsync(client, token: null))
                {
                    Assert.Equal(HttpStatusCode.Unauthorized, none.StatusCode);
                    Assert.Equal($"Bearer resource_metadata=\"{metadata}\"", none.Headers.WwwAuthenticate.ToString());
                }

                // --- Under the live issuer's name, signed by a key it never published: invalid ---
                using RSA rsa = RSA.Create(2048);
                RsaSecurityKey stranger = new(rsa) { KeyId = "stranger" };
                using (HttpResponseMessage forged = await PostAsync(client, Forge(issuer, stranger)))
                {
                    Assert.Equal(HttpStatusCode.Unauthorized, forged.StatusCode);
                    Assert.Equal($"Bearer error=\"invalid_token\", resource_metadata=\"{metadata}\"", forged.Headers.WwwAuthenticate.ToString());
                }

                // --- Naming another issuer: invalid, whatever the key ---
                using (HttpResponseMessage foreign = await PostAsync(client, Forge(Authority + "/elsewhere", stranger)))
                {
                    Assert.Equal(HttpStatusCode.Unauthorized, foreign.StatusCode);
                    Assert.Equal($"Bearer error=\"invalid_token\", resource_metadata=\"{metadata}\"", foreign.Headers.WwwAuthenticate.ToString());
                }
            }
            finally
            {
                // The pooled connections hold the deployment's databases open; the drop must not wait on them.
                SqlConnection.ClearAllPools();
                await sql.DisposeAsync();
            }
        }

        /// <summary>Reads the live server's discovery document and key set.</summary>
        /// <returns>The discovery document and the key set.</returns>
        private static async Task<(JsonElement Discovery, JsonWebKeySet Keys)> DiscoverAsync()
        {
            using HttpClient client = new();

            // --- The discovery document, then the key set it names ---
            using HttpResponseMessage response = await client.GetAsync(new Uri(Authority + "/.well-known/openid-configuration"), Token);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync(Token));
            JsonElement discovery = document.RootElement.Clone();
            string jwks = await client.GetStringAsync(new Uri(discovery.GetProperty("jwks_uri").GetString()!), Token);
            return (discovery, new JsonWebKeySet(jwks));
        }

        /// <summary>An access token for the tenant's MCP server, as the identity server would shape it, signed by a key of the test's own.</summary>
        /// <param name="issuer">The issuer it names.</param>
        /// <param name="key">The key that signs it.</param>
        /// <returns>The token.</returns>
        private static string Forge(string issuer, SecurityKey key)
        {
            DateTime now = DateTime.UtcNow;
            return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
            {
                Issuer = issuer,
                Claims = new Dictionary<string, object>
                {
                    ["sub"] = McpDeployment.AdministratorSubject,
                    ["azp"] = "claude-code",
                    ["aud"] = McpDeployment.Resource(Tenant),
                    ["scope"] = "tellma_api",
                    ["tellma_kind"] = "individual",
                    ["auth_time"] = new DateTimeOffset(now.AddMinutes(-1)).ToUnixTimeSeconds(),
                },
                IssuedAt = now,
                NotBefore = now.AddMinutes(-1),
                Expires = now.AddMinutes(10),
                TokenType = "at+jwt",
                SigningCredentials = new SigningCredentials(key, SecurityAlgorithms.RsaSha256),
            });
        }

        /// <summary>Posts an initialize request to the tenant's endpoint.</summary>
        /// <param name="client">The client.</param>
        /// <param name="token">The bearer token; null for none.</param>
        /// <returns>The response.</returns>
        private static async Task<HttpResponseMessage> PostAsync(HttpClient client, string? token)
        {
            using HttpRequestMessage request = new(HttpMethod.Post, McpDeployment.Endpoint(Tenant))
            {
                Content = new StringContent(
                    /*lang=json,strict*/ """{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"tests","version":"1.0"}}}""",
                    Encoding.UTF8,
                    "application/json"),
            };
            request.Headers.Accept.ParseAdd("application/json");
            request.Headers.Accept.ParseAdd("text/event-stream");
            if (token is not null)
            {
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            }

            return await client.SendAsync(request, Token);
        }
    }
}
