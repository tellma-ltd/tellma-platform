// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Diagnostics.Metrics.Testing;
using Microsoft.Extensions.Logging;
using System.Collections.Concurrent;
using System.Diagnostics.Metrics;
using System.Globalization;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Email;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Identity;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Crud.Validation;
using Tellma.Core.Data;
using Tellma.Core.Data.Ids;
using Tellma.Core.IntegrationTests.Access;
using Tellma.Testing.Support.Identity;
using Tellma.Testing.Support.Logging;

namespace Tellma.Core.IntegrationTests.Users
{
    /// <summary>
    ///     The users' identity actions against a real tenant database and a scripted identity server:
    ///     the invite's write-back and its transitions, the invitation status under the caller's read
    ///     decision, service credentials issued, rotated and revoked, refused when the account changed
    ///     while its client was created or deleted when a deactivation overtakes them, users deleted or
    ///     deactivated while the identity server answers their invitation, an account another user
    ///     holds, an invite whose request is cancelled around the answer or whose write-back loses its
    ///     connection, an invite answered in part, a recomposed persist that calls the identity server once,
    ///     the welcome emails and the added users' notices committed with the invite's write-back, an unconfirmed warning that calls it never, the round-trip budgets of
    ///     the users' writes, no transaction open while the identity server is called, and a user delete
    ///     that takes the rows its keys cascade to.
    /// </summary>
    /// <param name="fixture">The two tenant databases and their composition.</param>
    [Trait("Category", "Integration")]
    public sealed partial class UserIdentityActionTests(ConnectDatabase fixture) : IClassFixture<ConnectDatabase>, IAsyncLifetime
    {
        /// <summary>The scripted identity server the instance calls.</summary>
        private readonly ScriptedIdentityClient _identity = new();

        /// <summary>The membership hints the instance records.</summary>
        private readonly RecordingDirectory _memberships = new();

        /// <summary>The instance over the fixture's databases, with the scripted identity server; set by the initialisation.</summary>
        private ServiceProvider? _instance;

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        /// <summary>The instance.</summary>
        private ServiceProvider Instance => _instance ?? throw new InvalidOperationException("The instance is not composed yet.");

        /// <inheritdoc />
        public ValueTask InitializeAsync()
        {
            _instance = fixture.CreateInstance(configure: Scripted);
            return ValueTask.CompletedTask;
        }

        /// <inheritdoc />
        public ValueTask DisposeAsync()
        {
            return _instance?.DisposeAsync() ?? ValueTask.CompletedTask;
        }

        // --- The invite's write-back ---

        [Fact]
        public async Task An_invite_links_and_stamps_each_answered_user_and_moves_only_their_preferences_tags()
        {
            (int ann, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            int bob = await SeedNewAsync("Bob", lastError: "account_disabled");
            int cal = await SeedNewAsync("Cal");
            (Guid? Permissions, Guid? Preferences) annTags = await fixture.UserTagsAsync(ann);
            (Guid? Permissions, Guid? Preferences) calTags = await fixture.UserTagsAsync(cal);
            Guid? adaPreferences = (await fixture.UserTagsAsync(ada)).Preferences;
            DateTimeOffset before = DateTimeOffset.UtcNow.AddSeconds(-1);

            IReadOnlyList<InviteResult> results = await InviteAsync(admin, ada, bob);

            Assert.Equal([new InviteResult(ada, InviteStatus.Invited, null), new InviteResult(bob, InviteStatus.Invited, null)], results);
            UserRow adaRow = await RowAsync(ada);
            UserRow bobRow = await RowAsync(bob);
            Assert.Equal((ScriptedIdentityClient.SubjectOf(Email(ada)), "Invited", "Invited"), (adaRow.Subject, adaRow.State, adaRow.InviteStatus));
            Assert.Null(adaRow.LastInviteError);

            // A later success clears the last error.
            Assert.Null(bobRow.LastInviteError);
            Assert.True(adaRow.InvitedAt >= before);
            Assert.True(adaRow.ModifiedAt >= before);
            Assert.Equal(ann, adaRow.ModifiedById);
            Assert.NotEqual(adaPreferences, (await fixture.UserTagsAsync(ada)).Preferences);
            Assert.Equal(calTags, await fixture.UserTagsAsync(cal));
            Assert.Equal(annTags, await fixture.UserTagsAsync(ann));
            Assert.Equal([(ConnectDatabase.TenantA, ScriptedIdentityClient.SubjectOf(Email(ada))), (ConnectDatabase.TenantA, ScriptedIdentityClient.SubjectOf(Email(bob)))], _memberships.Hints());

            // The invitations carried the tenant's link and looked nobody up only.
            Assert.All(Assert.Single(_identity.Invites), static invitation => Assert.False(invitation.ExistingOnly));
        }

        [Fact]
        public async Task A_refused_re_invite_keeps_the_link_the_invitation_and_the_status_and_records_the_error()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            _ = await InviteAsync(admin, ada);
            UserRow invited = await RowAsync(ada);
            _identity.OnInvite = static (invitations, _) => Task.FromResult<IReadOnlyList<IdentityInvitationResult>>(
                [new(invitations[0].Email, null, null, "account_disabled")]);

            IReadOnlyList<InviteResult> results = await InviteAsync(admin, ada);

            Assert.Equal([new InviteResult(ada, null, "account_disabled")], results);
            UserRow refused = await RowAsync(ada);
            Assert.Equal((invited.Subject, invited.InvitedAt, invited.InviteStatus, "Invited"), (refused.Subject, refused.InvitedAt, refused.InviteStatus, refused.State));
            Assert.Equal("account_disabled", refused.LastInviteError);
        }

        [Fact]
        public async Task An_address_now_another_account_s_leaves_the_row_untouched_and_answers_a_mismatch()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            _ = await InviteAsync(admin, ada);
            UserRow invited = await RowAsync(ada);
            _identity.OnInvite = static (invitations, _) => Task.FromResult<IReadOnlyList<IdentityInvitationResult>>(
                [new(invitations[0].Email, "sub-someone-else", InviteStatus.Active, null)]);

            IReadOnlyList<InviteResult> results = await InviteAsync(admin, ada);

            Assert.Equal([new InviteResult(ada, null, AccessCodes.SubjectMismatch)], results);
            Assert.Equal(invited, await RowAsync(ada));
        }

        [Fact]
        public async Task An_account_another_user_holds_fails_its_own_user_and_the_others_commit()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            int twin = await SeedNewAsync("Twin");
            int cal = await SeedNewAsync("Cal");
            _ = await InviteAsync(admin, ada);
            UserRow held = await RowAsync(ada);
            UserRow untouched = await RowAsync(twin);
            _identity.OnInvite = (invitations, _) => Task.FromResult<IReadOnlyList<IdentityInvitationResult>>(
                [.. invitations.Select(invitation => new IdentityInvitationResult(
                    invitation.Email, invitation.Email == Email(twin) ? held.Subject : ScriptedIdentityClient.SubjectOf(invitation.Email), InviteStatus.Active, null))]);

            // Ada's own row already holds the account, which is no collision of hers.
            IReadOnlyList<InviteResult> results = await InviteAsync(admin, twin, cal);
            IReadOnlyList<InviteResult> again = await InviteAsync(admin, ada);

