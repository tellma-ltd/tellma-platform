// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Time.Testing;
using Tellma.Core.Crud.Actions;
using Tellma.Core.Data;

namespace Tellma.Core.Tests.Crud.Writes
{
    /// <summary>
    ///     Whose cancellation an action follows: the caller's until its method begins an external
    ///     operation, then a limit that starts once the pipeline goes on, then none once it committed.
    /// </summary>
    public sealed class ActionCancellationTests : IDisposable
    {
        /// <summary>How long the finish may take.</summary>
        private static readonly TimeSpan Limit = TimeSpan.FromSeconds(30);

        /// <summary>The clock.</summary>
        private readonly FakeTimeProvider _clock = new();

        /// <summary>The caller.</summary>
        private readonly CancellationTokenSource _caller = new();

        /// <summary>The scope's data cancellation, which the edge set to the caller's token.</summary>
        private readonly DataCancellation _data;

        /// <summary>The action's cancellation.</summary>
        private readonly ActionCancellation _action;

        /// <summary>Starts an action under the caller's token.</summary>
        public ActionCancellationTests()
        {
            _data = new DataCancellation { Token = _caller.Token };
            _action = new ActionCancellation(_data, Limit, _clock, _caller.Token);
        }

        /// <inheritdoc />
        public void Dispose()
        {
            _action.Dispose();
            _caller.Dispose();
        }

        [Fact]
        public void Before_an_external_operation_the_caller_cancels_the_run_and_no_clock_starts()
        {
            _action.Resume();
            _clock.Advance(Limit * 10);
            Assert.False(_action.Token.IsCancellationRequested);
            Assert.Equal(_caller.Token, _action.MethodToken);
            Assert.Equal(_caller.Token, _data.Token);

            _caller.Cancel();

            Assert.True(_action.Token.IsCancellationRequested);
            Assert.False(_action.Expired(new OperationCanceledException()));

            // Nothing may be called any more, and the scope stays the caller's.
            OperationCanceledException refused = Assert.Throws<OperationCanceledException>(_action.Detach);
            Assert.Equal(_caller.Token, refused.CancellationToken);
            Assert.Equal(_caller.Token, _data.Token);
        }

        [Fact]
        public void From_an_external_operation_on_the_limit_alone_cancels_the_run_its_clock_starting_when_the_pipeline_goes_on()
        {
            _action.Detach();
            _caller.Cancel();
            _clock.Advance(Limit * 10);

            // --- The call's own time counts towards nothing ---
            Assert.False(_action.Token.IsCancellationRequested);
            Assert.Equal((_action.Token, _action.Token), (_action.MethodToken, _data.Token));

            // --- A later round does not start the clock again ---
            _action.Resume();
            _clock.Advance(Limit / 2);
            _action.Resume();
            _clock.Advance(Limit / 2);
            Assert.True(_action.Token.IsCancellationRequested);
            Assert.True(_action.Expired(new TaskCanceledException()));
            Assert.False(_action.Expired(new InvalidOperationException()));
            _ = Assert.Throws<OperationCanceledException>(_action.Detach);
        }

        [Fact]
        public void A_second_external_operation_stops_the_clock_the_first_one_s_finish_started()
        {
            _action.Detach();
            _action.Resume();
            _clock.Advance(Limit / 2);

            _action.Detach();
            _clock.Advance(Limit * 10);
            Assert.False(_action.Token.IsCancellationRequested);

            // The finish after the second call has the whole limit again.
            _action.Resume();
            _clock.Advance(Limit - TimeSpan.FromSeconds(1));
            Assert.False(_action.Token.IsCancellationRequested);
            _clock.Advance(TimeSpan.FromSeconds(1));
            Assert.True(_action.Token.IsCancellationRequested);
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public void Nothing_cancels_what_follows_the_commit_even_when_the_limit_passed_while_the_persist_ran(bool passed)
        {
            _action.Detach();
            _action.Resume();
            _caller.Cancel();
            if (passed)
            {
                _clock.Advance(Limit);
            }

            _action.Commit();
            _clock.Advance(Limit * 10);

            Assert.Equal(passed, _action.Token.IsCancellationRequested);
            Assert.Equal((CancellationToken.None, CancellationToken.None), (_action.MethodToken, _data.Token));
            Assert.False(_action.Expired(new OperationCanceledException()));

            // --- The method may still call another system, and stays uncancelled ---
            _action.Detach();
            _action.Resume();
            _clock.Advance(Limit * 10);
            Assert.Equal((CancellationToken.None, CancellationToken.None), (_action.MethodToken, _data.Token));
        }

        [Fact]
        public void An_action_that_called_nothing_keeps_the_caller_s_cancellation_after_its_commit_too()
        {
            _action.Commit();

            Assert.Equal((_caller.Token, _caller.Token), (_action.MethodToken, _data.Token));
        }

        [Fact]
        public void The_end_of_the_run_gives_the_scope_its_own_cancellation_back()
        {
            _action.Detach();
            Assert.NotEqual(_caller.Token, _data.Token);

            _action.Dispose();

            Assert.Equal(_caller.Token, _data.Token);

            // The token outlives the run harmlessly: a caller that goes away later cancels nothing.
            _caller.Cancel();
            Assert.False(_action.Token.IsCancellationRequested);
        }
    }
}
