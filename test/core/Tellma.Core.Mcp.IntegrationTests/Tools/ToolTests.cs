// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.Metrics.Testing;
using ModelContextProtocol.Client;
using ModelContextProtocol.Protocol;
using System.Diagnostics.Metrics;
using System.Globalization;
using System.Text.Json.Nodes;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Mcp.IntegrationTests.Infrastructure;

namespace Tellma.Core.Mcp.IntegrationTests.Tools
{
    /// <summary>
    ///     The eight tools end to end against the live tenant, as an SDK client holding the
    ///     administrator's token drives them: the list in its fixed order with each tool's hints; each
    ///     read tool; a center inserted, read, updated, refused as stale, deactivated and activated
    ///     again, previewed and deleted; an API action with its body; and the characters each tool's
    ///     result carried, recorded on the server's meter and written to the test's output.
    /// </summary>
    /// <param name="deployment">The deployment.</param>
    [Collection(McpSuite.Name)]
    [Trait("Category", "Integration")]
    public sealed class ToolTests(McpDeployment deployment)
    {
        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        [Fact]
        public async Task The_server_names_the_tenant_and_lists_the_eight_tools_in_order_with_their_hints()
        {
            await using McpClient client = await deployment.ConnectAsync();

            Assert.Equal("tellma-tenant", client.ServerInfo.Name);
            Assert.StartsWith("Acme (", client.ServerInfo.Title, StringComparison.Ordinal);
            ListToolsResult list = await client.ListToolsAsync(new ListToolsRequestParams(), Token);
            Assert.Equal(
                [
                    McpToolNames.Whoami, McpToolNames.Describe, McpToolNames.Query, McpToolNames.Aggregate, McpToolNames.Get,
                    McpToolNames.Save, McpToolNames.Delete, McpToolNames.Action,
                ],
                list.Tools.Select(static tool => tool.Name));
            Assert.Equal(TimeSpan.FromMinutes(5), list.TimeToLive);
            Assert.All(list.Tools, static tool => Assert.False(tool.InputSchema.GetProperty("additionalProperties").GetBoolean()));
            Assert.All(list.Tools.Take(5), static tool => Assert.Equal((true, false), (tool.Annotations?.ReadOnlyHint, tool.Annotations?.OpenWorldHint)));
            Assert.All(list.Tools.Skip(5), static tool => Assert.Equal((false, false, false), (tool.Annotations?.ReadOnlyHint, tool.Annotations?.IdempotentHint, tool.Annotations?.OpenWorldHint)));
        }

