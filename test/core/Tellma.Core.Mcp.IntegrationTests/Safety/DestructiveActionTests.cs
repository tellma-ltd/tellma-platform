// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using ModelContextProtocol.Client;
using ModelContextProtocol.Protocol;
using System.Text.Json.Nodes;
using Tellma.Core.Mcp.IntegrationTests.Infrastructure;

namespace Tellma.Core.Mcp.IntegrationTests.Safety
{
    /// <summary>
    ///     A destructive action's confirmation, over the suite's drill, which changes nothing but its
    ///     count: a preview runs nothing; the right token runs it once; a replay on the same instance
    ///     is refused as used, while the other instance over the same key ring accepts it once; a
    ///     token for other input is refused, and one past its lifetime is refused as expired; a client
    ///     that can put a form to its user is asked within the call, a decline running nothing, or,
    ///     when the server sees no form capability, given the preview and token, the path taken
    ///     written to the test's output; and a preview is refused to a member without the action's
    ///     grant.
    /// </summary>
    /// <param name="deployment">The deployment.</param>
    [Collection(McpSuite.Name)]
    [Trait("Category", "Integration")]
    public sealed class DestructiveActionTests(McpDeployment deployment)
    {
        [Fact]
        public async Task A_drill_runs_once_per_token_on_each_instance_and_never_on_a_preview()
        {
            await using McpClient first = await deployment.ConnectAsync();
            await using McpClient second = await deployment.ConnectAsync(host: deployment.Second);
            int before = DrillRuns.Count;

            // --- The preview: the input echoed, a token, and nothing run ---
            JsonObject preview = McpCalls.Json(await McpCalls.CallAsync(first, McpToolNames.Action, Drill("replay")));
            Assert.Equal("replay", preview["input"]!["label"]!.GetValue<string>());
            string token = preview["confirmation"]!.GetValue<string>();
            Assert.Equal(before, DrillRuns.Count);

            // --- The token runs it once ---
            JsonObject ran = McpCalls.Json(await McpCalls.CallAsync(first, McpToolNames.Action, Drill("replay", token)));
            Assert.Equal("replay", ran["result"]!["label"]!.GetValue<string>());
            Assert.Equal(before + 1, DrillRuns.Count);

            // --- The same instance refuses it again, with a fresh preview ---
            JsonObject replayed = await McpCalls.RefusedAsync(first, McpToolNames.Action, Drill("replay", token));
            Assert.Equal("confirmation-invalid", McpCalls.Code(replayed));
            Assert.Equal("used", replayed["arguments"]!["reason"]!.GetValue<string>());
            Assert.NotNull(replayed["preview"]!["confirmation"]);
            Assert.Equal(before + 1, DrillRuns.Count);

            // --- The other instance has no record of it: it accepts it once, then refuses it too ---
            _ = await McpCalls.CallAsync(second, McpToolNames.Action, Drill("replay", token));
            Assert.Equal(before + 2, DrillRuns.Count);
            JsonObject again = await McpCalls.RefusedAsync(second, McpToolNames.Action, Drill("replay", token));
            Assert.Equal("used", again["arguments"]!["reason"]!.GetValue<string>());
            Assert.Equal(before + 2, DrillRuns.Count);
        }

        [Fact]
        public async Task A_token_for_other_input_or_past_its_lifetime_is_refused()
        {
            await using McpClient client = await deployment.ConnectAsync();
            int before = DrillRuns.Count;

            // --- Issued for one label, presented with another ---
            string token = McpCalls.Json(await McpCalls.CallAsync(client, McpToolNames.Action, Drill("one")))["confirmation"]!.GetValue<string>();
            JsonObject other = await McpCalls.RefusedAsync(client, McpToolNames.Action, Drill("another", token));
            Assert.Equal("mismatch", other["arguments"]!["reason"]!.GetValue<string>());

            // --- Presented after its lifetime: expired, though never used ---
            deployment.Clock.Advance(TimeSpan.FromMinutes(5) + TimeSpan.FromSeconds(1));
            JsonObject expired = await McpCalls.RefusedAsync(client, McpToolNames.Action, Drill("one", token));
            Assert.Equal("expired", expired["arguments"]!["reason"]!.GetValue<string>());
            Assert.Equal(before, DrillRuns.Count);
        }

