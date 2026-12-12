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
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Notifications;
using Tellma.Core.Abstractions.Realtime;
using Tellma.Core.Abstractions.TableTypes;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Crud.Validation;
using Tellma.Core.Data.Batches;
using Tellma.Core.Jobs;

namespace Tellma.Core.Notifications
{
    /// <summary>
    ///     The scoped notifier: checks and shapes the requests, appends one fixed statement per run of
    ///     consecutive requests of one type to the caller's batch, and, once the batch commits,
    ///     announces the changed inboxes in one <c>inbox.changed</c> event and wakes this instance's
    ///     poller for the delivery jobs.
    /// </summary>
    /// <remarks>
    ///     <para>
    ///         Every refusal here is a programming error, thrown before anything is appended, so a
    ///         refused call leaves the batch as it found it. The parameter cap of the batch is measured
    ///         for the whole call first, for the same reason.
    ///     </para>
    ///     <para>
    ///         A run's requests share a type, a duplicate policy and a delivery, and no two of them
    ///         name one recipient under one duplicate key (compared as the database compares keys), so
    ///         the one statement does what one statement per request, in call order, would. A request
    ///         that breaks the run starts the next, and a request whose key leaves printable ASCII runs
    ///         alone. The rows' creation times are the one difference: the statement stamps them, not
    ///         each request, so a user's rows from one run fall to their ids in the inbox's order, and
    ///         a row inserted for an earlier request lists above a row refreshed for a later one.
    ///     </para>
    ///     <para>
    ///         The first call on a batch registers the batch's one commit callback; every later
    ///         request on the batch, raised or withdrawn, joins it, so a user whose inbox several
    ///         requests changed receives one event. The callback reads each statement's outcome only
    ///         when the statement completed in the attempt that committed.
    ///     </para>
    ///     <para>
    ///         A batch whose commit only the commit probe proved completes no outcome, so its owner runs
    ///         the batch's announcement of that commit instead: it wakes the poller when a request may
    ///         have enqueued a delivery job, and announces <c>inbox.changed</c> to every user a request
    ///         may have changed the inbox of, the tenant's every user when a withdrawal named none.
    ///     </para>
    /// </remarks>
    internal sealed class Notifier : INotifier
    {
        /// <summary>The client event announcing that a user's inbox changed.</summary>
        public const string InboxChangedEvent = "inbox.changed";

        /// <summary>The most characters an id appended to a key prefix spells: a negative bigint's.</summary>
        private const int MaxIdLength = 20;

        /// <summary>The scope's tenant database, which the asynchronous calls create their batch from.</summary>
        private readonly ITenantDatabase _database;

        /// <summary>The scope's request context, which defaults the actor.</summary>
        private readonly IRequestContextAccessor _context;

        /// <summary>The registered notification types.</summary>
        private readonly INotificationTypeRegistry _types;

        /// <summary>The limits of a request.</summary>
        private readonly NotificationsOptions _options;

        /// <summary>The channels that deliver on this instance, and their condition.</summary>
        private readonly NotificationDeliveryChannels _channels;

        /// <summary>Announces the changed inboxes.</summary>
        private readonly IClientEventPublisher _publisher;

        /// <summary>The seam that wakes this instance's poller.</summary>
        private readonly TenantPollerWake _wake;

        /// <summary>The notifier's instruments.</summary>
        private readonly NotificationsMetrics _metrics;

        /// <summary>The notifier's logger.</summary>
        private readonly ILogger _logger;

        /// <summary>The requests of each batch this notifier appended to, which the batch's one commit callback reads.</summary>
        private readonly ConditionalWeakTable<DataBatch, BatchRequests> _batches = [];

