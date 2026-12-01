// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using ModelContextProtocol.Client;
using ModelContextProtocol.Protocol;
using System.Text.Json;
using Tellma.Core.Mcp.Tests.Hosting;

namespace Tellma.Core.Mcp.Tests.Tools
{
    /// <summary>
    ///     The write tools' refusals, each made before any service call, so no database is reached: a
    ///     sensitive operation stays in the web app, a stack read-only for agents refuses every write, a
    ///     hidden action is answered as an unknown one, an action's targets follow its kind, a hand-made
    ///     confirmation confirms nothing, and a read-only tenant refuses a save its reads still serve.
    /// </summary>
    /// <param name="fixture">The host.</param>
    public sealed class WriteGateTests(McpHost fixture) : IClassFixture<McpHost>
    {
        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        [Fact]
        public async Task A_user_s_save_is_refused_as_a_web_app_operation()
        {
            string refused = await RefusedAsync(1, McpToolNames.Save, """{"entity":"core.User","entities":[{"id":0,"name":"Agent made"}]}""");

            Assert.Contains("\"code\":\"sensitive-operation\"", refused, StringComparison.Ordinal);
            Assert.Contains("\"status\":403", refused, StringComparison.Ordinal);
            Assert.Contains("web app", refused, StringComparison.Ordinal);
        }

        [Theory]
        [InlineData("""{"entity":"core.User","action":"invite","ids":[1]}""")]
        [InlineData("""{"entity":"core.User","action":"issue-credentials","id":1}""")]
        [InlineData("""{"entity":"core.User","action":"deactivate","ids":[1]}""")]
        public async Task A_user_s_invite_credentials_and_activation_are_refused_as_web_app_operations(string arguments)
        {
            string refused = await RefusedAsync(1, McpToolNames.Action, arguments);

            Assert.Contains("\"code\":\"sensitive-operation\"", refused, StringComparison.Ordinal);
        }

        [Fact]
        public async Task A_user_s_delete_is_refused_as_a_web_app_operation_without_a_preview()
        {
            string refused = await RefusedAsync(1, McpToolNames.Delete, """{"entity":"core.User","ids":[1]}""");

            Assert.Contains("\"code\":\"sensitive-operation\"", refused, StringComparison.Ordinal);
            Assert.DoesNotContain("\"confirmation\"", refused, StringComparison.Ordinal);
        }

        [Theory]
        [InlineData(McpToolNames.Save, """{"entity":"core.OutgoingEmail","entities":[{"id":0}]}""")]
        [InlineData(McpToolNames.Delete, """{"entity":"core.OutgoingEmail","ids":[1]}""")]
        public async Task A_stack_read_only_for_agents_refuses_every_write(string tool, string arguments)
        {
            string refused = await RefusedAsync(1, tool, arguments);

            Assert.Contains("\"code\":\"agent-read-only\"", refused, StringComparison.Ordinal);
            Assert.Contains("core.OutgoingEmail", refused, StringComparison.Ordinal);
        }

        [Fact]
        public async Task A_hidden_action_is_answered_as_an_unknown_one()
        {
            string refused = await RefusedAsync(1, McpToolNames.Action, """{"entity":"core.Job","action":"confirm","ids":[1]}""");

            Assert.Contains("\"code\":\"bad-request\"", refused, StringComparison.Ordinal);
            Assert.Contains("has no action 'confirm'", refused, StringComparison.Ordinal);
            Assert.Contains("cancel", refused, StringComparison.Ordinal);
        }

        [Theory]
        [InlineData("""{"entity":"core.Job","action":"cancel","id":1}""", "\"path\":\"id\"")]
        [InlineData("""{"entity":"core.Job","action":"cancel"}""", "\"path\":\"ids\"")]
        public async Task An_action_s_targets_follow_its_kind(string arguments, string path)
        {
            string refused = await RefusedAsync(1, McpToolNames.Action, arguments);

            Assert.Contains("\"code\":\"bad-request\"", refused, StringComparison.Ordinal);
            Assert.Contains(path, refused, StringComparison.Ordinal);
        }

        [Fact]
        public async Task A_read_only_tenant_refuses_a_save_and_a_delete_it_would_otherwise_take()
        {
            (string Tool, string Arguments)[] calls =
            [
                (McpToolNames.Save, """{"entity":"core.Report","entities":[{"id":0}]}"""),
                (McpToolNames.Delete, """{"entity":"core.Report","ids":[1]}"""),
            ];
            foreach ((string tool, string arguments) in calls)
            {
                string refused = await RefusedAsync(McpHost.ReadOnlyTenant, tool, arguments);

                Assert.Contains("\"code\":\"tenant-read-only\"", refused, StringComparison.Ordinal);
            }
        }

        [Fact]
        public async Task A_read_only_tenant_still_serves_the_read_tools()
        {
            await using McpClient client = await fixture.ConnectAsync(McpHost.ReadOnlyTenant, McpHost.Token(McpHost.Resource(McpHost.ReadOnlyTenant)));

            CallToolResult describe = await client.CallToolAsync(McpToolNames.Describe, Arguments("""{"entity":"core.Report"}"""), cancellationToken: Token);

            Assert.True(describe.IsError != true, Text(describe));
        }

        /// <summary>Calls a write tool and returns the text of the error result it must answer with.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="tool">The tool.</param>
        /// <param name="arguments">The arguments, as a JSON object.</param>
        /// <returns>The result's text.</returns>
        private async Task<string> RefusedAsync(int tenantId, string tool, string arguments)
        {
            await using McpClient client = await fixture.ConnectAsync(tenantId, McpHost.Token(McpHost.Resource(tenantId)));
            CallToolResult result = await client.CallToolAsync(tool, Arguments(arguments), cancellationToken: Token);

            Assert.True(result.IsError, Text(result));
            return Text(result);
        }

        /// <summary>A tool call's arguments, read from a JSON object.</summary>
        /// <param name="json">The JSON object.</param>
        /// <returns>The arguments, each a JSON value.</returns>
        private static Dictionary<string, object?> Arguments(string json)
        {
            using var document = JsonDocument.Parse(json);
            return document.RootElement.EnumerateObject().ToDictionary(static member => member.Name, static member => (object?)member.Value.Clone(), StringComparer.Ordinal);
        }

        /// <summary>A result's text block.</summary>
        /// <param name="result">The result.</param>
        /// <returns>The text.</returns>
        private static string Text(CallToolResult result)
        {
            return Assert.IsType<TextContentBlock>(Assert.Single(result.Content)).Text;
        }
    }
}
