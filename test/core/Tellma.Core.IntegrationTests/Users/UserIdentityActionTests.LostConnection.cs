// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.Metrics.Testing;
using System.Diagnostics.Metrics;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Identity;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Data.Batches;
using Tellma.Core.IntegrationTests.Access;
using Tellma.Testing.Support.Identity;

namespace Tellma.Core.IntegrationTests.Users
{
    /// <content>
    ///     An invite whose write-back loses its connection once the identity server answered: run again
    ///     when nothing can have committed, never run twice when something did, and unknown when nobody
    ///     is left who could tell.
    /// </content>
    public sealed partial class UserIdentityActionTests
    {
        /// <summary>The error the identity server refuses a user with, whom an invite then sends no email.</summary>
        private const string Refusal = "account_disabled";

        /// <summary>When a user of the invite is deleted by another writer.</summary>
        public enum Deleted
        {
            /// <summary>Never.</summary>
            Never,

            /// <summary>While the identity server answers.</summary>
            WhileAnswering,

            /// <summary>Once the first attempt of the write-back was lost.</summary>
            BetweenAttempts,
        }

        [Theory]
        [InlineData(Deleted.Never)]
        [InlineData(Deleted.WhileAnswering)]
        [InlineData(Deleted.BetweenAttempts)]
        public async Task A_write_back_that_loses_its_connection_before_its_commit_runs_again_and_records_everyone_once(Deleted deleted)
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int other = await SeedNewAsync("Other");
            int kept = await SeedNewAsync("Kept");
            AnswerEveryone(whileAnswering: deleted == Deleted.WhileAnswering ? () => DeleteAsync(other) : null);
            await using PersistFault fault = await PersistFault.BeforeCommitAsync(
                fixture.ConnectionString(ConnectDatabase.TenantA), deleted == Deleted.BetweenAttempts ? () => DeleteAsync(other) : null);
            await using ServiceProvider instance = Faulted(fault);
            using MetricCollector<long> probes = Probes(instance);

            IReadOnlyList<InviteResult> results = await InviteAsRequestAsync(admin, instance, Token, other, kept);

            // --- The second attempt committed, and the identity server was asked once ---
            Assert.Equal(2, fault.Attempts);
            Assert.Equal([DataMetrics.ProbeNotCommitted], Outcomes(probes));
            _ = Assert.Single(_identity.Invites);
            InviteResult invited = new(other, InviteStatus.Invited, null);
            Assert.Equal(
                [deleted == Deleted.Never ? invited : new InviteResult(other, null, ValidationCodes.EntityNotFound), new InviteResult(kept, InviteStatus.Invited, null)],
                results);

            // --- Everyone still there has one account, one notice, one hint and one email ---
            int[] recorded = deleted == Deleted.Never ? [other, kept] : [kept];
            foreach (int id in recorded)
            {
                await AssertRecordedOnceAsync(id);
            }

            Assert.Equal(recorded.Select(static id => ScriptedIdentityClient.SubjectOf(Email(id))), _memberships.Hints().Select(static hint => hint.Subject));
            Assert.Equal(recorded.Length, (await WelcomesAsync(other, kept)).Count);
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public async Task A_write_back_that_loses_its_connection_after_its_commit_never_runs_again(bool deleted)
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int other = await SeedNewAsync("Other");
            int kept = await SeedNewAsync("Kept");
            AnswerEveryone(whileAnswering: deleted ? () => DeleteAsync(other) : null);
            await using var fault = PersistFault.AfterCommit(
                fixture.ConnectionString(ConnectDatabase.TenantA), async () => (await RowAsync(kept)).Subject is not null);
            await using ServiceProvider instance = Faulted(fault);
            using MetricCollector<long> probes = Probes(instance);

            // The action committed, and what it would have answered went with the connection.
            _ = await Assert.ThrowsAsync<CommittedResultLostException>(() => InviteAsRequestAsync(admin, instance, Token, other, kept));

            Assert.Equal(1, fault.Attempts);
            Assert.Equal([DataMetrics.ProbeCommitted], Outcomes(probes));
            _ = Assert.Single(_identity.Invites);
            int[] recorded = deleted ? [kept] : [other, kept];
            foreach (int id in recorded)
            {
                await AssertRecordedOnceAsync(id);
            }

            Assert.Equal(recorded.Length, (await WelcomesAsync(other, kept)).Count);
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public async Task A_lost_write_back_stays_unknown_and_never_runs_again_when_every_user_it_emails_is_gone(bool committed)
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int gone = await SeedNewAsync("Gone");
            int refused = await SeedNewAsync("Refused");
            AnswerEveryone(refused, whileAnswering: () => DeleteAsync(gone));
            string database = fixture.ConnectionString(ConnectDatabase.TenantA);
            await using PersistFault fault = committed
                ? PersistFault.AfterCommit(database, async () => (await RowAsync(refused)).LastInviteError is not null)
                : await PersistFault.BeforeCommitAsync(database);
            await using ServiceProvider instance = Faulted(fault);
            using MetricCollector<long> probes = Probes(instance);

