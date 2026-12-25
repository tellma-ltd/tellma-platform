// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using ModelContextProtocol.Client;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Tellma.Core.Mcp.IntegrationTests.Infrastructure;
using Tellma.Distro.Acme.Development;
using Tellma.Distro.Acme.TestSupport;

namespace Tellma.Core.Mcp.IntegrationTests.Endpoint
{
    /// <summary>
    ///     The endpoint's bearer rules and the request filter over Acme's composed host: a token for
    ///     another audience or another tenant, one naming a second audience, an expired one, one
    ///     without the API scope, an unlisted browser origin and a GET are refused; a valid token of a
    ///     non-member, a person or a service account, is answered as for a missing tenant; a service
    ///     account that is a member learns no tenant's name and has every call refused; and a member
    ///     deactivated while connected is refused by the next call, the write tools' included, while
    ///     the token is still valid.
    /// </summary>
    /// <param name="deployment">The deployment.</param>
    [Collection(McpSuite.Name)]
    [Trait("Category", "Integration")]
    public sealed class EndpointTests(McpDeployment deployment)
    {
        /// <summary>The live tenant.</summary>
        private const int Live = McpDeployment.LiveTenant;

        /// <summary>Another tenant of the deployment.</summary>
        private const int Other = McpDeployment.ReadOnlyTenant;

        /// <summary>A tenant the deployment does not have.</summary>
        private const int Missing = 9999;

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        [Fact]
        public async Task The_endpoint_refuses_another_audience_another_tenant_no_scope_a_foreign_origin_and_a_get()
        {
            using HttpClient client = deployment.Host.Server.CreateClient();
            string metadata = $"{AcmeMigrator.PublicOrigin}/.well-known/oauth-protected-resource/{Live}/mcp";

            // --- No token, and a token for the public API: a challenge naming the tenant's metadata ---
            using (HttpResponseMessage none = await PostAsync(client, Live, token: null))
            {
                Assert.Equal(HttpStatusCode.Unauthorized, none.StatusCode);
                Assert.Equal($"Bearer resource_metadata=\"{metadata}\"", none.Headers.WwwAuthenticate.ToString());
            }

            using (HttpResponseMessage origin = await PostAsync(client, Live, McpDeployment.UserToken(AcmeMigrator.PublicOrigin)))
            {
                Assert.Equal(HttpStatusCode.Unauthorized, origin.StatusCode);
                Assert.Equal($"Bearer error=\"invalid_token\", resource_metadata=\"{metadata}\"", origin.Headers.WwwAuthenticate.ToString());
            }

            // --- The live tenant's token at the other tenant ---
            using (HttpResponseMessage crossed = await PostAsync(client, Other, McpDeployment.UserToken(McpDeployment.Resource(Live))))
            {
                Assert.Equal(HttpStatusCode.Unauthorized, crossed.StatusCode);
                Assert.Contains($"/.well-known/oauth-protected-resource/{Other}/mcp", crossed.Headers.WwwAuthenticate.ToString(), StringComparison.Ordinal);
            }

            // --- A token naming a second audience beside the tenant's resource, at either tenant: invalid ---
            foreach (string[] audiences in (string[][])[[McpDeployment.Resource(Live), McpDeployment.Resource(Other)], [McpDeployment.Resource(Live), AcmeMigrator.PublicOrigin]])
            {
                foreach (int tenant in (int[])[Live, Other])
                {
                    using HttpResponseMessage doubled = await PostAsync(client, tenant, McpDeployment.UserToken(audiences));
                    Assert.Equal(HttpStatusCode.Unauthorized, doubled.StatusCode);
                    Assert.StartsWith("Bearer error=\"invalid_token\"", doubled.Headers.WwwAuthenticate.ToString(), StringComparison.Ordinal);
                }
            }

            // --- An expired token for the tenant's own resource: invalid ---
            using (HttpResponseMessage expired = await PostAsync(client, Live, McpDeployment.UserToken(McpDeployment.Resource(Live), expired: true)))
            {
                Assert.Equal(HttpStatusCode.Unauthorized, expired.StatusCode);
                Assert.StartsWith("Bearer error=\"invalid_token\"", expired.Headers.WwwAuthenticate.ToString(), StringComparison.Ordinal);
            }

            // --- No API scope: insufficient scope ---
            using (HttpResponseMessage scopeless = await PostAsync(client, Live, McpDeployment.UserToken(McpDeployment.Resource(Live), scope: "openid")))
            {
                Assert.Equal(HttpStatusCode.Forbidden, scopeless.StatusCode);
                Assert.StartsWith("Bearer error=\"insufficient_scope\", scope=\"tellma_api\"", scopeless.Headers.WwwAuthenticate.ToString(), StringComparison.Ordinal);
            }

            // --- An unlisted browser origin ---
            using (HttpResponseMessage foreign = await PostAsync(client, Live, McpDeployment.UserToken(McpDeployment.Resource(Live)), origin: "https://evil.example"))
            {
                Assert.Equal(HttpStatusCode.Forbidden, foreign.StatusCode);
                Assert.Contains("\"code\":\"forbidden\"", await foreign.Content.ReadAsStringAsync(Token), StringComparison.Ordinal);
            }

            // --- A GET: the stateless server streams nothing ---
            using (HttpRequestMessage request = new(HttpMethod.Get, McpDeployment.Endpoint(Live)))
            {
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", McpDeployment.UserToken(McpDeployment.Resource(Live)));
                request.Headers.Accept.ParseAdd("text/event-stream");
                using HttpResponseMessage get = await client.SendAsync(request, Token);
                Assert.Equal(HttpStatusCode.MethodNotAllowed, get.StatusCode);
            }

            // --- The tenant's metadata names the resource ---
            using HttpResponseMessage prm = await client.GetAsync(new Uri(metadata), Token);
            Assert.Equal(HttpStatusCode.OK, prm.StatusCode);
            using var document = JsonDocument.Parse(await prm.Content.ReadAsStringAsync(Token));
            Assert.Equal(McpDeployment.Resource(Live), document.RootElement.GetProperty("resource").GetString());
        }

