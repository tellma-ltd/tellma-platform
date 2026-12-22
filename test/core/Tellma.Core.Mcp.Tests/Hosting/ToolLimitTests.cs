// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Diagnostics.Metrics.Testing;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using System.Diagnostics;
using System.Diagnostics.CodeAnalysis;
using System.Diagnostics.Metrics;
using System.Globalization;
using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Abstractions.Reports;
using Tellma.Testing.WebHost;

namespace Tellma.Core.Mcp.Tests.Hosting
{
    /// <summary>
    ///     The limits of an agent's tool call: beside the endpoint's own rate, charged once, a call
    ///     takes the permits its work takes over the web surface, from the same partitions, holds them
    ///     while it runs, and gives them back however it ends. Every action runs through a stand-in
    ///     that can hold a call open, so a permit is taken for as long as a case needs.
    /// </summary>
    public sealed class ToolLimitTests
    {
        /// <summary>How a call that was answered with a result ended.</summary>
        private const string Succeeded = "succeeded";

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        [Theory]
        [InlineData("book", "ConcurrentExportsPerUser")]
        [InlineData("load", "ConcurrentImportsPerUser")]
        [InlineData("exposure", "ConcurrentReportsPerUser")]
        public async Task A_call_of_a_limited_action_shares_its_permits_with_the_web_surface(string action, string cap)
        {
            Gate gate = new();
            await using TellmaTestHost host = await StartAsync(gate, options =>
            {
                options.Settings["Tellma:Api:" + cap] = "1";
                options.Settings["Tellma:Api:ReportQueuePerUser"] = "0";
            });
            using MetricCollector<long> rejected = new(host.Services.GetRequiredService<IMeterFactory>(), ApiTelemetryNames.MeterName, ApiTelemetryNames.RequestsRejected);

            // --- An agent's call holds the one permit: the same user's web request is refused, and so is another call ---
            gate.Hold();
            Task<HttpResponseMessage> held = CallAsync(host, action);
            await Patience.SignalledAsync(gate.Running, held);
            using (HttpResponseMessage web = await WebAsync(host, action))
            {
                Assert.Equal(HttpStatusCode.TooManyRequests, web.StatusCode);
            }

            using (HttpResponseMessage second = await CallAsync(host, action))
            {
                JsonObject refusal = await RefusedAsync(second);
                Assert.Equal("rate-limited", refusal["code"]!.GetValue<string>());
                Assert.Equal(429, refusal["status"]!.GetValue<int>());
                Assert.Equal(1, refusal["retryAfterSeconds"]!.GetValue<long>());
            }

            // --- Both refusals are counted alike, a report's in the interactive lane ---
            IReadOnlyList<CollectedMeasurement<long>> counted = rejected.GetMeasurementSnapshot();
            Assert.Equal(2, counted.Count);
            Assert.All(counted, measurement =>
            {
                Assert.Equal("rate_limited", measurement.Tags[ApiTelemetryNames.ReasonTag]);
                Assert.Equal(action == "exposure" ? "interactive" : null, measurement.Tags.GetValueOrDefault(ApiTelemetryNames.LaneTag));
            });

            // --- Another action is no part of the policy, and the finished call gives its permit back ---
            gate.StopHolding();
            using (HttpResponseMessage other = await WebAsync(host, "ping"))
            {
                Assert.Equal(HttpStatusCode.OK, other.StatusCode);
            }

            gate.Open();
            using HttpResponseMessage finished = await Patience.WaitAsync(held);
            await AnsweredAsync(finished);
            await AnsweredAsync(await UntilAdmittedAsync(host, action));
        }

        [Fact]
        public async Task A_web_request_holding_the_permit_of_an_action_refuses_an_agent_s_call_of_it()
        {
            Gate gate = new();
            await using TellmaTestHost host = await StartAsync(gate, static options => options.Settings["Tellma:Api:ConcurrentExportsPerUser"] = "1");

            gate.Hold();
            Task<HttpResponseMessage> held = WebAsync(host, "book");
            await Patience.SignalledAsync(gate.Running, held);
            using (HttpResponseMessage call = await CallAsync(host, "book"))
            {
                Assert.Equal("rate-limited", (await RefusedAsync(call))["code"]!.GetValue<string>());
            }

            gate.Open();
            using HttpResponseMessage finished = await Patience.WaitAsync(held);
            Assert.Equal(HttpStatusCode.OK, finished.StatusCode);
            await AnsweredAsync(await UntilAdmittedAsync(host, "book"));
        }

