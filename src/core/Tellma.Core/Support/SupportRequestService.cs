// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Notifications;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Abstractions.Support;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Access;
using Tellma.Core.Notifications;
using Tellma.Core.Queryex;

namespace Tellma.Core.Support
{
    // Spec 0026 §12.3: submit checks the body's shape, reads the tenant's administrators, then enlists
    // one row with the action's own frame and persists it: the enlisted save's validation round
    // carries the sender's names and the daily limit's count beside the screenshot's attach rule, and
    // its persist batch carries the row, the screenshot's confirm and the administrators' notice, so
    // all of it commits or none does. Only a committed submit is counted and logged. A delete, by an
    // administrator or by the file retention, withdraws the deleted rows' notices in its own batch.
    /// <summary>
    ///     The support requests' stack: reads and deletes, and the <c>submit</c> action every member
    ///     sends a problem report through. One per scope.
    /// </summary>
    /// <param name="factory">The pipeline factory.</param>
    /// <param name="openWrites">The action's own frame, which the submit enlists its row with.</param>
    /// <param name="administrators">The tenant's administrators, whom a submit tells.</param>
    /// <param name="requests">The scope's request context: the tenant, the caller, the clock and the browser.</param>
    /// <param name="dependencies">The platform's collaborators.</param>
    public sealed class SupportRequestService(
        IEntityPipelineFactory factory,
        IOpenWriteHost openWrites,
        IAdministratorDirectory administrators,
        IRequestContextAccessor requests,
        SupportRequestServiceDependencies dependencies)
        : EntityService<SupportRequest>(factory), IEnlists<SupportRequest>
    {
        /// <summary>The name of the action a member sends a support request through.</summary>
        public const string SubmitAction = "submit";

        /// <summary>The filter of the daily limit's count: the sender's requests since the day started.</summary>
        private static readonly FilterTree SentSince = FilterTree.Leaf($"{nameof(SupportRequest.CreatedById)} = @sender and {nameof(SupportRequest.CreatedAt)} >= @since");

        /// <summary>The users' select a submit loads the sender with: the name in one content language.</summary>
        private static readonly string SenderSelect = string.Join(",", nameof(User.Id), nameof(User.Name1));

        /// <summary>The users' select a submit loads the sender with: the name in two content languages.</summary>
        private static readonly string SenderSelect2 = string.Join(",", SenderSelect, nameof(User.Name2));

        /// <summary>The users' select a submit loads the sender with: the name in three content languages.</summary>
        private static readonly string SenderSelect3 = string.Join(",", SenderSelect2, nameof(User.Name3));

        /// <summary>The prefix of the lock a submit's persist batch takes on its sender, followed by the user's id.</summary>
        private const string LockPrefix = "tellma.support:";

        /// <summary>How long a submit's persist batch waits for its sender's lock before failing as transient, which the executor retries.</summary>
        private const int LockTimeoutMilliseconds = 5000;

        /// <summary>The submit in flight in this scope, which its enlisted save's hooks read; null outside a submit.</summary>
        private PendingSubmission? _pending;

        /// <summary>
        ///     Stores a support request in one transaction with its screenshot's confirm and the
        ///     notice to the tenant's administrators, all but the sender. Any connected active member
        ///     may send one; a read-only or frozen tenant refuses it.
        /// </summary>
        /// <param name="submission">The request as the support dialog sends it.</param>
        /// <param name="cancellationToken">Cancels the reads, the validation and the persist.</param>
        /// <returns>The stored request's number, and whether an administrator besides the sender was told.</returns>
        /// <exception cref="BadRequestException">The request has no body.</exception>
        /// <exception cref="ValidationException">
        ///     Support requests are off, the body is malformed, the sender reached the day's limit, or
        ///     the screenshot cannot be attached; each error lands at the body's member.
        /// </exception>
        [ApiAction(SubmitAction, MemberOnly = true, Mutation = true, Idempotent = false, Mcp = McpExposure.Hidden)]
        public async Task<SupportRequestReceipt> SubmitAsync(SupportRequestSubmission submission, CancellationToken cancellationToken = default)
        {
            if (submission is null)
            {
                throw new BadRequestException("The request has no body.");
            }

            // --- A deployment that does not accept support requests refuses every one ---
            SupportOptions options = dependencies.Options;
            if (!options.Enabled)
            {
                throw new ValidationException([new ValidationError(ValidationPath.Root, SupportRequestCodes.Disabled, AccessRefusals.Arguments())]);
            }

            // --- The body's own shape, before any round trip ---
            List<ValidationError> malformed = SupportSubmissions.Check(submission);
            if (malformed.Count > 0)
            {
                throw new ValidationException(malformed);
            }

            // --- Round trip 1: the administrators to tell, the sender not among them ---
            RequestContext context = requests.Current;
            int tenantId = context.RequireTenant().Id;
            int sender = context.UserId ?? throw new InvalidOperationException("A member's submit runs in a scope whose connection bound the caller's user.");
            IReadOnlyList<int> found = await administrators.GetAdministratorIdsAsync(cancellationToken).ConfigureAwait(false);
            int[] recipients = [.. found.Where(id => id != sender)];

            // --- Rounds 2 and 3: the row enlisted with the action's frame, validated with the sender's
            // names and the day's count, and persisted with its screenshot's confirm and the notice ---
            SupportRequest row = Row(submission, context, options, dependencies.Versions.DistributionVersion);
            PendingSubmission pending = new(sender, recipients, options.MaxRequestsPerUserPerDay, SupportSubmissions.StartOfDay(context.Today, TenantZone(context)));
            _pending = pending;
            int requestId;
            try
            {
                EnlistedSave<SupportRequest> saved = await this.EnlistSaveAsync(
                    openWrites,
                    [row],
                    new EnlistSaveOptions { MapPath = SupportSubmissions.ToSubmission }).ConfigureAwait(false);
                _ = await openWrites.PersistAsync(cancellationToken).ConfigureAwait(false);
                requestId = saved.Rows[0].Id;
            }
            finally
            {
                _pending = null;
            }

            // --- Committed: counted and logged once, never for a submit that rolled back ---
            dependencies.Metrics.Submitted(screenshot: row.ScreenshotId is not null, pageData: row.IncludesPageData);
            SupportLog.SupportRequestSubmitted(dependencies.Logger, tenantId, requestId);
            return new SupportRequestReceipt(requestId, recipients.Length > 0);
        }

        /// <inheritdoc />
        protected override async Task ValidateAsync(SaveContext<SupportRequest> context)
        {
            ArgumentNullException.ThrowIfNull(context);

            // Rows reach this stack only through a submit, which arms the pending state first.
            if (_pending is not PendingSubmission pending)
            {
                return;
            }

            // --- Two loads in the enlisted save's validation round: the sender's names and the day's count ---
            ContextRef<IReadOnlyDictionary<int, User>> senders = context.Loader.ByIds<User, int>([pending.Sender], SenderOf(context.Context));
            QueryArguments since = new QueryArguments()
                .Add(new QueryexParameterDeclaration("sender", QueryexType.QxNumeric, IsNotNull: true), (decimal)pending.Sender)
                .Add(new QueryexParameterDeclaration("since", QueryexType.QxDateTimeOffset, IsNotNull: true), pending.DayStart);
            ContextRef<int> sent = context.Loader.Count(CoreResources.SupportRequest, SentSince, pending.Limit, since);
            await context.Loader.LoadAsync().ConfigureAwait(false);

            // --- The day's limit, at the body's root ---
            if (sent.Value >= pending.Limit)
            {
                // No argument: the persist batch's re-count refuses with the code alone, and both read alike.
                context.Errors.Add(ValidationPath.Root, SupportRequestCodes.DailyLimit, AccessRefusals.Arguments());
            }

            // The notice names the sender by their names; a sender whose row did not load is named by id.
            pending.SenderName = senders.Value.TryGetValue(pending.Sender, out User? user)
                ? LocalizedText.Names(user)
                : new LocalizedText(pending.Sender.ToString(CultureInfo.InvariantCulture));
        }

        /// <inheritdoc />
        protected override Task ContributeAsync(PersistContext<SupportRequest> context)
        {
            ArgumentNullException.ThrowIfNull(context);
            switch (context)
            {
                // --- A delete withdraws each deleted row's notice, whose rows exist only as the batch's ids ---
                case DeletePersistContext<SupportRequest> delete:
                    Notifier notifier = delete.Notifier as Notifier
                        ?? throw new NotSupportedException($"A delete withdraws its rows' notices through the platform's notifier; the host registers {delete.Notifier?.GetType().Name ?? "none"}.");
                    notifier.WithdrawEach(delete.Batch, SupportNotices.DedupKeyPrefix, delete.AffectedIds);
                    break;

                // --- A submit's insert tells the administrators, in the batch that stores the row ---
                case SavePersistContext<SupportRequest> save when _pending is PendingSubmission pending:
                    foreach (SupportRequest row in save.Entities)
                    {
                        LimitGuard(save.Batch, row.Id, pending);
                        foreach (NotificationRequest notice in SupportNotices.Requested(
                            row.Id, pending.Sender, pending.SenderName, pending.Recipients, dependencies.Notifications.MaxRecipientsPerRequest))
                        {
                            save.Notify(notice);
                        }
                    }

                    break;

                default:
                    break;
            }

            return Task.CompletedTask;
        }

        // The validation round's count runs before the insert and reads only committed rows, so two
        // submits by one sender at the limit could both pass it. The persist batch takes a lock on
        // the sender, held until the transaction ends, and counts again: a second submit waits for
        // the first to commit or roll back, then sees its row. The batch's own row is excluded,
        // whichever side of the insert this statement lands on.
        /// <summary>
        ///     Appends the day's limit, re-counted under an exclusive lock on the sender that the
        ///     transaction holds until it ends, so concurrent submits by one sender never pass it together.
        /// </summary>
        /// <param name="batch">The persist batch.</param>
        /// <param name="requestId">The id of the row the batch stores.</param>
        /// <param name="pending">The submit in flight.</param>
        private static void LimitGuard(IDataBatch batch, int requestId, PendingSubmission pending)
        {
            string resource = string.Create(CultureInfo.InvariantCulture, $"{LockPrefix}{pending.Sender}");
            _ = batch.Sql(
                $"""
                DECLARE @supportLock int;
                EXEC @supportLock = sp_getapplock @Resource = {resource}, @LockMode = N'Exclusive', @LockOwner = N'Transaction', @LockTimeout = {LockTimeoutMilliseconds};
                IF @supportLock < 0 THROW 50503, N'SupportRequests.LockTimeout', 1;
                IF (SELECT COUNT(*) FROM [core].[SupportRequests]
                    WHERE [CreatedById] = {pending.Sender} AND [CreatedAt] >= {pending.DayStart} AND [Id] <> {requestId}) >= {pending.Limit}
                    THROW 50422, N'SupportRequests.DailyLimit', 1;
                """,
                options: null);
        }

        /// <summary>The row a submit stores: the body's members, cut and derived as the server stores them.</summary>
        /// <param name="submission">The body.</param>
        /// <param name="context">The request's context.</param>
        /// <param name="options">The support options.</param>
        /// <param name="serverVersion">The distribution's version.</param>
        /// <returns>The row.</returns>
        private static SupportRequest Row(SupportRequestSubmission submission, RequestContext context, SupportOptions options, string serverVersion)
        {
            return new SupportRequest
            {
                Message = submission.Message,
                UiVersion = submission.UiVersion,
                ServerVersion = serverVersion,
                RouteTemplate = submission.RouteTemplate,
                PageUrl = SupportSubmissions.PageUrl(submission.PageUrl, submission.IncludesPageData),
                TraceIds = submission.TraceIds is { Count: > 0 } traceIds ? string.Join(',', traceIds) : null,
                UserAgent = SupportSubmissions.Cut(context.UserAgent, SupportRequest.UserAgentLength),
                IncludesPageData = submission.IncludesPageData,

                // The raw text as received, which is also what the size limit measured.
                DumpJson = submission.Dump.GetRawText(),
                ScreenshotId = submission.ScreenshotId,
                ExpiresAt = context.Now.AddDays(options.RetentionDays),
            };
        }

        /// <summary>The tenant's zone, which the day's limit counts from midnight in.</summary>
        /// <param name="context">The request's context.</param>
        /// <returns>The zone: the settings', else the one the context names, else UTC.</returns>
        private static TimeZoneInfo TenantZone(RequestContext context)
        {
            return context.TenantSettings?.TimeZone
                ?? (TimeZoneInfo.TryFindSystemTimeZoneById(context.TenantTimeZone, out TimeZoneInfo? zone) ? zone : TimeZoneInfo.Utc);
        }

        /// <summary>
        ///     The select of the sender's row: the name twins the tenant's query schema declares, since
        ///     a twin of an unconfigured content language does not compile.
        /// </summary>
        /// <param name="context">The request's context.</param>
        /// <returns>The select.</returns>
        private static string SenderOf(RequestContext context)
        {
            return (context.TenantSettings?.Shape ?? MultilingualShape.Primary) switch
            {
                MultilingualShape.All => SenderSelect3,
                MultilingualShape.PrimaryAndSecondary => SenderSelect2,
                MultilingualShape.Primary => SenderSelect,
                _ => SenderSelect,
            };
        }

        /// <summary>The state of the submit in flight, which its enlisted save's validation and persist read.</summary>
        /// <param name="Sender">The sending member.</param>
        /// <param name="Recipients">The administrators to tell, the sender not among them.</param>
        /// <param name="Limit">The most requests a user may send a day.</param>
        /// <param name="DayStart">When the day started in the tenant's zone.</param>
        private sealed record PendingSubmission(int Sender, int[] Recipients, int Limit, DateTimeOffset DayStart)
        {
            /// <summary>The sender's name in each content language, which the validation round loads.</summary>
            public LocalizedText SenderName { get; set; } = new(Sender.ToString(CultureInfo.InvariantCulture));
        }
    }
}
