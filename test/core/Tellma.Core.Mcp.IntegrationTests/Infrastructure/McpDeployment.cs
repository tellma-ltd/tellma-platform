// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using ModelContextProtocol.Client;
using System.Globalization;
using System.Security.Cryptography;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.AspNetCore;
using Tellma.Core.Mcp.Confirmations;
using Tellma.Distro.Acme.Development;
using Tellma.Distro.Acme.TestSupport;

namespace Tellma.Core.Mcp.IntegrationTests.Infrastructure
{
    /// <summary>The collection every class over the deployment joins, so they share it and run one at a time.</summary>
    [CollectionDefinition(Name)]
    public sealed class McpSuite : ICollectionFixture<McpDeployment>
    {
        /// <summary>The collection's name.</summary>
        public const string Name = "mcp-suite";
    }

    /// <summary>
    ///     The suite's deployment of the reference distribution: a catalog and its tenants made by
    ///     Acme's migrator from an empty server, and two Acme web hosts over them on test servers.
    ///     <list type="bullet">
    ///         <item>
    ///             The live tenant, seeded by Development's sample data, holds the administrator, the
    ///             centers reader (a read filtered to some centers, no save) and the sales member,
    ///             deactivated before either host starts.
    ///         </item>
    ///         <item>The sandbox tenant is set <c>ReadOnly</c> before either host starts.</item>
    ///         <item>
    ///             Both hosts trust a test issuer beside their engine, share one data-protection key
    ///             ring, and issue and check confirmations over one fake clock, each with its own
    ///             record of the tokens it honoured; the suite's feature adds a warning a center's
    ///             code raises.
    ///         </item>
    ///     </list>
    /// </summary>
    public sealed class McpDeployment : IAsyncLifetime
    {
        /// <summary>The live tenant Development seeds.</summary>
        public const int LiveTenant = 1;

        /// <summary>The sandbox tenant Development seeds, set read-only for the suite.</summary>
        public const int ReadOnlyTenant = AcmeDevelopmentPrincipals.SandboxTenantId;

        /// <summary>The subject the migrator binds Acme's Development administrator to.</summary>
        public const string AdministratorSubject = "00000000-0000-0000-0000-000000000001";

        /// <summary>The issuer of the suite's tokens, which the hosts trust beside their engine.</summary>
        private const string TestIssuer = "https://mcp-suite.test";

        /// <summary>The key the test issuer signs with.</summary>
        private static readonly RsaSecurityKey SigningKey = new(RSA.Create(2048)) { KeyId = "mcp-suite" };

        /// <summary>The server every database of the deployment lives on.</summary>
        private readonly SqlServerFixture _sql = new();

        /// <summary>The folder of the key ring both hosts share.</summary>
        private readonly string _keyRing = Path.Combine(Path.GetTempPath(), "tellma-mcp-suite-" + Guid.NewGuid().ToString("N"));

        /// <summary>The deployment's migrator; null until initialized.</summary>
        private AcmeMigrator? _acme;

        /// <summary>The first host; null until started.</summary>
        private AcmeHost? _first;

        /// <summary>The second host; null until started.</summary>
        private AcmeHost? _second;

        /// <summary>The clock both hosts issue and check confirmations by.</summary>
        internal FakeTimeProvider Clock { get; } = new(DateTimeOffset.UtcNow);

        /// <summary>The deployment's migrator.</summary>
        internal AcmeMigrator Acme => _acme ?? throw new InvalidOperationException("The deployment is not initialized.");

        /// <summary>The host most cases call.</summary>
        internal AcmeHost Host => _first ?? throw new InvalidOperationException("The deployment is not initialized.");

        /// <summary>A second instance over the same databases and key ring, with its own record of honoured tokens.</summary>
        internal AcmeHost Second => _second ?? throw new InvalidOperationException("The deployment is not initialized.");

        /// <summary>The centers reader's subject: a read filtered to some centers, and no save.</summary>
        internal static string RestrictedSubject => AcmeDevelopmentPrincipals.CenterReader.Subject;

        /// <summary>The sales member's subject, deactivated in the live tenant.</summary>
        internal static string DeactivatedSubject => AcmeDevelopmentPrincipals.SalesMember.Subject;

        /// <summary>The live tenant's root center.</summary>
        internal int RootCenter { get; private set; }

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        /// <inheritdoc />
        public async ValueTask InitializeAsync()
        {
            await _sql.InitializeAsync();

            // --- The deployment: a shared key ring, and a per-user rate far above what the suite sends ---
            _ = Directory.CreateDirectory(_keyRing);
            _acme = new AcmeMigrator(_sql, "mcp_suite");
            _acme.Values["Tellma:DataProtection:KeyRingPath"] = _keyRing;
            _acme.Values["Tellma:Mcp:ToolCallsPerMinutePerUser"] = "100000";
            _ = await _acme.MigrateAsync();

            // --- The states the cases need, written before either host reads its snapshot ---
            await _acme.SetStateAsync(ReadOnlyTenant, TenantState.ReadOnly, "mcp suite");
            await SqlServerFixture.ExecuteAsync(
                _acme.TenantConnectionString(LiveTenant),
                $"UPDATE [core].[Users] SET [IsActive] = 0 WHERE [Email] = N'{AcmeDevelopmentPrincipals.SalesMember.Email}';");
            RootCenter = await SqlServerFixture.ScalarAsync<int?>(
                _acme.TenantConnectionString(LiveTenant),
                "SELECT TOP (1) [Id] FROM [gl].[Centers] WHERE [ParentId] IS NULL ORDER BY [Id];")
                ?? throw new InvalidOperationException("The live tenant has no root center.");

            // --- The two instances ---
            _first = await StartAsync();
            _second = await StartAsync();
        }

