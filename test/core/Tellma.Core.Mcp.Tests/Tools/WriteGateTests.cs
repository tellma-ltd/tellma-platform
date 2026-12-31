// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using ModelContextProtocol;
using ModelContextProtocol.Client;
using ModelContextProtocol.Protocol;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Mcp.Tests.Hosting;
using Tellma.Core.Mcp.Tools;

namespace Tellma.Core.Mcp.Tests.Tools
{
    /// <summary>
    ///     The write tools' refusals, each made before any service call, so no database is reached: a
    ///     sensitive operation stays in the web app; a stack read-only for agents refuses every write,
    ///     its mutating actions included, and describe flags exactly those actions as not served; a
    ///     hidden action is answered as an unknown one; the assignments are read-only for agents, their
    ///     summary and seen hidden; an action's targets follow its kind; and a read-only tenant refuses
    ///     a save its reads still serve.
    /// </summary>
    /// <param name="fixture">The host.</param>
    public sealed class WriteGateTests(McpHost fixture) : IClassFixture<McpHost>
    {
        /// <summary>Calls that run no batch of their own: the tenant, the tool, its arguments, and the code an active member is refused with; null for one that succeeds.</summary>
        public static TheoryData<int, string, string, string?> CallsWithoutABatch => new()
        {
            // --- Refused for the tenant's state ---
            { McpHost.ReadOnlyTenant, McpToolNames.Save, /*lang=json,strict*/ """{"entity":"core.Report","entities":[{"id":0}]}""", "tenant-read-only" },
            { McpHost.ReadOnlyTenant, McpToolNames.Delete, /*lang=json,strict*/ """{"entity":"core.Report","ids":[1]}""", "tenant-read-only" },
            { McpHost.ReadOnlyTenant, McpToolNames.Action, /*lang=json,strict*/ """{"entity":"core.Job","action":"retry","ids":[1]}""", "tenant-read-only" },
            { McpHost.FrozenTenant, McpToolNames.Save, /*lang=json,strict*/ """{"entity":"core.Report","entities":[{"id":0}]}""", "tenant-frozen" },
            { McpHost.FrozenTenant, McpToolNames.Delete, /*lang=json,strict*/ """{"entity":"core.Report","ids":[1]}""", "tenant-frozen" },
            { McpHost.FrozenTenant, McpToolNames.Action, /*lang=json,strict*/ """{"entity":"core.Job","action":"retry","ids":[1]}""", "tenant-frozen" },

            // --- Refused for what they ask, and answered from what the server holds ---
            { 1, McpToolNames.Save, /*lang=json,strict*/ """{"entity":"core.User","entities":[{"id":0}]}""", "sensitive-operation" },
            { 1, McpToolNames.Delete, /*lang=json,strict*/ """{"entity":"core.OutgoingEmail","ids":[1]}""", "agent-read-only" },
            { 1, McpToolNames.Action, /*lang=json,strict*/ """{"entity":"core.Job","action":"nothing"}""", "bad-request" },
            { 1, McpToolNames.Describe, /*lang=json,strict*/ """{"entity":"core.Report"}""", null },
            { 1, "faulty_bad_request", "{}", "bad-request" },
        };

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        [Fact]
        public async Task A_user_s_save_is_refused_as_a_web_app_operation()
        {
            string refused = await RefusedAsync(1, McpToolNames.Save, /*lang=json,strict*/ """{"entity":"core.User","entities":[{"id":0,"name1":"Agent made"}]}""");

            Assert.Contains("\"code\":\"sensitive-operation\"", refused, StringComparison.Ordinal);
            Assert.Contains("\"status\":403", refused, StringComparison.Ordinal);
            Assert.Contains("web app", refused, StringComparison.Ordinal);
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{"entity":"core.User","action":"invite","ids":[1]}""")]
        [InlineData(/*lang=json,strict*/ """{"entity":"core.User","action":"issue-credentials","id":1}""")]
        [InlineData(/*lang=json,strict*/ """{"entity":"core.User","action":"deactivate","ids":[1]}""")]
        public async Task A_user_s_invite_credentials_and_activation_are_refused_as_web_app_operations(string arguments)
        {
            string refused = await RefusedAsync(1, McpToolNames.Action, arguments);

            Assert.Contains("\"code\":\"sensitive-operation\"", refused, StringComparison.Ordinal);
        }

        [Fact]
        public async Task A_user_s_delete_is_refused_as_a_web_app_operation_without_a_preview()
        {
            string refused = await RefusedAsync(1, McpToolNames.Delete, /*lang=json,strict*/ """{"entity":"core.User","ids":[1]}""");

            Assert.Contains("\"code\":\"sensitive-operation\"", refused, StringComparison.Ordinal);
            Assert.DoesNotContain("\"confirmation\"", refused, StringComparison.Ordinal);
        }

        [Theory]
        [InlineData(McpToolNames.Save, /*lang=json,strict*/ """{"entity":"core.Dashboard","entities":[{"id":0}]}""")]
        [InlineData(McpToolNames.Save, /*lang=json,strict*/ """{"entity":"core.Dashboard","entities":[{"id":5}]}""")]
        [InlineData(McpToolNames.Delete, /*lang=json,strict*/ """{"entity":"core.Dashboard","ids":[1]}""")]
        [InlineData(McpToolNames.Action, /*lang=json,strict*/ """{"entity":"core.Dashboard","action":"share","ids":[1],"input":{}}""")]
        [InlineData(McpToolNames.Action, /*lang=json,strict*/ """{"entity":"core.Schedule","action":"import","input":{}}""")]
        [InlineData(McpToolNames.Action, /*lang=json,strict*/ """{"entity":"core.Schedule","action":"import/start","input":{}}""")]
        [InlineData(McpToolNames.Action, /*lang=json,strict*/ """{"entity":"core.Schedule","action":"inspect-import","input":{}}""")]
        public async Task A_write_of_an_entity_whose_read_alone_is_sensitive_is_refused_as_a_web_app_operation_before_any_service_call(string tool, string arguments)
        {
            string refused = await RefusedAsync(1, tool, arguments);

            // --- The refusal names the read, and no preview or token comes with it ---
            using var problem = JsonDocument.Parse(refused);
            Assert.Equal("sensitive-operation", problem.RootElement.GetProperty("code").GetString());
            Assert.Equal("Read", problem.RootElement.GetProperty("arguments").GetProperty("action").GetString());
            Assert.DoesNotContain("\"confirmation\"", refused, StringComparison.Ordinal);
        }

        [Theory]
        [InlineData(McpToolNames.Save, /*lang=json,strict*/ """{"entity":"core.OutgoingEmail","entities":[{"id":0}]}""")]
        [InlineData(McpToolNames.Delete, /*lang=json,strict*/ """{"entity":"core.OutgoingEmail","ids":[1]}""")]
        [InlineData(McpToolNames.Action, /*lang=json,strict*/ """{"entity":"core.OutgoingEmail","action":"retry","ids":[1]}""")]
        [InlineData(McpToolNames.Action, /*lang=json,strict*/ """{"entity":"core.OutgoingEmail","action":"cancel","ids":[1]}""")]
        public async Task A_stack_read_only_for_agents_refuses_every_write(string tool, string arguments)
        {
            string refused = await RefusedAsync(1, tool, arguments);

            Assert.Contains("\"code\":\"agent-read-only\"", refused, StringComparison.Ordinal);
            Assert.Contains("core.OutgoingEmail", refused, StringComparison.Ordinal);
        }

        [Theory]
        [InlineData(McpToolNames.Save, /*lang=json,strict*/ """{"entity":"core.Assignment","entities":[{"id":0}]}""")]
        [InlineData(McpToolNames.Delete, /*lang=json,strict*/ """{"entity":"core.Assignment","ids":[1]}""")]
        public async Task The_assignments_refuse_every_write_as_read_only_for_agents(string tool, string arguments)
        {
            string refused = await RefusedAsync(1, tool, arguments);

            Assert.Contains("\"code\":\"agent-read-only\"", refused, StringComparison.Ordinal);
            Assert.Contains("core.Assignment", refused, StringComparison.Ordinal);
        }

        [Theory]
        [InlineData("summary")]
        [InlineData("seen")]
        public async Task The_assignments_summary_and_seen_are_answered_as_unknown_actions(string action)
        {
            string refused = await RefusedAsync(1, McpToolNames.Action, $$"""{"entity":"core.Assignment","action":"{{action}}"}""");

            // The problem's JSON escapes the quotes, so its detail is read back as text.
            using var problem = JsonDocument.Parse(refused);
            Assert.Equal("bad-request", problem.RootElement.GetProperty("code").GetString());
            Assert.Contains("'core.Assignment' has no actions.", problem.RootElement.GetProperty("detail").GetString()!, StringComparison.Ordinal);
        }

        [Fact]
        public async Task Describe_flags_as_not_served_the_mutating_actions_the_action_tool_refuses_on_a_stack_read_only_for_agents()
        {
            await using McpClient client = await fixture.ConnectAsync(1, McpHost.Token(McpHost.Resource(1)));
            CallToolResult describe = await client.CallToolAsync(McpToolNames.Describe, Arguments(/*lang=json,strict*/ """{"entity":"core.OutgoingEmail"}"""), cancellationToken: Token);
            string text = Text(describe);
            Assert.True(describe.IsError != true, text);

            // Each mutating action's own section carries the flag, as the action tool refuses each.
            foreach (string action in (string[])["retry", "cancel"])
            {
                Assert.Contains("not served over MCP", Section(text, action), StringComparison.Ordinal);
            }
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{"entity":"core.Report","action":"run","input":{"inline":{"root":"core.User","kind":"List","document":{"formatVersion":2,"list":{"columns":[{"path":"Name"}]}}}}}""", "run")]
        [InlineData(/*lang=json,strict*/ """{"entity":"core.Report","action":"audience","input":{"id":1}}""", "audience")]
        [InlineData(/*lang=json,strict*/ """{"entity":"core.Dashboard","action":"audience","input":{"id":1}}""", "audience")]
        public async Task A_report_run_and_an_audience_are_answered_as_unknown_actions_outside_the_report_lanes(string arguments, string action)
        {
            string refused = await RefusedAsync(1, McpToolNames.Action, arguments);

            using var problem = JsonDocument.Parse(refused);
            Assert.Equal("bad-request", problem.RootElement.GetProperty("code").GetString());
            Assert.Contains($"has no action '{action}'", problem.RootElement.GetProperty("detail").GetString()!, StringComparison.Ordinal);
        }