        /// <summary>Creates the notifier for one scope.</summary>
        /// <param name="database">The scope's tenant database.</param>
        /// <param name="context">The scope's request context.</param>
        /// <param name="types">The registered notification types.</param>
        /// <param name="options">The limits of a request.</param>
        /// <param name="channels">The channels that deliver on this instance.</param>
        /// <param name="publisher">The scope's client event publisher.</param>
        /// <param name="wake">The seam that wakes this instance's poller.</param>
        /// <param name="metrics">The notifier's instruments.</param>
        /// <param name="loggers">Creates the notifier's logger.</param>
        public Notifier(
            ITenantDatabase database,
            IRequestContextAccessor context,
            INotificationTypeRegistry types,
            IOptions<NotificationsOptions> options,
            NotificationDeliveryChannels channels,
            IClientEventPublisher publisher,
            TenantPollerWake wake,
            NotificationsMetrics metrics,
            ILoggerFactory loggers)
        {
            ArgumentNullException.ThrowIfNull(database);
            ArgumentNullException.ThrowIfNull(context);
            ArgumentNullException.ThrowIfNull(types);
            ArgumentNullException.ThrowIfNull(options);
            ArgumentNullException.ThrowIfNull(channels);
            ArgumentNullException.ThrowIfNull(publisher);
            ArgumentNullException.ThrowIfNull(wake);
            ArgumentNullException.ThrowIfNull(metrics);
            ArgumentNullException.ThrowIfNull(loggers);
            _database = database;
            _context = context;
            _types = types;
            _options = options.Value;
            _channels = channels;
            _publisher = publisher;
            _wake = wake;
            _metrics = metrics;
            _logger = loggers.CreateLogger(NotificationsLog.Category);
        }

        /// <inheritdoc />
        public void Notify(IDataBatch batch, IReadOnlyList<NotificationRequest> requests)
        {
            ArgumentNullException.ThrowIfNull(batch);
            ArgumentNullException.ThrowIfNull(requests);
            // --- A persist participant's recording view: recorded, so a recomposed persist appends it again ---
            if (batch is RecordingBatch recording)
            {
                recording.Record(inner => Notify(inner, requests));
                return;
            }

            DataBatch data = Writable(batch);

            // The jobs a request enqueues commit with its rows and the write they describe, so a
            // batch whose statements autocommit is refused, as every enqueue refuses it; the
            // statements that enqueue also refuse to run outside a transaction.
            if (data.TransactionMode == TransactionMode.None)
            {
                throw new ArgumentException(
                    $"The batch runs in {nameof(TransactionMode.None)} mode, where each statement commits on its own, so notifications could not commit with the write they describe. Notify on a batch in {nameof(TransactionMode.Auto)} or {nameof(TransactionMode.Explicit)} mode.",
                    nameof(batch));
            }

            // --- Every request checked and shaped before anything is appended ---
            RequestContext context = _context.Current;
            string? condition = _channels.Condition;
            string? traceParent = JobQueue.TraceParent();
            List<ShapedNotification> shaped = new(requests.Count);
            for (int index = 0; index < requests.Count; index++)
            {
                NotificationRequest request = requests[index]
                    ?? throw new ArgumentNullException(nameof(requests), string.Create(CultureInfo.InvariantCulture, $"The notification request at {index} is null."));
                if (Shape(request, context, condition, traceParent) is ShapedNotification statement)
                {
                    shaped.Add(statement);
                }
            }

            // --- The runs, then the batch's parameter cap for the whole call, then one statement per run ---
            List<NotificationRun> runs = Runs(shaped);
            EnsureCapacity(data, runs.Sum(static run => run.ParameterCount));
            foreach (NotificationRun run in runs)
            {
                BatchResult<NotifyOutcome> result = NotificationStatements.Notify(data, run);
                // The recipients an inbox type writes rows for, which a proven commit announces to.
                IReadOnlyList<int> inboxes = run.Inbox ? [.. run.Recipients.Select(static recipient => recipient.UserId).Distinct()] : [];
                Requests(data).Notified.Add(new NotifiedRequest(run.Type, run.Inbox, inboxes, run.Slices is not null, result));
            }
        }

        /// <inheritdoc />
        public async Task NotifyAsync(IReadOnlyList<NotificationRequest> requests, CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(requests);

            IDataBatch batch = _database.CreateBatch(BatchPurpose.Persist);
            Notify(batch, requests);

            // Nothing appended, nothing to send: executing would still run the prologue's round trip,
            // which does no work and could refuse the no-op on a frozen tenant or a deactivated caller.
            if (((DataBatch)batch).Statements.Count == 0)
            {
                return;
            }

            _ = await batch.ExecuteAsync(cancellationToken).ConfigureAwait(false);
        }