        /// <inheritdoc />
        public async ValueTask DisposeAsync()
        {
            if (_second is not null)
            {
                await _second.DisposeAsync();
            }

            if (_first is not null)
            {
                await _first.DisposeAsync();
            }

            // The pooled connections hold the deployment's databases open; the drop must not wait on them.
            SqlConnection.ClearAllPools();
            await _sql.DisposeAsync();
            try
            {
                Directory.Delete(_keyRing, recursive: true);
            }
            catch (IOException)
            {
                // A key file still held open leaves the folder behind; the temporary folder is cleaned by the OS.
            }
        }

        /// <summary>A tenant server's resource, the audience its tokens carry.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <returns>The resource.</returns>
        internal static string Resource(int tenantId)
        {
            return string.Create(CultureInfo.InvariantCulture, $"{AcmeMigrator.PublicOrigin}/{tenantId}/mcp");
        }

        /// <summary>A tenant's endpoint.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <returns>The endpoint.</returns>
        internal static Uri Endpoint(int tenantId)
        {
            return new Uri(Resource(tenantId));
        }

        /// <summary>An access token of the test issuer, for the administrator unless another subject is named.</summary>
        /// <param name="audience">The audience: one value, or an array of them.</param>
        /// <param name="scope">The scopes.</param>
        /// <param name="subject">The subject.</param>
        /// <param name="service">Whether the token speaks for a service account.</param>
        /// <param name="expired">Whether the token expired well past the validation's clock skew.</param>
        /// <returns>The token.</returns>
        internal static string UserToken(object audience, string scope = "tellma_api", string subject = AdministratorSubject, bool service = false, bool expired = false)
        {
            DateTime now = expired ? DateTime.UtcNow.AddHours(-1) : DateTime.UtcNow;
            return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
            {
                Issuer = TestIssuer,
                Claims = new Dictionary<string, object>
                {
                    ["sub"] = subject,
                    ["azp"] = service ? subject : "claude-code",
                    ["aud"] = audience,
                    ["scope"] = scope,
                    ["tellma_kind"] = service ? "service" : "individual",
                    ["auth_time"] = new DateTimeOffset(now.AddMinutes(-1)).ToUnixTimeSeconds(),
                },
                IssuedAt = now,
                NotBefore = now.AddMinutes(-1),
                Expires = now.AddMinutes(10),
                TokenType = "at+jwt",
                SigningCredentials = new SigningCredentials(SigningKey, SecurityAlgorithms.RsaSha256),
            });
        }

        /// <summary>Connects an SDK client to a tenant's server on a host, as the administrator unless another subject is named.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="subject">The subject.</param>
        /// <param name="host">The host; the first when null.</param>
        /// <param name="options">The client's options; the suite's defaults when null.</param>
        /// <returns>The client; the caller disposes it.</returns>
        internal Task<McpClient> ConnectAsync(int tenantId = LiveTenant, string subject = AdministratorSubject, AcmeHost? host = null, McpClientOptions? options = null)
        {
            return ConnectWithAsync(host ?? Host, tenantId, UserToken(Resource(tenantId), subject: subject), options);
        }

        /// <summary>Connects an SDK client to a tenant's server on a host with a token.</summary>
        /// <param name="host">The host.</param>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="token">The bearer token.</param>
        /// <param name="options">The client's options; the suite's defaults when null.</param>
        /// <returns>The client; the caller disposes it.</returns>
        internal static async Task<McpClient> ConnectWithAsync(AcmeHost host, int tenantId, string token, McpClientOptions? options = null)
        {
            ArgumentNullException.ThrowIfNull(host);
            HttpClientTransport transport = new(
                new HttpClientTransportOptions
                {
                    Endpoint = Endpoint(tenantId),
                    TransportMode = HttpTransportMode.StreamableHttp,
                    AdditionalHeaders = new Dictionary<string, string> { ["Authorization"] = "Bearer " + token },
                },
                host.Server.CreateClient(),
                ownsHttpClient: true);

            // The SDK abandons its discover probe after five seconds, and a freshly started host's
            // first request builds the route matcher before anything else runs, which under load
            // takes longer. Over the in-memory server the abandoned probe's answer can still arrive
            // and fail the connect, so the probe is bounded by the connect's whole budget alone.
            options ??= new McpClientOptions();
            options.DiscoverProbeTimeout = Timeout.InfiniteTimeSpan;
            return await McpClient.CreateAsync(transport, options, cancellationToken: Token);
        }

        /// <summary>Starts one of Acme's hosts with the suite's issuer, clock and feature.</summary>
        /// <returns>The host.</returns>
        private Task<AcmeHost> StartAsync()
        {
            return AcmeHost.StartAsync(Acme.Values, new AcmeHostOptions
            {
                Compose = static tellma => tellma.AddFeature(new McpSuiteFeature()),
                Services = services =>
                {
                    // The handler adds the engine's issuer and keys to these once it has read its metadata.
                    _ = services.PostConfigure<JwtBearerOptions>(TellmaAuthentication.BearerScheme, static bearer =>
                    {
                        bearer.TokenValidationParameters.ValidIssuers = [.. bearer.TokenValidationParameters.ValidIssuers ?? [], TestIssuer];
                        bearer.TokenValidationParameters.IssuerSigningKeys = [.. bearer.TokenValidationParameters.IssuerSigningKeys ?? [], SigningKey];
                    });

                    // The confirmations over the fake clock, registered after the server's own so they win.
                    _ = services.AddSingleton(provider => new McpConfirmations(
                        provider.GetRequiredService<IDataProtectionProvider>(),
                        Clock,
                        provider.GetRequiredService<IOptions<McpOptions>>()));
                },
            });
        }
    }
}
