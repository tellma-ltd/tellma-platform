// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using OpenIddict.Abstractions;
using Serilog.Core;
using Serilog.Events;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Tellma.Identity.Data;
using Tellma.Identity.Data.Entities;
using Tellma.Identity.IntegrationTests.Infrastructure;
using Tellma.Identity.Services.Audit;
using Tellma.Identity.Services.Provisioning;

namespace Tellma.Identity.IntegrationTests.Api
{
    /// <summary>
    ///     The service-account API: the secret is returned exactly once, metadata never includes
    ///     it, a freshly created account can immediately obtain tokens, and an account is found only
    ///     for the distribution and the tenant that own it.
    /// </summary>
    [Collection(SqlServerCollectionDefinition.Name)]
    [Trait("Category", "Integration")]
    public sealed class ServiceAccountApiTests(SqlServerFixture fixture)
    {
        /// <summary>The tenant the accounts are created for.</summary>
        private const int Tenant = 17;

        /// <summary>Another tenant of the same distribution.</summary>
        private const int OtherTenant = 18;

        [Fact]
        public async Task Create_returns_the_secret_once_and_the_account_can_authenticate()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idsvcacct");
            using HttpClient client = factory.CreateClient();
            client.DefaultRequestHeaders.Authorization =
                new AuthenticationHeaderValue("Bearer", await GetIdentityScopeTokenAsync(factory));

            string[] resources = ["https://acme.app.tellma.com"];
            using HttpResponseMessage createResponse = await client.PostAsJsonAsync(
                new Uri("/api/identity/v1/service-accounts", UriKind.Relative),
                new { tenantId = Tenant, displayName = "Nightly job", resources },
                TestContext.Current.CancellationToken);

            Assert.Equal(HttpStatusCode.Created, createResponse.StatusCode);
            using var created = JsonDocument.Parse(
                await createResponse.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
            string clientId = created.RootElement.GetProperty("clientId").GetString()!;
            string clientSecret = created.RootElement.GetProperty("clientSecret").GetString()!;
            Assert.StartsWith("svc_", clientId, StringComparison.Ordinal);

            // The metadata endpoint never returns the secret.
            using HttpResponseMessage getResponse = await client.GetAsync(
                new Uri($"/api/identity/v1/service-accounts/{clientId}?tenantId={Tenant}", UriKind.Relative), TestContext.Current.CancellationToken);
            string metadata = await getResponse.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
            Assert.DoesNotContain(clientSecret, metadata, StringComparison.Ordinal);
            Assert.DoesNotContain("secret", metadata, StringComparison.OrdinalIgnoreCase);

            // The answer's Location addresses the account as its owner must: with its tenant.
            Assert.EndsWith($"/service-accounts/{clientId}?tenantId={Tenant}", createResponse.Headers.Location!.ToString(), StringComparison.Ordinal);

            // The account authenticates immediately with client credentials.
            using HttpResponseMessage tokenResponse = await client.PostAsync(
                new Uri("/connect/token", UriKind.Relative),
                new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["grant_type"] = "client_credentials",
                    ["client_id"] = clientId,
                    ["client_secret"] = clientSecret,
                    ["scope"] = "tellma_api",
                    ["resource"] = "https://acme.app.tellma.com",
                }),
                TestContext.Current.CancellationToken);
            Assert.True(tokenResponse.IsSuccessStatusCode,
                await tokenResponse.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        }

        [Fact]
        public async Task Another_distribution_cannot_read_or_delete_the_account()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idsvcacctown");

