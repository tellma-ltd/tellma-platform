// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using ModelContextProtocol.Client;
using ModelContextProtocol.Protocol;
using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Tellma.Core.Mcp.IntegrationTests.Infrastructure
{
    /// <summary>Tool calls as the suite makes them: arguments written as JSON, results read as text or JSON.</summary>
    internal static class McpCalls
    {
        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        /// <summary>
        ///     The options of a client that declares form elicitation and answers every form it is
        ///     shown, recording each question.
        /// </summary>
        /// <param name="asked">Receives each form's message, in the order the forms came.</param>
        /// <param name="answer">The answer to give at the moment a form comes: <c>accept</c> or <c>decline</c>.</param>
        /// <returns>The options.</returns>
        public static McpClientOptions AnsweringForms(List<string?> asked, Func<string> answer)
        {
            ArgumentNullException.ThrowIfNull(asked);
            ArgumentNullException.ThrowIfNull(answer);
            return new McpClientOptions
            {
                Capabilities = new ClientCapabilities { Elicitation = new ElicitationCapability { Form = new FormElicitationCapability() } },
                Handlers = new McpClientHandlers
                {
                    ElicitationHandler = (request, _) =>
                    {
                        asked.Add(request?.Message);
                        return ValueTask.FromResult(new ElicitResult { Action = answer() });
                    },
                },
            };
        }

        /// <summary>Calls a tool with arguments written as a JSON object, and asserts it succeeded.</summary>
        /// <param name="client">The client.</param>
        /// <param name="tool">The tool.</param>
        /// <param name="arguments">The arguments, as a JSON object; none when null.</param>
        /// <returns>The result's text.</returns>
        public static async Task<string> CallAsync(McpClient client, string tool, string? arguments = null)
        {
            CallToolResult result = await RawAsync(client, tool, arguments);
            Assert.True(result.IsError != true, Text(result));
            return Text(result);
        }

        /// <summary>Calls a tool and asserts it answered an error result.</summary>
        /// <param name="client">The client.</param>
        /// <param name="tool">The tool.</param>
        /// <param name="arguments">The arguments, as a JSON object; none when null.</param>
        /// <returns>The error's body, read as JSON.</returns>
        public static async Task<JsonObject> RefusedAsync(McpClient client, string tool, string? arguments = null)
        {
            CallToolResult result = await RawAsync(client, tool, arguments);
            Assert.True(result.IsError, Text(result));
            return Json(Text(result));
        }

        /// <summary>Calls a tool with arguments written as a JSON object.</summary>
        /// <param name="client">The client.</param>
        /// <param name="tool">The tool.</param>
        /// <param name="arguments">The arguments, as a JSON object; none when null.</param>
        /// <returns>The result.</returns>
        public static Task<CallToolResult> RawAsync(McpClient client, string tool, string? arguments = null)
        {
            ArgumentNullException.ThrowIfNull(client);
            return client.CallToolAsync(tool, arguments is null ? null : Arguments(arguments), cancellationToken: Token).AsTask();
        }

        /// <summary>A tool call's arguments, read from a JSON object.</summary>
        /// <param name="json">The JSON object.</param>
        /// <returns>The arguments, each a JSON value.</returns>
        public static Dictionary<string, object?> Arguments(string json)
        {
            using var document = JsonDocument.Parse(json);
            return document.RootElement.EnumerateObject().ToDictionary(static member => member.Name, static member => (object?)member.Value.Clone(), StringComparer.Ordinal);
        }

        /// <summary>A result's text block.</summary>
        /// <param name="result">The result.</param>
        /// <returns>The text.</returns>
        public static string Text(CallToolResult result)
        {
            ArgumentNullException.ThrowIfNull(result);
            return Assert.IsType<TextContentBlock>(Assert.Single(result.Content)).Text;
        }

        /// <summary>A result's JSON: the text up to the first blank line, after which a result may add plain lines.</summary>
        /// <param name="text">The text.</param>
        /// <returns>The JSON object.</returns>
        public static JsonObject Json(string text)
        {
            ArgumentNullException.ThrowIfNull(text);
            int end = text.IndexOf("\n\n", StringComparison.Ordinal);
            return Assert.IsType<JsonObject>(JsonNode.Parse(end < 0 ? text : text[..end]));
        }

        /// <summary>An id as the wire writes it: a number, or a long's digits.</summary>
        /// <param name="value">The value.</param>
        /// <returns>The id.</returns>
        public static long Id(JsonNode? value)
        {
            ArgumentNullException.ThrowIfNull(value);
            return value.GetValueKind() == JsonValueKind.String
                ? long.Parse(value.GetValue<string>(), CultureInfo.InvariantCulture)
                : value.GetValue<long>();
        }

        /// <summary>A problem's code.</summary>
        /// <param name="problem">The problem's body.</param>
        /// <returns>The code.</returns>
        public static string? Code(JsonObject problem)
        {
            ArgumentNullException.ThrowIfNull(problem);
            return problem["code"]?.GetValue<string>();
        }
    }
}
