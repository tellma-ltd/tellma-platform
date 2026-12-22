// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Caching;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Queryex;

namespace Tellma.Core.Tests.Crud.Save
{
    /// <summary>
    ///     One save under one set of permissions: a persist, or a later validation round, composed
    ///     for grants that decide a row otherwise than the rounds before it did is stale and commits
    ///     nothing, whether the decision judged the stored row, a reference or a visible load; one
    ///     whose decisions are the same, or that relied on none of those that moved, commits.
    /// </summary>
    public sealed partial class SaveOperationTests
    {
        /// <summary>The first branch, a category of the documents.</summary>
        private const int BranchA = 3;

        /// <summary>The second branch.</summary>
        private const int BranchB = 4;

        // --- The target's own decisions ---

        [Theory]
        [InlineData("CategoryId = 3", "CategoryId = 4")]
        [InlineData("CategoryId = 3", null)]
        [InlineData(null, "CategoryId = 4")]
        public async Task An_update_judged_under_one_save_filter_is_never_committed_under_another(string? before, string? after)
        {
            // --- The caller may save branch A alone when the row is judged, and branch B alone when
            // the persist runs: neither set lets the row move from one to the other ---
            Store(5, configure: static stored => stored.CategoryId = BranchA);
            _visible[PipelineSaveModel.Categories] = [BranchA, BranchB];
            _saveCount = 1;
            Grant(categories: null, save: before);
            RecomposeOnFirstContribution(Grants(categories: null, save: after));
            PsDocument moved = Update(5, "Moved");
            moved.CategoryId = BranchB;

            StaleContextException stale = await Assert.ThrowsAsync<StaleContextException>(() => SaveAsync(IdsOnly(), moved));

            Assert.Equal(VersionTagNames.Permissions, Assert.Single(stale.Dependencies).Name);
            AssertNothingCommitted();
        }

        [Fact]
        public async Task An_update_loaded_under_one_read_filter_is_never_committed_under_another()
        {
            // --- The Save filter stays: it implies reading its own rows, and the moved Read grant the others ---
            Store(5);
            _saveCount = 1;
            Grant(categories: null, read: "CategoryId = 3", save: "Name1 != 'locked'");
            RecomposeOnFirstContribution(Grants(categories: null, read: "CategoryId = 4", save: "Name1 != 'locked'"));

            _ = await Assert.ThrowsAsync<StaleContextException>(() => SaveAsync(IdsOnly(), Update(5, "A")));

            AssertNothingCommitted();
        }

        [Fact]
        public async Task An_update_recomposed_for_a_moved_set_that_decides_it_alike_commits()
        {
            // --- A second role grants the same filter, and an unrelated grant goes: the set moved, no decision did ---
            Store(5);
            _saveCount = 1;
            Grant(categories: null, read: "Name1 != 'secret'", save: "CategoryId = 3");
            RecomposeOnFirstContribution(Grants("Name != 'x'", read: "Name1 != 'secret'", save: "CategoryId = 3"));

            EntitiesResult<PsDocument> saved = await SaveAsync(IdsOnly(), Update(5, "A"));

            Assert.Equal([5L], saved.Ids);
            Assert.Equal([true, false], _rig.Script.Batches.Where(static batch => batch.Purpose == BatchPurpose.Persist).Select(static batch => batch.IsRefused));
        }

        [Fact]
        public async Task A_create_relies_on_no_decision_of_its_rounds_so_the_fresh_filter_alone_judges_it()
        {
            Warm();
            Grant(categories: null, save: "CategoryId = 3");
            RecomposeOnFirstContribution(Grants(categories: null, save: "CategoryId = 4"));

            EntitiesResult<PsDocument> saved = await SaveAsync(IdsOnly(), New(-1, "A"));

            // --- One round trip refused by its guard, one committed: the post-check it carries is the fresh one's ---
            Assert.Equal([101L], saved.Ids);
            Assert.Equal(2, _rig.Script.RoundTrips);
        }

        [Fact]
        public async Task A_save_grant_revoked_after_the_row_was_judged_is_forbidden_rather_than_stale()
        {
            Store(5);
            RecomposeOnFirstContribution([.. Grants(categories: null).Where(static grant => grant != (PipelineSaveModel.Documents, AccessActions.Save, null))]);

            ForbiddenException denied = await Assert.ThrowsAsync<ForbiddenException>(() => SaveAsync(IdsOnly(), Update(5, "A")));

            Assert.Equal((AccessActions.Save, ForbiddenReason.NoGrant), (denied.Action, denied.Reason));
            AssertNothingCommitted();
        }

        // --- References ---

        [Theory]
        [InlineData(BranchA, true)]
        [InlineData(BranchB, false)]
        public async Task A_reference_admitted_under_one_read_filter_is_never_committed_under_another_unless_the_row_already_held_it(int category, bool commits)
        {
            Store(5, configure: static stored => stored.CategoryId = BranchA);
            _visible[PipelineSaveModel.Categories] = [BranchA, BranchB];
            RecomposeOnFirstContribution(Grants(categories: "Name != 'hidden'"));
            PsDocument document = Update(5, "A");
            document.CategoryId = category;

            Task<EntitiesResult<PsDocument>> saving = SaveAsync(IdsOnly(), document);

            if (commits)
            {
                Assert.Equal([5L], (await saving).Ids);
            }
            else
            {
                _ = await Assert.ThrowsAsync<StaleContextException>(() => saving);
                AssertNothingCommitted();
            }
        }

