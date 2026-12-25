// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Runtime.CompilerServices;
using Tellma.Core.Abstractions.Notifications;
using Tellma.Core.Abstractions.Tests.Crud;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Queryex;

namespace Tellma.Core.Abstractions.Tests.Validation
{
    /// <summary>
    ///     The contexts a validation hook receives: what they answer about the payload, when the
    ///     values they load become readable, and what an action may compose before it persists.
    /// </summary>
    public class ValidationContextTests
    {
        [Fact]
        public void A_save_context_starts_at_the_first_round()
        {
            Assert.Equal(1, CrudTestItems.SaveContext([], []).Round);
        }

        [Fact]
        public void A_save_context_tells_an_insert_from_an_update_by_row_index()
        {
            SaveContext<Widget> context = CrudTestItems.SaveContext([new Widget(), new Widget()], [true, false]);

            Assert.True(context.IsNew(0));
            Assert.False(context.IsNew(1));
            _ = Assert.Throws<ArgumentOutOfRangeException>(() => context.IsNew(2));
            Assert.Contains("no rows", Assert.Throws<ArgumentOutOfRangeException>(() => CrudTestItems.SaveContext([], []).IsNew(0)).Message, StringComparison.Ordinal);
            _ = Assert.Throws<InvalidOperationException>(() => CrudTestItems.SaveContext([new Widget()], null).IsNew(0));
        }

        [Fact]
        public void An_update_row_has_its_before_image_from_the_first_round_and_an_insert_never_has_one()
        {
            Widget before = new() { Name = "old" };
            SaveContext<Widget> context = CrudTestItems.SaveContext([new Widget(), new Widget { Name = "new" }], [true, false]);

            Assert.Null(context.Before(0));
            InvalidOperationException early = Assert.Throws<InvalidOperationException>(() => context.Before(1));
            Assert.Contains("LoadAsync", early.Message, StringComparison.Ordinal);

            context.BeforeImages = [null, before];

            Assert.Same(before, context.Before(1));
        }

        [Fact]
        public void A_property_changed_when_an_update_row_differs_from_its_before_image()
        {
            SaveContext<Widget> context = CrudTestItems.SaveContext(
                [new Widget { Name = "same" }, new Widget { Name = "same" }, new Widget { Name = "new" }, new Widget { Name = "gone" }],
                [true, false, false, false]);
            context.BeforeImages = [null, new Widget { Name = "same" }, new Widget { Name = "old" }, null];

            // An insert changes nothing; a row whose before image is missing changed everything.
            Assert.False(context.Changed(0, static row => row.Name));
            Assert.False(context.Changed(1, static row => row.Name));
            Assert.True(context.Changed(2, static row => row.Name));
            Assert.True(context.Changed(3, static row => row.Name));
            _ = Assert.Throws<ArgumentNullException>(() => context.Changed<string?>(1, null!));
        }

        [Fact]
        public void A_context_value_is_readable_once_loaded_and_loads_once()
        {
            ContextRef<int> pending = new();
            ContextRef<string> loaded = new("ready");

            Assert.False(pending.IsLoaded);
            Assert.Contains("LoadAsync", Assert.Throws<InvalidOperationException>(() => pending.Value).Message, StringComparison.Ordinal);

            pending.Complete(4);

            Assert.True(pending.IsLoaded);
            Assert.Equal(4, pending.Value);
            _ = Assert.Throws<InvalidOperationException>(() => pending.Complete(5));
            Assert.Equal(4, pending.Value);
            Assert.True(loaded.IsLoaded);
            Assert.Equal("ready", loaded.Value);
        }

        [Fact]
        public void The_rows_a_delete_or_an_action_targets_are_readable_from_the_first_round()
        {
            DeleteContext<Widget, int> delete = Delete();
            ActionContext<Widget, int> action = Action();
            Widget[] rows = [new()];

            _ = Assert.Throws<InvalidOperationException>(() => delete.Entities);
            _ = Assert.Throws<InvalidOperationException>(() => action.Entities);

            delete.Entities = rows;
            action.Entities = rows;

            Assert.Same(rows, delete.Entities);
            Assert.Same(rows, action.Entities);
            Assert.Equal([1], delete.Ids);
            Assert.Equal([1], action.Ids);
        }

