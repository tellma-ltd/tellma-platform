// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;
using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Nodes;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.AspNetCore.Limits;
using Tellma.Core.AspNetCore.Observability;
using Tellma.Core.AspNetCore.Problems;
using Tellma.Core.Crud.Actions;
using Tellma.Core.Data;
using Tellma.Core.Mcp.Observability;
using Tellma.Core.Mcp.Tools;

namespace Tellma.Core.Mcp.Hosting
{
    /// <summary>
    ///     The request filters of the tenant MCP server. Every tool call, the platform's and a
    ///     distribution's alike, passes the tenant's front door first, then takes the user's and the
    ///     tenant's permits, as a web request does; it then runs in the request's
    ///     cultures, and whatever it lets escape is mapped exactly as the web surface maps it and
    ///     answered as an <c>isError</c> result the model reads to correct itself, except a request
    ///     for the client's input, which is the protocol's own answer. No call is answered, with a
    ///     result, a refusal or a form, before the caller's membership is confirmed: a batch the tool
    ///     ran confirms it, and a call that ran none sends a round trip that does. Each call is
    ///     counted, timed and logged with its outcome.
    /// </summary>
    internal static class McpToolCallFilter
    {
        /// <summary>The problem code of a sensitive operation, which counts as denied.</summary>
        public const string SensitiveOperationCode = "sensitive-operation";

        /// <summary>What a log line calls a tool the server does not have.</summary>
        private const string UnknownTool = "unknown";

        /// <summary>The outcome tag of a call answered by a form the client puts to its user.</summary>
        private static readonly string ConfirmTag = McpMetrics.Tag(McpToolOutcome.Confirm);

        /// <summary>The filter around a tool call.</summary>
        /// <param name="next">The call's handler: the tool.</param>
        /// <returns>The filtered handler.</returns>
        public static McpRequestHandler<CallToolRequestParams, CallToolResult> CallTool(McpRequestHandler<CallToolRequestParams, CallToolResult> next)
        {
            ArgumentNullException.ThrowIfNull(next);
            return async (request, cancellationToken) =>
            {
                // Every call runs inside its request; one that does not is refused, never run unguarded.
                if (request.Services is not IServiceProvider services)
                {
                    throw new InvalidOperationException($"The MCP tool '{request.Params?.Name}' was called without its request's services, so its tenant's front door cannot run.");
                }

                string tool = request.Params?.Name ?? string.Empty;
                long started = Stopwatch.GetTimestamp();
                ILogger logger = services.GetRequiredService<ILoggerFactory>().CreateLogger(McpLog.Category);
                McpCallState state = services.GetRequiredService<McpCallState>();
                McpRequestAccess access = services.GetRequiredService<McpRequestAccess>();

                // --- An unknown tool: the protocol's error, which the SDK answers a member; not counted, since
                // its name is the caller's own ---
                if (request.MatchedPrimitive is null)
                {
                    InvalidOperationException unknown = new("The tool is unknown.");
                    Exception answer = await ConfirmedAsync(access, unknown, cancellationToken).ConfigureAwait(false);
                    return ReferenceEquals(answer, unknown)
                        ? await next(request, cancellationToken).ConfigureAwait(false)
                        : Problem(services, answer, UnknownTool, logger).Result;
                }

                // --- The front door, decided once per request; then the tool, in the request's cultures,
                // under the limits its work has over the web surface (spec 0016 §8.2) ---
                CallToolResult result;
                McpToolOutcome outcome;
                Exception? refused = await access.EnsureAsync(cancellationToken).ConfigureAwait(false);
                if (refused is not null)
                {
                    (result, outcome) = Problem(services, await ConfirmedAsync(access, refused, cancellationToken).ConfigureAwait(false), tool, logger);
                }
                else
                {
                    access.ApplyCultures();
                    try
                    {
                        // The action tool takes its own, once it knows the action.
                        if (request.MatchedPrimitive is not McpTool { TakesOwnPermits: true })
                        {
                            await access.TakePermitsAsync([], cancellationToken).ConfigureAwait(false);
                        }

                        // A distribution's tool may write outside the platform's batches, so its caller is
                        // confirmed first: a failure to confirm them must not hide what it committed.
                        if (request.MatchedPrimitive is not McpTool)
                        {
                            await access.RequireConfirmedAsync(cancellationToken).ConfigureAwait(false);
                        }

                        result = await next(request, cancellationToken).ConfigureAwait(false);

                        // Nothing to do when a batch of the call already verified the caller, or it committed.
                        await access.RequireConfirmedAsync(cancellationToken).ConfigureAwait(false);
                        outcome = result.IsError == true && state.Outcome is McpToolOutcome.Ok or McpToolOutcome.Truncated ? McpToolOutcome.Error : state.Outcome;
                    }
                    catch (InputRequiredException form)
                    {
                        // --- A form the client puts to its user (spec 0016 §11.6): the protocol's own
                        // answer, which the SDK writes; counted as a confirmation asked for ---
                        Exception told = await ConfirmedAsync(access, form, cancellationToken).ConfigureAwait(false);
                        if (ReferenceEquals(told, form))
                        {
                            McpServerIdentity.NameTenant(services, request.Server.ServerOptions);
                            McpLog.ToolCalled(logger, tool, ConfirmTag, 0);
                            services.GetRequiredService<McpMetrics>().RecordCall(tool, McpToolOutcome.Confirm, Stopwatch.GetElapsedTime(started), 0);
                            throw;
                        }

                        (result, outcome) = Problem(services, told, tool, logger);
                    }
                    catch (Exception exception) when (IsAnswered(exception, cancellationToken))
                    {
                        (result, outcome) = Problem(services, await ConfirmedAsync(access, exception, cancellationToken).ConfigureAwait(false), tool, logger);
                    }
                }

                // --- The identity the result carries names the tenant to a confirmed member alone ---
                McpServerIdentity.NameTenant(services, request.Server.ServerOptions);

                // --- Counted, timed and logged once per call ---
                long chars = result.Content.OfType<TextContentBlock>().Sum(static block => (long)block.Text.Length);
                services.GetRequiredService<McpMetrics>().RecordCall(tool, outcome, Stopwatch.GetElapsedTime(started), chars);
                string tag = McpMetrics.Tag(outcome);
                McpLog.ToolCalled(logger, tool, tag, chars);
                return result;
            };
        }