            // acme creates a service account.
            using HttpClient acmeClient = factory.CreateClient();
            acmeClient.DefaultRequestHeaders.Authorization =
                new AuthenticationHeaderValue("Bearer", await GetIdentityScopeTokenAsync(factory));
            using HttpResponseMessage createResponse = await acmeClient.PostAsJsonAsync(
                new Uri("/api/identity/v1/service-accounts", UriKind.Relative),
                new { tenantId = Tenant, displayName = "Acme job", resources = Array.Empty<string>() },
                TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.Created, createResponse.StatusCode);
            using var created = JsonDocument.Parse(
                await createResponse.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
            string clientId = created.RootElement.GetProperty("clientId").GetString()!;

            // beta — a different distribution with the same tellma_identity scope — must see 404
            // on both read and delete: the account belongs to acme.
            using HttpClient betaClient = factory.CreateClient();
            betaClient.DefaultRequestHeaders.Authorization =
                new AuthenticationHeaderValue("Bearer", await GetIdentityScopeTokenAsync(factory, slug: "beta"));

            using HttpResponseMessage foreignGet = await betaClient.GetAsync(
                new Uri($"/api/identity/v1/service-accounts/{clientId}?tenantId={Tenant}", UriKind.Relative), TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.NotFound, foreignGet.StatusCode);

            using HttpResponseMessage foreignDelete = await betaClient.DeleteAsync(
                new Uri($"/api/identity/v1/service-accounts/{clientId}?tenantId={Tenant}", UriKind.Relative), TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.NotFound, foreignDelete.StatusCode);

            // The owner still reads and deletes it.
            using HttpResponseMessage ownerGet = await acmeClient.GetAsync(
                new Uri($"/api/identity/v1/service-accounts/{clientId}?tenantId={Tenant}", UriKind.Relative), TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.OK, ownerGet.StatusCode);

            using HttpResponseMessage ownerDelete = await acmeClient.DeleteAsync(
                new Uri($"/api/identity/v1/service-accounts/{clientId}?tenantId={Tenant}", UriKind.Relative), TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.NoContent, ownerDelete.StatusCode);
        }

        [Fact]
        public async Task The_control_plane_administers_any_distributions_service_account()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(
                fixture,
                "idsvcacctop",
                new Dictionary<string, string?>
                {
                    ["TellmaIdentity:Seed:Clients:0:ClientId"] = "tellma-control-plane",
                    ["TellmaIdentity:Seed:Clients:0:Kind"] = "ControlPlane",
                    ["TellmaIdentity:Seed:Clients:0:ClientSecret"] = ControlPlaneSecret,
                });

            // acme creates a service account.
            using HttpClient acmeClient = factory.CreateClient();
            acmeClient.DefaultRequestHeaders.Authorization =
                new AuthenticationHeaderValue("Bearer", await GetIdentityScopeTokenAsync(factory));
            using HttpResponseMessage createResponse = await acmeClient.PostAsJsonAsync(
                new Uri("/api/identity/v1/service-accounts", UriKind.Relative),
                new { tenantId = Tenant, displayName = "Acme job", resources = Array.Empty<string>() },
                TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.Created, createResponse.StatusCode);
            using var created = JsonDocument.Parse(
                await createResponse.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
            string clientId = created.RootElement.GetProperty("clientId").GetString()!;

            // The control plane holds no distribution origin, so ownership scoping alone would
            // leave it — and therefore everyone — unable to clean the account up. Holding the
            // control-plane scope is what makes it the operator.
            // Its token is the one it asks for without a resource, carrying the control-plane
            // audience beside the management one. A token it narrowed to the management audience
            // alone holds the scope but not that audience, so it is an ordinary caller there and
            // finds nothing it does not own.
            using (HttpClient narrowedClient = factory.CreateClient())
            {
                narrowedClient.DefaultRequestHeaders.Authorization =
                    new AuthenticationHeaderValue("Bearer", await GetControlPlaneTokenAsync(factory, resource: "urn:tellma:identity"));
                using HttpResponseMessage narrowedGet = await narrowedClient.GetAsync(
                    new Uri($"/api/identity/v1/service-accounts/{clientId}?tenantId={Tenant}", UriKind.Relative), TestContext.Current.CancellationToken);
                Assert.Equal(HttpStatusCode.NotFound, narrowedGet.StatusCode);
            }

            using HttpClient operatorClient = factory.CreateClient();
            operatorClient.DefaultRequestHeaders.Authorization =
                new AuthenticationHeaderValue("Bearer", await GetControlPlaneTokenAsync(factory));

            using HttpResponseMessage operatorGet = await operatorClient.GetAsync(
                new Uri($"/api/identity/v1/service-accounts/{clientId}", UriKind.Relative), TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.OK, operatorGet.StatusCode);

            using HttpResponseMessage operatorDelete = await operatorClient.DeleteAsync(
                new Uri($"/api/identity/v1/service-accounts/{clientId}", UriKind.Relative), TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.NoContent, operatorDelete.StatusCode);
        }

