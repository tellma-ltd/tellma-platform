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
    ///     A confirmed warning: a call that raises one answers its text and a token, writing nothing;
    ///     the same call with the token writes; and the token presented with changed input is refused
    ///     as a mismatch, writing nothing even when the changed input would raise no warning.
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

            // --- The token with other records: refused as a mismatch, with nothing to confirm in its place ---
            AssertMismatch(await McpCalls.RefusedAsync(client, McpToolNames.Save, WithConfirmation(Save(code, "Renamed before confirming"), token)));
            Assert.Equal(0, await CountAsync(client, code));

            // --- Sent without the token, the changed records are warned about afresh ---
            JsonObject afresh = await McpCalls.RefusedAsync(client, McpToolNames.Save, Save(code, "Renamed before confirming"));
            Assert.Equal("confirmation-required", McpCalls.Code(afresh));
            Assert.False(afresh.ContainsKey("refusedConfirmation"));
            Assert.NotEqual(token, afresh["confirmation"]!.GetValue<string>());
            Assert.Equal(0, await CountAsync(client, code));

            // --- The same call with its token, which the mismatch did not spend: saved ---
            JsonObject saved = McpCalls.Json(await McpCalls.CallAsync(client, McpToolNames.Save, WithConfirmation(arguments, token)));
            Assert.Equal("Flagged by an agent", saved["saved"]![0]!["name1"]!.GetValue<string>());
            Assert.Equal(1, await CountAsync(client, code));
        }

        [Fact]
        public async Task A_token_never_saves_changed_records_that_would_raise_no_warning()
        {
            await using McpClient client = await deployment.ConnectAsync();
            string suffix = Guid.NewGuid().ToString("N")[..8];
            string plain = "PLAIN-" + suffix;
            JsonObject warned = await McpCalls.RefusedAsync(client, McpToolNames.Save, Save(McpSuiteFeature.FlaggedPrefix + suffix, "Flagged by an agent"));
            string token = warned["confirmation"]!.GetValue<string>();

            // --- The code no longer flagged: the save would run unwarned, but the user agreed to another one ---
            AssertMismatch(await McpCalls.RefusedAsync(client, McpToolNames.Save, WithConfirmation(Save(plain, "Changed after the warning"), token)));
            Assert.Equal(0, await CountAsync(client, plain));

            // --- Sent on its own, it saves ---
            _ = await McpCalls.CallAsync(client, McpToolNames.Save, Save(plain, "Changed after the warning"));
            Assert.Equal(1, await CountAsync(client, plain));
        }

        [Fact]
        public async Task An_expired_token_never_saves_changed_records()
        {
            await using McpClient client = await deployment.ConnectAsync();
            string suffix = Guid.NewGuid().ToString("N")[..8];
            string plain = "PLAIN-" + suffix;
            string flagged = Save(McpSuiteFeature.FlaggedPrefix + suffix, "Flagged by an agent");
            string token = (await McpCalls.RefusedAsync(client, McpToolNames.Save, flagged))["confirmation"]!.GetValue<string>();
            deployment.Clock.Advance(TimeSpan.FromMinutes(5) + TimeSpan.FromSeconds(1));

            // --- Expired and given for other records: refused as a mismatch, though the save would raise no warning ---
            AssertMismatch(await McpCalls.RefusedAsync(client, McpToolNames.Save, WithConfirmation(Save(plain, "Changed after the warning"), token)));
            Assert.Equal(0, await CountAsync(client, plain));

            // --- Expired alone: the same records are warned about afresh, naming why ---
            JsonObject expired = await McpCalls.RefusedAsync(client, McpToolNames.Save, WithConfirmation(flagged, token));
            Assert.Equal("confirmation-required", McpCalls.Code(expired));
            Assert.Equal("expired", expired["refusedConfirmation"]!.GetValue<string>());
            Assert.Equal(0, await CountAsync(client, McpSuiteFeature.FlaggedPrefix + suffix));
        }

        [Fact]
        public async Task A_token_of_another_tool_or_another_user_saves_nothing()
        {
            await using McpClient client = await deployment.ConnectAsync();
            string suffix = Guid.NewGuid().ToString("N")[..8];

            // --- A delete's preview token, on a save that would raise no warning ---
            string plain = "PLAIN-" + suffix;
            JsonObject preview = McpCalls.Json(await McpCalls.CallAsync(client, McpToolNames.Delete, $$"""{"entity":"gl.Center","ids":[{{deployment.RootCenter}}]}"""));
            AssertMismatch(await McpCalls.RefusedAsync(
                client, McpToolNames.Save, WithConfirmation(Save(plain, "Saved with a delete's token"), preview["confirmation"]!.GetValue<string>())));
            Assert.Equal(0, await CountAsync(client, plain));

            // --- The editor's token, on the very save the editor was warned about ---
            string flagged = McpSuiteFeature.FlaggedPrefix + suffix;
            string arguments = Save(flagged, "Flagged by an agent");
            await using McpClient editor = await deployment.ConnectAsync(subject: McpDeployment.EditorSubject);
            JsonObject warned = await McpCalls.RefusedAsync(editor, McpToolNames.Save, arguments);
            Assert.Equal("confirmation-required", McpCalls.Code(warned));
            AssertMismatch(await McpCalls.RefusedAsync(client, McpToolNames.Save, WithConfirmation(arguments, warned["confirmation"]!.GetValue<string>())));
            Assert.Equal(0, await CountAsync(client, flagged));
        }

        [Fact]
        public async Task A_used_or_malformed_token_confirms_nothing_and_a_warning_names_why()
        {
            await using McpClient client = await deployment.ConnectAsync();

            // --- Malformed: the call is warned about as if it came without one ---
            string flagged = Drill(McpSuiteFeature.FlaggedPrefix + "used");
            JsonObject malformed = await McpCalls.RefusedAsync(client, McpToolNames.Action, WithConfirmation(flagged, "not-a-token"));
            Assert.Equal("confirmation-required", McpCalls.Code(malformed));
            Assert.Equal("malformed", malformed["refusedConfirmation"]!.GetValue<string>());

            // --- Used: the same ---
            string token = malformed["confirmation"]!.GetValue<string>();
            _ = await McpCalls.CallAsync(client, McpToolNames.Action, WithConfirmation(flagged, token));
            JsonObject used = await McpCalls.RefusedAsync(client, McpToolNames.Action, WithConfirmation(flagged, token));
            Assert.Equal("confirmation-required", McpCalls.Code(used));
            Assert.Equal("used", used["refusedConfirmation"]!.GetValue<string>());
        }

        [Fact]
        public async Task A_warned_action_s_token_runs_it_on_the_same_input_alone()
        {
            await using McpClient client = await deployment.ConnectAsync();
            int before = DrillRuns.Count;
            string flagged = Drill(McpSuiteFeature.FlaggedPrefix + "one");

            // --- Warned: a token, and nothing run ---
            JsonObject warned = await McpCalls.RefusedAsync(client, McpToolNames.Action, flagged);
            Assert.Equal("confirmation-required", McpCalls.Code(warned));
            string token = warned["confirmation"]!.GetValue<string>();

            // --- With other input, flagged or not: refused, and nothing run ---
            AssertMismatch(await McpCalls.RefusedAsync(client, McpToolNames.Action, WithConfirmation(Drill(McpSuiteFeature.FlaggedPrefix + "two"), token)));
            AssertMismatch(await McpCalls.RefusedAsync(client, McpToolNames.Action, WithConfirmation(Drill("plain"), token)));
            Assert.Equal(before, DrillRuns.Count);

            // --- With its own input, however spaced and ordered: run once ---
            string reordered = $$"""{ "confirmation": "{{token}}", "input": { "label" : "{{McpSuiteFeature.FlaggedPrefix}}one" }, "action": "{{DrillRuns.WarnedAction}}", "entity": "gl.Center" }""";
            _ = await McpCalls.CallAsync(client, McpToolNames.Action, reordered);
            Assert.Equal(before + 1, DrillRuns.Count);
        }

        /// <summary>Asserts the refusal of a token given for another call: the reason, what to do, and nothing to confirm.</summary>
        /// <param name="refused">The refusal.</param>
        private static void AssertMismatch(JsonObject refused)
        {
            Assert.Equal(409, refused["status"]!.GetValue<int>());
            Assert.Equal("confirmation-invalid", McpCalls.Code(refused));
            Assert.Equal("mismatch", refused["arguments"]!["reason"]!.GetValue<string>());
            Assert.Contains("without a confirmation", refused["instruction"]!.GetValue<string>(), StringComparison.Ordinal);
            Assert.All(["confirmation", "warnings", "preview"], member => Assert.False(refused.ContainsKey(member), member));
        }

        /// <summary>The warned drill's arguments.</summary>
        /// <param name="label">The drill's label.</param>
        /// <returns>The arguments, as JSON.</returns>
        private static string Drill(string label)
        {
            return new JsonObject
            {
                ["entity"] = "gl.Center",
                ["action"] = DrillRuns.WarnedAction,
                ["input"] = new JsonObject { ["label"] = label },
            }.ToJsonString();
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
                    ["name1"] = name,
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