        /// <summary>
        ///     What a caller is told in place of a call's answer: the answer itself, once their
        ///     membership is confirmed, and otherwise that they are no member or that it could not be
        ///     confirmed. The answer of a write that committed, or may have, always stands.
        /// </summary>
        /// <param name="access">The request's front door.</param>
        /// <param name="answer">The refusal or the form the call ended with.</param>
        /// <param name="cancellationToken">Cancels the round trip.</param>
        /// <returns>The answer, or what stands in its place.</returns>
        internal static async Task<Exception> ConfirmedAsync(McpRequestAccess access, Exception answer, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(access);
            ArgumentNullException.ThrowIfNull(answer);

            // A write that committed is told so whatever a check would find: its batch verified the
            // caller. So is one whose commit nothing could tell: answered as a missing tenant, it would
            // read as refused, and nobody would look at the record. Only a write a tool has sent fails
            // so, and it was sent for a caller the door had admitted, so a stranger learns nothing.
            if (answer is TenantNotFoundException or CommittedResultLostException or PartialFailureException
                || DataAccessTranslation.MayHaveCommitted(answer))
            {
                return answer;
            }

            try
            {
                // A refused permit was already told on a check a few seconds old at most.
                return await access.ConfirmAsync(acceptRecent: answer is RateLimitedException, cancellationToken).ConfigureAwait(false) ?? answer;
            }
            catch (TenantNotFoundException stranger)
            {
                return stranger;
            }
        }

        /// <summary>The filter around the tool list: the list's cache hints, and the platform's tools first in their fixed order.</summary>
        /// <param name="next">The list's handler.</param>
        /// <returns>The filtered handler.</returns>
        public static McpRequestHandler<ListToolsRequestParams, ListToolsResult> ListTools(McpRequestHandler<ListToolsRequestParams, ListToolsResult> next)
        {
            ArgumentNullException.ThrowIfNull(next);
            return async (request, cancellationToken) =>
            {
                ListToolsResult result = await next(request, cancellationToken).ConfigureAwait(false);
                McpOptions options = request.Services!.GetRequiredService<IOptions<McpOptions>>().Value;

                // --- One list for every caller: deterministic, and cacheable by anyone for its lifetime ---
                result.Tools = [.. Order(result.Tools)];
                result.TimeToLive = TimeSpan.FromMilliseconds(options.ListTtlMs);
                result.CacheScope = CacheScope.Public;
                return result;
            };
        }

        /// <summary>Orders tools: the platform's in their declared order, then the distribution's by name.</summary>
        /// <param name="tools">The tools.</param>
        /// <returns>The tools, ordered.</returns>
        internal static IEnumerable<Tool> Order(IEnumerable<Tool> tools)
        {
            ArgumentNullException.ThrowIfNull(tools);
            return tools
                .OrderBy(static tool => Rank(tool.Name))
                .ThenBy(static tool => tool.Name, StringComparer.Ordinal);
        }

        /// <summary>A tool's place in the list: a platform tool's declared position, or after them all.</summary>
        /// <param name="name">The tool's name.</param>
        /// <returns>The rank.</returns>
        private static int Rank(string name)
        {
            for (int index = 0; index < McpToolNames.All.Count; index++)
            {
                if (string.Equals(McpToolNames.All[index], name, StringComparison.Ordinal))
                {
                    return index;
                }
            }

            return int.MaxValue;
        }

