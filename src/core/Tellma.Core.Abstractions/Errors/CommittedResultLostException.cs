// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Errors
{
    /// <summary>
    ///     An action is known to have committed, and then failed before it could answer the value it
    ///     returns, which nothing else can recover: the operation succeeded, and running it again would
    ///     repeat it. The caller refreshes or inspects the records instead, and nothing retries it. An
    ///     outcome that is not known is never this one but a <see cref="DependencyUnavailableException" />.
    ///     Maps to 500 with the problem code <c>committed-result-lost</c> and no <c>Retry-After</c> header.
    /// </summary>
    /// <param name="inner">What failed after the commit, for logs; null when there is none.</param>
    public sealed class CommittedResultLostException(Exception? inner)
        : TellmaException(ProblemCode, "The operation committed, and its result was lost to a failure that followed.", arguments: null, inner)
    {
        /// <summary>The problem code of this outcome.</summary>
        private const string ProblemCode = "committed-result-lost";
    }
}
