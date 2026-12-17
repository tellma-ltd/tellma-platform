// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Localization;
using Microsoft.Extensions.Options;
using Tellma.Identity.Data;
using Tellma.Identity.Infrastructure;
using Tellma.Identity.Options;

namespace Tellma.Identity.Hosting
{
    /// <summary>
    ///     The single registration path for the identity engine. Both hosting shapes — the
    ///     standalone <c>Tellma.Identity.Web</c> host and a distribution host running the engine
    ///     in-proc — call the same <c>AddTellmaIdentity</c>, so behavior cannot drift between
    ///     them.
    /// </summary>
    public static class TellmaIdentityServiceCollectionExtensions
    {
        /// <summary>
        ///     The service key of the sender the engine's mail goes through. By default it is the
        ///     host's <see cref="Core.Abstractions.Email.IEmailSender" /> itself; a host that runs
        ///     the engine beside tenants registers its own under this key, so the engine's mail,
        ///     which belongs to no tenant, is not asked which tenant it belongs to.
        /// </summary>
        public const string EmailSenderKey = "Tellma.Identity";

        /// <summary>Registers the identity engine from a configuration section.</summary>
        /// <param name="services">The service collection.</param>
        /// <param name="configuration">
        ///     The engine's configuration section (conventionally <c>TellmaIdentity</c>).
        /// </param>
        /// <returns>The service collection, for chaining.</returns>
        public static IServiceCollection AddTellmaIdentity(this IServiceCollection services, IConfiguration configuration)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentNullException.ThrowIfNull(configuration);

            return AddTellmaIdentity(services, configuration.Bind);
        }

        /// <summary>Registers the identity engine with code-based configuration.</summary>
        /// <param name="services">The service collection.</param>
        /// <param name="configure">Configures the engine options.</param>
        /// <returns>The service collection, for chaining.</returns>
        public static IServiceCollection AddTellmaIdentity(this IServiceCollection services, Action<TellmaIdentityOptions> configure)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentNullException.ThrowIfNull(configure);

            // Registration-time decisions (endpoint URIs, cookie paths, route prefixes, key
            // loading) need the option values now, before the host is built. The same delegate is
            // registered for runtime resolution, and the snapshot is validated immediately so a
            // misconfigured host fails at startup with the full failure list.
            TellmaIdentityOptions snapshot = new();
            configure(snapshot);
            snapshot.Seed.ApplyInterimClientIds();

            ValidateOptionsResult validation = new TellmaIdentityOptionsValidator().Validate(Microsoft.Extensions.Options.Options.DefaultName, snapshot);
            if (validation.Failed)
            {
                throw new InvalidOperationException(
                    "Tellma Identity configuration is invalid: " + string.Join(" ", validation.Failures ?? []));
            }

            // An interim client's key is its client id; filled in before validation, so every
            // reader of an entry sees it.
            services.AddOptions<TellmaIdentityOptions>()
                .Configure(configure)
                .PostConfigure(static options => options.Seed.ApplyInterimClientIds())
                .ValidateOnStart();
            services.AddSingleton<IValidateOptions<TellmaIdentityOptions>>(
                static provider => new TellmaIdentityOptionsValidator(
                    provider.GetService<Microsoft.Extensions.Hosting.IHostEnvironment>()));

            services.AddHttpContextAccessor();
            services.TryAddSingleton(TimeProvider.System);

            // Startup seeding runs before Quartz (hosted services start in registration order),
            // so pruning never races a not-yet-migrated store. Its first step is the store check,
            // which refuses a store in another collation or one behind the engine's migrations.
            services.AddScoped<Services.Seeding.IdentityStoreCheck>();
            services.AddScoped<Services.Seeding.IdentitySeeder>();
            services.AddHostedService<Services.Seeding.IdentitySeedHostedService>();

            // Engine services.
            services.AddScoped<Services.Audit.IAuditLogger, Services.Audit.SqlAuditLogger>();
            services.AddScoped<Services.Provisioning.IClientProvisioningService, Services.Provisioning.ClientProvisioningService>();

