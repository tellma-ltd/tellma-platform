// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Crud.Actions
{
    // Spec 0015 §5.1 and §11.2: round trip 1 loads the targets under the caller's Read filter and
    // counts them under the action's grant. An all-or-nothing update repeats both stages inside the
    // transaction, under the decisions the persist is composed with, so nothing of round trip 1's is
    // relied on then. An action that only appends statements, such as an invite's write-back, or
    // that only updates the targets still meeting a condition, checks nothing again; and one that
    // marked rows, or that a group is composed ahead of, writes before any update runs, so a row could
    // leave the filter it was judged under and pass the update's check under another. Those are held
    // to round trip 1's decisions.
    /// <summary>One action of one stack: which of its rounds' verdicts its persist takes again.</summary>
    internal sealed partial class ActionRun<TEntity, TKey>
    {
        /// <inheritdoc />
        /// <remarks>False until the rounds ended, since what the action updates is not known before.</remarks>
        protected override bool RechecksTargets =>
            _marked.Length == 0
            && _frame is not { ComposesAhead: true }
            && _updates.Exists(static update => update.Condition is null || update.RefusalCode is not null);
    }
}