        /// <inheritdoc />
        public void Withdraw(IDataBatch batch, IReadOnlyList<WithdrawRequest> requests)
        {
            ArgumentNullException.ThrowIfNull(batch);
            ArgumentNullException.ThrowIfNull(requests);
            // --- A persist participant's recording view: recorded, so a recomposed persist appends it again ---
            if (batch is RecordingBatch recording)
            {
                recording.Record(inner => Withdraw(inner, requests));
                return;
            }

            DataBatch data = Writable(batch);

            // --- Every request checked and shaped before anything is appended ---
            List<(string Key, IReadOnlyList<IdList>? Recipients)> shaped = new(requests.Count);
            for (int index = 0; index < requests.Count; index++)
            {
                WithdrawRequest request = requests[index]
                    ?? throw new ArgumentNullException(nameof(requests), string.Create(CultureInfo.InvariantCulture, $"The withdrawal at {index} is null."));
                DedupKey(request.DedupKey, required: true, "The withdrawal");

                // Null withdraws every recipient's rows; an empty list withdraws nothing, so appends nothing.
                IReadOnlyList<IdList>? recipients = null;
                if (request.RecipientIds is not null)
                {
                    List<int> distinct = DistinctRecipients(request.RecipientIds, $"The withdrawal of '{request.DedupKey}'");
                    if (distinct.Count == 0)
                    {
                        continue;
                    }

                    recipients = [.. distinct.Select(static id => new IdList { Id = id })];
                }

                shaped.Add((request.DedupKey, recipients));
            }

            // --- The batch's parameter cap, for the whole call, then the statements ---
            // A withdrawal binds its key, and its recipients when it names them.
            EnsureCapacity(data, shaped.Sum(static statement => statement.Recipients is null ? 1 : 2));
            foreach ((string key, IReadOnlyList<IdList>? recipients) in shaped)
            {
                BatchResult<WithdrawOutcome> result = NotificationStatements.Withdraw(data, key, recipients);
                Requests(data).Withdrawn.Add(new WithdrawnRequest(key, recipients?.Select(static recipient => recipient.Id).ToList(), result));
            }
        }

        /// <summary>
        ///     Appends one statement to <paramref name="batch" /> deleting the rows of every key that is
        ///     a prefix followed by one id of a batch table, such as the notices of the rows a delete
        ///     removes, whose ids exist only inside the batch. Returns at once; nothing runs until the
        ///     batch executes, and the changed inboxes are announced after it commits, as
        ///     <see cref="Withdraw" />'s are.
        /// </summary>
        /// <param name="batch">The caller's persist batch.</param>
        /// <param name="keyPrefix">The keys' common start, such as <c>core.Report:</c>.</param>
        /// <param name="ids">The batch table of ids, in its <c>Id</c> column, that complete the keys.</param>
        /// <exception cref="ArgumentNullException">An argument is null.</exception>
        /// <exception cref="InvalidOperationException">The prefix leaves no room for an id under the key's length.</exception>
        public void WithdrawEach(IDataBatch batch, string keyPrefix, SqlIdentifier ids)
        {
            ArgumentNullException.ThrowIfNull(batch);
            ArgumentNullException.ThrowIfNull(keyPrefix);
            ArgumentNullException.ThrowIfNull(ids);

            // --- A persist participant's recording view: recorded, so a recomposed persist appends it again ---
            if (batch is RecordingBatch recording)
            {
                recording.Record(inner => WithdrawEach(inner, keyPrefix, ids));
                return;
            }

            // --- The longest key the prefix can make, a bigint's 20 characters after it, within the key's length ---
            DedupKey(keyPrefix + new string('0', MaxIdLength), required: true, "The withdrawal");
            DataBatch data = Writable(batch);
            EnsureCapacity(data, 1);
            BatchResult<WithdrawOutcome> result = NotificationStatements.WithdrawEach(data, keyPrefix, ids);
            // The rows' recipients exist only inside the batch: a proven commit cannot name them.
            Requests(data).Withdrawn.Add(new WithdrawnRequest(keyPrefix + "*", null, result));
        }