            // No email shows whether the server committed, whichever it did.
            DependencyUnavailableException unknown = await Assert.ThrowsAsync<DependencyUnavailableException>(
                () => InviteAsRequestAsync(admin, instance, Token, gone, refused));

            Assert.Equal(("database", true), (unknown.Dependency, unknown.IsCommitUnknown));
            Assert.Equal(1, fault.Attempts);
            Assert.Equal([DataMetrics.ProbeUnknown], Outcomes(probes));
            Assert.Equal(committed ? Refusal : null, (await RowAsync(refused)).LastInviteError);
        }

        [Fact]
        public async Task A_re_run_that_can_no_longer_tell_whether_the_first_attempt_committed_late_writes_nothing()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int gone = await SeedNewAsync("Gone");
            int refused = await SeedNewAsync("Refused");
            AnswerEveryone(refused);
            string database = fixture.ConnectionString(ConnectDatabase.TenantA);
            await using PersistFault fault = await PersistFault.BeforeCommitAsync(database);
            await using ServiceProvider instance = Faulted(fault);
            using MetricCollector<long> probes = Probes(instance);

            // --- After the verdict the only user with an email is deleted, and the first attempt then
            // commits after all: without that email, so nothing the re-run writes would collide with it ---
            using MeterListener late = PersistFault.OnNotCommitted(instance.GetRequiredService<IMeterFactory>(), () =>
            {
                using SqlConnection side = new(database);
                side.Open();
                using SqlCommand commit = new(
                    Invariant($"DELETE FROM [core].[Users] WHERE [Id] = {gone}; UPDATE [core].[Users] SET [LastInviteError] = N'first attempt' WHERE [Id] = {refused};"), side);
                _ = commit.ExecuteNonQuery();
            });

            DependencyUnavailableException unknown = await Assert.ThrowsAsync<DependencyUnavailableException>(
                () => InviteAsRequestAsync(admin, instance, Token, gone, refused));

            Assert.Equal(("database", true), (unknown.Dependency, unknown.IsCommitUnknown));
            Assert.Equal([DataMetrics.ProbeNotCommitted, DataMetrics.ProbeUnknown], Outcomes(probes));
            Assert.Equal("first attempt", (await RowAsync(refused)).LastInviteError);
        }

        /// <summary>Scripts the identity server to invite everyone but one user.</summary>
        /// <param name="refused">The user it refuses; null for none.</param>
        /// <param name="whileAnswering">What another writer does before it answers; nothing when null.</param>
        private void AnswerEveryone(int? refused = null, Func<Task>? whileAnswering = null)
        {
            _identity.OnInvite = async (invitations, _) =>
            {
                await (whileAnswering?.Invoke() ?? Task.CompletedTask);
                return [.. invitations.Select(invitation => refused is int id && invitation.Email == Email(id)
                    ? new IdentityInvitationResult(invitation.Email, null, null, Refusal)
                    : new IdentityInvitationResult(invitation.Email, ScriptedIdentityClient.SubjectOf(invitation.Email), InviteStatus.Invited, null))];
            };
        }

        /// <summary>An instance whose first persist of the users loses its connection.</summary>
        /// <param name="fault">The fault.</param>
        /// <returns>The instance.</returns>
        private ServiceProvider Faulted(PersistFault fault)
        {
            return fixture.CreateInstance(configure: services =>
            {
                Scripted(services);
                fault.AddTo(services);
            });
        }

        /// <summary>Collects an instance's commit probes.</summary>
        /// <param name="instance">The instance.</param>
        /// <returns>The collector.</returns>
        private static MetricCollector<long> Probes(ServiceProvider instance)
        {
            return new MetricCollector<long>(instance.GetRequiredService<IMeterFactory>(), DataTelemetryNames.MeterName, DataTelemetryNames.CommitProbes);
        }

        /// <summary>The verdicts of the commit probes collected.</summary>
        /// <param name="probes">The collector.</param>
        /// <returns>The verdicts, in order.</returns>
        private static IEnumerable<string> Outcomes(MetricCollector<long> probes)
        {
            return probes.GetMeasurementSnapshot().Select(static probe => (string)probe.Tags[DataTelemetryNames.OutcomeTag]!);
        }

        /// <summary>Deletes a user as another writer does.</summary>
        /// <param name="id">The user.</param>
        /// <returns>A task that completes when the delete committed.</returns>
        private Task DeleteAsync(int id)
        {
            return fixture.ExecuteAsync(ConnectDatabase.TenantA, Invariant($"DELETE FROM [core].[Users] WHERE [Id] = {id};"));
        }

        /// <summary>Checks that an invited user is linked, with one notice and one email whose sending job waits.</summary>
        /// <param name="id">The user.</param>
        /// <returns>A task that completes when the checks passed.</returns>
        private async Task AssertRecordedOnceAsync(int id)
        {
            UserRow row = await RowAsync(id);
            Assert.Equal((ScriptedIdentityClient.SubjectOf(Email(id)), "Invited"), (row.Subject, row.State));
            _ = Assert.Single(await NoticesAsync(id));
            Assert.Equal("Pending", Assert.Single(await WelcomesAsync(id))["JobStatus"]);
        }
    }
}
