// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authentication.OpenIdConnect;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;
using System.Globalization;
using System.Net;
using System.Security.Claims;
using System.Security.Cryptography;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Access;
using Tellma.Core.AspNetCore;
using Tellma.Core.AspNetCore.Hosting;
using Tellma.Core.AspNetCore.Sessions;
using Tellma.Core.AspNetCore.Surfaces;
using Tellma.Core.AspNetCore.Tenancy;
using Tellma.Core.Composition;
using Tellma.Core.Tenancy;
using Tellma.Core.Testing.Blobs;
using Tellma.Core.Testing.Settings;
using Tellma.Core.Tests.Infrastructure;
using Xunit;

namespace Tellma.Testing.WebHost
{
    /// <summary>A session the test host stored: its cookie, its key and its handle.</summary>
    /// <param name="Cookie">The <c>Cookie</c> header's value.</param>
    /// <param name="Key">The session's key.</param>
    /// <param name="Handle">The session's handle.</param>
    internal sealed record TestSession(string Cookie, string Key, string Handle);

    /// <summary>
    ///     A distribution's web host on a test server: the real <c>AddTellma</c>, <c>UseTellma</c> and
    ///     <c>MapTellma</c> over an in-memory tenant catalog and session table, a scripted user
    ///     connection, a static identity server and the probe endpoints of <see cref="ProbeEndpoints" />.
    /// </summary>
    internal sealed class TellmaTestHost : IAsyncDisposable
    {
        /// <summary>The distribution's slug.</summary>
        public const string Slug = "acme";

        /// <summary>The distribution's public origin.</summary>
        public const string PublicOrigin = "https://acme.app.tellma.com";

        /// <summary>The identity server's issuer.</summary>
        public const string Issuer = "https://identity.test";

        /// <summary>The user id the scripted connection binds every member to.</summary>
        public const int UserId = 5;

        /// <summary>The subject the scripted connection refuses as no member of any tenant.</summary>
        public const string Stranger = "stranger";

        /// <summary>The distribution's sign-in client secret.</summary>
        public const string ClientSecret = "test-client-secret";

        /// <summary>The name of the session cookie's reference claim, which carries the session's key.</summary>
        public const string SessionKeyClaim = "Microsoft.AspNetCore.Authentication.Cookies-SessionId";

        /// <summary>The key every test token is signed with.</summary>
        internal static readonly SymmetricSecurityKey SigningKey = new(RandomNumberGenerator.GetBytes(32)) { KeyId = "test-key" };

        private readonly WebApplication _app;

        private TellmaTestHost(WebApplication app, FakeCatalogReader catalog, TestClock time)
        {
            _app = app;
            Catalog = catalog;
            Time = time;
            // A Kestrel host is reached over loopback HTTP at the address it bound; the test server in memory.
            IServer server = app.Services.GetRequiredService<IServer>();
            Client = server is TestServer
                ? app.GetTestClient()
                : new HttpClient { BaseAddress = new Uri(server.Features.GetRequiredFeature<IServerAddressesFeature>().Addresses.First()) };
            Rows = (InMemorySessionRows)app.Services.GetRequiredService<ISessionRows>();
            IdentityServer = app.Services.GetRequiredService<FakeIdentityServer>();
            Memberships = (FakeMembershipDirectory)app.Services.GetRequiredService<ITenantMembershipDirectory>();
            Users = app.Services.GetRequiredService<TestUsers>();
        }

        /// <summary>A client of the host: at <c>https://localhost</c> in memory, or at the loopback address a Kestrel host bound.</summary>
        public HttpClient Client { get; }

        /// <summary>The host's services.</summary>
        public IServiceProvider Services => _app.Services;

        /// <summary>The in-memory catalog the registry reads.</summary>
        public FakeCatalogReader Catalog { get; }

        /// <summary>The host's clock, a fake one that knows the timers the host arms on it.</summary>
        public TestClock Time { get; }

