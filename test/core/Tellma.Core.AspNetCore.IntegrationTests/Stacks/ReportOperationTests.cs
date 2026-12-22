// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Diagnostics;
using System.Globalization;
using System.Net;
using System.Text.Json.Nodes;
using Tellma.Core.Abstractions.Blobs;
using Tellma.Core.Abstractions.Jobs;
using Tellma.Core.AspNetCore.IntegrationTests.Infrastructure;

namespace Tellma.Core.AspNetCore.IntegrationTests.Stacks
{
    /// <summary>
    ///     Every projected report operation end to end on the reference distribution's live tenant: a
    ///     report the administrator saves untitled takes its default title and its creator as owner,
    ///     is read every way, shared with the editor who then reads it, published to everyone so the
    ///     restricted member reads it too, handed to the editor, who deactivates, reactivates and
    ///     deletes it, its grants going with it. A saved report and an inline one also run over the
    ///     wire, with their refusals, and with the problems of documents that fail at run. A saved
    ///     report is exported as a workbook, and its export started as a job the worker runs to a
    ///     kept export, each refused without its required argument.
    /// </summary>
    /// <param name="deployment">The suite's deployment.</param>
    [Trait("Category", "Integration")]
    public sealed class ReportOperationTests(AcmeDeployment deployment)
    {
        private const int Tenant = AcmeDeployment.LiveTenant;