        [Fact]
        public async Task Each_tool_runs_end_to_end_and_its_result_size_is_recorded()
        {
            await using McpClient client = await deployment.ConnectAsync();
            IMeterFactory meters = deployment.Host.Services.GetRequiredService<IMeterFactory>();
            using MetricCollector<long> chars = new(meters, McpTelemetryNames.MeterName, McpTelemetryNames.ResultChars);
            string code = "MCP-E2E-" + Guid.NewGuid().ToString("N")[..8];

            // --- whoami and describe ---
            string whoami = await McpCalls.CallAsync(client, McpToolNames.Whoami);
            Assert.Contains("\"category\":\"Live\"", whoami, StringComparison.Ordinal);
            string describe = await McpCalls.CallAsync(client, McpToolNames.Describe, """{"entity":"GL.CENTER"}""");
            Assert.Contains("# gl.Center", describe, StringComparison.Ordinal);
            Assert.Contains("### deactivate", describe, StringComparison.Ordinal);
            Assert.Contains("### " + DrillRuns.Action, describe, StringComparison.Ordinal);

            // --- save: an insert, answered with the id and the name ---
            string inserted = await McpCalls.CallAsync(client, McpToolNames.Save, Save(Center(0, code, "Inserted by an agent")));
            JsonObject saved = Assert.IsType<JsonObject>(Assert.Single(McpCalls.Json(inserted)["saved"]!.AsArray()));
            long id = McpCalls.Id(saved["id"]);
            Assert.Equal("Inserted by an agent", saved["name"]!.GetValue<string>());

            // --- query and aggregate: the new center found by its code ---
            string table = await McpCalls.CallAsync(client, McpToolNames.Query, $$"""{"entity":"gl.Center","select":"Id, Code","filter":"Code = '{{code}}'"}""");
            Assert.Contains(code, table, StringComparison.Ordinal);
            string count = await McpCalls.CallAsync(client, McpToolNames.Aggregate, $$"""{"entity":"gl.Center","select":"count()","filter":"Code = '{{code}}'"}""");
            Assert.Contains("| 1 |", count, StringComparison.Ordinal);

            // --- get, then an update carrying the stamp it read ---
            JsonObject read = Entity(await McpCalls.CallAsync(client, McpToolNames.Get, $$"""{"entity":"gl.Center","ids":[{{id}}]}"""));
            string stamp = read["modifiedAt"]!.GetValue<string>();
            _ = await McpCalls.CallAsync(client, McpToolNames.Save, Save(Center(id, code, "Renamed by an agent", stamp)));
            Assert.Equal("Renamed by an agent", Entity(await McpCalls.CallAsync(client, McpToolNames.Get, $$"""{"entity":"gl.Center","ids":[{{id}}]}"""))["name"]!.GetValue<string>());

            // --- the same update again, its stamp now stale: a conflict with the instruction to re-read ---
            JsonObject conflict = await McpCalls.RefusedAsync(client, McpToolNames.Save, Save(Center(id, code, "A stale edit", stamp)));
            Assert.Equal("concurrency-conflict", McpCalls.Code(conflict));
            Assert.Contains("re-apply your change", conflict["instruction"]!.GetValue<string>(), StringComparison.OrdinalIgnoreCase);

            // --- action: deactivate and activate, each answering the record's name ---
            string deactivated = await McpCalls.CallAsync(client, McpToolNames.Action, $$"""{"entity":"gl.Center","action":"deactivate","ids":[{{id}}]}""");
            Assert.Contains("Renamed by an agent", deactivated, StringComparison.Ordinal);
            string inactive = await McpCalls.CallAsync(client, McpToolNames.Aggregate, $$"""{"entity":"gl.Center","select":"count()","filter":"Code = '{{code}}'"}""");
            Assert.Contains("| 0 |", inactive, StringComparison.Ordinal);
            _ = await McpCalls.CallAsync(client, McpToolNames.Action, $$"""{"entity":"gl.Center","action":"ACTIVATE","ids":[{{id}}]}""");

            // --- an API action: its body in input, its own result returned ---
            JsonObject preferences = McpCalls.Json(await McpCalls.CallAsync(
                client, McpToolNames.Action, """{"entity":"core.User","action":"me/preferences/set","input":{"items":[{"key":"mcpSuite","value":"1"}]}}"""));
            Assert.Equal("1", preferences["result"]!["preferences"]!["mcpSuite"]!.GetValue<string>());

            // --- delete: a preview, then the delete it confirmed ---
            JsonObject preview = McpCalls.Json(await McpCalls.CallAsync(client, McpToolNames.Delete, $$"""{"entity":"gl.Center","ids":[{{id}}]}"""));
            Assert.Equal(1, preview["count"]!.GetValue<int>());
            string confirmation = preview["confirmation"]!.GetValue<string>();
            _ = await McpCalls.CallAsync(client, McpToolNames.Delete, $$"""{"entity":"gl.Center","ids":[{{id}}],"confirmation":"{{confirmation}}"}""");
            string gone = await McpCalls.CallAsync(client, McpToolNames.Aggregate, $$"""{"entity":"gl.Center","select":"count()","filter":"Code = '{{code}}'","includeInactive":true}""");
            Assert.Contains("| 0 |", gone, StringComparison.Ordinal);

            // --- every tool's result size, recorded by tool and written for the run's record ---
            Dictionary<string, long[]> sizes = chars.GetMeasurementSnapshot()
                .GroupBy(static measurement => (string)measurement.Tags[McpTelemetryNames.ToolTag]!, StringComparer.Ordinal)
                .ToDictionary(static group => group.Key, static group => group.Select(static measurement => measurement.Value).ToArray(), StringComparer.Ordinal);
            foreach (string tool in (string[])[McpToolNames.Whoami, McpToolNames.Describe, McpToolNames.Query, McpToolNames.Aggregate, McpToolNames.Get, McpToolNames.Save, McpToolNames.Delete, McpToolNames.Action])
            {
                Assert.True(sizes.TryGetValue(tool, out long[]? recorded), $"No result size was recorded for {tool}.");
                Assert.All(recorded, static size => Assert.True(size > 0));
                TestContext.Current.TestOutputHelper?.WriteLine(string.Create(
                    CultureInfo.InvariantCulture,
                    $"{McpTelemetryNames.ResultChars} {tool}: calls={recorded.Length} max={recorded.Max()} total={recorded.Sum()}"));
            }
        }

        /// <summary>A center as the save tool takes it.</summary>
        /// <param name="id">The id; 0 to insert.</param>
        /// <param name="code">The code.</param>
        /// <param name="name">The name.</param>
        /// <param name="modifiedAt">The stamp the update read; null for an insert.</param>
        /// <returns>The center.</returns>
        private JsonObject Center(long id, string code, string name, string? modifiedAt = null)
        {
            JsonObject center = new()
            {
                ["id"] = id,
                ["code"] = code,
                ["name"] = name,
                ["centerType"] = "Sale",
                ["parentId"] = deployment.RootCenter,
            };
            if (modifiedAt is not null)
            {
                center["modifiedAt"] = modifiedAt;
            }

            return center;
        }

        /// <summary>The save tool's arguments for one center.</summary>
        /// <param name="center">The center.</param>
        /// <returns>The arguments, as JSON.</returns>
        private static string Save(JsonObject center)
        {
            return new JsonObject { ["entity"] = "gl.Center", ["entities"] = new JsonArray(center) }.ToJsonString();
        }

        /// <summary>The one record a get answered.</summary>
        /// <param name="text">The get's text.</param>
        /// <returns>The record.</returns>
        private static JsonObject Entity(string text)
        {
            return Assert.IsType<JsonObject>(Assert.Single(McpCalls.Json(text)["entities"]!.AsArray()));
        }
    }
}
