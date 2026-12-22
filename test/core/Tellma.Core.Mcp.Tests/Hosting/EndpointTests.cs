// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using ModelContextProtocol.Client;
using ModelContextProtocol.Protocol;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.RegularExpressions;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Testing.WebHost;

namespace Tellma.Core.Mcp.Tests.Hosting
{
    /// <summary>
    ///     The endpoint composed into the web host: the bearer events inert on every other surface, a
    ///     token valid only where its one audience points, the front door's refusals as error results
    ///     that name no tenant, and a distribution tool's failures mapped as the web surface maps them.
    /// </summary>
    /// <param name="fixture">The host.</param>
    public sealed class EndpointTests(McpHost fixture) : IClassFixture<McpHost>
    {
        /// <summary>An initialize request, as the SDK's client posts it.</summary>
        private const string Initialize = /*lang=json,strict*/
            """{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"tests","version":"1.0"}}}""";

        /// <summary>A request for the tools.</summary>
        private const string ListTools = /*lang=json,strict*/ """{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}""";

        /// <summary>A tool call.</summary>
        private const string CallDescribe = /*lang=json,strict*/ """{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"describe","arguments":{}}}""";

        /// <summary>The protocol revision that carries its metadata on every request, and names its method in a header.</summary>
        private const string PerRequestRevision = "2026-07-28";

        /// <summary>The requests a stranger may send, by name: the protocol's own, and those the server refuses before it runs any.</summary>
        private static readonly Dictionary<string, Shape> Shapes = new(StringComparer.Ordinal)
        {
            // --- Well formed ---
            ["initialize"] = new(Initialize),
            ["tools/list"] = new(ListTools),
            ["tools/call"] = new(CallDescribe),
            ["an unknown tool"] = new(/*lang=json,strict*/ """{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"nothing","arguments":{}}}"""),
            ["an unknown method"] = new(/*lang=json,strict*/ """{"jsonrpc":"2.0","id":5,"method":"nothing/here","params":{}}"""),
            ["a notification"] = new(/*lang=json,strict*/ """{"jsonrpc":"2.0","method":"notifications/initialized"}"""),

            // --- Refused by the origin check, or by the SDK before it asks for the session's options ---
            ["a foreign origin"] = new(Initialize, static request => request.Headers.Add("Origin", "https://evil.example")),
            ["one accepted type"] = new(Initialize, static request =>
            {
                request.Headers.Accept.Clear();
                request.Headers.Accept.ParseAdd("application/json");
            }),
            ["a malformed body"] = new("{\"jsonrpc\":"),
            ["an empty body"] = new(string.Empty),
            ["a body that is no message"] = new("[]"),
            ["an unknown revision"] = new(Initialize, static request => request.Headers.Add("MCP-Protocol-Version", "1999-01-01")),
            ["a revision without its method header"] = new(ListTools, static request => request.Headers.Add("MCP-Protocol-Version", PerRequestRevision)),
            ["a method its revision removed"] = new(Initialize, static request =>
            {
                request.Headers.Add("MCP-Protocol-Version", PerRequestRevision);
                request.Headers.Add("Mcp-Method", "initialize");
            }),
            ["a session"] = new(Initialize, static request => request.Headers.Add("Mcp-Session-Id", "session")),

            // --- Refused by the routes, ahead of any tenant ---
            ["another media type"] = new(Initialize, static request => request.Content!.Headers.ContentType = new MediaTypeHeaderValue("text/plain"), ReachesTheTenant: false),
            ["a get"] = new(Initialize, static request => (request.Method, request.Content) = (HttpMethod.Get, null), ReachesTheTenant: false),
        };

        /// <summary>The requests, each with the status a member is answered.</summary>
        public static TheoryData<string, int> Requests => new()
        {
            { "initialize", 200 },
            { "tools/list", 200 },
            { "tools/call", 200 },
            { "an unknown tool", 200 },
            { "an unknown method", 200 },
            { "a notification", 202 },
            { "a foreign origin", 403 },
            { "one accepted type", 406 },
            { "a malformed body", 400 },
            { "an empty body", 400 },
            { "a body that is no message", 400 },
            { "an unknown revision", 400 },
            { "a revision without its method header", 400 },
            { "a method its revision removed", 400 },
            { "a session", 400 },
            { "another media type", 415 },
            { "a get", 405 },
        };

