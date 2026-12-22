// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using System.Net;
using System.Text.Json.Nodes;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.AspNetCore.IntegrationTests.Infrastructure;

namespace Tellma.Core.AspNetCore.IntegrationTests.Stacks
{
    /// <summary>
    ///     The stored dashboards end to end on the reference distribution's live tenant: a dashboard
    ///     the administrator saves untitled takes its default title and shows a stored report; shared
    ///     with the editor, who is notified, reads it with its view extra and runs its report through
    ///     it with no share of the report, in the background without stamping the editor's activity;
    ///     the report it shows refuses deletion; and the share's removal withdraws the notice.
    /// </summary>
    /// <param name="deployment">The suite's deployment.</param>
    [Trait("Category", "Integration")]
    public sealed class DashboardOperationTests(AcmeDeployment deployment)
    {
        private const int Tenant = AcmeDeployment.LiveTenant;

        [Fact]
        public async Task A_shared_dashboard_lets_its_viewer_run_its_report_and_keeps_the_report_from_deletion()
        {
            using SpaClient admin = await deployment.SignInAsync(deployment.Administrator);
            using SpaClient editor = await deployment.SignInAsync(deployment.Editor);
            int administrator = await deployment.AdministratorIdAsync(Tenant);
            int editorId = deployment.Editor.UserId!.Value;

            // --- A stored report, and an untitled dashboard that shows it ---
            JsonNode savedReport = (await admin.PostAsync(Tenant, "reports/save", Wire.Save(new JsonObject
            {
                ["id"] = 0,
                ["title1"] = "Centers on a dashboard",
                ["root"] = "gl.Center",
                ["kind"] = "List",
                ["definitionJson"] = /*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "path": "Name" } ] } }""",
            }))).Expect(HttpStatusCode.OK);
            int report = Assert.Single(Wire.IdsOf(savedReport));
            JsonNode saved = (await admin.PostAsync(Tenant, "dashboards/save", Wire.Save(new JsonObject
            {
                ["id"] = 0,
                ["title1"] = "",
                ["widgets"] = new JsonArray(new JsonObject
                {
                    ["id"] = 0,
                    ["type"] = "core.report",
                    ["reportId"] = report,
                    ["x"] = 0,
                    ["y"] = 0,
                    ["w"] = 6,
                    ["h"] = 9,
                }),
            }))).Expect(HttpStatusCode.OK);
            int id = Assert.Single(Wire.IdsOf(saved));
            JsonObject dashboard = Assert.Single(Wire.Entities(saved));
            Assert.Equal(("Untitled dashboard", administrator), (dashboard["title1"]!.GetValue<string>(), dashboard["ownerId"]!.GetValue<int>()));
            string notices = string.Create(CultureInfo.InvariantCulture, $"SELECT COUNT(*) FROM [core].[Notifications] WHERE [Type] = N'core.dashboard.shared' AND [DedupKey] = N'core.Dashboard:{id}' AND [UserId] = {editorId};");

            // --- Unshared, the editor runs the report through it to no avail ---
            _ = (await editor.PostAsync(Tenant, "reports/run", new JsonObject { ["id"] = report, ["dashboardId"] = id })).ExpectProblem(HttpStatusCode.NotFound, "not-found");

            // --- Shared with the editor to view: notified, it reads the dashboard and its view ---
            _ = (await admin.PostAsync(Tenant, "dashboards/share", Arguments(id, new JsonObject
            {
                ["set"] = new JsonArray(new JsonObject { ["userId"] = editorId, ["access"] = "View" }),
            }))).Expect(HttpStatusCode.OK);
            Assert.Equal(1, await deployment.ScalarAsync<int>(Tenant, notices));
            JsonNode read = (await editor.PostAsync(Tenant, "dashboards/get", new JsonObject { ["id"] = id, ["include"] = new JsonArray("view") })).Expect(HttpStatusCode.OK);
            JsonNode tile = Assert.Single(read["extras"]!["view"]!["widgets"]!.AsArray())!;
            Assert.Equal((report, "Centers on a dashboard", false), (tile["report"]!["id"]!.GetValue<int>(), tile["report"]!["title1"]!.GetValue<string>(), tile["report"]!["readable"]!.GetValue<bool>()));

            // --- The editor runs the report through the dashboard, though not directly ---
            JsonNode run = (await editor.PostAsync(Tenant, "reports/run", new JsonObject { ["id"] = report, ["dashboardId"] = id })).Expect(HttpStatusCode.OK);
            Assert.Equal(report, run["id"]!.GetValue<int>());
            _ = (await editor.PostAsync(Tenant, "reports/run", new JsonObject { ["id"] = report })).ExpectProblem(HttpStatusCode.NotFound, "not-found");

            // --- A tile's background refresh leaves the editor's activity as it was ---
            string activity = string.Create(CultureInfo.InvariantCulture, $"SELECT CONVERT(nvarchar(40), [LastActiveAt], 127) FROM [core].[UserStamps] WHERE [UserId] = {editorId};");
            string? before = await deployment.ScalarAsync<string>(Tenant, activity);
            _ = (await editor.PostAsync(
                Tenant,
                "reports/run",
                new JsonObject { ["id"] = report, ["dashboardId"] = id },
                configure: static request =>
                {
                    request.Headers.Add(TellmaHeaders.Activity, "background");
                    request.Headers.Add(TellmaHeaders.Priority, "low");
                })).Expect(HttpStatusCode.OK);
            Assert.Equal(before, await deployment.ScalarAsync<string>(Tenant, activity));

            // --- The report it shows refuses deletion, naming the dashboard ---
            JsonNode refused = (await admin.PostAsync(Tenant, "reports/delete", Wire.Ids(report))).ExpectProblem(HttpStatusCode.UnprocessableEntity, "validation");
            JsonNode error = Assert.Single(refused["errors"]!.AsArray())!;
            Assert.Equal("Report.InUse", error["code"]!.GetValue<string>());

            // --- The share's removal withdraws the notice; the dashboard, then the report, delete ---
            _ = (await admin.PostAsync(Tenant, "dashboards/share", Arguments(id, new JsonObject { ["remove"] = new JsonArray(editorId) }))).Expect(HttpStatusCode.OK);
            Assert.Equal(0, await deployment.ScalarAsync<int>(Tenant, notices));
            _ = (await admin.PostAsync(Tenant, "dashboards/delete", Wire.Ids(id))).Expect(HttpStatusCode.OK);
            _ = (await admin.PostAsync(Tenant, "reports/delete", Wire.Ids(report))).Expect(HttpStatusCode.OK);
        }

        /// <summary>An action's body over one dashboard.</summary>
        /// <param name="id">The dashboard.</param>
        /// <param name="arguments">The action's arguments.</param>
        /// <returns>The body.</returns>
        private static JsonObject Arguments(int id, JsonObject arguments)
        {
            return new JsonObject { ["ids"] = new JsonArray(id), ["arguments"] = arguments };
        }
    }
}
