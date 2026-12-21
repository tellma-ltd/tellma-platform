// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.StaticAssets;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using System.Security.Claims;
using Tellma.Identity.Data;
using Tellma.Identity.Infrastructure;
using Tellma.Identity.Options;
using Tellma.Identity.Services.AuthenticationPolicy;
using Tellma.Identity.Services.Sessions;

namespace Tellma.Identity.Hosting
{
    /// <summary>
    ///     Registers ASP.NET Core Identity: the user store, credential handling, passkeys, the
    ///     SSO session cookie, and the config-gated external login providers.
    /// </summary>
    internal static class IdentityConfigurator
    {

        /// <summary>
        ///     The claims the sign-in service records on the SSO cookie, which a security-stamp
        ///     refresh must carry forward: everything the policy engine reads back as evidence.
        /// </summary>
        private static readonly string[] SessionClaimTypes =
        [
            TellmaClaims.Sid,
            TellmaClaims.Methods,
            OpenIddict.Abstractions.OpenIddictConstants.Claims.AuthenticationTime,
            SignInClaims.PasskeyDeviceBound,
            SignInClaims.PasskeyAuthTime,
        ];

        /// <summary>The request item that marks a sign-in cookie refused for its ended session.</summary>
        private static readonly object EndedSessionRefusedKey = new();

        /// <summary>
        ///     Refuses a cookie whose session has ended: a sign-out, a "sign out everywhere" or the
        ///     prune sweep ended it in the registry, but a browser that kept the cookie (another
        ///     device, a restored tab, a copied cookie) still presents it. The security stamp alone
        ///     catches that only at its next validation, minutes later, and only when the stamp moved;
        ///     until then the cookie would reach the authorization endpoint, which refuses the grant
        ///     of an ended session, so the user could neither use the session nor sign in again.
        ///     Refusing the cookie here signs the browser out instead, and the next request asks for
        ///     a sign-in.
        ///     <para>
        ///         A cookie without a session identifier is refused the same way: the engine never
        ///         issues one, and no sign-out could reach it. A static asset is served without the
        ///         check, as it reads nothing of the user. A store that cannot answer fails the
        ///         request: the check never admits a session it could not read.
        ///     </para>
        /// </summary>
        /// <param name="validation">The cookie validation in progress, whose principal the stamp validator kept.</param>
        /// <returns>True when the cookie may stand; false when it was refused and its sign-out begun.</returns>
        private static async Task<bool> EnsureSessionActiveAsync(CookieValidatePrincipalContext validation)
        {
            HttpContext httpContext = validation.HttpContext;
            if (httpContext.GetEndpoint()?.Metadata.GetMetadata<StaticAssetDescriptor>() is not null)
            {
                return true;
            }

            // --- A session the registry holds as active keeps its cookie; no catch here, so a failed read fails the request ---
            string? sid = validation.Principal?.FindFirst(TellmaClaims.Sid)?.Value;
            if (!string.IsNullOrEmpty(sid)
                && await httpContext.RequestServices.GetRequiredService<ISessionRegistry>().IsActiveAsync(sid, httpContext.RequestAborted))
            {
                return true;
            }

            // --- The session has ended, or the cookie names none: no principal for this request, and the cookie goes ---
            validation.RejectPrincipal();
            await httpContext.SignOutAsync(validation.Scheme.Name);
            httpContext.Items[EndedSessionRefusedKey] = true;
            ILogger logger = httpContext.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger(typeof(IdentityConfigurator));
            SessionActivityLog.EndedSessionRefused(logger, sid ?? "(none)");
            return false;
        }

        /// <summary>Whether a request refused its sign-in cookie because the session had ended.</summary>
        /// <param name="httpContext">The request.</param>
        /// <returns>True when this request's cookie was refused.</returns>
        internal static bool RefusedEndedSession(HttpContext httpContext)
        {
            return httpContext.Items.ContainsKey(EndedSessionRefusedKey);
        }

        /// <summary>
        ///     Marks the session behind a still-valid cookie as seen, so the prune sweep measures
        ///     idleness against the same activity the cookie's sliding expiry does.
        ///     <para>
        ///         Without this the registry only learns of a session at sign-in and when a client
        ///         obtains tokens under it. A user who visits nothing but the account pages for a
        ///         whole cookie lifetime would look idle, and the sweep would retire a session
        ///         they are still signed into — quietly removing it from their devices list and
        ///         from the reach of "sign out everywhere".
        ///     </para>
        ///     <para>
        ///         Rate is bounded by the stamp validator, which is what sets
        ///         <see cref="CookieValidatePrincipalContext.ShouldRenew" /> here and does so no
        ///         more than once per validation interval per session, not once per request.
        ///     </para>
        /// </summary>
        /// <param name="validation">The cookie validation in progress.</param>
        /// <returns>A task that completes when the session has been marked, or skipped.</returns>
        private static async Task TouchSessionAsync(CookieValidatePrincipalContext validation)
        {
            if (!validation.ShouldRenew
                || validation.Principal?.Identity?.IsAuthenticated != true
                || validation.Principal.FindFirst(TellmaClaims.Sid)?.Value is not { Length: > 0 } sid)
            {
                return;
            }

            HttpContext httpContext = validation.HttpContext;
            try
            {
                ISessionRegistry registry = httpContext.RequestServices.GetRequiredService<ISessionRegistry>();
                await registry.TouchAsync(sid, httpContext.RequestAborted);
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                // Bookkeeping, on the authentication path: a store that cannot take the write must
                // not cost the user their request. The cost of losing one is that the session
                // looks slightly staler than it is, bounded by the next successful touch.
                SessionActivityLog.TouchFailed(
                    httpContext.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger(typeof(IdentityConfigurator)),
                    exception,
                    sid);
            }
        }

