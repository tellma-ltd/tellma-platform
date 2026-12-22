// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Data;
using Tellma.Core.Data.Batches;

namespace Tellma.Core.Crud.Enlistment
{
    // Spec 0033 §13: a seed's grants are one declared-write statement in its step's frame. The work's
    // own statements follow every group, under the caller's authority (a table no stack owns), and
    // ahead of the access guards, which then weigh their declared writes as they weigh a group's.
    // They are recorded on the first composition and replayed on a re-entry, as a front-door save's
    // OnPersist is, so a retried batch carries the same statements without calling the work again.
    /// <summary>The frame of an API action, a job's handler or a provisioning step: the work's own statements.</summary>
    internal sealed partial class OpenWriteFrame : IOpenWriteStatements
    {
        /// <summary>The work's callbacks that append its own statements, in the order it added them.</summary>
        private readonly List<Action<IDataBatch>> _statements = [];

        /// <summary>What the callbacks appended on the first composition, replayed on a re-entry; null until then.</summary>
        private RecordingBatch? _recordedStatements;

        /// <summary>Whether the work added statements of its own.</summary>
        private bool HasStatements => _statements.Count > 0;

        /// <inheritdoc />
        public void OnPersist(Action<IDataBatch> append)
        {
            ArgumentNullException.ThrowIfNull(append);
            if (_rounds is null || _persisting || Rounds.IsClosed)
            {
                _refusedLate = _persisting;
                throw new InvalidOperationException(
                    $"Statements were added to {Operation} after it persisted. An open frame takes its work's statements until its PersistAsync.");
            }

            _statements.Add(append);
        }

        /// <summary>Composes the work's own statements onto a batch: called on the first composition, replayed on a re-entry.</summary>
        /// <param name="batch">The batch.</param>
        /// <param name="first">Whether this is the batch's first composition.</param>
        /// <param name="callers">The caller's authority, which the statements are composed under.</param>
        private void ComposeStatements(IDataBatch batch, bool first, IReadOnlySet<TableName> callers)
        {
            if (!HasStatements)
            {
                return;
            }

            // --- Under the caller's authority: the frame owns no table ---
            FrameRun.AuthorizeFor(batch, callers);
            if (first)
            {
                RecordingBatch recording = new(batch, _run.CallbackFailedOf);
                foreach (Action<IDataBatch> append in _statements)
                {
                    append(recording);
                }

                recording.Seal();
                _recordedStatements = recording;
            }
            else
            {
                (_recordedStatements ?? throw new InvalidOperationException($"The persist batch of {Operation} was entered again before its statements were recorded.")).Replay(batch);
            }
        }
    }
}
