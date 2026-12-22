// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using ModelContextProtocol.Client;
using System.Text.Json.Nodes;
using Tellma.Core.Mcp.IntegrationTests.Infrastructure;

namespace Tellma.Core.Mcp.IntegrationTests.Safety
{
    /// <summary>
    ///     What the write tools refuse whatever the token: a read-only tenant's writes, while its reads
    ///     and an action it admits still run; a user's save, invitation and credentials, which stay in
    ///     the web app and which the entity's description never mentions; and a save the caller holds
    ///     no grant for.
    /// </summary>
    /// <param name="deployment">The deployment.</param>
    [Collection(McpSuite.Name)]
    [Trait("Category", "Integration")]
    public sealed class AccessTests(McpDeployment deployment)
    {
        [Fact]
        public async Task A_read_only_tenant_answers_reads_and_refuses_a_save_as_an_error_result()
        {
            await using McpClient client = await deployment.ConnectAsync(McpDeployment.ReadOnlyTenant);

            // --- Its reads run ---
            string centers = await McpCalls.CallAsync(client, McpToolNames.Query, /*lang=json,strict*/ """{"entity":"gl.Center","select":"Id, Code","top":1}""");
            Assert.Contains("| Id | Code |", centers, StringComparison.Ordinal);

            // --- A save is refused before any service call ---
            JsonObject refused = await McpCalls.RefusedAsync(
                client,
                McpToolNames.Save,
                /*lang=json,strict*/ """{"entity":"gl.Center","entities":[{"id":0,"code":"MCP-READONLY","name1":"Never saved","centerType":"Sale"}]}""");
            Assert.Equal("tenant-read-only", McpCalls.Code(refused));

            // --- An action the read-only state admits still runs ---
            _ = await McpCalls.CallAsync(client, McpToolNames.Action, /*lang=json,strict*/ """{"entity":"core.User","action":"me/preferences/set","input":{"items":[{"key":"mcpSuite","value":"read-only"}]}}""");
        }

        [Fact]
        public async Task A_user_s_save_invitation_credentials_and_activation_are_refused_and_never_described()
        {
            await using McpClient client = await deployment.ConnectAsync();
            int user = (int)McpCalls.Id(McpCalls.Json(await McpCalls.CallAsync(client, McpToolNames.Whoami))["user"]!["id"]);

            string[] calls =
            [
                $$"""{"entity":"core.User","entities":[{"id":{{user}},"name1":"Renamed by an agent"}]}""",
                $$"""{"entity":"core.User","action":"invite","ids":[{{user}}]}""",
                $$"""{"entity":"core.User","action":"issue-credentials","id":{{user}}}""",
                $$"""{"entity":"core.User","action":"deactivate","ids":[{{user}}]}""",
            ];
            foreach (string arguments in calls)
            {
                string tool = arguments.Contains("\"action\"", StringComparison.Ordinal) ? McpToolNames.Action : McpToolNames.Save;
                JsonObject refused = await McpCalls.RefusedAsync(client, tool, arguments);
                Assert.Equal("sensitive-operation", McpCalls.Code(refused));
                Assert.Contains("web app", refused["title"]!.GetValue<string>(), StringComparison.Ordinal);
            }

            // --- The description names none of them ---
            string described = await McpCalls.CallAsync(client, McpToolNames.Describe, /*lang=json,strict*/ """{"entity":"core.User"}""");
            foreach (string action in (string[])["### invite", "### issue-credentials", "### activate", "### deactivate"])
            {
                Assert.DoesNotContain(action, described, StringComparison.Ordinal);
            }
        }

        [Fact]
        public async Task A_member_without_the_grant_is_refused_a_save()
        {
            await using McpClient restricted = await deployment.ConnectAsync(subject: McpDeployment.RestrictedSubject);

            JsonObject refused = await McpCalls.RefusedAsync(
                restricted,
                McpToolNames.Save,
                $$"""{"entity":"gl.Center","entities":[{"id":0,"code":"MCP-RESTRICTED","name1":"Never saved","centerType":"Sale","parentId":{{deployment.RootCenter}}}]}""");

            Assert.Equal(403, refused["status"]!.GetValue<int>());
        }
    }
}
