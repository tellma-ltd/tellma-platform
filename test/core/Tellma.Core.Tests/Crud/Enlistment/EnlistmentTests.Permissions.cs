// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Caching;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Tests.Crud.Scripted;

namespace Tellma.Core.Tests.Crud.Enlistment
{
    // Which permission set an enlisted group is held to: in an open frame the one the scope held as
    // the frame admitted its first group, whatever the work reads before or after; and a group
    // composed ahead of a delete or an action, which writes before the host checks its targets again.
    /// <summary>The permissions an enlisted group and its host are judged and committed under.</summary>
    public sealed partial class EnlistmentTests
    {
        [Theory]
        [InlineData(true, true, false)]
        [InlineData(false, true, false)]
        [InlineData(true, false, true)]
        [InlineData(false, false, true)]
        public async Task An_api_action_whose_own_read_moved_the_permission_set_commits_a_judged_group_only_when_it_enlisted_after_the_read(
            bool loads, bool readsAfter, bool commits)
        {
            // --- The note's validator loads rows in a round of the frame, or judges with no round at all ---
            if (loads)
            {
                _hooks.NoteValidate = static async (service, context) =>
                {
                    _ = context.Loader.ByIds<EnOrder, int>([9]);
                    await context.Loader.LoadAsync();
                };
            }

            // --- The method's own guarded read is recomposed for other grants, which the scope then holds ---
            _hooks.Stamp = async (service, host, body, cancellationToken) =>
            {
                if (!readsAfter)
                {
                    await MovedReadAsync(cancellationToken);
                }

                _ = await service.EnlistSaveAsync(host, [Note("acted")]);
                if (readsAfter)
                {
                    await MovedReadAsync(cancellationToken);
                }

                _ = await host.PersistAsync(cancellationToken);
                return body.Name!;
            };

            Task<object?> invoking = InvokeAsync(EnlistmentModel.Stamp, new EnStamp { Name = "ab" });

            if (commits)
            {
                _ = await invoking;
                Assert.True(Assert.Single(Persists).IsExecuted);
            }
            else
            {
                StaleContextException stale = await Assert.ThrowsAsync<StaleContextException>(() => invoking);
                Assert.Equal(VersionTagNames.Permissions, Assert.Single(stale.Dependencies).Name);
                Assert.DoesNotContain(Persists, static batch => batch.IsExecuted);
            }

            Task<bool> MovedReadAsync(CancellationToken cancellationToken)
            {
                _rig.GrantOnRecompose([.. Grants, (EnlistmentModel.Notes, AccessActions.Read, null)]);
                return Scoped<IGuardedBatchRunner>().RunAsync(BatchPurpose.Read, static (_, _) => ValueTask.CompletedTask, static (_, _) => true, cancellationToken);
            }
        }

        [Theory]
        [InlineData(true, EnlistOrder.AfterHost, true)]
        [InlineData(true, EnlistOrder.BeforeHost, false)]
        [InlineData(false, EnlistOrder.AfterHost, true)]
        [InlineData(false, EnlistOrder.BeforeHost, false)]
        public async Task A_delete_or_an_action_recomposed_for_other_filters_commits_only_when_no_group_writes_ahead_of_its_own_check(bool deletes, EnlistOrder order, bool commits)
        {
            // --- The targets are judged under one pair of filters, and the persist composed for another.
            // No validator judges a tag, so the group itself replays under the moved set ---
            _storedOrders.Add(7);
            _ = _rig.Script.OnCount(static _ => 1).OnUpdate<EnOrder>(static _ => new UpdateReceipt(new HashSet<object> { 7 }));
            _rig.Grant(Filtered("Name != 'hidden'", "Name != 'locked'"));
            EnlistSaveOptions options = new() { Order = order };
            _hooks.OrderValidateDelete = async (service, context) =>
            {
                await context.Loader.LoadAsync();
                _ = await service.EnlistSaveAsync(context.Host, [new EnTag { Label = "beside" }], options);
            };
            _hooks.Touch = async (service, context) =>
            {
                await context.Loader.LoadAsync();
                _ = await service.EnlistSaveAsync(context.Host, [new EnTag { Label = "beside" }], options);
                context.Update(new Dictionary<string, object?> { [nameof(EnOrder.Name)] = "touched" });
            };
            _hooks.OrderContribute = Once<EnOrderService, PersistContext<EnOrder>>(() => _rig.GrantOnRecompose(Filtered("Name != 'secret'", "Name != 'sealed'")));

            Task writing = deletes ? DeleteOrdersAsync(7) : TouchAsync(7);

            if (commits)
            {
                await writing;
                Assert.True(Persists[^1].IsExecuted);
                ScriptedStatement tag = Assert.Single(Persists[^1].Of(ScriptedKind.Save));
                Assert.Equal("tag beside", Describe(tag));
                Assert.True(Assert.Single(Persists[^1].Of(deletes ? ScriptedKind.Delete : ScriptedKind.Update)).Ordinal < tag.Ordinal);
            }
            else
            {
                StaleContextException stale = await Assert.ThrowsAsync<StaleContextException>(() => writing);
                Assert.Equal(VersionTagNames.Permissions, Assert.Single(stale.Dependencies).Name);
                Assert.False(Persists[^1].IsExecuted);
            }

            static (string Resource, string Action, string? Filter)[] Filtered(string read, string write)
            {
                return
                [
                    (EnlistmentModel.Orders, AccessActions.Read, read),
                    (EnlistmentModel.Orders, AccessActions.Delete, write),
                    (EnlistmentModel.Orders, EnlistmentModel.TouchAction, write),
                ];
            }
        }
    }
}