        [Fact]
        public async Task A_member_service_account_s_valid_token_learns_no_tenant_s_name_and_every_call_is_refused_as_individual_required()
        {
            string token = McpDeployment.UserToken(McpDeployment.Resource(Live), subject: McpDeployment.EditorSubject, service: true);
            await using McpClient client = await McpDeployment.ConnectWithAsync(deployment.Host, Live, token);

            // The title is the distribution's display name alone, and the instructions name no tenant.
            Assert.DoesNotContain(" (", client.ServerInfo.Title, StringComparison.Ordinal);
            Assert.DoesNotContain("a live tenant", client.ServerInstructions, StringComparison.Ordinal);
            Assert.Equal("individual-required", McpCalls.Code(await McpCalls.RefusedAsync(client, McpToolNames.Describe)));
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public async Task A_non_member_s_valid_token_is_answered_by_a_tenant_as_by_one_that_does_not_exist(bool service)
        {
            string subject = service ? "acme-agent" : Guid.NewGuid().ToString();

            await AssertNoTenantAsync(Missing, McpDeployment.UserToken(McpDeployment.Resource(Missing), subject: subject, service: service));
            await AssertNoTenantAsync(Live, McpDeployment.UserToken(McpDeployment.Resource(Live), subject: subject, service: service));
            await AssertNoTenantAsync(Other, McpDeployment.UserToken(McpDeployment.Resource(Other), subject: subject, service: service));
        }

        [Fact]
        public async Task A_member_deactivated_while_connected_is_refused_by_the_next_call_though_the_token_is_still_valid()
        {
            const string Read = /*lang=json,strict*/ """{"entity":"gl.Center","select":"Id","top":1}""";
            string token = McpDeployment.UserToken(McpDeployment.Resource(Live), subject: McpDeployment.DeactivationSubject);
            await deployment.SetActiveAsync(AcmeDevelopmentPrincipals.SalesMember.Email, active: true);
            await using McpClient member = await McpDeployment.ConnectWithAsync(deployment.Host, Live, token);

            // --- Active: the member's read runs, and the host now holds the member's connection ---
            string before = await McpCalls.CallAsync(member, McpToolNames.Query, Read);
            Assert.Contains("returned: 1 rows from skip 0", before, StringComparison.Ordinal);

            // --- Deactivated in the tenant's database while the host runs: the same client's next call, same token, is refused ---
            await deployment.SetActiveAsync(AcmeDevelopmentPrincipals.SalesMember.Email, active: false);
            JsonObject next = await McpCalls.RefusedAsync(member, McpToolNames.Query, Read);
            Assert.Equal(404, next["status"]!.GetValue<int>());

            // --- From then on the same token finds no tenant, for a read, a write or a fresh connection ---
            await AssertNoTenantAsync(Live, token);
            HttpRequestException save = await Assert.ThrowsAsync<HttpRequestException>(() => McpCalls.RawAsync(
                member,
                McpToolNames.Save,
                $$"""{"entity":"gl.Center","entities":[{"id":0,"code":"MCP-DEACTIVATED","name1":"Never saved","centerType":"Sale","parentId":{{deployment.RootCenter}}}]}"""));
            Assert.Equal(HttpStatusCode.NotFound, save.StatusCode);
        }

        [Theory]
        [InlineData(null, null)]
        [InlineData(McpToolNames.Describe, "{}")]
        [InlineData(McpToolNames.Save, /*lang=json,strict*/ """{"entity":"core.User","entities":[{"id":0,"name1":"Never saved"}]}""")]
        public async Task A_member_deactivated_behind_a_held_connection_learns_nothing_from_an_answer_no_batch_stands_behind(string? tool, string? arguments)
        {
            // --- A member whose connection the host holds, as their read proves ---
            string token = McpDeployment.UserToken(McpDeployment.Resource(Live), subject: McpDeployment.DeactivationSubject);
            await deployment.SetActiveAsync(AcmeDevelopmentPrincipals.SalesMember.Email, active: true);
            await using McpClient member = await McpDeployment.ConnectWithAsync(deployment.Host, Live, token);
            _ = await McpCalls.CallAsync(member, McpToolNames.Query, /*lang=json,strict*/ """{"entity":"gl.Center","select":"Id","top":1}""");

            // --- Deactivated: the very next request, a handshake or a call that runs no batch, is refused ---
            await deployment.SetActiveAsync(AcmeDevelopmentPrincipals.SalesMember.Email, active: false);
            if (tool is null)
            {
                await AssertNoTenantAsync(Live, token);
            }
            else
            {
                JsonObject refused = await McpCalls.RefusedAsync(member, tool, arguments!);
                Assert.Equal("tenant-not-found", McpCalls.Code(refused));
            }
        }

        /// <summary>Asserts a token's initialize is answered as for a tenant that does not exist.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="token">The bearer token.</param>
        /// <returns>A task that completes when the assertions have run.</returns>
        private async Task AssertNoTenantAsync(int tenantId, string token)
        {
            using HttpClient client = deployment.Host.Server.CreateClient();
            using HttpResponseMessage response = await PostAsync(client, tenantId, token);
            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
            Assert.Contains("\"code\":\"tenant-not-found\"", await response.Content.ReadAsStringAsync(Token), StringComparison.Ordinal);
        }

        /// <summary>Posts an initialize request to a tenant's endpoint.</summary>
        /// <param name="client">The client.</param>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="token">The bearer token; null for none.</param>
        /// <param name="origin">The browser origin; null for a native client.</param>
        /// <returns>The response.</returns>
        private static async Task<HttpResponseMessage> PostAsync(HttpClient client, int tenantId, string? token, string? origin = null)
        {
            using HttpRequestMessage request = new(HttpMethod.Post, McpDeployment.Endpoint(tenantId))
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

            if (origin is not null)
            {
                request.Headers.Add("Origin", origin);
            }

            return await client.SendAsync(request, Token);
        }
    }
}
