// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using System.Globalization;
using System.Runtime.CompilerServices;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Realtime;
using Tellma.Core.Abstractions.TableTypes;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Data.Batches;

namespace Tellma.Core.Assignments
{
    // Spec 0028 §3.1 to §3.3 and §4.5: the scoped writer behind IAssignments, the context shortcut
    // and the delete effect.
    /// <summary>
    ///     The scoped assignment writer: checks and shapes each call, appends one fixed statement per
    ///     call to the caller's batch, and, once the batch commits, announces the changed assignments
    ///     to every party in one <c>assignments.changed</c> event.
    /// </summary>
    /// <remarks>
    ///     <para>
    ///         Every refusal here is a programming error, thrown before anything is appended, so a
    ///         refused call leaves the batch as it found it. A call on a persist participant's
    ///         recording view is checked at once and recorded, so a recomposed persist appends it
    ///         again.
    ///     </para>
    ///     <para>
    ///         The first call on a batch registers the batch's one commit callback; every later call
    ///         on the batch joins it, so a user whose assignments several calls changed receives one
    ///         event. The callback reads each statement's outcome only when the statement completed in
    ///         the attempt that committed. A batch whose commit only the commit probe proved completes
    ///         no outcome, so its owner announces the event to the whole tenant instead: the parties of
    ///         a closed or deleted row are known only to the statement.
    ///     </para>
    /// </remarks>
    internal sealed class AssignmentsWriter : IAssignments
    {
        /// <summary>The client event announcing that a user's assignments changed.</summary>
        public const string ChangedEvent = "assignments.changed";

        /// <summary>The capability the realizer gives every assignable stack.</summary>
        public const string Capability = "assignable";

        /// <summary>The scope's tenant database, which the asynchronous calls create their batch from.</summary>
        private readonly ITenantDatabase _database;

        /// <summary>The scope's request context, which defaults the assigner and the closer.</summary>
        private readonly IRequestContextAccessor _context;

        /// <summary>The stacks, whose capabilities say which resources are assignable.</summary>
        private readonly IStackRegistry _stacks;

        /// <summary>The limits of a call.</summary>
        private readonly AssignmentsOptions _options;

        /// <summary>Announces the changed assignments.</summary>
        private readonly IClientEventPublisher _publisher;

        /// <summary>The writer's instrument.</summary>
        private readonly AssignmentsMetrics _metrics;

        /// <summary>The writer's logger.</summary>
        private readonly ILogger _logger;

        /// <summary>The statements of each batch this writer appended to, which the batch's one commit callback reads.</summary>
        private readonly ConditionalWeakTable<DataBatch, List<WrittenStatement>> _batches = [];

        /// <summary>Creates the writer for one scope.</summary>
        /// <param name="database">The scope's tenant database.</param>
        /// <param name="context">The scope's request context.</param>
        /// <param name="stacks">The stack registry.</param>
        /// <param name="options">The limits of a call.</param>
        /// <param name="publisher">The scope's client event publisher.</param>
        /// <param name="metrics">The writer's instrument.</param>
        /// <param name="loggers">Creates the writer's logger.</param>
        public AssignmentsWriter(
            ITenantDatabase database,
            IRequestContextAccessor context,
            IStackRegistry stacks,
            IOptions<AssignmentsOptions> options,
            IClientEventPublisher publisher,
            AssignmentsMetrics metrics,
            ILoggerFactory loggers)
        {
            ArgumentNullException.ThrowIfNull(database);
            ArgumentNullException.ThrowIfNull(context);
            ArgumentNullException.ThrowIfNull(stacks);
            ArgumentNullException.ThrowIfNull(options);
            ArgumentNullException.ThrowIfNull(publisher);
            ArgumentNullException.ThrowIfNull(metrics);
            ArgumentNullException.ThrowIfNull(loggers);
            _database = database;
            _context = context;
            _stacks = stacks;
            _options = options.Value;
            _publisher = publisher;
            _metrics = metrics;
            _logger = loggers.CreateLogger(AssignmentsLog.Category);
        }