        /// <summary>A member deactivated behind the host's cached connection.</summary>
        private const string Gone = "sub-gone";

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        [Fact]
        public async Task The_public_api_s_challenge_and_tokens_are_untouched_by_the_mcp_events()
        {
            // --- No token: the scheme's own challenge, naming no MCP metadata ---
            using (HttpResponseMessage bare = await fixture.Host.Client.GetAsync(new Uri("/1/api/v1/probe", UriKind.Relative), Token))
            {
                Assert.Equal(HttpStatusCode.Unauthorized, bare.StatusCode);
                Assert.DoesNotContain("resource_metadata", bare.Headers.WwwAuthenticate.ToString(), StringComparison.Ordinal);
            }

            // --- The public API's token, whose audience the MCP rule would refuse, passes there ---
            using HttpRequestMessage request = TellmaTestHost.BearerRequest(HttpMethod.Get, "/1/api/v1/probe", TellmaTestHost.UserToken());
            using HttpResponseMessage admitted = await fixture.Host.Client.SendAsync(request, Token);
            Assert.Equal(HttpStatusCode.OK, admitted.StatusCode);
        }

        [Fact]
        public async Task A_token_naming_a_second_audience_is_refused()
        {
            string twoTenants = McpHost.Token(new[] { McpHost.Resource(1), McpHost.Resource(2) });
            string tenantAndOrigin = McpHost.Token(new[] { McpHost.Resource(1), TellmaTestHost.PublicOrigin });

            foreach (string token in (string[])[twoTenants, tenantAndOrigin])
            {
                using HttpResponseMessage refused = await InitializeAsync(1, token);
                Assert.Equal(HttpStatusCode.Unauthorized, refused.StatusCode);
                Assert.StartsWith("Bearer error=\"invalid_token\"", refused.Headers.WwwAuthenticate.ToString(), StringComparison.Ordinal);
            }

            // --- The tenant's own resource alone is admitted ---
            using HttpResponseMessage admitted = await InitializeAsync(1, McpHost.Token(McpHost.Resource(1)));
            Assert.Equal(HttpStatusCode.OK, admitted.StatusCode);
        }

        [Fact]
        public async Task A_member_is_served_and_learns_the_tenant_s_name()
        {
            await using McpClient client = await fixture.ConnectAsync(1, McpHost.Token(McpHost.Resource(1)));

            Assert.Equal("Tenant 1 (Acme ERP)", client.ServerInfo.Title);
            ListToolsResult list = await client.ListToolsAsync(new ListToolsRequestParams(), Token);
            Assert.Equal(
                [
                    McpToolNames.Whoami, McpToolNames.Describe, McpToolNames.Query, McpToolNames.Aggregate, McpToolNames.Get,
                    McpToolNames.Save, McpToolNames.Delete, McpToolNames.Action, "faulty_bad_request", "faulty_bug", "faulty_forbidden",
                ],
                list.Tools.Select(static tool => tool.Name));
            CallToolResult catalogue = await client.CallToolAsync(McpToolNames.Describe, cancellationToken: Token);
            Assert.True(catalogue.IsError != true, Text(catalogue));
        }

        [Fact]
        public async Task A_door_slower_than_the_sdk_s_default_discover_probe_is_waited_out_in_one_request()
        {
            int before = McpHost.ColdDoorRuns.Reads;

            await using McpClient client = await fixture.ConnectAsync(1, McpHost.Token(McpHost.Resource(1), subject: McpHost.ColdDoor));

            // An abandoned probe would have run the door again for the initialize that follows it, or failed the connect.
            Assert.Equal("Tenant 1 (Acme ERP)", client.ServerInfo.Title);
            Assert.Equal(before + 1, McpHost.ColdDoorRuns.Reads);
        }