        [Fact]
        public async Task Calls_and_web_requests_fill_the_tenant_s_concurrency_together()
        {
            Gate gate = new();
            await using TellmaTestHost host = await StartAsync(gate, static options => options.Settings["Tellma:Api:ConcurrentRequestsPerTenant"] = "2");

            // --- One of each holds the tenant's two permits ---
            gate.Hold();
            Task<HttpResponseMessage> call = CallAsync(host, "ping");
            await Patience.SignalledAsync(gate.Running, call);
            gate.Hold();
            Task<HttpResponseMessage> web = WebAsync(host, "ping");
            await Patience.SignalledAsync(gate.Running, web);

            // --- The tenant is full for both, whatever the tool: another member's too ---
            using (HttpResponseMessage refused = await WebAsync(host, "ping", "sub-2"))
            {
                Assert.Equal(HttpStatusCode.TooManyRequests, refused.StatusCode);
            }

            using (HttpResponseMessage refused = await CallAsync(host, "ping", "sub-2"))
            {
                Assert.Equal("rate-limited", (await RefusedAsync(refused))["code"]!.GetValue<string>());
            }

            using (HttpResponseMessage refused = await ToolAsync(host, McpToolNames.Describe, []))
            {
                Assert.Equal("rate-limited", (await RefusedAsync(refused))["code"]!.GetValue<string>());
            }

            gate.Open();
            using HttpResponseMessage first = await Patience.WaitAsync(call);
            using HttpResponseMessage second = await Patience.WaitAsync(web);
            await AnsweredAsync(first);
            Assert.Equal(HttpStatusCode.OK, second.StatusCode);
        }

        [Fact]
        public async Task A_call_is_charged_once_to_the_endpoint_s_rate_and_once_to_the_user_s()
        {
            // --- The endpoint's rate: three calls, whatever they run ---
            await using (TellmaTestHost host = await StartAsync(new Gate(), static options => options.Settings["Tellma:Mcp:ToolCallsPerMinutePerUser"] = "3"))
            {
                await AnsweredAsync(await CallAsync(host, "ping"));
                await AnsweredAsync(await CallAsync(host, "book"));
                await AnsweredAsync(await ToolAsync(host, McpToolNames.Describe, []));
                Assert.Equal("rate-limited", (await RefusedAsync(await CallAsync(host, "ping")))["code"]!.GetValue<string>());
            }

            // --- The user's rate: two calls and a web request ---
            await using (TellmaTestHost host = await StartAsync(new Gate(), static options => options.Settings["Tellma:Api:RequestsPerMinutePerUser"] = "3"))
            {
                await AnsweredAsync(await CallAsync(host, "book"));
                await AnsweredAsync(await ToolAsync(host, McpToolNames.Describe, []));
                using (HttpResponseMessage web = await WebAsync(host, "ping"))
                {
                    Assert.Equal(HttpStatusCode.OK, web.StatusCode);
                }

                Assert.Equal("rate-limited", (await RefusedAsync(await ToolAsync(host, McpToolNames.Describe, [])))["code"]!.GetValue<string>());
                using HttpResponseMessage spent = await WebAsync(host, "ping");
                Assert.Equal(HttpStatusCode.TooManyRequests, spent.StatusCode);
            }
        }