        /// <inheritdoc />
        public async Task WithdrawAsync(IReadOnlyList<WithdrawRequest> requests, CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(requests);

            IDataBatch batch = _database.CreateBatch(BatchPurpose.Persist);
            Withdraw(batch, requests);

            // Nothing appended, nothing to send: executing would still run the prologue's round trip,
            // which does no work and could refuse the no-op on a frozen tenant or a deactivated caller.
            if (((DataBatch)batch).Statements.Count == 0)
            {
                return;
            }

            _ = await batch.ExecuteAsync(cancellationToken).ConfigureAwait(false);
        }

        /// <summary>The batch as one a tenant database created, still composing, and one that writes.</summary>
        /// <param name="batch">The caller's batch.</param>
        /// <returns>The batch.</returns>
        /// <exception cref="ArgumentException">The batch is not a tenant database's, or does not write.</exception>
        /// <exception cref="InvalidOperationException">The batch already executed.</exception>
        private static DataBatch Writable(IDataBatch batch)
        {
            DataBatch data = batch as DataBatch
                ?? throw new ArgumentException("The batch is not one a tenant database created, so the notification statements cannot ride it.", nameof(batch));
            return !data.IsComposing
                ? throw new InvalidOperationException("The batch already executed, so the notification statements cannot ride it. Notify or withdraw on a batch that is still composing.")
                : data.Purpose is BatchPurpose.Persist or BatchPurpose.Maintenance
                    ? data
                    : throw new ArgumentException(
                        $"A {data.Purpose} batch does not write; notify or withdraw on a Persist batch, or a Maintenance batch outside any caller.",
                        nameof(batch));
        }

        /// <summary>
        ///     Cuts a call's shaped requests into runs, each written by one statement: a request joins
        ///     the run before it when it shares the run's shape and names none of the run's recipients
        ///     under a duplicate key the run already names them under. A request whose duplicate key
        ///     holds a character outside printable ASCII runs alone, since the database may compare
        ///     such a key as equal to one this process calls different.
        /// </summary>
        /// <param name="shaped">The call's shaped requests, in call order.</param>
        /// <returns>The runs, in call order.</returns>
        private static List<NotificationRun> Runs(List<ShapedNotification> shaped)
        {
            List<NotificationRun> runs = [];
            List<ShapedNotification> run = [];
            HashSet<(int UserId, string Key)> keyed = new(KeyedRecipientComparer.Instance);
            bool alone = false;
            foreach (ShapedNotification request in shaped)
            {
                // A request whose writes could meet an earlier one's (the duplicate predicate of one
                // reading the row of the other) ends the run, so their statements run in call order.
                // Where a key leaves printable ASCII, the comparer here and the collation there are
                // different implementations that need not agree, so such a request and the run
                // around it are kept apart rather than trusted to differ.
                bool unsure = request.DedupKey is string candidate && !IsPrintableAscii(candidate);
                bool meets = request.DedupKey is string key && request.Recipients.Any(userId => keyed.Contains((userId, key)));
                if (run.Count > 0 && (alone || unsure || meets || !request.SharesShapeWith(run[0])))
                {
                    runs.Add(NotificationRun.Of(run));
                    run = [];
                    keyed.Clear();
                }

                alone = unsure;
                run.Add(request);
                if (request.DedupKey is string added)
                {
                    keyed.UnionWith(request.Recipients.Select(userId => (userId, added)));
                }
            }

            if (run.Count > 0)
            {
                runs.Add(NotificationRun.Of(run));
            }

            return runs;
        }

        /// <summary>
        ///     Whether a duplicate key is spelled only in printable ASCII, where the collation ignores
        ///     nothing but case and trailing spaces, both of which the key comparer folds alike.
        /// </summary>
        /// <param name="key">The key.</param>
        /// <returns>True when every character lies between a space and a tilde.</returns>
        private static bool IsPrintableAscii(string key)
        {
            return !key.AsSpan().ContainsAnyExceptInRange(' ', '~');
        }

        /// <summary>Refuses a call whose statements would take the batch past its parameter cap.</summary>
        /// <param name="data">The batch.</param>
        /// <param name="parameters">The parameters the call's statements bind.</param>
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

