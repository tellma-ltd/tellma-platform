// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;
using System.Globalization;
using System.Text.Json.Nodes;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.AspNetCore.Problems;
using Tellma.Core.Localization;
using Tellma.Core.Mcp.Confirmations;
using Tellma.Core.Mcp.Hosting;
using Tellma.Core.Mcp.Observability;
using CrudConfirmations = Tellma.Core.Crud.Validation.Confirmations;

namespace Tellma.Core.Mcp.Tools
{
    // Spec 0016 §11.6: a destructive call is previewed and confirmed with a token, a warned call is
    // answered with its warnings and a token, and a stale save with the instruction to re-read. A
    // token is one protector's work for both, bound to the caller, the tenant and the call's input.
    /// <summary>
    ///     The confirmation flow the write tools share: binding a call, judging the token it came
    ///     with, seeding the warnings a valid token confirms, answering a warning or a conflict as the
    ///     model reads it, previewing a destructive call, and putting that preview to the client's
    ///     user as a form when the client can show one.
    /// </summary>
    internal static class WriteFlow
    {
        /// <summary>The <c>confirmation</c> argument's name.</summary>
        public const string ConfirmationArgument = "confirmation";

        /// <summary>
        ///     The problem code of a refused token: for a destructive call, answered with a fresh
        ///     preview; for any other, a token of another call, answered with nothing to confirm.
        /// </summary>
        public const string ConfirmationInvalidCode = "confirmation-invalid";

        /// <summary>The key of the one form an elicitation asks for.</summary>
        public const string ElicitationKey = "confirm";

        /// <summary>The instruction a token of another call carries, for a call that has no preview to answer instead.</summary>
        public const string MismatchInstruction =
            "Nothing has changed. This confirmation was given for a different call, so it does not cover this one. "
            + "Send this call again without a confirmation, and show the user any warning it returns; "
            + "or repeat the call the user confirmed, exactly as it was, with this confirmation.";

        /// <summary>The instruction a conflict carries.</summary>
        public const string ConflictInstruction = "Re-get the record, re-apply your change, and save again with the current modifiedAt.";

        /// <summary>The binding of a call: the caller, the tenant and the call itself.</summary>
        /// <param name="services">The request's services.</param>
        /// <param name="tool">The tool called.</param>
        /// <param name="stack">The stack.</param>
        /// <param name="action">The action, when the call runs one.</param>
        /// <param name="hash">The hash of the call's input.</param>
        /// <param name="withDescendants">Whether the call deletes the records' descendants too.</param>
        /// <returns>The binding.</returns>
        public static ConfirmationBinding Bind(IServiceProvider services, string tool, StackDescriptor stack, ActionDescriptor? action, string hash, bool withDescendants = false)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentNullException.ThrowIfNull(stack);
            RequestContext context = services.GetRequiredService<IRequestContextAccessor>().Current;
            string subject = context.Subject ?? throw new InvalidOperationException("The request's context names no subject after its front door admitted it.");
            return new ConfirmationBinding(subject, context.RequireTenant().Id, tool, stack.Resource, action?.Name, hash, withDescendants);
        }

        /// <summary>Judges the token a call came with, using it when it is valid, and seeds the warnings it confirms.</summary>
        /// <param name="services">The request's services.</param>
        /// <param name="token">The token; null for none.</param>
        /// <param name="binding">The call.</param>
        /// <returns>The judgement, or null when the call came with no token.</returns>
        public static ConfirmationCheck? Check(IServiceProvider services, string? token, ConfirmationBinding binding)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentNullException.ThrowIfNull(binding);
            if (token is null)
            {
                return null;
            }

            // --- A valid token seeds the scope's confirmed keys, once, as the web surface's header does ---
            ConfirmationCheck check = services.GetRequiredService<McpConfirmations>().Check(token, binding);
            if (check.IsValid)
            {
                services.GetRequiredService<CrudConfirmations>().Seed(check.Keys);
            }

