// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.Globalization;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Blobs;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Jobs;
using Tellma.Core.Abstractions.Support;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.IntegrationTests.Access;
using Tellma.Core.IntegrationTests.Support;
using Tellma.Core.Jobs;
using Tellma.Core.Support;
using Tellma.Testing.Entities;

namespace Tellma.Core.IntegrationTests.Jobs
{
    /// <summary>
    ///     The nightly file retention end to end against SQL Server, run by one poll of the job
    ///     machinery as its built-in schedule's system user: the expired exports, imports and support
    ///     requests deleted through their stacks, each deleted row's file released for the sweep and
    ///     each deleted request's notices withdrawn, while the rows not yet expired and the expired
    ///     imports whose job may still run stay with their files; more expired rows than a page
    ///     holds deleted page by page; and the run going on while the tenant is read-only, deleting
    ///     from all three tables and withdrawing a deleted request's notices.
    /// </summary>
    /// <remarks>The class has its own databases; each test works on rows of its own and counts only those.</remarks>
    /// <param name="fixture">The databases and the instance that takes support requests and runs the jobs.</param>
    [Trait("Category", "Integration")]
    public sealed class FileRetentionTests(SupportDatabase fixture) : IClassFixture<SupportDatabase>
    {
        /// <summary>The statuses of a job that may still run.</summary>
        private static readonly string[] LiveStatuses = [nameof(JobStatus.Pending), nameof(JobStatus.Running), nameof(JobStatus.Held), nameof(JobStatus.PendingConfirmation)];

        /// <summary>The bytes of a PNG signature.</summary>
        private static readonly byte[] PngSignature = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        [Fact]
        public async Task Expired_rows_are_deleted_with_their_files_released_and_notices_withdrawn_and_the_rest_stay()
        {
            const int Tenant = ConnectDatabase.TenantA;
            (int member, string memberSubject) = await fixture.SeedMemberAsync(Tenant, "Rhea Retained");
            (_, string otherSubject) = await fixture.SeedMemberAsync(Tenant, "Sol Second");
            (int administrator, _) = await fixture.SeedMemberAsync(Tenant, "Ada Admin", administrator: true);

            // --- Exports: two expired, one not ---
            Row[] expiredExports = [await SeedExportAsync(Tenant, member, expired: true), await SeedExportAsync(Tenant, member, expired: true)];
            Row freshExport = await SeedExportAsync(Tenant, member, expired: false);

            // --- Imports: expired with an ended job, expired with no job left, expired with each
            // status of a job that may still run, and one not expired whose job ended ---
            Row endedImport = await SeedImportAsync(Tenant, member, expired: true, nameof(JobStatus.Succeeded));
            Row orphanImport = await SeedImportAsync(Tenant, member, expired: true, status: null);
            List<Row> liveImports = [];
            foreach (string status in LiveStatuses)
            {
                liveImports.Add(await SeedImportAsync(Tenant, member, expired: true, status));
            }

            Row freshImport = await SeedImportAsync(Tenant, member, expired: false, nameof(JobStatus.Failed));

            // --- Support requests, each with its screenshot and its administrator's notice, from two
            // members: two moved past their expiry ---
            Row[] expiredRequests = [await SubmitAsync(Tenant, memberSubject), await SubmitAsync(Tenant, otherSubject)];
            Row freshRequest = await SubmitAsync(Tenant, memberSubject);
            await fixture.Connect.ExecuteAsync(
                Tenant,
                Sql($"UPDATE [core].[SupportRequests] SET [ExpiresAt] = DATEADD(minute, -1, SYSUTCDATETIME()) WHERE [Id] IN ({expiredRequests[0].Id}, {expiredRequests[1].Id});"));
            foreach (Row expired in expiredRequests)
            {
                Assert.Contains(administrator, await NoticeRecipientsAsync(Tenant, expired.Id));
            }

            // --- One run of the built-in schedule's job ---
            int jobId = await InsertRetentionJobAsync(Tenant);
            fixture.Logs.Clear();
            PolledJob polled = Assert.Single(await JobPollDriver.PollOnceAsync(fixture.Instance, Tenant, [FileRetentionHandler.Key], Token, Token));
            Assert.Equal((jobId, PolledJobEnd.Completed, JobStatus.Succeeded), (polled.JobId, polled.End, polled.Status));

            // --- The expired rows are gone, the imports whose job may still run and the fresh rows stay ---
            Assert.Equal([freshExport.Id], await IdsAsync(Tenant, "Exports", [.. expiredExports, freshExport]));
            int[] keptImports = [.. liveImports.Select(static row => row.Id), freshImport.Id];
            Assert.Equal(keptImports, await IdsAsync(Tenant, "Imports", [endedImport, orphanImport, .. liveImports, freshImport]));
            Assert.Equal([freshRequest.Id], await IdsAsync(Tenant, "SupportRequests", [.. expiredRequests, freshRequest]));

            // --- Each deleted row's file is released for the sweep; every kept row's stays committed ---
            foreach (Row deleted in expiredExports.Concat(expiredRequests).Append(endedImport).Append(orphanImport))
            {
                Assert.Equal(nameof(BlobState.Released), await BlobStateAsync(Tenant, deleted.FileId));
            }

            foreach (Row kept in new[] { freshExport, freshImport, freshRequest }.Concat(liveImports))
            {
                Assert.Equal(nameof(BlobState.Committed), await BlobStateAsync(Tenant, kept.FileId));
            }

            // --- The deleted requests' notices are withdrawn; the fresh one's stay ---
            foreach (Row expired in expiredRequests)
            {
                Assert.Empty(await NoticeRecipientsAsync(Tenant, expired.Id));
            }

            Assert.Contains(administrator, await NoticeRecipientsAsync(Tenant, freshRequest.Id));

            // --- The run's last progress counts what it deleted from each table. The log renders the
            // message in the invariant culture, whose plural rule reads a count of one as "other",
            // so every count here is above one ---
            Assert.Equal("Deleted 2 exports, 2 imports and 2 support requests.", LastProgress());
        }

