// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Blobs;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Support;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Provisioning;
using Tellma.Core.Support;
using Tellma.Core.Tenancy;

namespace Tellma.Core.AspNetCore.Surfaces
{
    // Spec 0026 §12.7: the provider's support team reads a tenant's support requests as the tenant's
    // system user, in a scope that admits a frozen or read-only tenant, so a tenant that cannot write
    // still shows what it sent. A suspended tenant is refused as every scope refuses it; a retired,
    // unknown or still provisioning one is absent. The list is one read statement, and so is the read
    // of one request by its number; the document and the screenshot go through the stack's details
    // read and the blob service's resolution, whose checks the system user passes unrestricted. Every
    // read the tenant's state admits is logged.
    /// <summary>The reads of the admin surface's support routes, each in a system scope of the tenant it names.</summary>
    internal static class AdminSupportRequests
    {
        /// <summary>The page size when the caller names none.</summary>
        public const int DefaultTake = 50;

        /// <summary>The largest page a caller may ask for.</summary>
        public const int MaxTake = 100;

        /// <summary>
        ///     A page of a tenant's support requests, newest first by when they were sent, the later
        ///     number first between two sent at the same instant: those after the request
        ///     <paramref name="before" /> in that order, or the newest when it is null.
        /// </summary>
        /// <remarks>
        ///     The order is by time, not by number: numbers come from ranges each process reserves
        ///     ahead, and a number a refused submit gave back goes to a later one, so a later request
        ///     may carry a lower number.
        /// </remarks>
        /// <param name="services">The application's services.</param>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="before">The request the page starts after, the last of the previous page; null for the newest.</param>
        /// <param name="take">The page's size, from 1 to <see cref="MaxTake" />.</param>
        /// <param name="clientId">The control plane's client that reads, for the audit log.</param>
        /// <param name="cancellationToken">Cancels the read.</param>
        /// <returns>The page.</returns>
        /// <exception cref="TenantUnavailableException">The tenant is suspended, retired, unknown or still provisioning.</exception>
        /// <exception cref="NotFoundException">The tenant holds no request <paramref name="before" />.</exception>
        public static async Task<IReadOnlyList<AdminSupportRequest>> ListAsync(
            IServiceProvider services, int tenantId, int? before, int take, string clientId, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentOutOfRangeException.ThrowIfLessThan(take, 1);
            ArgumentOutOfRangeException.ThrowIfGreaterThan(take, MaxTake);

            await using TenantScope scope = await OpenAsync(services, tenantId, cancellationToken).ConfigureAwait(false);

            // --- One read statement: the page, each row with its sender and its document's size, and
            // whether the request the page starts after exists ---
            BatchResult<RawResult>? page = null;
            IReadOnlyList<AdminSupportRequest> requests;
            try
            {
                requests = await scope.Services.GetRequiredService<IGuardedBatchRunner>().RunAsync(
                    BatchPurpose.Read,
                    (_, batch) =>
                    {
                        // IX_SupportRequests_CreatedAt holds the rows newest first, (CreatedAt, Id) both
                        // descending, which the read walks from the cursor's place.
                        page = before is int cursor
                            ? batch.Sql(
                                $"""
                                SELECT TOP ({take}) R.[Id], R.[CreatedAt], U.[Name1], U.[Email], R.[Message], R.[UiVersion], R.[ServerVersion],
                                    R.[RouteTemplate], R.[PageUrl], R.[TraceIds], R.[UserAgent], R.[IncludesPageData],
                                    CAST(IIF(R.[ScreenshotId] IS NULL, 0, 1) AS bit), CAST(DATALENGTH(R.[DumpJson]) AS bigint), R.[ExpiresAt]
                                FROM [core].[SupportRequests] AS C
                                INNER JOIN [core].[SupportRequests] AS R
                                    ON R.[CreatedAt] <= C.[CreatedAt] AND (R.[CreatedAt] < C.[CreatedAt] OR R.[Id] < C.[Id])
                                INNER JOIN [core].[Users] AS U ON U.[Id] = R.[CreatedById]
                                WHERE C.[Id] = {cursor}
                                ORDER BY R.[CreatedAt] DESC, R.[Id] DESC;
                                SELECT COUNT(*) FROM [core].[SupportRequests] WHERE [Id] = {cursor};
                                """,
                                new SqlOptions(resultSets: 2))
                            : batch.Sql(
                                $"""
                                SELECT TOP ({take}) R.[Id], R.[CreatedAt], U.[Name1], U.[Email], R.[Message], R.[UiVersion], R.[ServerVersion],
                                    R.[RouteTemplate], R.[PageUrl], R.[TraceIds], R.[UserAgent], R.[IncludesPageData],
                                    CAST(IIF(R.[ScreenshotId] IS NULL, 0, 1) AS bit), CAST(DATALENGTH(R.[DumpJson]) AS bigint), R.[ExpiresAt]
                                FROM [core].[SupportRequests] AS R INNER JOIN [core].[Users] AS U ON U.[Id] = R.[CreatedById]
                                ORDER BY R.[CreatedAt] DESC, R.[Id] DESC;
                                """,
                                new SqlOptions(resultSets: 1));
                        return ValueTask.CompletedTask;
                    },
                    (_, _) =>
                    {
                        // A cursor the tenant does not hold has no place in the order: deleted by the
                        // retention or an administrator since the previous page, or never sent.
                        IReadOnlyList<QueryRowSet> sets = page!.Value.ResultSets;
                        return before is int cursor && ((int[])sets[1].GetBuffer(0))[0] == 0
                            ? throw Absent(cursor)
                            : Rows(sets[0]);
                    },
                    cancellationToken).ConfigureAwait(false);
            }
            catch (NotFoundException) when (before is int refused)
            {
                // Every call is audited (spec 0026 §12.7), a refused one too: the refusal tells the
                // caller whether that request exists, so the line names the request asked after.
                Audit(services, tenantId, [refused], clientId);
                throw;
            }

            Audit(services, tenantId, requests.Select(static request => request.Id), clientId);
            return requests;
        }

