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
    ///     The confirmed delete: a call without a confirmation previews and deletes nothing; a
    ///     confirmation issued for other records is refused with a fresh preview; the right one
    ///     deletes; spent, it confirms nothing again; a hand-made one is refused as malformed with a
    ///     fresh preview; a tree's descendants are counted in the preview and go with it; a member
    ///     who may not delete, whether or not they may save, is refused before any preview; and a
    ///     client that declares form elicitation is asked within the call, deleting only on accept.
    /// </summary>
    /// <param name="deployment">The deployment.</param>
    [Collection(McpSuite.Name)]
    [Trait("Category", "Integration")]
    public sealed class DeleteTests(McpDeployment deployment)
    {
        [Fact]
        public async Task A_preview_deletes_nothing_a_foreign_token_is_refused_the_right_one_deletes_and_a_spent_one_confirms_nothing()
        {
            await using McpClient client = await deployment.ConnectAsync();
            long first = (await CentersAsync(client, "MCP-DEL-A", 1, deployment.RootCenter))[0];
            long second = (await CentersAsync(client, "MCP-DEL-B", 1, deployment.RootCenter))[0];

            // --- Without a confirmation: a preview naming the record, and nothing deleted ---
            JsonObject preview = await PreviewAsync(client, first);
            Assert.Equal(1, preview["count"]!.GetValue<int>());
            Assert.Equal(first, McpCalls.Id(Assert.Single(preview["records"]!.AsArray())!["id"]));
            Assert.True(preview.ContainsKey("expiresAt"));
            Assert.Equal(1, await CountAsync(client, first));

            // --- The token of another record's preview: refused, with this record's fresh preview ---
            string foreign = (await PreviewAsync(client, second))["confirmation"]!.GetValue<string>();
            JsonObject refused = await McpCalls.RefusedAsync(client, McpToolNames.Delete, Delete(first, foreign));
            Assert.Equal("confirmation-invalid", McpCalls.Code(refused));
            Assert.Equal("mismatch", refused["arguments"]!["reason"]!.GetValue<string>());
            Assert.Equal(first, McpCalls.Id(refused["preview"]!["records"]![0]!["id"]));
            Assert.Equal(1, await CountAsync(client, first));

            // --- The right token deletes ---
            string token = preview["confirmation"]!.GetValue<string>();
            _ = await McpCalls.CallAsync(client, McpToolNames.Delete, Delete(first, token));
            Assert.Equal(0, await CountAsync(client, first));

            // --- Spent, the token confirms nothing: the other record's own token, used once, is refused the second time ---
            string own = (await PreviewAsync(client, second))["confirmation"]!.GetValue<string>();
            _ = await McpCalls.CallAsync(client, McpToolNames.Delete, Delete(second, own));
            _ = await McpCalls.RefusedAsync(client, McpToolNames.Delete, Delete(second, own));
        }

        [Fact]
        public async Task A_tree_delete_previews_its_descendants_and_takes_them_with_it()
        {
            await using McpClient client = await deployment.ConnectAsync();
            string code = "MCP-TREE-" + Guid.NewGuid().ToString("N")[..8];
            JsonObject saved = McpCalls.Json(await McpCalls.CallAsync(client, McpToolNames.Save, new JsonObject
            {
                ["entity"] = "gl.Center",
                ["entities"] = new JsonArray(
                    new JsonObject { ["id"] = -1, ["code"] = code, ["name1"] = "Tree parent", ["centerType"] = "Abstract", ["parentId"] = deployment.RootCenter },
                    new JsonObject { ["id"] = -2, ["code"] = code + "-1", ["name1"] = "Tree child", ["centerType"] = "Sale", ["parentId"] = -1 }),
            }.ToJsonString()));
            long parent = McpCalls.Id(saved["saved"]![0]!["id"]);

            // --- The preview counts the descendant, and the token binds withDescendants ---
            string arguments = $$"""{"entity":"gl.Center","ids":[{{parent}}],"withDescendants":true}""";
            JsonObject preview = McpCalls.Json(await McpCalls.CallAsync(client, McpToolNames.Delete, arguments));
            Assert.Equal(1, preview["descendants"]!.GetValue<long>());
            string token = preview["confirmation"]!.GetValue<string>();
            JsonObject without = await McpCalls.RefusedAsync(client, McpToolNames.Delete, Delete(parent, token));
            Assert.Equal("mismatch", without["arguments"]!["reason"]!.GetValue<string>());

            // --- With its own token, the subtree goes ---
            _ = await McpCalls.CallAsync(client, McpToolNames.Delete, $$"""{"entity":"gl.Center","ids":[{{parent}}],"withDescendants":true,"confirmation":"{{token}}"}""");
            string left = await McpCalls.CallAsync(client, McpToolNames.Aggregate, $$"""{"entity":"gl.Center","select":"count()","filter":"Code = '{{code}}' or Code = '{{code}}-1'","includeInactive":true}""");
            Assert.Contains("| 0 |", left, StringComparison.Ordinal);
        }

        [Fact]
        public async Task A_member_who_may_not_delete_is_refused_before_any_preview()
        {
            long center;
            await using (McpClient admin = await deployment.ConnectAsync())
            {
                center = (await CentersAsync(admin, "MCP-DEL-R", 1, deployment.RootCenter))[0];
            }

            await using McpClient restricted = await deployment.ConnectAsync(subject: McpDeployment.RestrictedSubject);
            JsonObject refused = await McpCalls.RefusedAsync(restricted, McpToolNames.Delete, $$"""{"entity":"gl.Center","ids":[{{center}}]}""");

            Assert.Equal(403, refused["status"]!.GetValue<int>());
            Assert.False(refused.ContainsKey("confirmation"));
        }

        [Fact]
        public async Task A_member_who_may_save_but_not_delete_saves_and_is_refused_a_delete_before_any_preview()
        {
            await using McpClient editor = await deployment.ConnectAsync(subject: McpDeployment.EditorSubject);

            // --- The editor's save runs ---
            long center = (await CentersAsync(editor, "MCP-DEL-E", 1, deployment.RootCenter))[0];

            // --- The editor's delete: refused for the missing grant, with no preview, token or form ---
            JsonObject refused = await McpCalls.RefusedAsync(editor, McpToolNames.Delete, $$"""{"entity":"gl.Center","ids":[{{center}}]}""");
            Assert.Equal(403, refused["status"]!.GetValue<int>());
            Assert.False(refused.ContainsKey("confirmation"));
            Assert.False(refused.ContainsKey("preview"));

            await using McpClient admin = await deployment.ConnectAsync();
            Assert.Equal(1, await CountAsync(admin, center));
        }

        [Fact]
        public async Task A_hand_made_confirmation_confirms_nothing_and_is_refused_as_malformed_with_a_fresh_preview()
        {
            await using McpClient client = await deployment.ConnectAsync();
            long center = (await CentersAsync(client, "MCP-DEL-H", 1, deployment.RootCenter))[0];

            JsonObject refused = await McpCalls.RefusedAsync(client, McpToolNames.Delete, Delete(center, "not-a-token"));

            Assert.Equal(409, refused["status"]!.GetValue<int>());
            Assert.Equal("confirmation-invalid", McpCalls.Code(refused));
            Assert.Equal("malformed", refused["arguments"]!["reason"]!.GetValue<string>());
            Assert.Equal(center, McpCalls.Id(refused["preview"]!["records"]![0]!["id"]));
            Assert.NotNull(refused["preview"]!["confirmation"]);
            Assert.Equal(1, await CountAsync(client, center));
        }

        [Fact]
        public async Task A_client_that_declares_forms_is_asked_within_the_call_and_deletes_only_on_accept()
        {
            List<string?> asked = [];
            string answer = "decline";
            await using McpClient client = await deployment.ConnectAsync(options: McpCalls.AnsweringForms(asked, () => answer));
            long center = (await CentersAsync(client, "MCP-DEL-F", 1, deployment.RootCenter))[0];
            string arguments = $$"""{"entity":"gl.Center","ids":[{{center}}]}""";

            // --- Declined: the question is put within the call, with no preview or token, and nothing is deleted ---
            string declined = await McpCalls.CallAsync(client, McpToolNames.Delete, arguments);
            Assert.Equal(["Delete 1 record(s) of `gl.Center`?"], asked);
            Assert.Contains("declined", declined, StringComparison.Ordinal);
            Assert.DoesNotContain("confirmation", declined, StringComparison.Ordinal);
            Assert.Equal(1, await CountAsync(client, center));

            // --- Accepted: the record is deleted within the same call ---
            answer = "accept";
            _ = await McpCalls.CallAsync(client, McpToolNames.Delete, arguments);
            Assert.Equal(2, asked.Count);
            Assert.Equal(0, await CountAsync(client, center));
        }

        /// <summary>Saves new sale centers under a parent.</summary>
        /// <param name="client">The administrator's client.</param>
        /// <param name="prefix">The codes' prefix.</param>
        /// <param name="count">How many.</param>
        /// <param name="parentId">Their parent.</param>
        /// <returns>Their ids.</returns>
        internal static async Task<IReadOnlyList<long>> CentersAsync(McpClient client, string prefix, int count, long parentId)
        {
            ArgumentNullException.ThrowIfNull(client);
            string run = Guid.NewGuid().ToString("N")[..8];
            JsonArray entities = [];
            for (int index = 0; index < count; index++)
            {
                entities.Add(new JsonObject
                {
                    ["id"] = 0,
                    ["code"] = $"{prefix}-{run}-{index}",
                    ["name1"] = $"{prefix} {index}",
                    ["centerType"] = "Sale",
                    ["parentId"] = parentId,
                });
            }

            JsonObject saved = McpCalls.Json(await McpCalls.CallAsync(client, McpToolNames.Save, new JsonObject { ["entity"] = "gl.Center", ["entities"] = entities }.ToJsonString()));
            return [.. saved["saved"]!.AsArray().Select(static record => McpCalls.Id(record!["id"]))];
        }

        /// <summary>A delete's preview of one center.</summary>
        /// <param name="client">The client.</param>
        /// <param name="id">The center.</param>
        /// <returns>The preview.</returns>
        private static async Task<JsonObject> PreviewAsync(McpClient client, long id)
        {
            return McpCalls.Json(await McpCalls.CallAsync(client, McpToolNames.Delete, $$"""{"entity":"gl.Center","ids":[{{id}}]}"""));
        }

        /// <summary>A delete's arguments for one center with a confirmation.</summary>
        /// <param name="id">The center.</param>
        /// <param name="confirmation">The confirmation.</param>
        /// <returns>The arguments, as JSON.</returns>
        private static string Delete(long id, string confirmation)
        {
            return $$"""{"entity":"gl.Center","ids":[{{id}}],"confirmation":"{{confirmation}}"}""";
        }

        /// <summary>How many centers, active or not, have an id.</summary>
        /// <param name="client">The client.</param>
        /// <param name="id">The id.</param>
        /// <returns>The count.</returns>
        private static async Task<int> CountAsync(McpClient client, long id)
        {
            string text = await McpCalls.CallAsync(client, McpToolNames.Aggregate, $$"""{"entity":"gl.Center","select":"count()","filter":"Id = {{id}}","includeInactive":true}""");
            return text.Contains("| 1 |", StringComparison.Ordinal) ? 1 : 0;
        }
    }
}