        /// <summary>The catalog's session table.</summary>
        public InMemorySessionRows Rows { get; }

        /// <summary>The identity server's back channel.</summary>
        public FakeIdentityServer IdentityServer { get; }

        /// <summary>The membership hints.</summary>
        public FakeMembershipDirectory Memberships { get; }

        /// <summary>The tenants' users, as the scripted connection and batch runner see them.</summary>
        public TestUsers Users { get; }

        /// <summary>The test server, for clients that need its handler or its WebSocket client.</summary>
        public TestServer Server => _app.GetTestServer();

        /// <summary>The session cookie's name.</summary>
        public string SessionCookieName => Services.GetRequiredService<IOptionsMonitor<CookieAuthenticationOptions>>().Get(TellmaAuthentication.SessionScheme).Cookie.Name!;

        /// <summary>The settings every host starts from.</summary>
        /// <returns>A fresh copy.</returns>
        public static Dictionary<string, string?> SoundSettings()
        {
            return new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase)
            {
                ["Tellma:PublicOrigin"] = PublicOrigin,
                ["Tellma:Catalog:ConnectionString"] = "Data Source=sql01.database.windows.net;Initial Catalog=tellma-acme-catalog;Authentication=Active Directory Managed Identity;Encrypt=True;Max Pool Size=10",
                ["Tellma:Sql:Profiles:default"] = "Authentication=Active Directory Managed Identity;Encrypt=True;Max Pool Size=20",
                ["Tellma:Sql:AllowedServers:0"] = ".database.windows.net",
                ["Tellma:DisplayName"] = "Acme ERP",
                ["Tellma:Identity:Authority"] = Issuer,
                ["Tellma:Identity:ClientSecret"] = ClientSecret,
                ["Tellma:Identity:ServiceClientSecret"] = "test-service-client-secret",
                ["Tellma:DataProtection:KeyRingPath"] = Path.Combine(Path.GetTempPath(), "tellma-aspnetcore-tests-keys"),

                // The web timeout, a real timer, outlasts the tests' patience: a cold host on a
                // loaded runner serves its first request in seconds, and a test that pins the
                // timeout sets its own. Five minutes is the long policy's default, which it must
                // not exceed.
                ["Tellma:Api:RequestTimeout"] = "00:05:00",

                // The tenants these hosts serve have no databases, so the job worker stays off; the
                // jobs suites run it against a database of their own.
                ["Tellma:Jobs:Enabled"] = "false",

                // The hub stays off, so the probes own the Hub group's negotiate route and an
                // in-process hub without the worker fails no hosting check; the realtime suites
                // turn it on.
                ["Tellma:Realtime:Enabled"] = "false",
            };
        }