            // The one write path for the registrations the platform owns, shared by onboarding and
            // startup seeding. Each convergence runs its attempts in scopes of its own, so it is
            // resolved by its concrete type there.
            services.AddScoped<Services.Provisioning.ClientRegistrationConverger>();
            services.AddSingleton<Services.AuthenticationPolicy.IAuthenticationPolicyService, Services.AuthenticationPolicy.AuthenticationPolicyService>();
            services.AddScoped<Services.AuthenticationPolicy.TellmaSignInService>();
            services.AddScoped<Services.AuthenticationPolicy.TellmaPrincipalFactory>();

            // The one rule for `resource` parameters, and the one request-time decision point
            // every endpoint's resource check asks.
            services.AddSingleton<Services.IResourceGrantEvaluator, Services.ResourceGrantEvaluator>();
            services.AddScoped<Services.ResourceGrantValidator>();

            // Every page in the sign-in flow needs this to name the pending client's callbacks in
            // its own policy, or the form that completes the flow submits and the browser refuses
            // to follow the redirect home.
            services.AddScoped<AuthorizeReturnFormAction>();
            services.AddScoped<Services.Sessions.ISessionRegistry, Services.Sessions.SqlSessionRegistry>();
            services.AddScoped<Services.EmailCodes.IEmailCodeService, Services.EmailCodes.EmailCodeService>();
            services.AddScoped<Services.RateLimiting.IRateLimitCounterStore, Services.RateLimiting.SqlRateLimitCounterStore>();
            services.AddScoped<Services.Email.EmailTemplateService>();
            services.AddScoped<Services.Email.IEmailDispatchRecorder, Services.Email.EmailDispatchRecorder>();

            // Identity answers delivery events for the mail it sent. Registered as the platform's
            // handler contract, which the dispatcher routes to by owner key; the webhook endpoint
            // that feeds it is the host's to mount, alongside whichever transport it configured.
            services.AddScoped<
                Core.Abstractions.Email.IEmailDeliveryEventHandler,
                Services.Email.IdentityDeliveryEventHandler>();
            services.AddSingleton<Services.Invitations.InvitationLinkBuilder>();

            // Registered as a service in its own right, not only as a Quartz job: the recovery
            // sweep's contract is that two of them running at once never send the same invitation
            // twice, and that is only demonstrable by resolving two and running them together.
            services.AddScoped<Services.Invitations.InvitationDispatchJob>();
            services.AddScoped<Services.Invitations.InvitationDeliveryStatusService>();
            services.AddScoped<Services.Invitations.InvitationReturnUrlValidator>();

            // Outbound mail leaves the request path via a background worker so enumeration-safe
            // endpoints return without an SMTP wait whether or not the account exists.
            services.AddSingleton<Services.Email.EmailDispatcher>();
            services.AddSingleton<Services.Email.IEmailDispatcher>(
                static provider => provider.GetRequiredService<Services.Email.EmailDispatcher>());
            services.AddHostedService<Services.Email.EmailDispatchHostedService>();

            // The sender the engine's mail goes through: the host's own unless the host keys one
            // for the engine, which it may do before or after this call.
            services.TryAddKeyedScoped(
                EmailSenderKey,
                static (provider, _) => provider.GetRequiredService<Core.Abstractions.Email.IEmailSender>());
            services.AddSingleton<IBrandingResolver, DefaultBrandingResolver>();
            services.AddSingleton<Services.BackchannelLogout.LogoutTokenFactory>();
            services.AddScoped<Services.BackchannelLogout.IBackchannelLogoutService, Services.BackchannelLogout.BackchannelLogoutService>();
            services.AddScoped<Services.Tokens.IOneTimeTokenService, Services.Tokens.OneTimeTokenService>();
            services.AddScoped<Services.Invitations.InvitationService>();
            services.AddScoped<Services.Tap.ITemporaryAccessPassService, Services.Tap.TemporaryAccessPassService>();
            services.AddSingleton<IdentityMetrics>();

            // Management-API authorization policies (tellma_identity, tellma_control_plane), each
            // requiring its scope and its own fixed audience.
            services.AddAuthorization();
            services.Configure<Microsoft.AspNetCore.Authorization.AuthorizationOptions>(ApiPolicies.Configure);