        [Fact]
        public void An_action_composes_saves_and_updates_until_its_batch_is_assembled()
        {
            ActionContext<Widget, int> action = Action();
            Widget row = new();
            Dictionary<string, object?> update = new() { ["IsActive"] = false };

            action.Save([row]);
            action.Update(update);
            update["Name"] = "changed after the call";

            Assert.Equal([row], action.SavedRows);
            ComposedUpdate composed = Assert.Single(action.Updates);
            Assert.Equal(["IsActive"], composed.Assignments.Keys);
            Assert.Null(composed.Condition);
            _ = Assert.Throws<ArgumentException>(() => action.Save([null!]));
            _ = Assert.Throws<ArgumentException>(() => action.Update(new Dictionary<string, object?>()));

            action.Close();

            InvalidOperationException late = Assert.Throws<InvalidOperationException>(() => action.Save([row]));
            Assert.Contains("already assembled", late.Message, StringComparison.Ordinal);
            _ = Assert.Throws<InvalidOperationException>(() => action.Update(new Dictionary<string, object?> { ["IsActive"] = true }));
            Assert.Single(action.SavedRows);
        }

        [Fact]
        public void An_update_composed_with_a_condition_keeps_the_condition_beside_its_assignments()
        {
            ActionContext<Widget, int> action = Action();
            var condition = FilterTree.Leaf("IsActive = true");

            action.Update(new Dictionary<string, object?> { ["IsActive"] = false }, condition);

            ComposedUpdate composed = Assert.Single(action.Updates);
            Assert.Equal(["IsActive"], composed.Assignments.Keys);
            Assert.Same(condition, composed.Condition);
            Assert.Null(composed.RefusalCode);
            _ = Assert.Throws<ArgumentNullException>(() => action.Update(new Dictionary<string, object?> { ["IsActive"] = true }, null!));
            _ = Assert.Throws<ArgumentException>(() => action.Update(new Dictionary<string, object?>(), condition));
        }

        [Fact]
        public void An_update_composed_with_a_refusing_condition_keeps_the_condition_and_the_code_beside_its_assignments()
        {
            ActionContext<Widget, int> action = Action();
            var condition = FilterTree.Leaf("IsActive = true");

            action.Update(new Dictionary<string, object?> { ["IsActive"] = false }, condition, "Widget.NotDeactivatable");

            ComposedUpdate composed = Assert.Single(action.Updates);
            Assert.Equal(["IsActive"], composed.Assignments.Keys);
            Assert.Same(condition, composed.Condition);
            Assert.Equal("Widget.NotDeactivatable", composed.RefusalCode);
            _ = Assert.Throws<ArgumentNullException>(() => action.Update(new Dictionary<string, object?> { ["IsActive"] = true }, null!, "Widget.NotDeactivatable"));
            _ = Assert.Throws<ArgumentNullException>(() => action.Update(new Dictionary<string, object?> { ["IsActive"] = true }, condition, null!));
            _ = Assert.Throws<ArgumentException>(() => action.Update(new Dictionary<string, object?> { ["IsActive"] = true }, condition, " "));
            _ = Assert.Throws<ArgumentException>(() => action.Update(new Dictionary<string, object?>(), condition, "Widget.NotDeactivatable"));
            Assert.Single(action.Updates);
        }

        [Fact]
        public async Task An_action_learns_when_its_writes_have_persisted()
        {
            ActionContext<Widget, int> action = Action();

            Assert.False(action.PersistAsync().GetAwaiter().IsCompleted);

            Assert.True(action.CompletePersisted());

            await action.PersistAsync();
            await action.PersistAsync().ConfigureAwait(false);
            Assert.False(action.CompletePersisted());
        }

        [Fact]
        public async Task Only_a_flow_suspending_on_the_wait_tells_the_pipeline_that_it_waits()
        {
            int suspended = 0;
            ActionContext<Widget, int> action = Action(suspending: () => suspended++);

            // --- Obtaining it, configuring it, and reading its awaiter signal nothing ---
            PersistAwaitable wait = action.PersistAsync();
            Assert.False(wait.GetAwaiter().IsCompleted);
            Assert.False(wait.ConfigureAwait(false).GetAwaiter().IsCompleted);
            Assert.Equal(0, suspended);

            // --- Each flow that suspends signals, plain or configured, before it resumes ---
            Task plain = AwaitAsync(wait);
            Assert.Equal(1, suspended);
            Task configured = AwaitAsync(wait.ConfigureAwait(false));
            Assert.Equal(2, suspended);
            Assert.False(plain.IsCompleted || configured.IsCompleted);
            Assert.True(action.CompletePersisted());
            await Task.WhenAll(plain, configured);

            // --- A wait already over suspends nobody ---
            await wait;
            Assert.Equal(2, suspended);
        }