            return check;
        }

        /// <summary>
        ///     Judges the token a call that needs no preview came with, as <see cref="Check" /> does,
        ///     and refuses the call when the token was issued for another one. The user agreed to the
        ///     call the token names, so input changed since never runs on the strength of it, whether
        ///     or not it would raise a warning of its own.
        /// </summary>
        /// <param name="services">The request's services.</param>
        /// <param name="token">The token; null for none.</param>
        /// <param name="binding">The call.</param>
        /// <returns>
        ///     The judgement, or null when the call came with no token. A token refused for any other
        ///     reason confirms nothing: the call runs, and a warning it raises is answered afresh.
        /// </returns>
        /// <exception cref="McpProblemException">The token was issued for another call.</exception>
        public static ConfirmationCheck? CheckSameCall(IServiceProvider services, string? token, ConfirmationBinding binding)
        {
            ConfirmationCheck? check = Check(services, token, binding);
            return check is { Verdict: ConfirmationVerdict.Mismatch }
                ? throw new McpProblemException(Invalid(check), [new("instruction", MismatchInstruction)])
                : check;
        }

        /// <summary>
        ///     Runs a write, answering a warning with its texts and a token that confirms them on a
        ///     repeat of the same call, and a stale save with the stored stamp and the instruction to
        ///     re-read.
        /// </summary>
        /// <typeparam name="T">The write's result.</typeparam>
        /// <param name="services">The request's services.</param>
        /// <param name="binding">The call.</param>
        /// <param name="check">The judgement of the token the call came with; null for none.</param>
        /// <param name="commits">Whether the write commits when it succeeds; false for an action that changes nothing.</param>
        /// <param name="write">The write.</param>
        /// <returns>The write's result.</returns>
        /// <exception cref="McpProblemException">The write raised warnings, or a conflict.</exception>
        public static async Task<T> RunAsync<T>(IServiceProvider services, ConfirmationBinding binding, ConfirmationCheck? check, bool commits, Func<Task<T>> write)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentNullException.ThrowIfNull(binding);
            ArgumentNullException.ThrowIfNull(write);
            try
            {
                T result = await write().ConfigureAwait(false);
                if (commits)
                {
                    services.GetRequiredService<McpRequestAccess>().ConfirmedByCommit();
                }

                return result;
            }
            catch (ConfirmationRequiredException warned)
            {
                throw Warned(services, binding, check, warned);
            }
            catch (ConcurrencyException conflict)
            {
                throw new McpProblemException(
                    ProblemMapper.Map(conflict, ProblemMappingContext.Default),
                    [new("instruction", ConflictInstruction)],
                    innerException: conflict);
            }
            finally
            {
                // An awaited pipeline call cannot change its caller's cultures, so the request's are applied again.
                services.GetRequiredService<McpRequestAccess>().ApplyCultures();
            }
        }

        /// <summary>
        ///     Issues a destructive call's preview: what it would change, and the token that confirms
        ///     it. Nothing is written.
        /// </summary>
        /// <param name="services">The request's services.</param>
        /// <param name="binding">The call.</param>
        /// <param name="tool">The tool, which the instruction names.</param>
        /// <param name="members">The preview's own members: the entity, the records, their count and the like.</param>
        /// <returns>The preview, the token and its expiry last.</returns>
        public static JsonObject Preview(IServiceProvider services, ConfirmationBinding binding, string tool, JsonObject members)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentNullException.ThrowIfNull(binding);
            ArgumentNullException.ThrowIfNull(members);
            IssuedConfirmation issued = services.GetRequiredService<McpConfirmations>().Issue(binding, []);
            members["confirmation"] = issued.Token;
            members["expiresAt"] = issued.ExpiresAt.ToString("O", CultureInfo.InvariantCulture);
            members["instruction"] =
                $"Nothing has changed yet. Show this to the user; once they agree, call {tool} again with the same arguments and this confirmation before it expires. "
                + "Never confirm on the user's behalf.";
            return members;
        }

        /// <summary>A preview as a tool's result, counted as a confirmation asked for.</summary>
        /// <param name="services">The request's services.</param>
        /// <param name="preview">The preview.</param>
        /// <returns>The result.</returns>
        public static CallToolResult Previewed(IServiceProvider services, JsonObject preview)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentNullException.ThrowIfNull(preview);
            services.GetRequiredService<McpCallState>().Outcome = McpToolOutcome.Confirm;
            return new CallToolResult { Content = [new TextContentBlock { Text = preview.ToJsonString(TellmaJson.Options) }] };
        }

        /// <summary>The refusal of a token for a destructive call, carrying a fresh preview to confirm instead.</summary>
        /// <param name="check">The judgement of the refused token.</param>
        /// <param name="preview">The fresh preview.</param>
        /// <returns>The exception to throw.</returns>
        public static McpProblemException Refused(ConfirmationCheck check, JsonObject preview)
        {
            ArgumentNullException.ThrowIfNull(check);
            ArgumentNullException.ThrowIfNull(preview);
            return new McpProblemException(Invalid(check), [new("preview", preview)], McpToolOutcome.Confirm);
        }

        /// <summary>The problem of a refused token, with why it was refused.</summary>
        /// <param name="check">The judgement of the refused token.</param>
        /// <returns>The problem.</returns>
        private static ProblemDescription Invalid(ConfirmationCheck check)
        {
            return new ProblemDescription(StatusCodes.Status409Conflict, ConfirmationInvalidCode)
            {
                Arguments = new Dictionary<string, object?>(StringComparer.Ordinal) { ["reason"] = check.Reason },
            };
        }

        /// <summary>
        ///     Whether a call's client can put a form to its user and be asked for it within the call:
        ///     the request itself declares form elicitation, and the call can carry an input request.
        /// </summary>
        /// <param name="request">The protocol request.</param>
        /// <returns>True when it can.</returns>
        public static bool Elicits(RequestContext<CallToolRequestParams> request)
        {
            ArgumentNullException.ThrowIfNull(request);

            // Spec 0016 decision 16, under the stateless transport (§11.1): a client declares its
            // capabilities on each request's _meta, which the SDK reads into the request's message
            // context. The server's own ClientCapabilities is the initialize handshake's, which a
            // stateless server never has, so it is only the fallback of a handshake-era session.
            ClientCapabilities? capabilities = request.JsonRpcRequest.Context?.ClientCapabilities ?? request.Server?.ClientCapabilities;
            return request.Server is McpServer server
                && server.IsMrtrSupported
                && capabilities?.Elicitation?.Form is not null;
        }

        /// <summary>
        ///     Asks the client to put a destructive call's question to its user: the preview's token
        ///     travels as the request's state, and the client repeats the call with the user's answer.
        /// </summary>
        /// <param name="message">The question.</param>
        /// <param name="preview">The preview, whose token becomes the request's state.</param>
        /// <returns>The exception to throw, which the SDK answers as the protocol's input request.</returns>
        public static InputRequiredException Elicit(string message, JsonObject preview)
        {
            ArgumentNullException.ThrowIfNull(message);
            ArgumentNullException.ThrowIfNull(preview);

            // A form of no fields: the user accepts or declines, and no flag a model could set exists.
            string state = preview["confirmation"]!.GetValue<string>();
            return new InputRequiredException(
                new Dictionary<string, InputRequest>(StringComparer.Ordinal)
                {
                    [ElicitationKey] = InputRequest.ForElicitation(new ElicitRequestParams
                    {
                        Mode = "form",
                        Message = message,
                        RequestedSchema = new ElicitRequestParams.RequestSchema(),
                    }),
                },
                state);
        }

        /// <summary>The user's answer to an elicitation a repeated call carries, with the token it came back with.</summary>
        /// <param name="request">The protocol request.</param>
        /// <returns>The token and whether the user accepted; null when the call is no answer to an elicitation.</returns>
        public static (string Token, bool Accepted)? Answer(RequestContext<CallToolRequestParams> request)
        {
            ArgumentNullException.ThrowIfNull(request);
            if (request.Params?.RequestState is not string state)
            {
                return null;
            }

            bool accepted = request.Params.InputResponses is { } responses
                && responses.TryGetValue(ElicitationKey, out InputResponse? response)
                && response is not null
                && response.Deserialize(InputResponse.ElicitResultJsonTypeInfo) is { IsAccepted: true };
            return (state, accepted);
        }

        /// <summary>A warned call's answer: each warning's text, and a token confirming them and the ones confirmed already.</summary>
        /// <param name="services">The request's services.</param>
        /// <param name="binding">The call.</param>
        /// <param name="check">The judgement of the token the call came with; null for none.</param>
        /// <param name="warned">The warnings.</param>
        /// <returns>The exception to throw.</returns>
        private static McpProblemException Warned(IServiceProvider services, ConfirmationBinding binding, ConfirmationCheck? check, ConfirmationRequiredException warned)
        {
            // --- Each warning in the message language, with the rows it concerns ---
            ResourceTexts? texts = services.GetService<ResourceTexts>();
            JsonArray warnings = [];
            foreach (ConfirmationRequest request in warned.Requests)
            {
                JsonArray rows = [.. request.Ids.Select(WriteRecords.Id)];
                warnings.Add(new JsonObject
                {
                    ["key"] = request.Key,
                    // The message is declared under the key with each dot written '_', as every code's is.
                    ["text"] = texts?.Render(StringKeyConventions.FromDottedKey(string.Empty, request.Key), request.Arguments) ?? request.Key,
                    ["ids"] = rows,
                });
            }

            // --- The token confirms every key raised and every key the call confirmed already ---
            IReadOnlyList<string> keys = [.. (check is { IsValid: true } ? check.Keys : []).Concat(warned.Requests.Select(static request => request.Key)).Distinct(StringComparer.Ordinal)];
            IssuedConfirmation issued = services.GetRequiredService<McpConfirmations>().Issue(binding, keys);
            List<KeyValuePair<string, JsonNode?>> extras =
            [
                new("warnings", warnings),
                new("confirmation", issued.Token),
                new("expiresAt", issued.ExpiresAt.ToString("O", CultureInfo.InvariantCulture)),
                new("instruction", $"Nothing has changed. Show these warnings to the user; if they accept them, call {binding.Tool} again with exactly the same arguments and this confirmation. Never accept them on the user's behalf."),
            ];
            if (check is { IsValid: false })
            {
                extras.Add(new("refusedConfirmation", check.Reason));
            }

            return new McpProblemException(ProblemMapper.Map(warned, ProblemMappingContext.Default), extras, McpToolOutcome.Confirm, warned);
        }
    }
}
