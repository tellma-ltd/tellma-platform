// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Logging;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Caching;
using Tellma.Testing.Support.Logging;

namespace Tellma.Core.Tests.Users
{
    /// <summary>
    ///     The post-commit effects of deactivating and activating users: the session listeners told of
    ///     each deactivated linked user, the membership hints recorded in one call, and a deactivated
    ///     service account's client deleted; every failure logged, none thrown.
    /// </summary>
    public sealed class UserEffectsTests : IDisposable
    {
        /// <summary>The service over a scripted identity server and recording collaborators.</summary>
        private readonly UsersKit _kit = new();

        /// <inheritdoc />
        public void Dispose()
        {
            _kit.Dispose();
        }

        [Fact]
        public async Task A_deactivation_revokes_access_hints_inactive_and_deletes_service_clients()
        {
            User ada = UsersKit.Individual(3, "Ada");
            ada.Subject = "sub-ada";
            User robot = UsersKit.ServiceAccount(4, "svc-1");
            User unlinked = UsersKit.Individual(5, "Bob");

            await CommitAsync("deactivate", [ada, robot, unlinked], [ada, robot]);

            Assert.Equal([(UsersKit.TenantId, "sub-ada"), (UsersKit.TenantId, "svc-1")], _kit.Listener.Revoked);
            Assert.Equal([(UsersKit.TenantId, "sub-ada", false), (UsersKit.TenantId, "svc-1", false)], _kit.Memberships.Hints());
            Assert.Equal([(UsersKit.TenantId, "svc-1")], _kit.Identity.Deleted);
            Assert.Equal(2, _kit.Logs.Entries.Count(static entry => entry.EventId.Name == "UserAccessRevoked"));
        }

        [Fact]
        public async Task An_activation_only_hints_active()
        {
            User ada = UsersKit.Individual(3, "Ada");
            ada.Subject = "sub-ada";

            await CommitAsync("activate", [ada], [ada]);

            Assert.Empty(_kit.Listener.Revoked);
            Assert.Equal([(UsersKit.TenantId, "sub-ada", true)], _kit.Memberships.Hints());
            Assert.Empty(_kit.Identity.Deleted);
        }

        [Fact]
        public async Task Other_actions_and_unlinked_users_have_no_effects()
        {
            User ada = UsersKit.Individual(3, "Ada");
            ada.Subject = "sub-ada";

            await _kit.Hooks.AfterCommitAsync(Outcome("invite", ada));
            await CommitAsync("deactivate", [UsersKit.Individual(5, "Bob")], []);

            Assert.Empty(_kit.Listener.Revoked);
            Assert.Empty(_kit.Memberships.Recorded);
            Assert.Empty(_kit.Identity.Deleted);
        }

        [Fact]
        public async Task Every_failure_is_logged_and_none_is_thrown()
        {
            User robot = UsersKit.ServiceAccount(4, "svc-1");
            _kit.Listener.Failure = new InvalidOperationException("The listener failed.");
            _kit.Memberships.Failure = new HttpRequestException("The directory is down.");
            _kit.Identity.DeleteFailure = new HttpRequestException("The identity server is down.");

            await CommitAsync("deactivate", [robot], [robot]);

            Assert.Single(_kit.Logs.Entries, static entry => entry.EventId.Name == "UserAccessRevocationFailed");
            Assert.Single(_kit.Logs.Entries, static entry => entry.EventId.Name == "UserMembershipHintFailed");
            Assert.Single(_kit.Logs.Entries, static entry => entry.EventId.Name == "ServiceAccountDeleteFailed");
            Assert.Equal([(UsersKit.TenantId, "svc-1")], _kit.Identity.Deleted);
        }