        /// <inheritdoc />
        public void Assign(IDataBatch batch, IReadOnlyList<AssignmentRequest> requests)
        {
            ArgumentNullException.ThrowIfNull(batch);
            ArgumentNullException.ThrowIfNull(requests);

            // --- Every request checked and shaped before anything is appended ---
            List<AssignmentRequestList> rows = Shape(requests);
            if (rows.Count == 0)
            {
                return;
            }

            Append(batch, data => AssignmentStatements.Assign(data, rows), AssignmentsTelemetryNames.AssignOperation, parameters: 1);
        }

        /// <inheritdoc />
        public void Complete(IDataBatch batch, string resource, IReadOnlyList<long> targetIds)
        {
            Close(batch, resource, targetIds, AssignmentState.Completed);
        }

        /// <inheritdoc />
        public void Withdraw(IDataBatch batch, string resource, IReadOnlyList<long> targetIds)
        {
            Close(batch, resource, targetIds, AssignmentState.Withdrawn);
        }

        /// <inheritdoc />
        public Task AssignAsync(IReadOnlyList<AssignmentRequest> requests, CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(requests);
            return OwnBatchAsync(batch => Assign(batch, requests), cancellationToken);
        }

        /// <inheritdoc />
        public Task CompleteAsync(string resource, IReadOnlyList<long> targetIds, CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(resource);
            ArgumentNullException.ThrowIfNull(targetIds);
            return OwnBatchAsync(batch => Complete(batch, resource, targetIds), cancellationToken);
        }

        /// <inheritdoc />
        public Task WithdrawAsync(string resource, IReadOnlyList<long> targetIds, CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(resource);
            ArgumentNullException.ThrowIfNull(targetIds);
            return OwnBatchAsync(batch => Withdraw(batch, resource, targetIds), cancellationToken);
        }

        /// <summary>
        ///     Appends the delete of every assignment, in any state, of the rows a delete removed, whose
        ///     ids exist only as a table of the batch. Returns at once; the parties of the rows that were
        ///     open are announced after the batch commits, as every other call's are.
        /// </summary>
        /// <param name="batch">The delete's persist batch.</param>
        /// <param name="resource">The deleted rows' entity name, an assignable stack's resource.</param>
        /// <param name="targetIds">The batch table of the deleted rows' ids, in its <c>Id</c> column.</param>
        /// <exception cref="ArgumentNullException">An argument is null.</exception>
        /// <exception cref="InvalidOperationException">The resource is not an assignable stack's.</exception>
        public void DeleteTargets(IDataBatch batch, string resource, SqlIdentifier targetIds)
        {
            ArgumentNullException.ThrowIfNull(batch);
            ArgumentNullException.ThrowIfNull(resource);
            ArgumentNullException.ThrowIfNull(targetIds);

            EnsureAssignable(resource, "The delete of assignments");
            Append(batch, data => AssignmentStatements.Delete(data, resource, targetIds), AssignmentsTelemetryNames.DeleteOperation, parameters: 1);
        }

        /// <summary>Checks and appends one complete or withdraw call.</summary>
        /// <param name="batch">The caller's batch.</param>
        /// <param name="resource">The targets' entity name.</param>
        /// <param name="targetIds">The target ids.</param>
        /// <param name="state">The closed state.</param>
        private void Close(IDataBatch batch, string resource, IReadOnlyList<long> targetIds, AssignmentState state)
        {
            ArgumentNullException.ThrowIfNull(batch);
            ArgumentNullException.ThrowIfNull(resource);
            ArgumentNullException.ThrowIfNull(targetIds);

            // --- Every id checked before anything is appended ---
            string operation = state == AssignmentState.Completed ? AssignmentsTelemetryNames.CompleteOperation : AssignmentsTelemetryNames.WithdrawOperation;
            string described = $"The {operation} of '{resource}' assignments";
            EnsureAssignable(resource, described);
            EnsureCount(targetIds.Count, described, "target ids");
            HashSet<long> seen = [];
            List<BigIdList> targets = new(targetIds.Count);
            foreach (long id in targetIds)
            {
                if (id <= 0)
                {
                    throw new InvalidOperationException(string.Create(CultureInfo.InvariantCulture, $"{described} names the target id {id}; a target id is positive."));
                }

                if (!seen.Add(id))
                {
                    throw new InvalidOperationException(string.Create(CultureInfo.InvariantCulture, $"{described} names the target {id} twice; name each target once."));
                }

                targets.Add(new BigIdList { Id = id });
            }

            if (targets.Count == 0)
            {
                return;
            }

            // The closer is the scope's user, the system in a system scope.
            int? actor = Actor(null);
            Append(batch, data => AssignmentStatements.Close(data, resource, state, targets, actor), operation, parameters: 4);
        }

