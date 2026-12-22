// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Options;
using System.Runtime.ExceptionServices;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.AspNetCore.Limits;
using Tellma.Core.AspNetCore.Tenancy;
using Tellma.Core.Tenancy;

namespace Tellma.Core.Mcp.Hosting
{
    /// <summary>
    ///     The MCP surface's front door: the tenant access guard, run once per request for a read,
    ///     with the server's message language. One per request scope, so the server's identity and
    ///     the tool call of one request share a single decision.
    /// </summary>
    /// <remarks>
    ///     <para>
    ///         The tenant middleware has already bound the tenant and the principal. The door runs the
    ///         guard, whose initializers verify the membership and complete the request's context: the
    ///         caller's user, content language, calendar and zone; whose state verdicts follow; and
    ///         which takes the endpoint's permits last. The door then refuses a service account, which
    ///         no tenant surface of this release accepts.
    ///     </para>
    ///     <para>
    ///         A caller who is no member of the tenant is answered as if it did not exist, whatever the
    ///         request asks: the refusal is thrown to the web surface's own 404, so listing the tools
    ///         of a tenant tells a stranger no more than calling one. A member's refusal is kept, not
    ///         thrown: a tool call answers it as an error result, and the server's identity answers
    ///         without the tenant's name.
    ///     </para>
    ///     <para>
    ///         The guard's connection may come from this instance's cache, which a deactivation
    ///         committed elsewhere has not reached. An answer is therefore given only once the
    ///         membership is confirmed against the tenant's own users: by the first batch a tool runs,
    ///         or else by <see cref="ConfirmAsync" />.
    ///     </para>
    ///     <para>
    ///         A decision reached after the request was cancelled is no decision: the cancellation is
    ///         thrown instead, so a request its timeout outran is answered by the timeout, before
    ///         anything of the server's answer is written.
    ///     </para>
    /// </remarks>
    /// <param name="accessor">The request's context.</param>
    /// <param name="http">The request, whose permits the guard takes.</param>
    /// <param name="guard">The request's access guard.</param>
    /// <param name="options">The server's options.</param>
    internal sealed class McpRequestAccess(IRequestContextAccessor accessor, IHttpContextAccessor http, ITenantAccessGuard guard, IOptions<McpOptions> options)
    {
        /// <summary>The code of the Gregorian calendar, which messages written for the model use.</summary>
        private const string GregorianCode = "gc";

        /// <summary>The decision once made: null until then.</summary>
        private Task<Exception?>? _decision;

        /// <summary>Whether this request's own round trip confirmed the membership, or a write it committed did.</summary>
        private bool _confirmed;

        /// <summary>Whether the caller was admitted and their membership confirmed, so the tenant may be named to them.</summary>
        public bool MayNameTenant => _confirmed && _decision is { IsCompletedSuccessfully: true, Result: null };

        /// <summary>Runs the door once, and answers its decision on every call after.</summary>
        /// <param name="cancellationToken">Cancels the decision.</param>
        /// <returns>Null when the caller may proceed; the refusal otherwise.</returns>
        /// <exception cref="TenantNotFoundException">The caller is no active member of the tenant.</exception>
        /// <exception cref="OperationCanceledException">The request was abandoned or timed out, whatever the door decided.</exception>
        public Task<Exception?> EnsureAsync(CancellationToken cancellationToken)
        {
            return _decision ??= DecideAsync(cancellationToken);
        }

        /// <summary>
        ///     Confirms the membership against the tenant's own users, in one round trip unless one of
        ///     this request already did. A failure to confirm it becomes the door's decision.
        /// </summary>
        /// <param name="acceptRecent">Whether a verification a few seconds old suffices, as it does for a refused permit.</param>
        /// <param name="cancellationToken">Cancels the round trip.</param>
        /// <returns>Null when the caller may proceed; the refusal otherwise.</returns>
        /// <exception cref="TenantNotFoundException">The caller is no active member of the tenant.</exception>
        /// <exception cref="OperationCanceledException">The request was abandoned or timed out before the membership was confirmed.</exception>
        public async Task<Exception?> ConfirmAsync(bool acceptRecent, CancellationToken cancellationToken)
        {
            Exception? refusal = await EnsureAsync(cancellationToken).ConfigureAwait(false);
            if (_confirmed)
            {
                return refusal;
            }

            try
            {
                // A caller the door refused for their rate is refused often, so a recent check serves them.
                bool recent = acceptRecent || refusal is RateLimitedException;
                await guard.ConfirmMembershipAsync(recent, cancellationToken).ConfigureAwait(false);
                _confirmed = !recent;
                return refusal;
            }
            catch (Exception exception) when (exception is not OperationCanceledException || !cancellationToken.IsCancellationRequested)
            {
                refusal = Settle(exception, cancellationToken);
                _decision = Task.FromResult(refusal);
                return refusal;
            }
        }

