// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Tenancy;

namespace Tellma.Core.Users
{
    // Spec 0018 §3.6: the post-commit side effects of deactivating and activating users, and the
    // helpers the invite and issue-credentials actions share for theirs. Every effect runs after the
    // commit, outside any transaction; a failure is logged and never thrown, and the membership
    // hints a failure leaves stale are repaired by the membership reconciliation, never here. The
    // accounts the effects act on are the ones the persist batch read back after its own update, not
    // the rows loaded before it: an account linked in between is revoked too.
    public partial class UserService<TUser>
    {
        /// <summary>
        ///     The accounts the scope's last activation or deactivation left on its targets, with the
        ///     operation's rows, which tell its outcome from another's; null before one composed.
        /// </summary>
        private (IReadOnlyList<TUser> Entities, BatchResult<RawResult> Accounts)? _switched;

        /// <summary>
        ///     Contributes to the persist batch: an activation or a deactivation reads back each
        ///     target's account and kind after the update, which the post-commit effects act on.
        /// </summary>
        /// <param name="context">The persist context.</param>
        /// <returns>A task that completes when the read is appended.</returns>
        protected override async Task ContributeAsync(PersistContext<TUser> context)
        {
            ArgumentNullException.ThrowIfNull(context);
            await base.ContributeAsync(context).ConfigureAwait(false);
            if (context is ActionPersistContext<TUser> { Action: ActivateAction or DeactivateAction })
            {
                // The update before it holds each row it changed to the commit, so what this reads is
                // what commits: an issue of credentials either committed before and is seen, or waits
                // and finds the account inactive.
                _switched = (context.Entities, context.Batch.Sql(
                    $"""
                    SELECT u.[Id], u.[Subject], u.[Kind] FROM [core].[Users] AS u JOIN {context.AffectedIds} AS i ON i.[Id] = u.[Id]
                    WHERE u.[Subject] IS NOT NULL ORDER BY u.[Id];
                    """,
                    new SqlOptions(resultSets: 1)));
            }
        }

        /// <summary>
        ///     Runs the post-commit effects of the built-in actions: a deactivated user's sessions are
        ///     told the tenant's access is revoked, its membership hint turns inactive, and a service
        ///     account's client is deleted, so it obtains no token; an activated user's hint turns
        ///     active. Users without a subject have nothing to tell. Failures are logged, never thrown.
        /// </summary>
        /// <param name="outcome">The committed operation's outcome.</param>
        /// <returns>A task that completes when the effects ran.</returns>
        protected override async Task AfterCommitAsync(PersistOutcome<TUser> outcome)
        {
            ArgumentNullException.ThrowIfNull(outcome);
            await base.AfterCommitAsync(outcome).ConfigureAwait(false);

            // --- Only the built-in activation actions; invite and issue-credentials run theirs in the method ---
            if (outcome is not ActionPersistOutcome<TUser> action)
            {
                return;
            }

            bool deactivated = string.Equals(action.Action, DeactivateAction, StringComparison.Ordinal);
            bool activated = string.Equals(action.Action, ActivateAction, StringComparison.Ordinal);
            if ((!deactivated && !activated) || outcome.Context.Tenant?.Id is not int tenantId)
            {
                return;
            }

            List<LinkedAccount> linked = Linked(outcome.Entities);
            if (linked.Count == 0)
            {
                return;
            }

            // --- A deactivation: every session listener told, each failure logged on its own ---
            if (deactivated)
            {
                await RevokeAccessAsync(tenantId, linked).ConfigureAwait(false);
            }

            // --- The membership hints, in one call ---
            await RecordMembershipsAsync(
                [.. linked.Select(user => new TenantMembershipRecord { TenantId = tenantId, Subject = user.Subject, IsActive = activated })]).ConfigureAwait(false);

            // --- A deactivated service account's client: deleted, so reactivation needs new credentials ---
            if (deactivated)
            {
                foreach (LinkedAccount user in linked.Where(static user => user.IsService))
                {
                    await DeleteServiceAccountQuietlyAsync(tenantId, user.Subject, user.Id).ConfigureAwait(false);
                }
            }
        }

