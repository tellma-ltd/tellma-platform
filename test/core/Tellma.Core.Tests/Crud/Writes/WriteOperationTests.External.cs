// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Data;

namespace Tellma.Core.Tests.Crud.Writes
{
    // An action whose method calls another system between the two round trips: the request cancelled
    // before the call, during it and after its answer, the server's own limit on the finish, and a
    // persist composed again once the request is gone.
    public sealed partial class WriteOperationTests
    {
        [Fact]
        public async Task A_request_cancelled_once_the_external_call_answered_still_persists_under_the_runs_own_token()
        {
            using CancellationTokenSource request = new();
            DataCancellation? data = null;
            (CancellationToken Batch, CancellationToken Scope)? persisted = null;
            _ = _rig.Script.OnExecute((batch, token) =>
            {
                if (batch.Purpose == BatchPurpose.Persist)
                {
                    persisted = (token, data!.Token);
                }

                return Task.CompletedTask;
            });
            (CancellationToken Before, CancellationToken After, CancellationToken Committed) seen = default;
            _hooks.Close = async context =>
            {
                await context.Loader.LoadAsync();
                Assert.True(await context.ValidatedAsync());
                seen.Before = context.CancellationToken;
                context.BeginExternalOperation();
                await request.CancelAsync();
                seen.After = context.CancellationToken;

                // A round after the answer runs too.
                _ = context.Loader.Sql($"SELECT {1};", SqlOptions.None);
                await context.Loader.LoadAsync();
                Close(context);
                await context.PersistAsync();
                seen.Committed = context.CancellationToken;
            };

            await using AsyncServiceScope scope = _rig.Scope();
            data = scope.ServiceProvider.GetRequiredService<DataCancellation>();
            data.Token = request.Token;
            EntitiesResult<PwTicket> closed = await CloseAsync(scope, request.Token);

            Assert.Equal([1L], closed.Ids);
            Assert.Equal([BatchPurpose.Validate, BatchPurpose.Validate, BatchPurpose.Persist], _rig.Script.Batches.Select(static batch => batch.Purpose));
            Assert.True(_rig.Script.Batches[^1].IsExecuted);

            // --- The method saw the request's token, the run's, then none; the persist ran under the run's ---
            Assert.Equal(request.Token, seen.Before);
            Assert.NotEqual(request.Token, seen.After);
            Assert.Equal((seen.After, seen.After), persisted);
            Assert.Equal(CancellationToken.None, seen.Committed);

            // --- The scope is the request's again ---
            Assert.Equal(request.Token, data.Token);
        }

        [Theory]
        [InlineData(true)]
        [InlineData(false)]
        public async Task A_request_cancelled_before_the_external_call_or_ending_it_unanswered_writes_nothing(bool before)
        {
            using CancellationTokenSource request = new();
            bool called = false;
            _hooks.Close = async context =>
            {
                await context.Loader.LoadAsync();
                CancellationToken caller = context.CancellationToken;
                if (before)
                {
                    await request.CancelAsync();
                }

                context.BeginExternalOperation();
                called = true;
                await request.CancelAsync();
                caller.ThrowIfCancellationRequested();
                Close(context);
            };

            await using AsyncServiceScope scope = _rig.Scope();

            // --- The caller's own cancellation, never the server's limit ---
            _ = await Assert.ThrowsAnyAsync<OperationCanceledException>(() => CloseAsync(scope, request.Token));
            Assert.Equal(!before, called);
            Assert.Equal([BatchPurpose.Validate], _rig.Script.Batches.Select(static batch => batch.Purpose));
            Assert.Empty(_hooks.Outcomes);
        }

        [Fact]
        public async Task A_request_cancelled_during_the_external_call_still_persists_the_part_that_answered()
        {
            using CancellationTokenSource request = new();
            PartialFailureException partial = new("Pw.Partial", new { Closed = 1 }, ["2"]);
            _hooks.Close = async context =>
            {
                await context.Loader.LoadAsync();
                context.BeginExternalOperation();
                await request.CancelAsync();
                Close(context);
                throw partial;
            };

            await using AsyncServiceScope scope = _rig.Scope();
            PartialFailureException thrown = await Assert.ThrowsAsync<PartialFailureException>(() => CloseAsync(scope, request.Token, 1, 2));

            Assert.Same(partial, thrown);
            Assert.True(_rig.Script.Batches[^1] is { Purpose: BatchPurpose.Persist, IsExecuted: true });
            Assert.Single(_hooks.Outcomes);
        }

