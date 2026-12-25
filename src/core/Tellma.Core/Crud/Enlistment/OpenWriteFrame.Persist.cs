// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Runtime.ExceptionServices;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Caching;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Crud.Save;
using Tellma.Core.Crud.Validation;
using Tellma.Core.Data;
using Tellma.Core.Queryex;

namespace Tellma.Core.Crud.Enlistment
{
    // Spec 0015 §13.3, an open frame's PersistAsync: the work leaves the rounds, which end once every
    // group's tasks completed (the rounds pending ride Validate batches); the groups' errors, then
    // their unconfirmed warnings, refuse the persist; then one Persist batch carries every group,
    // the BeforeHost groups first, each with its own groups around it, under the access guards when
    // any group writes a security table outside the system scope, and with no post-check: the
    // targets' grants are never asked, while an API action's own securable is decided again for the
    // user every composition is for. A failure the executor attributes to a group's statement is
    // translated against that group and re-homed. Once committed, each group's post-commit phase runs
    // in the order the batch composed them. A job's frame appends its groups to the job's completion
    // batch instead, which the worker sends; the worker then reports how the batch ended, which counts
    // the enlistments and ends their reservations.
    /// <summary>The frame of an API action, a job's handler or a provisioning step: its persist.</summary>
    internal sealed partial class OpenWriteFrame
    {
        /// <summary>The resource a provisioning step's frame names.</summary>
        private const string ProvisioningResource = "provisioning";

        /// <summary>The resource a job's frame names.</summary>
        private const string JobResource = "job";

        /// <summary>The request client of an agent's call, whose writes are the agent's.</summary>
        private const string AgentClient = "mcp";

        /// <summary>The times the runner entered the persist's compose.</summary>
        private int _entries;

        /// <summary>Whether composing the groups onto the job's completion batch failed part way, leaving the batch unfit to send.</summary>
        private volatile bool _completionBroken;

        /// <inheritdoc />
        /// <exception cref="InvalidOperationException">
        ///     The frame persisted already; or the call comes from outside the frame's own work, or while
        ///     an operation the work runs through the front door is still validating.
        /// </exception>
        public async Task<EnlistmentOutcome> PersistAsync(CancellationToken cancellationToken = default)
        {
            // --- From the work itself, never while an operation nested in the frame composes, and once ---
            if (_rounds is null || _work is null || !ReferenceEquals(_rounds.Scheduler.CurrentTask, _work))
            {
                throw new InvalidOperationException(
                    $"PersistAsync of {Operation} was called from outside the frame's own method, handler or step. Persist the frame from the work it was opened for, never from a validator or another flow.");
            }

            if (Volatile.Read(ref _nested) > 0)
            {
                throw new InvalidOperationException(
                    $"PersistAsync of {Operation} was called while an operation the frame runs through a service is still validating. Await that operation before persisting the frame.");
            }

            if (Interlocked.Exchange(ref _persists, 1) == 1)
            {
                throw new InvalidOperationException($"The frame of {Operation} persists once, and PersistAsync was called on it again.");
            }

            // --- The work leaves the rounds: they end once every group's tasks completed ---
            _persisting = true;
            _rounds.Scheduler.BeginLeave()();
            _ = _left.TrySetResult();
            await using CancellationTokenRegistration linked = cancellationToken.Register(
                static state => ((CancellationTokenSource)state!).Cancel(),
                _cancellation);
            ExceptionDispatchInfo? failed = await _ended.Task.ConfigureAwait(false);
            failed?.Throw();

            // --- What follows the rounds, then the outcome in the order a caller can act on ---
            _rounds.Close(complete: true);
            ValidationOutcome.Raise(staleStamp: null, _errors, _confirmations!);

            // --- Nothing enlisted and no statement of the work's own: nothing to send, and so no
            // stamp; else the groups, on the job's batch or one of their own ---
            return _rounds.Groups.Count == 0 && !HasStatements
                ? new EnlistmentOutcome(Stamp: null, _run.Tags(committed: null), UserVersionTags: null)
                : _completion is IDataBatch completion
                    ? await AppendAsync(completion).ConfigureAwait(false)
                    : await SendAsync().ConfigureAwait(false);
        }

        /// <summary>Whether the frame appended groups to the job's completion batch, so the worker reports how the batch ended.</summary>
        public bool AppendedToCompletion => _completion is not null && Volatile.Read(ref _entries) > 0;