        [Fact]
        public async Task Another_tenant_of_the_same_distribution_is_answered_as_for_an_unknown_id_and_the_refusal_is_audited()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idsvcaccttenant");
            using HttpClient client = factory.CreateClient();
            client.DefaultRequestHeaders.Authorization =
                new AuthenticationHeaderValue("Bearer", await GetIdentityScopeTokenAsync(factory));
            string clientId = await CreateAccountAsync(client, Tenant);

            // --- The account and an id nobody holds, both asked for as the other tenant's ---
            string unknownId = "svc_" + new string('A', clientId.Length - 4);
            foreach (HttpMethod method in (HttpMethod[])[HttpMethod.Get, HttpMethod.Delete])
            {
                (HttpStatusCode status, string body) = await SendAsync(client, method, clientId, OtherTenant);
                (HttpStatusCode unknownStatus, string unknownBody) = await SendAsync(client, method, unknownId, OtherTenant);

                Assert.Equal(HttpStatusCode.NotFound, status);
                Assert.Equal((unknownStatus, unknownBody), (status, body));
            }

            // --- Each refusal left one row naming both owners; the unknown id left none ---
            using (IServiceScope scope = factory.Services.CreateScope())
            {
                List<AuditEvent> rows = await scope.ServiceProvider.GetRequiredService<TellmaIdentityDbContext>().Set<AuditEvent>()
                    .Where(static row => row.Action == AuditActions.ServiceAccountRefused)
                    .OrderBy(static row => row.Id)
                    .ToListAsync(TestContext.Current.CancellationToken);
                Assert.Equal([clientId, clientId], rows.Select(static row => row.ClientId));
                Assert.All(rows, static row => Assert.Equal("failure", row.Outcome));
                Assert.Equal(
                    ["read", "delete"],
                    rows.Select(static row => JsonDocument.Parse(row.DetailsJson!).RootElement.GetProperty("operation").GetString()));
                JsonElement details = JsonDocument.Parse(rows[1].DetailsJson!).RootElement;
                Assert.Equal("acme-svc", details.GetProperty("requestedBy").GetString());
                Assert.Equal(OtherTenant, details.GetProperty("requestedTenantId").GetInt32());
                Assert.Equal(Tenant, details.GetProperty("ownerTenantId").GetInt32());
                Assert.Equal("https://acme.app.tellma.com", details.GetProperty("ownerOrigin").GetString());
            }

