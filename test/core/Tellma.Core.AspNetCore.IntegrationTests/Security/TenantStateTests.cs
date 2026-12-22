// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using System.Net;
using System.Text.Json.Nodes;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.AspNetCore.IntegrationTests.Infrastructure;
using Tellma.Core.Migrator;
using Tellma.Distro.Acme.TestSupport;

namespace Tellma.Core.AspNetCore.IntegrationTests.Security
{
    /// <summary>
    ///     The verdict matrix: the deployment's third tenant driven by the migrator, as an operator
    ///     drives it, from <c>Provisioning</c> through <c>Active</c>, <c>ReadOnly</c>, <c>Frozen</c>,
    ///     <c>Suspended</c> and <c>Retired</c>, and in each state the administrator's read, save, and
    ///     locale change (an action a soft lock allows), and a support request with its screenshot's
    ///     upload (mutations a soft lock refuses as it refuses the save), sent through the composed
    ///     host; and in each state a stranger, answered as by a missing tenant.
    /// </summary>
    /// <param name="deployment">The suite's deployment.</param>
    [Trait("Category", "Integration")]
    public sealed class TenantStateTests(AcmeDeployment deployment)
    {
        /// <summary>A screenshot's bytes: a PNG signature and a few more.</summary>
        private static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0];

        [Fact]
        public async Task Each_tenant_state_serves_or_refuses_a_read_a_save_an_action_allowed_when_read_only_and_a_support_request()
        {
            int tenant = deployment.StateTenant;
            using SpaClient admin = await deployment.SignInAsync(deployment.Administrator);
            using SpaClient stranger = await deployment.SignInAsync(deployment.Stranger);

            // --- Provisioning: no tenant to anyone ---
            await AssertAsync(admin, stranger, tenant, read: TenantProblemCodes.NotFound, save: TenantProblemCodes.NotFound, locale: TenantProblemCodes.NotFound);

            // --- The provisioning resumed, its invitation answered this time: Active serves everything ---
            MigratorResult resumed = await deployment.Acme.RunAsync(
                "provision", "--tenant", tenant.ToString(CultureInfo.InvariantCulture), "--admin-email", AcmeSignIn.Administrator);
            Assert.True(resumed.ExitCode == MigratorExitCodes.Converged, resumed.ToString());
            Assert.Equal(nameof(TenantState.Active), await deployment.Acme.StateAsync(tenant));
            await deployment.RefreshCatalogAsync();
            await AssertAsync(admin, stranger, tenant, read: null, save: null, locale: null);

            // --- ReadOnly: reads and the allowed action served, the save refused ---
            await MoveAsync(tenant, TenantState.ReadOnly);
            await AssertAsync(admin, stranger, tenant, read: null, save: TenantProblemCodes.ReadOnly, locale: null);

            // --- Frozen: reads served, every mutation refused ---
            await MoveAsync(tenant, TenantState.Frozen);
            await AssertAsync(admin, stranger, tenant, read: null, save: TenantProblemCodes.Frozen, locale: TenantProblemCodes.Frozen);

            // --- Suspended: everything refused ---
            await MoveAsync(tenant, TenantState.Suspended);
            await AssertAsync(admin, stranger, tenant, read: TenantProblemCodes.Suspended, save: TenantProblemCodes.Suspended, locale: TenantProblemCodes.Suspended);

            // --- Retired: no tenant to anyone ---
            await MoveAsync(tenant, TenantState.Retired);
            await AssertAsync(admin, stranger, tenant, read: TenantProblemCodes.NotFound, save: TenantProblemCodes.NotFound, locale: TenantProblemCodes.NotFound);
        }

        /// <summary>Moves the tenant with the migrator's <c>set-state</c>, then refreshes the host's snapshot.</summary>
        /// <param name="tenant">The tenant.</param>
        /// <param name="state">The new state.</param>
        /// <returns>A task that completes when the host holds the state.</returns>
        private async Task MoveAsync(int tenant, TenantState state)
        {
            await deployment.Acme.SetStateAsync(tenant, state, "verdict matrix");
            await deployment.RefreshCatalogAsync();
        }