        /// <summary>Checks every request of an assign call and shapes it as a row of the statement's input.</summary>
        /// <param name="requests">The requests.</param>
        /// <returns>The rows, numbered from 0; empty for an empty call.</returns>
        /// <exception cref="InvalidOperationException">A request breaks a rule.</exception>
        private List<AssignmentRequestList> Shape(IReadOnlyList<AssignmentRequest> requests)
        {
            EnsureCount(requests.Count, "The assign call", "requests");
            HashSet<(string Resource, long TargetId)> seen = [];
            HashSet<string> assignable = new(StringComparer.Ordinal);
            List<AssignmentRequestList> rows = new(requests.Count);
            for (int index = 0; index < requests.Count; index++)
            {
                AssignmentRequest request = requests[index]
                    ?? throw new ArgumentNullException(nameof(requests), string.Create(CultureInfo.InvariantCulture, $"The assignment request at {index} is null."));
                string described = string.Create(CultureInfo.InvariantCulture, $"The assignment of '{request.Resource}' {request.TargetId}");

                // --- The target: a positive id of an assignable stack, once per call ---
                if (request.Resource is null)
                {
                    throw new InvalidOperationException(string.Create(CultureInfo.InvariantCulture, $"The assignment request at {index} names no resource; name the target's entity, such as 'acme.SalesInvoice'."));
                }

                if (assignable.Add(request.Resource))
                {
                    EnsureAssignable(request.Resource, described);
                }

                if (request.TargetId <= 0)
                {
                    throw new InvalidOperationException($"{described} names a target id that is not positive.");
                }

                if (!seen.Add((request.Resource, request.TargetId)))
                {
                    throw new InvalidOperationException($"{described} is requested twice in one call; assign each target once per call, or in two calls to hand it on twice.");
                }

                // --- The users: a positive assignee, and an assigner that is positive when named ---
                if (request.AssigneeId <= 0)
                {
                    throw new InvalidOperationException(string.Create(CultureInfo.InvariantCulture, $"{described} names the assignee {request.AssigneeId}; a user id is positive."));
                }

                if (request.AssignedById is int named && named <= 0)
                {
                    throw new InvalidOperationException(string.Create(CultureInfo.InvariantCulture, $"{described} names the assigner {named}; a user id is positive, and null names the scope's user."));
                }

                // --- The comment and the caption, each within its limit ---
                if (request.Comment is string comment && comment.Length > _options.MaxCommentChars)
                {
                    throw new InvalidOperationException(string.Create(
                        CultureInfo.InvariantCulture,
                        $"{described} has a comment of {comment.Length} characters; a comment takes at most {_options.MaxCommentChars}."));
                }

                rows.Add(new AssignmentRequestList
                {
                    Ordinal = rows.Count,
                    Resource = request.Resource,
                    TargetId = request.TargetId,
                    AssigneeId = request.AssigneeId,
                    AssignedById = Actor(request.AssignedById),
                    Comment = request.Comment,
                    CaptionJson = Caption(request.Caption, described),
                });
            }

            return rows;
        }