        [Fact]
        public async Task A_report_is_saved_read_every_way_shared_its_audience_read_published_transferred_deactivated_reactivated_and_deleted()
        {
            using SpaClient admin = await deployment.SignInAsync(deployment.Administrator);
            using SpaClient editor = await deployment.SignInAsync(deployment.Editor);
            using SpaClient restricted = await deployment.SignInAsync(deployment.Restricted);
            int administrator = await deployment.AdministratorIdAsync(Tenant);
            int editorId = deployment.Editor.UserId!.Value;

            // --- Saved untitled: the default title, the creator as owner ---
            JsonNode saved = (await admin.PostAsync(Tenant, "reports/save", Wire.Save(new JsonObject
            {
                ["id"] = 0,
                ["title1"] = "",
                ["root"] = "gl.Center",
                ["kind"] = "List",
                ["definitionJson"] = /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Name" } ] } }""",
            }))).Expect(HttpStatusCode.OK);
            int id = Assert.Single(Wire.IdsOf(saved));
            JsonObject report = Assert.Single(Wire.Entities(saved));
            Assert.False(string.IsNullOrWhiteSpace(report["title1"]!.GetValue<string>()));
            Assert.Equal(administrator, report["ownerId"]!.GetValue<int>());
            string byId = string.Create(CultureInfo.InvariantCulture, $"Id = {id}");

            // --- Read every way; the editor and the restricted member see nothing yet ---
            Assert.Single(Wire.Rows((await admin.PostAsync(Tenant, "reports/query", Wire.Query("Title1", byId))).Expect(HttpStatusCode.OK)));
            JsonObject details = Assert.Single(Wire.Entities((await admin.PostAsync(Tenant, "reports/get", new JsonObject { ["id"] = id })).Expect(HttpStatusCode.OK)));
            Assert.Equal([id], Wire.IdsOf((await admin.PostAsync(Tenant, "reports/get-by-ids", Wire.Ids(id))).Expect(HttpStatusCode.OK)));
            Assert.Empty(Wire.Rows((await editor.PostAsync(Tenant, "reports/query", Wire.Query("Title1", byId))).Expect(HttpStatusCode.OK)));

            // --- Shared with the editor to view, then renamed by its owner ---
            _ = (await admin.PostAsync(Tenant, "reports/share", Arguments(id, new JsonObject
            {
                ["set"] = new JsonArray(new JsonObject { ["userId"] = editorId, ["access"] = "View" }),
            }))).Expect(HttpStatusCode.OK);
            Assert.Single(Wire.Rows((await editor.PostAsync(Tenant, "reports/query", Wire.Query("Title1", byId))).Expect(HttpStatusCode.OK)));

            // --- Its audience: the owner's and the editor's grants, each with its members and who cannot read the root ---
            JsonNode audience = (await admin.PostAsync(Tenant, "reports/audience", new JsonObject { ["id"] = id })).Expect(HttpStatusCode.OK);
            JsonNode?[] grants = [.. audience["grants"]!.AsArray().Where(static grant => grant!["kind"]!.GetValue<string>() is "Owner" or "UserShare")];
            Assert.Equal(
                [("Owner", administrator, "Owner", 1), ("UserShare", editorId, "View", 1)],
                grants.Select(static grant => (grant!["kind"]!.GetValue<string>(), grant["userId"]!.GetValue<int>(), grant["access"]!.GetValue<string>(), grant["members"]!.GetValue<int>())));
            Assert.All(grants, static grant => Assert.Single(grant!["cannotRead"]!.AsArray()));
            Assert.True(audience["total"]!.GetValue<int>() >= 2);
            details["title1"] = "Centers by name";
            JsonObject renamed = Assert.Single(Wire.Entities((await admin.PostAsync(Tenant, "reports/save", Wire.Save(details))).Expect(HttpStatusCode.OK)));
            Assert.Equal(("Centers by name", administrator), (renamed["title1"]!.GetValue<string>(), renamed["ownerId"]!.GetValue<int>()));

            // --- Published to everyone: the restricted member reads it ---
            Assert.Empty(Wire.Rows((await restricted.PostAsync(Tenant, "reports/query", Wire.Query("Title1", byId))).Expect(HttpStatusCode.OK)));
            _ = (await admin.PostAsync(Tenant, "reports/publish", Arguments(id, new JsonObject { ["everyone"] = true }))).Expect(HttpStatusCode.OK);
            Assert.Single(Wire.Rows((await restricted.PostAsync(Tenant, "reports/query", Wire.Query("Title1", byId))).Expect(HttpStatusCode.OK)));

            // --- Handed to the editor, who deactivates, reactivates and deletes it ---
            _ = (await admin.PostAsync(Tenant, "reports/transfer", Arguments(id, new JsonObject { ["ownerId"] = editorId }))).Expect(HttpStatusCode.OK);
            Assert.Equal(editorId, await deployment.ScalarAsync<int>(Tenant, string.Create(CultureInfo.InvariantCulture, $"SELECT [OwnerId] FROM [core].[Reports] WHERE [Id] = {id};")));
            JsonNode deactivated = (await editor.PostAsync(Tenant, "reports/deactivate", Wire.Ids(id))).Expect(HttpStatusCode.OK);
            Assert.False(Assert.Single(Wire.Entities(deactivated))["isActive"]!.GetValue<bool>());
            JsonNode activated = (await editor.PostAsync(Tenant, "reports/activate", Wire.Ids(id))).Expect(HttpStatusCode.OK);
            Assert.True(Assert.Single(Wire.Entities(activated))["isActive"]!.GetValue<bool>());
            _ = (await editor.PostAsync(Tenant, "reports/delete", Wire.Ids(id))).Expect(HttpStatusCode.OK);
            Assert.Empty(Wire.IdsOf((await admin.PostAsync(Tenant, "reports/get-by-ids", Wire.Ids(id))).Expect(HttpStatusCode.OK)));
            Assert.Equal(0, await deployment.ScalarAsync<int>(Tenant, string.Create(CultureInfo.InvariantCulture, $"SELECT COUNT(*) FROM [core].[ReportShares] WHERE [ReportId] = {id};")));
        }