        [Fact]
        public async Task A_call_gives_its_permits_back_when_it_fails_or_its_client_leaves()
        {
            Gate gate = new();
            await using TellmaTestHost host = await StartAsync(gate, static options =>
            {
                options.Settings["Tellma:Api:ConcurrentExportsPerUser"] = "1";
                options.Settings["Tellma:Api:ConcurrentRequestsPerTenant"] = "1";
            });

            // --- The action throws ---
            gate.Failure = new InvalidOperationException("The action failed.");
            _ = await RefusedAsync(await CallAsync(host, "book"));
            gate.Failure = null;
            await AnsweredAsync(await UntilAdmittedAsync(host, "book"));

            // --- The client leaves while the action runs ---
            gate.Hold();
            using CancellationTokenSource client = new();
            Task<HttpResponseMessage> left = CallAsync(host, "book", client: client);
            await Patience.SignalledAsync(gate.Running, left);
            await client.CancelAsync();
            _ = await Assert.ThrowsAnyAsync<OperationCanceledException>(() => left);
            gate.StopHolding();
            await AnsweredAsync(await UntilAdmittedAsync(host, "book"));
        }

        [Fact]
        public async Task A_call_its_timeout_ends_gives_its_permits_back_while_it_runs_and_while_it_waits()
        {
            Gate gate = new();
            await using TellmaTestHost host = await StartAsync(gate, static options =>
            {
                options.Settings["Tellma:Mcp:ToolTimeout"] = "00:00:03";
                options.Settings["Tellma:Api:ConcurrentReportsPerUser"] = "1";
                options.Settings["Tellma:Api:ReportQueuePerUser"] = "1";
                options.Settings["Tellma:Api:ConcurrentRequestsPerTenant"] = "2";
            });

            // --- A call waits behind a web request's report until its timeout, and leaves the queue ---
            gate.Hold();
            Task<HttpResponseMessage> web = WebAsync(host, "exposure");
            await Patience.SignalledAsync(gate.Running, web);
            long asked = Stopwatch.GetTimestamp();
            string ended = await EndAsync(CallAsync(host, "exposure"));

            // It ended by its own timeout, all of it spent in the queue, and not by a refusal: the report still runs.
            Assert.DoesNotContain("rate-limited", ended, StringComparison.Ordinal);
            Assert.NotEqual(Succeeded, ended);
            Assert.InRange(Stopwatch.GetElapsedTime(asked), TimeSpan.FromSeconds(2.9), Patience.Limit);
            Assert.False(web.IsCompleted);
            gate.Open();
            (await Patience.WaitAsync(web)).Dispose();
            await AnsweredAsync(await UntilAdmittedAsync(host, "exposure"));

            // --- Calls that run past the timeout, as many as the tenant has permits: every permit is free again ---
            for (int i = 0; i < 2; i++)
            {
                gate.Hold();
                Task<HttpResponseMessage> running = CallAsync(host, "exposure");
                await Patience.SignalledAsync(gate.Running, running);
                Assert.NotEqual(Succeeded, await EndAsync(running));
                gate.StopHolding();
                await AnsweredAsync(await UntilAdmittedAsync(host, "exposure"));
            }

            // How a call ended: with a result, with what it was answered instead, or cut off.
            static async Task<string> EndAsync(Task<HttpResponseMessage> call)
            {
                try
                {
                    using HttpResponseMessage response = await Patience.WaitAsync(call);
                    return response.StatusCode == HttpStatusCode.OK && (await ResultAsync(response))["isError"]?.GetValue<bool>() != true
                        ? Succeeded
                        : await response.Content.ReadAsStringAsync(Token);
                }
                catch (Exception exception) when (exception is HttpRequestException or IOException or OperationCanceledException && !Token.IsCancellationRequested)
                {
                    return exception.Message;
                }
            }
        }

        [Fact]
        public async Task A_confirmed_call_the_limits_refuse_leaves_its_confirmation_unspent()
        {
            Gate gate = new();
            await using TellmaTestHost host = await StartAsync(gate, static options => options.Settings["Tellma:Api:ConcurrentExportsPerUser"] = "1");
            string confirmation = (await AnsweredAsync(await CallAsync(host, "purge")))["confirmation"]!.GetValue<string>();

            // --- Refused while another call holds the permit ---
            gate.Hold();
            Task<HttpResponseMessage> held = CallAsync(host, "book");
            await Patience.SignalledAsync(gate.Running, held);
            Assert.Equal("rate-limited", (await RefusedAsync(await CallAsync(host, "purge", confirmation: confirmation)))["code"]!.GetValue<string>());
            gate.Open();
            await AnsweredAsync(await Patience.WaitAsync(held));

            // --- The same confirmation runs it once the permit is free ---
            JsonObject ran = await AnsweredAsync(await UntilAdmittedAsync(host, "purge", confirmation));
            Assert.Equal("purge", ran["result"]!.GetValue<string>());
        }