        /// <summary>Serialises a caption under the platform's JSON rules, held to the configured limit.</summary>
        /// <param name="caption">The caption; null for the default.</param>
        /// <param name="described">The request, as a message's opening words name it.</param>
        /// <returns>The caption as a JSON object; null for none, or for a caption with no member set.</returns>
        /// <exception cref="InvalidOperationException">The caption does not serialise, or is too large.</exception>
        private string? Caption(AssignmentCaption? caption, string described)
        {
            if (caption is null)
            {
                return null;
            }

            // The detail is any object: its members are the detail line's message arguments, and a
            // text that names a record travels as a LocalizedText, which serialises as its names.
            string json;
            try
            {
                json = JsonSerializer.Serialize(caption, TellmaJson.Options);
            }
            catch (Exception exception) when (exception is JsonException or NotSupportedException or InvalidOperationException)
            {
                throw new InvalidOperationException($"{described} has a caption that cannot be serialised as JSON: {exception.Message}", exception);
            }

            // A caption with no member set reads exactly as no caption.
            return json == "{}"
                ? null
                : json.Length <= _options.MaxCaptionChars
                    ? json
                    : throw new InvalidOperationException(string.Create(
                        CultureInfo.InvariantCulture,
                        $"{described} has a caption of {json.Length} characters once serialised; a caption takes at most {_options.MaxCaptionChars}. Pass short values; the client fetches the rest."));
        }

        /// <summary>The user an assignment or a close is by: the one named, else the scope's user; null for the system.</summary>
        /// <param name="named">The user the call names; null for the scope's.</param>
        /// <returns>The user's id; null for the system.</returns>
        private int? Actor(int? named)
        {
            // The system user, named or defaulted, is stored as no user, as the table spells the system.
            RequestContext context = _context.Current;
            int? actor = named ?? (context.IsSystem ? null : context.UserId);
            return actor == WellKnownIds.SystemUserId ? null : actor;
        }

        /// <summary>Refuses a resource that is not the resource of an assignable stack.</summary>
        /// <param name="resource">The resource.</param>
        /// <param name="described">The call, as a message's opening words name it.</param>
        /// <exception cref="InvalidOperationException">The resource is no stack's, or its stack is not assignable.</exception>
        private void EnsureAssignable(string resource, string described)
        {
            StackDescriptor? stack = _stacks.Find(resource);
            if (stack is null || !stack.Capabilities.Contains(Capability))
            {
                throw new InvalidOperationException(stack is null
                    ? $"{described} names '{resource}', which is no stack's resource; name the entity name of a stack whose entity is marked [Assignable]."
                    : $"{described} names '{resource}', whose entity {stack.EntityType.Name} is not marked [Assignable]; mark it to assign its rows.");
            }
        }

        /// <summary>Refuses a call that carries more requests or ids than the configured limit.</summary>
        /// <param name="count">What the call carries.</param>
        /// <param name="described">The call, as a message's opening words name it.</param>
        /// <param name="what">What it carries, plural.</param>
        /// <exception cref="InvalidOperationException">The call carries too many.</exception>
        private void EnsureCount(int count, string described, string what)
        {
            if (count > _options.MaxRequestsPerCall)
            {
                throw new InvalidOperationException(string.Create(
                    CultureInfo.InvariantCulture,
                    $"{described} carries {count} {what}; a call carries at most {_options.MaxRequestsPerCall}. Split the work into several calls."));
            }
        }

        /// <summary>
        ///     Appends a checked statement to the caller's batch, or records it on a persist
        ///     participant's view so every replay appends it again, and remembers it for the batch's
        ///     commit callback.
        /// </summary>
        /// <param name="batch">The caller's batch.</param>
        /// <param name="append">Appends the statement to a writable batch.</param>
        /// <param name="operation">The statement's operation: <c>assign</c>, <c>complete</c>, <c>withdraw</c> or <c>delete</c>.</param>
        /// <param name="parameters">The parameters the statement binds.</param>
        private void Append(IDataBatch batch, Func<DataBatch, BatchResult<AssignmentOutcome>> append, string operation, int parameters)
        {
            // --- A persist participant's recording view: recorded, so a recomposed persist appends it again ---
            if (batch is RecordingBatch recording)
            {
                recording.Record(inner => Append(inner, append, operation, parameters));
                return;
            }

            DataBatch data = Writable(batch);
            EnsureCapacity(data, parameters);
            BatchResult<AssignmentOutcome> result = append(data);
            Statements(data).Add(new WrittenStatement(operation, result));
        }