        /// <summary>Whether composing the groups onto the job's completion batch failed part way, so the worker sends a fresh batch instead.</summary>
        public bool CompletionBroken => _completionBroken;

        // Spec 0015 §13.3 and spec 0020 §5.6: a failure of the completion batch that the executor
        // attributes to a group's statement is translated against that group, in the job scope's
        // cultures; any other is the worker's to translate.
        /// <summary>Translates a failure of the job's completion batch that one of the frame's groups raised.</summary>
        /// <param name="failure">The completion batch's failure.</param>
        /// <returns>The group's translated failure; null when no group raised it.</returns>
        public Exception? TranslateCompletionFailure(DataAccessException failure)
        {
            ArgumentNullException.ThrowIfNull(failure);
            _services.Accessor.Current.ApplyCultures();
            return _rounds?.Translate(failure);
        }

        /// <summary>
        ///     Ends a job frame's hold on its completion batch once the worker sent or dropped it: the
        ///     enlistments are counted with how the batch ended, and the groups' reservations end, so a
        ///     batch never sent gives its ids back.
        /// </summary>
        /// <param name="failure">How the batch failed; null when it committed.</param>
        public void EndCompletion(Exception? failure)
        {
            _rounds?.Count(failure);
            _rounds?.Release();
        }

        /// <summary>Runs the post-commit phase of a job frame's groups, once the worker committed the completion batch.</summary>
        /// <param name="committed">The outcome of the completion batch; null when none answered.</param>
        /// <returns>A task that completes when every group's participants returned.</returns>
        /// <exception cref="InvalidOperationException">The frame is not a job's, or it appended nothing.</exception>
        public Task AfterCompletionAsync(BatchOutcome? committed)
        {
            if (_completion is null || Volatile.Read(ref _entries) == 0)
            {
                throw new InvalidOperationException($"The frame of {Operation} appended nothing to a completion batch, so no commit of one is its to report.");
            }

            _services.Accessor.Current.ApplyCultures();
            return AfterGroupsCommitAsync(committed);
        }

        /// <summary>Sends every group in one persist batch, then runs their post-commit phase.</summary>
        /// <returns>The batch's stamp, when one is known, and the version tags after its bumps.</returns>
        /// <exception cref="Abstractions.Tenancy.TenantUnavailableException">The tenant's state admits no persist.</exception>
        private async Task<EnlistmentOutcome> SendAsync()
        {
            // --- The tenant-state verdict, judged by the frame itself ---
            PersistVerdict.Ensure(_services.Accessor.Current, mutation: true, allowWhenReadOnly: false, _services.Frames.Open);

            // --- One Persist batch ---
            BatchOutcome? outcome;
            try
            {
                outcome = await _services.Runner.RunAsync(BatchPurpose.Persist, ComposeAsync, static (_, outcome) => outcome, _cancellation.Token).ConfigureAwait(false);
            }
            catch (DataAccessAmbiguousException ambiguous) when (ambiguous.Verdict == CommitVerdict.Committed)
            {
                // The probe found an inserted row: the batch committed, its response lost with the
                // connection. What the groups' composers announce without the results is announced first.
                _run.AnnounceProvenCommitOf();
                outcome = null;
            }
            catch (DataAccessAmbiguousException ambiguous)
            {
                // A batch that cannot be probed: the caller reloads to learn whether it committed.
                throw DataAccessTranslation.Unproven(ambiguous);
            }
            catch (DataAccessException failure)
            {
                _services.Accessor.Current.ApplyCultures();
                if (Rounds.Translate(failure) is Exception translated)
                {
                    throw translated;
                }

                throw;
            }

            // --- The commit, which a failure of the work after it no longer undoes: each group's
            // post-commit phase, in the order the batch composed them ---
            _committed = true;
            if (_descriptor.Kind == WriteHostKind.ApiAction)
            {
                _services.Frames.NoteActionCommitted();
            }

            _services.Accessor.Current.ApplyCultures();
            await AfterGroupsCommitAsync(outcome).ConfigureAwait(false);

            // --- The stamp a save statement of the batch reported. A batch of deletes alone stamped no
            // row, and a commit whose response was lost reported none: the outcome then has none,
            // since a clock reading would pass for a concurrency token no stored row carries ---
            DateTimeOffset? stamp = Rounds.Groups.Select(static group => group.Stamp).FirstOrDefault(static stamp => stamp is not null);
            return new EnlistmentOutcome(stamp, _run.Tags(outcome), outcome?.UserVersionTags);
        }