        [Fact]
        public async Task More_expired_exports_than_a_page_holds_are_deleted_page_by_page()
        {
            const int Tenant = ConnectDatabase.TenantB;
            (int member, _) = await fixture.SeedMemberAsync(Tenant, "Paige Pages");

            // --- A page and one more of expired exports with no file, and one not yet expired ---
            int count = FileRetentionHandler.PageSize + 1;
            await fixture.Connect.ExecuteAsync(Tenant, Sql($"""
                INSERT INTO [core].[Exports] ([Id], [Resource], [Kind], [ExpiresAt], [CreatedAt], [CreatedById], [ModifiedAt], [ModifiedById])
                SELECT NEXT VALUE FOR [core].[sq_Exports], 'gl.Center', 'Display', DATEADD(day, -1, SYSUTCDATETIME()), SYSUTCDATETIME(), {member}, SYSUTCDATETIME(), {member}
                FROM (SELECT TOP ({count}) 1 AS [n] FROM sys.all_columns) AS [c];
                """));
            Row fresh = await SeedExportAsync(Tenant, member, expired: false);

            int jobId = await InsertRetentionJobAsync(Tenant);
            fixture.Logs.Clear();
            PolledJob polled = Assert.Single(await JobPollDriver.PollOnceAsync(fixture.Instance, Tenant, [FileRetentionHandler.Key], Token, Token));

            // --- A full page, then the short one; only the fresh export is left ---
            Assert.Equal((jobId, JobStatus.Succeeded), (polled.JobId, polled.Status));
            Assert.Equal(
                fresh.Id,
                await fixture.Connect.ScalarAsync<int>(Tenant, Sql($"SELECT [Id] FROM [core].[Exports] WHERE [CreatedById] = {member};")));
            Assert.Equal(
                [
                    string.Create(CultureInfo.InvariantCulture, $"Deleted {FileRetentionHandler.PageSize} exports, 0 imports and 0 support requests."),
                    string.Create(CultureInfo.InvariantCulture, $"Deleted {count} exports, 0 imports and 0 support requests."),
                ],
                Progress().Distinct());
        }

