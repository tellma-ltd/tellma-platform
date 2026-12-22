// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Runtime.CompilerServices;

namespace Tellma.Core.Abstractions.Validation
{
    // Spec 0015 §11.2: the persist runs once every task of the action has completed or waits for it.
    // A plain Task cannot tell the pipeline that a flow waits: awaiting one goes through a
    // non-virtual awaiter, so all the pipeline could see was the task being handed out, which a flow
    // may follow with a slow remote call and then with more writes. Awaiting this type calls the
    // awaiter's OnCompleted only when the flow really suspends on it, after everything the flow
    // composed first, and that call is the one signal.
    /// <summary>
    ///     The wait for an action's persist, which <see cref="ActionContext{TEntity}.PersistAsync" />
    ///     answers and the action's method awaits. Obtaining it, holding it or configuring it tells
    ///     the pipeline nothing; only a flow that suspends on it does.
    /// </summary>
    public readonly struct PersistAwaitable
    {
        /// <summary>Completes once the persist committed, and faults with what ended the action.</summary>
        private readonly Task? _persisted;

        /// <summary>Tells the pipeline that the calling flow suspends to wait for the persist; null when nothing listens.</summary>
        private readonly Action? _suspending;

        /// <summary>Whether the flow resumes on the context it suspended on.</summary>
        private readonly bool _continueOnCapturedContext;

        /// <summary>Creates the wait.</summary>
        /// <param name="persisted">Completes once the persist committed, and faults with what ended the action.</param>
        /// <param name="suspending">Tells the pipeline that the calling flow suspends to wait for the persist; null when nothing listens.</param>
        /// <param name="continueOnCapturedContext">Whether the flow resumes on the context it suspended on.</param>
        internal PersistAwaitable(Task persisted, Action? suspending, bool continueOnCapturedContext = true)
        {
            _persisted = persisted;
            _suspending = suspending;
            _continueOnCapturedContext = continueOnCapturedContext;
        }

        /// <summary>The awaiter the <see langword="await" /> operator uses.</summary>
        /// <returns>The awaiter.</returns>
        /// <exception cref="InvalidOperationException">The value is the type's default, which waits for nothing.</exception>
        public PersistAwaiter GetAwaiter()
        {
            return new PersistAwaiter(
                _persisted ?? throw new InvalidOperationException("A default persist wait belongs to no action. Await the one the action's context answers."),
                _suspending,
                _continueOnCapturedContext);
        }

        /// <summary>The same wait, resuming on the captured context or not.</summary>
        /// <param name="continueOnCapturedContext">Whether the flow resumes on the context it suspended on.</param>
        /// <returns>The configured wait.</returns>
        /// <exception cref="InvalidOperationException">The value is the type's default, which waits for nothing.</exception>
        public PersistAwaitable ConfigureAwait(bool continueOnCapturedContext)
        {
            return new PersistAwaitable(
                _persisted ?? throw new InvalidOperationException("A default persist wait belongs to no action. Await the one the action's context answers."),
                _suspending,
                continueOnCapturedContext);
        }
    }

    // A class, not a struct: the compiler copies a struct awaiter into the state machine before it
    // calls OnCompleted, so a refusal OnCompleted stored would never reach GetResult. The refusal
    // cannot be thrown from OnCompleted either: the async method builder answers an exception
    // thrown there by raising it on the thread pool, which ends the process.
    /// <summary>
    ///     Awaits a <see cref="PersistAwaitable" /> for the <see langword="await" /> operator: suspending
    ///     on it is what tells the pipeline that the flow has finished composing and waits.
    /// </summary>
    public sealed class PersistAwaiter : ICriticalNotifyCompletion
    {
        /// <summary>Tells the pipeline that the calling flow suspends to wait for the persist; null when nothing listens.</summary>
        private readonly Action? _suspending;

        /// <summary>Whether the flow resumes on the context it suspended on.</summary>
        private readonly bool _continueOnCapturedContext;

        /// <summary>What the flow waits for: the persist, or the refusal of the wait.</summary>
        private Task _wait;

        /// <summary>Creates the awaiter.</summary>
        /// <param name="persisted">Completes once the persist committed, and faults with what ended the action.</param>
        /// <param name="suspending">Tells the pipeline that the calling flow suspends to wait for the persist; null when nothing listens.</param>
        /// <param name="continueOnCapturedContext">Whether the flow resumes on the context it suspended on.</param>
        internal PersistAwaiter(Task persisted, Action? suspending, bool continueOnCapturedContext)
        {
            _wait = persisted;
            _suspending = suspending;
            _continueOnCapturedContext = continueOnCapturedContext;
        }

        /// <summary>Whether the action already persisted or ended, so a flow awaiting it goes on without suspending. Reading it tells the pipeline nothing.</summary>
        public bool IsCompleted => _wait.IsCompleted;

        /// <summary>Ends the wait: returns once the persist committed, else throws what ended the action.</summary>
        /// <exception cref="InvalidOperationException">
        ///     The action has not persisted yet, so the wait was blocked on rather than awaited; or
        ///     the pipeline refused the wait, as from a flow that is no task of the action's.
        /// </exception>
        public void GetResult()
        {
            // Blocking here would hold the thread of a flow the pipeline still counts as composing, so
            // the persist it waits for would never be sent.
            if (!_wait.IsCompleted)
            {
                throw new InvalidOperationException("The action has not persisted yet. Await PersistAsync rather than blocking on it: the persist runs only once the flow suspends.");
            }

            _wait.GetAwaiter().GetResult();
        }

        /// <summary>Suspends the calling flow until the persist ends, telling the pipeline that it waits.</summary>
        /// <param name="continuation">Resumes the flow.</param>
        public void OnCompleted(Action continuation)
        {
            Suspend();
            _wait.ConfigureAwait(_continueOnCapturedContext).GetAwaiter().OnCompleted(continuation);
        }

        /// <summary>Suspends the calling flow until the persist ends, telling the pipeline that it waits, without flowing the execution context.</summary>
        /// <param name="continuation">Resumes the flow.</param>
        public void UnsafeOnCompleted(Action continuation)
        {
            Suspend();
            _wait.ConfigureAwait(_continueOnCapturedContext).GetAwaiter().UnsafeOnCompleted(continuation);
        }

        /// <summary>Tells the pipeline that the calling flow waits; a refusal of the wait resumes the flow at once and is thrown there.</summary>
        private void Suspend()
        {
            try
            {
                _suspending?.Invoke();
            }
            catch (Exception refusal)
            {
                _wait = Task.FromException(refusal);
            }
        }
    }
}