        [Fact]
        public async Task A_wait_the_pipeline_refuses_is_thrown_where_it_is_awaited()
        {
            InvalidOperationException refusal = new("The flow may not wait here.");
            ActionContext<Widget, int> action = Action(suspending: () => throw refusal);

            Assert.Same(refusal, await Assert.ThrowsAsync<InvalidOperationException>(() => AwaitAsync(action.PersistAsync())));
        }

        [Fact]
        public void A_wait_blocked_on_or_one_of_no_action_is_refused()
        {
            PersistAwaiter pending = Action().PersistAsync().GetAwaiter();

            _ = Assert.Throws<InvalidOperationException>(pending.GetResult);
            _ = Assert.Throws<InvalidOperationException>(static () => default(PersistAwaitable).GetAwaiter());
            _ = Assert.Throws<InvalidOperationException>(static () => default(PersistAwaitable).ConfigureAwait(false));
        }

        [Fact]
        public async Task An_action_whose_writes_failed_sees_the_failure_when_it_awaits_them()
        {
            ActionContext<Widget, int> action = Action();
            InvalidOperationException failure = new("The persist failed.");

            Assert.True(action.FaultPersisted(failure, mayHaveCommitted: false));

            Assert.Same(failure, await Assert.ThrowsAsync<InvalidOperationException>(() => AwaitAsync(action.PersistAsync())));
            Assert.False(action.FaultPersisted(new InvalidOperationException("A second failure."), mayHaveCommitted: false));
        }

        [Fact]
        public void An_action_that_ended_without_committing_tells_what_registered_once_though_no_flow_awaits_it()
        {
            ActionContext<Widget, int> action = Action();
            InvalidOperationException failure = new("A round refused the action.");
            List<Exception> told = [];
            action.OnUncommitted(told.Add);

            Assert.True(action.FaultPersisted(failure, mayHaveCommitted: false));
            Assert.False(action.FaultPersisted(new InvalidOperationException("A second failure."), mayHaveCommitted: false));

            Assert.Same(failure, Assert.Single(told));
        }

        [Fact]
        public async Task An_action_whose_commit_nothing_could_tell_never_tells_that_it_ended_uncommitted_and_still_faults_its_wait()
        {
            ActionContext<Widget, int> action = Action();
            InvalidOperationException failure = new("The connection dropped at the commit.");
            List<Exception> told = [];
            action.OnUncommitted(told.Add);
            PersistAwaitable persisted = action.PersistAsync();

            Assert.True(action.FaultPersisted(failure, mayHaveCommitted: true));

            Assert.Empty(told);
            Assert.Same(failure, await Assert.ThrowsAsync<InvalidOperationException>(() => AwaitAsync(persisted)));
        }

        [Fact]
        public void A_committed_action_never_tells_that_it_ended_uncommitted()
        {
            ActionContext<Widget, int> action = Action();
            List<Exception> told = [];
            action.OnUncommitted(told.Add);

            Assert.True(action.CompletePersisted());
            Assert.False(action.FaultPersisted(new InvalidOperationException("The read-back failed."), mayHaveCommitted: false));

            Assert.Empty(told);
        }

        [Fact]
        public void A_failure_no_method_awaited_raises_no_unobserved_task_exception()
        {
            InvalidOperationException failure = new("The persist failed, and the method never awaited it.");
            bool surfaced = false;
            void Observe(object? sender, UnobservedTaskExceptionEventArgs args)
            {
                if (args.Exception.InnerExceptions.Contains(failure))
                {
                    surfaced = true;
                }
            }

            TaskScheduler.UnobservedTaskException += Observe;
            try
            {
                Fault(failure);

                // The faulted task is unreachable now; collecting it runs the finalizer that would report it.
                GC.Collect();
                GC.WaitForPendingFinalizers();
                GC.Collect();
            }
            finally
            {
                TaskScheduler.UnobservedTaskException -= Observe;
            }

            Assert.False(surfaced);
        }

        [Fact]
        public void An_action_context_refuses_notifications_and_assignments_while_the_host_registers_neither()
        {
            ActionContext<Widget, int> action = Action();

            _ = Assert.Throws<NotSupportedException>(() => action.Notify(new NotificationRequest("widget.archived", [1], null, null, null, null, null)));
            _ = Assert.Throws<NotSupportedException>(() => action.Notify([new NotificationRequest("widget.archived", [1], null, null, null, null, null)]));
            _ = Assert.Throws<ArgumentNullException>(() => action.Notify((IReadOnlyList<NotificationRequest>)null!));
            _ = Assert.Throws<NotSupportedException>(() => action.Withdraw(new WithdrawRequest("widget:1")));
            _ = Assert.Throws<NotSupportedException>(() => action.Assignments);
        }