        /// <summary>
        ///     Checks one request against its type and the limits, and shapes it for its statement;
        ///     null when it appends nothing: no recipients, or a channel-only type with no channel to
        ///     deliver it.
        /// </summary>
        /// <param name="request">The request.</param>
        /// <param name="context">The scope's request context.</param>
        /// <param name="condition">The delivery condition; null when no channel delivers.</param>
        /// <param name="traceParent">The raising activity's trace parent.</param>
        /// <returns>The shaped request, or null.</returns>
        /// <exception cref="InvalidOperationException">The request breaks a rule.</exception>
        private ShapedNotification? Shape(NotificationRequest request, RequestContext context, string? condition, string? traceParent)
        {
            // --- The type: registered on this instance ---
            NotificationTypeDescriptor descriptor = (request.Type is null ? null : _types.Find(request.Type))
                ?? throw new InvalidOperationException(
                    $"The notification type '{request.Type}' is not registered. Register it with contribution.NotificationType(descriptor) in the feature that raises it.");
            string type = descriptor.Key;
            string described = $"The notification request of type '{type}'";

            // --- The enums: defined members only ---
            if (!Enum.IsDefined(request.OnDuplicate))
            {
                throw new InvalidOperationException($"{described} has the duplicate policy {request.OnDuplicate}, which is not defined.");
            }

            if (request.Severity is NotificationSeverity requested && !Enum.IsDefined(requested))
            {
                throw new InvalidOperationException($"{described} has the severity {requested}, which is not defined.");
            }

            // --- The duplicate key: bounded, and required by Replace and Ongoing ---
            DedupKey(request.DedupKey, required: false, described);
            if (request.OnDuplicate != DuplicatePolicy.Suppress && request.DedupKey is null)
            {
                throw new InvalidOperationException($"{described} is {request.OnDuplicate} without a DedupKey; {request.OnDuplicate} finds the duplicate by its key, so give the request one.");
            }

            // --- A channel-only type has no row: no inbox-only request and no duplicate key ---
            if (!descriptor.Inbox)
            {
                if (request.InboxOnly)
                {
                    throw new InvalidOperationException($"{described} is InboxOnly, but the type is channel-only and writes no inbox row, so the request would deliver nothing.");
                }

                if (request.DedupKey is not null)
                {
                    throw new InvalidOperationException($"{described} carries a DedupKey, but the type is channel-only and writes no inbox row for the key to collapse.");
                }
            }

            // --- The target: exactly the type's, or none when the type declares none ---
            if (descriptor.TargetResource is string target)
            {
                if (!string.Equals(request.TargetResource, target, StringComparison.Ordinal) || request.TargetId is null)
                {
                    throw new InvalidOperationException(
                        $"{described} must target the type's resource '{target}' with a TargetId, but it targets '{request.TargetResource}' with the id {(request.TargetId is long id ? id.ToString(CultureInfo.InvariantCulture) : "null")}.");
                }
            }
            else if (request.TargetResource is not null || request.TargetId is not null)
            {
                throw new InvalidOperationException($"{described} carries a target, but the type declares none; leave TargetResource and TargetId null.");
            }

            // --- The arguments and the recipients ---
            string? arguments = Arguments(request.Arguments, described);
            List<int> distinct = DistinctRecipients(request.RecipientIds, described);
            if (distinct.Count == 0)
            {
                return null;
            }

            // --- The resolved values ---
            NotificationSeverity severity = request.Severity ?? descriptor.Severity;

            // The actor defaults to the scope's user, none in a system scope (spec 0021 §3.1); the
            // system user, named or defaulted, stores no actor, so a worker raising a notice for the
            // system from a user's scope says so explicitly.
            int? actor = request.ActorUserId ?? (context.IsSystem ? null : context.UserId);
            if (actor == WellKnownIds.SystemUserId)
            {
                actor = null;
            }

            // --- The delivery slices, unless the request is inbox-only or no channel delivers ---
            List<string>? slices = null;
            if (!request.InboxOnly && condition is not null)
            {
                slices = Slices(type, severity, arguments, request.TargetResource, request.TargetId, actor, distinct);
            }
            else if (!descriptor.Inbox)
            {
                // A channel-only request with no channel to deliver it appends nothing.
                return null;
            }

            return new ShapedNotification(
                type,
                severity,
                arguments,
                request.TargetResource,
                request.TargetId,
                actor,
                request.DedupKey,
                request.OnDuplicate,
                descriptor.Mutable,
                descriptor.Inbox,
                distinct,
                slices,
                _options.DeliverySliceSize,
                slices is null ? null : condition,
                slices is null ? null : traceParent);
        }