        /// <summary>One of a tenant's support requests, by its number.</summary>
        /// <param name="services">The application's services.</param>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="requestId">The request.</param>
        /// <param name="clientId">The control plane's client that reads, for the audit log.</param>
        /// <param name="cancellationToken">Cancels the read.</param>
        /// <returns>The request, as the list shows it.</returns>
        /// <exception cref="TenantUnavailableException">The tenant is suspended, retired, unknown or still provisioning.</exception>
        /// <exception cref="NotFoundException">The tenant holds no such request.</exception>
        public static async Task<AdminSupportRequest> GetAsync(IServiceProvider services, int tenantId, int requestId, string clientId, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(services);
            await using TenantScope scope = await OpenAsync(services, tenantId, cancellationToken).ConfigureAwait(false);

            // Audited before the read, so a request the tenant does not hold is logged too: the
            // refusal tells the caller that it does not exist.
            Audit(services, tenantId, [requestId], clientId);

            // --- One read statement, a seek on the request's key ---
            BatchResult<RawResult>? found = null;
            return await scope.Services.GetRequiredService<IGuardedBatchRunner>().RunAsync(
                BatchPurpose.Read,
                (_, batch) =>
                {
                    found = batch.Sql(
                        $"""
                        SELECT R.[Id], R.[CreatedAt], U.[Name1], U.[Email], R.[Message], R.[UiVersion], R.[ServerVersion],
                            R.[RouteTemplate], R.[PageUrl], R.[TraceIds], R.[UserAgent], R.[IncludesPageData],
                            CAST(IIF(R.[ScreenshotId] IS NULL, 0, 1) AS bit), CAST(DATALENGTH(R.[DumpJson]) AS bigint), R.[ExpiresAt]
                        FROM [core].[SupportRequests] AS R INNER JOIN [core].[Users] AS U ON U.[Id] = R.[CreatedById]
                        WHERE R.[Id] = {requestId};
                        """,
                        new SqlOptions(resultSets: 1));
                    return ValueTask.CompletedTask;
                },
                (_, _) => Rows(found!.Value.ResultSets[0]) is [AdminSupportRequest request] ? request : throw Absent(requestId),
                cancellationToken).ConfigureAwait(false);
        }