            Assert.Equal([new InviteResult(twin, null, ValidationCodes.Unique), new InviteResult(cal, InviteStatus.Active, null)], results);
            Assert.Equal([new InviteResult(ada, InviteStatus.Active, null)], again);
            Assert.Equal(untouched, await RowAsync(twin));
            Assert.Equal(ScriptedIdentityClient.SubjectOf(Email(cal)), (await RowAsync(cal)).Subject);
            Assert.Equal(held.Subject, (await RowAsync(ada)).Subject);
        }

        [Fact]
        public async Task Users_answered_one_account_are_all_left_unlinked_with_no_notice_or_email_and_the_others_commit()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            int twin = await SeedNewAsync("Twin");
            int cal = await SeedNewAsync("Cal");
            string shared = $"sub-shared-{Guid.NewGuid():N}";
            _identity.OnInvite = (invitations, _) => Task.FromResult<IReadOnlyList<IdentityInvitationResult>>(
                [.. invitations.Select(invitation => new IdentityInvitationResult(
                    invitation.Email, invitation.Email == Email(cal) ? ScriptedIdentityClient.SubjectOf(invitation.Email) : shared, InviteStatus.Invited, null))]);

            IReadOnlyList<InviteResult> results = await InviteAsync(admin, ada, twin, cal);

            Assert.Equal(
                [new InviteResult(ada, null, ValidationCodes.Unique), new InviteResult(twin, null, ValidationCodes.Unique), new InviteResult(cal, InviteStatus.Invited, null)],
                results);
            Assert.Equal([(ConnectDatabase.TenantA, ScriptedIdentityClient.SubjectOf(Email(cal)))], _memberships.Hints());
            foreach (int id in new[] { ada, twin })
            {
                Assert.Null((await RowAsync(id)).Subject);
                Assert.Empty(await NoticesAsync(id));
                Assert.Empty(await WelcomesAsync(id));
            }

            _ = Assert.Single(await NoticesAsync(cal));
            _ = Assert.Single(await WelcomesAsync(cal));
        }

        [Fact]
        public async Task An_account_a_concurrent_write_takes_under_the_statement_still_refuses_the_whole_invite()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            int rival = await SeedNewAsync("Rival");
            string contested = $"sub-contested-{Guid.NewGuid():N}";
            await using SqlConnection other = new(fixture.ConnectionString(ConnectDatabase.TenantA));
            await other.OpenAsync(Token);
            await using var writing = (SqlTransaction)await other.BeginTransactionAsync(Token);
            _identity.OnInvite = async (invitations, cancellation) =>
            {
                // The rival row holds the account in an open transaction: the check reads the row's
                // committed version, and the index's insert waits for that transaction.
                await using SqlCommand take = new("UPDATE [core].[Users] SET [Subject] = @subject, [InvitedAt] = SYSUTCDATETIME(), [InviteStatus] = 'Active' WHERE [Id] = @id;", other, writing);
                _ = take.Parameters.AddWithValue("@subject", contested);
                _ = take.Parameters.AddWithValue("@id", rival);
                _ = await take.ExecuteNonQueryAsync(cancellation);
                return [new IdentityInvitationResult(invitations[0].Email, contested, InviteStatus.Active, null)];
            };

            Task<IReadOnlyList<InviteResult>> inviting = InviteAsync(admin, ada);
            await UntilBlockedByAsync(other, inviting);
            await writing.CommitAsync(Token);
            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => inviting);

            // An action carries no payload row, so the duplicate is reported on the whole payload, naming the property.
            ValidationError error = Assert.Single(refused.Errors);
            Assert.Equal((ValidationPath.Root, ValidationCodes.Unique), (error.Path, error.Code));
            Assert.Equal(nameof(User.Subject), error.Arguments["property"]);
            Assert.Null((await RowAsync(ada)).Subject);
        }

        [Fact]
        public async Task An_account_its_holder_gives_up_while_the_write_back_waits_is_still_refused_to_the_user_it_left_unlinked()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int holder = await SeedNewAsync("Holder");
            int bob = await SeedNewAsync("Bob");
            int cal = await SeedNewAsync("Cal");
            _ = await InviteAsync(admin, holder);
            string held = (await RowAsync(holder)).Subject!;
            _memberships.Clear();
            await using SqlConnection other = new(fixture.ConnectionString(ConnectDatabase.TenantA));
            await other.OpenAsync(Token);
            await using var locking = (SqlTransaction)await other.BeginTransactionAsync(Token);
            _identity.OnInvite = async (invitations, cancellation) =>
            {
                // The update sees the holder when it starts, then waits for Cal's row.
                await using SqlCommand hold = new(Invariant($"UPDATE [core].[Users] SET [Name1] = [Name1] WHERE [Id] = {cal};"), other, locking);
                _ = await hold.ExecuteNonQueryAsync(cancellation);
                return [.. invitations.Select(invitation => new IdentityInvitationResult(
                    invitation.Email, invitation.Email == Email(bob) ? held : ScriptedIdentityClient.SubjectOf(invitation.Email), InviteStatus.Active, null))];
            };

            Task<IReadOnlyList<InviteResult>> inviting = InviteAsync(admin, bob, cal);
            await UntilBlockedByAsync(other, inviting);

            await fixture.ExecuteAsync(ConnectDatabase.TenantA, Invariant($"UPDATE [core].[Users] SET [Subject] = N'{held}-moved' WHERE [Id] = {holder};"));
            await locking.CommitAsync(Token);

            // By the time the statement reads what it wrote, nobody holds the account: Bob does not either.
            Assert.Equal([new InviteResult(bob, null, ValidationCodes.Unique), new InviteResult(cal, InviteStatus.Active, null)], await inviting);
            Assert.Null((await RowAsync(bob)).Subject);
            Assert.Equal([(ConnectDatabase.TenantA, ScriptedIdentityClient.SubjectOf(Email(cal)))], _memberships.Hints());
        }

        // --- A user another writer deletes or deactivates while the identity server answers ---

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public async Task A_user_deleted_while_the_identity_server_answers_is_an_error_of_its_own_and_loses_nobody_else_s_write_back(bool beside)
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int gone = await SeedNewAsync("Gone");
            int kept = await SeedNewAsync("Kept");
            await WarmAsync(admin);
            await WarmInviteAsync(admin);
            _identity.OnInvite = async (invitations, _) =>
            {
                // The delete commits after the targets were loaded and before the write-back is sent.
                await fixture.ExecuteAsync(ConnectDatabase.TenantA, Invariant($"DELETE FROM [core].[Users] WHERE [Id] = {gone};"));
                return [.. invitations.Select(static invitation => new IdentityInvitationResult(invitation.Email, ScriptedIdentityClient.SubjectOf(invitation.Email), InviteStatus.Invited, null))];
            };
            using MetricCollector<long> enqueued = new(Instance.GetRequiredService<IMeterFactory>(), OutboxTelemetryNames.MeterName, OutboxTelemetryNames.Enqueued);

            int[] ids = beside ? [gone, kept] : [gone];
            await using AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(admin, Instance);
            DataAccessScope access = scope.ServiceProvider.GetRequiredService<DataAccessScope>();
            int start = access.RoundTrips;
            IReadOnlyList<InviteResult> results = await scope.Users().ExecuteActionAsync<IReadOnlyList<InviteResult>>("invite", ids, null, new ActionOptions(), Token);

            Assert.Equal(2, access.RoundTrips - start);
            InviteResult missing = new(gone, null, ValidationCodes.EntityNotFound);
            Assert.Equal(beside ? [missing, new InviteResult(kept, InviteStatus.Invited, null)] : [missing], results);

            // --- The missing user has no hint, notice, email or sending job ---
            Assert.DoesNotContain(_memberships.Hints(), hint => hint.Subject == ScriptedIdentityClient.SubjectOf(Email(gone)));
            Assert.Empty(await NoticesAsync(gone));
            Assert.Equal(0, await fixture.ScalarAsync<int>(ConnectDatabase.TenantA, Invariant($"SELECT COUNT(*) FROM [core].[OutgoingEmails] WHERE [RegardingId] = {gone};")));
            Assert.Equal(0, await fixture.ScalarAsync<int>(
                ConnectDatabase.TenantA,
                "SELECT COUNT(*) FROM [core].[Jobs] AS j WHERE j.[HandlerKey] = 'core.outgoing-email' AND NOT EXISTS (SELECT 1 FROM [core].[OutgoingEmails] AS e WHERE e.[JobId] = j.[Id]);"));
            Assert.Equal(beside ? 1 : 0, enqueued.GetMeasurementSnapshot().Sum(static measurement => measurement.Value));

            // --- The other user has everything ---
            if (beside)
            {
                UserRow row = await RowAsync(kept);
                Assert.Equal((ScriptedIdentityClient.SubjectOf(Email(kept)), "Invited"), (row.Subject, row.State));
                Assert.Equal([(ConnectDatabase.TenantA, ScriptedIdentityClient.SubjectOf(Email(kept)))], _memberships.Hints());
                _ = Assert.Single(await NoticesAsync(kept));
                Assert.Equal("Pending", Assert.Single(await WelcomesAsync(kept))["JobStatus"]);
            }
        }

        [Fact]
        public async Task A_user_deactivated_while_the_identity_server_answers_is_hinted_inactive_and_stays_inactive()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            _identity.OnInvite = async (invitations, _) =>
            {
                await fixture.ExecuteAsync(ConnectDatabase.TenantA, Invariant($"UPDATE [core].[Users] SET [IsActive] = 0 WHERE [Id] = {ada};"));
                return [new IdentityInvitationResult(invitations[0].Email, ScriptedIdentityClient.SubjectOf(invitations[0].Email), InviteStatus.Invited, null)];
            };

            IReadOnlyList<InviteResult> results = await InviteAsync(admin, ada);

            Assert.Equal([new InviteResult(ada, InviteStatus.Invited, null)], results);
            Assert.Equal([(ConnectDatabase.TenantA, ScriptedIdentityClient.SubjectOf(Email(ada)), false)], _memberships.Records());
            Assert.False(await fixture.ScalarAsync<bool>(ConnectDatabase.TenantA, Invariant($"SELECT [IsActive] FROM [core].[Users] WHERE [Id] = {ada};")));
        }

        [Fact]
        public async Task A_caller_deactivated_while_the_identity_server_answers_is_refused_the_write_back_and_the_log_tells_how_many_were_answered()
        {
            (int caller, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            int bob = await SeedNewAsync("Bob");
            StateCapturingLoggerProvider logs = new();
            await using ServiceProvider instance = fixture.CreateInstance(configure: services => Scripted(services.AddSingleton<ILoggerProvider>(logs)));
            _identity.OnInvite = async (invitations, _) =>
            {
                await fixture.ExecuteAsync(ConnectDatabase.TenantA, Invariant($"UPDATE [core].[Users] SET [IsActive] = 0 WHERE [Id] = {caller};"));
                return [.. invitations.Select(static invitation => new IdentityInvitationResult(invitation.Email, ScriptedIdentityClient.SubjectOf(invitation.Email), InviteStatus.Invited, null))];
            };

            // The rounds before the call verified the caller; the write-back verifies them again.
            _ = await Assert.ThrowsAsync<TenantNotFoundException>(() => InviteAsRequestAsync(admin, instance, Token, ada, bob));

            Assert.Null((await RowAsync(ada)).Subject);
            Assert.Null((await RowAsync(bob)).Subject);
            Assert.Empty(_memberships.Records());

            // --- Both may have been sent an invitation that no row records, so support is told ---
            CapturedLogEntry warning = Assert.Single(logs.Entries, static entry => entry.EventId.Name == "UsersInviteNotRecorded");
            Assert.Equal(LogLevel.Warning, warning.Level);
            Assert.Contains("2 user(s)", warning.Message, StringComparison.Ordinal);
        }

        [Fact]
        public async Task An_invite_refuses_a_service_account_and_a_joined_user_before_calling_the_identity_server()
        {
            (int ann, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int robot = await SeedServiceAsync();

            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => InviteAsync(admin, robot, ann));

            Assert.Equal([AccessCodes.NotIndividual, AccessCodes.AlreadyJoined], refused.Codes());
            Assert.Empty(_identity.Invites);
        }

        [Fact]
        public async Task An_invite_takes_two_round_trips_and_holds_no_transaction_while_the_identity_server_answers()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            int bob = await SeedNewAsync("Bob");
            await WarmAsync(admin);
            await WarmInviteAsync(admin);
            ConcurrentQueue<int> open = new();
            _identity.OnInvite = async (invitations, cancellationToken) =>
            {
                open.Enqueue(await OpenTransactionsAsync(cancellationToken));
                return [.. invitations.Select(static invitation => new IdentityInvitationResult(invitation.Email, ScriptedIdentityClient.SubjectOf(invitation.Email), InviteStatus.Invited, null))];
            };

            await using AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(admin, Instance);
            DataAccessScope access = scope.ServiceProvider.GetRequiredService<DataAccessScope>();
            int start = access.RoundTrips;
            _ = await scope.Users().ExecuteActionAsync<IReadOnlyList<InviteResult>>("invite", [ada, bob], null, new ActionOptions(), Token);

            Assert.Equal(2, access.RoundTrips - start);
            Assert.Equal([0], open);
        }

        [Fact]
        public async Task A_persist_recomposed_after_the_identity_server_answered_calls_it_once_and_commits_once()
        {
            (int ann, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            await WarmAsync(admin);
            await WarmInviteAsync(admin);

            // The welcome's ids come from a warm buffer, so its group was enlisted before the
            // persist's first send and replays on the re-entry.
            int trips = await RecomposedInviteAsync(ann, admin, ada);

            Assert.Equal(3, trips);
        }

        [Fact]
        public async Task A_persist_recomposed_with_a_cold_id_buffer_calls_the_identity_server_once_and_commits_once()
        {
            (int ann, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            await WarmAsync(admin);
            await WarmInviteAsync(admin);

            // The welcome's ids then ride a round of their own after the identity server answered.
            Instance.GetRequiredService<IdAllocator>().ForgetTenant(ConnectDatabase.TenantA);
            _ = await RecomposedInviteAsync(ann, admin, ada);
        }

        // --- A request cancelled around the identity server's answer ---

        [Fact]
        public async Task A_request_cancelled_once_the_identity_server_answered_still_records_the_invite_its_notice_and_its_email()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            using CancellationTokenSource request = new();
            _identity.OnInvite = async (invitations, _) =>
            {
                await request.CancelAsync();
                return [new IdentityInvitationResult(invitations[0].Email, ScriptedIdentityClient.SubjectOf(invitations[0].Email), InviteStatus.Invited, null)];
            };

            IReadOnlyList<InviteResult> results = await InviteAsRequestAsync(admin, Instance, request.Token, ada);

            Assert.Equal([new InviteResult(ada, InviteStatus.Invited, null)], results);
            UserRow row = await RowAsync(ada);
            Assert.Equal((ScriptedIdentityClient.SubjectOf(Email(ada)), "Invited"), (row.Subject, row.State));
            Assert.Equal([(ConnectDatabase.TenantA, ScriptedIdentityClient.SubjectOf(Email(ada)), true)], _memberships.Records());
            _ = Assert.Single(await NoticesAsync(ada));
            Assert.Equal("Pending", Assert.Single(await WelcomesAsync(ada))["JobStatus"]);
        }

        [Fact]
        public async Task A_request_cancelled_while_the_identity_server_works_records_the_part_it_answered_and_raises_the_rest()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            int bob = await SeedNewAsync("Bob");
            using CancellationTokenSource request = new();
            _identity.OnInvite = async (invitations, cancellationToken) =>
            {
                // The first chunk completed when the caller went away: the client answers it alone.
                await request.CancelAsync();
                Assert.True(cancellationToken.IsCancellationRequested);
                return [new IdentityInvitationResult(invitations[0].Email, ScriptedIdentityClient.SubjectOf(invitations[0].Email), InviteStatus.Invited, null)];
            };

            PartialFailureException partial = await Assert.ThrowsAsync<PartialFailureException>(() => InviteAsRequestAsync(admin, Instance, request.Token, ada, bob));

            Assert.Equal([bob.ToString(CultureInfo.InvariantCulture)], partial.Failed);
            Assert.Equal(ScriptedIdentityClient.SubjectOf(Email(ada)), (await RowAsync(ada)).Subject);
            Assert.Null((await RowAsync(bob)).Subject);
            Assert.Equal([ada], (await WelcomesAsync(ada, bob)).Select(static email => (int)email["RecipientUserId"]!));
        }

        [Fact]
        public async Task A_request_cancelled_before_the_identity_server_is_called_sends_and_writes_nothing()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            UserRow before = await RowAsync(ada);
            using CancellationTokenSource request = new();
            AfterLoad abandoned = new("invite", request.CancelAsync);
            await using ServiceProvider instance = fixture.CreateInstance(
                configure: services => Scripted(services.AddSingleton(abandoned)),
                compose: static tellma => tellma.AddFeature(new AfterLoadFeature()));

            _ = await Assert.ThrowsAnyAsync<OperationCanceledException>(() => InviteAsRequestAsync(admin, instance, request.Token, ada));

            Assert.Empty(_identity.Invites);
            Assert.Empty(_memberships.Records());
            Assert.Equal(before, await RowAsync(ada));
            Assert.Empty(await WelcomesAsync(ada));
        }

        [Fact]
        public async Task A_persist_recomposed_once_the_request_is_gone_commits_once_too()
        {
            (int ann, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            await WarmAsync(admin);
            await WarmInviteAsync(admin);

            _ = await RecomposedInviteAsync(ann, admin, ada, abandoned: true);
        }

        [Fact]
        public async Task A_write_back_blocked_past_the_servers_limit_ends_as_an_unavailable_database_with_nothing_written()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            UserRow before = await RowAsync(ada);

            // The limit passes while the persist is still being sent again. Without it the attempts
            // would run out some seconds later, which ends the action the same way but logs no expiry.
            StateCapturingLoggerProvider logs = new();
            await using ServiceProvider instance = fixture.CreateInstance(configure: services => Scripted(services
                .AddSingleton<ILoggerProvider>(logs)
                .PostConfigure<DataOptions>(static options =>
                {
                    options.CommandTimeout = TimeSpan.FromSeconds(1);
                    options.WriteBackTimeout = TimeSpan.FromSeconds(3);
                    options.RetryAttempts = 5;
                })));
            await using SqlConnection other = new(fixture.ConnectionString(ConnectDatabase.TenantA));
            await other.OpenAsync(Token);
            await using var holding = (SqlTransaction)await other.BeginTransactionAsync(Token);
            using CancellationTokenSource request = new();
            _identity.OnInvite = async (invitations, cancellationToken) =>
            {
                await using SqlCommand hold = new(Invariant($"UPDATE [core].[Users] SET [Name1] = [Name1] WHERE [Id] = {ada};"), other, holding);
                _ = await hold.ExecuteNonQueryAsync(cancellationToken);
                await request.CancelAsync();
                return [new IdentityInvitationResult(invitations[0].Email, ScriptedIdentityClient.SubjectOf(invitations[0].Email), InviteStatus.Invited, null)];
            };

            DependencyUnavailableException expired = await Assert.ThrowsAsync<DependencyUnavailableException>(
                () => InviteAsRequestAsync(admin, instance, request.Token, ada));
            await holding.RollbackAsync(Token);

            Assert.Equal("database", expired.Dependency);
            _ = Assert.Single(logs.Entries, static entry => entry.EventId.Name == "ActionWriteBackExpired");
            Assert.Equal(before, await RowAsync(ada));
            Assert.Empty(_memberships.Records());
            Assert.Empty(await NoticesAsync(ada));
            Assert.Empty(await WelcomesAsync(ada));
        }

        // --- The added users' notice ---

        [Fact]
        public async Task An_invite_notices_each_added_user_once_naming_the_tenant_and_the_caller_in_every_slot()
        {
            (int ann, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            int bob = await SeedNewAsync("Bob");
            int cal = await SeedNewAsync("Cal");
            int dan = await SeedNewAsync("Dan");
            await fixture.ExecuteAsync(ConnectDatabase.TenantA, Invariant($"UPDATE [core].[Users] SET [Name2] = N'آن', [Name3] = N'Anne' WHERE [Id] = {ann};"));
            await fixture.ExecuteAsync(ConnectDatabase.TenantA, "UPDATE [core].[Settings] SET [Name2] = N'المستأجر ١', [Name3] = N'Mandant 1';");
            try
            {
                // A fresh instance reads the names: its caches hold none yet.
                await Instance.DisposeAsync();
                _instance = fixture.CreateInstance(configure: Scripted);
                InviteStatus?[] statuses = [InviteStatus.Invited, InviteStatus.Reinvited, InviteStatus.Active, null];
                _identity.OnInvite = (invitations, _) => Task.FromResult<IReadOnlyList<IdentityInvitationResult>>(
                    [.. invitations.Select((invitation, index) => statuses[index] is InviteStatus status
                        ? new IdentityInvitationResult(invitation.Email, ScriptedIdentityClient.SubjectOf(invitation.Email), status, null)
                        : new IdentityInvitationResult(invitation.Email, null, null, "account_disabled"))]);

                _ = await InviteAsync(admin, ada, bob, cal, dan);

                // --- One unread notice per user with a status, by the caller, of no target, keyed by its type ---
                IReadOnlyList<NoticeRow> notices = await NoticesAsync(ada, bob, cal, dan);
                Assert.Equal([ada, bob, cal], notices.Select(static notice => notice.UserId));
                Assert.All(notices, notice =>
                {
                    Assert.Equal(("core.user.added", ann, null, null, "core.user.added"), (notice.Type, notice.ActorUserId, notice.TargetResource, notice.TargetId, notice.DedupKey));
                    using var arguments = JsonDocument.Parse(notice.ArgumentsJson!);
                    Assert.Equal(["Tenant 1", "المستأجر ١", "Mandant 1"], arguments.RootElement.GetProperty("tenantName").EnumerateArray().Select(static slot => slot.GetString()));
                    Assert.Equal(["Ann", "آن", "Anne"], arguments.RootElement.GetProperty("actorName").EnumerateArray().Select(static slot => slot.GetString()));
                });

                // --- A re-invite before the user read it adds no second notice ---
                _identity.OnInvite = static (invitations, _) => Task.FromResult<IReadOnlyList<IdentityInvitationResult>>(
                    [.. invitations.Select(static invitation => new IdentityInvitationResult(invitation.Email, ScriptedIdentityClient.SubjectOf(invitation.Email), InviteStatus.Reinvited, null))]);
                _ = await InviteAsync(admin, ada);
                _ = Assert.Single(await NoticesAsync(ada));
            }
            finally
            {
                await fixture.ExecuteAsync(ConnectDatabase.TenantA, "UPDATE [core].[Settings] SET [Name2] = NULL, [Name3] = NULL;");
            }
        }

        // --- The welcome email ---

        [Fact]
        public async Task An_invite_commits_each_added_user_s_welcome_email_and_its_sending_job_with_the_write_back()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            int bob = await SeedNewAsync("Bob");
            int cal = await SeedNewAsync("Cal");
            InviteStatus[] statuses = [InviteStatus.Invited, InviteStatus.Reinvited, InviteStatus.Active];
            _identity.OnInvite = (invitations, _) => Task.FromResult<IReadOnlyList<IdentityInvitationResult>>(
                [.. invitations.Select((invitation, index) => new IdentityInvitationResult(invitation.Email, ScriptedIdentityClient.SubjectOf(invitation.Email), statuses[index], null))]);

            _ = await InviteAsync(admin, ada, bob, cal);

            // --- One pending row per user, to their address, regarding them, from the caller ---
            IReadOnlyList<IReadOnlyDictionary<string, object?>> emails = await WelcomesAsync(ada, bob, cal);
            Assert.Equal([ada, bob, cal], emails.Select(static email => (int)email["RecipientUserId"]!));
            for (int index = 0; index < emails.Count; index++)
            {
                IReadOnlyDictionary<string, object?> email = emails[index];
                int user = (int)email["RecipientUserId"]!;
                Assert.Equal(
                    ("Pending", "Internal", (object?)CoreResources.User, (object?)(long)user),
                    (email["State"], email["Audience"], email["RegardingEntity"], email["RegardingId"]));
                Assert.Contains(Email(user), (string)email["To"]!, StringComparison.Ordinal);
                Assert.StartsWith("You have been added to ", (string)email["Subject"]!, StringComparison.Ordinal);
                Assert.StartsWith("Ann added you to ", (string)email["TextBody"]!, StringComparison.Ordinal);

                // Only the invited and the reinvited are told to set up their sign-in first.
                Assert.Equal(index < 2, ((string)email["TextBody"]!).Contains("sign-in service", StringComparison.Ordinal));
                Assert.Equal(("core.outgoing-email", "Pending"), (email["HandlerKey"], email["JobStatus"]));
            }
        }

        [Fact]
        public async Task A_refused_or_mismatched_user_receives_no_welcome_email()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            int bob = await SeedNewAsync("Bob");
            _identity.OnInvite = static (invitations, _) => Task.FromResult<IReadOnlyList<IdentityInvitationResult>>(
                [
                    new(invitations[0].Email, ScriptedIdentityClient.SubjectOf(invitations[0].Email), InviteStatus.Invited, null),
                    new(invitations[1].Email, null, null, "account_disabled"),
                ]);

            _ = await InviteAsync(admin, ada, bob);

            Assert.Equal([ada], (await WelcomesAsync(ada, bob)).Select(static email => (int)email["RecipientUserId"]!));
        }

        [Fact]
        public async Task An_invite_the_identity_server_answered_in_part_commits_the_prefix_and_raises_the_rest_in_two_round_trips()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            int bob = await SeedNewAsync("Bob");
            await WarmAsync(admin);
            await WarmInviteAsync(admin);
            ConcurrentQueue<int> open = new();
            _identity.OnInvite = async (invitations, cancellationToken) =>
            {
                // The identity server answers the first invitation only, as when it stops part way.
                open.Enqueue(await OpenTransactionsAsync(cancellationToken));
                return [new IdentityInvitationResult(invitations[0].Email, ScriptedIdentityClient.SubjectOf(invitations[0].Email), InviteStatus.Invited, null)];
            };

            await using AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(admin, Instance);
            DataAccessScope access = scope.ServiceProvider.GetRequiredService<DataAccessScope>();
            int start = access.RoundTrips;
            PartialFailureException partial = await Assert.ThrowsAsync<PartialFailureException>(
                () => scope.Users().ExecuteActionAsync<IReadOnlyList<InviteResult>>("invite", [ada, bob], null, new ActionOptions(), Token));

            Assert.Equal(2, access.RoundTrips - start);
            Assert.Equal([0], open);
            Assert.Equal([new InviteResult(ada, InviteStatus.Invited, null)], Assert.IsAssignableFrom<IReadOnlyList<InviteResult>>(partial.Results));
            Assert.Equal([bob.ToString(CultureInfo.InvariantCulture)], partial.Failed);

            // --- The answered prefix committed; the user never attempted is untouched ---
            UserRow invited = await RowAsync(ada);
            Assert.Equal((ScriptedIdentityClient.SubjectOf(Email(ada)), "Invited"), (invited.Subject, invited.State));
            UserRow untouched = await RowAsync(bob);
            Assert.Null(untouched.Subject);
            Assert.Null(untouched.InvitedAt);
            Assert.Equal("New", untouched.State);
            Assert.Equal([(ConnectDatabase.TenantA, ScriptedIdentityClient.SubjectOf(Email(ada)))], _memberships.Hints());

            // --- The answered user's notice and welcome email rode the prefix; the other has neither ---
            _ = Assert.Single(await NoticesAsync(ada));
            _ = Assert.Single(await WelcomesAsync(ada));
            Assert.Empty(await NoticesAsync(bob));
            Assert.Empty(await WelcomesAsync(bob));
        }

        // --- The invitation status ---

        [Fact]
        public async Task The_invitation_status_answers_in_request_order_in_one_round_trip_and_asks_for_the_emailed_only()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            int bob = await SeedNewAsync("Bob");
            int cal = await SeedNewAsync("Cal");
            _ = await InviteAsync(admin, ada);
            _identity.OnInvite = static (invitations, _) => Task.FromResult<IReadOnlyList<IdentityInvitationResult>>(
                [new(invitations[0].Email, ScriptedIdentityClient.SubjectOf(invitations[0].Email), InviteStatus.Active, null)]);
            _ = await InviteAsync(admin, bob);
            await WarmAsync(admin);

            await using AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(admin, Instance);
            DataAccessScope access = scope.ServiceProvider.GetRequiredService<DataAccessScope>();
            int start = access.RoundTrips;
            var statuses = (IReadOnlyList<InvitationStatus>)(await InvokeStatusAsync(scope, cal, bob, ada, 0, ada))!;

            Assert.Equal(1, access.RoundTrips - start);
            Assert.Equal([cal, bob, ada], statuses.Select(static status => status.Id));
            Assert.Equal(UserState.New, statuses[0].State);
            Assert.Null(statuses[0].Delivery);
            Assert.Equal(IdentityDeliveryState.NotFound, statuses[1].Delivery?.State);
            Assert.Equal(IdentityDeliveryState.Sent, statuses[2].Delivery?.State);
            Assert.Equal([ScriptedIdentityClient.SubjectOf(Email(ada))], Assert.Single(_identity.Deliveries));
        }

        [Fact]
        public async Task The_invitation_status_omits_the_users_the_caller_cannot_read_and_asks_nothing_for_them()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            _ = await InviteAsync(admin, ada);

            // A member with no role at all reads their own row and nobody else's.
            (int dee, string member) = await fixture.SeedCallerAsync("Dee");
            await fixture.ExecuteAsync(ConnectDatabase.TenantA, Invariant($"DELETE FROM [core].[RoleMemberships] WHERE [UserId] = {dee};"));

            await using AsyncServiceScope scope = await fixture.ScopeAsync(member, services: Instance);
            var statuses = (IReadOnlyList<InvitationStatus>)(await InvokeStatusAsync(scope, ada, dee))!;

            Assert.Equal([dee], statuses.Select(static status => status.Id));
            Assert.Empty(_identity.Deliveries);
        }

        // --- Service credentials ---

        [Fact]
        public async Task Credentials_link_and_join_the_account_rotation_deletes_the_old_client_and_deactivation_the_current()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int robot = await SeedServiceAsync();
            Guid? preferences = (await fixture.UserTagsAsync(robot)).Preferences;

            CredentialsResult first = await IssueAsync(admin, robot);
            UserRow issued = await RowAsync(robot);
            Assert.Equal((first.ClientId, "Joined"), (issued.Subject, issued.State));
            Assert.NotNull(issued.JoinedAt);
            Assert.NotEqual(preferences, (await fixture.UserTagsAsync(robot)).Preferences);
            Assert.Empty(_identity.Deleted);

            CredentialsResult second = await IssueAsync(admin, robot);
            UserRow rotated = await RowAsync(robot);
            Assert.Equal(second.ClientId, rotated.Subject);
            Assert.Equal(issued.JoinedAt, rotated.JoinedAt);
            Assert.Equal([(ConnectDatabase.TenantA, first.ClientId)], _identity.Deleted);
            Assert.NotEqual(first.ClientSecret, second.ClientSecret);

            await using (AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(admin, Instance))
            {
                _ = await scope.Users().ExecuteActionAsync("deactivate", [robot], null, new ActionOptions(), Token);
            }

            Assert.Equal([(ConnectDatabase.TenantA, first.ClientId), (ConnectDatabase.TenantA, second.ClientId)], _identity.Deleted);
            Assert.Equal((ConnectDatabase.TenantA, second.ClientId, false), _memberships.Records()[^1]);
        }

        [Fact]
        public async Task Credentials_take_two_round_trips_and_refuse_an_individual_before_creating_a_client()
        {
            (int ann, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int robot = await SeedServiceAsync();
            await WarmAsync(admin);

            await using (AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(admin, Instance))
            {
                DataAccessScope access = scope.ServiceProvider.GetRequiredService<DataAccessScope>();
                int start = access.RoundTrips;
                _ = await scope.Users().ExecuteActionAsync<CredentialsResult>("issue-credentials", [robot], null, new ActionOptions(), Token);
                Assert.Equal(2, access.RoundTrips - start);
            }

            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => IssueAsync(admin, ann));
            Assert.Equal([AccessCodes.NotService], refused.Codes());
            Assert.Single(_identity.Created);
        }

        [Fact]
        public async Task Credentials_hold_no_transaction_while_the_client_is_created()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int robot = await SeedServiceAsync();
            ConcurrentQueue<int> open = new();
            _identity.BeforeCreate = async (_, cancellationToken) => open.Enqueue(await OpenTransactionsAsync(cancellationToken));

            _ = await IssueAsync(admin, robot);

            Assert.Equal([0], open);
        }

        [Fact]
        public async Task A_credentials_persist_recomposed_after_the_client_was_created_creates_one_and_records_it_once()
        {
            (int ann, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int robot = await SeedServiceAsync();
            await WarmAsync(admin);

            // The caller's permissions move while the identity server creates the client, so the persist's guard refuses the first send.
            _identity.BeforeCreate = (_, _) => fixture.BumpPermissionsAsync(ann);
            CredentialsResult first;
            await using (AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(admin, Instance))
            {
                DataAccessScope access = scope.ServiceProvider.GetRequiredService<DataAccessScope>();
                int start = access.RoundTrips;
                first = await scope.Users().ExecuteActionAsync<CredentialsResult>("issue-credentials", [robot], null, new ActionOptions(), Token);
                Assert.Equal(3, access.RoundTrips - start);
            }

            Assert.Equal(first.ClientId, Assert.Single(_identity.Created).Account.ClientId);
            Assert.Equal(first.ClientId, (await RowAsync(robot)).Subject);
            Assert.Equal([(ConnectDatabase.TenantA, first.ClientId, true)], _memberships.Records());
            Assert.Empty(_identity.Deleted);

            // --- A recomposed rotation deletes the previous client once, and never the new one ---
            CredentialsResult second = await IssueAsync(admin, robot);

            Assert.Equal(2, _identity.Created.Count);
            Assert.Equal(second.ClientId, (await RowAsync(robot)).Subject);
            Assert.Equal([(ConnectDatabase.TenantA, first.ClientId)], _identity.Deleted);
            Assert.Equal([(ConnectDatabase.TenantA, first.ClientId, true), (ConnectDatabase.TenantA, second.ClientId, true)], _memberships.Records());
        }

        [Fact]
        public async Task Credentials_on_an_account_whose_client_changed_meanwhile_are_refused_and_the_new_client_deleted()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int robot = await SeedServiceAsync();
            CredentialsResult first = await IssueAsync(admin, robot);

            // Another issue links the account to another client while this one's client is created.
            _identity.BeforeCreate = (_, _) => fixture.ExecuteAsync(ConnectDatabase.TenantA, Invariant($"UPDATE [core].[Users] SET [Subject] = N'svc-concurrent' WHERE [Id] = {robot};"));

            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => IssueAsync(admin, robot));

            Assert.Equal([AccessCodes.CredentialsConcurrent], refused.Codes());
            Assert.Equal("svc-concurrent", (await RowAsync(robot)).Subject);
            Assert.Equal([(ConnectDatabase.TenantA, _identity.Created.Last().Account.ClientId)], _identity.Deleted);
            Assert.DoesNotContain(_identity.Deleted, deleted => deleted.ClientId == first.ClientId);
        }

        [Fact]
        public async Task Credentials_on_an_account_deactivated_meanwhile_are_refused_and_the_new_client_deleted()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int robot = await SeedServiceAsync();
            _identity.BeforeCreate = (_, _) => fixture.ExecuteAsync(ConnectDatabase.TenantA, Invariant($"UPDATE [core].[Users] SET [IsActive] = 0 WHERE [Id] = {robot};"));

            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => IssueAsync(admin, robot));

            Assert.Equal([AccessCodes.Inactive], refused.Codes());
            UserRow row = await RowAsync(robot);
            Assert.Null(row.Subject);
            Assert.Null(row.JoinedAt);
            Assert.Equal([(ConnectDatabase.TenantA, Assert.Single(_identity.Created).Account.ClientId)], _identity.Deleted);
            Assert.Empty(_memberships.Records());
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public async Task Credentials_committed_while_a_deactivation_runs_are_deleted_by_it_and_reactivation_needs_new_ones(bool rotation)
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int robot = await SeedServiceAsync();
            if (rotation)
            {
                _ = await IssueAsync(admin, robot);
            }

            // --- The issue commits after the deactivation loaded the account and before it writes ---
            CredentialsResult? overtaken = null;
            AfterLoad overtake = new("deactivate", async () => overtaken = await IssueAsync(admin, robot));
            await using ServiceProvider instance = fixture.CreateInstance(
                configure: services => Scripted(services.AddSingleton(overtake)),
                compose: static tellma => tellma.AddFeature(new AfterLoadFeature()));
            await using (AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(admin, instance))
            {
                _ = await scope.Users().ExecuteActionAsync("deactivate", [robot], null, new ActionOptions(), Token);
            }

            // --- The client the deactivation never loaded is deleted and hinted inactive, last ---
            CredentialsResult issued = Assert.IsType<CredentialsResult>(overtaken);
            Assert.Equal(issued.ClientId, (await RowAsync(robot)).Subject);
            Assert.Equal(_identity.Created.Select(static created => (ConnectDatabase.TenantA, created.Account.ClientId)), _identity.Deleted);
            Assert.Equal((ConnectDatabase.TenantA, issued.ClientId, false), _memberships.Records()[^1]);

            // --- Reactivating brings no client back; only a new issue does ---
            Assert.Equal(2, await ActionRoundTripsAsync(admin, "activate", robot));
            Assert.Equal(_identity.Created.Count, _identity.Deleted.Count);
            CredentialsResult renewed = await IssueAsync(admin, robot);
            Assert.DoesNotContain((ConnectDatabase.TenantA, renewed.ClientId), _identity.Deleted);
            Assert.Equal(renewed.ClientId, (await RowAsync(robot)).Subject);
        }

        // --- A warning the caller did not confirm refuses both identity actions before the identity server is called ---

        [Fact]
        public async Task An_unconfirmed_warning_calls_no_identity_server_and_the_confirmed_resend_invites_once()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            int robot = await SeedServiceAsync();
            UserRow uninvited = await RowAsync(ada);
            await using ServiceProvider warned = fixture.CreateInstance(configure: Scripted, compose: static tellma => tellma.AddFeature(new IdentityWarningFeature()));

            // --- Neither action calls out while the warning stands ---
            await using (AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(admin, warned))
            {
                ConfirmationRequiredException invite = await Assert.ThrowsAsync<ConfirmationRequiredException>(
                    () => scope.Users().ExecuteActionAsync<IReadOnlyList<InviteResult>>("invite", [ada], null, new ActionOptions(), Token));
                Assert.Equal([IdentityWarningFeature.Key], invite.Requests.Select(static request => request.Key));
            }

            await using (AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(admin, warned))
            {
                _ = await Assert.ThrowsAsync<ConfirmationRequiredException>(
                    () => scope.Users().ExecuteActionAsync<CredentialsResult>("issue-credentials", [robot], null, new ActionOptions(), Token));
            }

            Assert.Empty(_identity.Invites);
            Assert.Empty(_identity.Created);
            Assert.Equal(uninvited, await RowAsync(ada));
            Assert.Null((await RowAsync(robot)).Subject);

            // --- The confirmed resend invites once ---
            IReadOnlyList<InviteResult> results;
            await using (AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(admin, warned))
            {
                scope.ServiceProvider.GetRequiredService<Confirmations>().Seed([IdentityWarningFeature.Key]);
                results = await scope.Users().ExecuteActionAsync<IReadOnlyList<InviteResult>>("invite", [ada], null, new ActionOptions(), Token);
            }

            Assert.Equal([new InviteResult(ada, InviteStatus.Invited, null)], results);
            Assert.Single(_identity.Invites);
        }

        // --- The probe the no-open-transaction tests rest on ---

        [Fact]
        public async Task The_open_transaction_probe_sees_another_session_s_open_transaction()
        {
            int ada = await SeedNewAsync("Ada");
            Assert.Equal(0, await OpenTransactionsAsync(Token));

            // A transaction holding a write on another session, as the pipeline's would.
            await using SqlConnection connection = new(fixture.ConnectionString(ConnectDatabase.TenantA));
            await connection.OpenAsync(Token);
            await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(Token);
            await using (SqlCommand command = connection.CreateCommand())
            {
                command.Transaction = transaction;
                command.CommandText = Invariant($"UPDATE [core].[Users] SET [LastInviteError] = N'probe' WHERE [Id] = {ada};");
                Assert.Equal(1, await command.ExecuteNonQueryAsync(Token));
            }

            Assert.Equal(1, await OpenTransactionsAsync(Token));
            await transaction.RollbackAsync(Token);
            Assert.Equal(0, await OpenTransactionsAsync(Token));
        }

        // --- The budgets of the users' other writes ---

        [Fact]
        public async Task An_admin_save_that_changes_a_locale_member_takes_two_round_trips()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            await WarmAsync(admin);

            await using AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(admin, Instance);
            User row = await scope.LoadUserAsync(ada);
            row.PreferredTimeZone = "Asia/Riyadh";
            row.RoleMemberships = null;
            DataAccessScope access = scope.ServiceProvider.GetRequiredService<DataAccessScope>();
            int start = access.RoundTrips;
            _ = await scope.SaveUsersAsync(row);

            Assert.Equal(2, access.RoundTrips - start);
        }

        [Fact]
        public async Task A_deactivation_and_an_activation_take_two_round_trips_each()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            await WarmAsync(admin);

            Assert.Equal(2, await ActionRoundTripsAsync(admin, "deactivate", ada));
            Assert.Equal(2, await ActionRoundTripsAsync(admin, "activate", ada));
        }

        [Fact]
        public async Task A_user_delete_takes_two_round_trips()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            await WarmAsync(admin);

            await using AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(admin, Instance);
            DataAccessScope access = scope.ServiceProvider.GetRequiredService<DataAccessScope>();
            int start = access.RoundTrips;
            _ = await scope.Users().DeleteByIdsAsync([ada], cancellationToken: Token);

            Assert.Equal(2, access.RoundTrips - start);
        }

        [Fact]
        public async Task A_user_s_kind_is_written_once()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");

            // An individual turned into a service account: Individual is the kind's default, which
            // an update reads as "not sent", so the change is tested in this direction.
            await using AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(admin, Instance);
            User row = await scope.LoadUserAsync(ada);
            row.Kind = UserKind.Service;
            row.RoleMemberships = null;

            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => scope.SaveUsersAsync(row));
            Assert.Contains(ValidationCodes.WriteOnce, refused.Codes());
        }

        // --- A delete: the rows the users' keys cascade to leave with them, and the batch declares them ---

        [Fact]
        public async Task A_user_delete_takes_its_stamp_and_preferences_with_it()
        {
            (_, string admin) = await fixture.SeedAdministratorAsync("Ann");
            int ada = await SeedNewAsync("Ada");
            int bob = await SeedNewAsync("Bob");
            await fixture.ExecuteAsync(
                ConnectDatabase.TenantA,
                Invariant(
                    $"""
                    INSERT INTO [core].[UserPreferences] ([UserId], [Key], [Value]) VALUES ({ada}, 'nav.pinned', N'[]'), ({bob}, 'nav.pinned', N'[]');
                    INSERT INTO [core].[NotificationPreferences] ([UserId], [Type], [Channel], [Enabled]) VALUES ({ada}, 'core.test', 'Email', 0), ({bob}, 'core.test', 'Email', 0);
                    """));

            await using (AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(admin, Instance))
            {
                AffectedResult deleted = await scope.Users().DeleteByIdsAsync([ada], cancellationToken: Token);
                Assert.Equal(1, deleted.Count);
            }

            Assert.Equal((0, 0, 0, 0), await DependantsAsync(ada));
            Assert.Equal((1, 1, 1, 1), await DependantsAsync(bob));
        }

        // --- Helpers ---

        /// <summary>Replaces the identity server and the membership directory with the test's scripted ones.</summary>
        /// <param name="services">The instance's services.</param>
        private void Scripted(IServiceCollection services)
        {
            _ = services.Replace(ServiceDescriptor.Singleton<IIdentityServerClient>(_identity));
            _ = services.Replace(ServiceDescriptor.Singleton<ITenantMembershipDirectory>(_memberships));
        }

        /// <summary>Invites users in a stepped-up scope of the caller.</summary>
        /// <param name="subject">The caller.</param>
        /// <param name="ids">The users.</param>
        /// <returns>The results.</returns>
        private async Task<IReadOnlyList<InviteResult>> InviteAsync(string subject, params int[] ids)
        {
            await using AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(subject, Instance);
            return await scope.Users().ExecuteActionAsync<IReadOnlyList<InviteResult>>("invite", ids, null, new ActionOptions(), Token);
        }

        /// <summary>Invites users in a stepped-up scope of the caller that a request's token cancels, as the edge sets one up.</summary>
        /// <param name="subject">The caller.</param>
        /// <param name="instance">The instance.</param>
        /// <param name="request">The request's token.</param>
        /// <param name="ids">The users.</param>
        /// <returns>The results.</returns>
        private async Task<IReadOnlyList<InviteResult>> InviteAsRequestAsync(string subject, ServiceProvider instance, CancellationToken request, params int[] ids)
        {
            await using AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(subject, instance);
            scope.ServiceProvider.GetRequiredService<DataCancellation>().Token = request;
            return await scope.Users().ExecuteActionAsync<IReadOnlyList<InviteResult>>("invite", ids, null, new ActionOptions(), request);
        }

        /// <summary>Issues a service account's credentials in a stepped-up scope of the caller.</summary>
        /// <param name="subject">The caller.</param>
        /// <param name="id">The account.</param>
        /// <returns>The credentials.</returns>
        private async Task<CredentialsResult> IssueAsync(string subject, int id)
        {
            await using AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(subject, Instance);
            return await scope.Users().ExecuteActionAsync<CredentialsResult>("issue-credentials", [id], null, new ActionOptions(), Token);
        }

        /// <summary>Runs a built-in action over one user in a stepped-up scope of the caller and counts its round trips.</summary>
        /// <param name="subject">The caller.</param>
        /// <param name="action">The action.</param>
        /// <param name="id">The user.</param>
        /// <returns>The action's round trips.</returns>
        private async Task<int> ActionRoundTripsAsync(string subject, string action, int id)
        {
            await using AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(subject, Instance);
            DataAccessScope access = scope.ServiceProvider.GetRequiredService<DataAccessScope>();
            int start = access.RoundTrips;
            _ = await scope.Users().ExecuteActionAsync(action, [id], null, new ActionOptions(), Token);
            return access.RoundTrips - start;
        }

        /// <summary>Reads the invitation status through the action invoker.</summary>
        /// <param name="scope">The caller's scope.</param>
        /// <param name="ids">The users asked.</param>
        /// <returns>The answer.</returns>
        private static Task<object?> InvokeStatusAsync(AsyncServiceScope scope, params long[] ids)
        {
            StackDescriptor users = scope.ServiceProvider.GetRequiredService<IStackRegistry>().Find(CoreResources.User)!;
            ApiActionDescriptor status = users.Actions.OfType<ApiActionDescriptor>().Single(static action => action.Name == "invitation-status");
            return scope.ServiceProvider.GetRequiredService<IApiActionInvoker>().InvokeAsync(status, new IdsRequest(ids), Token);
        }

        /// <summary>Reads the users once as the caller, which warms the caller's connection and permissions.</summary>
        /// <param name="subject">The caller.</param>
        /// <returns>A task that completes when the read ran.</returns>
        private async Task WarmAsync(string subject)
        {
            await using AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(subject, Instance);
            _ = await scope.Users().QueryAsync(new QueryRequest { Select = "Id" }, Token);
        }

        /// <summary>
        ///     Invites a user while the caller's permissions move as the identity server answers, so the
        ///     persist's guard refuses the first send, then checks that the re-entry replayed the
        ///     write-back and the welcome email without asking the identity server again.
        /// </summary>
        /// <param name="ann">The caller's user id.</param>
        /// <param name="admin">The caller's subject.</param>
        /// <param name="ada">The user invited.</param>
        /// <param name="abandoned">Whether the request is cancelled as the identity server answers.</param>
        /// <returns>The round trips the invite took.</returns>
        private async Task<int> RecomposedInviteAsync(int ann, string admin, int ada, bool abandoned = false)
        {
            using CancellationTokenSource request = new();
            _identity.OnInvite = async (invitations, _) =>
            {
                await fixture.BumpPermissionsAsync(ann);
                if (abandoned)
                {
                    await request.CancelAsync();
                }

                return [.. invitations.Select(static invitation => new IdentityInvitationResult(invitation.Email, ScriptedIdentityClient.SubjectOf(invitation.Email), InviteStatus.Invited, null))];
            };

            await using AsyncServiceScope scope = await fixture.SteppedUpScopeAsync(admin, Instance);
            DataAccessScope access = scope.ServiceProvider.GetRequiredService<DataAccessScope>();
            scope.ServiceProvider.GetRequiredService<DataCancellation>().Token = request.Token;
            int start = access.RoundTrips;
            IReadOnlyList<InviteResult> results = await scope.Users().ExecuteActionAsync<IReadOnlyList<InviteResult>>("invite", [ada], null, new ActionOptions(), request.Token);
            int trips = access.RoundTrips - start;

            Assert.Equal([new InviteResult(ada, InviteStatus.Invited, null)], results);
            Assert.Single(_identity.Invites);
            UserRow row = await RowAsync(ada);
            Assert.Equal((ScriptedIdentityClient.SubjectOf(Email(ada)), "Invited"), (row.Subject, row.State));
            Assert.Single(_memberships.Hints());

            // The welcome email and the notice rode the persist that committed, once.
            _ = Assert.Single(await WelcomesAsync(ada));
            _ = Assert.Single(await NoticesAsync(ada));
            return trips;
        }

        /// <summary>
        ///     Invites a user of its own once, which warms the id buffers the welcome email's row and
        ///     its sending job draw from, as a budget counts them; then forgets the invitation and the
        ///     hint it recorded.
        /// </summary>
        /// <param name="subject">The caller.</param>
        /// <returns>A task that completes when the invite committed.</returns>
        private async Task WarmInviteAsync(string subject)
        {
            _ = await InviteAsync(subject, await SeedNewAsync("Warm"));
            _identity.Invites.Clear();
            _memberships.Clear();
        }

        /// <summary>Seeds an active individual of the first tenant who has never been invited.</summary>
        /// <param name="name">The user's name.</param>
        /// <param name="lastError">The last invitation's error; null for none.</param>
        /// <returns>The user's id.</returns>
        private async Task<int> SeedNewAsync(string name, string? lastError = null)
        {
            int id = fixture.NextUserId();
            string error = lastError is null ? "NULL" : $"N'{lastError}'";
            await SeedRowAsync(id, "Individual", $"N'{Email(id)}'", name, error);
            return id;
        }

        /// <summary>Seeds an active service account of the first tenant with no client yet.</summary>
        /// <returns>The account's id.</returns>
        private async Task<int> SeedServiceAsync()
        {
            int id = fixture.NextUserId();
            await SeedRowAsync(id, "Service", "NULL", "Robot", "NULL");
            return id;
        }

        /// <summary>Seeds an active, unlinked user row with its stamp.</summary>
        /// <param name="id">The id.</param>
        /// <param name="kind">The kind.</param>
        /// <param name="email">The email as a SQL literal.</param>
        /// <param name="name">The name.</param>
        /// <param name="lastError">The last invitation error as a SQL literal.</param>
        /// <returns>A task that completes when the row is seeded.</returns>
        private Task SeedRowAsync(int id, string kind, string email, string name, string lastError)
        {
            int system = WellKnownIds.SystemUserId;
            return fixture.ExecuteAsync(
                ConnectDatabase.TenantA,
                Invariant(
                    $"""
                    INSERT INTO [core].[Users] ([Id], [Kind], [Email], [Name1], [LastInviteError], [IsActive], [CreatedAt], [CreatedById], [ModifiedAt], [ModifiedById])
                    VALUES ({id}, '{kind}', {email}, N'{name}', {lastError}, 1, SYSDATETIMEOFFSET(), {system}, SYSDATETIMEOFFSET(), {system});
                    INSERT INTO [core].[UserStamps] ([UserId]) VALUES ({id});
                    """));
        }

        /// <summary>A seeded individual's email.</summary>
        /// <param name="id">The user's id.</param>
        /// <returns>The email.</returns>
        private static string Email(int id)
        {
            return Invariant($"user{id}@example.com");
        }

        /// <summary>Reads the members of a user row the identity actions write.</summary>
        /// <param name="id">The user.</param>
        /// <returns>The row.</returns>
        private async Task<UserRow> RowAsync(int id)
        {
            await using SqlConnection connection = new(fixture.ConnectionString(ConnectDatabase.TenantA));
            await connection.OpenAsync(Token);
            await using SqlCommand command = connection.CreateCommand();
            command.CommandText = Invariant(
                $"SELECT [Subject], [State], [InviteStatus], [LastInviteError], [InvitedAt], [JoinedAt], [ModifiedAt], [ModifiedById] FROM [core].[Users] WHERE [Id] = {id};");
            await using SqlDataReader reader = await command.ExecuteReaderAsync(Token);
            Assert.True(await reader.ReadAsync(Token));
            return new UserRow(
                reader.IsDBNull(0) ? null : reader.GetString(0),
                reader.GetString(1),
                reader.IsDBNull(2) ? null : reader.GetString(2),
                reader.IsDBNull(3) ? null : reader.GetString(3),
                reader.IsDBNull(4) ? null : reader.GetDateTimeOffset(4),
                reader.IsDBNull(5) ? null : reader.GetDateTimeOffset(5),
                reader.GetDateTimeOffset(6),
                reader.GetInt32(7));
        }

        /// <summary>The welcome emails of users with their sending jobs' handler and status, by recipient then id.</summary>
        /// <param name="ids">The users.</param>
        /// <returns>The emails' columns.</returns>
        private async Task<IReadOnlyList<IReadOnlyDictionary<string, object?>>> WelcomesAsync(params int[] ids)
        {
            await using SqlConnection connection = new(fixture.ConnectionString(ConnectDatabase.TenantA));
            await connection.OpenAsync(Token);
            await using SqlCommand command = connection.CreateCommand();
            command.CommandText = Invariant(
                $"""
                SELECT e.[RecipientUserId], e.[State], e.[Audience], e.[RegardingEntity], e.[RegardingId], e.[To], e.[Subject], e.[TextBody],
                       j.[HandlerKey], j.[Status] AS [JobStatus]
                FROM [core].[OutgoingEmails] AS e JOIN [core].[Jobs] AS j ON j.[Id] = e.[JobId]
                WHERE e.[RecipientUserId] IN ({string.Join(", ", ids)}) AND e.[RegardingEntity] = N'{CoreResources.User}'
                ORDER BY e.[RecipientUserId], e.[Id];
                """);
            await using SqlDataReader reader = await command.ExecuteReaderAsync(Token);
            List<IReadOnlyDictionary<string, object?>> rows = [];
            while (await reader.ReadAsync(Token))
            {
                Dictionary<string, object?> row = new(StringComparer.Ordinal);
                for (int column = 0; column < reader.FieldCount; column++)
                {
                    row[reader.GetName(column)] = reader.IsDBNull(column) ? null : reader.GetValue(column);
                }

                rows.Add(row);
            }

            return rows;
        }

        /// <summary>The <c>core.user.added</c> notices of users, by recipient then id.</summary>
        /// <param name="ids">The users.</param>
        /// <returns>The notices.</returns>
        private async Task<IReadOnlyList<NoticeRow>> NoticesAsync(params int[] ids)
        {
            await using SqlConnection connection = new(fixture.ConnectionString(ConnectDatabase.TenantA));
            await connection.OpenAsync(Token);
            await using SqlCommand command = connection.CreateCommand();
            command.CommandText = Invariant(
                $"""
                SELECT [UserId], [Type], [ArgumentsJson], [ActorUserId], [TargetResource], [TargetId], [DedupKey]
                FROM [core].[Notifications]
                WHERE [UserId] IN ({string.Join(", ", ids)}) AND [Type] = N'core.user.added'
                ORDER BY [UserId], [Id];
                """);
            await using SqlDataReader reader = await command.ExecuteReaderAsync(Token);
            List<NoticeRow> rows = [];
            while (await reader.ReadAsync(Token))
            {
                rows.Add(new NoticeRow(
                    reader.GetInt32(0),
                    reader.GetString(1),
                    reader.IsDBNull(2) ? null : reader.GetString(2),
                    reader.IsDBNull(3) ? null : reader.GetInt32(3),
                    reader.IsDBNull(4) ? null : reader.GetString(4),
                    reader.IsDBNull(5) ? null : reader.GetInt64(5),
                    reader.IsDBNull(6) ? null : reader.GetString(6)));
            }

            return rows;
        }

        /// <summary>Counts a user's row and the rows that reference it through a cascading key.</summary>
        /// <param name="id">The user.</param>
        /// <returns>The user rows, stamps, preferences and notification preferences.</returns>
        private async Task<(int Users, int Stamps, int Preferences, int NotificationPreferences)> DependantsAsync(int id)
        {
            await using SqlConnection connection = new(fixture.ConnectionString(ConnectDatabase.TenantA));
            await connection.OpenAsync(Token);
            await using SqlCommand command = connection.CreateCommand();
            command.CommandText = Invariant(
                $"""
                SELECT (SELECT COUNT(*) FROM [core].[Users] WHERE [Id] = {id}),
                       (SELECT COUNT(*) FROM [core].[UserStamps] WHERE [UserId] = {id}),
                       (SELECT COUNT(*) FROM [core].[UserPreferences] WHERE [UserId] = {id}),
                       (SELECT COUNT(*) FROM [core].[NotificationPreferences] WHERE [UserId] = {id});
                """);
            await using SqlDataReader reader = await command.ExecuteReaderAsync(Token);
            Assert.True(await reader.ReadAsync(Token));
            return (reader.GetInt32(0), reader.GetInt32(1), reader.GetInt32(2), reader.GetInt32(3));
        }

        /// <summary>The user sessions of the first tenant's database, other than the asking one, with a transaction open; the server's own background tasks are not counted.</summary>
        /// <param name="cancellationToken">Cancels the read.</param>
        /// <returns>The count.</returns>
        private async Task<int> OpenTransactionsAsync(CancellationToken cancellationToken)
        {
            await using SqlConnection connection = new(fixture.ConnectionString(ConnectDatabase.TenantA));
            await connection.OpenAsync(cancellationToken);
            await using SqlCommand command = connection.CreateCommand();
            command.CommandText = "SELECT COUNT(*) FROM sys.dm_exec_sessions WHERE [database_id] = DB_ID() AND [is_user_process] = 1 AND [open_transaction_count] > 0 AND [session_id] <> @@SPID;";
            return (int)await command.ExecuteScalarAsync(cancellationToken);
        }

        /// <summary>Waits until a session waits for a lock that another connection holds.</summary>
        /// <param name="holder">The connection that holds the lock.</param>
        /// <param name="waiter">The work that should wait; when it ends instead, its outcome is raised.</param>
        /// <returns>A task that completes once a session waits.</returns>
        private async Task UntilBlockedByAsync(SqlConnection holder, Task waiter)
        {
            string query = Invariant($"SELECT COUNT(*) FROM sys.dm_exec_requests WHERE [blocking_session_id] = {holder.ServerProcessId};");
            while (await fixture.ScalarAsync<int>(ConnectDatabase.TenantA, query) == 0)
            {
                if (waiter.IsCompleted)
                {
                    await waiter;
                    Assert.Fail("The work ended without waiting for the lock.");
                }

                await Task.Delay(TimeSpan.FromMilliseconds(50), Token);
            }
        }

        /// <summary>Formats with the invariant culture.</summary>
        /// <param name="text">The text.</param>
        /// <returns>The formatted text.</returns>
        private static string Invariant(FormattableString text)
        {
            return text.ToString(CultureInfo.InvariantCulture);
        }

        /// <summary>The members of a notice the invite raises.</summary>
        /// <param name="UserId">The recipient.</param>
        /// <param name="Type">The notification type.</param>
        /// <param name="ArgumentsJson">The stored arguments.</param>
        /// <param name="ActorUserId">Who caused it.</param>
        /// <param name="TargetResource">The resource it points at.</param>
        /// <param name="TargetId">The row it points at.</param>
        /// <param name="DedupKey">The key a duplicate is detected under.</param>
        private sealed record NoticeRow(int UserId, string Type, string? ArgumentsJson, int? ActorUserId, string? TargetResource, long? TargetId, string? DedupKey);

        /// <summary>The members of a user row the identity actions write.</summary>
        /// <param name="Subject">The linked account.</param>
        /// <param name="State">The computed state.</param>
        /// <param name="InviteStatus">The last successful invitation's status.</param>
        /// <param name="LastInviteError">The last invitation's error.</param>
        /// <param name="InvitedAt">When the user was last invited.</param>
        /// <param name="JoinedAt">When the user joined.</param>
        /// <param name="ModifiedAt">The row's stamp.</param>
        /// <param name="ModifiedById">Who stamped it.</param>
        private sealed record UserRow(
            string? Subject, string State, string? InviteStatus, string? LastInviteError, DateTimeOffset? InvitedAt, DateTimeOffset? JoinedAt, DateTimeOffset ModifiedAt, int ModifiedById);

        /// <summary>A membership directory that records every hint and lists nothing.</summary>
        private sealed class RecordingDirectory : ITenantMembershipDirectory
        {
            /// <summary>Every hint, in call order.</summary>
            private readonly ConcurrentQueue<TenantMembershipRecord> _recorded = new();

            /// <summary>The hints recorded, each as its tenant and subject.</summary>
            /// <returns>The hints.</returns>
            public IReadOnlyList<(int TenantId, string Subject)> Hints()
            {
                return [.. _recorded.Select(static record => (record.TenantId, record.Subject))];
            }

            /// <summary>The hints recorded, each as its tenant, subject and activity.</summary>
            /// <returns>The hints.</returns>
            public IReadOnlyList<(int TenantId, string Subject, bool IsActive)> Records()
            {
                return [.. _recorded.Select(static record => (record.TenantId, record.Subject, record.IsActive))];
            }

            /// <summary>Forgets every hint recorded so far.</summary>
            public void Clear()
            {
                _recorded.Clear();
            }

            /// <inheritdoc />
            public Task<IReadOnlyList<TenantMembership>> ListAsync(string subject, CancellationToken cancellationToken = default)
            {
                return Task.FromResult<IReadOnlyList<TenantMembership>>([]);
            }

            /// <inheritdoc />
            public Task RecordAsync(IReadOnlyList<TenantMembershipRecord> records, CancellationToken cancellationToken = default)
            {
                ArgumentNullException.ThrowIfNull(records);
                foreach (TenantMembershipRecord record in records)
                {
                    _recorded.Enqueue(record);
                }

                return Task.CompletedTask;
            }
        }
    }

    /// <summary>A step to run once, between an action's load and its persist, such as a concurrent write that commits there.</summary>
    /// <param name="action">The action's name.</param>
    /// <param name="step">The step.</param>
    internal sealed class AfterLoad(string action, Func<Task> step)
    {
        /// <summary>Whether the step ran.</summary>
        private int _ran;

        /// <summary>Runs the step when the action is the one it waits for, the first time.</summary>
        /// <param name="running">The action running.</param>
        /// <returns>A task that completes when the step did.</returns>
        public Task RunAsync(string running)
        {
            if (running != action || Interlocked.Exchange(ref _ran, 1) != 0)
            {
                return Task.CompletedTask;
            }

            // A flow of its own, as another request's: the action's frame does not reach into it.
            using (ExecutionContext.SuppressFlow())
            {
                return Task.Run(step);
            }
        }
    }

    /// <summary>A feature whose users' validator runs the instance's <see cref="AfterLoad" /> step once an action's targets are loaded.</summary>
    internal sealed class AfterLoadFeature : ITellmaFeature
    {
        /// <inheritdoc />
        public string Name => "test";

        /// <inheritdoc />
        public void Declare(FeatureDeclaration declaration)
        {
        }

        /// <inheritdoc />
        public void Contribute(FeatureContribution contribution)
        {
            ArgumentNullException.ThrowIfNull(contribution);
            _ = contribution.Validator<User, AfterLoadValidator>();
        }
    }

    /// <summary>A users' validator that waits for an action's targets, then runs the instance's step.</summary>
    /// <param name="step">The step.</param>
    internal sealed class AfterLoadValidator(AfterLoad step) : IEntityValidator<User>
    {
        /// <inheritdoc />
        public Task ValidateAsync(SaveContext<User> context)
        {
            return Task.CompletedTask;
        }

        /// <inheritdoc />
        public async Task ValidateActionAsync(string action, ActionContext<User> context)
        {
            ArgumentNullException.ThrowIfNull(context);
            await context.Loader.LoadAsync();
            await step.RunAsync(action);
        }
    }

    /// <summary>A feature whose users' validator raises a warning on both identity actions.</summary>
    internal sealed class IdentityWarningFeature : ITellmaFeature
    {
        /// <summary>The warning's confirmation key.</summary>
        public const string Key = "Test.IdentityChecked";

        /// <inheritdoc />
        public string Name => "test";

        /// <inheritdoc />
        public void Declare(FeatureDeclaration declaration)
        {
        }

        /// <inheritdoc />
        public void Contribute(FeatureContribution contribution)
        {
            ArgumentNullException.ThrowIfNull(contribution);
            _ = contribution.Confirmation(Key).Validator<User, IdentityWarningValidator>();
        }
    }

    /// <summary>A users' validator that asks the caller to confirm every invite and every issue of credentials.</summary>
    internal sealed class IdentityWarningValidator : IEntityValidator<User>
    {
        /// <inheritdoc />
        public Task ValidateAsync(SaveContext<User> context)
        {
            return Task.CompletedTask;
        }

        /// <inheritdoc />
        public Task ValidateActionAsync(string action, ActionContext<User> context)
        {
            ArgumentNullException.ThrowIfNull(context);
            if (action is "invite" or "issue-credentials")
            {
                context.Host.Confirmations.Require(IdentityWarningFeature.Key);
            }

            return Task.CompletedTask;
        }
    }
}
