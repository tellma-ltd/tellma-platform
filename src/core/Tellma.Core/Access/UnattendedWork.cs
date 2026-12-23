// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Jobs;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Abstractions.Validation;

namespace Tellma.Core.Access
{
    // Spec 0014 §4.3 and spec 0020 §3.5: a job that runs as a user has no sign-in to step up, so work
    // under a sensitive securable is refused where it is started. The caller's own assurance changes
    // nothing here: it is never carried into the job, and the work never runs as the system instead.
    // The checks the job makes when it runs stay, for a pair that becomes sensitive while it waits.
    /// <summary>
    ///     Refuses, before it is queued, background work that would run as its caller and that a job
    ///     could never finish: work under a securable that asks for a recent sign-in. Every route that
    ///     starts such work asks this first, however recent the caller's own sign-in is. Scoped.
    /// </summary>
    /// <param name="evaluator">The caller's access decisions, for a start that checks its own grant.</param>
    /// <param name="securables">The registered securables, which say which pairs are sensitive.</param>
    /// <param name="accessor">The request's context, whose caller the work would run as.</param>
    internal sealed class UnattendedWork(AccessEvaluator evaluator, ISecurableRegistry securables, IRequestContextAccessor accessor)
    {
        /// <summary>
        ///     Requires the caller's grant on a securable that queued work exercises, and asks for no
        ///     sign-in when it is sensitive: <see cref="Require" />, which the start calls once it knows
        ///     everything the work exercises, refuses such work whatever the sign-in is. A caller
        ///     without the grant is refused as anywhere, with nothing said of the securable.
        /// </summary>
        /// <param name="pair">The securable.</param>
        /// <param name="cancellationToken">Cancels the check.</param>
        /// <returns>A task that completes when the caller holds the grant.</returns>
        /// <exception cref="ForbiddenException">The caller holds no grant on the pair.</exception>
        public async Task RequireGrantAsync(SecurableRef pair, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(pair);
            AccessDecision decision = await evaluator.EvaluateAsync(pair.Resource, pair.Action, cancellationToken).ConfigureAwait(false);
            if (decision.Outcome != AccessOutcome.Denied && securables.Find(pair.Resource, pair.Action) is { IsSensitive: true })
            {
                return;
            }

            // The refusal of a denial; else the grant remembered, for the batch that queues the work.
            _ = await evaluator.RequireAsync(pair.Resource, pair.Action, cancellationToken).ConfigureAwait(false);
        }

        /// <summary>Refuses work that exercises a sensitive securable, naming the first one.</summary>
        /// <param name="pairs">Every securable the work is known to exercise.</param>
        /// <exception cref="ValidationException">A pair is sensitive: one error for the request as a whole, under <see cref="JobStartCodes.InteractiveRequired" />.</exception>
        /// <exception cref="IndividualRequiredException">The same, for a service account, which cannot sign in to run the work while it waits either.</exception>
        public void Require(IEnumerable<SecurableRef> pairs)
        {
            ArgumentNullException.ThrowIfNull(pairs);

            // The platform's own work runs as the system, which no pair asks to sign in.
            RequestContext context = accessor.Current;
            if (context.IsSystem)
            {
                return;
            }

            foreach (SecurableRef pair in pairs)
            {
                if (securables.Find(pair.Resource, pair.Action) is not { IsSensitive: true } securable)
                {
                    continue;
                }

                throw context.Kind == PrincipalKind.ServiceAccount
                    ? new IndividualRequiredException()
                    : new ValidationException([new ValidationError(
                        ValidationPath.Root,
                        JobStartCodes.InteractiveRequired,
                        new Dictionary<string, object?>(StringComparer.Ordinal) { ["resource"] = securable.Resource, ["action"] = securable.Action })]);
            }
        }
    }
}
