// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Tenancy;

namespace Tellma.Core.Tenancy
{
    /// <summary>
    ///     The single decision whether the principal bound to a request may proceed against the
    ///     tenant bound to it. Every front door of a tenant request calls it once, after the tenant
    ///     and the principal are bound and before the handler runs. Scoped.
    /// </summary>
    /// <remarks>
    ///     <para>It decides in four steps, and the first refusal ends the request:</para>
    ///     <list type="number">
    ///         <item>
    ///             <description>
    ///                 Every <see cref="IRequestContextInitializer" />, in order: the user connection,
    ///                 which refuses a caller who is not an active member of the tenant, then the
    ///                 locale negotiation. The scope's context is replaced by each step's result.
    ///             </description>
    ///         </item>
    ///         <item>
    ///             <description>
    ///                 The tenant's state: a suspended tenant refuses every request, a frozen one
    ///                 every mutation, and a read-only one every mutation the endpoint does not mark
    ///                 as allowed when read-only.
    ///             </description>
    ///         </item>
    ///         <item>
    ///             <description>
    ///                 The front door's permits: whatever the tenant's members share, such as its
    ///                 concurrent requests, so a caller who is no member never holds one.
    ///             </description>
    ///         </item>
    ///         <item>
    ///             <description>
    ///                 The assurance bar, when the endpoint sets one: a service account is refused,
    ///                 and a session below the bar is asked to step up.
    ///             </description>
    ///         </item>
    ///     </list>
    ///     <para>
    ///         So a caller who is no member gets the answer a missing tenant gives, whatever the
    ///         tenant's state or load. The connection may come from this instance's cache, which the
    ///         first batch of a served request verifies; a refused request sends none, so the guard
    ///         verifies the membership in a round trip of its own before it refuses. When the
    ///         membership cannot be verified, only a caller who already knows the tenant is told why.
    ///     </para>
    ///     <para>
    ///         When the call returns, the scope's context names the caller's user in the tenant:
    ///         <see cref="RequestContext.UserId" /> is set, or the request was refused. The guard
    ///         opens no tenant database of its own but to verify a membership.
    ///     </para>
    ///     <para>
    ///         The guard sets no current culture, and could not: a culture set inside this call does
    ///         not flow back to the caller. The front door calls
    ///         <see cref="RequestContext.ApplyCultures" /> on the scope's completed context after the
    ///         guard returns and before it invokes the handler, in its own method, so server text is
    ///         formatted and localized as the context negotiated.
    ///     </para>
    /// </remarks>
    public interface ITenantAccessGuard
    {
        /// <summary>Decides whether the bound principal may proceed against the bound tenant, and completes the scope's context.</summary>
        /// <param name="requirement">What the endpoint asks of the tenant and of the session.</param>
        /// <param name="inputs">What the request asked for about its locale and client, handed to every initializer.</param>
        /// <param name="takePermits">
        ///     Takes the permits partitioned by the tenant or by the caller in it, and throws when one is
        ///     refused; the front door releases them when the request ends. Null for a front door that
        ///     limits nothing.
        /// </param>
        /// <param name="cancellationToken">Cancels the decision.</param>
        /// <returns>A task that completes when the caller may proceed.</returns>
        /// <exception cref="ArgumentNullException"><paramref name="requirement" /> or <paramref name="inputs" /> is null.</exception>
        /// <exception cref="TenantNotFoundException">The caller is anonymous or not an active member of the tenant, or the tenant is in a state a request sees as absent.</exception>
        /// <exception cref="TenantUnavailableException">The tenant's state refuses a member's request: <c>tenant-suspended</c>, <c>tenant-frozen</c> or <c>tenant-read-only</c>.</exception>
        /// <exception cref="IndividualRequiredException">The endpoint sets an assurance bar and the caller is a service account.</exception>
        /// <exception cref="StepUpRequiredException">The caller's session is below the endpoint's assurance bar.</exception>
        /// <exception cref="DependencyUnavailableException">The membership of a caller who knows the tenant could not be verified: the database did not answer in time or within the retries.</exception>
        /// <exception cref="InvalidOperationException">
        ///     The front door bound no tenant before calling or bound the platform's own principal,
        ///     or no initializer bound the caller's user: a defect of the host's wiring, never a
        ///     caller's outcome.
        /// </exception>
        Task EnsureAccessAsync(
            TenantAccessRequirement requirement,
            RequestContextInputs inputs,
            Func<CancellationToken, Task>? takePermits,
            CancellationToken cancellationToken = default);

        /// <summary>
        ///     Takes more of the permits the tenant's members share, once <see cref="EnsureAccessAsync" />
        ///     admitted the caller: those a front door knows only later, such as the ones of the work a
        ///     tool call names. A refusal is told under the same rule, to a caller whose membership
        ///     holds.
        /// </summary>
        /// <param name="takePermits">Takes the permits, and throws when one is refused.</param>
        /// <param name="cancellationToken">Cancels the wait for them.</param>
        /// <returns>A task that completes when the permits are held.</returns>
        /// <exception cref="ArgumentNullException"><paramref name="takePermits" /> is null.</exception>
        /// <exception cref="TenantNotFoundException">A permit was refused, and the caller is no longer an active member of the tenant.</exception>
        /// <exception cref="DependencyUnavailableException">A permit was refused, and the membership could not be verified.</exception>
        /// <exception cref="InvalidOperationException">The scope is bound to no tenant.</exception>
        Task TakePermitsAsync(Func<CancellationToken, Task> takePermits, CancellationToken cancellationToken = default);

        /// <summary>
        ///     Confirms against the tenant's own users that the caller is still an active member: for an
        ///     answer about the tenant that no batch stands behind, since the connection
        ///     <see cref="EnsureAccessAsync" /> admitted the caller with may be this instance's cached
        ///     one. Nothing is sent when a round trip of the scope already verified the caller.
        /// </summary>
        /// <param name="acceptRecent">Whether a verification a few seconds old suffices.</param>
        /// <param name="cancellationToken">Cancels the round trip.</param>
        /// <returns>A task that completes when the membership is confirmed.</returns>
        /// <exception cref="TenantNotFoundException">The caller is no longer an active member of the tenant.</exception>
        /// <exception cref="DependencyUnavailableException">The membership could not be verified.</exception>
        /// <exception cref="InvalidOperationException">The scope is bound to no tenant.</exception>
        Task ConfirmMembershipAsync(bool acceptRecent, CancellationToken cancellationToken = default);
    }
}