        /// <summary>Confirms the membership, and throws what stands in the way of it.</summary>
        /// <param name="cancellationToken">Cancels the round trip.</param>
        /// <returns>A task that completes when the caller's membership is confirmed.</returns>
        /// <exception cref="TenantNotFoundException">The caller is no active member of the tenant.</exception>
        /// <exception cref="DependencyUnavailableException">The membership could not be confirmed.</exception>
        public async Task RequireConfirmedAsync(CancellationToken cancellationToken)
        {
            if (await ConfirmAsync(acceptRecent: false, cancellationToken).ConfigureAwait(false) is Exception refusal)
            {
                ExceptionDispatchInfo.Throw(refusal);
            }
        }

        /// <summary>
        ///     Records that a write of this request committed. The committed batch verified the caller,
        ///     even when its answer was lost with the connection, so no check follows that could take the
        ///     place of what the write answered.
        /// </summary>
        public void ConfirmedByCommit()
        {
            _confirmed = true;
        }

        /// <summary>Applies the completed context's cultures to the caller's flow, after an admitted decision.</summary>
        /// <remarks>Called in the frame that runs the tool: a culture set inside an awaited method does not flow back to its caller.</remarks>
        public void ApplyCultures()
        {
            accessor.Current.ApplyCultures();
        }

        /// <summary>
        ///     Takes the permits an admitted tool call owes for its work, those the same work takes
        ///     over the web surface: the action's own policies, the user's and the tenant's. Called
        ///     once per call; the endpoint's own rate was charged at the door.
        /// </summary>
        /// <param name="action">The policies the action the tool runs declares; empty for a tool that runs none.</param>
        /// <param name="cancellationToken">Cancels a wait in a policy's queue.</param>
        /// <returns>A task that completes when the permits are held, until the call's answer is written.</returns>
        /// <exception cref="RateLimitedException">A policy refused the call.</exception>
        /// <exception cref="TenantNotFoundException">A policy refused the call, and the caller is no longer an active member.</exception>
        public Task TakePermitsAsync(IReadOnlyList<IRatePolicyMetadata> action, CancellationToken cancellationToken)
        {
            HttpContext request = http.HttpContext ?? throw new InvalidOperationException("A tool call runs inside its HTTP request.");
            return guard.TakePermitsAsync(token => TenantPermits.TakeForToolCallAsync(request, action, token), cancellationToken);
        }

        /// <summary>The door's decision.</summary>
        /// <param name="cancellationToken">Cancels the decision.</param>
        /// <returns>Null when the caller may proceed; the refusal otherwise.</returns>
        private async Task<Exception?> DecideAsync(CancellationToken cancellationToken)
        {
            HttpContext request = http.HttpContext ?? throw new InvalidOperationException("The MCP front door runs inside its HTTP request.");

            // --- The guard, for a read: every tool call is admitted as one, its own writes checked by the service ---
            // Messages in the server's language with Gregorian dates, so the model reads them alike in
            // every tenant; display names keep the caller's content language (spec 0016 §11.4).
            string? language = options.Value.EffectiveMessageLanguage;
            RequestContextInputs inputs = new(
                AcceptLanguage: null,
                RequestedCalendar: null,
                RequestedTimeZone: null,
                Client: RequestInputs.McpClient,
                MessageLanguage: language,
                MessageCalendar: language is null ? null : GregorianCode);
            Exception? refusal = null;
            try
            {
                await guard.EnsureAccessAsync(
                    new TenantAccessRequirement(IsMutation: false, Assurance: null),
                    inputs,
                    token => TenantPermits.TakeAsync(request, token),
                    cancellationToken).ConfigureAwait(false);

                // --- An individual alone: no tenant surface of this release accepts a service account ---
                // Told to a member only, so a service account of another tenant learns nothing.
                refusal = accessor.Current.IsServiceAccount ? new IndividualRequiredException() : null;
            }
            catch (Exception exception) when (exception is not OperationCanceledException || !cancellationToken.IsCancellationRequested)
            {
                refusal = exception;
            }

            return Settle(refusal, cancellationToken);
        }

        /// <summary>A decision as the door answers it: kept for a member, thrown for a stranger and for a request that is over.</summary>
        /// <param name="refusal">The refusal; null for none.</param>
        /// <param name="cancellationToken">The request's cancellation.</param>
        /// <returns>The refusal.</returns>
        /// <exception cref="TenantNotFoundException">The refusal is that of a caller who is no member.</exception>
        /// <exception cref="OperationCanceledException">The request ended before the decision.</exception>
        private static Exception? Settle(Exception? refusal, CancellationToken cancellationToken)
        {
            // --- A decision the request's cancellation outran ---
            // A wait inside the guard that does not end with the token (a cold connect's command
            // timeout and retries answered as a 503, a pool wait, an admission) can finish after the
            // request's timeout fired. Kept as a decision, the request would go on with its token
            // cancelled: the SDK starts its event stream and ends it unanswered, and the timeout stage
            // then aborts the started response, so the client gets no reply at all. Thrown as the
            // cancellation, nothing has been written yet and the timeout answers 504 timeout.
            if (cancellationToken.IsCancellationRequested)
            {
                throw new OperationCanceledException("The request was cancelled before its front door decided.", refusal, cancellationToken);
            }

            // --- No member: the answer a missing tenant gives, for every request of the protocol ---
            if (refusal is TenantNotFoundException stranger)
            {
                ExceptionDispatchInfo.Throw(stranger);
            }

            return refusal;
        }
    }
}