        /// <summary>Starts a host with the MCP server and the suite's stack, whose actions run through a gate.</summary>
        /// <param name="gate">The gate.</param>
        /// <param name="configure">The case's settings.</param>
        /// <returns>The host.</returns>
        private static Task<TellmaTestHost> StartAsync(Gate gate, Action<TestHostOptions> configure)
        {
            return TellmaTestHost.StartAsync(options =>
            {
                options.MapProbes = false;
                options.Compose = static tellma => tellma.AddFeature(new GadgetFeature());
                options.ComposeWeb = static tellma => tellma.AddMcp();
                options.ConfigureServices = services => services.Replace(ServiceDescriptor.Scoped<IApiActionInvoker>(_ => new GatedInvoker(gate)));
                configure(options);
            });
        }

        /// <summary>Runs an action of the suite's stack as an agent does.</summary>
        /// <param name="host">The host.</param>
        /// <param name="action">The action.</param>
        /// <param name="subject">The caller.</param>
        /// <param name="confirmation">The confirmation; null for none.</param>
        /// <param name="client">Cancels the request when the client leaves; null for one that stays.</param>
        /// <returns>The response.</returns>
        private static Task<HttpResponseMessage> CallAsync(TellmaTestHost host, string action, string subject = "sub-1", string? confirmation = null, CancellationTokenSource? client = null)
        {
            JsonObject arguments = new() { ["entity"] = "fx.Gadget", ["action"] = action };
            if (action == "exposure")
            {
                arguments["input"] = new JsonObject();
            }

            if (confirmation is not null)
            {
                arguments["confirmation"] = confirmation;
            }

            return ToolAsync(host, McpToolNames.Action, arguments, subject, client);
        }

        /// <summary>Calls a tool of tenant 1's server.</summary>
        /// <param name="host">The host.</param>
        /// <param name="tool">The tool.</param>
        /// <param name="arguments">The arguments.</param>
        /// <param name="subject">The caller.</param>
        /// <param name="client">Cancels the request when the client leaves; null for one that stays.</param>
        /// <returns>The response.</returns>
        private static async Task<HttpResponseMessage> ToolAsync(TellmaTestHost host, string tool, JsonObject arguments, string subject = "sub-1", CancellationTokenSource? client = null)
        {
            JsonObject body = new()
            {
                ["jsonrpc"] = "2.0",
                ["id"] = 1,
                ["method"] = "tools/call",
                ["params"] = new JsonObject { ["name"] = tool, ["arguments"] = arguments },
            };
            using HttpRequestMessage request = TellmaTestHost.BearerRequest(HttpMethod.Post, "/1/mcp", McpHost.Token(McpHost.Resource(1), subject));
            request.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
            request.Headers.Accept.ParseAdd("application/json");
            request.Headers.Accept.ParseAdd("text/event-stream");
            using var linked = CancellationTokenSource.CreateLinkedTokenSource(Token, client?.Token ?? CancellationToken.None);
            return await host.Client.SendAsync(request, linked.Token);
        }

        /// <summary>Posts the same action to its web route, as the SPA does.</summary>
        /// <param name="host">The host.</param>
        /// <param name="action">The action.</param>
        /// <param name="subject">The caller.</param>
        /// <returns>The response.</returns>
        private static async Task<HttpResponseMessage> WebAsync(TellmaTestHost host, string action, string subject = "sub-1")
        {
            using HttpRequestMessage request = TellmaTestHost.SpaRequest(HttpMethod.Post, "/1/api/web/gadgets/" + action, host.Cookie(subject), action == "exposure" ? "{}" : null);
            return await host.Client.SendAsync(request, Token);
        }