        // --- The validators ---

        [Fact]
        public async Task A_visible_load_answered_under_one_read_filter_is_never_relied_on_under_another()
        {
            Warm();
            _validation.Validate = static async context =>
            {
                _ = context.Loader.Visible<PsCategory>(FilterTree.Leaf("Name != 'x'"));
                await context.Loader.LoadAsync();
            };
            RecomposeOnFirstContribution(Grants(categories: "Name != 'hidden'"));

            _ = await Assert.ThrowsAsync<StaleContextException>(() => SaveAsync(IdsOnly(), New(-1, "A")));

            AssertNothingCommitted();
        }

        [Fact]
        public async Task A_later_validation_round_composed_for_a_set_that_decides_an_earlier_rounds_rows_otherwise_is_stale()
        {
            Store(5);
            _saveCount = 1;
            Grant(categories: null, save: "CategoryId = 3");
            int rounds = 0;
            _validation.Validate = async context =>
            {
                _ = context.Loader.ByIds<PsCategory, int>([3]);
                await context.Loader.LoadAsync();

                // The second round's guard finds the caller's Save filter moved since the first counted the row.
                rounds++;
                _rig.GrantOnRecompose(Grants(categories: null, save: "CategoryId = 4"));
                _ = context.Loader.ByIds<PsCategory, int>([4]);
                await context.Loader.LoadAsync();
                rounds++;
            };

            StaleContextException stale = await Assert.ThrowsAsync<StaleContextException>(() => SaveAsync(IdsOnly(), Update(5, "A")));

            // --- The round's batch was refused by its guard, and the recomposed one never sent ---
            Assert.Equal(VersionTagNames.Permissions, Assert.Single(stale.Dependencies).Name);
            Assert.Equal(1, rounds);
            Assert.Equal([false, true, false], ValidationBatches.Select(static batch => batch.IsRefused));
            Assert.False(ValidationBatches[^1].IsExecuted);
            Assert.DoesNotContain(_rig.Script.Batches, static batch => batch.Purpose == BatchPurpose.Persist);
        }

        [Fact]
        public async Task A_later_validation_round_composed_for_a_moved_set_that_decides_alike_runs_and_the_validator_runs_again_before_the_persist()
        {
            Store(5);
            _saveCount = 1;
            Grant(categories: null, save: "CategoryId = 3");
            int started = 0;
            _validation.Validate = async context =>
            {
                started++;
                _ = context.Loader.ByIds<PsCategory, int>([3]);
                await context.Loader.LoadAsync();
                if (started == 1)
                {
                    _rig.GrantOnRecompose(Grants(categories: null, save: "CategoryId = 3"));
                }

                _ = context.Loader.ByIds<PsCategory, int>([4]);
                await context.Loader.LoadAsync();
            };

            EntitiesResult<PsDocument> saved = await SaveAsync(IdsOnly(), Update(5, "A"));

            // --- Round 1, round 2 refused by its guard and sent again, and the persist: none more ---
            Assert.Equal([5L], saved.Ids);
            Assert.Equal((2, 4), (started, _rig.Script.RoundTrips));
        }

        [Fact]
        public async Task A_validator_that_started_before_the_set_moved_on_its_first_round_runs_again_before_the_persist()
        {
            // --- The validator starts under the scope's cached set; its one round is recomposed for a
            // fresh one, whose rows it is answered, so it judges again in memory ---
            Warm();
            int validated = 0;
            _validation.Validate = async context =>
            {
                validated++;
                _ = context.Loader.ByIds<PsCategory, int>([3]);
                await context.Loader.LoadAsync();
            };
            _rig.GrantOnRecompose(Grants(categories: null, save: "CategoryId = 3"));

            EntitiesResult<PsDocument> saved = await SaveAsync(IdsOnly(), New(-1, "A"));

            // --- No round trip more: the refused round, the round, the persist ---
            Assert.Equal([101L], saved.Ids);
            Assert.Equal((2, 3), (validated, _rig.Script.RoundTrips));
            Assert.Equal([BatchPurpose.Validate, BatchPurpose.Validate, BatchPurpose.Persist], _rig.Script.Batches.Select(static batch => batch.Purpose));
        }

        [Fact]
        public async Task A_validator_whose_verdict_changes_with_the_set_that_moved_on_its_first_round_refuses_the_save()
        {
            Warm();
            int validated = 0;
            _validation.Validate = async context =>
            {
                bool again = ++validated > 1;
                _ = context.Loader.ByIds<PsCategory, int>([3]);
                await context.Loader.LoadAsync();
                if (again)
                {
                    context.Errors.Add(ValidationPath.Root.Index(0).Property(nameof(PsDocument.Name1)), ValidationCodes.Required);
                }
            };
            _rig.GrantOnRecompose(Grants(categories: null));

            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => SaveAsync(IdsOnly(), New(-1, "A")));

            Assert.Equal(["[0].Name1 Required"], Lines(refused));
            AssertNothingCommitted();
        }

        /// <summary>Asserts that no persist batch ran to its commit: each was refused by its guard or never sent.</summary>
        private void AssertNothingCommitted()
        {
            Assert.All(_rig.Script.Batches.Where(static batch => batch.Purpose == BatchPurpose.Persist), static batch => Assert.True(batch.IsRefused || !batch.IsExecuted));
        }
    }
}
