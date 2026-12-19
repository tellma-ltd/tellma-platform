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
    ///     A confirmed warning: a save that raises one answers its text and a token, saving nothing;
    ///     the same call with the token saves; and the token presented with other records confirms
    ///     nothing, answering a fresh warning that names why the token was refused.
    /// </summary>
    /// <param name="deployment">The deployment.</param>
    [Collection(McpSuite.Name)]
    [Trait("Category", "Integration")]
    public sealed class WarningTests(McpDeployment deployment)
    {
        [Fact]
        public async Task A_warning_is_confirmed_by_its_token_on_the_same_records_alone()
        {
            await using McpClient client = await deployment.ConnectAsync();
            string code = McpSuiteFeature.FlaggedPrefix + Guid.NewGuid().ToString("N")[..8];
            string arguments = Save(code, "Flagged by an agent");

            // --- Warned: the warning's key and text, a token, and nothing saved ---
            JsonObject warned = await McpCalls.RefusedAsync(client, McpToolNames.Save, arguments);
            Assert.Equal("confirmation-required", McpCalls.Code(warned));
            JsonObject warning = Assert.IsType<JsonObject>(Assert.Single(warned["warnings"]!.AsArray()));
            Assert.Equal(McpSuiteFeature.FlaggedKey, warning["key"]!.GetValue<string>());
            // The text is the feature's message, found under the key with each dot written '_', not the key itself.
            string text = warning["text"]!.GetValue<string>();
            Assert.False(string.IsNullOrWhiteSpace(text));
            Assert.NotEqual(McpSuiteFeature.FlaggedKey, text);
            string token = warned["confirmation"]!.GetValue<string>();
            Assert.Equal(0, await CountAsync(client, code));

            // --- The token with other records: refused as a mismatch, and a fresh warning in its place ---
            JsonObject changed = await McpCalls.RefusedAsync(client, McpToolNames.Save, WithConfirmation(Save(code, "Renamed before confirming"), token));
            Assert.Equal("confirmation-required", McpCalls.Code(changed));
            Assert.Equal("mismatch", changed["refusedConfirmation"]!.GetValue<string>());
            Assert.NotEqual(token, changed["confirmation"]!.GetValue<string>());
            Assert.Equal(0, await CountAsync(client, code));

            // --- The same call with its token: saved ---
            JsonObject saved = McpCalls.Json(await McpCalls.CallAsync(client, McpToolNames.Save, WithConfirmation(arguments, token)));
            Assert.Equal("Flagged by an agent", saved["saved"]![0]!["name"]!.GetValue<string>());
            Assert.Equal(1, await CountAsync(client, code));
        }

        /// <summary>The save tool's arguments for one flagged center under the root.</summary>
        /// <param name="code">The code.</param>
        /// <param name="name">The name.</param>
        /// <returns>The arguments, as JSON.</returns>
        private string Save(string code, string name)
        {
            return new JsonObject
            {
                ["entity"] = "gl.Center",
                ["entities"] = new JsonArray(new JsonObject
                {
                    ["id"] = 0,
                    ["code"] = code,
                    ["name"] = name,
                    ["centerType"] = "Sale",
                    ["parentId"] = deployment.RootCenter,
                }),
            }.ToJsonString();
        }

        /// <summary>Arguments with a confirmation added.</summary>
        /// <param name="arguments">The arguments, as JSON.</param>
        /// <param name="confirmation">The confirmation.</param>
        /// <returns>The arguments with it, as JSON.</returns>
        private static string WithConfirmation(string arguments, string confirmation)
        {
            JsonObject parsed = JsonNode.Parse(arguments)!.AsObject();
            parsed["confirmation"] = confirmation;
            return parsed.ToJsonString();
        }

        /// <summary>How many centers, active or not, have a code.</summary>
        /// <param name="client">The client.</param>
        /// <param name="code">The code.</param>
        /// <returns>The count.</returns>
        private static async Task<int> CountAsync(McpClient client, string code)
        {
            string text = await McpCalls.CallAsync(client, McpToolNames.Aggregate, $$"""{"entity":"gl.Center","select":"count()","filter":"Code = '{{code}}'","includeInactive":true}""");
            return text.Contains("| 1 |", StringComparison.Ordinal) ? 1 : 0;
        }
    }
}
