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
        ///     failure carries the results it kept, and a lost result says so already: each stays as it
        ///     is. The caller's own cancellation is a lost result like any other failure, since a
        ///     caller such as the job worker runs a cancelled work again.
        /// </summary>
        /// <param name="failure">The failure.</param>
        /// <returns>True when the failure stands for a lost result.</returns>
        public static bool IsLostBy(Exception failure)
        {
            ArgumentNullException.ThrowIfNull(failure);
            return failure is not (OutOfMemoryException or PartialFailureException or CommittedResultLostException);
        }

        /// <summary>
        ///     Whether an exception is a cancellation, or a result lost to one: what an edge whose own
        ///     request was cancelled leaves unanswered, since nobody is there to read it.
        /// </summary>
        /// <param name="exception">The exception.</param>
        /// <returns>True when a cancellation raised it.</returns>
        public static bool IsCancellation(Exception exception)
        {
            return exception is OperationCanceledException or CommittedResultLostException { InnerException: OperationCanceledException };
        }
    }
}
