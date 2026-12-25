// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Testing;
using System.Text.Json;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Caching;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Jobs;
using Tellma.Core.Abstractions.TableTypes;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Crud;
using Tellma.Core.Data;
using Tellma.Core.Data.Batches;
using Tellma.Core.Jobs;
using Tellma.Core.Queryex;
using Tellma.Core.Tests.Crud.Query;
using Tellma.Core.Tests.Crud.Scripted;

namespace Tellma.Core.Tests.Crud.Writes
{
    // The actions over the scripted batch: the built-in activate and deactivate on one round trip
    // when nothing validates actions, the general path's two round trips, the overload an action's
    // result selects, the single target, the arguments read from JSON and walked under Arguments, a
    // method parked on its persist, and a partial failure that persists before it is rethrown.
    public sealed partial class WriteOperationTests
    {
        /// <summary>How an action's method writes its targets.</summary>
        public enum TargetWrite
        {
            /// <summary>An update of every target, all or nothing.</summary>
            Update,

            /// <summary>An update of the targets that still meet a condition.</summary>
            ConditionalUpdate,

            /// <summary>The first target through the emitter, then an update of every target.</summary>
            SaveAndUpdate,

            /// <summary>A statement of the method's own, and no update.</summary>
            StatementAlone,
        }

        // --- The built-in actions on one round trip ---

        [Fact]
        public async Task A_built_in_action_of_a_stack_that_validates_nothing_updates_on_one_round_trip_all_or_nothing_under_both_filters()
        {
            Grant(read: "Name != 'hidden'", write: "Name != 'locked'");

            EntitiesResult<PwLabel> deactivated = await LabelsAsync(labels => labels.DeactivateAsync([2, 1, 2], cancellationToken: Token));

            // --- One persist: one update of each id once, unchanged rows skipped by the statement ---
            Assert.Equal([2L, 1L], deactivated.Ids);
            Assert.Empty(deactivated.Entities);
            ScriptedBatch persist = Assert.Single(_rig.Script.Batches);
            Assert.Equal((BatchPurpose.Persist, 1), (persist.Purpose, _rig.Script.RoundTrips));
            UpdateSpec<PwLabel>.ByIds spec = Assert.IsType<UpdateSpec<PwLabel>.ByIds>(Assert.Single(persist.Of(ScriptedKind.Update)).Statement);
            Assert.Equal([2, 1], spec.Ids.Cast<int>());
            Assert.Equal((false, true, true), ((bool)spec.Assignments[nameof(PwLabel.IsActive)]!, spec.Stamp, spec.AllOrNothing));
            Assert.Contains("hidden", QueryRig.Render(spec.ReadFilter), StringComparison.Ordinal);
            Assert.Contains("locked", QueryRig.Render(spec.Filter), StringComparison.Ordinal);

            // --- Activate assigns the flag the other way; no id sends nothing ---
            _ = await LabelsAsync(labels => labels.ActivateAsync([3], cancellationToken: Token));
            Assert.True((bool)Assert.IsType<UpdateSpec<PwLabel>.ByIds>(Assert.Single(_rig.Script.Batches[1].Of(ScriptedKind.Update)).Statement).Assignments[nameof(PwLabel.IsActive)]!);
            Assert.Empty((await LabelsAsync(labels => labels.ActivateAsync([], cancellationToken: Token))).Ids);
            Assert.Equal(2, _rig.Script.RoundTrips);
        }

        // --- The general path ---

        [Fact]
        public async Task A_built_in_action_the_service_validates_loads_its_targets_on_round_trip_1_and_updates_on_a_second()
        {
            (string Action, int[] Loaded)? seen = null;
            _hooks.ValidateAction = async (action, context) =>
            {
                await context.Loader.LoadAsync();
                seen = (action, [.. context.Entities.Select(static ticket => ticket.Id)]);
            };

            EntitiesResult<PwTicket> activated = await TicketsAsync(tickets => tickets.ActivateAsync([3, 1], cancellationToken: Token));

            Assert.Equal([3L, 1L], activated.Ids);
            Assert.Equal("activate", seen!.Value.Action);
            Assert.Equal([3, 1], seen.Value.Loaded);
            Assert.Equal([BatchPurpose.Validate, BatchPurpose.Persist], _rig.Script.Batches.Select(static batch => batch.Purpose));
            Assert.Equal(2, _rig.Script.RoundTrips);
            Assert.True((bool)Assert.IsType<UpdateSpec<PwTicket>.ByIds>(Assert.Single(_rig.Script.Batches[1].Of(ScriptedKind.Update)).Statement).Assignments[nameof(PwTicket.IsActive)]!);

            // --- The updated rows are stamped in the database, so the outcome names no stamp ---
            Assert.Null(Assert.Single(_hooks.Outcomes).Stamp);
        }

        [Fact]
        public async Task A_declared_action_persists_what_it_composed_on_round_trip_2_the_rows_it_saved_under_override_and_its_updates_all_or_nothing()
        {
            _hooks.Close = async context =>
            {
                await context.Loader.LoadAsync();
                PwTicket first = context.Entities[0];
                first.Name = "Closed";
                context.Save([first, first]);
                context.Update(new Dictionary<string, object?> { [nameof(PwTicket.IsActive)] = false });
                _ = context.Batch.Sql($"SELECT {"closed"};", SqlOptions.None);
            };

            EntitiesResult<PwTicket> closed = await TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [2, 1], null, new ActionOptions(), Token));

            // --- Round trip 2: the emitter, the update, then the method's own statement ---
            Assert.Equal([2L, 1L], closed.Ids);
            Assert.Equal(2, _rig.Script.RoundTrips);
            ScriptedBatch persist = _rig.Script.Batches[1];
            Assert.Equal(
                [ScriptedKind.Save, ScriptedKind.Update, ScriptedKind.Sql],
                persist.Statements.Where(static statement => statement.Kind is ScriptedKind.Save or ScriptedKind.Update or ScriptedKind.Sql).Select(static statement => statement.Kind));
            ScriptedStatement save = Assert.Single(persist.Of(ScriptedKind.Save));
            Assert.Equal((ConcurrencyMode.Override, "Closed"), (save.Options, Assert.Single((IReadOnlyList<PwTicket>)save.Statement!).Name));
            Assert.True(Assert.IsType<UpdateSpec<PwTicket>.ByIds>(Assert.Single(persist.Of(ScriptedKind.Update)).Statement).AllOrNothing);

            // --- The post-commit phase sees the action, its targets and its ids ---
            ActionPersistOutcome<PwTicket, int> outcome = Assert.IsType<ActionPersistOutcome<PwTicket, int>>(Assert.Single(_hooks.Outcomes));
            Assert.Equal(PipelineWriteModel.Close, outcome.Action);
            Assert.Equal([2, 1], outcome.Ids);
            Assert.Equal([2, 1], outcome.Entities.Select(static ticket => ticket.Id));