            // Every management-API call is counted and logged: an authorized one by the
            // controllers' own filter, a refused one by the decorated authorization result
            // handler, because the authorization middleware answers it before MVC runs.
            services.AddSingleton<ManagementApiCallRecorder>();
            ManagementApiAuthorizationResultHandler.Decorate(services);

            // Document clients (client ID metadata documents). The cache, the per-host rate limit
            // and the in-flight fetches are per instance and shared by every request, so they and
            // the resolver that owns them are singletons; the row queries and the prune are scoped
            // to the store. The connector's resolver and socket step are replaceable seams.
            services.TryAddSingleton<Services.ClientMetadata.IClientMetadataHostResolver, Services.ClientMetadata.DnsClientMetadataHostResolver>();
            services.TryAddSingleton<Services.ClientMetadata.IClientMetadataSocketConnector, Services.ClientMetadata.TcpClientMetadataSocketConnector>();
            services.AddSingleton<Services.ClientMetadata.ClientMetadataConnector>();
            services.AddSingleton<Services.ClientMetadata.ClientMetadataRateLimiter>();
            services.AddSingleton<Services.ClientMetadata.ClientMetadataCache>();
            services.AddSingleton<Services.ClientMetadata.ClientMetadataAuditor>();
            services.AddSingleton<Services.ClientMetadata.ClientMetadataFetcher>();
            services.AddSingleton<Services.IClientMetadataDocumentResolver, Services.ClientMetadata.ClientMetadataDocumentResolver>();
            services.AddScoped<Services.ClientMetadata.IDocumentClientStore, Services.ClientMetadata.DocumentClientStore>();
            services.AddScoped<Services.ClientMetadata.DocumentClientPruneJob>();

            // The metadata fetch: its primary handler connects only to addresses its own
            // resolution checked, with no proxy, no redirect and no cookie. No resilience
            // handler: a retry would be a second fetch past the per-host limit, and the fetch's
            // own timeout bounds it, so the client's is turned off.
            services.AddHttpClient(
                    Services.ClientMetadata.ClientMetadataHttp.ClientName,
                    static client => client.Timeout = Timeout.InfiniteTimeSpan)
                .ConfigurePrimaryHttpMessageHandler(static provider => Services.ClientMetadata.ClientMetadataHttp.CreatePrimaryHandler(
                    provider.GetRequiredService<Services.ClientMetadata.ClientMetadataConnector>(),
                    provider.GetRequiredService<IOptions<TellmaIdentityOptions>>().Value.ClientMetadata.Timeout));

            // Best-effort logout-token delivery: bounded timeout plus the standard retry pipeline.
            services.AddHttpClient(
                    Services.BackchannelLogout.BackchannelLogoutService.HttpClientName,
                    static client => client.Timeout = TimeSpan.FromSeconds(15))
                .AddStandardResilienceHandler();

            // No email transport is registered here. The engine consumes the platform's
            // IEmailSender and the host decides what backs it — which is what lets one deployment
            // relay through SMTP, another through a provider API, and a developer through the log
            // sink, without the engine knowing the difference.
            services.AddLocalization();

            // The languages this deployment offers; read by request localization, the sign-in
            // language picker, and the profile page.
            services.AddSingleton<LanguageCatalog>();

            // Reads the registered clients to resolve the account pages' way back to the app, so
            // it is scoped alongside the OpenIddict managers it depends on.
            services.AddScoped<ApplicationLinkResolver>();

            // The client, return address and language a request arrived with stay on every link,
            // form and redirect between the engine's pages (spec 0010 §A.9, §A.10): the tag
            // helper covers what a view renders, the filter what a page handler redirects to.
            services.AddSingleton<IdentityPageLinks>();
            services.AddSingleton<CarriedQueryRedirectFilter>();