        /// <summary>Runs one call in a persist batch of its own, sending it only when the call appended a statement.</summary>
        /// <param name="call">The call, on the batch.</param>
        /// <param name="cancellationToken">Cancels the call before the batch is sent.</param>
        /// <returns>A task that completes once the batch committed, or at once when the call appended nothing.</returns>
        private async Task OwnBatchAsync(Action<IDataBatch> call, CancellationToken cancellationToken)
        {
            IDataBatch batch = _database.CreateBatch(BatchPurpose.Persist);
            call(batch);

            // Nothing appended, nothing to send: executing would still run the prologue's round trip,
            // which does no work and could refuse the no-op on a frozen tenant or a deactivated caller.
            if (((DataBatch)batch).Statements.Count == 0)
            {
                return;
            }

            _ = await batch.ExecuteAsync(cancellationToken).ConfigureAwait(false);
        }

        /// <summary>The batch as one a tenant database created, still composing, one that writes, and one whose statements share a transaction.</summary>
        /// <param name="batch">The caller's batch.</param>
        /// <returns>The batch.</returns>
        /// <exception cref="ArgumentException">The batch is not a tenant database's, does not write, or autocommits each statement.</exception>
        /// <exception cref="InvalidOperationException">The batch already executed.</exception>
        private static DataBatch Writable(IDataBatch batch)
        {
            DataBatch data = batch as DataBatch
                ?? throw new ArgumentException("The batch is not one a tenant database created, so the assignment statements cannot ride it.", nameof(batch));
            if (!data.IsComposing)
            {
                throw new InvalidOperationException("The batch already executed, so the assignment statements cannot ride it. Assign, complete or withdraw on a batch that is still composing.");
            }

            if (data.Purpose is not (BatchPurpose.Persist or BatchPurpose.Maintenance))
            {
                throw new ArgumentException(
                    $"A {data.Purpose} batch does not write; assign, complete or withdraw on a Persist batch, or a Maintenance batch outside any caller.",
                    nameof(batch));
            }

            // An assign closes a row and inserts its successor, and an assignment commits with the
            // write it describes, so a batch whose statements autocommit one by one is refused.
            return data.TransactionMode == TransactionMode.None
                ? throw new ArgumentException(
                    $"The batch runs in {nameof(TransactionMode.None)} mode, where each statement commits on its own, so an assignment could not commit with the write it describes. Assign on a batch in {nameof(TransactionMode.Auto)} or {nameof(TransactionMode.Explicit)} mode.",
                    nameof(batch))
                : data;
        }

        /// <summary>Refuses a statement that would take the batch past its parameter cap.</summary>
        /// <param name="data">The batch.</param>
        /// <param name="parameters">The parameters the statement binds.</param>
        /// <exception cref="InvalidOperationException">The batch would declare more parameters than allowed.</exception>
        private static void EnsureCapacity(DataBatch data, int parameters)
        {
            // Every statement's parameters are named after its own ordinal, so none is shared with
            // what the batch already declares.
            int total = data.ParameterCount + parameters;
            if (total > BatchAssembly.MaxParameters)
            {
                throw BatchAssembly.TooManyParameters(total);
            }
        }

        /// <summary>The statements appended to a batch, registering the batch's one commit callback and its proven-commit announcement on the first.</summary>
        /// <param name="data">The batch.</param>
        /// <returns>The batch's statements.</returns>
        private List<WrittenStatement> Statements(DataBatch data)
        {
            if (!_batches.TryGetValue(data, out List<WrittenStatement>? statements))
            {
                // The callback is registered before the batch is remembered, so a registration the
                // batch refuses leaves nothing waiting on it. A commit only the probe proved runs no
                // commit callback (spec 0012 §6.5), so its announcement is registered alongside.
                List<WrittenStatement> created = [];
                data.OnCommitted(_ => Committed(data, created));
                data.OnCommitProven(Proven);
                _batches.Add(data, created);
                statements = created;
            }

            return statements;
        }