        /// <summary>A support request's diagnostic document, as the sender's client sent it.</summary>
        /// <param name="services">The application's services.</param>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="requestId">The request.</param>
        /// <param name="clientId">The control plane's client that reads, for the audit log.</param>
        /// <param name="cancellationToken">Cancels the read.</param>
        /// <returns>The document's JSON text.</returns>
        /// <exception cref="TenantUnavailableException">The tenant is suspended, retired, unknown or still provisioning.</exception>
        /// <exception cref="NotFoundException">The tenant holds no such request.</exception>
        public static async Task<string> DumpAsync(IServiceProvider services, int tenantId, int requestId, string clientId, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(services);
            await using TenantScope scope = await OpenAsync(services, tenantId, cancellationToken).ConfigureAwait(false);
            Audit(services, tenantId, [requestId], clientId);

            // --- The details read, which carries every mapped column, the document among them ---
            SupportRequest request = await DetailsAsync(scope, requestId, cancellationToken).ConfigureAwait(false);
            return request.DumpJson;
        }

        /// <summary>A support request's screenshot: its blob as resolved and its bytes opened.</summary>
        /// <param name="services">The application's services.</param>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="requestId">The request.</param>
        /// <param name="clientId">The control plane's client that reads, for the audit log.</param>
        /// <param name="cancellationToken">Cancels the read and the open.</param>
        /// <returns>The blob and its opened bytes, which the caller disposes.</returns>
        /// <exception cref="TenantUnavailableException">The tenant is suspended, retired, unknown or still provisioning.</exception>
        /// <exception cref="NotFoundException">The tenant holds no such request, the request has no screenshot, or its object is gone.</exception>
        public static async Task<(BlobDownload Blob, BlobContent Content)> ScreenshotAsync(
            IServiceProvider services, int tenantId, int requestId, string clientId, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(services);
            BlobDownload resolved;
            await using (TenantScope scope = await OpenAsync(services, tenantId, cancellationToken).ConfigureAwait(false))
            {
                Audit(services, tenantId, [requestId], clientId);

                // --- The row's screenshot, read the way the document is, then resolved as a download is ---
                SupportRequest request = await DetailsAsync(scope, requestId, cancellationToken).ConfigureAwait(false);
                resolved = request.ScreenshotId is int screenshotId
                    ? await scope.Services.GetRequiredService<IBlobService>()
                        .ResolveAsync(SupportRequest.ScreenshotKind, screenshotId, variant: null, cancellationToken).ConfigureAwait(false)
                        ?? throw Absent(requestId)
                    : throw Absent(requestId);
            }

            // --- The object, from the process's store under the tenant the route names ---
            BlobContent content = await services.GetRequiredService<IBlobStore>().OpenReadAsync(tenantId, resolved.StorageName, cancellationToken).ConfigureAwait(false)
                ?? throw Absent(requestId);
            return (resolved, content);
        }

        /// <summary>
        ///     Opens a scope of the tenant as its system user, admitting a read-only or frozen tenant.
        ///     A tenant still provisioning has no requests, so it is absent, as it is to every request.
        /// </summary>
        /// <param name="services">The application's services.</param>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="cancellationToken">Cancels the scope's initialisation.</param>
        /// <returns>The scope.</returns>
        /// <exception cref="TenantUnavailableException">The tenant is suspended, retired, unknown or still provisioning.</exception>
        private static Task<TenantScope> OpenAsync(IServiceProvider services, int tenantId, CancellationToken cancellationToken)
        {
            return services.GetRequiredService<ITenantRegistry>().Find(tenantId)?.Descriptor is { State: TenantState.Provisioning } provisioning
                ? throw new TenantUnavailableException(tenantId, provisioning.State, TenantProblemCodes.NotFound, retryAfter: null)
                : services.GetRequiredService<ITenantScopeFactory>()
                    .CreateScopeAsync(ProvisioningStepRunner.SystemSnapshot(tenantId), allowNonActive: true, cancellationToken);
        }

