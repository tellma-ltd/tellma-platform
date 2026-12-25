// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.TableTypes;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Access;
using Tellma.Core.Data;
using Tellma.Core.Tests.Crud.Query;
using Tellma.Core.Tests.Crud.Save;

namespace Tellma.Core.Tests.Crud.Writes
{
    /// <summary>
    ///     A delete or an entity action of a stack whose read is sensitive: each asks for the assurance
    ///     a direct read asks for, once and before it sends anything, whichever of its paths it takes;
    ///     one that names no row asks for nothing; and a conflict names its modifier only to a caller
    ///     who may read every user.
    /// </summary>
    public sealed partial class WriteOperationTests
    {
        /// <summary>The delete and action operations a test runs, each over rows of a stack whose read may be sensitive.</summary>
        public enum RowOperation
        {
            /// <summary>A delete by ids that nothing validates.</summary>
            DeleteByIds,

            /// <summary>A delete by ids whose service validates it, which loads its targets first.</summary>
            HookedDelete,

            /// <summary>A delete of tree roots with their descendants.</summary>
            DeleteWithDescendants,

            /// <summary>A delete by query.</summary>
            DeleteByQuery,

            /// <summary>A built-in action that nothing validates.</summary>
            BuiltInAction,

            /// <summary>An action the service declares, answering its targets.</summary>
            DeclaredAction,

            /// <summary>An action that mutates nothing and answers a value of its own.</summary>
            ReadingAction,
        }

        // --- The rows a delete or an action relies on ---

        [Theory]
        [InlineData(RowOperation.DeleteByIds)]
        [InlineData(RowOperation.HookedDelete)]
        [InlineData(RowOperation.DeleteWithDescendants)]
        [InlineData(RowOperation.DeleteByQuery)]
        [InlineData(RowOperation.BuiltInAction)]
        [InlineData(RowOperation.DeclaredAction)]
        [InlineData(RowOperation.ReadingAction)]
        public async Task A_delete_or_an_action_over_a_sensitive_read_asks_for_the_step_up_before_any_round_trip_and_once(RowOperation operation)
        {
            _hooks.ValidateDelete = static context => context.Loader.LoadAsync();
            _ = _sensitiveReads.Add(ResourceOf(operation));
            _rig.Assurance = null;

            StepUpRequiredException asked = await Assert.ThrowsAsync<StepUpRequiredException>(() => PerformAsync(operation));
            Assert.Equal(StepUpBar.DefaultAcr, asked.Acr);
            Assert.Empty(_rig.Script.Batches);

            // --- A service account cannot step up; the platform's own work is never asked ---
            _rig.Kind = PrincipalKind.ServiceAccount;
            _ = await Assert.ThrowsAsync<IndividualRequiredException>(() => PerformAsync(operation));
            Assert.Empty(_rig.Script.Batches);
            _rig.Kind = PrincipalKind.System;
            await PerformAsync(operation);

            // --- A session that meets the bar runs it with no second question ---
            _rig.Kind = PrincipalKind.User;
            _rig.Assurance = new AuthenticationAssurance(StepUpBar.DefaultAcr, QueryRig.Now, QueryRig.Now);
            await PerformAsync(operation);
        }

        [Theory]
        [InlineData(RowOperation.DeleteByIds)]
        [InlineData(RowOperation.DeleteWithDescendants)]
        [InlineData(RowOperation.DeleteByQuery)]
        [InlineData(RowOperation.BuiltInAction)]
        [InlineData(RowOperation.DeclaredAction)]
        public async Task A_caller_without_the_operations_grant_is_forbidden_before_a_sensitive_read_asks_for_anything(RowOperation operation)
        {
            _ = _sensitiveReads.Add(ResourceOf(operation));
            _rig.Assurance = null;
            _rig.Grant([.. Grants().Where(static grant => grant.Action == AccessActions.Read)]);

            ForbiddenException denied = await Assert.ThrowsAsync<ForbiddenException>(() => PerformAsync(operation));

            Assert.Equal(ForbiddenReason.NoGrant, denied.Reason);
            Assert.NotEqual(AccessActions.Read, denied.Action);
            Assert.Empty(_rig.Script.Batches);
        }

        [Fact]
        public async Task A_delete_or_an_action_that_names_no_row_asks_for_no_step_up()
        {
            _sensitiveReads.UnionWith([PipelineWriteModel.Labels, PipelineWriteModel.Nodes]);
            _rig.Assurance = null;

            Assert.Equal(0, (await LabelsAsync(labels => labels.DeleteByIdsAsync([], null, Token))).Count);
            Assert.Equal(0, (await NodesAsync(nodes => nodes.DeleteWithDescendantsAsync([], Token))).Count);
            Assert.Empty((await LabelsAsync(labels => labels.DeactivateAsync([], cancellationToken: Token))).Ids);
            Assert.Empty(_rig.Script.Batches);
        }