        [Fact]
        public async Task A_saved_report_and_an_inline_report_run_over_the_wire_and_their_refusals_are_problems()
        {
            using SpaClient admin = await deployment.SignInAsync(deployment.Administrator);
            using SpaClient restricted = await deployment.SignInAsync(deployment.Restricted);

            // --- A list of the centers, saved with a parameter, run with its count ---
            JsonNode saved = (await admin.PostAsync(Tenant, "reports/save", Wire.Save(new JsonObject
            {
                ["id"] = 0,
                ["title1"] = "Centers to run",
                ["root"] = "gl.Center",
                ["kind"] = "List",
                ["definitionJson"] = /*lang=json,strict*/ """
                    { "formatVersion": 2, "parameters": [ { "key": "Except", "type": "String" } ], "filter": "Code != @Except", "list": { "columns": [ { "path": "Code" }, { "path": "Name" } ] } }
                    """,
            }))).Expect(HttpStatusCode.OK);
            int id = Assert.Single(Wire.IdsOf(saved));
            JsonNode run = (await admin.PostAsync(Tenant, "reports/run", new JsonObject
            {
                ["id"] = id,
                ["arguments"] = new JsonObject { ["Except"] = "none-such" },
                ["includeCount"] = true,
            })).Expect(HttpStatusCode.OK);

            // --- The envelope: the report, its echoed argument, its columns, and a table whose count holds its rows ---
            Assert.Equal((id, "List", "gl.Center", "Centers to run"), (run["id"]!.GetValue<int>(), run["kind"]!.GetValue<string>(), run["root"]!.GetValue<string>(), run["title"]!.GetValue<string>()));
            JsonNode argument = Assert.Single(run["arguments"]!.AsArray())!;
            Assert.Equal(("Except", "none-such", "Supplied"), (argument["key"]!.GetValue<string>(), argument["value"]!.GetValue<string>(), argument["source"]!.GetValue<string>()));
            Assert.Equal(["Code", "Name"], run["columns"]!.AsArray().Select(static column => column!["path"]!.GetValue<string>()));
            JsonNode table = run["table"]!;
            int rows = table["rows"]!["rows"]!.AsArray().Count;
            Assert.True(rows > 0);
            Assert.Equal(rows, table["count"]!.GetValue<int>());
            Assert.Equal(("gl.Center", 0), (table["identity"]!["entity"]!.GetValue<string>(), table["identity"]!["idOrdinal"]!.GetValue<int>()));
            Assert.Null(run["drill"]);

            // --- A member it is not shared with finds no such report ---
            _ = (await restricted.PostAsync(Tenant, "reports/run", new JsonObject { ["id"] = id })).ExpectProblem(HttpStatusCode.NotFound, "not-found");

            // --- An inline summary, the dashboard it names ignored: its totals equal its rows, and its drill opens the centers ---
            JsonNode summary = (await admin.PostAsync(Tenant, "reports/run", new JsonObject
            {
                ["inline"] = new JsonObject
                {
                    ["root"] = "gl.Center",
                    ["kind"] = "Summary",
                    ["document"] = JsonNode.Parse(/*lang=json,strict*/ """{ "formatVersion": 2, "summary": { "columns": [ { "path": "CenterType" }, { "expr": "count()" } ], "totals": true } }"""),
                },
                ["dashboardId"] = int.MaxValue,
            })).Expect(HttpStatusCode.OK);
            // A count is a long, which travels as a string.
            JsonNode counted = summary["table"]!;
            long total = counted["rows"]!["rows"]!.AsArray().Sum(static row => long.Parse(row![1]!.GetValue<string>(), CultureInfo.InvariantCulture));
            Assert.Equal(total, long.Parse(counted["totals"]!["rows"]![0]![1]!.GetValue<string>(), CultureInfo.InvariantCulture));
            Assert.Equal(("Summary", "centers"), (summary["kind"]!.GetValue<string>(), summary["drill"]!["segment"]!.GetValue<string>()));

            // --- An inline report missing a required argument, at its key ---
            JsonNode problem = (await admin.PostAsync(Tenant, "reports/run", new JsonObject
            {
                ["inline"] = new JsonObject
                {
                    ["root"] = "gl.Center",
                    ["kind"] = "List",
                    ["document"] = JsonNode.Parse(/*lang=json,strict*/ """{ "formatVersion": 2, "parameters": [ { "key": "Except", "type": "String", "required": true } ], "filter": "Code != @Except", "list": { "columns": [ { "path": "Code" } ] } }"""),
                },
            })).ExpectProblem(HttpStatusCode.UnprocessableEntity, "validation");
            JsonNode error = Assert.Single(problem["errors"]!.AsArray())!;
            Assert.Equal(("Report.ArgumentRequired", "arguments.except"), (error["code"]!.GetValue<string>(), error["path"]!.GetValue<string>()));

            _ = (await admin.PostAsync(Tenant, "reports/delete", Wire.Ids(id))).Expect(HttpStatusCode.OK);
        }