        [Theory]
        [MemberData(nameof(Requests))]
        public async Task A_stranger_is_answered_whatever_the_request_as_by_a_tenant_that_does_not_exist(string name, int toMember)
        {
            Shape shape = Shapes[name];
            (HttpStatusCode Status, string Answer) missing = await AnswerAsync(99, TellmaTestHost.Stranger);

            // --- An active, a read-only, a frozen and a suspended tenant alike ---
            foreach (int tenantId in new[] { 1, McpHost.ReadOnlyTenant, McpHost.FrozenTenant, McpHost.SuspendedTenant })
            {
                Assert.Equal(missing, await AnswerAsync(tenantId, TellmaTestHost.Stranger));

                // --- And a member since deactivated, whose connection the host still holds; a tool call tells them by its result ---
                if (!shape.Body.Contains("tools/call", StringComparison.Ordinal))
                {
                    _ = fixture.Host.Users.Deactivated.TryAdd((tenantId, Gone), true);
                    Assert.Equal(missing, await AnswerAsync(tenantId, Gone));
                }
            }

            // --- A member is told what the request itself is worth, so the case reaches the refusal it names ---
            (HttpStatusCode Status, string Answer) told = await AnswerAsync(1, "sub-1");
            Assert.True(toMember == (int)told.Status, $"{told.Status}: {told.Answer}");
            if (shape.ReachesTheTenant)
            {
                Assert.Equal(HttpStatusCode.NotFound, missing.Status);
                Assert.Contains("\"code\":\"tenant-not-found\"", missing.Answer, StringComparison.Ordinal);
                Assert.NotEqual(missing, told);
            }

            // The status, the media type and the body, but for the trace.
            async Task<(HttpStatusCode Status, string Answer)> AnswerAsync(int tenantId, string subject)
            {
                using HttpRequestMessage request = Request(tenantId, McpHost.Token(McpHost.Resource(tenantId), subject: subject), shape.Body);
                shape.Change?.Invoke(request);
                using HttpResponseMessage response = await fixture.Host.Client.SendAsync(request, Token);
                string body = await response.Content.ReadAsStringAsync(Token);
                return (response.StatusCode, $"{response.Content.Headers.ContentType}\n{Regex.Replace(body, "\"instance\":\"[^\"]*\"", string.Empty)}");
            }
        }

        [Fact]
        public async Task A_member_of_a_suspended_tenant_is_told_so_by_a_call_and_never_the_tenant_s_name()
        {
            await using McpClient client = await fixture.ConnectAsync(McpHost.SuspendedTenant, McpHost.Token(McpHost.Resource(McpHost.SuspendedTenant)));

            Assert.Equal("Acme ERP", client.ServerInfo.Title);
            CallToolResult refused = await client.CallToolAsync(McpToolNames.Describe, cancellationToken: Token);
            Assert.True(refused.IsError);
            Assert.Contains("\"code\":\"tenant-suspended\"", Text(refused), StringComparison.Ordinal);
        }

        [Fact]
        public async Task A_deactivated_member_is_refused_by_whoami_s_fresh_connect()
        {
            const string subject = "sub-deactivated";
            await using McpClient client = await fixture.ConnectAsync(1, McpHost.Token(McpHost.Resource(1), subject: subject));
            _ = fixture.Host.Users.Deactivated.TryAdd((1, subject), true);

            CallToolResult refused = await client.CallToolAsync(McpToolNames.Whoami, cancellationToken: Token);

            Assert.True(refused.IsError);
            Assert.Contains("\"status\":404", Text(refused), StringComparison.Ordinal);
        }

        [Fact]
        public async Task A_membership_that_cannot_be_checked_leaves_the_tenant_unnamed_and_refuses_the_calls()
        {
            const string subject = "sub-outage";
            string token = McpHost.Token(McpHost.Resource(1), subject: subject);
            await using McpClient client = await fixture.ConnectAsync(1, token);
            Assert.EndsWith(" (Acme ERP)", client.ServerInfo.Title, StringComparison.Ordinal);
            fixture.Host.Memberships.Memberships[subject] = [new TenantMembership(new TenantDescriptor(1, "Acme", null, null, ["en"], TenantCategory.Live, TenantState.Active, null), true, DateTimeOffset.UnixEpoch)];
            fixture.Host.Users.Failure = new TenantUnavailableException(1, state: null, TenantProblemCodes.CatalogUnavailable, TimeSpan.FromSeconds(10));
            try
            {
                // --- The handshake answers as for a member the door refuses ---
                using HttpResponseMessage handshake = await InitializeAsync(1, token);
                string answer = await handshake.Content.ReadAsStringAsync(Token);
                Assert.Equal(HttpStatusCode.OK, handshake.StatusCode);
                Assert.Contains("\"title\":\"Acme ERP\"", answer, StringComparison.Ordinal);

                // --- A call no batch stands behind is refused with the failure ---
                CallToolResult refused = await client.CallToolAsync(McpToolNames.Describe, cancellationToken: Token);
                Assert.True(refused.IsError);
                Assert.Contains("\"status\":503", Text(refused), StringComparison.Ordinal);
            }
            finally
            {
                fixture.Host.Users.Failure = null;
            }
        }

