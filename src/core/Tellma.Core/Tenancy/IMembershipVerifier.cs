// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Tenancy;

namespace Tellma.Core.Tenancy
{
    /// <summary>
    ///     What the access guard asks about the scope's caller before it answers a refusal that would
    ///     tell them something about the tenant. None of it writes: a caller whose request is refused
    ///     leaves no activity and joins nothing. Scoped.
    /// </summary>
    internal interface IMembershipVerifier
    {
        /// <summary>
        ///     Verifies that the caller is still an active member when only a cached connection says so,
        ///     in one round trip. It does nothing when a round trip of this scope already verified it.
        /// </summary>
        /// <param name="acceptRecent">
        ///     Whether a verification any request made within the fast-deny window suffices, so that a
        ///     member refused over and over costs the database nothing more.
        /// </param>
        /// <param name="cancellationToken">Cancels the round trip.</param>
        /// <returns>A task that completes when the membership stands.</returns>
        /// <exception cref="TenantNotFoundException">The caller is not an active member of the tenant.</exception>
        Task ConfirmAsync(bool acceptRecent, CancellationToken cancellationToken);

        /// <summary>
        ///     Reads whether the caller is an active member from the users' table alone, for a database
        ///     whose schema the platform refuses to run anything else against.
        /// </summary>
        /// <param name="cancellationToken">Cancels the read.</param>
        /// <returns>True when they are; false for a stranger and a deactivated user alike.</returns>
        Task<bool> IsActiveMemberAsync(CancellationToken cancellationToken);

        /// <summary>
        ///     Whether the caller already knows the tenant: a cached connection of theirs, or an active
        ///     entry in the tenant list they are shown. It decides only how a failure to verify is
        ///     worded, and never lets anyone in.
        /// </summary>
        /// <param name="cancellationToken">Cancels the read.</param>
        /// <returns>True when they do; false when they do not, or when that cannot be told.</returns>
        Task<bool> KnowsTenantAsync(CancellationToken cancellationToken);
    }
}