        /// <summary>
        ///     Cuts the distinct recipients into slices of at most the configured size, and serialises
        ///     the arguments of the delivery job that would carry each.
        /// </summary>
        /// <param name="type">The type key.</param>
        /// <param name="severity">The resolved severity.</param>
        /// <param name="arguments">The serialised arguments.</param>
        /// <param name="targetResource">The target resource.</param>
        /// <param name="targetId">The target row's id.</param>
        /// <param name="actor">The resolved actor.</param>
        /// <param name="recipients">The distinct recipients, in first-seen order.</param>
        /// <returns>Each slice's delivery arguments as JSON, in recipient order.</returns>
        private List<string> Slices(
            string type, NotificationSeverity severity, string? arguments, string? targetResource, long? targetId, int? actor, List<int> recipients)
        {
            int size = _options.DeliverySliceSize;
            List<string> slices = new((recipients.Count + size - 1) / size);
            for (int first = 0; first < recipients.Count; first += size)
            {
                int count = Math.Min(size, recipients.Count - first);
                NotificationDeliveryArguments delivery = new(type, severity, arguments, targetResource, targetId, actor, recipients.GetRange(first, count));
                slices.Add(JsonSerializer.Serialize(delivery, TellmaJson.Options));
            }

            return slices;
        }

        /// <summary>Serialises a request's arguments under the platform's JSON rules, held to the configured limit.</summary>
        /// <param name="arguments">The arguments; null for none.</param>
        /// <param name="described">The request, as a message's opening words name it.</param>
        /// <returns>The arguments as a JSON object; null for none.</returns>
        /// <exception cref="InvalidOperationException">The arguments do not serialise, are not an object, or are too large.</exception>
        private string? Arguments(object? arguments, string described)
        {
            if (arguments is null)
            {
                return null;
            }

            string json;
            try
            {
                json = JsonSerializer.Serialize(arguments, TellmaJson.Options);
            }
            catch (Exception exception) when (exception is JsonException or NotSupportedException or InvalidOperationException)
            {
                throw new InvalidOperationException($"{described} has arguments that cannot be serialised as JSON: {exception.Message}", exception);
            }

            // The message reads the arguments' top-level members by name, so they are one object.
            return !json.StartsWith('{')
                ? throw new InvalidOperationException($"{described} has arguments that serialise to JSON that is not an object; pass an object whose members name the message's arguments.")
                : json.Length <= _options.MaxArgumentsChars
                    ? json
                    : throw new InvalidOperationException(string.Create(
                        CultureInfo.InvariantCulture,
                        $"{described} has arguments of {json.Length} characters once serialised; a notification carries at most {_options.MaxArgumentsChars}. Pass ids and short values; the client fetches the rest."));
        }

        /// <summary>The distinct recipients of a request, in first-seen order, held to the configured limit.</summary>
        /// <param name="recipientIds">The request's recipients.</param>
        /// <param name="described">The request, as a message's opening words name it.</param>
        /// <returns>The distinct ids.</returns>
        /// <exception cref="InvalidOperationException">The list is missing or too long.</exception>
        private List<int> DistinctRecipients(IReadOnlyList<int>? recipientIds, string described)
        {
            if (recipientIds is null)
            {
                throw new InvalidOperationException($"{described} has no recipient list; pass an empty list for none.");
            }

            if (recipientIds.Count > _options.MaxRecipientsPerRequest)
            {
                throw new InvalidOperationException(string.Create(
                    CultureInfo.InvariantCulture,
                    $"{described} names {recipientIds.Count} recipients; a request names at most {_options.MaxRecipientsPerRequest}. Raise the notification in several requests."));
            }

            HashSet<int> seen = [];
            List<int> distinct = new(recipientIds.Count);
            foreach (int id in recipientIds)
            {
                if (seen.Add(id))
                {
                    distinct.Add(id);
                }
            }

            return distinct;
        }