        // Spec 0015 §13.3 and spec 0020 §3.1: the job's completion batch carries the outcomes first,
        // then the groups, and commits only while the lease holds. The batch's stamp is not known
        // until the worker sent it, so the outcome has none, beside the tags the frame last saw.
        /// <summary>Appends every group to a job's completion batch.</summary>
        /// <param name="completion">The completion batch.</param>
        /// <returns>The provisional outcome: no stamp, and the tenant's last-seen tags.</returns>
        private async Task<EnlistmentOutcome> AppendAsync(IDataBatch completion)
        {
            // The worker composes the batch for the run-as user; the groups ask no grant of their own.
            // The batch's query limits are the worker's: the groups compose under the pipeline's,
            // and the batch gets its own back for whatever the handler appends next.
            QueryexLimits limits = completion.Limits;
            try
            {
                await ComposeOntoAsync(user: null, completion).ConfigureAwait(false);
            }
            catch
            {
                _completionBroken = true;
                throw;
            }
            finally
            {
                completion.Limits = limits;
            }

            return new EnlistmentOutcome(Stamp: null, _run.Tags(committed: null), UserVersionTags: null);
        }

        /// <summary>Composes the persist batch: every group, on the first entry live and on a re-entry recomposed and replayed.</summary>
        /// <param name="user">The connected user the batch is composed for.</param>
        /// <param name="batch">The batch.</param>
        /// <returns>A task that completes when the batch is composed.</returns>
        private ValueTask ComposeAsync(ConnectedUser user, IDataBatch batch)
        {
            _run.PersistingOf(batch);
            return ComposeOntoAsync(user, batch);
        }

        /// <summary>Composes every group onto a batch, then the access guards when the batch writes a security table.</summary>
        /// <param name="user">The connected user the batch is composed for; null when the batch names none.</param>
        /// <param name="batch">The batch.</param>
        /// <returns>A task that completes when the batch is composed.</returns>
        /// <exception cref="ForbiddenException">The connected user's set no longer grants the API action's securable.</exception>
        /// <exception cref="StaleContextException">On a re-entry, a tag the rounds were served under moved; or a group or a visible load was judged under other permissions.</exception>
        private async ValueTask ComposeOntoAsync(ConnectedUser? user, IDataBatch batch)
        {
            // --- A re-entry recomposes what the rounds validated, unless what they read moved; the
            // action's securable is decided for the user every composition is for ---
            bool first = Interlocked.Increment(ref _entries) == 1;
            _run.Prepare(user, batch, first, _securable);
            IReadOnlySet<TableName> callers = batch.CallerAuthority;

            // --- The groups: those ahead of the host, then those after it, each with its own nested ---
            await ComposeGroupsAsync(batch, EnlistOrder.BeforeHost, first).ConfigureAwait(false);
            await ComposeGroupsAsync(batch, EnlistOrder.AfterHost, first).ConfigureAwait(false);

            // --- The work's own statements, after every group, under the caller's authority ---
            ComposeStatements(batch, first, callers);

            // --- The access guards, after every group, under the caller's authority again, when a
            // statement's declared writes meet a security table: the frame owns no table, and each
            // group's save or delete declares its target's ---
            FrameRun.AuthorizeFor(batch, callers);
            _ = PersistGuards.Contribute(_services.AccessGuards, _services.Accessor.Current, batch, tables: []);
        }

        /// <summary>The write steps an open frame shares with the pipeline: its rounds' dispatch, its reads' decisions and its persist's preparation.</summary>
        /// <param name="operation">The scope's write services.</param>
        /// <param name="resource">The resource the frame's logs name.</param>
        /// <param name="operationName">The <c>crud.operation</c> the frame runs as.</param>
        /// <param name="rounds">The frame's rounds, once it runs, whose groups its persist carries.</param>
        private sealed class FrameRun(SaveOperation operation, string resource, string operationName, Func<EnlistmentRounds?> rounds) : WriteRun(operation, resource, operationName)
        {
            /// <inheritdoc />
            protected override EnlistmentRounds? Enlistments => rounds();