        /// <summary>An exception as the <c>isError</c> result a model reads: the web surface's problem, rendered as JSON text.</summary>
        /// <param name="services">The request's services.</param>
        /// <param name="exception">The exception.</param>
        /// <param name="tool">The tool called.</param>
        /// <param name="logger">The server's logger.</param>
        /// <returns>The result, and the call's outcome.</returns>
        private static (CallToolResult Result, McpToolOutcome Outcome) Problem(IServiceProvider services, Exception exception, string tool, ILogger logger)
        {
            // --- A problem the tool described itself, or the web surface's mapping of what escaped ---
            var described = exception as McpProblemException;
            ProblemDescription problem = described?.Problem ?? ProblemMapper.Map(exception, ProblemMappingContext.Default);
            if (problem.IsUnhandled)
            {
                McpLog.ToolFailed(logger, exception, tool);
            }

            CallToolResult result = Result(services, problem, described?.Extras ?? []);
            return (result, described?.Outcome ?? Classify(problem));
        }

        /// <summary>A problem as the <c>isError</c> result a model reads, rendered in the request's localization as the web surface renders it.</summary>
        /// <param name="services">The request's services.</param>
        /// <param name="problem">The problem.</param>
        /// <param name="extras">The members the text carries after the problem's own.</param>
        /// <returns>The result.</returns>
        internal static CallToolResult Result(IServiceProvider services, ProblemDescription problem, IReadOnlyList<KeyValuePair<string, JsonNode?>> extras)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentNullException.ThrowIfNull(problem);
            ArgumentNullException.ThrowIfNull(extras);
            HttpContext http = services.GetRequiredService<IHttpContextAccessor>().HttpContext
                ?? throw new InvalidOperationException("A tool call runs inside its HTTP request.");
            ProblemDocument document;
            using (ProblemWriter.Localize(http, problem.Code))
            {
                document = ProblemRenderer.Render(problem, services, TraceIdentity.Of(http));
            }

            return new CallToolResult { IsError = true, Content = [new TextContentBlock { Text = Render(document, problem.RetryAfter, extras) }] };
        }

        /// <summary>Whether an exception a tool let escape is answered as an <c>isError</c> result: all but the request's own cancellation, which ends the request.</summary>
        /// <param name="exception">The exception.</param>
        /// <param name="cancellationToken">The request's cancellation.</param>
        /// <returns>True when it is answered.</returns>
        internal static bool IsAnswered(Exception exception, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(exception);
            return !CommittedResults.IsCancellation(exception) || !cancellationToken.IsCancellationRequested;
        }

        /// <summary>A refused call's outcome: denied when the caller may not do it, an error otherwise.</summary>
        /// <param name="problem">The mapped problem.</param>
        /// <returns>The outcome.</returns>
        internal static McpToolOutcome Classify(ProblemDescription problem)
        {
            ArgumentNullException.ThrowIfNull(problem);
            return problem.Status is StatusCodes.Status403Forbidden or StatusCodes.Status404NotFound
                || string.Equals(problem.Code, SensitiveOperationCode, StringComparison.Ordinal)
                ? McpToolOutcome.Denied
                : McpToolOutcome.Error;
        }

        /// <summary>A problem's text: its code, title, detail, errors and details, as compact JSON.</summary>
        /// <param name="document">The rendered problem.</param>
        /// <param name="retryAfter">The wait before a retry, if the problem names one.</param>
        /// <param name="extras">The members the text carries after the problem's own; none when null.</param>
        /// <returns>The text.</returns>
        internal static string Render(ProblemDocument document, TimeSpan? retryAfter, IReadOnlyList<KeyValuePair<string, JsonNode?>>? extras = null)
        {
            ArgumentNullException.ThrowIfNull(document);
            JsonObject text = new()
            {
                ["status"] = document.Status,
                ["code"] = document.Code,
                ["title"] = document.Title,
            };
            if (document.Detail is string detail)
            {
                text["detail"] = detail;
            }

            if (document.Errors.Count > 0)
            {
                text["errors"] = JsonSerializer.SerializeToNode(document.Errors, TellmaJson.Options);
            }

            if (document.ErrorDetails is not null)
            {
                text["errorDetails"] = JsonSerializer.SerializeToNode(document.ErrorDetails, TellmaJson.Options);
            }

            if (document.Arguments is { Count: > 0 } arguments)
            {
                text["arguments"] = JsonSerializer.SerializeToNode(arguments, TellmaJson.Options);
            }

            if (retryAfter is TimeSpan wait)
            {
                text["retryAfterSeconds"] = (long)Math.Ceiling(Math.Max(0, wait.TotalSeconds));
            }

            // --- The tool's own members, after the problem's ---
            foreach (KeyValuePair<string, JsonNode?> extra in extras ?? [])
            {
                text[extra.Key] = extra.Value;
            }

            return text.ToJsonString(TellmaJson.Options);
        }
    }
}