        /// <summary>
        ///     The targets of a committed activation or deactivation that name an account, as its
        ///     batch read them back; when the commit is known but its results were lost with the
        ///     connection, the rows loaded before the update, which may miss an account linked in
        ///     between, so that is logged.
        /// </summary>
        /// <param name="targets">The operation's rows, loaded before the update.</param>
        /// <returns>The accounts.</returns>
        private List<LinkedAccount> Linked(IReadOnlyList<TUser> targets)
        {
            // --- The batch's own answer ---
            if (_switched is (IReadOnlyList<TUser> entities, { IsCompleted: true } accounts) && ReferenceEquals(entities, targets))
            {
                QueryRowSet set = accounts.Value.ResultSets[0];
                int[] ids = (int[])set.GetBuffer(0);
                string?[] subjects = (string?[])set.GetBuffer(1);
                string?[] kinds = (string?[])set.GetBuffer(2);
                return [.. Enumerable.Range(0, set.RowCount).Select(row =>
                    new LinkedAccount(ids[row], subjects[row]!, string.Equals(kinds[row], nameof(UserKind.Service), StringComparison.Ordinal)))];
            }

            // --- The loaded rows, the best that is left ---
            UsersLog.UserAccountsNotReadBack(_dependencies.Logger, targets.Count);
            return [.. targets.Where(static user => !string.IsNullOrEmpty(user.Subject)).Select(static user => new LinkedAccount(user.Id, user.Subject!, user.Kind == UserKind.Service))];
        }

        /// <summary>Tells every session-termination listener that each user's access to the tenant was revoked.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="users">The deactivated users' accounts.</param>
        /// <returns>A task that completes when every listener was told or its failure logged.</returns>
        private async Task RevokeAccessAsync(int tenantId, IReadOnlyList<LinkedAccount> users)
        {
            IReadOnlyList<ISessionTerminationListener> listeners;
            try
            {
                listeners = _dependencies.SessionListeners();
            }
            catch (Exception failure) when (failure is not OutOfMemoryException)
            {
                foreach (LinkedAccount user in users)
                {
                    UsersLog.UserAccessRevocationFailed(_dependencies.Logger, failure, nameof(ISessionTerminationListener), user.Id);
                }

                return;
            }

            foreach (LinkedAccount user in users)
            {
                foreach (ISessionTerminationListener listener in listeners)
                {
                    try
                    {
                        // A listener that hands back no task fails like one that throws.
                        await (listener.TenantAccessRevokedAsync(tenantId, user.Subject)
                            ?? throw new InvalidOperationException("The session-termination listener returned no task.")).ConfigureAwait(false);
                    }
                    catch (Exception failure) when (failure is not OutOfMemoryException)
                    {
                        UsersLog.UserAccessRevocationFailed(_dependencies.Logger, failure, listener.GetType().FullName ?? listener.GetType().Name, user.Id);
                    }
                }

                UsersLog.UserAccessRevoked(_dependencies.Logger, user.Id);
            }
        }

        /// <summary>Records tenant-membership hints, best effort: a failure is logged and left to the reconciliation.</summary>
        /// <param name="records">The hints; nothing is called for none.</param>
        /// <returns>A task that completes when the hints were recorded or the failure logged.</returns>
        private async Task RecordMembershipsAsync(List<TenantMembershipRecord> records)
        {
            if (records.Count == 0)
            {
                return;
            }

            try
            {
                // The request may be gone by now; the hints are recorded regardless.
                await _dependencies.Memberships.RecordAsync(records, CancellationToken.None).ConfigureAwait(false);
            }
            catch (Exception failure) when (failure is not OutOfMemoryException)
            {
                UsersLog.MembershipHintFailed(_dependencies.Logger, failure, records.Count);
            }
        }

        /// <summary>Deletes a service account's client at the identity server, best effort: a failure is logged.</summary>
        /// <param name="tenantId">The bound tenant; a client the server recorded for another is left alone.</param>
        /// <param name="clientId">The client's id; never logged.</param>
        /// <param name="userId">The service account's user id, which the failure is logged with.</param>
        /// <returns>A task that completes when the client was deleted or the failure logged.</returns>
        private async Task DeleteServiceAccountQuietlyAsync(int tenantId, string clientId, int userId)
        {
            try
            {
                // The request may be gone by now; the delete runs regardless, under the client's own timeout.
                await _dependencies.Identity.DeleteServiceAccountAsync(tenantId, clientId, CancellationToken.None).ConfigureAwait(false);
            }
            catch (Exception failure) when (failure is not OutOfMemoryException)
            {
                UsersLog.ServiceAccountDeleteFailed(_dependencies.Logger, failure, userId);
            }
        }

        /// <summary>A user and the identity account it names, as an activation or a deactivation left it.</summary>
        /// <param name="Id">The user's id.</param>
        /// <param name="Subject">The account: a person's subject, or a service account's client id; never logged.</param>
        /// <param name="IsService">Whether the user is a service account, whose client a deactivation deletes.</param>
        private readonly record struct LinkedAccount(int Id, string Subject, bool IsService);
    }
}
