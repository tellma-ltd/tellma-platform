// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;

namespace Tellma.Core.Access
{
    // Spec 0014 §5.5 composes a child surface's decision from its own grants and its owner's. The
    // traversal rule (spec 0015 §5.2 step 4) and the access summary the client applies the same rule
    // from (spec 0014 §10) must tell the two apart alike, so the test lives here alone.
    /// <summary>
    ///     Tells a caller's own hold on a securable from one that stands only on the owner of a child
    ///     entity: the one definition behind the navigation-traversal rule and the access summary the
    ///     client reads.
    /// </summary>
    internal static class DirectGrants
    {
        /// <summary>
        ///     Whether one of the grants behind a decision names the decided resource itself, or every
        ///     resource through the wildcard. A grant a child entity's decision takes from its owner's
        ///     names the owner, so it is not direct; neither is there one behind a denial.
        /// </summary>
        /// <param name="decision">The decision.</param>
        /// <returns>Whether a grant of the caller's own reaches the resource.</returns>
        public static bool Any(AccessDecision decision)
        {
            ArgumentNullException.ThrowIfNull(decision);
            return decision.Grants.Any(grant =>
                string.Equals(grant.Resource, decision.Resource, StringComparison.OrdinalIgnoreCase)
                || string.Equals(grant.Resource, CoreResources.Wildcard, StringComparison.Ordinal));
        }
    }
}