        [Theory]
        [InlineData(true)]
        [InlineData(false)]
        public async Task A_call_is_served_whatever_the_length_of_its_body(bool methodFirst)
        {
            // Past the head the method is looked for in, before the method or after it.
            string padding = new(' ', 20_000);
            string body = methodFirst ? CallDescribe[..^1] + padding + "}" : "{" + padding + CallDescribe[1..];

            using HttpResponseMessage response = await PostAsync(1, McpHost.Token(McpHost.Resource(1)), body);

            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.DoesNotContain("\"isError\":true", await response.Content.ReadAsStringAsync(Token), StringComparison.Ordinal);
        }

        [Fact]
        public async Task A_service_account_is_refused_as_individual_required()
        {
            await using McpClient client = await fixture.ConnectAsync(1, McpHost.Token(McpHost.Resource(1), subject: "svc-agent", service: true));

            Assert.Equal("Acme ERP", client.ServerInfo.Title);
            CallToolResult refused = await client.CallToolAsync(McpToolNames.Describe, cancellationToken: Token);
            Assert.True(refused.IsError);
            Assert.Contains("\"code\":\"individual-required\"", Text(refused), StringComparison.Ordinal);
        }

        [Theory]
        [InlineData("faulty_forbidden", "\"status\":403")]
        [InlineData("faulty_bad_request", "\"code\":\"bad-request\"")]
        [InlineData("faulty_bug", "\"status\":500")]
        public async Task A_distribution_tool_s_failure_is_an_error_result_mapped_as_the_web_surface_maps_it(string tool, string expected)
        {
            await using McpClient client = await fixture.ConnectAsync(1, McpHost.Token(McpHost.Resource(1)));

            CallToolResult result = await client.CallToolAsync(tool, cancellationToken: Token);

            Assert.True(result.IsError);
            Assert.Contains(expected, Text(result), StringComparison.Ordinal);
            Assert.DoesNotContain("secret internals", Text(result), StringComparison.Ordinal);
        }

        /// <summary>A result's text block.</summary>
        /// <param name="result">The result.</param>
        /// <returns>The text.</returns>
        private static string Text(CallToolResult result)
        {
            return Assert.IsType<TextContentBlock>(Assert.Single(result.Content)).Text;
        }

        /// <summary>Posts an initialize request to a tenant's endpoint.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="token">The bearer token.</param>
        /// <returns>The response.</returns>
        private Task<HttpResponseMessage> InitializeAsync(int tenantId, string token)
        {
            return PostAsync(tenantId, token, Initialize);
        }

        /// <summary>Posts a protocol request to a tenant's endpoint.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="token">The bearer token.</param>
        /// <param name="body">The request.</param>
        /// <returns>The response.</returns>
        private async Task<HttpResponseMessage> PostAsync(int tenantId, string token, string body)
        {
            using HttpRequestMessage request = Request(tenantId, token, body);
            return await fixture.Host.Client.SendAsync(request, Token);
        }

        /// <summary>A protocol request to a tenant's endpoint, as the SDK's client posts it.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="token">The bearer token.</param>
        /// <param name="body">The body.</param>
        /// <returns>The request.</returns>
        private static HttpRequestMessage Request(int tenantId, string token, string body)
        {
            HttpRequestMessage request = TellmaTestHost.BearerRequest(HttpMethod.Post, $"/{tenantId}/mcp", token);
            request.Content = new StringContent(body, Encoding.UTF8, "application/json");
            request.Headers.Accept.ParseAdd("application/json");
            request.Headers.Accept.ParseAdd("text/event-stream");
            return request;
        }

        /// <summary>One request a stranger may send.</summary>
        /// <param name="Body">The body.</param>
        /// <param name="Change">What sets it apart from a well-formed post; null for nothing.</param>
        /// <param name="ReachesTheTenant">Whether the request gets as far as its tenant; false for one the routes refuse.</param>
        private sealed record Shape(string Body, Action<HttpRequestMessage>? Change = null, bool ReachesTheTenant = true);
    }
}
