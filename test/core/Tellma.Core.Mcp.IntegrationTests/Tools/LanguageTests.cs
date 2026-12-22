// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using ModelContextProtocol.Client;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Tellma.Core.Mcp.IntegrationTests.Infrastructure;

namespace Tellma.Core.Mcp.IntegrationTests.Tools
{
    /// <summary>
    ///     The languages a member whose preferred language is Arabic reads: the validation messages
    ///     of a refused save in English, for the model to correct itself by, and a delete preview's
    ///     display names in the member's content language, for the person it speaks to.
    /// </summary>
    /// <param name="deployment">The deployment.</param>
    [Collection(McpSuite.Name)]
    [Trait("Category", "Integration")]
    public sealed partial class LanguageTests(McpDeployment deployment)
    {
        /// <summary>The center's name in the tenant's primary language.</summary>
        private const string EnglishName = "Language probe";

        /// <summary>The center's name in the tenant's secondary language, Arabic.</summary>
        private const string ArabicName = "مسبار اللغة";

        /// <summary>The longest name a center's column holds.</summary>
        private const int NameMaxLength = 255;

        [Fact]
        public async Task A_member_who_prefers_arabic_reads_validation_messages_in_english_and_display_names_in_arabic()
        {
            await using McpClient client = await deployment.ConnectAsync(subject: McpDeployment.ArabicSubject);
            string code = "MCP-LANG-" + Guid.NewGuid().ToString("N")[..8];

            // --- A center whose name is longer than its column: refused, every message in English ---
            JsonObject invalid = await McpCalls.RefusedAsync(client, McpToolNames.Save, Save(new JsonObject
            {
                ["id"] = 0,
                ["code"] = code,
                ["name1"] = new string('x', NameMaxLength + 1),
                ["name2"] = ArabicName,
                ["centerType"] = "Sale",
                ["parentId"] = deployment.RootCenter,
            }));
            Assert.Equal("validation", McpCalls.Code(invalid));
            string[] messages = [invalid["title"]!.GetValue<string>(), .. invalid["errors"]!.AsArray().Select(static error => error!["message"]!.GetValue<string>())];
            Assert.True(messages.Length > 1, "The refusal carries no validation message.");
            Assert.All(messages, static message =>
            {
                Assert.DoesNotMatch(ArabicLetters(), message);
                Assert.Matches(LatinLetters(), message);
            });

            // --- Saved with both names, the delete's preview names it in Arabic ---
            JsonObject saved = McpCalls.Json(await McpCalls.CallAsync(client, McpToolNames.Save, Save(new JsonObject
            {
                ["id"] = 0,
                ["code"] = code,
                ["name1"] = EnglishName,
                ["name2"] = ArabicName,
                ["centerType"] = "Sale",
                ["parentId"] = deployment.RootCenter,
            })));
            long id = McpCalls.Id(saved["saved"]![0]!["id"]);
            JsonObject preview = McpCalls.Json(await McpCalls.CallAsync(client, McpToolNames.Delete, $$"""{"entity":"gl.Center","ids":[{{id}}]}"""));
            string name = preview["records"]![0]!["name1"]!.GetValue<string>();
            Assert.Contains(ArabicName, name, StringComparison.Ordinal);
            Assert.DoesNotContain(EnglishName, name, StringComparison.Ordinal);

            // --- The probe deleted with the preview's own token ---
            string token = preview["confirmation"]!.GetValue<string>();
            _ = await McpCalls.CallAsync(client, McpToolNames.Delete, $$"""{"entity":"gl.Center","ids":[{{id}}],"confirmation":"{{token}}"}""");
        }

        /// <summary>The save tool's arguments for one center.</summary>
        /// <param name="center">The center.</param>
        /// <returns>The arguments, as JSON.</returns>
        private static string Save(JsonObject center)
        {
            return new JsonObject { ["entity"] = "gl.Center", ["entities"] = new JsonArray(center) }.ToJsonString();
        }

        /// <summary>Any letter of the Arabic block.</summary>
        /// <returns>The expression.</returns>
        [GeneratedRegex("[\u0600-\u06FF]")]
        private static partial Regex ArabicLetters();

        /// <summary>Any Latin letter.</summary>
        /// <returns>The expression.</returns>
        [GeneratedRegex("[A-Za-z]")]
        private static partial Regex LatinLetters();
    }
}