        /// <summary>Registers Identity and its cookie/passkey configuration.</summary>
        /// <param name="services">The service collection.</param>
        /// <param name="options">The registration-time options snapshot.</param>
        public static void Configure(IServiceCollection services, TellmaIdentityOptions options)
        {
            services
                .AddIdentity<TellmaIdentityUser, IdentityRole>(identity =>
                {
                    TellmaIdentityModelDefaults.ConfigureStoreOptions(identity);

                    identity.User.RequireUniqueEmail = true;

                    // Length over composition, per NIST guidance; passwords are off by default
                    // anyway and only ever an opt-in method.
                    identity.Password.RequiredLength = 12;
                    identity.Password.RequireDigit = false;
                    identity.Password.RequireLowercase = false;
                    identity.Password.RequireUppercase = false;
                    identity.Password.RequireNonAlphanumeric = false;

                    identity.Lockout.AllowedForNewUsers = true;
                    identity.Lockout.MaxFailedAccessAttempts = 5;
                    identity.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(5);
                })
                .AddEntityFrameworkStores<TellmaIdentityDbContext>()
                // Deliberately not AddDefaultTokenProviders(): the built-in email/phone providers
                // are TOTP-based and replayable within their window; the engine's single-use codes
                // replace them. Only the Data Protection provider (security-sensitive operations)
                // and the authenticator (TOTP second factor) are registered.
                .AddTokenProvider<DataProtectorTokenProvider<TellmaIdentityUser>>(TokenOptions.DefaultProvider)
                .AddTokenProvider<AuthenticatorTokenProvider<TellmaIdentityUser>>(TokenOptions.DefaultAuthenticatorProvider);

            // The SSO session cookie: "remember me" persists it (sliding); otherwise it is a
            // browser-session cookie. Short stamp revalidation gives sign-out-everywhere and
            // policy changes a tight upper bound.
            string prefix = options.PathBase;
            services.ConfigureApplicationCookie(cookie =>
            {
                if (options.Mode == TellmaIdentityDeploymentMode.InProc)
                {
                    // The engine shares the distribution's origin, and this scheme is the default one
                    // (AddIdentity's choice), so the host authenticates it on every request. The cookie
                    // is sent to the engine's path base alone, and read there alone, so a request to the
                    // distribution's own API reads neither the user nor the session from the store.
                    cookie.Cookie.Name = TellmaIdentityConstants.InProcSsoCookieName;
                    cookie.Cookie.Path = prefix;
                    cookie.CookieManager = new PathBoundCookieManager(prefix);
                }
                else
                {
                    cookie.Cookie.Name = TellmaIdentityConstants.SsoCookieName;
                }

                cookie.Cookie.HttpOnly = true;
                cookie.Cookie.SameSite = SameSiteMode.Lax;
                cookie.Cookie.SecurePolicy = options.Development.AllowInsecureHttp
                    ? CookieSecurePolicy.SameAsRequest
                    : CookieSecurePolicy.Always;
                cookie.LoginPath = prefix + "/Identity/Account/Login";
                cookie.LogoutPath = prefix + "/Identity/Account/Logout";
                cookie.AccessDeniedPath = prefix + "/Identity/Account/AccessDenied";
                cookie.ExpireTimeSpan = TimeSpan.FromDays(14);
                cookie.SlidingExpiration = true;

                // Assigning the event replaces Identity's default handler, so the stamp validation
                // it wires up is reinstated by hand before the additions: the session check on every
                // use of the cookie, then the activity mark. A cookie either check refuses is signed
                // out, and the rest are skipped.
                cookie.Events.OnValidatePrincipal = async validation =>
                {
                    await SecurityStampValidator.ValidatePrincipalAsync(validation);
                    if (validation.Principal is null || !await EnsureSessionActiveAsync(validation))
                    {
                        return;
                    }

                    await TouchSessionAsync(validation);
                };

                // The redirect to the sign-in page keeps the language the challenged request
                // asked for (spec 0010 §A.9). The request itself travels inside the return
                // address, where the sign-in page does not read it, so the language is repeated
                // as a value of the sign-in URL's own. The handler in place does the redirecting.
                Func<RedirectContext<CookieAuthenticationOptions>, Task> redirectToLogin = cookie.Events.OnRedirectToLogin;
                cookie.Events.OnRedirectToLogin = challenge =>
                {
                    if (CarriedQuery.Read(challenge.Request).UiLocales is { } uiLocales)
                    {
                        challenge.RedirectUri = QueryHelpers.AddQueryString(
                            challenge.RedirectUri, CarriedQuery.UiLocalesName, uiLocales);
                    }

                    // Whether this address challenges depends on who asks, so the challenge is
                    // never what a cache hands the same browser once it has signed in.
                    challenge.Response.Headers.CacheControl = "no-store";

                    return redirectToLogin(challenge);
                };
            });

            services.Configure<SecurityStampValidatorOptions>(static validator =>
            {
                validator.ValidationInterval = TimeSpan.FromMinutes(5);

                // Carry the engine's session evidence across a security-stamp refresh. The
                // validator rebuilds the principal from the user alone, so every claim added at
                // sign-in — the sid, when and how the user authenticated — is dropped, and a
                // session older than the validation interval could no longer mint tokens: the
                // next authorization failed with "the session must be re-established" until the
                // user signed in again. Identity preserves amr for the same reason; this is the
                // rest of the same evidence.
                validator.OnRefreshingPrincipal = context =>
                {
                    if (context.CurrentPrincipal?.Identity is not ClaimsIdentity current
                        || context.NewPrincipal?.Identity is not ClaimsIdentity refreshed)
                    {
                        return Task.CompletedTask;
                    }

                    foreach (string claimType in SessionClaimTypes)
                    {
                        // Replace rather than append: the refreshed principal may already carry a
                        // value from the user's own claims, and two would be ambiguous.
                        foreach (Claim stale in refreshed.FindAll(claimType).ToList())
                        {
                            refreshed.RemoveClaim(stale);
                        }

                        foreach (Claim carried in current.FindAll(claimType))
                        {
                            refreshed.AddClaim(new Claim(claimType, carried.Value));
                        }
                    }

                    return Task.CompletedTask;
                };
            });

            // Passkeys: discoverable resident keys with user verification, scoped to the issuer
            // host (the authority origin in standalone mode, so one passkey works across every
            // distribution).
            services.Configure<IdentityPasskeyOptions>(passkey =>
            {
                passkey.ServerDomain = !string.IsNullOrWhiteSpace(options.PasskeyServerDomain)
                    ? options.PasskeyServerDomain
                    : options.Issuer!.Host;
                passkey.ResidentKeyRequirement = "required";
                passkey.UserVerificationRequirement = "required";
            });

            // External providers register only when configured; the sign-in UI additionally
            // filters them by the tenant's allowed-methods list.
            AuthenticationBuilder authentication = services.AddAuthentication();
            if (options.ExternalProviders.Google.IsConfigured)
            {
                authentication.AddGoogle(google =>
                {
                    google.ClientId = options.ExternalProviders.Google.ClientId!;
                    google.ClientSecret = options.ExternalProviders.Google.ClientSecret ?? string.Empty;

                    // Google's userinfo response carries this and the handler's default claim
                    // actions do not read it, so without mapping it the claim is simply absent —
                    // and an invitation accepted through Google, which is allowed to link only
                    // against an address the provider vouches for, could never be honoured.
                    google.ClaimActions.MapJsonKey("email_verified", "email_verified");
                });
            }

            if (options.ExternalProviders.Microsoft.IsConfigured)
            {
                authentication.AddMicrosoftAccount(microsoft =>
                {
                    microsoft.ClientId = options.ExternalProviders.Microsoft.ClientId!;
                    microsoft.ClientSecret = options.ExternalProviders.Microsoft.ClientSecret ?? string.Empty;
                });
            }
        }
    }

    /// <summary>Source-generated log messages for the SSO cookie's session bookkeeping.</summary>
    internal static partial class SessionActivityLog
    {
        /// <summary>Recording a session as seen failed, and was swallowed.</summary>
        /// <param name="logger">The logger.</param>
        /// <param name="exception">The store failure.</param>
        /// <param name="sid">The session that could not be marked.</param>
        [LoggerMessage(Level = LogLevel.Warning, Message = "Could not record activity for session {Sid}.")]
        public static partial void TouchFailed(ILogger logger, Exception exception, string sid);

        /// <summary>A sign-in cookie named a session that has ended or is gone, or named none, and was refused.</summary>
        /// <param name="logger">The logger.</param>
        /// <param name="sid">The session the cookie named, or "(none)".</param>
        [LoggerMessage(Level = LogLevel.Information, Message = "Refused a sign-in cookie of session {Sid}: the session has ended, or the cookie names none.")]
        public static partial void EndedSessionRefused(ILogger logger, string sid);
    }
}