            // --- The delete changed nothing: the owner still reads the account, and deletes it ---
            Assert.Equal(HttpStatusCode.OK, (await SendAsync(client, HttpMethod.Get, clientId, Tenant)).Status);
            Assert.Equal(HttpStatusCode.NoContent, (await SendAsync(client, HttpMethod.Delete, clientId, Tenant)).Status);
            Assert.Equal(HttpStatusCode.NotFound, (await SendAsync(client, HttpMethod.Get, clientId, Tenant)).Status);
        }

        [Fact]
        public async Task A_distribution_names_a_positive_tenant_on_every_call()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idsvcacctnotenant");
            using HttpClient client = factory.CreateClient();
            client.DefaultRequestHeaders.Authorization =
                new AuthenticationHeaderValue("Bearer", await GetIdentityScopeTokenAsync(factory));
            string clientId = await CreateAccountAsync(client, Tenant);

            // --- A create without one, or with one no tenant has, registers nothing ---
            foreach (object body in (object[])[
                new { displayName = "No tenant" },
                new { tenantId = 0, displayName = "Zero" },
                new { tenantId = -1, displayName = "Negative" }])
            {
                using HttpResponseMessage refused = await client.PostAsJsonAsync(
                    new Uri("/api/identity/v1/service-accounts", UriKind.Relative), body, TestContext.Current.CancellationToken);
                Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
            }

            // --- A read or a delete without one is told so, whether or not the account exists ---
            foreach (HttpMethod method in (HttpMethod[])[HttpMethod.Get, HttpMethod.Delete])
            {
                foreach (string id in (string[])[clientId, "svc_unknown"])
                {
                    (HttpStatusCode status, string body) = await SendAsync(client, method, id, tenantId: null);
                    Assert.Equal(HttpStatusCode.BadRequest, status);
                    Assert.Contains("tenantId", body, StringComparison.Ordinal);
                    Assert.Equal(HttpStatusCode.BadRequest, (await SendAsync(client, method, id, tenantId: 0)).Status);
                }
            }

            Assert.Equal(HttpStatusCode.OK, (await SendAsync(client, HttpMethod.Get, clientId, Tenant)).Status);
        }

        [Fact]
        public async Task An_account_that_records_no_tenant_is_reachable_by_the_control_plane_alone()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(
                fixture,
                "idsvcacctuntagged",
                new Dictionary<string, string?>
                {
                    ["TellmaIdentity:Seed:Clients:0:ClientId"] = "tellma-control-plane",
                    ["TellmaIdentity:Seed:Clients:0:Kind"] = "ControlPlane",
                    ["TellmaIdentity:Seed:Clients:0:ClientSecret"] = ControlPlaneSecret,
                });
            using HttpClient client = factory.CreateClient();
            client.DefaultRequestHeaders.Authorization =
                new AuthenticationHeaderValue("Bearer", await GetIdentityScopeTokenAsync(factory));
            string clientId = await CreateAccountAsync(client, Tenant);
            string tagged = await CreateAccountAsync(client, Tenant);

            // --- The account as one created before tenants were recorded: its origin alone ---
            using (IServiceScope scope = factory.Services.CreateScope())
            {
                IOpenIddictApplicationManager manager = scope.ServiceProvider.GetRequiredService<IOpenIddictApplicationManager>();
                object application = (await manager.FindByClientIdAsync(clientId, TestContext.Current.CancellationToken))!;
                OpenIddictApplicationDescriptor descriptor = new();
                await manager.PopulateAsync(descriptor, application, TestContext.Current.CancellationToken);
                Assert.True(descriptor.Properties.Remove(TellmaClientProperties.TenantId));
                await manager.UpdateAsync(application, descriptor, TestContext.Current.CancellationToken);
            }

            // --- Its own distribution no longer finds it, whichever tenant it names ---
            Assert.Equal(HttpStatusCode.NotFound, (await SendAsync(client, HttpMethod.Get, clientId, Tenant)).Status);
            Assert.Equal(HttpStatusCode.NotFound, (await SendAsync(client, HttpMethod.Delete, clientId, Tenant)).Status);

            // --- The next start names it to the operator, and it alone ---
            CapturingLogSink logs = new();
            using (StandaloneFactory secondBoot = new())
            {
                foreach ((string key, string? value) in factory.ConfigurationOverrides)
                {
                    secondBoot.ConfigurationOverrides[key] = value;
                }

                secondBoot.ServiceOverrides.Add(services => services.AddSingleton<ILogEventSink>(logs));
                using HttpClient started = secondBoot.CreateClient();
            }

            string warning = Assert.Single(
                logs.Messages(LogEventLevel.Warning), static message => message.Contains("records no tenant", StringComparison.Ordinal));
            Assert.Contains(clientId, warning, StringComparison.Ordinal);
            Assert.DoesNotContain(tagged, warning, StringComparison.Ordinal);

            // --- The control plane reads that it records no tenant, and deletes it ---
            using HttpClient operatorClient = factory.CreateClient();
            operatorClient.DefaultRequestHeaders.Authorization =
                new AuthenticationHeaderValue("Bearer", await GetControlPlaneTokenAsync(factory));
            (HttpStatusCode status, string body) = await SendAsync(operatorClient, HttpMethod.Get, clientId, tenantId: null);
            Assert.Equal(HttpStatusCode.OK, status);
            using (var details = JsonDocument.Parse(body))
            {
                Assert.True(
                    !details.RootElement.TryGetProperty("tenantId", out JsonElement recorded) || recorded.ValueKind == JsonValueKind.Null, body);
            }

            // A tenant the control plane does name is held to, so a mistyped one deletes nothing.
            Assert.Equal(HttpStatusCode.NotFound, (await SendAsync(operatorClient, HttpMethod.Delete, clientId, Tenant)).Status);
            Assert.Equal(HttpStatusCode.NotFound, (await SendAsync(operatorClient, HttpMethod.Delete, tagged, OtherTenant)).Status);
            Assert.Equal(HttpStatusCode.NoContent, (await SendAsync(operatorClient, HttpMethod.Delete, clientId, tenantId: null)).Status);
            Assert.Equal(HttpStatusCode.NoContent, (await SendAsync(operatorClient, HttpMethod.Delete, tagged, Tenant)).Status);
        }

        [Fact]
        public async Task A_distribution_whose_move_is_not_finished_is_told_to_try_again()
        {
            CancellationToken cancellationToken = TestContext.Current.CancellationToken;
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idsvcacctmoving");
            using HttpClient client = factory.CreateClient();
            client.DefaultRequestHeaders.Authorization =
                new AuthenticationHeaderValue("Bearer", await GetIdentityScopeTokenAsync(factory));
            string clientId = await CreateAccountAsync(client, Tenant);
            const string NewOrigin = "https://acme.tellma.example";

            // --- The registrations as a move leaves them that stopped before the distribution's own clients ---
            int registered;
            using (IServiceScope scope = factory.Services.CreateScope())
            {
                IOpenIddictScopeManager scopes = scope.ServiceProvider.GetRequiredService<IOpenIddictScopeManager>();
                object api = (await scopes.FindByNameAsync("tellma_api", cancellationToken))!;
                OpenIddictScopeDescriptor audiences = new();
                await scopes.PopulateAsync(audiences, api, cancellationToken);
                audiences.Resources.Clear();
                await scopes.UpdateAsync(api, audiences, cancellationToken);

                IOpenIddictApplicationManager applications = scope.ServiceProvider.GetRequiredService<IOpenIddictApplicationManager>();
                object application = (await applications.FindByClientIdAsync(clientId, cancellationToken))!;
                OpenIddictApplicationDescriptor account = new();
                await applications.PopulateAsync(account, application, cancellationToken);
                account.Properties[TellmaClientProperties.Origin] = JsonSerializer.SerializeToElement(NewOrigin);
                await applications.UpdateAsync(application, account, cancellationToken);
                registered = (int)await applications.CountAsync(cancellationToken);
            }

            // --- No call is answered as if the account were gone, nor leaves one behind ---
            (HttpStatusCode status, string body) = await SendAsync(client, HttpMethod.Delete, clientId, Tenant);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, status);
            Assert.Equal((status, body), await SendAsync(client, HttpMethod.Delete, "svc_unknown", Tenant));
            Assert.Equal((status, body), await SendAsync(client, HttpMethod.Get, clientId, Tenant));
            using (HttpResponseMessage refused = await client.PostAsJsonAsync(
                new Uri("/api/identity/v1/service-accounts", UriKind.Relative),
                new { tenantId = Tenant, displayName = "Nightly job" },
                cancellationToken))
            {
                Assert.Equal(HttpStatusCode.ServiceUnavailable, refused.StatusCode);
            }

            // --- The move is finished: the delete finds the account, and no other was added ---
            using (IServiceScope scope = factory.Services.CreateScope())
            {
                Assert.Equal(
                    registered,
                    await scope.ServiceProvider.GetRequiredService<IOpenIddictApplicationManager>().CountAsync(cancellationToken));
                await scope.ServiceProvider.GetRequiredService<IClientProvisioningService>().CreateDistributionAsync(
                    "acme", new Uri(NewOrigin), backchannelLogoutUri: null, allowTokenExchange: false, cancellationToken);
            }

            Assert.Equal(HttpStatusCode.NoContent, (await SendAsync(client, HttpMethod.Delete, clientId, Tenant)).Status);
        }

        [Fact]
        public async Task Create_rejects_a_foreign_distribution_audience()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idsvcacctforeign");
            using HttpClient client = factory.CreateClient();
            client.DefaultRequestHeaders.Authorization =
                new AuthenticationHeaderValue("Bearer", await GetIdentityScopeTokenAsync(factory));

            // The caller (acme's backend) names a different distribution's origin as an audience.
            string[] resources = ["https://evil.app.tellma.com"];
            using HttpResponseMessage response = await client.PostAsJsonAsync(
                new Uri("/api/identity/v1/service-accounts", UriKind.Relative),
                new { tenantId = Tenant, displayName = "Cross-tenant job", resources },
                TestContext.Current.CancellationToken);

            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        }

        /// <summary>The seeded control-plane client's secret for the operator-path test.</summary>
        private const string ControlPlaneSecret = "control-plane-test-secret-0123456789";

        /// <summary>Creates a service account for a tenant and returns its client id.</summary>
        private static async Task<string> CreateAccountAsync(HttpClient client, int tenantId)
        {
            using HttpResponseMessage response = await client.PostAsJsonAsync(
                new Uri("/api/identity/v1/service-accounts", UriKind.Relative),
                new { tenantId, displayName = "Nightly job" },
                TestContext.Current.CancellationToken);
            string body = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
            Assert.True(response.StatusCode == HttpStatusCode.Created, body);
            using var created = JsonDocument.Parse(body);
            return created.RootElement.GetProperty("clientId").GetString()!;
        }

        /// <summary>Reads or deletes an account, naming a tenant or none, and returns the answer without its trace id.</summary>
        private static async Task<(HttpStatusCode Status, string Body)> SendAsync(
            HttpClient client, HttpMethod method, string clientId, int? tenantId)
        {
            string query = tenantId is null ? string.Empty : $"?tenantId={tenantId}";
            using HttpRequestMessage request = new(
                method, new Uri($"/api/identity/v1/service-accounts/{clientId}{query}", UriKind.Relative));
            using HttpResponseMessage response = await client.SendAsync(request, TestContext.Current.CancellationToken);
            string body = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
            if (response.IsSuccessStatusCode || body.Length == 0)
            {
                return (response.StatusCode, body);
            }

            // Every answer has a trace id of its own; what is compared is everything else.
            JsonObject problem = JsonNode.Parse(body)!.AsObject();
            _ = problem.Remove("traceId");
            return (response.StatusCode, problem.ToJsonString());
        }

        /// <summary>Obtains a token carrying both the control-plane and identity scopes, optionally naming a resource.</summary>
        private static async Task<string> GetControlPlaneTokenAsync(StandaloneFactory factory, string? resource = null)
        {
            Dictionary<string, string> parameters = new()
            {
                ["grant_type"] = "client_credentials",
                ["client_id"] = "tellma-control-plane",
                ["client_secret"] = ControlPlaneSecret,
                ["scope"] = "tellma_control_plane tellma_identity",
            };
            if (resource is not null)
            {
                parameters["resource"] = resource;
            }

            using HttpClient client = factory.CreateClient();
            using HttpResponseMessage response = await client.PostAsync(
                new Uri("/connect/token", UriKind.Relative),
                new FormUrlEncodedContent(parameters),
                TestContext.Current.CancellationToken);

            string body = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
            Assert.True(response.IsSuccessStatusCode, body);
            using var document = JsonDocument.Parse(body);
            return document.RootElement.GetProperty("access_token").GetString()!;
        }

        /// <summary>Provisions a distribution and obtains a token carrying the tellma_identity scope.</summary>
        private static async Task<string> GetIdentityScopeTokenAsync(StandaloneFactory factory, string slug = "acme")
        {
            DistributionClientCredentials distribution = await TestData.ProvisionDistributionAsync(factory, slug);

            using HttpClient client = factory.CreateClient();
            using HttpResponseMessage response = await client.PostAsync(
                new Uri("/connect/token", UriKind.Relative),
                new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["grant_type"] = "client_credentials",
                    ["client_id"] = distribution.ServiceClientId,
                    ["client_secret"] = distribution.ServiceClientSecret,
                    ["scope"] = "tellma_identity",
                    ["resource"] = "urn:tellma:identity",
                }),
                TestContext.Current.CancellationToken);

            using var document = JsonDocument.Parse(
                await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
            return document.RootElement.GetProperty("access_token").GetString()!;
        }
    }
}