        /// <summary>Builds a host without starting it, for a test that expects startup to fail.</summary>
        /// <param name="configure">Changes to the defaults.</param>
        /// <returns>The application and its parts.</returns>
        public static (WebApplication App, FakeCatalogReader Catalog, TestClock Time) Build(Action<TestHostOptions>? configure = null)
        {
            TestHostOptions options = new();
            configure?.Invoke(options);

            WebApplicationBuilder builder = WebApplication.CreateBuilder(new WebApplicationOptions
            {
                EnvironmentName = options.Environment,
                ApplicationName = typeof(TellmaTestHost).Assembly.GetName().Name,
                ContentRootPath = AppContext.BaseDirectory,
                WebRootPath = options.WebRoot,
            });
            _ = builder.WebHost.UseTestServer();
            builder.Configuration.Sources.Clear();
            _ = builder.Configuration.AddInMemoryCollection(options.Settings);

            // --- What stands in for the infrastructure: the catalog, the clock, the user connection ---
            FakeCatalogReader catalog = new();
            catalog.Write([.. options.Rows]);
            catalog.Failure = options.CatalogFailure;
            TestClock time = new(DateTimeOffset.UtcNow);
            _ = builder.Services.AddSingleton<ICatalogReader>(catalog);
            _ = builder.Services.AddSingleton<TimeProvider>(time);
            _ = builder.Services.AddScoped<IRequestContextInitializer, ConnectingInitializer>();
            _ = builder.Services.AddSingleton<TestUsers>();

            // --- The composition under test ---
            _ = builder.AddTellma(Slug, options.Compose ?? (static _ => { }), options.ComposeWeb);

            // --- What stands in for the tenant database's settings, read by the locale negotiation ---
            _ = builder.Services.UseFixedTenantSettings();

            // --- What stands in for the blob store and the image processor the blobs check requires ---
            _ = builder.Services.AddInMemoryBlobs();

            // --- The real user connection and guarded round trips, which need a tenant database with users, give way to stand-ins ---
            _ = builder.Services.Remove(builder.Services.Single(static descriptor => descriptor.ImplementationType == typeof(ConnectInitializer)));
            builder.Services.Replace(ServiceDescriptor.Scoped<IGuardedBatchRunner, FakeGuardedBatchRunner>());
            builder.Services.Replace(ServiceDescriptor.Scoped<IMembershipVerifier, FakeMembershipVerifier>());

            // --- What stands in for the catalog's sessions and memberships, and the reconciliation's lock ---
            builder.Services.Replace(ServiceDescriptor.Singleton<ISessionRows>(new InMemorySessionRows(time)));
            builder.Services.Replace(ServiceDescriptor.Singleton<ITenantMembershipDirectory>(new FakeMembershipDirectory()));
            builder.Services.Replace(ServiceDescriptor.Singleton<IMembershipReconcileStore>(new FakeReconcileStore()));

            // --- The identity server: a static issuer and key, so no discovery document is fetched ---
            _ = builder.Services.Configure<JwtBearerOptions>(TellmaAuthentication.BearerScheme, static bearer =>
            {
                OpenIdConnectConfiguration configuration = new() { Issuer = Issuer };
                configuration.SigningKeys.Add(SigningKey);
                bearer.Configuration = configuration;
            });
            FakeIdentityServer identityServer = new();
            _ = builder.Services.AddSingleton(identityServer);
            _ = builder.Services.Configure<OpenIdConnectOptions>(TellmaAuthentication.OidcScheme, oidc =>
            {
                oidc.Configuration = FakeIdentityServer.Configuration();
                oidc.BackchannelHttpHandler = identityServer;
            });
            if (options.ManifestPath is not null)
            {
                _ = builder.Services.Configure<SpaHostingOptions>(spa => spa.ManifestPath = options.ManifestPath);
            }

            options.ConfigureServices?.Invoke(builder.Services);

            // --- A real Kestrel listener on a loopback port in place of the in-memory test server ---
            // The defaults register Kestrel before the test server replaces it as the last server
            // registered; removing the test server's registration leaves Kestrel's.
            if (options.UseKestrel)
            {
                foreach (ServiceDescriptor testServer in builder.Services.Where(static descriptor => descriptor.ServiceType == typeof(IServer) && descriptor.ImplementationType == typeof(TestServer)).ToList())
                {
                    _ = builder.Services.Remove(testServer);
                }

                _ = builder.WebHost.ConfigureKestrel(static kestrel => kestrel.Listen(IPAddress.Loopback, 0));
            }

            // --- The pipeline and the routes ---
            WebApplication app = builder.Build();
            if (options.UseTellma)
            {
                _ = app.UseTellma();
            }

            options.BeforeMapTellma?.Invoke(app);
            TellmaEndpoints endpoints = app.MapTellma();
            if (options.MapProbes)
            {
                ProbeEndpoints.Map(app, endpoints);
            }

            options.Map?.Invoke(app, endpoints);
            return (app, catalog, time);
        }