        [Fact]
        public async Task The_retention_runs_and_deletes_on_a_read_only_tenant()
        {
            const int Tenant = ConnectDatabase.TenantB;
            (int member, string memberSubject) = await fixture.SeedMemberAsync(Tenant, "Otto Readonly");
            (int administrator, _) = await fixture.SeedMemberAsync(Tenant, "Ada Readonly", administrator: true);
            Row expired = await SeedExportAsync(Tenant, member, expired: true);
            Row ended = await SeedImportAsync(Tenant, member, expired: true, nameof(JobStatus.Cancelled));

            // --- A support request submitted while the tenant is active, its administrator's notice
            // stored, then moved past its expiry: its delete also withdraws the notice ---
            Row request = await SubmitAsync(Tenant, memberSubject);
            await fixture.Connect.ExecuteAsync(Tenant, Sql($"UPDATE [core].[SupportRequests] SET [ExpiresAt] = DATEADD(minute, -1, SYSUTCDATETIME()) WHERE [Id] = {request.Id};"));
            Assert.Contains(administrator, await NoticeRecipientsAsync(Tenant, request.Id));
            int jobId = await InsertRetentionJobAsync(Tenant);

            // --- The worker claims the handler on a read-only tenant, and its deletes pass the tenant-state verdict ---
            fixture.Registry.Set(Tenant, TenantState.ReadOnly);
            PolledJob polled;
            try
            {
                polled = Assert.Single(await JobPollDriver.PollOnceAsync(fixture.Instance, Tenant, [FileRetentionHandler.Key], Token, Token));
            }
            finally
            {
                fixture.Registry.Set(Tenant, TenantState.Active);
            }

            Assert.Equal((jobId, JobStatus.Succeeded), (polled.JobId, polled.Status));
            Assert.Empty(await IdsAsync(Tenant, "Exports", expired));
            Assert.Empty(await IdsAsync(Tenant, "Imports", ended));
            Assert.Empty(await IdsAsync(Tenant, "SupportRequests", request));
            foreach (Row deleted in new[] { expired, ended, request })
            {
                Assert.Equal(nameof(BlobState.Released), await BlobStateAsync(Tenant, deleted.FileId));
            }

            // --- The withdrawal of the notices, a write to a second table, passed the verdict too ---
            Assert.Empty(await NoticeRecipientsAsync(Tenant, request.Id));
        }

        // --- Helpers ---

        /// <summary>Seeds an export record with its committed workbook.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="userId">The creator.</param>
        /// <param name="expired">Whether its expiry has passed.</param>
        /// <returns>The record and its file.</returns>
        private async Task<Row> SeedExportAsync(int tenantId, int userId, bool expired)
        {
            int fileId = await SeedBlobAsync(tenantId, userId, Export.FileKind);
            int id = await fixture.Connect.ScalarAsync<int>(tenantId, Sql($"""
                DECLARE @id int = NEXT VALUE FOR [core].[sq_Exports];
                INSERT INTO [core].[Exports] ([Id], [Resource], [Kind], [FileName], [FileId], [RowCount], [ExpiresAt], [CreatedAt], [CreatedById], [ModifiedAt], [ModifiedById])
                VALUES (@id, 'gl.Center', 'Display', N'centers.xlsx', {fileId}, 1, {Expiry(expired)}, SYSUTCDATETIME(), {userId}, SYSUTCDATETIME(), {userId});
                SELECT @id;
                """));
            return new Row(id, fileId);
        }

