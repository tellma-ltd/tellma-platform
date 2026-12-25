// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.Metrics.Testing;
using Microsoft.Extensions.Logging.Testing;
using System.Diagnostics.Metrics;
using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Blobs;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Notifications;
using Tellma.Core.Abstractions.Support;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.AspNetCore.Authentication;
using Tellma.Core.AspNetCore.Surfaces;
using Tellma.Core.IntegrationTests.Access;
using Tellma.Core.Support;

namespace Tellma.Core.IntegrationTests.Support
{
    /// <summary>
    ///     Support requests end to end against SQL Server: the submit's refusals and what it stores, the
    ///     screenshot's attach, the daily limit, the self-scope, the administrators' notices and their
    ///     withdrawal, the counter and the log, a rolled-back submit, and the admin surface's reads.
    /// </summary>
    /// <remarks>
    ///     The class has its own databases. The first tenant never gains an administrator but the one
    ///     the sole-administrator test seeds; the notices' tests run on the second tenant and read its
    ///     administrators from the database.
    /// </remarks>
    /// <param name="fixture">The databases and the instance that takes support requests.</param>
    [Trait("Category", "Integration")]
    public sealed class SupportRequestTests(SupportDatabase fixture) : IClassFixture<SupportDatabase>
    {
        /// <summary>A well-formed trace id.</summary>
        private const string TraceA = "0af7651916cd43dd8448eb211c80319c";

        /// <summary>Another well-formed trace id.</summary>
        private const string TraceB = "4bf92f3577b34da6a3ce929d0e0e4736";

        /// <summary>The control plane's client the admin reads name.</summary>
        private const string ControlPlane = "control-plane";

        /// <summary>The bytes of a PNG signature.</summary>
        private static readonly byte[] PngSignature = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        // --- What a submit stores ---

        [Fact]
        public async Task A_submit_stores_the_request_with_its_document_as_sent_and_what_the_server_derives()
        {
            (int sender, string subject) = await fixture.SeedMemberAsync(ConnectDatabase.TenantA, "Ada Sender");
            string userAgent = "Mozilla/5.0 " + new string('x', 600);
            const string dump = /*lang=json,strict*/ """{ "format": "tellma-support-dump",  "includesPageData": false, "log": [ 1, 2 ] }""";

            SupportRequestReceipt receipt;
            await using (AsyncServiceScope scope = await fixture.ScopeAsync(subject, userAgent: userAgent))
            {
                receipt = await SubmitAsync(scope, Body(dump) with
                {
                    PageUrl = "https://acme.example/app/1/orders?filter=x#top",
                    TraceIds = [TraceA, TraceB],
                });
            }

            // --- Read back by its sender: the details carry the document byte for byte ---
            await using (AsyncServiceScope scope = await fixture.ScopeAsync(subject))
            {
                SupportRequest row = Assert.Single((await Service(scope).GetByIdAsync(receipt.Id, DetailsRequest.None, Token)).Entities);

                Assert.Equal(dump, row.DumpJson);
                Assert.Equal("It broke.", row.Message);
                Assert.Equal("1.2.3", row.UiVersion);
                Assert.Equal(fixture.Instance.GetRequiredService<DeploymentVersions>().DistributionVersion, row.ServerVersion);
                Assert.Equal("/app/:tenantId/orders", row.RouteTemplate);
                Assert.Equal("https://acme.example/app/1/orders", row.PageUrl);
                Assert.Equal($"{TraceA},{TraceB}", row.TraceIds);
                Assert.Equal(userAgent[..SupportRequest.UserAgentLength], row.UserAgent);
                Assert.False(row.IncludesPageData);
                Assert.Null(row.ScreenshotId);
                Assert.Equal(sender, row.CreatedById);
                Assert.InRange(row.ExpiresAt - row.CreatedAt, TimeSpan.FromDays(30) - TimeSpan.FromSeconds(5), TimeSpan.FromDays(30) + TimeSpan.FromSeconds(5));
            }
        }

        [Fact]
        public async Task A_request_with_page_data_keeps_its_whole_address_and_a_request_without_a_browser_stores_none()
        {
            (_, string subject) = await fixture.SeedMemberAsync(ConnectDatabase.TenantA, "Pat Pages");
            const string dump = /*lang=json,strict*/ """{"format":"tellma-support-dump","includesPageData":true,"page":{"rows":[1]}}""";

            await using AsyncServiceScope scope = await fixture.ScopeAsync(subject);
            SupportRequestReceipt receipt = await SubmitAsync(scope, Body(dump) with
            {
                IncludesPageData = true,
                PageUrl = "https://acme.example/app/1/orders?filter=x#top",
                Message = null,
                RouteTemplate = null,
                TraceIds = [],
            });

            SupportRequest row = Assert.Single((await Service(scope).GetByIdAsync(receipt.Id, DetailsRequest.None, Token)).Entities);
            Assert.Equal("https://acme.example/app/1/orders?filter=x#top", row.PageUrl);
            Assert.True(row.IncludesPageData);
            Assert.Null(row.Message);
            Assert.Null(row.RouteTemplate);
            Assert.Null(row.TraceIds);
            Assert.Null(row.UserAgent);
        }

        // --- What a submit refuses ---

        [Fact]
        public async Task A_malformed_body_is_refused_at_its_member_before_anything_is_stored()
        {
            (int sender, string subject) = await fixture.SeedMemberAsync(ConnectDatabase.TenantA, "Mal Formed");
            await using AsyncServiceScope scope = await fixture.ScopeAsync(subject);

            ValidationException traceIds = await Assert.ThrowsAsync<ValidationException>(() => SubmitAsync(scope, Body() with { TraceIds = [TraceA, "NOT-A-TRACE-ID"] }));
            ValidationError traceId = Assert.Single(traceIds.Errors);
            Assert.Equal((ValidationPath.Root.Property(nameof(SupportRequestSubmission.TraceIds)).Index(1), SupportRequestCodes.TraceId), (traceId.Path, traceId.Code));

            ValidationException document = await Assert.ThrowsAsync<ValidationException>(() => SubmitAsync(scope, Body("[]")));
            ValidationError dump = Assert.Single(document.Errors);
            Assert.Equal((ValidationPath.Root.Property(nameof(SupportRequestSubmission.Dump)), SupportRequestCodes.DumpInvalid), (dump.Path, dump.Code));

            Assert.Equal(0, await CountAsync(ConnectDatabase.TenantA, sender));
        }