        [Fact]
        public void An_action_context_copies_a_list_of_notifications_so_the_caller_may_reuse_it()
        {
            (INotifier notifier, RecordingProxy recorder) = RecordingProxy.For<INotifier>();
            ActionContext<Widget, int> action = Action(notifier);
            NotificationRequest first = new("widget.archived", [1], null, "Widget", 1, null, null);
            NotificationRequest second = first with { TargetId = 2 };

            // --- One list raised, emptied and refilled: each call keeps what the list held when it was made
            List<NotificationRequest> chunk = [first];
            action.Notify(chunk);
            chunk.Clear();
            chunk.Add(second);
            action.Notify(chunk);

            Assert.Equal([first], (IEnumerable<NotificationRequest>)recorder.Calls[0].Arguments[1]!);
            Assert.Equal([second], (IEnumerable<NotificationRequest>)recorder.Calls[1].Arguments[1]!);
        }

        [Fact]
        public void An_action_context_built_outside_the_pipeline_follows_its_token_until_an_external_operation_begins()
        {
            using CancellationTokenSource caller = new();
            ActionContext<Widget, int> action = ActionUnder(caller.Token);
            ActionContext<Widget, int> late = ActionUnder(caller.Token);

            action.BeginExternalOperation();
            caller.Cancel();

            // --- The one that began is off the caller's cancellation; the other may call nothing ---
            Assert.Equal(CancellationToken.None, action.CancellationToken);
            Assert.Equal(caller.Token, Assert.Throws<OperationCanceledException>(late.BeginExternalOperation).CancellationToken);
            Assert.Equal(caller.Token, late.CancellationToken);
        }

        /// <summary>A delete context over one id, its rows not yet loaded.</summary>
        /// <returns>The context.</returns>
        private static DeleteContext<Widget, int> Delete()
        {
            return new DeleteContext<Widget, int>
            {
                Ids = [1],
                Context = CrudTestItems.Context(),
                Loader = CrudTestItems.UnusedLoader(),
                Errors = new ValidationErrors<Widget>(),
                Host = CrudTestItems.ForeignHost(),
            };
        }

        /// <summary>Faults the writes of an action context that no one holds afterwards, so its task becomes collectable.</summary>
        /// <param name="failure">The failure.</param>
        [MethodImpl(MethodImplOptions.NoInlining)]
        private static void Fault(Exception failure)
        {
            _ = Action().FaultPersisted(failure, mayHaveCommitted: false);
        }

        /// <summary>An action context over one id, its rows not yet loaded.</summary>
        /// <param name="notifier">The scope's notifier; null for a host that registers none.</param>
        /// <param name="suspending">What a flow suspending on the persist tells; null for nothing.</param>
        /// <returns>The context.</returns>
        private static ActionContext<Widget, int> Action(INotifier? notifier = null, Action? suspending = null)
        {
            return ActionUnder(CancellationToken.None, notifier, suspending);
        }

        /// <summary>An action context over one id that a caller's token cancels, its rows not yet loaded.</summary>
        /// <param name="caller">The caller's token.</param>
        /// <param name="notifier">The scope's notifier; null for a host that registers none.</param>
        /// <param name="suspending">What a flow suspending on the persist tells; null for nothing.</param>
        /// <returns>The context.</returns>
        private static ActionContext<Widget, int> ActionUnder(CancellationToken caller, INotifier? notifier = null, Action? suspending = null)
        {
            return new ActionContext<Widget, int>
            {
                Ids = [1],
                Context = CrudTestItems.Context(),
                Loader = CrudTestItems.UnusedLoader(),
                Errors = new ValidationErrors<Widget>(),
                Batch = CrudTestItems.UnusedBatch(),
                Host = CrudTestItems.ForeignHost(),
                Notifier = notifier,
                PersistSuspending = suspending,
                CancellationToken = caller,
            };
        }

        /// <summary>A flow that awaits an action's persist.</summary>
        /// <param name="wait">The wait.</param>
        /// <returns>A task that completes when the wait does.</returns>
        private static async Task AwaitAsync(PersistAwaitable wait)
        {
            await wait;
        }
    }
}