        /// <summary>Seeds an import record with its committed upload and, unless none, its job in a status.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="userId">The creator.</param>
        /// <param name="expired">Whether its expiry has passed.</param>
        /// <param name="status">The job's status; null for a record whose job is gone.</param>
        /// <returns>The record and its file.</returns>
        private async Task<Row> SeedImportAsync(int tenantId, int userId, bool expired, string? status)
        {
            int fileId = await SeedBlobAsync(tenantId, userId, Import.FileKind);
            string job = "NULL";
            if (status is not null)
            {
                // A live job is due a day from now, so nothing but this test's retention is due.
                bool ended = !LiveStatuses.Contains(status);
                string lease = status == nameof(JobStatus.Running) ? "NEWID(), DATEADD(minute, 5, SYSUTCDATETIME())" : "NULL, NULL";
                string confirmations = status == nameof(JobStatus.PendingConfirmation) ? "N'[]'" : "NULL";
                string completedAt = ended ? "SYSUTCDATETIME()" : "NULL";
                job = (await fixture.Connect.ScalarAsync<int>(tenantId, Sql($"""
                    DECLARE @id int = NEXT VALUE FOR [core].[sq_Jobs];
                    INSERT INTO [core].[Jobs] ([Id], [HandlerKey], [Status], [DueAt], [RunAsUserId], [CreatedAt], [CompletedAt], [LeaseToken], [LeaseExpiresAt], [PendingConfirmationsJson])
                    VALUES (@id, N'fixture.probe', '{status}', DATEADD(day, 1, SYSUTCDATETIME()), {userId}, SYSUTCDATETIME(), {completedAt}, {lease}, {confirmations});
                    SELECT @id;
                    """))).ToString(CultureInfo.InvariantCulture);
            }

            int id = await fixture.Connect.ScalarAsync<int>(tenantId, Sql($"""
                DECLARE @id int = NEXT VALUE FOR [core].[sq_Imports];
                INSERT INTO [core].[Imports] ([Id], [Resource], [Mode], [FileId], [ExpiresAt], [JobId], [CreatedAt], [CreatedById], [ModifiedAt], [ModifiedById])
                VALUES (@id, 'gl.Center', 'Insert', {fileId}, {Expiry(expired)}, {job}, SYSUTCDATETIME(), {userId}, SYSUTCDATETIME(), {userId});
                SELECT @id;
                """));
            return new Row(id, fileId);
        }

        /// <summary>Seeds a committed blob row of a kind, as the attach of an upload leaves it.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="userId">The uploader.</param>
        /// <param name="kind">The blob's kind.</param>
        /// <returns>The blob's id.</returns>
        private Task<int> SeedBlobAsync(int tenantId, int userId, string kind)
        {
            string storageKey = BlobName.Primary(kind, Guid.NewGuid().ToString("N"));
            return fixture.Connect.ScalarAsync<int>(tenantId, Sql($"""
                DECLARE @id int = NEXT VALUE FOR [core].[sq_Blobs];
                INSERT INTO [core].[Blobs] ([Id], [Kind], [State], [ContentType], [FileName], [Size], [Variants], [CreatedAt], [CreatedById], [CommittedAt], [ExpiresAt], [Sha256], [StorageKey])
                VALUES (@id, N'{kind}', '{BlobState.Committed}', N'{BlobContentTypes.Xlsx}', N'book.xlsx', 1, N'', SYSUTCDATETIME(), {userId}, SYSUTCDATETIME(), NULL, 0x{new string('0', 64)}, N'{storageKey}');
                SELECT @id;
                """));
        }

        /// <summary>Submits a support request with a screenshot as a member, through the action invoker, as its route does.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="subject">The member's subject.</param>
        /// <returns>The request and its screenshot.</returns>
        private async Task<Row> SubmitAsync(int tenantId, string subject)
        {
            await using AsyncServiceScope scope = await fixture.ScopeAsync(subject, tenantId);

            // --- The screenshot, staged as the member ---
            byte[] png = new byte[32];
            PngSignature.CopyTo(png, 0);
            BlobDescriptor screenshot = await scope.ServiceProvider.GetRequiredService<IBlobService>().StageAsync(
                new BlobStageRequest(SupportRequest.ScreenshotKind, new MemoryStream(png, writable: false), png.Length, BlobContentTypes.Png, "screen.png"),
                Token);

            // --- The submit, which attaches it ---
            using var document = JsonDocument.Parse(/*lang=json,strict*/ """{"format":"tellma-support-dump","includesPageData":false}""");
            SupportRequestSubmission body = new("It broke.", "1.2.3", "/app/:tenantId/orders", null, [], false, document.RootElement.Clone(), screenshot.Id);
            ApiActionDescriptor submit = scope.ServiceProvider.GetRequiredService<IStackRegistry>().Find(CoreResources.SupportRequest)!.Actions
                .OfType<ApiActionDescriptor>()
                .Single(static action => action.Name == SupportRequestService.SubmitAction);
            SupportRequestReceipt receipt = Assert.IsType<SupportRequestReceipt>(await scope.ServiceProvider.GetRequiredService<IApiActionInvoker>().InvokeAsync(submit, body, Token));
            return new Row(receipt.Id, screenshot.Id);
        }