        [Fact]
        public async Task A_finish_past_the_servers_limit_ends_as_an_unavailable_database_and_the_time_in_the_call_counts_for_nothing()
        {
            TimeSpan limit = new DataOptions().WriteBackTimeout;
            _ = _rig.Script.OnExecute(async (batch, token) =>
            {
                if (batch.Purpose == BatchPurpose.Persist)
                {
                    // A database that never answers: the clock alone ends the wait.
                    var ended = Task.Delay(Timeout.InfiniteTimeSpan, token);
                    _rig.Clock.Advance(limit - TimeSpan.FromSeconds(1));
                    Assert.False(token.IsCancellationRequested);
                    _rig.Clock.Advance(TimeSpan.FromSeconds(1));
                    await ended;
                }
            });
            Exception? faulted = null;
            _hooks.Close = async context =>
            {
                await context.Loader.LoadAsync();
                context.BeginExternalOperation();
                _rig.Clock.Advance(limit * 10);
                Close(context);
                faulted = await Record.ExceptionAsync(async () => await context.PersistAsync());
            };

            await using AsyncServiceScope scope = _rig.Scope();
            DependencyUnavailableException expired = await Assert.ThrowsAsync<DependencyUnavailableException>(() => CloseAsync(scope, Token));

            Assert.Equal(("database", false), (expired.Dependency, expired.IsCommitUnknown));
            _ = Assert.IsType<OperationCanceledException>(expired.InnerException, exactMatch: false);
            Assert.Same(expired, faulted);
            Assert.Empty(_hooks.Outcomes);
            _ = Assert.Single(
                _rig.Services.GetFakeLogCollector().GetSnapshot(),
                static record => record.Id.Name == "ActionWriteBackExpired" && record.Level == LogLevel.Error);
        }

        [Fact]
        public async Task An_action_recomposed_once_the_request_is_gone_re_runs_its_hook_and_commits()
        {
            using CancellationTokenSource request = new();
            List<CancellationToken> hooked = [];
            _hooks.ValidateAction = async (_, context) =>
            {
                hooked.Add(context.CancellationToken);
                await context.Loader.LoadAsync();
            };
            int called = 0;
            CancellationToken running = default;
            _hooks.Close = async context =>
            {
                await context.Loader.LoadAsync();
                context.BeginExternalOperation();
                called++;
                running = context.CancellationToken;
                await request.CancelAsync();
                Close(context);
                _rig.GrantOnRecompose(Grants());
            };

            await using AsyncServiceScope scope = _rig.Scope();
            EntitiesResult<PwTicket> closed = await CloseAsync(scope, request.Token);

            // --- The hook ran again, in memory, under the run's token; the method did not ---
            Assert.Equal([1L], closed.Ids);
            Assert.Equal(1, called);
            Assert.Equal([request.Token, running], hooked);
            Assert.Equal([BatchPurpose.Validate, BatchPurpose.Persist, BatchPurpose.Persist], _rig.Script.Batches.Select(static batch => batch.Purpose));
            Assert.True(_rig.Script.Batches[^1] is { IsExecuted: true, IsRefused: false });
        }

        /// <summary>Composes the close: one update of the targets.</summary>
        /// <param name="context">The action's context.</param>
        private static void Close(ActionContext<PwTicket, int> context)
        {
            context.Update(new Dictionary<string, object?> { [nameof(PwTicket.Name)] = "closed" });
        }

        /// <summary>Runs the close action in a scope under a request's token.</summary>
        /// <param name="scope">The scope.</param>
        /// <param name="request">The request's token.</param>
        /// <param name="ids">The tickets; the first alone when none is given.</param>
        /// <returns>What the action answered.</returns>
        private static Task<EntitiesResult<PwTicket>> CloseAsync(AsyncServiceScope scope, CancellationToken request, params int[] ids)
        {
            return scope.ServiceProvider.GetRequiredService<PwTicketService>()
                .ExecuteActionAsync(PipelineWriteModel.Close, ids.Length == 0 ? [1] : ids, null, new ActionOptions(), request);
        }
    }
}