        /// <summary>Checks a duplicate key: non-empty and within the column's width.</summary>
        /// <param name="key">The key.</param>
        /// <param name="required">Whether the key is required.</param>
        /// <param name="described">The request, as a message's opening words name it.</param>
        /// <exception cref="InvalidOperationException">The key is missing when required, empty, or too long.</exception>
        private static void DedupKey(string? key, bool required, string described)
        {
            if (key is null)
            {
                if (required)
                {
                    throw new InvalidOperationException($"{described} has no DedupKey; a withdrawal names the key whose rows it deletes.");
                }

                return;
            }

            if (key.Length is 0 or > Notification.DedupKeyLength)
            {
                throw new InvalidOperationException(string.Create(
                    CultureInfo.InvariantCulture,
                    $"{described} has a DedupKey of {key.Length} characters; a key takes 1 to {Notification.DedupKeyLength}."));
            }
        }

        /// <summary>The requests appended to a batch, registering the batch's one commit callback and its proven-commit announcement on the first.</summary>
        /// <param name="data">The batch.</param>
        /// <returns>The batch's requests.</returns>
        private BatchRequests Requests(DataBatch data)
        {
            if (!_batches.TryGetValue(data, out BatchRequests? requests))
            {
                // The callback is registered before the batch is remembered, so a registration the
                // batch refuses leaves nothing waiting on it. A commit only the probe proved runs no
                // commit callback (spec 0012 §6.5), so its announcement is registered alongside.
                BatchRequests created = new();
                data.OnCommitted(_ => Committed(data, created));
                data.OnCommitProven(() => Proven(data, created));
                _batches.Add(data, created);
                requests = created;
            }

            return requests;
        }

        /// <summary>
        ///     The batch's commit callback: counts and logs what each completed statement did, wakes
        ///     the poller when a delivery job was enqueued, and announces the changed inboxes. Never
        ///     throws: the rows are committed whatever happens here.
        /// </summary>
        /// <param name="data">The committed batch.</param>
        /// <param name="requests">Its requests.</param>
        private void Committed(DataBatch data, BatchRequests requests)
        {
            try
            {
                // --- What each statement did, in append order ---
                SortedSet<int> users = [];
                bool enqueued = false;
                foreach (NotifiedRequest notified in requests.Notified.Where(static notified => notified.Result.IsCompleted))
                {
                    NotifyOutcome outcome = notified.Result.Value;
                    _metrics.RecordNotify(notified.Type, notified.Inbox, outcome);
                    NotificationsLog.NotificationsInserted(
                        _logger, notified.Type, outcome.Requested, outcome.InsertedUserIds.Count + outcome.RefreshedUserIds.Count, outcome.JobIds.Count);
                    users.UnionWith(outcome.InsertedUserIds);
                    users.UnionWith(outcome.RefreshedUserIds);
                    enqueued |= outcome.JobIds.Count > 0;
                }

                foreach (WithdrawnRequest withdrawn in requests.Withdrawn.Where(static withdrawn => withdrawn.Result.IsCompleted))
                {
                    WithdrawOutcome outcome = withdrawn.Result.Value;
                    _metrics.RecordWithdraw(outcome);
                    NotificationsLog.NotificationsWithdrawn(_logger, withdrawn.Key, outcome.Deleted.Count);
                    users.UnionWith(outcome.Deleted.Select(static row => row.UserId));
                }

                // --- The nudge: this instance's poller claims the delivery jobs now ---
                if (enqueued)
                {
                    _wake.Wake(data.Connection.TenantId);
                }

                // --- One event per changed inbox, however many requests changed it ---
                // No event when no inbox changed: an event with no users would reach the whole tenant.
                if (users.Count > 0)
                {
                    _ = AnnounceAsync([.. users]);
                }
            }
            catch (Exception exception) when (exception is not OutOfMemoryException)
            {
                NotificationsLog.InboxEventFailed(_logger, exception);
            }
        }