        [Fact]
        public async Task A_hidden_action_is_answered_as_an_unknown_one()
        {
            string refused = await RefusedAsync(1, McpToolNames.Action, /*lang=json,strict*/ """{"entity":"core.Job","action":"confirm","ids":[1]}""");

            // The problem's JSON escapes the quotes, so its detail is read back as text.
            using var problem = JsonDocument.Parse(refused);
            string detail = problem.RootElement.GetProperty("detail").GetString()!;
            Assert.Equal("bad-request", problem.RootElement.GetProperty("code").GetString());
            Assert.Contains("has no action 'confirm'", detail, StringComparison.Ordinal);
            Assert.Contains("cancel", detail, StringComparison.Ordinal);
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{"entity":"core.Job","action":"cancel","id":1}""", "\"path\":\"id\"")]
        [InlineData(/*lang=json,strict*/ """{"entity":"core.Job","action":"cancel"}""", "\"path\":\"ids\"")]
        public async Task An_action_s_targets_follow_its_kind(string arguments, string path)
        {
            string refused = await RefusedAsync(1, McpToolNames.Action, arguments);

            Assert.Contains("\"code\":\"bad-request\"", refused, StringComparison.Ordinal);
            Assert.Contains(path, refused, StringComparison.Ordinal);
        }

        [Fact]
        public async Task A_save_that_names_a_multilingual_group_is_refused_with_the_reason_and_the_member_s_path()
        {
            string refused = await RefusedAsync(1, McpToolNames.Save, /*lang=json,strict*/ """{"entity":"core.Report","entities":[{"id":0,"title1":"Sales"},{"id":0,"title":"Sales"}]}""");

            Assert.Contains("\"code\":\"bad-request\"", refused, StringComparison.Ordinal);
            Assert.Contains("\"reason\":\"localized-member\"", refused, StringComparison.Ordinal);
            Assert.Contains("\"path\":\"entities[1].title\"", refused, StringComparison.Ordinal);
        }

        [Fact]
        public void An_action_s_input_that_names_a_multilingual_group_is_refused_at_the_member_even_where_a_constructor_makes_the_record()
        {
            using var input = JsonDocument.Parse(/*lang=json,strict*/ """{"name1":"Ada","name":"Ada"}""");

            BadRequestException refused = Assert.Throws<BadRequestException>(() => ActionTool.Input("me/save", typeof(MeSaveRequest), input.RootElement));

            Assert.Equal(("localized-member", "input.name"), (refused.Arguments["reason"], refused.Arguments["path"]));
        }

        [Fact]
        public void An_action_s_input_is_read_into_the_type_it_takes_and_refused_where_none_or_one_is_expected()
        {
            using var input = JsonDocument.Parse(/*lang=json,strict*/ """{"id":"many"}""");

            Assert.Null(ActionTool.Input("retry", null, null));
            Assert.Equal("input", Path(() => ActionTool.Input("retry", null, input.RootElement)));
            Assert.Equal("input", Path(() => ActionTool.Input("audience", typeof(IdRequest), null)));
            Assert.Equal("input.id", Path(() => ActionTool.Input("audience", typeof(IdRequest), input.RootElement)));

            static object? Path(Func<object?> read)
            {
                return Assert.Throws<BadRequestException>(read).Arguments["path"];
            }
        }

        [Fact]
        public async Task A_read_only_tenant_refuses_a_save_and_a_delete_it_would_otherwise_take()
        {
            (string Tool, string Arguments)[] calls =
            [
                (McpToolNames.Save, /*lang=json,strict*/ """{"entity":"core.Report","entities":[{"id":0}]}"""),
                (McpToolNames.Delete, /*lang=json,strict*/ """{"entity":"core.Report","ids":[1]}"""),
            ];
            foreach ((string tool, string arguments) in calls)
            {
                string refused = await RefusedAsync(McpHost.ReadOnlyTenant, tool, arguments);

                Assert.Contains("\"code\":\"tenant-read-only\"", refused, StringComparison.Ordinal);
            }
        }

        [Theory]
        [MemberData(nameof(CallsWithoutABatch))]
        public async Task A_call_without_a_batch_answers_an_active_member_and_tells_a_deactivated_one_nothing(int tenantId, string tool, string arguments, string? code)
        {
            string subject = "sub-left-" + Guid.NewGuid();
            await using McpClient client = await fixture.ConnectAsync(tenantId, McpHost.Token(McpHost.Resource(tenantId), subject: subject));

            // --- Active: the tool's own answer, under the tenant's name ---
            CallToolResult active = await client.CallToolAsync(tool, Arguments(arguments), cancellationToken: Token);
            Assert.Equal(code is not null, active.IsError == true);
            Assert.Contains(code is null ? "core.Report" : $"\"code\":\"{code}\"", Text(active), StringComparison.Ordinal);
            Assert.EndsWith(" (Acme ERP)", ServerTitle(active), StringComparison.Ordinal);

            // --- Deactivated while the host still holds the connection: the answer of a missing tenant, which names none ---
            int runs = fixture.BadRequestRuns.Reads;
            Assert.True(tool != "faulty_bad_request" || runs > 0, "The active member's call was not counted.");
            _ = fixture.Host.Users.Deactivated.TryAdd((tenantId, subject), true);
            CallToolResult gone = await client.CallToolAsync(tool, Arguments(arguments), cancellationToken: Token);
            Assert.True(gone.IsError, Text(gone));
            Assert.Contains("\"code\":\"tenant-not-found\"", Text(gone), StringComparison.Ordinal);
            Assert.Equal("Acme ERP", ServerTitle(gone));

            // --- A distribution's tool did not run for them ---
            Assert.Equal(runs, fixture.BadRequestRuns.Reads);
        }

        [Fact]
        public async Task An_unknown_tool_is_the_protocol_s_error_to_a_member_and_a_missing_tenant_to_a_deactivated_one()
        {
            const string subject = "sub-left-unknown";
            await using McpClient client = await fixture.ConnectAsync(1, McpHost.Token(McpHost.Resource(1), subject: subject));
            _ = await Assert.ThrowsAsync<McpProtocolException>(async () => await client.CallToolAsync("nothing", cancellationToken: Token));

            _ = fixture.Host.Users.Deactivated.TryAdd((1, subject), true);
            CallToolResult gone = await client.CallToolAsync("nothing", cancellationToken: Token);

            Assert.True(gone.IsError);
            Assert.Contains("\"code\":\"tenant-not-found\"", Text(gone), StringComparison.Ordinal);
        }

        [Fact]
        public async Task A_read_only_tenant_still_serves_the_read_tools()
        {
            await using McpClient client = await fixture.ConnectAsync(McpHost.ReadOnlyTenant, McpHost.Token(McpHost.Resource(McpHost.ReadOnlyTenant)));

            CallToolResult describe = await client.CallToolAsync(McpToolNames.Describe, Arguments(/*lang=json,strict*/ """{"entity":"core.Report"}"""), cancellationToken: Token);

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

        /// <summary>One action's section of a describe text: from its heading to the next heading.</summary>
        /// <param name="text">The describe text.</param>
        /// <param name="action">The action.</param>
        /// <returns>The section.</returns>
        private static string Section(string text, string action)
        {
            string heading = "\n### " + action + "\n";
            int start = text.IndexOf(heading, StringComparison.Ordinal);
            Assert.True(start >= 0, $"The describe text has no section for {action}.");
            int end = text.IndexOf("\n#", start + heading.Length, StringComparison.Ordinal);
            return end < 0 ? text[start..] : text[start..end];
        }

        /// <summary>A tool call's arguments, read from a JSON object.</summary>
        /// <param name="json">The JSON object.</param>
        /// <returns>The arguments, each a JSON value.</returns>
        private static Dictionary<string, object?> Arguments(string json)
        {
            using var document = JsonDocument.Parse(json);
            return document.RootElement.EnumerateObject().ToDictionary(static member => member.Name, static member => (object?)member.Value.Clone(), StringComparer.Ordinal);
        }

        /// <summary>The server's title, which the protocol's newest revision carries on every result.</summary>
        /// <param name="result">The result.</param>
        /// <returns>The title.</returns>
        private static string ServerTitle(CallToolResult result)
        {
            return result.Meta!["io.modelcontextprotocol/serverInfo"]!["title"]!.GetValue<string>();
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
