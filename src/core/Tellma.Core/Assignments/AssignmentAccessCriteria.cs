// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Queryex;

namespace Tellma.Core.Assignments
{
    // The self-scope is spec 0028 §2.2: a criterion alone makes the decision a filtered one (spec
    // 0014's composition rule), so every member reads the rows assigned to them and by them with no
    // role grant, and a stored grant on core.Assignment × Read widens it by the decision's
    // disjunction. None is seeded.
    /// <summary>
    ///     The assignments' one bespoke criterion: every user reads the rows assigned to them and the
    ///     rows they assigned, so the assignments' stack returns those and nobody else's.
    /// </summary>
    internal sealed class AssignmentAccessCriteria : IAccessCriteriaProvider
    {
        /// <summary>The reason key the criterion answers a "why" with.</summary>
        public const string SelfReason = "self";

        /// <summary>The criterion, built once: the same tree for every caller, which <c>me()</c> binds.</summary>
        private static readonly AccessCriterion[] SelfScope = [new(AccessActions.Read, FilterTree.Leaf("AssigneeId = me() or AssignedById = me()"), SelfReason)];

        /// <inheritdoc />
        public string Resource => CoreResources.Assignment;

        /// <inheritdoc />
        public IReadOnlyList<AccessCriterion> Criteria => SelfScope;
    }
}