        /// <summary>
        ///     The batch's announcement of a commit only the commit probe proved, whose outcomes were
        ///     never read: wakes the poller when a request may have enqueued a delivery job, and
        ///     announces <c>inbox.changed</c> to every user whose inbox a request may have changed.
        ///     Never throws: the rows are committed whatever happens here.
        /// </summary>
        /// <param name="data">The committed batch.</param>
        /// <param name="requests">Its requests.</param>
        private void Proven(DataBatch data, BatchRequests requests)
        {
            try
            {
                // --- The nudge: a spurious one is harmless, a missed one leaves the jobs to the next poll ---
                if (requests.Notified.Any(static notified => notified.Enqueues))
                {
                    _wake.Wake(data.Connection.TenantId);
                }

                // --- The users each request may have changed the inbox of: a superset of those it did ---
                // A withdrawal that named no recipients may have changed anyone's, so the event goes to
                // the whole tenant, which an event without users reaches.
                if (requests.Withdrawn.Any(static withdrawn => withdrawn.Recipients is null))
                {
                    _ = AnnounceAsync([]);
                    return;
                }

                SortedSet<int> users = [];
                foreach (NotifiedRequest notified in requests.Notified)
                {
                    users.UnionWith(notified.Recipients);
                }

                foreach (WithdrawnRequest withdrawn in requests.Withdrawn)
                {
                    users.UnionWith(withdrawn.Recipients!);
                }

                if (users.Count > 0)
                {
                    _ = AnnounceAsync([.. users]);
                }
            }
            catch (Exception exception) when (exception is not OutOfMemoryException)
            {
                NotificationsLog.InboxEventFailed(_logger, exception);
            }
        }

        /// <summary>Publishes <c>inbox.changed</c> to some users, logging rather than throwing a failure.</summary>
        /// <param name="users">The users whose inbox changed; empty for every user of the tenant.</param>
        /// <returns>A task that completes once the event was handed over or failed.</returns>
        private async Task AnnounceAsync(IReadOnlyList<int> users)
        {
            try
            {
                await _publisher.PublishAsync(new ClientEvent(InboxChangedEvent, users, null)).ConfigureAwait(false);
            }
            catch (Exception exception) when (exception is not OutOfMemoryException)
            {
                NotificationsLog.InboxEventFailed(_logger, exception);
            }
        }

        /// <summary>The requests one batch carries, which its commit callback reads.</summary>
        private sealed class BatchRequests
        {
            /// <summary>The raised requests, in append order.</summary>
            public List<NotifiedRequest> Notified { get; } = [];

            /// <summary>The withdrawals, in append order.</summary>
            public List<WithdrawnRequest> Withdrawn { get; } = [];
        }

        /// <summary>One run of raised requests on a batch, which one statement writes.</summary>
        /// <param name="Type">Its type key.</param>
        /// <param name="Inbox">Whether its type writes inbox rows.</param>
        /// <param name="Recipients">The distinct users it may write inbox rows for; empty when its type writes none.</param>
        /// <param name="Enqueues">Whether its statement may enqueue delivery jobs.</param>
        /// <param name="Result">What its statement did, once the batch executed.</param>
        private sealed record NotifiedRequest(string Type, bool Inbox, IReadOnlyList<int> Recipients, bool Enqueues, BatchResult<NotifyOutcome> Result);

        /// <summary>
        ///     Compares a recipient and a duplicate key as the database compares the pair: the user by
        ///     id, the key under the platform collation.
        /// </summary>
        private sealed class KeyedRecipientComparer : IEqualityComparer<(int UserId, string Key)>
        {
            /// <summary>The one instance.</summary>
            public static KeyedRecipientComparer Instance { get; } = new();

            /// <inheritdoc />
            public bool Equals((int UserId, string Key) x, (int UserId, string Key) y)
            {
                return x.UserId == y.UserId && ContextLoader.CollationKeyComparer.Instance.Equals(x.Key, y.Key);
            }

            /// <inheritdoc />
            public int GetHashCode((int UserId, string Key) obj)
            {
                return HashCode.Combine(obj.UserId, ContextLoader.CollationKeyComparer.Instance.GetHashCode(obj.Key));
            }
        }

        /// <summary>One withdrawal on a batch.</summary>
        /// <param name="Key">The withdrawn key.</param>
        /// <param name="Recipients">The users it withdraws from; null when it withdraws from every recipient.</param>
        /// <param name="Result">What its statement deleted, once the batch executed.</param>
        private sealed record WithdrawnRequest(string Key, IReadOnlyList<int>? Recipients, BatchResult<WithdrawOutcome> Result);
    }
}