        // Spec 0028 §3.3: a complete, a withdrawal and a delete are idempotent, so a batch of them
        // alone is re-run after a lost connection rather than probed (spec 0012 §6.5). A re-run over
        // what the lost attempt already committed finds nothing left to close or delete, and reports
        // no parties: the event then reaches the whole tenant, as after a proven commit. The counter
        // records what the committed attempt reports; what the lost attempt changed cannot be
        // counted, since nothing shows that it committed.
        /// <summary>
        ///     The batch's commit callback: counts and logs what each completed statement did, and
        ///     announces the changed assignments to the union of their parties, or to the whole tenant
        ///     when the batch committed on a re-run after an attempt of unknown outcome. Never throws:
        ///     the rows are committed whatever happens here.
        /// </summary>
        /// <param name="batch">The batch.</param>
        /// <param name="statements">The batch's statements, in append order.</param>
        private void Committed(DataBatch batch, List<WrittenStatement> statements)
        {
            try
            {
                // --- What each statement did, in append order ---
                SortedSet<int> users = [];
                foreach (WrittenStatement statement in statements.Where(static statement => statement.Result.IsCompleted))
                {
                    AssignmentOutcome outcome = statement.Result.Value;
                    foreach (AssignmentCount count in outcome.Counts)
                    {
                        if (statement.Operation == AssignmentsTelemetryNames.AssignOperation)
                        {
                            // An assign inserts one row per request; those that replaced an open row are hand-offs.
                            _metrics.RecordWritten(AssignmentsTelemetryNames.AssignOperation, count.Resource, count.Written - count.Handed);
                            _metrics.RecordWritten(AssignmentsTelemetryNames.HandOffOperation, count.Resource, count.Handed);
                        }
                        else
                        {
                            _metrics.RecordWritten(statement.Operation, count.Resource, count.Written);
                        }

                        AssignmentsLog.AssignmentsWritten(_logger, statement.Operation, count.Resource, count.Written, count.Handed);
                    }

                    users.UnionWith(outcome.UserIds);
                }

                // --- One event per batch, to every party; none when no assignment changed ---
                // An event with no users reaches the whole tenant, which a re-run after an attempt of
                // unknown outcome needs: that attempt's parties are known to no result.
                if (batch.RanAfterUnknownOutcome)
                {
                    _ = AnnounceAsync([]);
                }
                else if (users.Count > 0)
                {
                    _ = AnnounceAsync([.. users]);
                }
            }
            catch (Exception exception) when (exception is not OutOfMemoryException)
            {
                AssignmentsLog.AssignmentsEventFailed(_logger, exception);
            }
        }

        /// <summary>
        ///     The batch's announcement of a commit only the commit probe proved, whose outcomes were
        ///     never read: the parties of the rows a statement closed or deleted are known only to the
        ///     statement, so the event reaches the whole tenant. Never throws.
        /// </summary>
        private void Proven()
        {
            _ = AnnounceAsync([]);
        }

        /// <summary>Publishes <c>assignments.changed</c> to some users, logging rather than throwing a failure.</summary>
        /// <param name="users">The users whose assignments changed; empty for every user of the tenant.</param>
        /// <returns>A task that completes once the event was handed over or failed.</returns>
        private async Task AnnounceAsync(IReadOnlyList<int> users)
        {
            try
            {
                await _publisher.PublishAsync(new ClientEvent(ChangedEvent, users, null)).ConfigureAwait(false);
            }
            catch (Exception exception) when (exception is not OutOfMemoryException)
            {
                AssignmentsLog.AssignmentsEventFailed(_logger, exception);
            }
        }

        /// <summary>One statement on a batch.</summary>
        /// <param name="Operation">What it does: <c>assign</c>, <c>complete</c>, <c>withdraw</c> or <c>delete</c>.</param>
        /// <param name="Result">What it did, once the batch executed.</param>
        private sealed record WrittenStatement(string Operation, BatchResult<AssignmentOutcome> Result);
    }
}