        /// <summary>Calls an action until the limits admit it: a call's permits are released after its client hears of its end.</summary>
        /// <param name="host">The host.</param>
        /// <param name="action">The action.</param>
        /// <param name="confirmation">The confirmation; null for none.</param>
        /// <returns>The first response the limits did not refuse.</returns>
        private static async Task<HttpResponseMessage> UntilAdmittedAsync(TellmaTestHost host, string action, string? confirmation = null)
        {
            using CancellationTokenSource patience = new(Patience.Limit);
            while (true)
            {
                HttpResponseMessage response = await CallAsync(host, action, confirmation: confirmation, client: patience);
                if (!(await response.Content.ReadAsStringAsync(Token)).Contains("rate-limited", StringComparison.Ordinal))
                {
                    return response;
                }

                response.Dispose();
                await Task.Delay(TimeSpan.FromMilliseconds(50), patience.Token);
            }
        }

        /// <summary>The result of a call that succeeded, read as JSON.</summary>
        /// <param name="response">The response, which this disposes.</param>
        /// <returns>The text block's JSON, or an empty object when the text is no JSON.</returns>
        private static async Task<JsonObject> AnsweredAsync(HttpResponseMessage response)
        {
            using (response)
            {
                JsonObject result = await ResultAsync(response);
                string text = result["content"]![0]!["text"]!.GetValue<string>();
                Assert.True(result["isError"]?.GetValue<bool>() != true, text);
                return text.StartsWith('{') ? JsonNode.Parse(text)!.AsObject() : [];
            }
        }

        /// <summary>The problem of a call answered with an error result.</summary>
        /// <param name="response">The response, which this disposes.</param>
        /// <returns>The problem.</returns>
        private static async Task<JsonObject> RefusedAsync(HttpResponseMessage response)
        {
            using (response)
            {
                JsonObject result = await ResultAsync(response);
                string text = result["content"]![0]!["text"]!.GetValue<string>();
                Assert.True(result["isError"]?.GetValue<bool>(), text);
                return JsonNode.Parse(text)!.AsObject();
            }
        }

        /// <summary>A call's result, from the one event the server's answer streams.</summary>
        /// <param name="response">The response.</param>
        /// <returns>The result.</returns>
        private static async Task<JsonObject> ResultAsync(HttpResponseMessage response)
        {
            string body = await response.Content.ReadAsStringAsync(Token);
            Assert.True(response.StatusCode == HttpStatusCode.OK, string.Create(CultureInfo.InvariantCulture, $"{response.StatusCode}: {body}"));
            string message = body.Split('\n').Select(static line => line.Trim()).LastOrDefault(static line => line.StartsWith("data:", StringComparison.Ordinal))?["data:".Length..] ?? body;
            return JsonNode.Parse(message)!["result"]!.AsObject();
        }
    }

    /// <summary>Holds an action open until a test lets it go, and says when it runs.</summary>
    internal sealed class Gate
    {
        private TaskCompletionSource _running = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private TaskCompletionSource _open = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private volatile bool _holds;

        /// <summary>Completes once an action that runs after the last <see cref="Hold" /> has started.</summary>
        public Task Running => _running.Task;

        /// <summary>What every action throws; null to answer.</summary>
        public Exception? Failure { get; set; }

        /// <summary>Holds every action that runs from now on, beside any already held.</summary>
        public void Hold()
        {
            _running = new(TaskCreationOptions.RunContinuationsAsynchronously);
            _holds = true;
        }

        /// <summary>Lets the actions after this one run through; those held stay held.</summary>
        public void StopHolding()
        {
            _holds = false;
        }

        /// <summary>Lets every held action go, and those after them run through.</summary>
        public void Open()
        {
            _holds = false;
            _open.SetResult();
            _open = new(TaskCreationOptions.RunContinuationsAsynchronously);
        }