        /// <summary>Stores a due job of the file retention, run as the system user and requested by no one, as its built-in schedule fires it.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <returns>The job's id.</returns>
        private Task<int> InsertRetentionJobAsync(int tenantId)
        {
            return fixture.Connect.ScalarAsync<int>(tenantId, Sql($"""
                DECLARE @id int = NEXT VALUE FOR [core].[sq_Jobs];
                INSERT INTO [core].[Jobs] ([Id], [HandlerKey], [Status], [DueAt], [Attempts], [RunAsUserId], [ScheduleId], [CreatedAt])
                VALUES (@id, N'{FileRetentionHandler.Key}', 'Pending', DATEADD(second, -5, SYSUTCDATETIME()), 0, {WellKnownIds.SystemUserId}, {FileRetentionHandler.ScheduleId}, SYSUTCDATETIME());
                SELECT @id;
                """));
        }

        /// <summary>The ids of the named rows of a core table that still stand, in id order.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="table">The table.</param>
        /// <param name="rows">The rows.</param>
        /// <returns>The ids found.</returns>
        private async Task<int[]> IdsAsync(int tenantId, string table, params Row[] rows)
        {
            string ids = string.Join(", ", rows.Select(static row => row.Id.ToString(CultureInfo.InvariantCulture)));
            string? found = await fixture.Connect.ScalarAsync<string>(tenantId, Sql($"""
                SELECT STRING_AGG(CAST([Id] AS nvarchar(11)), N',') WITHIN GROUP (ORDER BY [Id]) FROM [core].[{table}] WHERE [Id] IN ({ids});
                """));
            return found is null ? [] : [.. found.Split(',').Select(static id => int.Parse(id, CultureInfo.InvariantCulture))];
        }

        /// <summary>A blob's state.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="blobId">The blob.</param>
        /// <returns>The state's name.</returns>
        private async Task<string> BlobStateAsync(int tenantId, int blobId)
        {
            return (await fixture.Connect.ScalarAsync<string>(tenantId, Sql($"SELECT [State] FROM [core].[Blobs] WHERE [Id] = {blobId};")))!;
        }

        /// <summary>The recipients of a support request's notices, in id order.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="requestId">The request.</param>
        /// <returns>The recipients.</returns>
        private async Task<int[]> NoticeRecipientsAsync(int tenantId, int requestId)
        {
            string? found = await fixture.Connect.ScalarAsync<string>(tenantId, Sql($"""
                SELECT STRING_AGG(CAST([UserId] AS nvarchar(11)), N',') WITHIN GROUP (ORDER BY [UserId]) FROM [core].[Notifications] WHERE [DedupKey] = N'{SupportNotices.DedupKey(requestId)}';
                """));
            return found is null ? [] : [.. found.Split(',').Select(static id => int.Parse(id, CultureInfo.InvariantCulture))];
        }

        /// <summary>The progress messages the runs since the log was cleared reported, in order.</summary>
        /// <returns>The rendered messages.</returns>
        private IEnumerable<string?> Progress()
        {
            return fixture.Logs.GetSnapshot()
                .Where(static record => record.Id.Name == "JobProgress")
                .Select(static record => record.StructuredState!.Single(static pair => pair.Key == "Message").Value);
        }

        /// <summary>The last progress message the runs since the log was cleared reported.</summary>
        /// <returns>The rendered message.</returns>
        private string? LastProgress()
        {
            return Progress().Last();
        }

        /// <summary>The expiry of a seeded row: a minute ago, or a week from now.</summary>
        /// <param name="expired">Whether it has passed.</param>
        /// <returns>The expression.</returns>
        private static string Expiry(bool expired)
        {
            return expired ? "DATEADD(minute, -1, SYSUTCDATETIME())" : "DATEADD(day, 7, SYSUTCDATETIME())";
        }

        /// <summary>A statement formatted in the invariant culture.</summary>
        /// <param name="text">The statement.</param>
        /// <returns>Its text.</returns>
        private static string Sql(FormattableString text)
        {
            return FormattableString.Invariant(text);
        }

        /// <summary>A seeded or submitted row and the blob it owns.</summary>
        /// <param name="Id">The row's id.</param>
        /// <param name="FileId">Its file's blob id.</param>
        private sealed record Row(int Id, int FileId);
    }
}