        /// <summary>
        ///     Sends the five requests and asserts each was served or refused with its code, then a
        ///     stranger's read and save, which every state answers as a missing tenant's.
        /// </summary>
        /// <param name="admin">The administrator.</param>
        /// <param name="stranger">Someone signed in who is no member of the tenant.</param>
        /// <param name="tenant">The tenant.</param>
        /// <param name="read">The read's refusal; null when it is served.</param>
        /// <param name="save">The save's refusal, which the support request and the screenshot's upload share; null when it is served.</param>
        /// <param name="locale">The locale change's refusal; null when it is served.</param>
        /// <returns>A task that completes when the assertions ran.</returns>
        private static async Task AssertAsync(SpaClient admin, SpaClient stranger, int tenant, string? read, string? save, string? locale)
        {
            string code = "TS-" + Guid.NewGuid().ToString("N")[..8];
            Assert.Multiple(
                await VerdictAsync(admin.PostAsync(tenant, "centers/query", new JsonObject { ["select"] = "Code", ["take"] = 1 }), read, "read"),
                await VerdictAsync(admin.PostAsync(tenant, "centers/save", Wire.Save(new JsonObject { ["id"] = 0, ["code"] = code, ["name1"] = code, ["centerType"] = "Sale" })), save, "save"),
                await VerdictAsync(admin.PostAsync(tenant, "users/me/locale", new JsonObject { ["timeZone"] = "Africa/Addis_Ababa" }), locale, "locale"),
                await VerdictAsync(admin.PostAsync(tenant, "support-requests/submit", SupportRequest()), save, "support request"),
                await VerdictAsync(admin.UploadAsync(tenant, "support-screenshot", Png, "image/png", "screen.png"), save, "screenshot upload", HttpStatusCode.Created),
                await VerdictAsync(stranger.PostAsync(tenant, "centers/query", new JsonObject { ["select"] = "Code", ["take"] = 1 }), TenantProblemCodes.NotFound, "stranger's read"),
                await VerdictAsync(stranger.PostAsync(tenant, "users/me/locale", new JsonObject { ["timeZone"] = "Africa/Addis_Ababa" }), TenantProblemCodes.NotFound, "stranger's write"));
        }

        /// <summary>A support request's body: a message and the smallest diagnostic document, without page data.</summary>
        /// <returns>The body.</returns>
        private static JsonObject SupportRequest()
        {
            return new JsonObject
            {
                ["message"] = "The verdict matrix reports a problem.",
                ["uiVersion"] = "1.0.0",
                ["traceIds"] = new JsonArray(),
                ["includesPageData"] = false,
                ["dump"] = new JsonObject { ["format"] = "tellma-support-dump", ["includesPageData"] = false },
            };
        }

        /// <summary>The assertion of one request's verdict.</summary>
        /// <param name="request">The request.</param>
        /// <param name="refusal">Its refusal's code; null when it is served.</param>
        /// <param name="name">The request's name, for a failure's message.</param>
        /// <param name="served">The status of a request that is served.</param>
        /// <returns>The assertion.</returns>
        private static async Task<Action> VerdictAsync(Task<ApiResponse> request, string? refusal, string name, HttpStatusCode served = HttpStatusCode.OK)
        {
            ApiResponse response = await request;
            HttpStatusCode status = refusal switch
            {
                null => served,
                TenantProblemCodes.NotFound => HttpStatusCode.NotFound,
                _ => HttpStatusCode.Forbidden,
            };
            return () => Assert.True(
                response.Status == status && (refusal is null || response.Code == refusal),
                $"The {name} expected {(int)status} {refusal}, answered {response}");
        }
    }
}