        [Fact]
        public async Task A_deployment_that_does_not_take_support_requests_refuses_every_submit()
        {
            (int sender, string subject) = await fixture.SeedMemberAsync(ConnectDatabase.TenantA, "Dee Disabled");
            await using ServiceProvider disabled = fixture.Connect.CreateInstance(
                configure: static services => services.Configure<SupportOptions>(static options => options.Enabled = false));
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject, services: disabled);

            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => SubmitAsync(scope, Body()));
            ValidationError error = Assert.Single(refused.Errors);
            Assert.Equal((ValidationPath.Root, SupportRequestCodes.Disabled), (error.Path, error.Code));
            Assert.Equal(0, await CountAsync(ConnectDatabase.TenantA, sender));
        }

        [Fact]
        public async Task A_member_stores_at_most_the_daily_limit_and_another_member_is_not_counted()
        {
            (int sender, string subject) = await fixture.SeedMemberAsync(ConnectDatabase.TenantA, "Lim Itless");
            (_, string other) = await fixture.SeedMemberAsync(ConnectDatabase.TenantA, "Oth Er");

            await using (AsyncServiceScope scope = await fixture.ScopeAsync(subject))
            {
                for (int index = 0; index < SupportDatabase.DailyLimit; index++)
                {
                    _ = await SubmitAsync(scope, Body());
                }

                ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => SubmitAsync(scope, Body()));
                ValidationError error = Assert.Single(refused.Errors);
                Assert.Equal((ValidationPath.Root, SupportRequestCodes.DailyLimit), (error.Path, error.Code));
                Assert.DoesNotContain("max", error.Arguments.Keys);
            }

            Assert.Equal(SupportDatabase.DailyLimit, await CountAsync(ConnectDatabase.TenantA, sender));
            await using (AsyncServiceScope scope = await fixture.ScopeAsync(other))
            {
                _ = await SubmitAsync(scope, Body());
            }
        }

        [Fact]
        public async Task The_daily_limit_counts_from_midnight_in_the_tenants_zone_a_request_at_midnight_included()
        {
            (int sender, string subject) = await fixture.SeedMemberAsync(ConnectDatabase.TenantA, "Mid Night");
            await using AsyncServiceScope scope = await fixture.ScopeAsync(subject);
            for (int index = 0; index < SupportDatabase.DailyLimit; index++)
            {
                _ = await SubmitAsync(scope, Body());
            }

            // --- Midnight in the tenant's zone, worked out here rather than by the service ---
            RequestContext context = scope.ServiceProvider.GetRequiredService<IRequestContextAccessor>().Current;
            TimeZoneInfo zone = context.TenantSettings?.TimeZone ?? TimeZoneInfo.FindSystemTimeZoneById(context.TenantTimeZone);
            DateTime midnight = TimeZoneInfo.ConvertTime(context.Now, zone).Date;
            DateTimeOffset dayStart = new(midnight, zone.GetUtcOffset(midnight));

            // --- All but one of the day's requests move to just before midnight, the last to midnight itself ---
            await fixture.Connect.ExecuteAsync(ConnectDatabase.TenantA, string.Create(CultureInfo.InvariantCulture, $"""
                UPDATE R SET [CreatedAt] = CASE WHEN R.[Id] = (SELECT MAX([Id]) FROM [core].[SupportRequests] WHERE [CreatedById] = {sender})
                    THEN CAST(N'{dayStart:yyyy-MM-ddTHH:mm:ss.fffffffzzz}' AS datetimeoffset(7))
                    ELSE CAST(N'{dayStart.AddSeconds(-1):yyyy-MM-ddTHH:mm:ss.fffffffzzz}' AS datetimeoffset(7)) END
                FROM [core].[SupportRequests] AS R WHERE R.[CreatedById] = {sender};
                """));

            // --- Only the request at midnight counts, so the day takes as many more as the limit leaves ---
            for (int index = 1; index < SupportDatabase.DailyLimit; index++)
            {
                _ = await SubmitAsync(scope, Body());
            }

            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => SubmitAsync(scope, Body()));
            Assert.Equal(SupportRequestCodes.DailyLimit, Assert.Single(refused.Errors).Code);
            Assert.Equal((2 * SupportDatabase.DailyLimit) - 1, await CountAsync(ConnectDatabase.TenantA, sender));
        }

        [Fact]
        public async Task Concurrent_submits_by_one_member_never_store_more_than_the_daily_limit()
        {
            (int sender, string subject) = await fixture.SeedMemberAsync(ConnectDatabase.TenantA, "Con Current");
            await using (AsyncServiceScope scope = await fixture.ScopeAsync(subject))
            {
                _ = await SubmitAsync(scope, Body());
            }

            // --- Several submits at once, each in its own scope, with room for the limit's rest alone ---
            const int attempts = 6;
            Task<Exception?>[] submits = [.. Enumerable.Range(0, attempts).Select(attempt => Task.Run(async () =>
            {
                await using AsyncServiceScope scope = await fixture.ScopeAsync(subject);
                try
                {
                    _ = await SubmitAsync(scope, Body());
                    return (Exception?)null;
                }
                catch (ValidationException refused)
                {
                    return refused;
                }
            }))];
            Exception?[] outcomes = await Task.WhenAll(submits);

            // --- Exactly the limit's rest pass; every other is refused for the day's limit ---
            Assert.Equal(SupportDatabase.DailyLimit - 1, outcomes.Count(static outcome => outcome is null));
            Assert.All(outcomes.OfType<ValidationException>(), refused =>
            {
                ValidationError error = Assert.Single(refused.Errors);
                Assert.Equal((ValidationPath.Root, SupportRequestCodes.DailyLimit), (error.Path, error.Code));
                Assert.DoesNotContain("max", error.Arguments.Keys);
            });
            Assert.Equal(SupportDatabase.DailyLimit, await CountAsync(ConnectDatabase.TenantA, sender));
        }

        // --- The screenshot ---

        [Fact]
        public async Task A_screenshot_the_sender_staged_is_attached_and_one_another_member_staged_is_refused_at_its_member()
        {
            (_, string subject) = await fixture.SeedMemberAsync(ConnectDatabase.TenantA, "Sam Shot");
            (_, string other) = await fixture.SeedMemberAsync(ConnectDatabase.TenantA, "Oth Shot");

            BlobDescriptor foreign;
            await using (AsyncServiceScope scope = await fixture.ScopeAsync(other))
            {
                foreign = await StagePngAsync(scope, 64);
            }

            await using (AsyncServiceScope scope = await fixture.ScopeAsync(subject))
            {
                BlobDescriptor own = await StagePngAsync(scope, 64);
                SupportRequestReceipt receipt = await SubmitAsync(scope, Body() with { ScreenshotId = own.Id });

                Assert.Equal(own.Id, Assert.Single((await Service(scope).GetByIdAsync(receipt.Id, DetailsRequest.None, Token)).Entities).ScreenshotId);
                Assert.Equal(nameof(BlobState.Committed), await BlobStateAsync(ConnectDatabase.TenantA, own.Id));

                ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => SubmitAsync(scope, Body() with { ScreenshotId = foreign.Id }));
                ValidationError error = Assert.Single(refused.Errors);
                Assert.Equal((ValidationPath.Root.Property(nameof(SupportRequestSubmission.ScreenshotId)), ValidationCodes.BlobNotAttachable), (error.Path, error.Code));
                Assert.Equal(nameof(BlobState.Staged), await BlobStateAsync(ConnectDatabase.TenantA, foreign.Id));
            }
        }

        [Fact]
        public async Task A_screenshot_is_an_image_of_the_three_web_formats()
        {
            (_, string subject) = await fixture.SeedMemberAsync(ConnectDatabase.TenantA, "Pdf Sender");
            await using AsyncServiceScope scope = await fixture.ScopeAsync(subject);
            byte[] pdf = "%PDF-1.7\n"u8.ToArray();

            BlobRejectedException refused = await Assert.ThrowsAsync<BlobRejectedException>(() => scope.ServiceProvider.GetRequiredService<IBlobService>().StageAsync(
                new BlobStageRequest(SupportRequest.ScreenshotKind, new MemoryStream(pdf, writable: false), pdf.Length, BlobContentTypes.Pdf, "report.pdf"),
                Token));
            Assert.Equal(BlobRejectedException.UnsupportedType, refused.Code);
        }

        // --- Who reads a request ---

        [Fact]
        public async Task A_member_reads_their_own_requests_alone_and_never_queries_the_document()
        {
            (_, string first) = await fixture.SeedMemberAsync(ConnectDatabase.TenantA, "Fir St");
            (_, string second) = await fixture.SeedMemberAsync(ConnectDatabase.TenantA, "Sec Ond");

            int theirs;
            await using (AsyncServiceScope scope = await fixture.ScopeAsync(first))
            {
                theirs = (await SubmitAsync(scope, Body())).Id;
            }

            await using (AsyncServiceScope scope = await fixture.ScopeAsync(second))
            {
                int own = (await SubmitAsync(scope, Body())).Id;

                RowPage page = await Service(scope).QueryAsync(new QueryRequest { Select = nameof(SupportRequest.Id) }, Token);
                Assert.Equal([own], ((int[])page.Rows.GetBuffer(0))[..page.Rows.RowCount]);
                _ = await Assert.ThrowsAsync<NotFoundException>(() => Service(scope).GetByIdAsync(theirs, DetailsRequest.None, Token));

                // The document is a JSON column, outside the query schema.
                _ = await Assert.ThrowsAsync<InvalidQueryException>(() => Service(scope).QueryAsync(new QueryRequest { Select = "Id,DumpJson" }, Token));
            }
        }

        // --- The administrators' notices ---

        [Fact]
        public async Task Every_administrator_but_the_sender_is_told_and_a_delete_by_an_administrator_or_the_system_withdraws_the_notices()
        {
            int tenant = ConnectDatabase.TenantB;
            (int member, string memberSubject) = await fixture.SeedMemberAsync(tenant, "Mia Member");
            (int ali, string aliSubject) = await fixture.SeedMemberAsync(tenant, "Ali Admin", administrator: true);
            (int bea, _) = await fixture.SeedMemberAsync(tenant, "Bea Admin", administrator: true);
            int[] administrators = await AdministratorsAsync(tenant);
            Assert.Contains(ali, administrators);
            Assert.Contains(bea, administrators);

            // --- A member's request: every administrator is told, naming the member ---
            SupportRequestReceipt fromMember;
            BlobDescriptor screenshot;
            await using (AsyncServiceScope scope = await fixture.ScopeAsync(memberSubject, tenant))
            {
                screenshot = await StagePngAsync(scope, 48);
                fromMember = await SubmitAsync(scope, Body() with { ScreenshotId = screenshot.Id });
            }

            Assert.True(fromMember.AdministratorsNotified);
            IReadOnlyList<Notice> notices = await NoticesAsync(tenant, fromMember.Id);
            Assert.Equal(administrators, notices.Select(static notice => notice.UserId));
            Assert.All(notices, notice =>
            {
                Assert.Equal(SupportNotices.RequestedType, notice.Type);
                Assert.Equal(nameof(NotificationSeverity.Warning), notice.Severity);
                Assert.Equal((CoreResources.SupportRequest, fromMember.Id, member), (notice.TargetResource, notice.TargetId, notice.ActorUserId));
                using var arguments = JsonDocument.Parse(notice.ArgumentsJson);
                Assert.Equal(fromMember.Id.ToString(CultureInfo.InvariantCulture), arguments.RootElement.GetProperty("id").GetString());
                Assert.Equal("Mia Member", arguments.RootElement.GetProperty("actorName")[0].GetString());
            });

            // --- An administrator's request, with its own screenshot: every other administrator is told ---
            SupportRequestReceipt fromAli;
            BlobDescriptor aliScreenshot;
            await using (AsyncServiceScope scope = await fixture.ScopeAsync(aliSubject, tenant))
            {
                aliScreenshot = await StagePngAsync(scope, 40);
                fromAli = await SubmitAsync(scope, Body() with { ScreenshotId = aliScreenshot.Id });
            }

            Assert.True(fromAli.AdministratorsNotified);
            Assert.Equal(administrators.Where(id => id != ali), (await NoticesAsync(tenant, fromAli.Id)).Select(static notice => notice.UserId));

            // --- An administrator's delete withdraws the member's request's notices and releases its screenshot ---
            await using (AsyncServiceScope scope = await fixture.ScopeAsync(aliSubject, tenant))
            {
                _ = await Service(scope).DeleteByIdsAsync([fromMember.Id], cancellationToken: Token);
            }

            Assert.Empty(await NoticesAsync(tenant, fromMember.Id));
            Assert.Equal(nameof(BlobState.Released), await BlobStateAsync(tenant, screenshot.Id));
            Assert.NotEmpty(await NoticesAsync(tenant, fromAli.Id));

            // --- The system user's delete, as the retention handler's, withdraws too and releases the screenshot ---
            Assert.Equal(nameof(BlobState.Committed), await BlobStateAsync(tenant, aliScreenshot.Id));
            await using (AsyncServiceScope scope = await fixture.SystemScopeAsync(tenant))
            {
                _ = await Service(scope).DeleteByIdsAsync([fromAli.Id], cancellationToken: Token);
            }

            Assert.Empty(await NoticesAsync(tenant, fromAli.Id));
            Assert.Equal(nameof(BlobState.Released), await BlobStateAsync(tenant, aliScreenshot.Id));
            Assert.Equal(0, await fixture.Connect.ScalarAsync<int>(tenant, string.Create(CultureInfo.InvariantCulture, $"SELECT COUNT(*) FROM [core].[SupportRequests] WHERE [Id] IN ({fromMember.Id}, {fromAli.Id});")));
        }

        [Fact]
        public async Task A_sender_who_is_the_only_administrator_tells_no_one()
        {
            (_, string subject) = await fixture.SeedMemberAsync(ConnectDatabase.TenantA, "Solo Admin", administrator: true);
            _ = Assert.Single(await AdministratorsAsync(ConnectDatabase.TenantA));

            await using AsyncServiceScope scope = await fixture.ScopeAsync(subject);
            SupportRequestReceipt receipt = await SubmitAsync(scope, Body());

            Assert.False(receipt.AdministratorsNotified);
            Assert.Empty(await NoticesAsync(ConnectDatabase.TenantA, receipt.Id));
        }

        // --- The counter, the log and a rolled-back submit ---

        [Fact]
        public async Task A_committed_submit_counts_once_with_its_tags_and_logs_its_tenant_and_id()
        {
            (_, string subject) = await fixture.SeedMemberAsync(ConnectDatabase.TenantA, "Cou Nted");
            using MetricCollector<long> requests = new(fixture.Instance.GetRequiredService<IMeterFactory>(), SupportTelemetryNames.MeterName, SupportTelemetryNames.Requests);
            const string dump = /*lang=json,strict*/ """{"format":"tellma-support-dump","includesPageData":true}""";

            SupportRequestReceipt receipt;
            await using (AsyncServiceScope scope = await fixture.ScopeAsync(subject))
            {
                BlobDescriptor screenshot = await StagePngAsync(scope, 32);
                receipt = await SubmitAsync(scope, Body(dump) with { IncludesPageData = true, ScreenshotId = screenshot.Id });
            }

            CollectedMeasurement<long> measurement = Assert.Single(requests.GetMeasurementSnapshot());
            Assert.Equal(1, measurement.Value);
            Assert.True(measurement.Tags[SupportTelemetryNames.ScreenshotTag] is true);
            Assert.True(measurement.Tags[SupportTelemetryNames.PageDataTag] is true);

            FakeLogRecord logged = Assert.Single(Submitted(), record => record.GetStructuredStateValue("RequestId") == receipt.Id.ToString(CultureInfo.InvariantCulture));
            Assert.Equal(ConnectDatabase.TenantA.ToString(CultureInfo.InvariantCulture), logged.GetStructuredStateValue("TenantId"));
        }

        [Fact]
        public async Task A_rolled_back_submit_stores_tells_counts_and_logs_nothing()
        {
            int tenant = ConnectDatabase.TenantB;
            (int sender, string subject) = await fixture.SeedMemberAsync(tenant, "Rol Back");
            _ = await fixture.SeedMemberAsync(tenant, "Rob Admin", administrator: true);
            using MetricCollector<long> requests = new(fixture.Instance.GetRequiredService<IMeterFactory>(), SupportTelemetryNames.MeterName, SupportTelemetryNames.Requests);
            int logged = Submitted().Count;

            await using AsyncServiceScope scope = await fixture.ScopeAsync(subject, tenant);
            BlobDescriptor screenshot = await StagePngAsync(scope, 32);
            fixture.Rollback.Armed = true;
            try
            {
                _ = await Assert.ThrowsAnyAsync<Exception>(() => SubmitAsync(scope, Body() with { ScreenshotId = screenshot.Id }));
            }
            finally
            {
                fixture.Rollback.Armed = false;
            }

            Assert.Equal(0, await CountAsync(tenant, sender));
            Assert.Equal(0, await fixture.Connect.ScalarAsync<int>(tenant, string.Create(CultureInfo.InvariantCulture, $"SELECT COUNT(*) FROM [core].[Notifications] WHERE [ActorUserId] = {sender};")));
            Assert.Equal(nameof(BlobState.Staged), await BlobStateAsync(tenant, screenshot.Id));
            Assert.Empty(requests.GetMeasurementSnapshot());
            Assert.Equal(logged, Submitted().Count);
        }

        // --- The admin surface's reads ---

        [Fact]
        public async Task The_support_team_lists_a_tenants_requests_and_reads_each_document_and_screenshot_in_every_state_that_serves_maintenance()
        {
            int tenant = ConnectDatabase.TenantA;
            (_, string subject) = await fixture.SeedMemberAsync(tenant, "Rea Der");
            const string withPage = /*lang=json,strict*/ """{"format":"tellma-support-dump","includesPageData":true,"rows":[ "a" ]}""";
            const string plain = /*lang=json,strict*/ """{"format":"tellma-support-dump","includesPageData":false}""";
            byte[] png = Png(80);

            int first;
            int second;
            int screenshotId;
            await using (AsyncServiceScope scope = await fixture.ScopeAsync(subject))
            {
                BlobDescriptor staged = await StageAsync(scope, png);
                screenshotId = staged.Id;
                first = (await SubmitAsync(scope, Body(withPage) with { IncludesPageData = true, ScreenshotId = staged.Id, TraceIds = [TraceA, TraceB] })).Id;
                second = (await SubmitAsync(scope, Body(plain) with { TraceIds = [] })).Id;
            }

            // --- The list: newest first, each with its sender and its document's size ---
            // Ids need not follow the order requests are sent in, so the order is by time, the id
            // breaking a tie.
            IReadOnlyList<AdminSupportRequest> page = await AdminSupportRequests.ListAsync(fixture.Instance, tenant, before: null, take: AdminSupportRequests.MaxTake, ControlPlane, Token);
            Assert.Equal(
                [.. page.OrderByDescending(static request => request.CreatedAt).ThenByDescending(static request => request.Id).Select(static request => request.Id)],
                page.Select(static request => request.Id));
            AdminSupportRequest listedFirst = Assert.Single(page, request => request.Id == first);
            AdminSupportRequest listedSecond = Assert.Single(page, request => request.Id == second);
            Assert.Equal(("Rea Der", $"{subject}@example.com"), (listedFirst.CreatedByName, listedFirst.CreatedByEmail));
            Assert.Equal([TraceA, TraceB], listedFirst.TraceIds);
            Assert.Empty(listedSecond.TraceIds);
            Assert.Equal((true, true, 2L * withPage.Length), (listedFirst.HasScreenshot, listedFirst.IncludesPageData, listedFirst.DumpBytes));
            Assert.Equal((false, false, 2L * plain.Length), (listedSecond.HasScreenshot, listedSecond.IncludesPageData, listedSecond.DumpBytes));

            // --- The page after a request, one at a time: the request sent before it ---
            IReadOnlyList<AdminSupportRequest> below = await AdminSupportRequests.ListAsync(fixture.Instance, tenant, before: second, take: 1, ControlPlane, Token);
            Assert.Equal([first], below.Select(static request => request.Id));

            // --- One request by its number, as the list shows it ---
            await AssertRequestAsync(tenant, listedFirst);
            await AssertRequestAsync(tenant, listedSecond);

            // --- The document as stored, and the screenshot's bytes under its own type, each an
            // attachment the browser neither caches, sniffs nor frames ---
            await AssertDumpAsync(tenant, first, withPage);
            await AssertScreenshotAsync(tenant, first, png);
            (BlobDownload blob, BlobContent content) = await AdminSupportRequests.ScreenshotAsync(fixture.Instance, tenant, first, ControlPlane, Token);
            await using (content)
            {
                Assert.Equal((screenshotId, BlobContentTypes.Png), (blob.Id, blob.ContentType));
            }

            // --- Not found: a request without a screenshot, and a request that does not exist ---
            _ = await Assert.ThrowsAsync<NotFoundException>(() => AdminSupportRequests.ScreenshotAsync(fixture.Instance, tenant, second, ControlPlane, Token));
            _ = await Assert.ThrowsAsync<NotFoundException>(() => AdminSupportRequests.DumpAsync(fixture.Instance, tenant, int.MaxValue, ControlPlane, Token));

            // --- Every read is audited with its tenant, its ids and the client: the list with the ids
            // it returned, and the page below, the request, the document and the screenshot of the first ---
            List<FakeLogRecord> audits = [.. fixture.Logs.GetSnapshot().Where(record => record.Id.Name == "SupportRequestRead"
                && record.GetStructuredStateValue("TenantId") == tenant.ToString(CultureInfo.InvariantCulture)
                && record.GetStructuredStateValue("ClientId") == ControlPlane)];
            string listed = string.Join(",", page.Select(static request => request.Id.ToString(CultureInfo.InvariantCulture)));
            Assert.Contains(audits, record => record.GetStructuredStateValue("RequestIds") == listed);
            Assert.Equal(5, audits.Count(record => record.GetStructuredStateValue("RequestIds") == first.ToString(CultureInfo.InvariantCulture)));

            // --- The states: read-only and frozen serve the support team; the others answer as absent or suspended ---
            try
            {
                fixture.Registry.Set(tenant, TenantState.ReadOnly);
                await AssertListAsync(tenant, second);
                await AssertRequestAsync(tenant, listedFirst);
                await AssertDumpAsync(tenant, first, withPage);
                await AssertScreenshotAsync(tenant, first, png);

                fixture.Registry.Set(tenant, TenantState.Frozen);
                await fixture.Connect.SetReadOnlyAsync(tenant, readOnly: true);
                try
                {
                    await AssertListAsync(tenant, second);
                    await AssertRequestAsync(tenant, listedFirst);
                    await AssertDumpAsync(tenant, first, withPage);
                    await AssertScreenshotAsync(tenant, first, png);
                }
                finally
                {
                    await fixture.Connect.SetReadOnlyAsync(tenant, readOnly: false);
                }

                foreach ((TenantState state, string code) in new[]
                {
                    (TenantState.Provisioning, TenantProblemCodes.NotFound),
                    (TenantState.Suspended, TenantProblemCodes.Suspended),
                    (TenantState.Retired, TenantProblemCodes.NotFound),
                })
                {
                    fixture.Registry.Set(tenant, state);
                    TenantUnavailableException refused = await Assert.ThrowsAsync<TenantUnavailableException>(
                        () => AdminSupportRequests.ListAsync(fixture.Instance, tenant, before: null, take: 10, ControlPlane, Token));
                    Assert.Equal(code, refused.Code);
                    refused = await Assert.ThrowsAsync<TenantUnavailableException>(
                        () => AdminSupportRequests.GetAsync(fixture.Instance, tenant, first, ControlPlane, Token));
                    Assert.Equal(code, refused.Code);
                }
            }
            finally
            {
                fixture.Registry.Set(tenant, TenantState.Active);
            }

            TenantUnavailableException unknown = await Assert.ThrowsAsync<TenantUnavailableException>(
                () => AdminSupportRequests.ListAsync(fixture.Instance, 99, before: null, take: 10, ControlPlane, Token));
            Assert.Equal(TenantProblemCodes.NotFound, unknown.Code);
        }

        [Fact]
        public async Task A_list_refused_for_a_request_the_tenant_does_not_hold_is_audited_with_that_request()
        {
            int tenant = ConnectDatabase.TenantA;
            string client = string.Create(CultureInfo.InvariantCulture, $"support-{Guid.NewGuid():N}");

            _ = await Assert.ThrowsAsync<NotFoundException>(() => AdminSupportRequests.ListAsync(fixture.Instance, tenant, before: int.MaxValue, take: 1, client, Token));

            // --- The refusal tells the caller the request does not exist, so it is logged like any read ---
            FakeLogRecord audit = Assert.Single(fixture.Logs.GetSnapshot(), record => record.Id.Name == "SupportRequestRead"
                && record.GetStructuredStateValue("ClientId") == client);
            Assert.Equal(tenant.ToString(CultureInfo.InvariantCulture), audit.GetStructuredStateValue("TenantId"));
            Assert.Equal(int.MaxValue.ToString(CultureInfo.InvariantCulture), audit.GetStructuredStateValue("RequestIds"));
        }

        [Fact]
        public async Task A_request_another_tenant_holds_or_none_does_is_not_found_by_its_number_and_the_read_is_audited()
        {
            int tenant = ConnectDatabase.TenantA;
            (_, string subject) = await fixture.SeedMemberAsync(tenant, "Num Ber");
            int sent;
            await using (AsyncServiceScope scope = await fixture.ScopeAsync(subject))
            {
                sent = (await SubmitAsync(scope, Body())).Id;
            }

            // --- The other tenant holds no request under the number, whoever else sent one ---
            await fixture.Connect.ExecuteAsync(
                ConnectDatabase.TenantB,
                string.Create(CultureInfo.InvariantCulture, $"DELETE FROM [core].[SupportRequests] WHERE [Id] = {sent};"));
            foreach ((int asked, int number) in new[] { (ConnectDatabase.TenantB, sent), (tenant, int.MaxValue) })
            {
                string client = string.Create(CultureInfo.InvariantCulture, $"support-{Guid.NewGuid():N}");
                _ = await Assert.ThrowsAsync<NotFoundException>(() => AdminSupportRequests.GetAsync(fixture.Instance, asked, number, client, Token));

                // The refusal tells the caller the request does not exist, so it is logged like any read.
                FakeLogRecord audit = Assert.Single(fixture.Logs.GetSnapshot(), record => record.Id.Name == "SupportRequestRead"
                    && record.GetStructuredStateValue("ClientId") == client);
                Assert.Equal(asked.ToString(CultureInfo.InvariantCulture), audit.GetStructuredStateValue("TenantId"));
                Assert.Equal(number.ToString(CultureInfo.InvariantCulture), audit.GetStructuredStateValue("RequestIds"));
            }
        }

        [Fact]
        public async Task The_lists_order_by_when_requests_were_sent_so_a_later_request_with_a_lower_number_comes_first()
        {
            int tenant = ConnectDatabase.TenantA;
            (_, string subject) = await fixture.SeedMemberAsync(tenant, "Lat Er");
            int[] sent;
            await using (AsyncServiceScope scope = await fixture.ScopeAsync(subject))
            {
                sent = [(await SubmitAsync(scope, Body())).Id, (await SubmitAsync(scope, Body())).Id];
            }

            // --- The lower number sent a second after the higher, as a number a refused submit gave
            // back, or another process's earlier range, reaches a later request. Both are dated before
            // every other request, so they are the last two in every newest-first order ---
            int lower = sent.Min();
            int higher = sent.Max();
            await fixture.Connect.ExecuteAsync(
                tenant,
                string.Create(CultureInfo.InvariantCulture, $"UPDATE [core].[SupportRequests] SET [CreatedAt] = '2000-01-01T00:00:01+00:00' WHERE [Id] = {lower};"),
                string.Create(CultureInfo.InvariantCulture, $"UPDATE [core].[SupportRequests] SET [CreatedAt] = '2000-01-01T00:00:00+00:00' WHERE [Id] = {higher};"));

            // --- The support team's list: the later request, then the earlier, then nothing ---
            Assert.Equal([higher], (await AdminSupportRequests.ListAsync(fixture.Instance, tenant, before: lower, take: AdminSupportRequests.MaxTake, ControlPlane, Token)).Select(static request => request.Id));
            Assert.Empty(await AdminSupportRequests.ListAsync(fixture.Instance, tenant, before: higher, take: AdminSupportRequests.MaxTake, ControlPlane, Token));
            int[] all = [.. (await AdminSupportRequests.ListAsync(fixture.Instance, tenant, before: null, take: AdminSupportRequests.MaxTake, ControlPlane, Token)).Select(static request => request.Id)];
            Assert.Equal([lower, higher], all[^2..]);

            // --- A page after a request the tenant does not hold has no place in the order ---
            _ = await Assert.ThrowsAsync<NotFoundException>(() => AdminSupportRequests.ListAsync(fixture.Instance, tenant, before: int.MaxValue, take: 1, ControlPlane, Token));

            // --- The stack's own default order, the Support requests page's: the sender's two, the later first ---
            await using (AsyncServiceScope scope = await fixture.ScopeAsync(subject))
            {
                RowPage own = await Service(scope).QueryAsync(new QueryRequest { Select = nameof(SupportRequest.Id) }, Token);
                Assert.Equal([lower, higher], ((int[])own.Rows.GetBuffer(0))[..own.Rows.RowCount]);
            }
        }

        // --- Helpers ---

        /// <summary>A sound body without page data, a screenshot or page address.</summary>
        /// <param name="dump">The diagnostic document's text; one without page data when null.</param>
        /// <returns>The body.</returns>
        private static SupportRequestSubmission Body(string? dump = null)
        {
            using var document = JsonDocument.Parse(dump ?? /*lang=json,strict*/ """{"format":"tellma-support-dump","includesPageData":false}""");
            return new SupportRequestSubmission("It broke.", "1.2.3", "/app/:tenantId/orders", null, [TraceA], false, document.RootElement.Clone(), null);
        }

        /// <summary>Submits a support request through the action invoker, as its route does.</summary>
        /// <param name="scope">The sender's scope.</param>
        /// <param name="body">The body.</param>
        /// <returns>The receipt.</returns>
        private static async Task<SupportRequestReceipt> SubmitAsync(AsyncServiceScope scope, SupportRequestSubmission body)
        {
            ApiActionDescriptor submit = scope.ServiceProvider.GetRequiredService<IStackRegistry>().Find(CoreResources.SupportRequest)!.Actions
                .OfType<ApiActionDescriptor>()
                .Single(static action => action.Name == SupportRequestService.SubmitAction);
            return Assert.IsType<SupportRequestReceipt>(await scope.ServiceProvider.GetRequiredService<IApiActionInvoker>().InvokeAsync(submit, body, Token));
        }

        /// <summary>The support requests' stack service of a scope.</summary>
        /// <param name="scope">The scope.</param>
        /// <returns>The service.</returns>
        private static EntityService<SupportRequest, int> Service(AsyncServiceScope scope)
        {
            return scope.ServiceProvider.GetRequiredService<EntityService<SupportRequest, int>>();
        }

        /// <summary>Stages a PNG screenshot of a length as the caller.</summary>
        /// <param name="scope">The caller's scope.</param>
        /// <param name="length">How many bytes.</param>
        /// <returns>The staged blob.</returns>
        private static Task<BlobDescriptor> StagePngAsync(AsyncServiceScope scope, int length)
        {
            return StageAsync(scope, Png(length));
        }

        /// <summary>Stages PNG bytes as a screenshot as the caller.</summary>
        /// <param name="scope">The caller's scope.</param>
        /// <param name="png">The bytes.</param>
        /// <returns>The staged blob.</returns>
        private static Task<BlobDescriptor> StageAsync(AsyncServiceScope scope, byte[] png)
        {
            return scope.ServiceProvider.GetRequiredService<IBlobService>().StageAsync(
                new BlobStageRequest(SupportRequest.ScreenshotKind, new MemoryStream(png, writable: false), png.Length, BlobContentTypes.Png, "screen.png"),
                Token);
        }

        /// <summary>Bytes that open with a PNG signature, numbered after it.</summary>
        /// <param name="length">How many bytes.</param>
        /// <returns>The bytes.</returns>
        private static byte[] Png(int length)
        {
            byte[] bytes = new byte[length];
            PngSignature.CopyTo(bytes, 0);
            for (int index = PngSignature.Length; index < length; index++)
            {
                bytes[index] = (byte)index;
            }

            return bytes;
        }

        /// <summary>Answers an admin route's request as the control plane, through the route's own handler.</summary>
        /// <param name="handler">The handler, given the request.</param>
        /// <returns>The answer, its body read back from the start.</returns>
        private async Task<HttpResponse> AnswerAsync(Func<HttpContext, Task> handler)
        {
            DefaultHttpContext context = new()
            {
                RequestServices = fixture.Instance,
                User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(TellmaClaimTypes.AuthorizedParty, ControlPlane)], "Bearer")),
            };
            context.Response.Body = new MemoryStream();
            await handler(context);
            context.Response.Body.Position = 0;
            return context.Response;
        }

        /// <summary>Asserts the list route answers a page that holds a request, as JSON nobody stores.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="requestId">A request the page holds.</param>
        /// <returns>A task that completes when the answer is checked.</returns>
        private async Task AssertListAsync(int tenantId, int requestId)
        {
            HttpResponse response = await AnswerAsync(context => AdminEndpoints.SupportRequestsAsync(context, tenantId, before: null, take: 10));
            Assert.Equal(StatusCodes.Status200OK, response.StatusCode);
            Assert.StartsWith("application/json", response.ContentType, StringComparison.Ordinal);
            Assert.Equal("no-store", response.Headers.CacheControl.ToString());
            using JsonDocument page = await JsonDocument.ParseAsync(response.Body, cancellationToken: Token);
            Assert.Contains(page.RootElement.EnumerateArray(), request => request.GetProperty("id").GetInt32() == requestId);
        }

        /// <summary>Asserts the route of one request answers it as the list shows it, as JSON nobody stores.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="listed">The request, as the list returned it.</param>
        /// <returns>A task that completes when the answer is checked.</returns>
        private async Task AssertRequestAsync(int tenantId, AdminSupportRequest listed)
        {
            HttpResponse response = await AnswerAsync(context => AdminEndpoints.SupportRequestAsync(context, tenantId, listed.Id));
            Assert.Equal(StatusCodes.Status200OK, response.StatusCode);
            Assert.StartsWith("application/json", response.ContentType, StringComparison.Ordinal);
            Assert.Equal("no-store", response.Headers.CacheControl.ToString());
            using JsonDocument request = await JsonDocument.ParseAsync(response.Body, cancellationToken: Token);
            Assert.True(JsonElement.DeepEquals(JsonSerializer.SerializeToElement(listed, TellmaJson.Options), request.RootElement), request.RootElement.GetRawText());
        }

        /// <summary>Asserts the dump route answers a request's document as stored, as a JSON attachment.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="requestId">The request.</param>
        /// <param name="dump">The document as stored.</param>
        /// <returns>A task that completes when the answer is checked.</returns>
        private async Task AssertDumpAsync(int tenantId, int requestId, string dump)
        {
            HttpResponse response = await AnswerAsync(context => AdminEndpoints.SupportRequestDumpAsync(context, tenantId, requestId));
            Assert.Equal(StatusCodes.Status200OK, response.StatusCode);
            Assert.Equal("application/json; charset=utf-8", response.ContentType);
            AssertAttachment(response, string.Create(CultureInfo.InvariantCulture, $"support-request-{tenantId}-{requestId}.json"));
            using StreamReader reader = new(response.Body);
            Assert.Equal(dump, await reader.ReadToEndAsync(Token));
        }

        /// <summary>Asserts the screenshot route answers a request's image under its type, as an attachment of its length.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="requestId">The request.</param>
        /// <param name="png">The image's bytes.</param>
        /// <returns>A task that completes when the answer is checked.</returns>
        private async Task AssertScreenshotAsync(int tenantId, int requestId, byte[] png)
        {
            HttpResponse response = await AnswerAsync(context => AdminEndpoints.SupportRequestScreenshotAsync(context, tenantId, requestId));
            Assert.Equal(StatusCodes.Status200OK, response.StatusCode);
            Assert.Equal(BlobContentTypes.Png, response.ContentType);
            Assert.Equal(png.Length, response.ContentLength);
            AssertAttachment(response, string.Create(CultureInfo.InvariantCulture, $"support-request-{tenantId}-{requestId}.png"));
            Assert.Equal(png, ((MemoryStream)response.Body).ToArray());
        }

        /// <summary>Asserts a download's headers: an attachment under its name that is never stored, sniffed or framed.</summary>
        /// <param name="response">The answer.</param>
        /// <param name="fileName">The file name.</param>
        private static void AssertAttachment(HttpResponse response, string fileName)
        {
            string disposition = response.Headers.ContentDisposition.ToString();
            Assert.StartsWith("attachment", disposition, StringComparison.Ordinal);
            Assert.Contains(fileName, disposition, StringComparison.Ordinal);
            Assert.Equal("no-store", response.Headers.CacheControl.ToString());
            Assert.Equal("nosniff", response.Headers.XContentTypeOptions.ToString());
            Assert.Equal("frame-ancestors 'self'", response.Headers.ContentSecurityPolicy.ToString());
        }

        /// <summary>How many support requests a user stored.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="userId">The user.</param>
        /// <returns>The count.</returns>
        private Task<int> CountAsync(int tenantId, int userId)
        {
            return fixture.Connect.ScalarAsync<int>(tenantId, string.Create(CultureInfo.InvariantCulture, $"SELECT COUNT(*) FROM [core].[SupportRequests] WHERE [CreatedById] = {userId};"));
        }

        /// <summary>A blob's state.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="blobId">The blob.</param>
        /// <returns>The state's name.</returns>
        private async Task<string> BlobStateAsync(int tenantId, int blobId)
        {
            return (await fixture.Connect.ScalarAsync<string>(tenantId, string.Create(CultureInfo.InvariantCulture, $"SELECT [State] FROM [core].[Blobs] WHERE [Id] = {blobId};")))!;
        }

        /// <summary>The current administrators of a tenant, as the directory lists them, by id.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <returns>The ids.</returns>
        private async Task<int[]> AdministratorsAsync(int tenantId)
        {
            string? ids = await fixture.Connect.ScalarAsync<string>(tenantId, string.Create(CultureInfo.InvariantCulture, $"""
                SELECT STRING_AGG(CAST(U.[Id] AS nvarchar(11)), N',') WITHIN GROUP (ORDER BY U.[Id])
                FROM [core].[Users] AS U
                WHERE U.[Kind] = 'Individual' AND U.[IsActive] = 1
                  AND EXISTS (SELECT 1 FROM [core].[RoleMemberships] AS M WHERE M.[UserId] = U.[Id] AND M.[RoleId] = {WellKnownIds.AdministratorRoleId});
                """));
            return ids is null ? [] : [.. ids.Split(',').Select(static id => int.Parse(id, CultureInfo.InvariantCulture))];
        }

        /// <summary>The notices of a support request, by recipient.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="requestId">The request.</param>
        /// <returns>The notices.</returns>
        private async Task<IReadOnlyList<Notice>> NoticesAsync(int tenantId, int requestId)
        {
            string key = SupportNotices.DedupKey(requestId);
            // One value: a bare FOR JSON answer is split across rows, which a scalar read cuts.
            string? json = await fixture.Connect.ScalarAsync<string>(tenantId, $"""
                SELECT (SELECT [UserId], [Type], [Severity], [TargetResource], [TargetId], [ActorUserId], [ArgumentsJson]
                        FROM [core].[Notifications] WHERE [DedupKey] = N'{key}' ORDER BY [UserId]
                        FOR JSON PATH);
                """);
            return json is null ? [] : JsonSerializer.Deserialize<Notice[]>(json)!;
        }

        /// <summary>The submit log records of the instance.</summary>
        /// <returns>The records.</returns>
        private List<FakeLogRecord> Submitted()
        {
            return [.. fixture.Logs.GetSnapshot().Where(static record => record.Id.Name == "SupportRequestSubmitted")];
        }

        /// <summary>A stored notice's columns.</summary>
        /// <param name="UserId">The recipient.</param>
        /// <param name="Type">The type.</param>
        /// <param name="Severity">The severity.</param>
        /// <param name="TargetResource">The target's resource.</param>
        /// <param name="TargetId">The target's id.</param>
        /// <param name="ActorUserId">The actor.</param>
        /// <param name="ArgumentsJson">The arguments.</param>
        private sealed record Notice(int UserId, string Type, string Severity, string TargetResource, long TargetId, int ActorUserId, string ArgumentsJson);
    }
}
