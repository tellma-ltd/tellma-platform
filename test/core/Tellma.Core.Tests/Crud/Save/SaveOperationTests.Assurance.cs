// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Access;
using Tellma.Core.Data;
using Tellma.Core.Tests.Crud.Query;
using Tellma.Core.Tests.Crud.Scripted;

namespace Tellma.Core.Tests.Crud.Save
{
    /// <summary>
    ///     A save of a stack whose read is sensitive: one that updates a stored row or returns the
    ///     rows it saved asks for the assurance a direct read asks for, before it sends anything; one
    ///     that does neither asks for nothing; and a conflict leaves out its modifier's name for a
    ///     caller below the assurance that reading users asks for.
    /// </summary>
    public sealed partial class SaveOperationTests
    {
        // --- The rows the save reads ---

        [Theory]
        [InlineData(false, true, true)]
        [InlineData(true, false, true)]
        [InlineData(true, true, true)]
        [InlineData(false, false, false)]
        public async Task A_save_of_a_sensitive_read_asks_for_the_step_up_before_any_round_trip_when_it_updates_or_returns_a_row(bool updates, bool returns, bool asks)
        {
            Warm();
            Store(5);
            _readBack.Add(new PsDocument { Id = updates ? 5 : 101, Name1 = "A", Title = "T", ModifiedAt = Committed });
            _ = _sensitiveReads.Add(PipelineSaveModel.Documents);
            _rig.Assurance = null;
            SaveOptions options = new() { ReturnEntities = returns };
            PsDocument document = updates ? Update(5, "A") : New(-1, "A");

            if (asks)
            {
                StepUpRequiredException asked = await Assert.ThrowsAsync<StepUpRequiredException>(() => SaveAsync(options, document));
                Assert.Equal(StepUpBar.DefaultAcr, asked.Acr);
                Assert.Empty(_rig.Script.Batches);
            }
            else
            {
                Assert.Equal([101L], (await SaveAsync(options, document)).Ids);
            }

            // --- A session that already meets the bar saves with no second question ---
            _rig.Assurance = new AuthenticationAssurance(StepUpBar.DefaultAcr, QueryRig.Now, QueryRig.Now);
            Assert.Single((await SaveAsync(options, updates ? Update(5, "B") : New(-1, "B"))).Ids);
        }

        [Fact]
        public async Task A_payload_that_updates_one_row_among_creates_asks_for_the_step_up_and_a_caller_without_the_save_grant_is_forbidden_first()
        {
            Warm();
            Store(5);
            _ = _sensitiveReads.Add(PipelineSaveModel.Documents);
            _rig.Assurance = null;

            _ = await Assert.ThrowsAsync<StepUpRequiredException>(() => SaveAsync(IdsOnly(), New(-1, "A"), Update(5, "B")));

            _rig.Grant([.. Grants(categories: null).Where(static grant => grant.Resource != PipelineSaveModel.Documents)]);
            ForbiddenException denied = await Assert.ThrowsAsync<ForbiddenException>(() => SaveAsync(IdsOnly(), Update(5, "B")));
            Assert.Equal(AccessActions.Save, denied.Action);
            Assert.Empty(_rig.Script.Batches);
        }

        [Fact]
        public async Task A_service_account_cannot_update_the_rows_of_a_sensitive_read_and_the_platforms_own_work_can()
        {
            Store(5);
            _ = _sensitiveReads.Add(PipelineSaveModel.Documents);
            _rig.Assurance = null;

            _rig.Kind = PrincipalKind.ServiceAccount;
            _ = await Assert.ThrowsAsync<IndividualRequiredException>(() => SaveAsync(IdsOnly(), Update(5, "A")));

            _rig.Kind = PrincipalKind.System;
            Assert.Equal([5L], (await SaveAsync(IdsOnly(), Update(5, "A"))).Ids);
        }

