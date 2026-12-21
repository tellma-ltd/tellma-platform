// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Errors;

namespace Tellma.Core.Crud.Actions
{
    // Spec 0015 §8's rule for a committed write, for an action that has no other answer to give:
    // the caller learns that it committed, under a code nothing retries (spec 0016 §7.1).
    /// <summary>Tells which failures that follow an action's commit cost the caller its result.</summary>
    internal static class CommittedResults
    {
        /// <summary>
        ///     Whether a failure that followed the commit is answered as a lost result. A partial
        ///     failure carries the results it kept, a lost result says so already, and the caller's own
        ///     cancellation leaves nobody to answer: each stays as it is.
        /// </summary>
        /// <param name="failure">The failure.</param>
        /// <param name="cancellationToken">The invocation's own token.</param>
        /// <returns>True when the failure stands for a lost result.</returns>
        public static bool IsLostBy(Exception failure, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(failure);
            return failure is not (OutOfMemoryException or PartialFailureException or CommittedResultLostException)
                && !(failure is OperationCanceledException && cancellationToken.IsCancellationRequested);
        }
    }
}