            /// <summary>Sets the authority of the appender the batch is composed for next.</summary>
            /// <param name="batch">The batch.</param>
            /// <param name="tables">The stack-owned tables the appender may write.</param>
            public static void AuthorizeFor(IDataBatch batch, IReadOnlySet<TableName> tables)
            {
                Authorize(batch, tables);
            }

            /// <summary>Remembers the persist batch being composed, whose proven-commit announcements run if only the probe proves its commit.</summary>
            /// <param name="batch">The persist batch.</param>
            public void PersistingOf(IDataBatch batch)
            {
                Persisting(batch);
            }

            /// <summary>Runs the announcements of the persist batch whose commit only the probe proved, once.</summary>
            public void AnnounceProvenCommitOf()
            {
                AnnounceProvenCommit();
            }

            /// <summary>Logs and counts a commit callback that a statement of the work's own registered and that failed.</summary>
            /// <param name="callback">The callback.</param>
            /// <param name="failure">Its failure.</param>
            public void CallbackFailedOf(Delegate callback, Exception failure)
            {
                CallbackFailed(callback, failure);
            }

            /// <summary>Notes the permission set the scope holds, as the one the groups' validators start under.</summary>
            public void NoteAccess()
            {
                NoteHeldAccess();
            }

            /// <summary>The caller's read decision on an entity, for the user the current round is composed for.</summary>
            /// <param name="entityType">The entity's class.</param>
            /// <param name="open">Whether the load names a reference that declares an open lookup.</param>
            /// <returns>The decision.</returns>
            public AccessDecision ReadDecisionOf(Type entityType, bool open)
            {
                return ReadDecision(entityType, open);
            }

            /// <summary>Dispatches the loads of one round on one guarded batch.</summary>
            /// <param name="loader">The frame's loader.</param>
            /// <param name="cancellationToken">Cancels the round.</param>
            /// <returns>A task that completes when the round's refs are filled.</returns>
            public Task DispatchAsync(ContextLoader loader, CancellationToken cancellationToken)
            {
                return DispatchRoundAsync(loader, cancellationToken);
            }

            // Spec 0015 §5.1: the batch runs under exactly the grants its prologue confirmed, so a
            // re-entry's fresh user is judged again, as each pipeline host decides its own grant on
            // every entry. The invoker evaluated the action's securable from the cached set before
            // the method ran; a revocation since reaches this frame only through the fresh user.
            /// <summary>
            ///     Prepares a persist batch: on a re-entry, refuses what the rounds read as stale; decides
            ///     the API action's securable for the user; refuses a group or a visible load judged
            ///     under other permissions; then declares the tags the rounds were served under.
            /// </summary>
            /// <param name="user">The connected user the batch is composed for; null when the batch names none.</param>
            /// <param name="batch">The batch.</param>
            /// <param name="first">Whether this is the batch's first composition.</param>
            /// <param name="securable">The API action's securable; null when the frame has none.</param>
            /// <exception cref="ForbiddenException">The user's set no longer grants the securable.</exception>
            /// <exception cref="StaleContextException">On a re-entry, a tag the rounds were served under moved; or a group or a visible load was judged under other permissions.</exception>
            public void Prepare(ConnectedUser? user, IDataBatch batch, bool first, SecurableRef? securable)
            {
                if (user is not null)
                {
                    if (!first)
                    {
                        EnsureServedTagsHold(user);
                    }

                    Composer = user;
                    if (securable is not null)
                    {
                        AccessDecision decision = Decide(user, securable.Resource, securable.Action);
                        if (decision.Outcome == AccessOutcome.Denied)
                        {
                            throw new ForbiddenException(ForbiddenCode, decision.Resource, decision.Action, ForbiddenReason.NoGrant);
                        }
                    }

                    EnsureJudgedUnder(user);
                }

                batch.Limits = QueryexProfiles.PipelineLimits;
                DependOnServed(batch);
            }

            /// <summary>The tenant's version tags after a commit.</summary>
            /// <param name="committed">The outcome of the batch that committed; null when none answered.</param>
            /// <returns>The tags.</returns>
            public VersionTagSnapshot Tags(BatchOutcome? committed)
            {
                return TagsAfter(committed);
            }
        }
    }
}