        /// <summary>One request through the stack's details read, which the system user passes unrestricted.</summary>
        /// <param name="scope">The tenant's system scope.</param>
        /// <param name="requestId">The request.</param>
        /// <param name="cancellationToken">Cancels the read.</param>
        /// <returns>The request.</returns>
        /// <exception cref="NotFoundException">The tenant holds no such request.</exception>
        private static async Task<SupportRequest> DetailsAsync(TenantScope scope, int requestId, CancellationToken cancellationToken)
        {
            EntitiesResult<SupportRequest> read = await scope.Services.GetRequiredService<EntityService<SupportRequest, int>>()
                .GetByIdAsync(requestId, DetailsRequest.None, cancellationToken).ConfigureAwait(false);
            return read.Entities[0];
        }

        /// <summary>The refusal of what a route cannot serve: no such request, no screenshot, or no object.</summary>
        /// <param name="requestId">The request.</param>
        /// <returns>The refusal, a plain 404.</returns>
        private static NotFoundException Absent(int requestId)
        {
            return new NotFoundException(CoreResources.SupportRequest, [requestId.ToString(CultureInfo.InvariantCulture)]);
        }

        /// <summary>Logs a read of a tenant's requests by the control plane.</summary>
        /// <param name="services">The application's services.</param>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="requestIds">The requests read.</param>
        /// <param name="clientId">The control plane's client.</param>
        private static void Audit(IServiceProvider services, int tenantId, IEnumerable<int> requestIds, string clientId)
        {
            ILogger logger = services.GetRequiredService<ILoggerFactory>().CreateLogger(SupportLog.Category);
            string ids = string.Join(",", requestIds.Select(static id => id.ToString(CultureInfo.InvariantCulture)));
            SupportLog.SupportRequestRead(logger, tenantId, ids, clientId);
        }

        /// <summary>The requests of a statement's result set, in its order.</summary>
        /// <param name="set">The result set.</param>
        /// <returns>The requests.</returns>
        private static AdminSupportRequest[] Rows(QueryRowSet set)
        {
            // The columns in the order every statement above selects them; a nullable column's buffer holds a default where its value is null.
            int[] ids = (int[])set.GetBuffer(0);
            var createdAt = (DateTimeOffset[])set.GetBuffer(1);
            string[] names = (string[])set.GetBuffer(2);
            string[] emails = (string[])set.GetBuffer(3);
            string[] messages = (string[])set.GetBuffer(4);
            string[] uiVersions = (string[])set.GetBuffer(5);
            string[] serverVersions = (string[])set.GetBuffer(6);
            string[] routeTemplates = (string[])set.GetBuffer(7);
            string[] pageUrls = (string[])set.GetBuffer(8);
            string[] traceIds = (string[])set.GetBuffer(9);
            string[] userAgents = (string[])set.GetBuffer(10);
            bool[] includesPageData = (bool[])set.GetBuffer(11);
            bool[] hasScreenshot = (bool[])set.GetBuffer(12);
            long[] dumpBytes = (long[])set.GetBuffer(13);
            var expiresAt = (DateTimeOffset[])set.GetBuffer(14);

            var rows = new AdminSupportRequest[set.RowCount];
            for (int row = 0; row < rows.Length; row++)
            {
                string? Text(string[] column, int ordinal)
                {
                    return set.IsNull(ordinal, row) ? null : column[row];
                }

                rows[row] = new AdminSupportRequest(
                    ids[row],
                    createdAt[row],
                    names[row],
                    Text(emails, 3),
                    Text(messages, 4),
                    uiVersions[row],
                    serverVersions[row],
                    Text(routeTemplates, 7),
                    Text(pageUrls, 8),
                    Text(traceIds, 9)?.Split(',') ?? [],
                    Text(userAgents, 10),
                    includesPageData[row],
                    hasScreenshot[row],
                    dumpBytes[row],
                    expiresAt[row]);
            }

            return rows;
        }
    }
}