            // Every resource string is rendered through ICU MessageFormat, so a translation can
            // select on its own data — grammatical gender today, plurals when they arrive —
            // instead of the wording being decided by a branch in C#. Decorating rather than
            // replacing keeps the framework's resx lookup, culture fallback and tooling.
            // Registered per resource type rather than as an open generic: the closed
            // registration must win over the open one AddLocalization() already added, and the
            // inner instance is the framework's own so nothing about resx lookup changes.
            services.AddSingleton<IStringLocalizer<SharedResources>>(static provider =>
                new IcuStringLocalizer<SharedResources>(
                    new StringLocalizer<SharedResources>(provider.GetRequiredService<IStringLocalizerFactory>()),
                    provider.GetRequiredService<IHttpContextAccessor>()));
            services.AddSingleton<IStringLocalizer<Services.Email.EmailTemplates>>(static provider =>
                new IcuStringLocalizer<Services.Email.EmailTemplates>(
                    new StringLocalizer<Services.Email.EmailTemplates>(provider.GetRequiredService<IStringLocalizerFactory>()),
                    provider.GetRequiredService<IHttpContextAccessor>()));

            // The identity store. An in-proc host points the store at its own database through
            // ConfigureDbContext; the engine's tables live in the dedicated schema either way.
            services.AddDbContext<TellmaIdentityDbContext>((provider, builder) =>
            {
                TellmaIdentityOptions options = provider.GetRequiredService<IOptions<TellmaIdentityOptions>>().Value;
                if (options.ConfigureDbContext is { } configureDbContext)
                {
                    configureDbContext(provider, builder);
                }
                else
                {
                    builder.UseSqlServer(
                        options.ConnectionString,
                        sql => sql.MigrationsAssembly(TellmaIdentityConstants.MigrationsAssemblyName));
                }
            });

            IdentityConfigurator.Configure(services, snapshot);
            OpenIddictConfigurator.Configure(services, snapshot);
            DataProtectionConfigurator.Configure(services, snapshot);
            QuartzConfigurator.Configure(services);

            // MVC surfaces: protocol controllers (with views for consent/verification/logout
            // interactions) and the account UI Razor Pages. The engine assembly is added as an
            // application part explicitly — automatic discovery of RCL controllers depends on
            // build-time attribute injection that must not be load-bearing. In in-proc mode every
            // engine route is prefixed with the reserved path base; host routes are untouched.
            services.AddControllersWithViews()
                .AddApplicationPart(typeof(TellmaIdentityServiceCollectionExtensions).Assembly);
            services.AddRazorPages();

            // Every page of the engine's area runs the filter that keeps the carried query on its
            // redirects, and the one that answers a form posted after its session ended.
            // Registered after AddRazorPages on purpose: the framework's own options setup, which
            // that call registers, replaces the conventions collection, so a convention added by
            // an earlier registration would be discarded with the old one.
            services.Configure<Microsoft.AspNetCore.Mvc.RazorPages.RazorPagesOptions>(static pages =>
                pages.Conventions.AddAreaFolderApplicationModelConvention(
                    TellmaIdentityConstants.AreaName,
                    "/",
                    static model =>
                    {
                        model.Filters.Add(new Microsoft.AspNetCore.Mvc.ServiceFilterAttribute(typeof(CarriedQueryRedirectFilter)));
                        model.Filters.Add(new EndedSessionFormFilter());
                    }));

            // The operator (control-plane) surface exists only in standalone mode; remove it from
            // the application model in-proc so its routes do not exist there at all.
            services.Configure<Microsoft.AspNetCore.Mvc.MvcOptions>(mvc =>
                mvc.Conventions.Add(new RemoveControlPlaneControllersConvention(snapshot.Mode)));

            // Every management-API action must be a named, routed endpoint, refused at startup
            // otherwise, so none answers at the bare version prefix or goes uncounted.
            services.Configure<Microsoft.AspNetCore.Mvc.MvcOptions>(static mvc =>
                mvc.Conventions.Add(new ManagementApiModelConvention()));

            string prefix = snapshot.RoutePrefix;
            if (prefix.Length > 0)
            {
                services.Configure<Microsoft.AspNetCore.Mvc.MvcOptions>(mvc =>
                    mvc.Conventions.Add(new TellmaIdentityControllerRouteConvention(prefix)));
                services.Configure<Microsoft.AspNetCore.Mvc.RazorPages.RazorPagesOptions>(pages =>
                    pages.Conventions.Add(new TellmaIdentityPageRouteConvention(prefix)));
            }

            return services;
        }
    }
}