        [Fact]
        public async Task A_session_whose_assurance_ages_past_the_bar_while_the_save_commits_still_receives_its_rows()
        {
            // --- The step-up is asked for before the persist alone: a commit is never answered with a prompt ---
            Store(5);
            _readBack.Add(new PsDocument { Id = 5, Name1 = "A", Title = "T", ModifiedAt = Committed });
            _ = _sensitiveReads.Add(PipelineSaveModel.Documents);
            _persistence.Contribute = (_, _) =>
            {
                _rig.Clock.Advance(TimeSpan.FromDays(1));
                return Task.CompletedTask;
            };

            EntitiesResult<PsDocument> saved = await SaveAsync(Update(5, "A"));

            Assert.Equal(5, Assert.Single(saved.Entities).Id);
        }

        // --- The modifier's name ---

        [Theory]
        [InlineData(true, false, "every", null)]
        [InlineData(true, true, "every", "Bea")]
        [InlineData(false, false, "every", "Bea")]
        [InlineData(false, true, "none", null)]
        [InlineData(false, true, "IsActive = true", "Bea")]
        [InlineData(true, false, "IsActive = true", null)]
        [InlineData(false, true, AdmitsNobody, null)]
        public async Task A_conflict_names_its_modifier_only_to_a_caller_who_may_read_that_user_on_either_path(bool sensitive, bool assured, string users, string? named)
        {
            Store(5);
            if (users != "every")
            {
                _rig.Grant([
                    .. Grants(categories: null).Where(static grant => grant.Resource != CoreResources.User),
                    .. users == "none" ? [] : new (string, string, string?)[] { (CoreResources.User, AccessActions.Read, users) },
                ]);
            }

            if (sensitive)
            {
                _ = _sensitiveReads.Add(CoreResources.User);
            }

            _rig.Assurance = assured ? new AuthenticationAssurance(StepUpBar.DefaultAcr, QueryRig.Now, QueryRig.Now) : null;

            // --- Found on round trip 1, whose names a read of their own loads: not sent when it is known whom
            // they are withheld from, and under the caller's filter on users when they have one ---
            bool met = assured || !sensitive;
            bool filtered = met && users is not ("every" or "none");
            PsDocument outdated = Update(5, "A");
            outdated.ModifiedAt = Stamp.AddDays(-1);
            ConcurrencyException early = await Assert.ThrowsAsync<ConcurrencyException>(() => SaveAsync(IdsOnly(), outdated));
            Assert.Equal(new ConcurrencyConflict(5, "2026-11-16T08:30:00.1230000+03:00", Modifier, named, IsMissing: false), Assert.Single(early.Conflicts));
            Assert.Equal(filtered || named is not null ? 2 : 1, _rig.Script.RoundTrips);
            Assert.Equal(filtered ? [$"or(Id = me() | neutral(or({users} | Id = me())))"] : [], Filters());

            // --- Found by the persist, whose failure brings the names: only a filter asks for them again ---
            FailPersist(new ConcurrencyConflictException([new ConflictRow(5, false, Stamp, Modifier, "Bea", null, null)], statementOrdinal: 1));
            ConcurrencyException late = await Assert.ThrowsAsync<ConcurrencyException>(() => SaveAsync(IdsOnly(), Update(5, "A")));
            Assert.Equal(new ConcurrencyConflict(5, "2026-11-16T08:30:00.1230000+03:00", Modifier, named, IsMissing: false), Assert.Single(late.Conflicts));
            Assert.Equal(filtered ? 2 : 0, Filters().Length);

            // The filters of the reads of users sent so far, those of an unfiltered read aside.
            string[] Filters()
            {
                return [.. _rig.Script.Batches.SelectMany(static batch => batch.Of(ScriptedKind.Rows))
                    .Where(static statement => statement.Spec.Root.Name == CoreResources.User && statement.Spec.Filter is not null)
                    .Select(static statement => QueryRig.Render(statement.Spec.Filter))];
            }
        }

