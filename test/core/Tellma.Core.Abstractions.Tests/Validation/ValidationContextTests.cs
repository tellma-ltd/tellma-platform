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

            Assert.False(action.Persisted.IsCompleted);

            Assert.True(action.CompletePersisted());

            await action.Persisted;
            Assert.False(action.CompletePersisted());
        }

        [Fact]
        public async Task An_action_whose_writes_failed_sees_the_failure_when_it_awaits_them()
        {
            ActionContext<Widget, int> action = Action();
            InvalidOperationException failure = new("The persist failed.");

            Assert.True(action.FaultPersisted(failure));

            Assert.Same(failure, await Assert.ThrowsAsync<InvalidOperationException>(() => action.Persisted));
            Assert.False(action.FaultPersisted(new InvalidOperationException("A second failure.")));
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
            _ = Action().FaultPersisted(failure);
        }

        /// <summary>An action context over one id, its rows not yet loaded.</summary>
        /// <param name="notifier">The scope's notifier; null for a host that registers none.</param>
        /// <returns>The context.</returns>
        private static ActionContext<Widget, int> Action(INotifier? notifier = null)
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
            };
        }
    }
}