        /// <summary>Builds and starts a host.</summary>
        /// <param name="configure">Changes to the defaults.</param>
        /// <returns>The started host.</returns>
        public static async Task<TellmaTestHost> StartAsync(Action<TestHostOptions>? configure = null)
        {
            (WebApplication app, FakeCatalogReader catalog, TestClock time) = Build(configure);
            await app.StartAsync(TestContext.Current.CancellationToken);
            return new TellmaTestHost(app, catalog, time);
        }

        /// <summary>
        ///     Moves the clock on, then has the tenant registry confirm its snapshot at the new reading,
        ///     as the refresh loop does within one interval on a real clock.
        /// </summary>
        /// <remarks>
        ///     <para>
        ///         A test that moves the clock past the snapshot's staleness bound and then runs work
        ///         that reads the snapshot moves it with this method. Such work includes a tenant
        ///         request, a background tenant scope (a job, an outbox delivery), a tenant connection's
        ///         resolution and the readiness check. After a bare move, that work races the refresh
        ///         the move fires and, when it wins, meets a snapshot beyond its bound: a request is
        ///         answered <c>503 catalog-unavailable</c>, and the rest fails the same way.
        ///     </para>
        ///     <para>
        ///         The refresh's failure is the move's failure. A test that wants the snapshot stale, or
        ///         that holds or fails the catalog's reads, keeps the clock's own move.
        ///     </para>
        /// </remarks>
        /// <param name="by">How far to move the clock.</param>
        /// <returns>A task that completes once the snapshot was confirmed at the new reading.</returns>
        /// <exception cref="TimeoutException">The refresh did not end within the test's patience.</exception>
        /// <exception cref="Exception">The catalog's read failed: whatever it threw.</exception>
        public async Task AdvanceAsync(TimeSpan by)
        {
            Time.Advance(by);
            await ConfirmTenantsAsync();
        }

        /// <summary>
        ///     Moves the clock to an instant once the timers armed after a mark wait for it, as
        ///     <see cref="TestClock.AdvanceToAsync" /> does, then has the tenant registry confirm its
        ///     snapshot at the new reading, as <see cref="AdvanceAsync" /> does, for the same work and
        ///     with the same failures.
        /// </summary>
        /// <param name="mark">The mark, from <see cref="TestClock.Mark" /> or an earlier move.</param>
        /// <param name="due">The instant, after the clock's reading.</param>
        /// <param name="count">How many such timers to wait for.</param>
        /// <returns>A mark taken just before the move, for the timers the work it releases arms next.</returns>
        /// <exception cref="TimeoutException">The timers were not armed, or the refresh did not end, within the test's patience.</exception>
        /// <exception cref="Exception">The catalog's read failed: whatever it threw.</exception>
        public async Task<long> AdvanceToAsync(long mark, DateTimeOffset due, int count = 1)
        {
            long moved = await Time.AdvanceToAsync(mark, due, count);
            await ConfirmTenantsAsync();
            return moved;
        }

        /// <summary>Has the tenant registry confirm its snapshot at the clock's current reading.</summary>
        /// <returns>A task that completes once it did.</returns>
        private async Task ConfirmTenantsAsync()
        {
            // The move fires the refresh loop's tick, but the loop refreshes on the thread pool, so its
            // refresh can land after the test's next request. A forced refresh starts only after any
            // refresh already running, so the snapshot it publishes is confirmed at the new reading.
            await Patience.WaitAsync(Services.GetRequiredService<ITenantRegistry>().RefreshAsync(force: true));
        }

        /// <summary>A session cookie for a signed-in user, its ticket stored as a sign-in stores it.</summary>
        /// <param name="subject">The user's subject.</param>
        /// <param name="acr">The authentication context class the session reached.</param>
        /// <param name="authTime">When the user signed in.</param>
        /// <param name="sessionId">The identity server's session.</param>
        /// <returns>The <c>Cookie</c> header's value.</returns>
        public string Cookie(string subject = "sub-1", string? acr = null, DateTimeOffset? authTime = null, string? sessionId = "sid-1")
        {
            return Session(subject, acr, authTime, sessionId).Cookie;
        }