        [Fact]
        public async Task A_client_that_can_show_a_form_is_asked_within_the_call_or_given_a_token_and_a_decline_runs_nothing()
        {
            List<string?> asked = [];
            string answer = "decline";
            McpClientOptions options = new()
            {
                Capabilities = new ClientCapabilities { Elicitation = new ElicitationCapability { Form = new FormElicitationCapability() } },
                Handlers = new McpClientHandlers
                {
                    ElicitationHandler = (request, _) =>
                    {
                        asked.Add(request?.Message);
                        return ValueTask.FromResult(new ElicitResult { Action = answer });
                    },
                },
            };
            await using McpClient client = await deployment.ConnectAsync(options: options);
            int before = DrillRuns.Count;

            // --- The first call: either the form is put to the user within the call, or, when the
            // server sees no form capability on the request, a preview with a token comes back ---
            CallToolResult first = await McpCalls.RawAsync(client, McpToolNames.Action, Drill("form"));
            string text = McpCalls.Text(first);
            Assert.True(first.IsError != true, text);
            if (asked.Count == 0)
            {
                // The token path: a preview, nothing run, then the token runs the drill once.
                TestContext.Current.TestOutputHelper?.WriteLine("Destructive action confirmation path: preview and token (the server saw no form capability).");
                JsonObject preview = McpCalls.Json(text);
                Assert.Equal("form", preview["input"]!["label"]!.GetValue<string>());
                string token = preview["confirmation"]!.GetValue<string>();
                Assert.Equal(before, DrillRuns.Count);
                JsonObject ran = McpCalls.Json(await McpCalls.CallAsync(client, McpToolNames.Action, Drill("form", token)));
                Assert.Equal("form", ran["result"]!["label"]!.GetValue<string>());
                Assert.Equal(before + 1, DrillRuns.Count);
                Assert.Empty(asked);
                return;
            }

            // --- The form path, declined: the question asked once, nothing run ---
            TestContext.Current.TestOutputHelper?.WriteLine("Destructive action confirmation path: form elicitation within the call.");
            Assert.Equal(["Run drill on `gl.Center`?"], asked);
            Assert.Contains("declined", text, StringComparison.Ordinal);
            Assert.Equal(before, DrillRuns.Count);

            // --- Accepted: the drill runs once, within the same call ---
            answer = "accept";
            JsonObject accepted = McpCalls.Json(await McpCalls.CallAsync(client, McpToolNames.Action, Drill("form")));
            Assert.Equal(2, asked.Count);
            Assert.Equal("form", accepted["result"]!["label"]!.GetValue<string>());
            Assert.Equal(before + 1, DrillRuns.Count);
        }

        [Fact]
        public async Task A_destructive_action_s_preview_is_refused_to_a_member_without_its_grant()
        {
            string arguments = new JsonObject
            {
                ["entity"] = "gl.Center",
                ["action"] = DrillRuns.GuardedAction,
                ["input"] = new JsonObject { ["label"] = "guarded" },
            }.ToJsonString();

            // --- The administrator, who may delete centers: a preview with a token ---
            await using (McpClient admin = await deployment.ConnectAsync())
            {
                JsonObject preview = McpCalls.Json(await McpCalls.CallAsync(admin, McpToolNames.Action, arguments));
                Assert.NotNull(preview["confirmation"]);
            }

            // --- The editor, who may save centers but not delete them: refused, with no preview, token or form ---
            await using McpClient editor = await deployment.ConnectAsync(subject: McpDeployment.EditorSubject);
            JsonObject refused = await McpCalls.RefusedAsync(editor, McpToolNames.Action, arguments);
            Assert.Equal(403, refused["status"]!.GetValue<int>());
            Assert.False(refused.ContainsKey("confirmation"));
            Assert.False(refused.ContainsKey("preview"));
        }

        /// <summary>The drill's arguments.</summary>
        /// <param name="label">The drill's label.</param>
        /// <param name="confirmation">The confirmation; none when null.</param>
        /// <returns>The arguments, as JSON.</returns>
        private static string Drill(string label, string? confirmation = null)
        {
            JsonObject arguments = new()
            {
                ["entity"] = "gl.Center",
                ["action"] = DrillRuns.Action,
                ["input"] = new JsonObject { ["label"] = label },
            };
            if (confirmation is not null)
            {
                arguments["confirmation"] = confirmation;
            }

            return arguments.ToJsonString();
        }
    }
}
