// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using System.Net;
using System.Security.Cryptography;
using System.Text.Json;

namespace Tellma.Core.Mcp.IntegrationTests.Live
{
    /// <summary>
    ///     The bearer's trust in a running platform identity server, named by
    ///     <see cref="AuthorityVariable" />: its discovery document names itself as the issuer and a
    ///     key set the server signs with, and a token signed by any other key, or naming another
    ///     issuer, fails validation against them. Skipped, naming the variable, when it is not set.
    /// </summary>
    [Trait("Category", "Integration")]
    [Trait("Live", "true")]
    public sealed class LiveIssuerTests
    {
        /// <summary>The variable naming the identity server's authority, such as <c>https://id.example.com</c>.</summary>
        public const string AuthorityVariable = "TELLMA_MCP_LIVE_AUTHORITY";

        /// <summary>Why the cases are skipped without the variable.</summary>
        private const string SkipReason = "Set " + AuthorityVariable + " to a running platform identity server's authority to run the live issuer cases.";

        /// <summary>Whether a live identity server is named.</summary>
        public static bool HasAuthority => !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(AuthorityVariable));

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        [Fact(Skip = SkipReason, SkipUnless = nameof(HasAuthority), SkipType = typeof(LiveIssuerTests))]
        public async Task The_discovery_document_names_the_authority_as_issuer_and_publishes_signing_keys()
        {
            (string authority, JsonElement discovery, JsonWebKeySet keys) = await DiscoverAsync();

            Assert.Equal(authority, discovery.GetProperty("issuer").GetString()!.TrimEnd('/'));
            Assert.NotEmpty(keys.GetSigningKeys());
            Assert.All(keys.Keys, static key => Assert.False(string.IsNullOrEmpty(key.Kid)));
        }

        [Fact(Skip = SkipReason, SkipUnless = nameof(HasAuthority), SkipType = typeof(LiveIssuerTests))]
        public async Task A_token_the_server_did_not_sign_or_naming_another_issuer_fails_validation_against_its_keys()
        {
            (string authority, JsonElement discovery, JsonWebKeySet keys) = await DiscoverAsync();
            string issuer = discovery.GetProperty("issuer").GetString()!;
            TokenValidationParameters parameters = new()
            {
                ValidIssuer = issuer,
                ValidateAudience = false,
                IssuerSigningKeys = keys.GetSigningKeys(),
            };

            // --- Signed by a key of its own, under the live issuer's name: the signature fails ---
            using RSA rsa = RSA.Create(2048);
            RsaSecurityKey stranger = new(rsa) { KeyId = "stranger" };
            JsonWebTokenHandler handler = new();
            string forged = handler.CreateToken(new SecurityTokenDescriptor
            {
                Issuer = issuer,
                Expires = DateTime.UtcNow.AddMinutes(5),
                SigningCredentials = new SigningCredentials(stranger, SecurityAlgorithms.RsaSha256),
            });
            TokenValidationResult signature = await handler.ValidateTokenAsync(forged, parameters);
            Assert.False(signature.IsValid);

            // --- Naming another issuer: the issuer fails, whatever the key ---
            TokenValidationResult other = await handler.ValidateTokenAsync(
                handler.CreateToken(new SecurityTokenDescriptor
                {
                    Issuer = authority + "/elsewhere",
                    Expires = DateTime.UtcNow.AddMinutes(5),
                    SigningCredentials = new SigningCredentials(stranger, SecurityAlgorithms.RsaSha256),
                }),
                parameters);
            Assert.False(other.IsValid);
        }

        /// <summary>Reads the live server's discovery document and key set.</summary>
        /// <returns>The authority as configured, the discovery document and the key set.</returns>
        private static async Task<(string Authority, JsonElement Discovery, JsonWebKeySet Keys)> DiscoverAsync()
        {
            string authority = Environment.GetEnvironmentVariable(AuthorityVariable)!.TrimEnd('/');
            using HttpClient client = new();

            // --- The discovery document, then the key set it names ---
            using HttpResponseMessage response = await client.GetAsync(new Uri(authority + "/.well-known/openid-configuration"), Token);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync(Token));
            JsonElement discovery = document.RootElement.Clone();
            string jwks = await client.GetStringAsync(new Uri(discovery.GetProperty("jwks_uri").GetString()!), Token);
            return (authority, discovery, new JsonWebKeySet(jwks));
        }
    }
}