        [Fact]
        public async Task A_saved_report_that_no_longer_compiles_is_a_query_problem_at_its_member_and_an_inline_one_a_validation_problem_at_its_document()
        {
            using SpaClient admin = await deployment.SignInAsync(deployment.Administrator);

            // --- Saved valid, then its filter broken behind the save's back ---
            JsonNode saved = (await admin.PostAsync(Tenant, "reports/save", Wire.Save(new JsonObject
            {
                ["id"] = 0,
                ["title1"] = "Centers that will break",
                ["root"] = "gl.Center",
                ["kind"] = "List",
                ["definitionJson"] = /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Code" } ] } }""",
            }))).Expect(HttpStatusCode.OK);
            int id = Assert.Single(Wire.IdsOf(saved));
            const string Broken = /*lang=json,strict*/ """{ "formatVersion": 2, "filter": "Nonesuch > 1", "list": { "columns": [ { "path": "Code" } ] } }""";
            Assert.Equal(1, await deployment.ScalarAsync<int>(
                Tenant,
                string.Create(CultureInfo.InvariantCulture, $"UPDATE [core].[Reports] SET [DefinitionJson] = N'{Broken}', [ModifiedAt] = SYSDATETIMEOFFSET() WHERE [Id] = {id}; SELECT @@ROWCOUNT;")));

            // --- Run, it is a 400 query problem whose clause is the filter's pointer ---
            JsonNode invalid = (await admin.PostAsync(Tenant, "reports/run", new JsonObject { ["id"] = id })).ExpectProblem(HttpStatusCode.BadRequest, "query-invalid");
            Assert.Equal("/filter", Assert.Single(invalid["errors"]!.AsArray())!["path"]!.GetValue<string>());
            Assert.Equal("/filter", Assert.Single(invalid["errorDetails"]!["diagnostics"]!.AsArray())!["clause"]!.GetValue<string>());

            // --- An inline document breaking a rule: a 422 at the document, naming the member ---
            JsonNode rule = (await admin.PostAsync(Tenant, "reports/run", new JsonObject
            {
                ["inline"] = new JsonObject
                {
                    ["root"] = "gl.Center",
                    ["kind"] = "List",
                    ["document"] = JsonNode.Parse(/*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Nonesuch" } ] } }"""),
                },
            })).ExpectProblem(HttpStatusCode.UnprocessableEntity, "validation");
            JsonNode error = Assert.Single(rule["errors"]!.AsArray())!;
            Assert.Equal(("Report.UnknownPath", "inline.document"), (error["code"]!.GetValue<string>(), error["path"]!.GetValue<string>()));
            Assert.Equal("/list/columns/0/path", error["arguments"]!["pointer"]!.GetValue<string>());

            _ = (await admin.PostAsync(Tenant, "reports/delete", Wire.Ids(id))).Expect(HttpStatusCode.OK);
        }

        [Fact]
        public async Task A_saved_report_exports_a_workbook_and_starts_an_export_its_job_keeps_and_their_refusals_are_problems()
        {
            using SpaClient admin = await deployment.SteppedUpAsync(deployment.Administrator);

            // --- A center of its own, and a list of the centers saved with a parameter that finds it ---
            _ = await CenterOperationTests.CreateAsync(admin, "RX-C", "Report exported center", await CenterOperationTests.RootAsync(admin));
            JsonNode saved = (await admin.PostAsync(Tenant, "reports/save", Wire.Save(new JsonObject
            {
                ["id"] = 0,
                ["title1"] = "Centers to export",
                ["root"] = "gl.Center",
                ["kind"] = "List",
                ["definitionJson"] = /*lang=json,strict*/ """
                    { "formatVersion": 2, "parameters": [ { "key": "Code", "type": "String", "required": true } ], "filter": "Code = @Code", "list": { "columns": [ { "path": "Code" }, { "path": "Name" } ] } }
                    """,
            }))).Expect(HttpStatusCode.OK);
            int id = Assert.Single(Wire.IdsOf(saved));
            JsonObject Request(JsonObject? arguments)
            {
                return new() { ["id"] = id, ["arguments"] = arguments };
            }

            // --- Exported, it streams a workbook of the row its argument selects ---
            ExportTests.AssertWorkbook(await admin.PostAsync(Tenant, "reports/export", Request(new JsonObject { ["Code"] = "RX-C" })), "Report exported center");

            // --- Started, it hands the export to a job, which keeps the reports' export row over that one row ---
            JsonNode accepted = (await admin.PostAsync(Tenant, "reports/export/start", Request(new JsonObject { ["Code"] = "RX-C" }))).Expect(HttpStatusCode.Accepted);
            Assert.Null(accepted["resourceId"]);
            int jobId = accepted["jobId"]!.GetValue<int>();
            string status = string.Empty;
            var elapsed = Stopwatch.StartNew();
            while (elapsed.Elapsed < TimeSpan.FromSeconds(60) && status is not (nameof(JobStatus.Succeeded) or nameof(JobStatus.Failed) or nameof(JobStatus.Cancelled)))
            {
                await Task.Delay(TimeSpan.FromMilliseconds(250), TestContext.Current.CancellationToken);
                status = await deployment.ScalarAsync<string>(Tenant, string.Create(CultureInfo.InvariantCulture, $"SELECT CONCAT([Status], '') FROM [core].[Jobs] WHERE [Id] = {jobId};")) ?? string.Empty;
            }

            Assert.True(status == nameof(JobStatus.Succeeded), $"The job ended {status}.{Environment.NewLine}{deployment.Host.Warnings}");
            Assert.Equal(
                string.Create(CultureInfo.InvariantCulture, $"core.Report|Report|1|Committed|{BlobContentTypes.Xlsx}"),
                await deployment.ScalarAsync<string>(Tenant, string.Create(CultureInfo.InvariantCulture, $"""
                    SELECT CONCAT(E.[Resource], '|', E.[Kind], '|', E.[RowCount], '|', B.[State], '|', B.[ContentType])
                    FROM [core].[Exports] AS E JOIN [core].[Blobs] AS B ON B.[Id] = E.[FileId] WHERE E.[JobId] = {jobId};
                    """)));

            // --- Missing its required argument, neither the export nor its start runs: a 422 at the argument's key ---
            foreach (string route in new[] { "reports/export", "reports/export/start" })
            {
                JsonNode problem = (await admin.PostAsync(Tenant, route, Request(null))).ExpectProblem(HttpStatusCode.UnprocessableEntity, "validation");
                JsonNode error = Assert.Single(problem["errors"]!.AsArray())!;
                Assert.Equal(("Report.ArgumentRequired", "arguments.code"), (error["code"]!.GetValue<string>(), error["path"]!.GetValue<string>()));
            }

            _ = (await admin.PostAsync(Tenant, "reports/delete", Wire.Ids(id))).Expect(HttpStatusCode.OK);
        }

        /// <summary>An action's request over one report.</summary>
        /// <param name="id">The report.</param>
        /// <param name="arguments">The action's arguments.</param>
        /// <returns>The request.</returns>
        private static JsonObject Arguments(int id, JsonObject arguments)
        {
            return new JsonObject { ["ids"] = Wire.Array(id), ["arguments"] = arguments };
        }
    }
}