            // --- The stamp the saved rows carry ---
            Assert.Equal(Committed, outcome.Stamp);
        }

        [Fact]
        public async Task An_actions_absent_or_hidden_id_is_not_found_before_a_row_outside_its_grant_is_forbidden()
        {
            Grant(write: "Name != 'locked'");
            _stored.Remove(9);
            _granted = 0;

            NotFoundException missing = await Assert.ThrowsAsync<NotFoundException>(
                () => TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1, 9], null, new ActionOptions(), Token)));
            ForbiddenException outside = await Assert.ThrowsAsync<ForbiddenException>(
                () => TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], null, new ActionOptions(), Token)));

            Assert.Equal(["9"], missing.Ids);
            Assert.Equal(("Close", ForbiddenReason.OutsideFilter), (outside.Action, outside.Reason));
            Assert.All(_rig.Script.Batches, static batch => Assert.Equal(BatchPurpose.Validate, batch.Purpose));
        }

        // --- The overloads and the single target ---

        [Fact]
        public async Task An_action_is_reached_through_the_overload_its_result_selects_and_the_other_is_refused()
        {
            _hooks.Count = static context => Task.FromResult(40 + context.Ids[0]);

            // --- The typed overload answers the method's own value, without a read-back ---
            int counted = await TicketsAsync(tickets => tickets.ExecuteActionAsync<int>(PipelineWriteModel.Count, [2], null, new ActionOptions(ReturnEntities: true), Token));
            Assert.Equal(42, counted);
            Assert.Equal(42, await TicketsAsync(tickets => tickets.ExecuteActionAsync<object>(PipelineWriteModel.Count, [2], null, new ActionOptions(), Token)));
            int trips = _rig.Script.RoundTrips;

            // --- Every mismatch is an authoring bug, refused before any round trip ---
            _ = await Assert.ThrowsAsync<InvalidOperationException>(() => TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Count, [2], null, new ActionOptions(), Token)));
            _ = await Assert.ThrowsAsync<InvalidOperationException>(() => TicketsAsync(tickets => tickets.ExecuteActionAsync<int>(PipelineWriteModel.Close, [2], null, new ActionOptions(), Token)));
            _ = await Assert.ThrowsAsync<InvalidOperationException>(() => TicketsAsync(tickets => tickets.ExecuteActionAsync<string>(PipelineWriteModel.Count, [2], null, new ActionOptions(), Token)));
            _ = await Assert.ThrowsAsync<InvalidOperationException>(() => TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close + "-not", [2], null, new ActionOptions(), Token)));
            Assert.Equal(trips, _rig.Script.RoundTrips);
        }

        [Fact]
        public async Task A_single_target_action_called_with_other_than_one_id_is_refused_before_any_round_trip()
        {
            InvalidOperationException two = await Assert.ThrowsAsync<InvalidOperationException>(
                () => TicketsAsync(tickets => tickets.ExecuteActionAsync<int>(PipelineWriteModel.Count, [1, 2], null, new ActionOptions(), Token)));
            _ = await Assert.ThrowsAsync<InvalidOperationException>(() => TicketsAsync(tickets => tickets.ExecuteActionAsync<int>(PipelineWriteModel.Count, [], null, new ActionOptions(), Token)));

            Assert.Contains("one id", two.Message, StringComparison.Ordinal);
            Assert.Equal(0, _rig.Script.RoundTrips);
        }

        // --- The arguments ---

        [Fact]
        public async Task Arguments_read_from_json_are_walked_by_their_attributes_and_each_failure_is_reported_under_Arguments()
        {
            PwRename? received = null;
            _hooks.Rename = (_, arguments) =>
            {
                received = arguments;
                return Task.CompletedTask;
            };

            // --- JSON reads as the record under the platform's options ---
            _ = await RenameAsync(Json(/*lang=json,strict*/ """{ "name": "Short", "priority": 3 }"""));
            Assert.Equal(new PwRename { Name = "Short", Priority = 3 }, received);

            // --- A record passed as itself is walked alike ---
            ValidationException invalid = await Assert.ThrowsAsync<ValidationException>(() => RenameAsync(Json(/*lang=json,strict*/ """{ "name": "Too long", "priority": 12 }""")));
            Assert.Equal([$"Arguments.Name {ValidationCodes.MaxLength}", $"Arguments.Priority {ValidationCodes.Range}"], Lines(invalid));
            ValidationException missing = await Assert.ThrowsAsync<ValidationException>(() => RenameAsync(new PwRename { Priority = 2 }));
            Assert.Equal([$"Arguments.Name {ValidationCodes.Required}"], Lines(missing));

            // --- A shape that does not read, none where some are taken, some where none are: the caller's mistake ---
            _ = await Assert.ThrowsAsync<BadRequestException>(() => RenameAsync(Json(/*lang=json,strict*/ """{ "name": 5 }""")));
            _ = await Assert.ThrowsAsync<BadRequestException>(() => RenameAsync(null));
            _ = await Assert.ThrowsAsync<BadRequestException>(() => RenameAsync(Json("null")));
            _ = await Assert.ThrowsAsync<BadRequestException>(
                () => TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], Json(/*lang=json,strict*/ """{ "name": "x" }"""), new ActionOptions(), Token)));
            _ = await Assert.ThrowsAsync<InvalidOperationException>(
                () => TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], new PwRename(), new ActionOptions(), Token)));

            // The refusals came before any round trip; only the first rename ran.
            Assert.Equal(2, _rig.Script.RoundTrips);
        }

        [Fact]
        public async Task Arguments_that_name_a_multilingual_group_are_refused_with_the_reason_and_the_members_path()
        {
            BadRequestException refused = await Assert.ThrowsAsync<BadRequestException>(() => RenameAsync(Json(/*lang=json,strict*/ """{ "name": "Short", "priority": 3, "title": "T" }""")));

            Assert.Equal(("localized-member", "arguments.title"), (refused.Arguments["reason"], refused.Arguments["path"]));
            Assert.Contains("'title1', 'title2' and 'title3'", refused.Detail, StringComparison.Ordinal);
            Assert.Equal(0, _rig.Script.RoundTrips);
        }

        // --- The method and its persist ---

        [Fact]
        public async Task A_method_awaiting_its_persist_parks_while_round_trip_2_is_sent_and_then_reads_the_results_of_its_appends()
        {
            RawResult answered = new([]);
            _ = _rig.Script.OnSql(_ => answered);
            bool resumed = false;
            bool? resumedWhenSent = null;
            _ = _rig.Script.OnExecute((batch, _) =>
            {
                if (batch.Purpose == BatchPurpose.Persist)
                {
                    resumedWhenSent = resumed;
                }

                return Task.CompletedTask;
            });
            RawResult? read = null;
            _hooks.Close = async context =>
            {
                await context.Loader.LoadAsync();
                BatchResult<RawResult> appended = context.Batch.Sql($"SELECT {"closed"};", SqlOptions.None);
                context.Update(new Dictionary<string, object?> { [nameof(PwTicket.Name)] = "closed" });
                await context.PersistAsync();
                resumed = true;
                read = appended.Value;
            };

            _ = await TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], null, new ActionOptions(), Token));

            // --- The persist was sent while the method waited; it resumed after the commit ---
            Assert.Equal(false, resumedWhenSent);
            Assert.True(resumed);
            Assert.Same(answered, read);
            Assert.Equal([BatchPurpose.Validate, BatchPurpose.Persist], _rig.Script.Batches.Select(static batch => batch.Purpose));
        }

        // The four things a flow composes or reports, each as a method does it.
        /// <summary>The writes and the error a method may still make while it holds a wait it has not awaited.</summary>
        public static TheoryData<string> Compositions => ["save", "update", "append", "error", "warning"];

        [Theory]
        [MemberData(nameof(Compositions))]
        public async Task What_a_method_composes_after_obtaining_the_wait_and_awaiting_another_system_belongs_to_the_action(string composition)
        {
            bool? sentBefore = null;
            _hooks.Close = async context =>
            {
                await context.Loader.LoadAsync();

                // --- The wait is obtained first, then another system answers slowly ---
                PersistAwaitable persisted = context.PersistAsync();
                Assert.False(persisted.GetAwaiter().IsCompleted);
                await Task.Delay(TimeSpan.FromMilliseconds(150), Token);
                sentBefore = _rig.Script.Batches.Any(static batch => batch.Purpose == BatchPurpose.Persist);
                ComposeOn(context, composition);
                await persisted;
            };

            Task<EntitiesResult<PwTicket>> run = TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], null, new ActionOptions(), Token));

            // --- An error or a warning abandons the action unsent; a write is in the one persist batch ---
            if (composition is "error" or "warning")
            {
                await AssertRefusedAsync(run, composition);
                Assert.All(_rig.Script.Batches, static batch => Assert.Equal(BatchPurpose.Validate, batch.Purpose));
                Assert.Empty(_hooks.Outcomes);
            }
            else
            {
                Assert.Equal([1L], (await run).Ids);
                ScriptedBatch persist = Assert.Single(_rig.Script.Batches, static batch => batch.Purpose == BatchPurpose.Persist);
                Assert.True(persist.IsExecuted);
                _ = Assert.Single(persist.Of(composition switch { "save" => ScriptedKind.Save, "update" => ScriptedKind.Update, _ => ScriptedKind.Sql }));
                _ = Assert.Single(_hooks.Outcomes);
            }

            Assert.Equal(false, sentBefore);
            Assert.DoesNotContain(_rig.Services.GetFakeLogCollector().GetSnapshot(), static record => record.Id.Name == "ActionComposedAfterPersisted");
        }

        [Theory]
        [MemberData(nameof(Compositions))]
        public async Task What_a_hook_composes_after_obtaining_the_wait_and_awaiting_another_system_belongs_to_the_action(string composition)
        {
            _hooks.ValidateAction = async (_, context) =>
            {
                await context.Loader.LoadAsync();
                PersistAwaitable persisted = context.PersistAsync();
                await Task.Delay(TimeSpan.FromMilliseconds(150), Token);
                ComposeOn(context, composition);
                await persisted;
            };

            Task<EntitiesResult<PwTicket>> run = TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], null, new ActionOptions(), Token));

            if (composition is "error" or "warning")
            {
                await AssertRefusedAsync(run, composition);
                Assert.DoesNotContain(_rig.Script.Batches, static batch => batch.Purpose == BatchPurpose.Persist);
            }
            else
            {
                _ = await run;
                ScriptedBatch persist = Assert.Single(_rig.Script.Batches, static batch => batch.Purpose == BatchPurpose.Persist);
                _ = Assert.Single(persist.Of(composition switch { "save" => ScriptedKind.Save, "update" => ScriptedKind.Update, _ => ScriptedKind.Sql }));
            }
        }

        [Fact]
        public async Task A_method_holding_the_wait_may_still_load_and_one_never_awaiting_it_persists_when_it_returns()
        {
            _hooks.Close = async context =>
            {
                PersistAwaitable persisted = context.PersistAsync();
                await context.Loader.LoadAsync();
                context.Update(new Dictionary<string, object?> { [nameof(PwTicket.Name)] = context.Entities[0].Name });
                _ = persisted;
            };

            EntitiesResult<PwTicket> closed = await TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], null, new ActionOptions(), Token));

            Assert.Equal([1L], closed.Ids);
            Assert.Equal([BatchPurpose.Validate, BatchPurpose.Persist], _rig.Script.Batches.Select(static batch => batch.Purpose));
            _ = Assert.Single(_rig.Script.Batches[1].Of(ScriptedKind.Update));
        }

        [Fact]
        public async Task Two_flows_of_a_method_awaiting_the_persist_both_resume_once_it_committed()
        {
            int resumed = 0;
            _hooks.Close = async context =>
            {
                await context.Loader.LoadAsync();
                context.Update(new Dictionary<string, object?> { [nameof(PwTicket.Name)] = "closed" });
                await Task.WhenAll(ResumeAsync(context), ResumeAsync(context));
            };

            _ = await TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], null, new ActionOptions(), Token));

            Assert.Equal(2, resumed);
            _ = Assert.Single(_rig.Script.Batches[1].Of(ScriptedKind.Update));

            async Task ResumeAsync(ActionContext<PwTicket, int> context)
            {
                await context.PersistAsync();
                _ = Interlocked.Increment(ref resumed);
            }
        }

        [Fact]
        public async Task A_method_loading_beside_a_child_flow_that_awaits_the_persist_is_refused_at_the_load_and_the_action_sends_no_persist()
        {
            _hooks.Close = async context =>
            {
                Task child = WaitAsync(context);
                await context.Loader.LoadAsync();
                await child;
            };

            InvalidOperationException refused = await Assert.ThrowsAsync<InvalidOperationException>(
                () => TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], null, new ActionOptions(), Token)));

            Assert.Contains("after it left the validation rounds", refused.Message, StringComparison.Ordinal);
            Assert.All(_rig.Script.Batches, static batch => Assert.Equal(BatchPurpose.Validate, batch.Purpose));
            Assert.Empty(_hooks.Outcomes);
        }

        [Fact]
        public async Task Awaiting_the_persist_while_another_flow_of_the_task_is_parked_at_a_load_is_refused_and_the_action_sends_no_persist()
        {
            InvalidOperationException? seen = null;
            _hooks.Close = async context =>
            {
                Task load = context.Loader.LoadAsync();
                try
                {
                    await context.PersistAsync();
                }
                catch (InvalidOperationException refusal)
                {
                    seen = refusal;
                    throw;
                }

                await load;
            };

            InvalidOperationException refused = await Assert.ThrowsAsync<InvalidOperationException>(
                () => TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], null, new ActionOptions(), Token)));

            Assert.Contains("while another of its flows was waiting", refused.Message, StringComparison.Ordinal);
            Assert.Same(refused, seen);
            Assert.DoesNotContain(_rig.Script.Batches, static batch => batch.Purpose == BatchPurpose.Persist);
        }

        [Theory]
        [MemberData(nameof(Compositions))]
        public async Task A_method_composing_beside_a_child_flow_that_awaits_the_persist_abandons_the_action_unsent(string composition)
        {
            _hooks.Close = async context =>
            {
                await context.Loader.LoadAsync();
                Task child = WaitAsync(context);
                ComposeOn(context, composition);
                await child;
            };

            Task<EntitiesResult<PwTicket>> run = TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], null, new ActionOptions(), Token));

            // --- A write is refused where it is composed; an error or a warning fails the action as any does ---
            if (composition is "error" or "warning")
            {
                await AssertRefusedAsync(run, composition);
            }
            else
            {
                InvalidOperationException refused = await Assert.ThrowsAsync<InvalidOperationException>(() => run);
                Assert.Contains("awaited PersistAsync and then composed more", refused.Message, StringComparison.Ordinal);
            }

            Assert.All(_rig.Script.Batches, static batch => Assert.Equal(BatchPurpose.Validate, batch.Purpose));
            Assert.Empty(_hooks.Outcomes);
        }

        [Fact]
        public async Task A_write_or_an_error_from_a_flow_beside_one_that_awaits_the_persist_is_raised_after_the_commit_that_went_without_it()
        {
            // The late flows await the persist batch's execution: they compose once it was sent.
            TaskCompletionSource sent = new(TaskCreationOptions.RunContinuationsAsynchronously);
            _ = _rig.Script.OnExecute((batch, cancellationToken) =>
            {
                if (batch.Purpose == BatchPurpose.Persist)
                {
                    _ = sent.TrySetResult();
                }

                return Task.CompletedTask;
            });
            const string Refused = "awaited PersistAsync and then composed more";

            // --- The method beside a waiting child, the service's hook beside one, a child of the
            // waiting method nobody awaits, and the method reporting an error or raising a warning ---
            (Func<ActionContext<PwTicket, int>, Task> Close, Func<string, ActionContext<PwTicket, int>, Task>? Hook, string Message)[] runs =
            [
                (context => LateAsync(context, "update"), null, Refused),
                (static _ => Task.CompletedTask, (_, context) => LateAsync(context, "update"), Refused),
                (async context =>
                {
                    await context.Loader.LoadAsync();
                    TaskCompletionSource composed = new(TaskCreationOptions.RunContinuationsAsynchronously);
                    _ = Task.Run(async () =>
                    {
                        try
                        {
                            await sent.Task;
                            ComposeOn(context, "update");
                        }
                        finally
                        {
                            _ = composed.TrySetResult();
                        }
                    });
                    await context.PersistAsync();
                    await composed.Task;
                }, null, Refused),
                (context => LateAsync(context, "error"), null, "reported a validation error after the validation rounds ended"),
                (context => LateAsync(context, "warning"), null, "raised a warning nobody confirmed after the validation rounds ended"),
            ];

            // --- Each: the persist committed without it, and it is raised, never success ---
            for (int run = 0; run < runs.Length; run++)
            {
                sent = new(TaskCreationOptions.RunContinuationsAsynchronously);
                (_hooks.Close, _hooks.ValidateAction, string message) = runs[run];

                InvalidOperationException refused = await Assert.ThrowsAsync<InvalidOperationException>(
                    () => TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], null, new ActionOptions(), Token)));

                Assert.Contains(message, refused.Message, StringComparison.Ordinal);
                Assert.Equal(run + 1, _hooks.Outcomes.Count);
                Assert.Equal(run + 1, _rig.Services.GetFakeLogCollector().GetSnapshot().Count(static record => record.Id.Name == "ActionComposedAfterPersisted" && record.Level == LogLevel.Error));
            }

            Assert.Equal(runs.Length, _rig.Script.Batches.Count(static batch => batch.Purpose == BatchPurpose.Persist && batch.IsExecuted));

            async Task LateAsync(ActionContext<PwTicket, int> context, string composition)
            {
                await context.Loader.LoadAsync();
                Task child = WaitAsync(context);
                await sent.Task;
                ComposeOn(context, composition);
                await child;
            }
        }

        [Fact]
        public async Task A_hook_flow_that_left_the_rounds_and_faulted_with_several_exceptions_abandons_the_action_unsent_with_one_of_them()
        {
            InvalidOperationException first = new("The first failure.");
            InvalidOperationException second = new("The second failure.");
            TaskCompletionSource release = new(TaskCreationOptions.RunContinuationsAsynchronously);
            Task? both = null;
            _hooks.ValidateAction = (action, context) =>
            {
                // A hook that is no async method: a flow of it awaits the persist, and it answers two that both fault.
                _ = WaitAsync(context);
                both = Task.WhenAll(FailAsync(release.Task, first), FailAsync(release.Task, second));
                return both;
            };
            _hooks.Close = async context =>
            {
                await context.Loader.LoadAsync();
                _ = release.TrySetResult();
                await both!.ContinueWith(static _ => { }, CancellationToken.None, TaskContinuationOptions.None, TaskScheduler.Default);
            };

            InvalidOperationException raised = await Assert.ThrowsAsync<InvalidOperationException>(
                () => TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], null, new ActionOptions(), Token)));

            // The aggregate's order follows the flows' completion, so either may come first.
            Assert.True(ReferenceEquals(first, raised) || ReferenceEquals(second, raised));
            Assert.All(_rig.Script.Batches, static batch => Assert.Equal(BatchPurpose.Validate, batch.Purpose));
            Assert.Empty(_hooks.Outcomes);

            static async Task FailAsync(Task wait, Exception failure)
            {
                await wait;
                throw failure;
            }
        }

        [Fact]
        public async Task Awaiting_the_persist_during_the_rounds_from_a_flow_that_carries_no_task_context_is_refused_rather_than_never_leaving_them()
        {
            _hooks.Close = async context =>
            {
                await context.Loader.LoadAsync();
                Task read;
                using (ExecutionContext.SuppressFlow())
                {
                    read = Task.Run(() => WaitAsync(context));
                }

                await read;
            };

            InvalidOperationException refused = await Assert.ThrowsAsync<InvalidOperationException>(
                () => TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], null, new ActionOptions(), Token)));

            Assert.Contains("carries no task's context", refused.Message, StringComparison.Ordinal);
            Assert.All(_rig.Script.Batches, static batch => Assert.Equal(BatchPurpose.Validate, batch.Purpose));
            Assert.Empty(_hooks.Outcomes);
        }

        [Fact]
        public async Task A_void_method_failing_after_the_commit_is_logged_and_the_action_answers_its_ids_while_a_value_method_loses_its_result()
        {
            InvalidOperationException late = new("The method failed after the commit.");
            _hooks.Close = async context =>
            {
                await context.Loader.LoadAsync();
                context.Update(new Dictionary<string, object?> { [nameof(PwTicket.Name)] = "closed" });
                await context.PersistAsync();
                throw late;
            };

            // --- No value of its own: the committed action answers its ids ---
            EntitiesResult<PwTicket> closed = await TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [2, 1], null, new ActionOptions(), Token));
            Assert.Equal([2L, 1L], closed.Ids);
            FakeLogRecord logged = Assert.Single(_rig.Services.GetFakeLogCollector().GetSnapshot(), static record => record.Id.Name == "ActionMethodFailedAfterCommit");
            Assert.Equal((LogLevel.Error, late), (logged.Level, logged.Exception));

            // --- A value of its own: nothing else answers it, so the caller learns the action committed ---
            _hooks.Count = async context =>
            {
                await context.PersistAsync();
                throw late;
            };
            CommittedResultLostException lost = await Assert.ThrowsAsync<CommittedResultLostException>(
                () => TicketsAsync(tickets => tickets.ExecuteActionAsync<int>(PipelineWriteModel.Count, [1], null, new ActionOptions(), Token)));
            Assert.Same(late, lost.InnerException);
            Assert.Equal(2, _hooks.Outcomes.Count);
            logged = Assert.Single(_rig.Services.GetFakeLogCollector().GetSnapshot(), static record => record.Id.Name == "CommittedResultLost");
            Assert.Equal((LogLevel.Error, late), (logged.Level, logged.Exception));
        }

        [Theory]
        [InlineData("invalid")]
        [InlineData("busy")]
        [InlineData("timeout")]
        public async Task A_value_methods_failure_after_the_commit_never_reads_as_one_the_caller_may_answer_by_sending_again(string kind)
        {
            Exception failure = kind switch
            {
                "invalid" => new ValidationException([new ValidationError(ValidationPath.Root, "Pw.Late", new Dictionary<string, object?>())]),
                "busy" => new DependencyUnavailableException("email", TimeSpan.FromSeconds(5), inner: null),
                _ => new TaskCanceledException("The remote call timed out."),
            };
            _hooks.Count = async context =>
            {
                await context.PersistAsync();
                throw failure;
            };

            CommittedResultLostException lost = await Assert.ThrowsAsync<CommittedResultLostException>(
                () => TicketsAsync(tickets => tickets.ExecuteActionAsync<int>(PipelineWriteModel.Count, [1], null, new ActionOptions(), Token)));

            Assert.Same(failure, lost.InnerException);
            _ = Assert.Single(_hooks.Outcomes);
        }

        [Fact]
        public async Task A_value_methods_failure_before_the_commit_is_raised_as_it_is()
        {
            InvalidOperationException early = new("The method failed before it persisted.");
            _hooks.Count = async context =>
            {
                await context.Loader.LoadAsync();
                throw early;
            };

            InvalidOperationException raised = await Assert.ThrowsAsync<InvalidOperationException>(
                () => TicketsAsync(tickets => tickets.ExecuteActionAsync<int>(PipelineWriteModel.Count, [1], null, new ActionOptions(), Token)));

            Assert.Same(early, raised);
            Assert.Empty(_hooks.Outcomes);
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public async Task A_cancellation_after_the_commit_is_a_lost_result_which_a_job_records_as_failed_and_never_runs_again(bool hostStopping)
        {
            using var caller = CancellationTokenSource.CreateLinkedTokenSource(Token);
            _hooks.Count = async context =>
            {
                await context.PersistAsync();
                await caller.CancelAsync();
                caller.Token.ThrowIfCancellationRequested();
                return 1;
            };

            CommittedResultLostException lost = await Assert.ThrowsAsync<CommittedResultLostException>(
                () => TicketsAsync(tickets => tickets.ExecuteActionAsync<int>(PipelineWriteModel.Count, [1], null, new ActionOptions(), caller.Token)));

            // --- The cancellation is the cause, no fault of the method's: it is logged as a warning ---
            _ = Assert.IsType<OperationCanceledException>(lost.InnerException, exactMatch: false);
            _ = Assert.Single(_hooks.Outcomes);
            FakeLogRecord logged = Assert.Single(_rig.Services.GetFakeLogCollector().GetSnapshot(), static record => record.Id.Name == "CommittedResultLost");
            Assert.Equal((LogLevel.Warning, lost.InnerException), (logged.Level, logged.Exception));

            // --- A job whose handler ran the action under its cancelled token: failed, neither released nor retried ---
            var ending = JobEnding.Of(lost, cancelled: true, hostStopping);
            Assert.Equal((JobEndingKind.Failed, JobErrorCodes.CommittedResultLost), (ending.Kind, ending.Error?.Code));
        }

        [Fact]
        public async Task A_method_awaiting_its_persist_sees_the_failure_that_kept_the_persist_from_running()
        {
            Exception? seen = null;
            _hooks.ValidateAction = static (_, context) =>
            {
                context.Errors.Add(ValidationPath.Root.Property("Ids").Index(0), "Pw.Closed");
                return Task.CompletedTask;
            };
            _hooks.Close = async context =>
            {
                await context.Loader.LoadAsync();
                try
                {
                    await context.PersistAsync();
                }
                catch (ValidationException failure)
                {
                    seen = failure;
                }
            };

            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(
                () => TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], null, new ActionOptions(), Token)));

            Assert.Equal(["Ids[0] Pw.Closed"], Lines(refused));
            await WaitForAsync(() => seen is not null);
            Assert.Same(refused, seen);
            Assert.All(_rig.Script.Batches, static batch => Assert.Equal(BatchPurpose.Validate, batch.Purpose));
        }

        [Fact]
        public async Task A_failed_action_is_raised_only_once_the_method_waiting_for_its_persist_has_answered_the_failure()
        {
            bool compensated = false;
            _hooks.ValidateAction = static (_, context) =>
            {
                context.Errors.Add(ValidationPath.Root.Property("Ids").Index(0), "Pw.Closed");
                return Task.CompletedTask;
            };
            _hooks.Close = async context =>
            {
                await context.Loader.LoadAsync();
                try
                {
                    await context.PersistAsync();
                }
                catch (ValidationException)
                {
                    // Work of its own on the failure, such as undoing a remote call, that takes a while.
                    await Task.Delay(TimeSpan.FromMilliseconds(100), Token);
                    compensated = true;
                    throw;
                }
            };

            _ = await Assert.ThrowsAsync<ValidationException>(
                () => TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], null, new ActionOptions(), Token)));

            // --- The method's answer to the failure finished before the caller saw it ---
            Assert.True(compensated);
        }

        [Fact]
        public async Task A_partial_failure_persists_what_the_method_composed_then_is_rethrown_once_committed()
        {
            PartialFailureException partial = new("Pw.Partial", new { Closed = 1 }, ["2"]);
            _hooks.Close = async context =>
            {
                await context.Loader.LoadAsync();
                context.Update(new Dictionary<string, object?> { [nameof(PwTicket.Name)] = "partly" });
                throw partial;
            };

            PartialFailureException thrown = await Assert.ThrowsAsync<PartialFailureException>(
                () => TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1, 2], null, new ActionOptions(), Token)));

            Assert.Same(partial, thrown);
            ScriptedBatch persist = _rig.Script.Batches[^1];
            Assert.True(persist.Purpose == BatchPurpose.Persist && persist.IsExecuted);
            Assert.Single(persist.Of(ScriptedKind.Update));
            Assert.Single(_hooks.Outcomes);
        }

        /// <summary>A flow of its own that awaits the action's persist, beside whatever its caller does next.</summary>
        /// <param name="context">The action's context.</param>
        /// <returns>A task that completes once the persist committed.</returns>
        private static async Task WaitAsync(ActionContext<PwTicket, int> context)
        {
            await context.PersistAsync();
        }

        /// <summary>Asserts an action was refused by the error or the warning <see cref="ComposeOn" /> reported.</summary>
        /// <param name="run">The action's run.</param>
        /// <param name="composition">Which: <c>error</c> or <c>warning</c>.</param>
        /// <returns>A task that completes when the assertion holds.</returns>
        private static async Task AssertRefusedAsync(Task run, string composition)
        {
            if (composition == "error")
            {
                ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => run);
                Assert.Equal(["Ids[0] Pw.Late"], Lines(refused));
                return;
            }

            ConfirmationRequiredException asked = await Assert.ThrowsAsync<ConfirmationRequiredException>(() => run);
            Assert.Equal(PipelineWriteModel.Reopen, Assert.Single(asked.Requests).Key);
        }

        /// <summary>Composes one write, reports one error, or raises one warning, on an action's context.</summary>
        /// <param name="context">The action's context, its targets loaded.</param>
        /// <param name="composition">Which: <c>save</c>, <c>update</c>, <c>append</c>, <c>error</c> or <c>warning</c>.</param>
        private void ComposeOn(ActionContext<PwTicket, int> context, string composition)
        {
            switch (composition)
            {
                case "save":
                    context.Save([context.Entities[0]]);
                    break;
                case "update":
                    context.Update(new Dictionary<string, object?> { [nameof(PwTicket.Name)] = "late" });
                    break;
                case "append":
                    _ = context.Batch.Sql($"SELECT {"late"};", SqlOptions.None);
                    break;
                case "warning":
                    _confirmations!.Require(PipelineWriteModel.Reopen, [context.Ids[0]]);
                    break;
                default:
                    context.Errors.Add(ValidationPath.Root.Property("Ids").Index(0), "Pw.Late");
                    break;
            }
        }

        // --- A commit whose response was lost ---

        [Fact]
        public async Task A_proven_commit_answers_a_delete_with_its_ids_and_an_action_with_its_ids_alone_once_its_method_cannot_read_what_it_appended()
        {
            FailPersist(new DataAccessAmbiguousException(new TimeoutException("The connection dropped."), CommitVerdict.Committed));

            // --- A delete: the ids it was asked to delete answer it ---
            AffectedResult deleted = await LabelsAsync(labels => labels.DeleteByIdsAsync([1, 2], null, Token));
            Assert.Equal(2, deleted.Count);

            // --- An action whose method reads a result the lost batch never answered: logged, and the ids answer it ---
            _hooks.Close = async context =>
            {
                await context.Loader.LoadAsync();
                BatchResult<RawResult> appended = context.Batch.Sql($"SELECT {"closed"};", SqlOptions.None);
                context.Update(new Dictionary<string, object?> { [nameof(PwTicket.Name)] = "closed" });
                await context.PersistAsync();
                _ = appended.Value;
            };
            EntitiesResult<PwTicket> closed = await TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [2, 1], null, new ActionOptions(), Token));

            Assert.Equal([2L, 1L], closed.Ids);
            Assert.Empty(closed.Entities);
            _ = Assert.Single(_hooks.Outcomes);
            FakeLogRecord logged = Assert.Single(_rig.Services.GetFakeLogCollector().GetSnapshot(), static record => record.Id.Name == "ActionMethodFailedAfterCommit");
            Assert.Equal(LogLevel.Error, logged.Level);
        }

        [Fact]
        public async Task A_proven_commit_of_a_delete_or_an_action_runs_the_announcements_its_participant_registered_once()
        {
            List<string> announced = [];
            _hooks.Contribute = context =>
            {
                string operation = context is DeletePersistContext<PwTicket> ? "delete" : "action";
                Assert.IsAssignableFrom<IBatchProvenCommit>(context.Batch).OnCommitProven(() => announced.Add(operation));
                return Task.CompletedTask;
            };
            _hooks.Close = async context =>
            {
                await context.Loader.LoadAsync();
                context.Update(new Dictionary<string, object?> { [nameof(PwTicket.Name)] = "closed" });
            };
            FailPersist(new DataAccessAmbiguousException(new TimeoutException("The connection dropped."), CommitVerdict.Committed));

            // --- A delete, then an action: each batch's announcement once, after the probe proved it ---
            AffectedResult deleted = await TicketsAsync(tickets => tickets.DeleteByIdsAsync([2, 1], null, Token));
            Assert.Equal(["delete"], announced);
            EntitiesResult<PwTicket> closed = await TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], null, new ActionOptions(), Token));

            Assert.Equal(2, deleted.Count);
            Assert.Equal([1L], closed.Ids);
            Assert.Equal(["delete", "action"], announced);
        }

        [Fact]
        public async Task A_proven_commit_says_the_result_of_a_method_answering_a_value_of_its_own_is_lost_and_an_unproven_one_asks_the_caller_to_reload()
        {
            FailPersist(new DataAccessAmbiguousException(new TimeoutException("The connection dropped."), CommitVerdict.Committed));
            _hooks.Count = async context =>
            {
                BatchResult<RawResult> appended = context.Batch.Sql($"SELECT {"counted"};", SqlOptions.None);
                await context.PersistAsync();
                return appended.Value.ResultSets.Count;
            };

            // --- The method has no value to answer with once it failed, and the action committed ---
            CommittedResultLostException lost = await Assert.ThrowsAsync<CommittedResultLostException>(
                () => TicketsAsync(tickets => tickets.ExecuteActionAsync<int>(PipelineWriteModel.Count, [1], null, new ActionOptions(), Token)));
            _ = Assert.IsType<InvalidOperationException>(lost.InnerException);
            _ = Assert.Single(_hooks.Outcomes);

            // --- The same method whose commit nothing proved: the outcome is unknown, never a lost result ---
            FailPersist(new DataAccessAmbiguousException(new TimeoutException("The connection dropped."), CommitVerdict.Unknown));
            DependencyUnavailableException unknown = await Assert.ThrowsAsync<DependencyUnavailableException>(
                () => TicketsAsync(tickets => tickets.ExecuteActionAsync<int>(PipelineWriteModel.Count, [1], null, new ActionOptions(), Token)));
            Assert.True(unknown.IsCommitUnknown);
            _ = Assert.Single(_hooks.Outcomes);

            // --- A commit the probe cannot prove: the caller reloads to learn the outcome ---
            FailPersist(new DataAccessAmbiguousException(new TimeoutException("The connection dropped."), CommitVerdict.Unknown));
            DependencyUnavailableException unavailable = await Assert.ThrowsAsync<DependencyUnavailableException>(
                () => LabelsAsync(labels => labels.DeleteByIdsAsync([1], null, Token)));
            Assert.Equal(("database", "commit-unknown", null), (unavailable.Dependency, unavailable.Code, unavailable.RetryAfter));
        }

        [Theory]
        [InlineData(CommitVerdict.Unknown, false)]
        [InlineData(CommitVerdict.NotCommitted, true)]
        public async Task A_method_is_told_its_action_ended_uncommitted_only_when_the_commit_is_known_to_have_failed(CommitVerdict verdict, bool told)
        {
            List<Exception> failures = [];
            _hooks.Count = async context =>
            {
                context.OnUncommitted(failures.Add);
                _ = context.Batch.Sql($"SELECT {"counted"};", SqlOptions.None);
                await context.PersistAsync();
                return 1;
            };
            FailPersist(new DataAccessAmbiguousException(new TimeoutException("The connection dropped."), verdict));

            DependencyUnavailableException ended = await Assert.ThrowsAsync<DependencyUnavailableException>(
                () => TicketsAsync(tickets => tickets.ExecuteActionAsync<int>(PipelineWriteModel.Count, [1], null, new ActionOptions(), Token)));

            Assert.Equal(told ? 1 : 0, failures.Count);
            Assert.Equal(!told, ended.IsCommitUnknown);
        }

        [Theory]
        [InlineData(null, true)]
        [InlineData(CommitVerdict.Committed, true)]
        [InlineData(CommitVerdict.Unknown, false)]
        public async Task An_action_that_changes_data_is_noted_in_its_scope_once_its_commit_is_known_and_a_delete_is_not(CommitVerdict? verdict, bool noted)
        {
            _hooks.Close = static context =>
            {
                context.Update(new Dictionary<string, object?> { [nameof(PwTicket.Name)] = "closed" });
                return Task.CompletedTask;
            };

            // --- A delete commits too, but is no action ---
            await using AsyncServiceScope scope = _rig.Scope();
            PwTicketService tickets = scope.ServiceProvider.GetRequiredService<PwTicketService>();
            WriteFrames frames = scope.ServiceProvider.GetRequiredService<WriteFrames>();
            _ = await tickets.DeleteByIdsAsync([2], null, Token);
            Assert.False(frames.ActionCommitted);

            if (verdict is CommitVerdict lost)
            {
                FailPersist(new DataAccessAmbiguousException(new TimeoutException("The connection dropped."), lost));
            }

            _ = await Record.ExceptionAsync(() => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], null, new ActionOptions(), Token));
            Assert.Equal(noted, frames.ActionCommitted);
        }

        // --- A visible load of an entity no securable guards ---

        [Fact]
        public async Task A_delete_or_an_action_finds_rows_of_an_unguarded_entity_only_through_the_reference_it_names()
        {
            List<int[]> found = [];
            _hooks.ValidateDelete = context => LoadAsync(context.Loader);
            _hooks.ValidateAction = (_, context) => LoadAsync(context.Loader);

            _ = await TicketsAsync(tickets => tickets.DeleteByIdsAsync([1], null, Token));
            _ = await TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], null, new ActionOptions(), Token));

            // --- Each writes no seal and saves no reference, though its stack declares one open ---
            Assert.Equal([[], [9], [], [9]], found);

            async Task LoadAsync(IContextLoader loader)
            {
                var filter = FilterTree.Leaf("Name != 'x'");
                ContextRef<IReadOnlyList<PwSeal>> plain = loader.Visible<PwSeal>(filter);
                ContextRef<IReadOnlyList<PwSeal>> through = loader.Visible<PwSeal, PwTicket>(nameof(PwTicket.SealId), filter);
                await loader.LoadAsync();
                found.Add([.. plain.Value.Select(static seal => seal.Id)]);
                found.Add([.. through.Value.Select(static seal => seal.Id)]);
            }
        }

        // --- A re-entered persist ---

        [Theory]
        [InlineData(TargetWrite.Update, true)]
        [InlineData(TargetWrite.ConditionalUpdate, false)]
        [InlineData(TargetWrite.SaveAndUpdate, false)]
        [InlineData(TargetWrite.StatementAlone, false)]
        public async Task An_action_recomposed_for_other_filters_commits_only_when_its_update_checks_every_target_again_before_any_write(TargetWrite write, bool commits)
        {
            // --- The targets are loaded and counted under one pair of filters, the persist composed for another ---
            Grant(read: "Name != 'hidden'", write: "Name != 'locked'");
            _granted = 1;
            _hooks.Close = async context =>
            {
                await context.Loader.LoadAsync();
                Dictionary<string, object?> assignments = new() { [nameof(PwTicket.Name)] = "closed" };
                switch (write)
                {
                    case TargetWrite.Update:
                        context.Update(assignments);
                        break;
                    case TargetWrite.ConditionalUpdate:
                        context.Update(assignments, FilterTree.Leaf("Name = 'open'"));
                        break;
                    case TargetWrite.SaveAndUpdate:
                        context.Save([context.Entities[0]]);
                        context.Update(assignments);
                        break;
                    case TargetWrite.StatementAlone:
                        _ = context.Batch.Sql($"SELECT {"stated"};", SqlOptions.None);
                        break;
                    default:
                        throw new ArgumentOutOfRangeException(nameof(write));
                }
            };
            _hooks.Contribute = Once(() => _rig.GrantOnRecompose(Grants(read: "Name != 'secret'", write: "Name != 'sealed'")));

            Task<EntitiesResult<PwTicket>> closing = TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], null, new ActionOptions { ReturnEntities = false }, Token));

            if (commits)
            {
                Assert.Equal([1L], (await closing).Ids);
                Assert.True(_rig.Script.Batches[^1].IsExecuted);
            }
            else
            {
                StaleContextException stale = await Assert.ThrowsAsync<StaleContextException>(() => closing);
                Assert.Equal(VersionTagNames.Permissions, Assert.Single(stale.Dependencies).Name);
                Assert.False(_rig.Script.Batches[^1].IsExecuted);
            }
        }

        [Fact]
        public async Task An_action_recomposed_for_a_moved_tag_re_runs_its_hook_in_memory_replays_its_method_and_participant_and_names_its_tables_alike()
        {
            int validated = 0;
            _hooks.ValidateAction = async (_, context) =>
            {
                validated++;
                await context.Loader.LoadAsync();
            };
            int invoked = 0;
            RawResult? read = null;
            _hooks.Close = async context =>
            {
                invoked++;
                await context.Loader.LoadAsync();
                SqlIdentifier users = context.Batch.Tvp<IdList>([new() { Id = 7 }]);
                BatchResult<RawResult> appended = context.Batch.Sql($"SELECT [Id] FROM {users};", new SqlOptions(userIds: users));
                context.Update(new Dictionary<string, object?> { [nameof(PwTicket.Name)] = "closed" });
                await context.PersistAsync();
                read = appended.Value;
            };
            int contributed = 0;
            _hooks.Contribute = context =>
            {
                if (++contributed == 1)
                {
                    _rig.GrantOnRecompose(Grants());
                }

                return Task.CompletedTask;
            };
            Dictionary<int, RawResult> answers = [];
            _ = _rig.Script.OnSql(statement => answers[statement.Batch.Number] = new RawResult([]));

            EntitiesResult<PwTicket> closed = await TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Close, [1], null, new ActionOptions(), Token));

            // --- The hook twice, the second time in memory; the method and the participant once ---
            Assert.Equal([1L], closed.Ids);
            Assert.Equal((2, 1, 1), (validated, invoked, contributed));
            Assert.Equal([BatchPurpose.Validate, BatchPurpose.Persist, BatchPurpose.Persist], _rig.Script.Batches.Select(static batch => batch.Purpose));
            (ScriptedBatch refused, ScriptedBatch committed) = (_rig.Script.Batches[1], _rig.Script.Batches[2]);
            Assert.True(refused.IsRefused && committed.IsExecuted && !committed.IsRefused);

            // --- The method's statements replayed once into each batch, its table under one name ---
            Assert.Equal(refused.Statements.Select(static statement => statement.Kind), committed.Statements.Select(static statement => statement.Kind));
            _ = Assert.Single(refused.Of(ScriptedKind.Tvp), static statement => statement.Name == "@tm_rec0_t");
            _ = Assert.Single(committed.Of(ScriptedKind.Tvp), static statement => statement.Name == "@tm_rec0_t");
            Assert.Single(committed.Of(ScriptedKind.Sql));
            Assert.Single(committed.Of(ScriptedKind.Update));

            // --- The method read the result of the batch that committed ---
            Assert.Same(answers[committed.Number], read);
            _ = Assert.Single(_hooks.Outcomes);
        }

        // --- Which stacks need the validation round ---

        [Fact]
        public async Task Only_an_overridden_hook_of_the_service_or_of_a_component_sends_a_delete_or_a_built_in_action_through_the_validation_round()
        {
            await using AsyncServiceScope scope = _rig.Scope();
            EntityService<PwLabel, int> labels = scope.ServiceProvider.GetRequiredService<EntityService<PwLabel, int>>();
            PwTicketService tickets = scope.ServiceProvider.GetRequiredService<PwTicketService>();

            // --- The service: the platform's default overrides nothing; the tickets' overrides both ---
            Assert.False(HookOverrides.ValidatesDeletes(labels, []));
            Assert.False(HookOverrides.ValidatesActions(labels, []));
            Assert.True(HookOverrides.ValidatesDeletes(tickets, []));
            Assert.True(HookOverrides.ValidatesActions(tickets, []));

            // --- A component: only the hook it implements counts ---
            Assert.False(HookOverrides.ValidatesDeletes(labels, [new PwSaveOnlyValidator(), new PwActionValidator()]));
            Assert.True(HookOverrides.ValidatesDeletes(labels, [new PwSaveOnlyValidator(), new PwDeleteValidator()]));
            Assert.False(HookOverrides.ValidatesActions(labels, [new PwDeleteValidator()]));
            Assert.True(HookOverrides.ValidatesActions(labels, [new PwActionValidator()]));
        }

        // --- Action helpers ---

        /// <summary>Renames ticket 1 with the arguments given.</summary>
        /// <param name="arguments">The arguments: the record, its JSON, or null.</param>
        /// <returns>The action's answer.</returns>
        private Task<EntitiesResult<PwTicket>> RenameAsync(object? arguments)
        {
            return TicketsAsync(tickets => tickets.ExecuteActionAsync(PipelineWriteModel.Rename, [1], arguments, new ActionOptions(), Token));
        }

        /// <summary>Parses JSON text.</summary>
        /// <param name="text">The text.</param>
        /// <returns>The element.</returns>
        private static JsonElement Json(string text)
        {
            using var document = JsonDocument.Parse(text);
            return document.RootElement.Clone();
        }

        /// <summary>Waits, briefly, for a flow the operation left running to reach a state.</summary>
        /// <param name="reached">Whether the state is reached.</param>
        /// <returns>A task that completes once it is.</returns>
        private static async Task WaitForAsync(Func<bool> reached)
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(Token);
            timeout.CancelAfter(TimeSpan.FromSeconds(10));
            while (!reached())
            {
                await Task.Delay(10, timeout.Token);
            }
        }
    }
}
