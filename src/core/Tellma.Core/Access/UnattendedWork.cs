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
    /// <param name="securables">The registered securables, which say which pairs are sensitive.</param>
    /// <param name="accessor">The request's context, whose caller the work would run as.</param>
    internal sealed class UnattendedWork(ISecurableRegistry securables, IRequestContextAccessor accessor)
    {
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