        /// <summary>
        ///     A session for a signed-in user: its ticket stored in the session table with tokens that
        ///     need no refresh for an hour, and the cookie that references it.
        /// </summary>
        /// <param name="subject">The user's subject.</param>
        /// <param name="acr">The authentication context class the session reached.</param>
        /// <param name="authTime">When the user signed in.</param>
        /// <param name="sessionId">The identity server's session.</param>
        /// <param name="accessTokenLifetime">How long the access token lives; an hour by default.</param>
        /// <param name="refreshToken">The refresh token, if any.</param>
        /// <param name="expiresAt">When the ticket expires; the session options' idle expiry by default.</param>
        /// <returns>The session.</returns>
        public TestSession Session(
            string subject = "sub-1",
            string? acr = null,
            DateTimeOffset? authTime = null,
            string? sessionId = "sid-1",
            TimeSpan? accessTokenLifetime = null,
            string? refreshToken = "refresh-1",
            DateTimeOffset? expiresAt = null)
        {
            // --- The principal, as the sign-in keeps it ---
            List<Claim> claims = [new("sub", subject), new("azp", Slug), new("name", "Jane Doe"), new("email", "jane@example.com"), new("locale", "en")];
            if (sessionId is not null)
            {
                claims.Add(new Claim("sid", sessionId));
            }

            if (acr is not null)
            {
                claims.Add(new Claim("acr", acr));
            }

            if (authTime is { } time)
            {
                claims.Add(new Claim("auth_time", time.ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture)));
            }

            // --- The properties, as the sign-in sets them: persistent, stamped, with the tokens ---
            DateTimeOffset now = Time.GetUtcNow();
            TellmaSessionOptions options = Services.GetRequiredService<IOptions<TellmaSessionOptions>>().Value;
            AuthenticationProperties properties = new() { IsPersistent = true, IssuedUtc = now };
            SessionProperties.SetCreatedAt(properties, now);
            properties.ExpiresUtc = expiresAt ?? SessionProperties.ExpiryAt(now, now, options.IdleLifetime, options.AbsoluteLifetime);
            List<AuthenticationToken> tokens =
            [
                new() { Name = "access_token", Value = "access-1" },
                new() { Name = "token_type", Value = "Bearer" },
                new() { Name = SessionProperties.ExpiresAtToken, Value = (now + (accessTokenLifetime ?? TimeSpan.FromHours(1))).ToString("o", CultureInfo.InvariantCulture) },
            ];
            if (refreshToken is not null)
            {
                tokens.Add(new AuthenticationToken { Name = "refresh_token", Value = refreshToken });
            }

            properties.StoreTokens(tokens);