        /// <summary>An action's run.</summary>
        /// <param name="cancellationToken">The call's cancellation.</param>
        /// <returns>A task that completes when the action may answer.</returns>
        public async Task PassAsync(CancellationToken cancellationToken)
        {
            if (Failure is Exception failure)
            {
                throw failure;
            }

            if (_holds)
            {
                Task open = _open.Task;
                _ = _running.TrySetResult();
                await open.WaitAsync(cancellationToken);
            }
        }
    }

    /// <summary>An action invoker that passes each call through a gate and answers the action's name, or no result for a report.</summary>
    /// <param name="gate">The gate.</param>
    internal sealed class GatedInvoker(Gate gate) : IApiActionInvoker
    {
        /// <inheritdoc />
        public async Task<object?> InvokeAsync(ApiActionDescriptor action, object? body, CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(action);
            await gate.PassAsync(cancellationToken);
            return action.ResultType == typeof(string) ? action.Name : null;
        }
    }

    /// <summary>The suite's feature: one stack, whose actions name the policies the cases need.</summary>
    internal sealed class GadgetFeature : ITellmaFeature
    {
        /// <inheritdoc />
        public string Name => "gadgets";

        /// <inheritdoc />
        public void Declare(FeatureDeclaration declaration)
        {
        }

        /// <inheritdoc />
        public void Contribute(FeatureContribution contribution)
        {
            ArgumentNullException.ThrowIfNull(contribution);
            _ = contribution.Entity<Gadget, GadgetService>();
        }
    }

    /// <summary>A gadget.</summary>
    [Table("Gadgets", Schema = "fx")]
    [TableType]
    public class Gadget : TopLevelEntity
    {
        /// <summary>The code.</summary>
        [MaxLength(50)]
        public string? Code { get; set; }
    }

    /// <summary>The arguments of the gadgets' coded report.</summary>
    /// <param name="AsOf">The date the report runs as of.</param>
    public sealed record GadgetExposureArguments(DateOnly? AsOf);

    /// <summary>The gadgets' service, whose API actions the suite's invoker answers in its place.</summary>
    /// <param name="factory">The pipeline's factory.</param>
    [SuppressMessage("Performance", "CA1822:Mark members as static", Justification = "An action is an instance method by contract; the registry refuses a static one.")]
    [SuppressMessage("Style", "IDE0060:Remove unused parameter", Justification = "A report action takes its arguments record as its body; the suite never runs it.")]
    public sealed class GadgetService(IEntityPipelineFactory factory) : EntityService<Gadget>(factory)
    {
        /// <summary>An action under no policy of its own.</summary>
        /// <returns>Its name.</returns>
        [ApiAction("ping", MemberOnly = true, Mutation = false)]
        public Task<string> PingAsync()
        {
            return Task.FromResult("ping");
        }

        /// <summary>An action under the exports' policy.</summary>
        /// <returns>Its name.</returns>
        [ApiAction("book", MemberOnly = true, Mutation = false)]
        [RatePolicy(TellmaRatePolicies.Export)]
        public Task<string> BookAsync()
        {
            return Task.FromResult("book");
        }

        /// <summary>An action under the imports' policy.</summary>
        /// <returns>Its name.</returns>
        [ApiAction("load", MemberOnly = true, Mutation = false)]
        [RatePolicy(TellmaRatePolicies.Import)]
        public Task<string> LoadAsync()
        {
            return Task.FromResult("load");
        }

        /// <summary>A destructive action under the exports' policy, which an agent confirms.</summary>
        /// <returns>Its name.</returns>
        [ApiAction("purge", MemberOnly = true, Destructive = true)]
        [RatePolicy(TellmaRatePolicies.Export)]
        public Task<string> PurgeAsync()
        {
            return Task.FromResult("purge");
        }

        /// <summary>A coded report, whose attribute alone names its policy.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The result; the suite's invoker answers in its place.</returns>
        [ApiAction("exposure", Action = "Read", Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("fx-exposure", "Fx_Exposure", ReportKind.List)]
        public Task<ReportResult> ExposureAsync(GadgetExposureArguments arguments)
        {
            return Task.FromException<ReportResult>(new NotSupportedException("The suite never runs the report itself."));
        }
    }
}
