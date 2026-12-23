// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Logging;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Data;

namespace Tellma.Core.Tenancy
{
    // The order is spec 0011 §4.3's and spec 0016 §5.1's: membership, the state verdict, the permits
    // partitioned by tenant, then assurance.
    /// <summary>
    ///     Decides whether a request's principal may proceed against its tenant: the initializers, which
    ///     verify the membership first, then the state verdict, the front door's permits and the
    ///     assurance bar. One of the two writers of the scope's context.
    /// </summary>
    /// <param name="holder">The scope's context, which the tenant front door already bound.</param>
    /// <param name="initializers">The scope's initializers, in registration order.</param>
    /// <param name="membership">Verifies the caller before a refusal that would tell a stranger something.</param>
    /// <param name="metrics">Counts each verdict.</param>
    /// <param name="logger">The logger.</param>
    internal sealed class TenantAccessGuard(
        IRequestContextHolder holder,
        IEnumerable<IRequestContextInitializer> initializers,
        IMembershipVerifier membership,
        TenancyMetrics metrics,
        ILogger<TenantAccessGuard> logger) : ITenantAccessGuard
    {
        /// <inheritdoc />
        public async Task EnsureAccessAsync(
            TenantAccessRequirement requirement,
            RequestContextInputs inputs,
            Func<CancellationToken, Task>? takePermits,
            CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(requirement);
            ArgumentNullException.ThrowIfNull(inputs);

            // --- What the front door bound: a tenant and an authenticated caller ---
            RequestContext context = holder.Current;
            TenantDescriptor tenant = context.Tenant ?? throw new InvalidOperationException(
                "The access guard was called in a scope that is not bound to a tenant. The tenant front door binds the tenant and the principal before it calls the guard.");

            if (context.Kind == PrincipalKind.System)
            {
                // The platform's own principal skips the membership check, so no request may carry it.
                throw new InvalidOperationException(
                    "The access guard was called for the platform's own principal. A request runs for a user or a service account; the platform's work enters a tenant through the tenant scope factory.");
            }

            if (context.Kind == PrincipalKind.Anonymous)
            {
                // A caller nobody authenticated is no member, and learns what a stranger does: nothing.
                throw NotMember(tenant);
            }

            // The states a request sees as absent. The tenant middleware refuses them before binding; a
            // front door that let one through answers the same, without asking a database that may not
            // exist yet.
            EnsureVisible(tenant);

            // --- Step 1: the initializers, the user connection first, which verifies the membership ---
            context = await InitializeAsync(tenant, context, inputs, cancellationToken).ConfigureAwait(false);
            if (context.UserId is null)
            {
                // Fail closed: everything after the guard relies on the user being bound.
                throw new InvalidOperationException(
                    "No request-context initializer bound the caller's user in the tenant. The user connection initializer is missing from the composition.");
            }

            // --- Step 2: the state verdict, told to members alone ---
            if (Verdict(tenant, requirement) is (TenantResolutionOutcome outcome, string code))
            {
                await ConfirmAsync(tenant, acceptRecent: false, cancellationToken).ConfigureAwait(false);
                metrics.RecordResolution(outcome);

                // No retry-after: waiting does not change a state an operator set.
                throw new TenantUnavailableException(tenant.Id, tenant.State, code, retryAfter: null);
            }

            // --- Step 3: the permits the tenant's members share ---
            if (takePermits is not null)
            {
                await TakeAsync(tenant, takePermits, cancellationToken).ConfigureAwait(false);
            }

            // --- Step 4: the assurance bar, a verdict on the session and not on the tenant, which the
            // host that writes its challenge counts ---
            if (requirement.Assurance is { } bar)
            {
                try
                {
                    AssuranceCheck.Ensure(context, bar, context.Now);
                }
                catch (Exception)
                {
                    await ConfirmAsync(tenant, acceptRecent: true, cancellationToken).ConfigureAwait(false);
                    metrics.RecordResolution(TenantResolutionOutcome.Served);
                    throw;
                }
            }

            metrics.RecordResolution(TenantResolutionOutcome.Served);
        }

        /// <inheritdoc />
        public Task TakePermitsAsync(Func<CancellationToken, Task> takePermits, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(takePermits);
            TenantDescriptor tenant = holder.Current.Tenant ?? throw new InvalidOperationException(
                "The access guard was asked for permits in a scope that is not bound to a tenant.");
            return TakeAsync(tenant, takePermits, cancellationToken);
        }

        /// <inheritdoc />
        public Task ConfirmMembershipAsync(bool acceptRecent, CancellationToken cancellationToken)
        {
            TenantDescriptor tenant = holder.Current.Tenant ?? throw new InvalidOperationException(
                "The access guard was asked to confirm a membership in a scope that is not bound to a tenant.");
            return ConfirmAsync(tenant, acceptRecent, cancellationToken);
        }

        /// <summary>Takes permits, and tells a refusal to a verified member alone.</summary>
        /// <param name="tenant">The bound tenant.</param>
        /// <param name="takePermits">Takes the permits.</param>
        /// <param name="cancellationToken">Cancels the wait.</param>
        /// <returns>A task that completes when the permits are held.</returns>
        private async Task TakeAsync(TenantDescriptor tenant, Func<CancellationToken, Task> takePermits, CancellationToken cancellationToken)
        {
            try
            {
                await takePermits(cancellationToken).ConfigureAwait(false);
            }
            catch (Exception) when (!cancellationToken.IsCancellationRequested)
            {
                // A refusal says how busy the tenant is.
                await ConfirmAsync(tenant, acceptRecent: true, cancellationToken).ConfigureAwait(false);
                throw;
            }
        }

        /// <summary>The refusal the tenant's state gives a request, when it gives one (spec 0011 §3.3).</summary>
        /// <param name="tenant">The bound tenant.</param>
        /// <param name="requirement">What the endpoint asks.</param>
        /// <returns>The outcome and the problem code; null when the state serves the request.</returns>
        private static (TenantResolutionOutcome Outcome, string Code)? Verdict(TenantDescriptor tenant, TenantAccessRequirement requirement)
        {
            return tenant.State switch
            {
                TenantState.Active => null,
                TenantState.ReadOnly when requirement.IsMutation && !requirement.AllowWhenReadOnly => (TenantResolutionOutcome.ReadOnly, TenantProblemCodes.ReadOnly),
                TenantState.ReadOnly => null,

                // The database may be set READ_ONLY, so no mutation runs, whatever the endpoint allows.
                TenantState.Frozen when requirement.IsMutation => (TenantResolutionOutcome.Frozen, TenantProblemCodes.Frozen),
                TenantState.Frozen => null,
                TenantState.Suspended => (TenantResolutionOutcome.Suspended, TenantProblemCodes.Suspended),
                TenantState.Provisioning or TenantState.Retired or _ => throw new InvalidOperationException($"The tenant state {tenant.State} has no verdict for a member."),
            };
        }

        /// <summary>Refuses a tenant in a state a request sees as absent.</summary>
        /// <param name="tenant">The bound tenant.</param>
        /// <exception cref="TenantNotFoundException">The tenant is being provisioned, is retired, or is in a state this version does not know.</exception>
        private void EnsureVisible(TenantDescriptor tenant)
        {
            if (tenant.State is TenantState.Active or TenantState.ReadOnly or TenantState.Frozen or TenantState.Suspended)
            {
                return;
            }

            metrics.RecordResolution(tenant.State == TenantState.Provisioning ? TenantResolutionOutcome.Provisioning : TenantResolutionOutcome.NotFound);
            throw new TenantNotFoundException(tenant.Id);
        }

        /// <summary>Runs the initializers, and words their failures for a caller who may be a stranger.</summary>
        /// <param name="tenant">The bound tenant.</param>
        /// <param name="context">The context the front door bound.</param>
        /// <param name="inputs">What the request asked for.</param>
        /// <param name="cancellationToken">Cancels the initializers.</param>
        /// <returns>The completed context.</returns>
        private async Task<RequestContext> InitializeAsync(
            TenantDescriptor tenant, RequestContext context, RequestContextInputs inputs, CancellationToken cancellationToken)
        {
            try
            {
                return await RequestContextInitialization
                    .RunAsync(holder, initializers, context, inputs, cancellationToken)
                    .ConfigureAwait(false);
            }
            catch (TenantNotFoundException)
            {
                metrics.RecordResolution(TenantResolutionOutcome.NotMember);
                throw;
            }
            catch (TenantUnavailableException unavailable) when (unavailable.Code == TenantProblemCodes.CatalogUnavailable)
            {
                // The answer every tenant id gets while the snapshot cannot be served.
                metrics.RecordResolution(TenantResolutionOutcome.CatalogUnavailable);
                throw;
            }
            catch (Exception failure) when (failure is not OperationCanceledException || !cancellationToken.IsCancellationRequested)
            {
                await EnsureMayLearnAsync(tenant, failure, cancellationToken).ConfigureAwait(false);
                if (Translate(failure) is { } translated)
                {
                    throw translated;
                }

                throw;
            }
        }

        /// <summary>Verifies the membership of a caller about to be refused, when a cached connection alone vouches for it.</summary>
        /// <param name="tenant">The bound tenant.</param>
        /// <param name="acceptRecent">Whether a verification within the fast-deny window suffices.</param>
        /// <param name="cancellationToken">Cancels the check.</param>
        /// <returns>A task that completes when the refusal may be told.</returns>
        private async Task ConfirmAsync(TenantDescriptor tenant, bool acceptRecent, CancellationToken cancellationToken)
        {
            try
            {
                await membership.ConfirmAsync(acceptRecent, cancellationToken).ConfigureAwait(false);
            }
            catch (TenantNotFoundException)
            {
                metrics.RecordResolution(TenantResolutionOutcome.NotMember);
                throw;
            }
            catch (Exception failure) when (failure is not OperationCanceledException || !cancellationToken.IsCancellationRequested)
            {
                // Neither the state nor the permits are named: the answer is the failure itself.
                await EnsureMayLearnAsync(tenant, failure, cancellationToken).ConfigureAwait(false);
                if (Translate(failure) is { } translated)
                {
                    throw translated;
                }

                throw;
            }
        }

        /// <summary>
        ///     Lets a failure to verify the membership reach a caller who may learn of it, and answers
        ///     anyone else as for a tenant that does not exist: a missing tenant never fails this way,
        ///     so the failure itself would tell them that this one exists.
        /// </summary>
        /// <param name="tenant">The bound tenant.</param>
        /// <param name="failure">The failure.</param>
        /// <param name="cancellationToken">Cancels the checks.</param>
        /// <returns>A task that completes when the failure may be told.</returns>
        /// <exception cref="TenantNotFoundException">The caller is no member, or nothing says they are one.</exception>
        private async Task EnsureMayLearnAsync(TenantDescriptor tenant, Exception failure, CancellationToken cancellationToken)
        {
            // --- A schema behind the application refuses the membership check too, so the users' table
            // is asked alone, and only an active member is told ---
            if (failure is TenantUnavailableException { Code: TenantProblemCodes.SchemaBehind })
            {
                bool? active = null;
                try
                {
                    active = await membership.IsActiveMemberAsync(cancellationToken).ConfigureAwait(false);
                }
                catch (Exception unread) when (unread is not OperationCanceledException || !cancellationToken.IsCancellationRequested)
                {
                    // The table cannot be read either: decided below, as any other failure is.
                    failure = unread;
                }

                if (active is bool verified)
                {
                    if (!verified)
                    {
                        throw NotMember(tenant);
                    }

                    return;
                }
            }

            // --- Any other failure: told to a caller who already knows the tenant ---
            if (!await membership.KnowsTenantAsync(cancellationToken).ConfigureAwait(false))
            {
                TenancyLog.MembershipUnverified(logger, tenant.Id, failure);
                throw NotMember(tenant);
            }
        }

        // Spec 0015 §14.2: these round trips run before any operation that would translate them, so an
        // outage they outlasted is answered here as a retryable 503. An ambiguous one is no different: the
        // caller's own operation has not started, so nothing of theirs can have committed.
        /// <summary>The dependency failure an availability failure of the database becomes.</summary>
        /// <param name="failure">The failure.</param>
        /// <returns>The exception to throw; null for any other failure.</returns>
        private static DependencyUnavailableException? Translate(Exception failure)
        {
            return failure is DataAccessAmbiguousException ? DataAccessTranslation.Unavailable(failure) : DataAccessTranslation.Translate(failure);
        }

        /// <summary>Counts a caller who is no active member, and builds their answer.</summary>
        /// <param name="tenant">The bound tenant.</param>
        /// <returns>The exception to throw, the one a missing tenant gives.</returns>
        private TenantNotFoundException NotMember(TenantDescriptor tenant)
        {
            metrics.RecordResolution(TenantResolutionOutcome.NotMember);
            return new TenantNotFoundException(tenant.Id);
        }
    }
}