        [Fact]
        public async Task The_effects_act_on_the_accounts_the_batch_read_back_not_on_the_rows_loaded_before()
        {
            // The first robot had no client when it was loaded, the second another one.
            User first = UsersKit.ServiceAccount(4, null);
            User rotated = UsersKit.ServiceAccount(5, "svc-old");

            await CommitAsync("deactivate", [first, rotated], [UsersKit.ServiceAccount(4, "svc-first"), UsersKit.ServiceAccount(5, "svc-new")]);

            Assert.Equal([(UsersKit.TenantId, "svc-first"), (UsersKit.TenantId, "svc-new")], _kit.Listener.Revoked);
            Assert.Equal([(UsersKit.TenantId, "svc-first", false), (UsersKit.TenantId, "svc-new", false)], _kit.Memberships.Hints());
            Assert.Equal([(UsersKit.TenantId, "svc-first"), (UsersKit.TenantId, "svc-new")], _kit.Identity.Deleted);
            Assert.DoesNotContain(_kit.Logs.Entries, static entry => entry.EventId.Name == "UserAccountsNotReadBack");
        }

        [Fact]
        public async Task A_commit_whose_results_were_lost_falls_back_on_the_loaded_rows_and_says_so()
        {
            User robot = UsersKit.ServiceAccount(4, "svc-1");
            User unlinked = UsersKit.ServiceAccount(5, null);

            await CommitAsync("deactivate", [robot, unlinked], readBack: null);

            Assert.Equal([(UsersKit.TenantId, "svc-1")], _kit.Identity.Deleted);
            Assert.Equal([(UsersKit.TenantId, "svc-1", false)], _kit.Memberships.Hints());
            CapturedLogEntry lost = Assert.Single(_kit.Logs.Entries, static entry => entry.EventId.Name == "UserAccountsNotReadBack");
            Assert.Equal(LogLevel.Warning, lost.Level);
        }

        [Fact]
        public async Task An_outcome_never_reads_the_accounts_of_another_operation()
        {
            User ada = UsersKit.Individual(3, "Ada");
            ada.Subject = "sub-ada";
            User bob = UsersKit.Individual(4, "Bob");
            bob.Subject = "sub-bob";
            await CommitAsync("deactivate", [ada], [ada]);

            // Bob's operation contributed nothing here, as when a leaf's hook does not call the base's.
            await _kit.Hooks.AfterCommitAsync(Outcome("deactivate", bob));

            Assert.Equal([(UsersKit.TenantId, "sub-ada"), (UsersKit.TenantId, "sub-bob")], _kit.Listener.Revoked);
        }

        /// <summary>Contributes to a built-in action's persist batch, answers what it reads back, and runs its effects.</summary>
        /// <param name="action">The action's name.</param>
        /// <param name="targets">The targets, as loaded before the update.</param>
        /// <param name="readBack">The targets with an account as the update left them; null when the results were lost.</param>
        /// <returns>A task that completes when the effects ran.</returns>
        private async Task CommitAsync(string action, User[] targets, User[]? readBack)
        {
            (IDataBatch batch, RecordingBatchProxy recorder) = RecordingBatchProxy.Create();
            await _kit.Hooks.ContributeAsync(new ActionPersistContext<User>
            {
                Action = action,
                Entities = targets,
                Context = UsersKit.Context(),
                Batch = batch,
                AffectedIds = new SqlIdentifier("@tm_rec_ids"),
                Captures = [],
            });
            if (readBack is not null)
            {
                recorder.CompleteAccounts(readBack);
            }

            await _kit.Hooks.AfterCommitAsync(Outcome(action, targets));
        }

        /// <summary>The committed outcome of a built-in action over loaded targets.</summary>
        /// <param name="action">The action's name.</param>
        /// <param name="targets">The targets, as loaded before the update.</param>
        /// <returns>The outcome.</returns>
        private static ActionPersistOutcome<User, int> Outcome(string action, params User[] targets)
        {
            return new ActionPersistOutcome<User, int>
            {
                Action = action,
                Ids = [.. targets.Select(static user => user.Id)],
                Entities = targets,
                Stamp = UsersKit.Now,
                Context = UsersKit.Context(),
                VersionTags = VersionTagSnapshots.Empty(UsersKit.TenantId),
            };
        }
    }
}