        [Theory]
        [InlineData(RowOperation.HookedDelete)]
        [InlineData(RowOperation.DeclaredAction)]
        public async Task A_session_whose_assurance_ages_past_the_bar_while_the_write_commits_is_still_answered(RowOperation operation)
        {
            // --- The step-up is asked for before the first round trip alone, so the commit is never answered with a prompt ---
            _ = _sensitiveReads.Add(ResourceOf(operation));
            _hooks.Contribute = _ =>
            {
                _rig.Clock.Advance(TimeSpan.FromDays(1));
                return Task.CompletedTask;
            };

            await PerformAsync(operation);

            _ = Assert.Single(_hooks.Outcomes);
            _ = await Assert.ThrowsAsync<StepUpRequiredException>(() => PerformAsync(operation));
        }

        // --- The modifier's name ---

        [Theory]
        [InlineData(true, false, "every", null)]
        [InlineData(true, true, "every", "Bea")]
        [InlineData(false, false, "every", "Bea")]
        [InlineData(false, true, "none", null)]
        [InlineData(false, true, "IsActive = true", "Bea")]
        [InlineData(true, false, "IsActive = true", null)]
        [InlineData(false, true, "IsActive = false", null)]
        public async Task A_conflict_of_a_delete_or_an_action_names_its_modifier_only_to_a_caller_who_may_read_that_user(bool sensitive, bool assured, string users, string? named)
        {
            if (sensitive)
            {
                _ = _sensitiveReads.Add(CoreResources.User);
            }

            if (users != "every")
            {
                _rig.Grant([
                    .. Grants().Where(static grant => grant.Resource != CoreResources.User),
                    .. users == "none" ? [] : new (string, string, string?)[] { (CoreResources.User, AccessActions.Read, users) },
                ]);
            }

            _rig.Assurance = assured ? _rig.Assurance : null;
            FailPersist(new ConcurrencyConflictException([new ConflictRow(3, false, Stamp, 9, "Bea", null, null)], statementOrdinal: 1));

            // --- Whether a filter on users admits the modifier is a read of its own, which finds nobody under the last ---
            _ = _rig.Script.OnRows(static statement => new RowPage(
                SaveOperationTests.Names(
                    statement.Spec.Select.Split(','),
                    QueryRig.Render(statement.Spec.Filter).Contains("IsActive = false", StringComparison.Ordinal) ? [] : statement.KeySet<IdList>().Select(static row => row.Id)),
                null,
                null,
                null));

            // --- The name alone is left out: neither operation asks for a step-up, or for a grant, to be answered ---
            ConcurrencyException deleting = await Assert.ThrowsAsync<ConcurrencyException>(() => LabelsAsync(labels => labels.DeleteByIdsAsync([3], null, Token)));
            ConcurrencyException acting = await Assert.ThrowsAsync<ConcurrencyException>(() => LabelsAsync(labels => labels.DeactivateAsync([3], cancellationToken: Token)));

            Assert.All([deleting, acting], refused => Assert.Equal((3L, 9, named), (Assert.Single(refused.Conflicts).Id, refused.Conflicts[0].ModifiedById, refused.Conflicts[0].ModifiedByName)));
        }

        /// <summary>The resource an operation runs over.</summary>
        /// <param name="operation">The operation.</param>
        /// <returns>The resource.</returns>
        private static string ResourceOf(RowOperation operation)
        {
            return operation switch
            {
                RowOperation.DeleteByIds or RowOperation.DeleteByQuery or RowOperation.BuiltInAction => PipelineWriteModel.Labels,
                RowOperation.DeleteWithDescendants => PipelineWriteModel.Nodes,
                RowOperation.HookedDelete or RowOperation.DeclaredAction or RowOperation.ReadingAction => PipelineWriteModel.Tickets,
                _ => throw new ArgumentOutOfRangeException(nameof(operation), operation, "The operation is not defined."),
            };
        }

        /// <summary>Runs an operation over one stored row.</summary>
        /// <param name="operation">The operation.</param>
        /// <returns>A task that completes when it answered.</returns>
        private Task PerformAsync(RowOperation operation)
        {
            return operation switch
            {
                RowOperation.DeleteByIds => LabelsAsync(labels => labels.DeleteByIdsAsync([3], null, Token)),
                RowOperation.HookedDelete => TicketsAsync(tickets => tickets.DeleteByIdsAsync([3], null, Token)),
                RowOperation.DeleteWithDescendants => NodesAsync(nodes => nodes.DeleteWithDescendantsAsync([3], Token)),
                RowOperation.DeleteByQuery => LabelsAsync(labels => labels.DeleteByQueryAsync(new DeleteByQueryRequest("Name = 'x'", null, 2), Token)),
                RowOperation.BuiltInAction => LabelsAsync(labels => labels.DeactivateAsync([3], cancellationToken: Token)),
                RowOperation.DeclaredAction => TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [3], null, new ActionOptions(), Token)),
                RowOperation.ReadingAction => TicketsAsync(tickets => tickets.ExecuteActionAsync<int>(PipelineWriteModel.Count, [3], null, new ActionOptions(), Token)),
                _ => throw new ArgumentOutOfRangeException(nameof(operation), operation, "The operation is not defined."),
            };
        }
    }
}
