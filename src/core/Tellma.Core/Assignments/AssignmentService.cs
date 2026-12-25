// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Realtime;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Crud;
using Tellma.Core.Data.Batches;
using Tellma.Core.Users;

namespace Tellma.Core.Assignments
{
    // Spec 0028 §4.1 to §4.3: the standard stack serves the Assignments page under the self-scope,
    // and two member-only actions serve the tray and the home lists the way spec 0021's inbox serves
    // the bell. The summary is one Read batch through the guarded runner (its statement, then the
    // users' entity query over the table it declared); seen is one Persist batch whose commit
    // announces assignments.changed to the caller's other tabs and devices. Seen is bookkeeping a
    // read-only tenant still admits; a frozen tenant refuses it. Both actions are hidden from agents:
    // they serve the tray, and an agent reads the same rows through the stack's query.
    /// <summary>
    ///     The assignments' stack: queries and details reads of the hand-off log under the caller's
    ///     self-scope, and the <c>summary</c> and <c>seen</c> actions the tray and the home lists use.
    ///     One per scope.
    /// </summary>
    /// <param name="factory">The pipeline factory.</param>
    /// <param name="dependencies">The platform's collaborators.</param>
    public sealed class AssignmentService(IEntityPipelineFactory factory, AssignmentServiceDependencies dependencies) : EntityService<Assignment>(factory)
    {
        /// <summary>The name of the action that reads the caller's summary.</summary>
        public const string SummaryAction = "summary";

        /// <summary>The name of the action that marks the caller's tray seen.</summary>
        public const string SeenAction = "seen";

        /// <summary>The platform's collaborators.</summary>
        private readonly AssignmentServiceDependencies _dependencies = dependencies ?? throw new ArgumentNullException(nameof(dependencies));

        /// <summary>
        ///     The tray's and the home lists' summary for the caller: the capped counts of the open rows
        ///     assigned to them, of those new since they last opened the tray and of those they assigned
        ///     to others, the newest rows of both lists, the users those rows name, the seen stamp, and
        ///     when it was read.
        /// </summary>
        /// <param name="cancellationToken">Cancels the read.</param>
        /// <returns>The summary.</returns>
        [ApiAction(SummaryAction, MemberOnly = true, Idempotent = true, Mutation = false, Mcp = McpExposure.Hidden)]
        public async Task<AssignmentsSummary> SummaryAsync(CancellationToken cancellationToken = default)
        {
            AssignmentsOptions limits = _dependencies.Options.Value;
            BatchResult<AssignmentsSummaryRows>? rows = null;
            Action<RelatedEntities>? users = null;
            AssignmentsSummary summary = await _dependencies.Runner.RunAsync(
                BatchPurpose.Read,
                (_, batch) =>
                {
                    // --- The statement, then the users' entity query over the table it declared ---
                    rows = AssignmentReadStatements.Summary(Internal(batch), limits.SummaryCountCap, limits.SummaryLatestCount, out string table);
                    users = RelatedUsers.Compose(batch, table, _dependencies.Accessor.Current, _dependencies.Stacks, _dependencies.Metadata, _dependencies.Schemas);
                    return ValueTask.CompletedTask;
                },
                (_, _) =>
                {
                    AssignmentsSummaryRows read = rows!.Value;
                    RelatedEntities related = new();
                    users!(related);
                    return new AssignmentsSummary(read.Open, read.New, read.OpenByMe, read.SeenAt, read.Latest, read.LatestByMe, related, read.AsOf);
                },
                cancellationToken).ConfigureAwait(false);

            _dependencies.Metrics.RecordSummary();
            return summary;
        }

        /// <summary>
        ///     Marks the caller's tray seen: from then on, no open row assigned to them before the stamp
        ///     is new. The caller's other tabs and devices are told once the mark commits.
        /// </summary>
        /// <param name="cancellationToken">Cancels the persist before it is sent.</param>
        /// <returns>The stamp the mark wrote.</returns>
        /// <exception cref="TenantUnavailableException">The tenant is frozen.</exception>
        [ApiAction(SeenAction, MemberOnly = true, Idempotent = true, AllowWhenReadOnly = true, Mcp = McpExposure.Hidden)]
        public async Task<AssignmentsSeenResult> SeenAsync(CancellationToken cancellationToken = default)
        {
            // The mark is bookkeeping on the caller's own stamp: a read-only tenant admits it, a frozen one does not.
            PersistVerdict.Ensure(_dependencies.Accessor.Current, mutation: true, allowWhenReadOnly: true, _dependencies.Frames.Open);

            BatchResult<AssignmentsSeenResult>? result = null;
            return await _dependencies.Runner.RunAsync(
                BatchPurpose.Persist,
                (user, batch) =>
                {
                    result = AssignmentReadStatements.Seen(Internal(batch));
                    _dependencies.Publisher.Publish(batch, new ClientEvent(AssignmentsWriter.ChangedEvent, [user.UserId], null));
                    return ValueTask.CompletedTask;
                },
                (_, _) => result!.Value,
                cancellationToken).ConfigureAwait(false);
        }

        /// <summary>The batch as one a tenant database created, whose internal channel the statements ride.</summary>
        /// <param name="batch">The runner's batch.</param>
        /// <returns>The batch.</returns>
        /// <exception cref="InvalidOperationException">The batch is not a tenant database's.</exception>
        private static DataBatch Internal(IDataBatch batch)
        {
            return batch as DataBatch
                ?? throw new InvalidOperationException("The guarded runner's batch is not one a tenant database created, so the assignments' statements cannot ride it.");
        }
    }
}