        [Theory]
        [InlineData(true)]
        [InlineData(false)]
        public async Task A_grant_on_users_taken_away_before_the_names_are_read_names_nobody_on_either_path(bool early)
        {
            Store(5);
            (string Resource, string Action, string? Filter)[] others = [.. Grants(categories: null).Where(static grant => grant.Resource != CoreResources.User)];
            _rig.Grant([.. others, (CoreResources.User, AccessActions.Read, "IsActive = true")]);

            // --- The first batch that reads users finds the grant gone, so the runner composes another without it ---
            bool taken = false;
            ConcurrencyConflictException moved = new([new ConflictRow(5, false, Stamp, Modifier, "Bea", null, null)], statementOrdinal: 1);
            _ = _rig.Script.OnExecute((batch, _) =>
            {
                if (!taken && (batch.Purpose == BatchPurpose.Persist || early))
                {
                    taken = true;
                    _rig.GrantOnRecompose(others);
                }

                return batch.Purpose == BatchPurpose.Persist ? Task.FromException(moved) : Task.CompletedTask;
            });

            PsDocument update = Update(5, "A");
            if (early)
            {
                update.ModifiedAt = Stamp.AddDays(-1);
            }

            ConcurrencyException conflict = await Assert.ThrowsAsync<ConcurrencyException>(() => SaveAsync(IdsOnly(), update));

            Assert.Equal((Modifier, null), (Assert.Single(conflict.Conflicts).ModifiedById, conflict.Conflicts[0].ModifiedByName));
        }

        [Fact]
        public async Task A_conflict_whose_modifiers_name_cannot_be_read_is_still_the_answer_by_id()
        {
            Store(5);
            _rig.Grant([.. Grants(categories: null).Where(static grant => grant.Resource != CoreResources.User), (CoreResources.User, AccessActions.Read, "IsActive = true")]);
            DataAccessRetryExhaustedException lost = new(new IOException("The connection was lost."), attempts: 3);
            ConcurrencyConflictException moved = new([new ConflictRow(5, false, Stamp, Modifier, "Bea", null, null)], statementOrdinal: 1);
            _ = _rig.Script.OnExecute((batch, _) => batch.Purpose == BatchPurpose.Persist ? Task.FromException(moved)
                : batch.Of(ScriptedKind.Rows).Any(static statement => statement.Spec.Root.Name == CoreResources.User) ? Task.FromException(lost)
                : Task.CompletedTask);

            ConcurrencyException conflict = await Assert.ThrowsAsync<ConcurrencyException>(() => SaveAsync(IdsOnly(), Update(5, "A")));

            Assert.Equal((Modifier, null), (Assert.Single(conflict.Conflicts).ModifiedById, conflict.Conflicts[0].ModifiedByName));
        }

        [Fact]
        public async Task A_conflict_names_the_caller_to_themselves_with_no_permission_to_read_users_and_everyone_to_the_platforms_own_work()
        {
            Store(5, configure: static stored => stored.ModifiedById = QueryRig.UserId);
            _rig.Grant([.. Grants(categories: null).Where(static grant => grant.Resource != CoreResources.User)]);
            _ = _sensitiveReads.Add(CoreResources.User);
            _rig.Assurance = null;

            Assert.Equal((QueryRig.UserId, "Bea"), await EarlyAsync());
            Assert.Equal((QueryRig.UserId, "Bea"), await LateAsync(QueryRig.UserId));
            Assert.Equal((Modifier, null), await LateAsync(Modifier));

            // --- The platform's own work holds no grant and never steps up ---
            _rig.Kind = PrincipalKind.System;
            Assert.Equal((Modifier, "Bea"), await LateAsync(Modifier));

            async Task<(int?, string?)> EarlyAsync()
            {
                PsDocument outdated = Update(5, "A");
                outdated.ModifiedAt = Stamp.AddDays(-1);
                ConcurrencyConflict conflict = Assert.Single((await Assert.ThrowsAsync<ConcurrencyException>(() => SaveAsync(IdsOnly(), outdated))).Conflicts);
                return (conflict.ModifiedById, conflict.ModifiedByName);
            }

            async Task<(int?, string?)> LateAsync(int modifier)
            {
                FailPersist(new ConcurrencyConflictException([new ConflictRow(5, false, Stamp, modifier, "Bea", null, null)], statementOrdinal: 1));
                ConcurrencyConflict conflict = Assert.Single((await Assert.ThrowsAsync<ConcurrencyException>(() => SaveAsync(IdsOnly(), Update(5, "A")))).Conflicts);
                return (conflict.ModifiedById, conflict.ModifiedByName);
            }
        }
    }
}
