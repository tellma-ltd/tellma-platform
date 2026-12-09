// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Queryex;

namespace Tellma.Core.Support
{
    // Spec 0026 §12.6: a member reads the requests they sent. A criterion alone makes the decision a
    // filtered one (spec 0014 §5.1), so every member reads their own requests with no role grant, and
    // a stored grant widens it by the decision's disjunction. The delete is the administrators' alone,
    // through roles: the self-scope names no other action.
    /// <summary>The support requests' self-scope: every member reads the requests they sent.</summary>
    internal sealed class SupportRequestAccessCriteria : IAccessCriteriaProvider
    {
        /// <summary>The reason key the criterion answers a "why" with.</summary>
        public const string SelfReason = "self";

        /// <summary>The criterion, built once: the same tree for every caller.</summary>
        private static readonly AccessCriterion[] SelfScope = [new(AccessActions.Read, FilterTree.Leaf("CreatedById = me()"), SelfReason)];

        /// <inheritdoc />
        public string Resource => CoreResources.SupportRequest;

        /// <inheritdoc />
        public IReadOnlyList<AccessCriterion> Criteria => SelfScope;
    }
}