            // --- The row, then the cookie that references it ---
            ClaimsPrincipal principal = new(new ClaimsIdentity(claims, TellmaAuthentication.SessionScheme, "sub", null));
            ICatalogSessionStore store = Services.GetRequiredService<ICatalogSessionStore>();
            string key = store.StoreAsync(new AuthenticationTicket(principal, properties, TellmaAuthentication.SessionScheme), new DefaultHttpContext(), CancellationToken.None)
                .GetAwaiter()
                .GetResult();
            return new TestSession(CookieFor(key), key, SessionKeys.HandleOf(key));
        }

        /// <summary>The cookie that references a stored session, as the cookie scheme protects it.</summary>
        /// <param name="key">The session's key.</param>
        /// <returns>The <c>Cookie</c> header's value.</returns>
        public string CookieFor(string key)
        {
            CookieAuthenticationOptions cookie = Services.GetRequiredService<IOptionsMonitor<CookieAuthenticationOptions>>().Get(TellmaAuthentication.SessionScheme);
            ClaimsPrincipal reference = new(new ClaimsIdentity([new Claim(SessionKeyClaim, key)], cookie.ClaimsIssuer));
            string value = cookie.TicketDataFormat.Protect(new AuthenticationTicket(reference, new AuthenticationProperties(), TellmaAuthentication.SessionScheme));
            return $"{cookie.Cookie.Name}={value}";
        }

        /// <summary>A client of the host at <c>https://localhost</c>, as a browser reaches it over TLS.</summary>
        /// <returns>The client, which the caller disposes.</returns>
        public HttpClient CreateHttpsClient()
        {
            HttpClient client = _app.GetTestClient();
            client.BaseAddress = new Uri("https://localhost/");
            return client;
        }

        /// <summary>A bearer access token from the test issuer.</summary>
        /// <param name="claims">The token's claims.</param>
        /// <param name="type">The token's type header.</param>
        /// <param name="key">The signing key; the test key by default.</param>
        /// <returns>The token.</returns>
        public static string Token(IDictionary<string, object> claims, string type = "at+jwt", SecurityKey? key = null)
        {
            DateTime now = DateTime.UtcNow;
            return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
            {
                Issuer = Issuer,
                Claims = claims,
                IssuedAt = now,
                NotBefore = now.AddMinutes(-1),
                Expires = now.AddMinutes(10),
                TokenType = type,
                SigningCredentials = new SigningCredentials(key ?? SigningKey, SecurityAlgorithms.HmacSha256),
            });
        }

        /// <summary>A public API token for a user: the API scope, the public origin's audience.</summary>
        /// <param name="subject">The user's subject.</param>
        /// <param name="audience">The audience.</param>
        /// <param name="scope">The scopes.</param>
        /// <returns>The token.</returns>
        public static string UserToken(string subject = "sub-1", string audience = PublicOrigin, string scope = "tellma_api")
        {
            return Token(new Dictionary<string, object>
            {
                ["sub"] = subject,
                ["azp"] = "cli",
                ["aud"] = audience,
                ["scope"] = scope,
                ["tellma_kind"] = "individual",
                ["auth_time"] = DateTimeOffset.UtcNow.AddMinutes(-5).ToUnixTimeSeconds(),
            });
        }

        /// <summary>A token for a service: no subject of a person, the client its subject.</summary>
        /// <param name="client">The client.</param>
        /// <param name="audience">The audience.</param>
        /// <param name="scope">The scopes.</param>
        /// <returns>The token.</returns>
        public static string ServiceToken(string client = "svc", string audience = PublicOrigin, string scope = "tellma_api")
        {
            return Token(new Dictionary<string, object>
            {
                ["sub"] = client,
                ["client_id"] = client,
                ["aud"] = audience,
                ["scope"] = scope,
                ["tellma_kind"] = "service",
            });
        }

        /// <summary>A request with the headers the SPA sends on every call.</summary>
        /// <param name="method">The method.</param>
        /// <param name="path">The path.</param>
        /// <param name="cookie">The session cookie, if any.</param>
        /// <param name="json">A JSON body, if any.</param>
        /// <returns>The request.</returns>
        public static HttpRequestMessage SpaRequest(HttpMethod method, string path, string? cookie, string? json = null)
        {
            HttpRequestMessage request = new(method, path);
            request.Headers.Add("Sec-Fetch-Site", "same-origin");
            request.Headers.Add("Origin", PublicOrigin);
            request.Headers.Add(TellmaAuthentication.CsrfHeaderName, "web/1.0.0");
            if (cookie is not null)
            {
                request.Headers.Add("Cookie", cookie);
            }

            if (json is not null)
            {
                request.Content = new StringContent(json, System.Text.Encoding.UTF8, "application/json");
            }

            return request;
        }

        /// <summary>A request with a bearer token.</summary>
        /// <param name="method">The method.</param>
        /// <param name="path">The path.</param>
        /// <param name="token">The token.</param>
        /// <returns>The request.</returns>
        public static HttpRequestMessage BearerRequest(HttpMethod method, string path, string token)
        {
            HttpRequestMessage request = new(method, path);
            request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);
            return request;
        }

        /// <inheritdoc />
        public async ValueTask DisposeAsync()
        {
            Client.Dispose();
            await _app.DisposeAsync();
        }
    }

    /// <summary>What a test changes about its host.</summary>
    internal sealed class TestHostOptions
    {
        /// <summary>The host environment.</summary>
        public string Environment { get; set; } = "Production";

        /// <summary>The configuration.</summary>
        public Dictionary<string, string?> Settings { get; } = TellmaTestHost.SoundSettings();

        /// <summary>The catalog's tenants.</summary>
        public List<TenantRow> Rows { get; } = [FakeCatalogReader.Row(1)];

        /// <summary>Adds a tenant to the catalog, for a suite that cannot name the catalog's row type.</summary>
        /// <param name="id">The tenant's id.</param>
        /// <param name="state">The tenant's state, such as <c>ReadOnly</c>.</param>
        public void AddTenant(int id, string state = "Active")
        {
            Rows.Add(FakeCatalogReader.Row(id, state));
        }

        /// <summary>A failure every catalog read throws, from the first load on.</summary>
        public Exception? CatalogFailure { get; set; }

        /// <summary>Whether the probe endpoints are mapped.</summary>
        public bool MapProbes { get; set; } = true;

        /// <summary>The distribution's composition: its features and entity leaves; none when null.</summary>
        public Action<TellmaBuilder>? Compose { get; set; }

        /// <summary>The distribution's web composition, such as a hosting bundle's web defaults; none when null.</summary>
        public Action<TellmaBuilder>? ComposeWeb { get; set; }

        /// <summary>The web root, for the SPA's files.</summary>
        public string? WebRoot { get; set; }

        /// <summary>The static web assets manifest.</summary>
        public string? ManifestPath { get; set; }

        /// <summary>More services, registered after the composition.</summary>
        public Action<IServiceCollection>? ConfigureServices { get; set; }

        /// <summary>
        ///     Whether the host listens on a loopback port through Kestrel rather than in memory, for a
        ///     test of what only a real connection does, such as a client that stops reading.
        /// </summary>
        public bool UseKestrel { get; set; }

        /// <summary>Whether <c>UseTellma</c> installs the pipeline before <c>MapTellma</c> runs.</summary>
        public bool UseTellma { get; set; } = true;

        /// <summary>Endpoints mapped before <c>MapTellma</c>, so its own audit reads them.</summary>
        public Action<WebApplication>? BeforeMapTellma { get; set; }

        /// <summary>More endpoints, mapped after <c>MapTellma</c>.</summary>
        public Action<WebApplication, TellmaEndpoints>? Map { get; set; }
    }

    /// <summary>
    ///     The user connection: every subject but <see cref="TellmaTestHost.Stranger" /> is a member,
    ///     bound to the user id <see cref="TestUsers" /> names (<see cref="TellmaTestHost.UserId" />
    ///     by default), and witnessed as one.
    /// </summary>
    /// <param name="witness">The request's authorization witness.</param>
    /// <param name="users">The scripted users.</param>
    internal sealed class ConnectingInitializer(AccessWitness witness, TestUsers users) : IRequestContextInitializer
    {
        /// <inheritdoc />
        public int Order => 100;

        /// <inheritdoc />
        public Task<RequestContext> InitializeAsync(RequestContext context, RequestContextInputs inputs, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(context);
            if (context.Subject == TellmaTestHost.Stranger)
            {
                throw new TenantNotFoundException(context.RequireTenant().Id);
            }

            // A connected member satisfies a member endpoint's witness, as the real connection records it.
            witness.RecordMember();
            int userId = context.Tenant is { } tenant && context.Subject is { } subject ? users.UserIdOf(tenant.Id, subject) : TellmaTestHost.UserId;
            return Task.FromResult(context with { UserId = userId });
        }
    }
}
