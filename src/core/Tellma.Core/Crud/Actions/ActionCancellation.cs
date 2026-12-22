// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Data;

namespace Tellma.Core.Crud.Actions
{
    // Spec 0015 §11.2, a bounded finish. The run owns the token its rounds, its enlistments and its
    // persist run under, so every part of the run that took the token when it started follows one
    // switch. Until a method calls another system the request's cancellation cancels it. From
    // BeginExternalOperation on the request no longer does: what the other system did must be
    // recorded, whether or not anyone still waits for the answer. The time the method spends in the
    // call is the call's own to bound. The clock of the finish starts when the pipeline next goes on,
    // at the next round or once the rounds ended, since neither happens while the method is still
    // in the call; the few steps the method takes before that are bounded by the round trips' own
    // command timeout. The scope's data cancellation is switched with it, because a batch links the
    // scope's token when it is created. Once the action committed nothing cancels what follows.
    /// <summary>
    ///     The cancellation of one action's rounds and persist: the caller's, until the action's method
    ///     begins an operation in another system, then a time limit of the server's own.
    /// </summary>
    internal sealed class ActionCancellation : IDisposable
    {
        /// <summary>The caller's token.</summary>
        private readonly CancellationToken _caller;

        /// <summary>The scope's data cancellation, which every batch the scope creates links; null for a scope without one.</summary>
        private readonly DataCancellation? _data;

        /// <summary>The scope's own token, restored when the run ends.</summary>
        private readonly CancellationToken _scope;

        /// <summary>How long the action may take to finish once the external call answered.</summary>
        private readonly TimeSpan _limit;

        /// <summary>The run's own source.</summary>
        private readonly CancellationTokenSource _own;

        /// <summary>Carries the caller's cancellation to <see cref="_own" /> until the method begins an external operation.</summary>
        private readonly CancellationTokenRegistration _link;

        /// <summary>Guards the switch: the hook and the method may both begin an operation.</summary>
        private readonly Lock _gate = new();

        /// <summary>Whether an external operation began, so the caller's cancellation no longer counts.</summary>
        private bool _detached;

        /// <summary>Whether the clock of the finish runs.</summary>
        private bool _ticking;

        /// <summary>Whether the action committed.</summary>
        private bool _committed;

        /// <summary>Starts under the caller's cancellation.</summary>
        /// <param name="data">The scope's data cancellation; null for a scope without one.</param>
        /// <param name="limit">How long the action may take to finish once an external call answered.</param>
        /// <param name="time">The clock the limit is measured on.</param>
        /// <param name="caller">The caller's token.</param>
        public ActionCancellation(DataCancellation? data, TimeSpan limit, TimeProvider time, CancellationToken caller)
        {
            ArgumentNullException.ThrowIfNull(time);
            _caller = caller;
            _data = data;
            _scope = data?.Token ?? CancellationToken.None;
            _limit = limit;
            _own = new CancellationTokenSource(Timeout.InfiniteTimeSpan, time);
            Token = _own.Token;
            _link = caller.UnsafeRegister(static source => ((CancellationTokenSource)source!).Cancel(), _own);
        }

        /// <summary>The token of the rounds, the enlistments and the persist, one for the whole run.</summary>
        public CancellationToken Token { get; }

        /// <summary>
        ///     The token the action's method sees: the caller's until an external operation began, the
        ///     run's own until the commit, then none.
        /// </summary>
        public CancellationToken MethodToken
        {
            get
            {
                lock (_gate)
                {
                    return _committed && _detached ? CancellationToken.None : _detached ? Token : _caller;
                }
            }
        }

        /// <summary>
        ///     Takes the run off the caller's cancellation, the method being about to call another
        ///     system. A second call stops the clock the finish after the first one started.
        /// </summary>
        /// <exception cref="OperationCanceledException">The caller, or the limit after an earlier call, cancelled the action before it committed: nothing may be called.</exception>
        public void Detach()
        {
            // --- The caller's cancellation no longer reaches the run; waiting for one that is on its
            // way, outside the gate, since its callbacks may take it ---
            _link.Dispose();
            lock (_gate)
            {
                // The limit may have passed while the persist ran to its commit: a later call to
                // another system is still the method's to make.
                if (_committed && _detached)
                {
                    return;
                }

                if (_own.IsCancellationRequested)
                {
                    throw new OperationCanceledException("The action was cancelled before it called another system.", _detached ? Token : _caller);
                }

                if (_committed)
                {
                    return;
                }

                // --- The batches created from here on follow the run, no longer the request ---
                _detached = true;
                _data?.Token = Token;
                if (_ticking)
                {
                    _ticking = false;
                    _own.CancelAfter(Timeout.InfiniteTimeSpan);
                }
            }
        }

        /// <summary>Starts the clock of the finish, when an external operation began and none runs: the pipeline goes on, so the call answered.</summary>
        public void Resume()
        {
            lock (_gate)
            {
                if (_detached && !_ticking && !_committed)
                {
                    _ticking = true;
                    _own.CancelAfter(_limit);
                }
            }
        }

        /// <summary>Ends the finish: the action committed, so what follows runs whatever happened to the caller or the clock.</summary>
        public void Commit()
        {
            lock (_gate)
            {
                _committed = true;
                if (!_detached)
                {
                    return;
                }

                // The limit may have passed while the sent persist ran to its commit.
                _own.CancelAfter(Timeout.InfiniteTimeSpan);
                _data?.Token = CancellationToken.None;
            }
        }

        /// <summary>Whether a failure is the finish running past its limit, rather than anything the caller did.</summary>
        /// <param name="failure">What ended the action.</param>
        /// <returns>True when the limit cancelled the action before it committed.</returns>
        public bool Expired(Exception failure)
        {
            ArgumentNullException.ThrowIfNull(failure);
            lock (_gate)
            {
                return failure is OperationCanceledException && _detached && !_committed && _own.IsCancellationRequested;
            }
        }

        /// <summary>Gives the scope its own cancellation back and stops the clock.</summary>
        public void Dispose()
        {
            _link.Dispose();
            lock (_gate)
            {
                if (_detached)
                {
                    _data?.Token = _scope;
                }

                _own.Dispose();
            }
        }
    }
}
