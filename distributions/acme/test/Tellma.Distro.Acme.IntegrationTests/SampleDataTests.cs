// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using DocumentFormat.OpenXml.Packaging;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Abstractions.Blobs;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Hosting;
using Tellma.Core.Abstractions.Jobs;
using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Notifications;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.AspNetCore;
using Tellma.Core.Migrator;
using Tellma.Distro.Acme.Development;
using Tellma.Distro.Acme.Entities;
using Tellma.Distro.Acme.Reports;
using Tellma.Distro.Acme.Services;
using Tellma.Distro.Acme.TestSupport;
using Tellma.Identity.TestSupport;
using Spreadsheet = DocumentFormat.OpenXml.Spreadsheet;

namespace Tellma.Distro.Acme.IntegrationTests
{
    /// <summary>
    ///     Acme's development data as <c>migrate</c> writes it from a fresh checkout, and the
    ///     feature's actions and related-documents extra over it: the counts in both seed tenants,
    ///     the principals bound and signing in, none of it outside Development, the warning on a
    ///     customer's unusually high credit limit, the set-credit-limit, close, assign and post
    ///     actions, the invoices' related documents, read by the platform and by members of
    ///     filtered and denied invoice reads, and the credit exposure report, run
    ///     by members with and without its grant and the reads beneath it, and exported by its key,
    ///     synchronously and in the background; a stored report of every kind exported both ways; and
    ///     the standard sales-by-center report, shared with the sales role and run by its member.
    /// </summary>
    /// <remarks>
    ///     The class migrates one deployment for all its tests but the one outside Development. The
    ///     tests that write (a sign-in, the actions, more invoices) write into the sandbox tenant
    ///     alone, and the counts that depend on what they write are read from the live tenant.
    /// </remarks>
    /// <param name="sql">The shared SQL Server.</param>
    /// <param name="development">The class's migrated deployment and its running web host.</param>
    [Trait("Category", "Integration")]
    public sealed class SampleDataTests(SqlServerFixture sql, SampleDataTests.Deployment development) : IClassFixture<SampleDataTests.Deployment>
    {
        /// <summary>The live seed tenant.</summary>
        private const int Live = 1;

        /// <summary>The sandbox seed tenant.</summary>
        private const int Sandbox = 2;

        /// <summary>The code of the Administrator role every tenant is seeded with.</summary>
        private const string AdministratorRoleCode = "Administrator";

        /// <summary>The header a browser's API call carries, as the client shell sends it.</summary>
        private const string ClientHeaderValue = "web/1.0";

        /// <summary>The sample data's rows: centers, currencies, customers and contacts, roles, users beside the system and the administrator, invoices and lines.</summary>
        private const string Census = """
            SELECT (SELECT COUNT(*) FROM [gl].[Centers]) + (SELECT COUNT(*) FROM [acme].[Currencies])
                + (SELECT COUNT(*) FROM [acme].[Customers]) + (SELECT COUNT(*) FROM [acme].[CustomerContacts])
                + (SELECT COUNT(*) FROM [core].[Roles] WHERE [Code] IN (N'Sales', N'CenterReaders', N'CustomerEditors', N'InvoiceApprovers'))
                + (SELECT COUNT(*) FROM [core].[Users] WHERE [Id] > 1 AND ([Email] IS NULL OR [Email] <> N'admin@localhost'))
                + (SELECT COUNT(*) FROM [acme].[SalesInvoices]) + (SELECT COUNT(*) FROM [acme].[SalesInvoiceLines])
                + (SELECT COUNT(*) FROM [core].[OutgoingEmails]);
            """;

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        /// <summary>
        ///     <c>migrate</c> writes the sample data into both seed tenants: the forty centers with
        ///     four inactive, two currencies, sixty customers with pictures and contacts, the roles,
        ///     the principals bound to their seeded subjects with their catalog hints, a new user with
        ///     a scheduled and an ended membership, an invited user, twenty invoices, six of them
        ///     closed and the three newest assigned to the administrator, and one sample outgoing email,
        ///     pending for a year, whose inline image is an attachment committed with it;
        ///     running the step again inserts nothing and records a hint the catalog lost; a tenant
        ///     provisioned at the step's first version, which has no customer editors, gains their
        ///     role, its editor and the editor's hint on the next run,
        ///     every other row kept; a tenant provisioned before the pin keepers gains them, their
        ///     memberships and their hints on the next run, every other row kept; and a tenant
        ///     provisioned before version 7 gains the two session testers, the invoice approvers' role
        ///     with its grants, the four approvers, their memberships and their hints on the next run,
        ///     every other row kept. The invoice approvers' role grants the sales pages' reads with the
        ///     invoices' assign and post.
        /// </summary>
        /// <returns>A task that completes when the data is checked.</returns>
        [Fact]
        public async Task Migrate_writes_the_sample_data_into_both_development_tenants_once()
        {
            AcmeMigrator acme = development.Acme;
            foreach (int tenant in (int[])[Live, Sandbox])
            {
                string db = acme.TenantConnectionString(tenant);
                bool live = tenant == Live;

                // --- The step completed at its version, after GL's ---
                Assert.Equal(AcmeSampleDataStep.StepVersion, await ScalarAsync<int>(db, $"SELECT [Version] FROM [dbo].[__TellmaProvisioning] WHERE [Step] = N'{AcmeSampleDataStep.StepName}';"));

                // --- The centers: Acme's tree in place of GL's default, four of them inactive ---
                Assert.Equal(AcmeSampleCenters.Count, await ScalarAsync<int>(db, "SELECT COUNT(*) FROM [gl].[Centers];"));
                Assert.Equal(
                    AcmeSampleCenters.Inactive.Order(StringComparer.Ordinal),
                    (await ColumnAsync(db, "SELECT [Code] FROM [gl].[Centers] WHERE [IsActive] = 0;")).Order(StringComparer.Ordinal));

                // --- The currencies and customers: pictures committed, contacts written, four inactive ---
                Assert.Equal(2, await ScalarAsync<int>(db, "SELECT COUNT(*) FROM [acme].[Currencies];"));
                Assert.Equal(AcmeSampleData.CustomerCount, await ScalarAsync<int>(db, "SELECT COUNT(*) FROM [acme].[Customers];"));
                Assert.Equal(
                    AcmeSampleData.DeactivatedCustomers.Order(StringComparer.Ordinal),
                    (await ColumnAsync(db, "SELECT [Code] FROM [acme].[Customers] WHERE [IsActive] = 0;")).Order(StringComparer.Ordinal));
                Assert.Equal(3, await ScalarAsync<int>(db, "SELECT COUNT(DISTINCT [CustomerType]) FROM [acme].[Customers];"));
                Assert.Equal(10, await ScalarAsync<int>(db, "SELECT COUNT(*) FROM [acme].[Customers] AS C JOIN [core].[Blobs] AS B ON B.[Id] = C.[ImageId] WHERE B.[State] = 'Committed';"));
                Assert.Equal(
                    AcmeSampleData.Customers.Sum(static customer => customer.Contacts.Count),
                    await ScalarAsync<int>(db, "SELECT COUNT(*) FROM [acme].[CustomerContacts];"));

                // --- The roles, the center readers' one grant filtered ---
                Assert.Equal(AcmeSampleData.CenterReadersFilter, await ScalarAsync<string>(db, """
                    SELECT P.[Filter] FROM [core].[Permissions] AS P JOIN [core].[Roles] AS R ON R.[Id] = P.[RoleId]
                    WHERE R.[Code] = N'CenterReaders' AND P.[Resource] = 'gl.Center' AND P.[Action] = 'Read';
                    """));
                Assert.Equal(8, await ScalarAsync<int>(db, "SELECT COUNT(*) FROM [core].[Permissions] AS P JOIN [core].[Roles] AS R ON R.[Id] = P.[RoleId] WHERE R.[Code] = N'Sales';"));
                Assert.Equal(
                    ["acme.Currency|Read", "acme.Customer|Read", "acme.Customer|Save"],
                    await ColumnAsync(db, $"""
                        SELECT CONCAT(P.[Resource], '|', P.[Action]) FROM [core].[Permissions] AS P JOIN [core].[Roles] AS R ON R.[Id] = P.[RoleId]
                        WHERE R.[Code] = N'{AcmeSampleData.CustomerEditorsRoleCode}' AND P.[Filter] IS NULL ORDER BY P.[Resource], P.[Action];
                        """));
                Assert.Equal(
                    ["acme.Currency|Read", "acme.Customer|Read", "acme.SalesInvoice|Assign", "acme.SalesInvoice|Post", "acme.SalesInvoice|Read", "acme.SalesInvoiceLine|Read", "gl.Center|Read"],
                    await ColumnAsync(db, $"""
                        SELECT CONCAT(P.[Resource], '|', P.[Action]) FROM [core].[Permissions] AS P JOIN [core].[Roles] AS R ON R.[Id] = P.[RoleId]
                        WHERE R.[Code] = N'{AcmeSampleData.InvoiceApproversRoleCode}' AND P.[Filter] IS NULL ORDER BY P.[Resource], P.[Action];
                        """));

                // --- The administration pages' roles: the users' read alone, and the auditors' customers ---
                Assert.Equal(
                    ["core.User|Read"],
                    await ColumnAsync(db, $"""
                        SELECT CONCAT(P.[Resource], '|', P.[Action]) FROM [core].[Permissions] AS P JOIN [core].[Roles] AS R ON R.[Id] = P.[RoleId]
                        WHERE R.[Code] = N'{AcmeSampleData.UserReadersRoleCode}' ORDER BY P.[Resource], P.[Action];
                        """));
                Assert.Equal(
                    ["acme.Currency|Read", "acme.Customer|Read", "acme.Customer|Save"],
                    await ColumnAsync(db, $"""
                        SELECT CONCAT(P.[Resource], '|', P.[Action]) FROM [core].[Permissions] AS P JOIN [core].[Roles] AS R ON R.[Id] = P.[RoleId]
                        WHERE R.[Code] = N'{AcmeSampleData.AuditorsRoleCode}' AND P.[Filter] IS NULL ORDER BY P.[Resource], P.[Action];
                        """));

                // --- The new user, neither invited nor joined, with a scheduled and an ended membership; the invited user, invited ---
                string newcomer = $"[core].[Users] WHERE [Email] = N'{AcmeSampleData.NewUserEmail}'";
                Assert.Equal("New", await ScalarAsync<string>(db, $"SELECT [State] FROM {newcomer};"));
                Assert.Equal(0, await ScalarAsync<int>(db, $"SELECT COUNT(*) FROM {newcomer} AND [Subject] IS NOT NULL;"));
                Assert.Equal(
                    [$"{AcmeSampleData.CustomerEditorsRoleCode}|1", $"{AcmeSampleData.SalesRoleCode}|0"],
                    await ColumnAsync(db, $"""
                        SELECT CONCAT(R.[Code], '|', CASE WHEN M.[EndsAt] IS NOT NULL AND M.[StartsAt] < M.[EndsAt] THEN 1 ELSE 0 END)
                        FROM [core].[RoleMemberships] AS M JOIN [core].[Users] AS U ON U.[Id] = M.[UserId] JOIN [core].[Roles] AS R ON R.[Id] = M.[RoleId]
                        WHERE U.[Email] = N'{AcmeSampleData.NewUserEmail}' AND (M.[EndsAt] IS NOT NULL OR M.[StartsAt] > SYSDATETIMEOFFSET()) ORDER BY R.[Code];
                        """));
                // The editors' window ends no later than the margin after now: it has ended, or ends moments after the step ran.
                Assert.Equal(
                    1,
                    await ScalarAsync<int>(db, $"""
                        SELECT COUNT(*) FROM [core].[RoleMemberships] AS M JOIN [core].[Users] AS U ON U.[Id] = M.[UserId] JOIN [core].[Roles] AS R ON R.[Id] = M.[RoleId]
                        WHERE U.[Email] = N'{AcmeSampleData.NewUserEmail}' AND R.[Code] = N'{AcmeSampleData.CustomerEditorsRoleCode}'
                            AND M.[EndsAt] <= DATEADD(SECOND, {AcmeSampleData.EndingMembershipSeconds}, SYSDATETIMEOFFSET());
                        """));
                string invited = $"[core].[Users] WHERE [Email] = N'{AcmeSampleData.InvitedUserEmail}'";
                Assert.Equal(("Invited", AcmeSampleData.InvitedUserSubject), (await ScalarAsync<string>(db, $"SELECT [State] FROM {invited};"), await ScalarAsync<string>(db, $"SELECT [Subject] FROM {invited};")));

                // --- The individuals: bound to their seeded subjects, invited, each in its role; the sandbox's own in tenant 2 alone ---
                List<AcmeDevelopmentPrincipal> individuals =
                [
                    AcmeDevelopmentPrincipals.SalesMember,
                    AcmeDevelopmentPrincipals.CenterReader,
                    AcmeDevelopmentPrincipals.CustomerEditor,
                    AcmeDevelopmentPrincipals.PinsEnglish,
                    AcmeDevelopmentPrincipals.PinsArabic,
                    AcmeDevelopmentPrincipals.AdministratorArabic,
                    AcmeDevelopmentPrincipals.TabsTester,
                    AcmeDevelopmentPrincipals.SessionEnglish,
                    AcmeDevelopmentPrincipals.SessionArabic,
                    AcmeDevelopmentPrincipals.StewardEnglish,
                    AcmeDevelopmentPrincipals.StewardArabic,
                    AcmeDevelopmentPrincipals.AuditorEnglish,
                    AcmeDevelopmentPrincipals.AuditorArabic,
                    AcmeDevelopmentPrincipals.AssignerEnglish,
                    AcmeDevelopmentPrincipals.AssigneeEnglish,
                    AcmeDevelopmentPrincipals.AssignerArabic,
                    AcmeDevelopmentPrincipals.AssigneeArabic,
                    AcmeDevelopmentPrincipals.ExpiringEnglish,
                    AcmeDevelopmentPrincipals.ExpiringArabic,
                    AcmeDevelopmentPrincipals.AccessTester,
                    AcmeDevelopmentPrincipals.ElsewhereEnglish,
                    AcmeDevelopmentPrincipals.ElsewhereArabic,
                ];
                if (tenant == Sandbox)
                {
                    individuals.Add(AcmeDevelopmentPrincipals.SandboxOnly);
                }
                else
                {
                    Assert.Equal(0, await ScalarAsync<int>(db, $"SELECT COUNT(*) FROM [core].[Users] WHERE [Email] = N'{AcmeDevelopmentPrincipals.SandboxOnly.Email}';"));
                }

                // The state, languages, imports and jobs tests' administrators are users of their own tenants alone.
                AcmeDevelopmentPrincipal[] owners =
                [
                    AcmeDevelopmentPrincipals.StateTester,
                    AcmeDevelopmentPrincipals.LanguagesTester,
                    AcmeDevelopmentPrincipals.LanguagesTesterArabic,
                    AcmeDevelopmentPrincipals.ImportsTester,
                    AcmeDevelopmentPrincipals.ImportsTesterArabic,
                    AcmeDevelopmentPrincipals.JobsTester,
                    AcmeDevelopmentPrincipals.JobsTesterArabic,
                ];
                foreach (AcmeDevelopmentPrincipal own in owners)
                {
                    Assert.Equal(0, await ScalarAsync<int>(db, $"SELECT COUNT(*) FROM [core].[Users] WHERE [Email] = N'{own.Email}';"));
                }

                foreach (AcmeDevelopmentPrincipal principal in individuals)
                {
                    // The sandbox's sales representative may have signed in by now, which joins it.
                    string where = $"WHERE [Email] = N'{principal.Email}' AND [Kind] = 'Individual'";
                    Assert.Equal(principal.Subject, await ScalarAsync<string>(db, $"SELECT [Subject] FROM [core].[Users] {where};"));
                    Assert.Equal("Invited", await ScalarAsync<string>(db, $"SELECT [InviteStatus] FROM [core].[Users] {where};"));
                    if (live)
                    {
                        Assert.Equal("Invited", await ScalarAsync<string>(db, $"SELECT [State] FROM [core].[Users] {where};"));
                    }

                    Assert.Equal(1, await ScalarAsync<int>(db, $"""
                        SELECT COUNT(*) FROM [core].[RoleMemberships] AS M JOIN [core].[Users] AS U ON U.[Id] = M.[UserId] JOIN [core].[Roles] AS R ON R.[Id] = M.[RoleId]
                        WHERE U.[Email] = N'{principal.Email}' AND R.[Code] = N'{RoleOf(principal)}';
                        """));
                }

                Assert.Equal(
                    individuals.Select(static principal => principal.Subject).Order(StringComparer.Ordinal),
                    (await ColumnAsync(acme.CatalogConnectionString, string.Create(
                        CultureInfo.InvariantCulture,
                        $"SELECT [Subject] FROM [catalog].[TenantMemberships] WHERE [TenantId] = {tenant} AND [IsActive] = 1 AND [Subject] LIKE '00000000-0000-0000-0000-0000000000[0-9][0-9]' AND [Subject] <> '00000000-0000-0000-0000-000000000001';"))).Order(StringComparer.Ordinal));

                // --- The service account: no subject until it is issued credentials ---
                Assert.Equal(1, await ScalarAsync<int>(db, $"SELECT COUNT(*) FROM [core].[Users] WHERE [Kind] = 'Service' AND [Name1] = N'{AcmeDevelopmentPrincipals.ServiceAccountName}' AND [Subject] IS NULL;"));

                // --- The sample outgoing email: one, pending until its send-after instant, to its recipient, its inline image an attachment whose file committed with it ---
                string sample = $"[core].[OutgoingEmails] WHERE [Subject] = N'{AcmeSampleData.SampleEmailSubject}'";
                Assert.Equal(1, await ScalarAsync<int>(db, $"SELECT COUNT(*) FROM {sample};"));
                Assert.Equal(1, await ScalarAsync<int>(db, $"SELECT COUNT(*) FROM {sample} AND [State] = 'Pending' AND [SendAfter] > DATEADD(DAY, {AcmeSampleData.SampleEmailDelayDays - 1}, SYSDATETIMEOFFSET());"));
                Assert.Contains(AcmeSampleData.SampleEmailRecipient, await ScalarAsync<string>(db, $"SELECT [To] FROM {sample};"), StringComparison.Ordinal);
                Assert.Contains($"cid:{AcmeSampleData.SampleEmailContentId}", await ScalarAsync<string>(db, $"SELECT [HtmlBody] FROM {sample};"), StringComparison.Ordinal);
                Assert.Equal(
                    [$"{AcmeSampleData.SampleEmailContentId}|{AcmeSampleData.SampleEmailImageName}|Committed"],
                    await ColumnAsync(db, $"""
                        SELECT CONCAT(A.[ContentId], '|', A.[FileName], '|', B.[State]) FROM [core].[OutgoingEmailAttachments] AS A
                        JOIN [core].[OutgoingEmails] AS E ON E.[Id] = A.[OutgoingEmailId] JOIN [core].[Blobs] AS B ON B.[Id] = A.[FileId]
                        WHERE E.[Subject] = N'{AcmeSampleData.SampleEmailSubject}';
                        """));

                // --- The invoices: twenty, the six oldest closed, every line on an invoiced sales center ---
                if (!live)
                {
                    continue;
                }

                Assert.Equal(AcmeSampleData.InvoiceCount, await ScalarAsync<int>(db, "SELECT COUNT(*) FROM [acme].[SalesInvoices];"));
                Assert.Equal(
                    AcmeSampleData.ClosedInvoices,
                    (await ColumnAsync(db, "SELECT CONVERT(nvarchar(10), [SerialNumber]) FROM [acme].[SalesInvoices] WHERE [IsClosed] = 1 ORDER BY [SerialNumber];")).Select(static serial => int.Parse(serial, CultureInfo.InvariantCulture)));
                Assert.Equal(
                    AcmeSampleData.Invoices.Sum(static invoice => invoice.Lines.Count),
                    await ScalarAsync<int>(db, "SELECT COUNT(*) FROM [acme].[SalesInvoiceLines] AS L JOIN [gl].[Centers] AS C ON C.[Id] = L.[CenterId] WHERE C.[CenterType] = 'Sale' AND C.[IsActive] = 1;"));

                // --- The three newest invoices, open and assigned to the administrator, captioned by serial number ---
                // The live tenant alone (the sandbox continued above): the action tests assign and
                // complete invoices in the sandbox, so its total depends on the order the tests run in.
                Assert.Equal(
                    AcmeSampleData.AssignedInvoices.Select(static serial => string.Create(CultureInfo.InvariantCulture, $$"""{{serial}}|{"code":"{{serial}}"}""")),
                    await ColumnAsync(db, $"""
                        SELECT CONCAT(I.[SerialNumber], '|', A.[CaptionJson]) FROM [core].[Assignments] AS A
                        JOIN [acme].[SalesInvoices] AS I ON I.[Id] = A.[TargetId] JOIN [core].[Users] AS U ON U.[Id] = A.[AssigneeId]
                        WHERE A.[Resource] = 'acme.SalesInvoice' AND A.[State] = 'Open' AND U.[Email] = N'{AcmeSignIn.Administrator}' ORDER BY I.[SerialNumber];
                        """));
                Assert.Equal(AcmeSampleData.AssignedInvoices.Count, await ScalarAsync<int>(db, "SELECT COUNT(*) FROM [core].[Assignments];"));
            }

            // --- The step run again, as a bumped version runs it, inserts nothing and restores a lost hint ---
            string salesHint = string.Create(
                CultureInfo.InvariantCulture,
                $"FROM [catalog].[TenantMemberships] WHERE [TenantId] = {Live} AND [Subject] = '{AcmeDevelopmentPrincipals.SalesMember.Subject}'");
            await SqlServerFixture.ExecuteAsync(acme.CatalogConnectionString, $"DELETE {salesHint};");
            int before = await ScalarAsync<int>(acme.TenantConnectionString(Live), Census);
            await using (TenantScope scope = await SystemScopeAsync(development.Host, Live))
            {
                TenantDescriptor tenant = scope.Services.GetRequiredService<IRequestContextAccessor>().Current.RequireTenant();
                TenantProvisioningContext context = new(tenant, scope.Services, IsNew: false, AdminSubject: null, AdminEmail: null);
                await new AcmeSampleDataStep(new DeploymentIdentity(AcmeComposition.Slug, "Development"), TimeProvider.System, NullLogger<AcmeSampleDataStep>.Instance).RunAsync(context);
            }

            Assert.Equal(before, await ScalarAsync<int>(acme.TenantConnectionString(Live), Census));
            Assert.Equal(1, await ScalarAsync<int>(acme.CatalogConnectionString, $"SELECT COUNT(*) {salesHint} AND [IsActive] = 1;"));

            // --- A tenant at the step's first version: the customer editors' role, its editor and the editor's hint removed ---
            string liveDb = acme.TenantConnectionString(Live);
            AcmeDevelopmentPrincipal editor = AcmeDevelopmentPrincipals.CustomerEditor;
            string editorHint = string.Create(
                CultureInfo.InvariantCulture,
                $"FROM [catalog].[TenantMemberships] WHERE [TenantId] = {Live} AND [Subject] = '{editor.Subject}'");
            await SqlServerFixture.ExecuteAsync(liveDb, $"""
                DELETE M FROM [core].[RoleMemberships] AS M JOIN [core].[Roles] AS R ON R.[Id] = M.[RoleId] WHERE R.[Code] = N'{AcmeSampleData.CustomerEditorsRoleCode}';
                DELETE M FROM [core].[RoleMemberships] AS M JOIN [core].[Users] AS U ON U.[Id] = M.[UserId] WHERE U.[Email] = N'{editor.Email}';
                DELETE P FROM [core].[Permissions] AS P JOIN [core].[Roles] AS R ON R.[Id] = P.[RoleId] WHERE R.[Code] = N'{AcmeSampleData.CustomerEditorsRoleCode}';
                DELETE FROM [core].[Roles] WHERE [Code] = N'{AcmeSampleData.CustomerEditorsRoleCode}';
                DELETE FROM [core].[Users] WHERE [Email] = N'{editor.Email}';
                """);
            await SqlServerFixture.ExecuteAsync(acme.CatalogConnectionString, $"DELETE {editorHint};");
            Assert.Equal(before - 2, await ScalarAsync<int>(liveDb, Census));

            // --- The step at its current version adds them back, and nothing else ---
            await using (TenantScope scope = await SystemScopeAsync(development.Host, Live))
            {
                TenantDescriptor tenant = scope.Services.GetRequiredService<IRequestContextAccessor>().Current.RequireTenant();
                TenantProvisioningContext context = new(tenant, scope.Services, IsNew: false, AdminSubject: null, AdminEmail: null);
                await new AcmeSampleDataStep(new DeploymentIdentity(AcmeComposition.Slug, "Development"), TimeProvider.System, NullLogger<AcmeSampleDataStep>.Instance).RunAsync(context);
            }

            Assert.Equal(before, await ScalarAsync<int>(liveDb, Census));
            Assert.Equal(
                ["acme.Currency|Read", "acme.Customer|Read", "acme.Customer|Save"],
                await ColumnAsync(liveDb, $"""
                    SELECT CONCAT(P.[Resource], '|', P.[Action]) FROM [core].[Permissions] AS P JOIN [core].[Roles] AS R ON R.[Id] = P.[RoleId]
                    WHERE R.[Code] = N'{AcmeSampleData.CustomerEditorsRoleCode}' AND P.[Filter] IS NULL ORDER BY P.[Resource], P.[Action];
                    """));
            Assert.Equal(editor.Subject, await ScalarAsync<string>(liveDb, $"SELECT [Subject] FROM [core].[Users] WHERE [Email] = N'{editor.Email}' AND [Kind] = 'Individual';"));
            Assert.Equal(1, await ScalarAsync<int>(liveDb, $"""
                SELECT COUNT(*) FROM [core].[RoleMemberships] AS M JOIN [core].[Users] AS U ON U.[Id] = M.[UserId] JOIN [core].[Roles] AS R ON R.[Id] = M.[RoleId]
                WHERE U.[Email] = N'{editor.Email}' AND R.[Code] = N'{RoleOf(editor)}';
                """));
            Assert.Equal(1, await ScalarAsync<int>(acme.CatalogConnectionString, $"SELECT COUNT(*) {editorHint} AND [IsActive] = 1;"));

            // --- A tenant provisioned before the pin keepers and the tabs tester: their users, memberships and hints removed ---
            AcmeDevelopmentPrincipal[] keepers = [AcmeDevelopmentPrincipals.PinsEnglish, AcmeDevelopmentPrincipals.PinsArabic, AcmeDevelopmentPrincipals.TabsTester];
            string keeperEmails = string.Join(", ", keepers.Select(static keeper => $"N'{keeper.Email}'"));
            string keeperSubjects = string.Join(", ", keepers.Select(static keeper => $"'{keeper.Subject}'"));
            string keeperHints = string.Create(
                CultureInfo.InvariantCulture,
                $"FROM [catalog].[TenantMemberships] WHERE [TenantId] = {Live} AND [Subject] IN ({keeperSubjects})");
            await SqlServerFixture.ExecuteAsync(liveDb, $"""
                DELETE M FROM [core].[RoleMemberships] AS M JOIN [core].[Users] AS U ON U.[Id] = M.[UserId] WHERE U.[Email] IN ({keeperEmails});
                DELETE FROM [core].[Users] WHERE [Email] IN ({keeperEmails});
                """);
            await SqlServerFixture.ExecuteAsync(acme.CatalogConnectionString, $"DELETE {keeperHints};");
            Assert.Equal(before - keepers.Length, await ScalarAsync<int>(liveDb, Census));

            // --- The step at its current version adds them back, and nothing else ---
            await using (TenantScope scope = await SystemScopeAsync(development.Host, Live))
            {
                TenantDescriptor tenant = scope.Services.GetRequiredService<IRequestContextAccessor>().Current.RequireTenant();
                TenantProvisioningContext context = new(tenant, scope.Services, IsNew: false, AdminSubject: null, AdminEmail: null);
                await new AcmeSampleDataStep(new DeploymentIdentity(AcmeComposition.Slug, "Development"), TimeProvider.System, NullLogger<AcmeSampleDataStep>.Instance).RunAsync(context);
            }

            Assert.Equal(before, await ScalarAsync<int>(liveDb, Census));
            foreach (AcmeDevelopmentPrincipal keeper in keepers)
            {
                Assert.Equal(keeper.Subject, await ScalarAsync<string>(liveDb, $"SELECT [Subject] FROM [core].[Users] WHERE [Email] = N'{keeper.Email}' AND [Kind] = 'Individual';"));
                Assert.Equal(1, await ScalarAsync<int>(liveDb, $"""
                    SELECT COUNT(*) FROM [core].[RoleMemberships] AS M JOIN [core].[Users] AS U ON U.[Id] = M.[UserId] JOIN [core].[Roles] AS R ON R.[Id] = M.[RoleId]
                    WHERE U.[Email] = N'{keeper.Email}' AND R.[Code] = N'{RoleOf(keeper)}';
                    """));
            }

            Assert.Equal(keepers.Length, await ScalarAsync<int>(acme.CatalogConnectionString, $"SELECT COUNT(*) {keeperHints} AND [IsActive] = 1;"));

            // --- A tenant provisioned before version 7: the session testers, the invoice approvers' role and its grants, the four approvers, their memberships and hints removed ---
            AcmeDevelopmentPrincipal[] added =
            [
                AcmeDevelopmentPrincipals.SessionEnglish,
                AcmeDevelopmentPrincipals.SessionArabic,
                AcmeDevelopmentPrincipals.AssignerEnglish,
                AcmeDevelopmentPrincipals.AssigneeEnglish,
                AcmeDevelopmentPrincipals.AssignerArabic,
                AcmeDevelopmentPrincipals.AssigneeArabic,
            ];
            string addedEmails = string.Join(", ", added.Select(static principal => $"N'{principal.Email}'"));
            string addedSubjects = string.Join(", ", added.Select(static principal => $"'{principal.Subject}'"));
            string addedHints = string.Create(
                CultureInfo.InvariantCulture,
                $"FROM [catalog].[TenantMemberships] WHERE [TenantId] = {Live} AND [Subject] IN ({addedSubjects})");
            await SqlServerFixture.ExecuteAsync(liveDb, $"""
                DELETE M FROM [core].[RoleMemberships] AS M JOIN [core].[Roles] AS R ON R.[Id] = M.[RoleId] WHERE R.[Code] = N'{AcmeSampleData.InvoiceApproversRoleCode}';
                DELETE M FROM [core].[RoleMemberships] AS M JOIN [core].[Users] AS U ON U.[Id] = M.[UserId] WHERE U.[Email] IN ({addedEmails});
                DELETE P FROM [core].[Permissions] AS P JOIN [core].[Roles] AS R ON R.[Id] = P.[RoleId] WHERE R.[Code] = N'{AcmeSampleData.InvoiceApproversRoleCode}';
                DELETE FROM [core].[Roles] WHERE [Code] = N'{AcmeSampleData.InvoiceApproversRoleCode}';
                DELETE FROM [core].[Users] WHERE [Email] IN ({addedEmails});
                """);
            await SqlServerFixture.ExecuteAsync(acme.CatalogConnectionString, $"DELETE {addedHints};");
            Assert.Equal(before - 1 - added.Length, await ScalarAsync<int>(liveDb, Census));

            // --- The step at its current version adds them back, and nothing else ---
            await using (TenantScope scope = await SystemScopeAsync(development.Host, Live))
            {
                TenantDescriptor tenant = scope.Services.GetRequiredService<IRequestContextAccessor>().Current.RequireTenant();
                TenantProvisioningContext context = new(tenant, scope.Services, IsNew: false, AdminSubject: null, AdminEmail: null);
                await new AcmeSampleDataStep(new DeploymentIdentity(AcmeComposition.Slug, "Development"), TimeProvider.System, NullLogger<AcmeSampleDataStep>.Instance).RunAsync(context);
            }

            Assert.Equal(before, await ScalarAsync<int>(liveDb, Census));
            Assert.Equal(
                ["acme.Currency|Read", "acme.Customer|Read", "acme.SalesInvoice|Assign", "acme.SalesInvoice|Post", "acme.SalesInvoice|Read", "acme.SalesInvoiceLine|Read", "gl.Center|Read"],
                await ColumnAsync(liveDb, $"""
                    SELECT CONCAT(P.[Resource], '|', P.[Action]) FROM [core].[Permissions] AS P JOIN [core].[Roles] AS R ON R.[Id] = P.[RoleId]
                    WHERE R.[Code] = N'{AcmeSampleData.InvoiceApproversRoleCode}' AND P.[Filter] IS NULL ORDER BY P.[Resource], P.[Action];
                    """));
            foreach (AcmeDevelopmentPrincipal principal in added)
            {
                Assert.Equal(principal.Subject, await ScalarAsync<string>(liveDb, $"SELECT [Subject] FROM [core].[Users] WHERE [Email] = N'{principal.Email}' AND [Kind] = 'Individual';"));
                Assert.Equal(1, await ScalarAsync<int>(liveDb, $"""
                    SELECT COUNT(*) FROM [core].[RoleMemberships] AS M JOIN [core].[Users] AS U ON U.[Id] = M.[UserId] JOIN [core].[Roles] AS R ON R.[Id] = M.[RoleId]
                    WHERE U.[Email] = N'{principal.Email}' AND R.[Code] = N'{RoleOf(principal)}';
                    """));
            }

            Assert.Equal(added.Length, await ScalarAsync<int>(acme.CatalogConnectionString, $"SELECT COUNT(*) {addedHints} AND [IsActive] = 1;"));
        }

        /// <summary>
        ///     The state tests' tenant, provisioned with the state tester as its first administrator,
        ///     holds the sample data but no other individual, so no other principal's sign-in lists it.
        /// </summary>
        /// <returns>A task that completes when the tenant is checked.</returns>
        [Fact]
        public Task The_state_tests_tenant_holds_its_administrator_and_no_other_individual()
        {
            return TenantOfItsOwnAsync("acme_sample_state", AcmeDevelopmentPrincipals.StateTenantId, "Acme State", AcmeDevelopmentPrincipals.StateTester);
        }

        /// <summary>
        ///     The languages tests' tenant, provisioned with the languages tester as its first
        ///     administrator, holds the sample data but no other individual, so no other principal's
        ///     sign-in lists it.
        /// </summary>
        /// <returns>A task that completes when the tenant is checked.</returns>
        [Fact]
        public Task The_languages_tests_tenant_holds_its_administrator_and_no_other_individual()
        {
            return TenantOfItsOwnAsync(
                "acme_sample_languages", AcmeDevelopmentPrincipals.LanguagesTenantId, "Acme Languages", AcmeDevelopmentPrincipals.LanguagesTester);
        }

        /// <summary>
        ///     The Arabic languages tests' tenant, provisioned with the Arabic languages tester as its
        ///     first administrator, holds the sample data but no other individual, so no other
        ///     principal's sign-in lists it.
        /// </summary>
        /// <returns>A task that completes when the tenant is checked.</returns>
        [Fact]
        public Task The_arabic_languages_tests_tenant_holds_its_administrator_and_no_other_individual()
        {
            return TenantOfItsOwnAsync(
                "acme_sample_languages_ar",
                AcmeDevelopmentPrincipals.LanguagesArabicTenantId,
                "Acme Languages (Arabic)",
                AcmeDevelopmentPrincipals.LanguagesTesterArabic);
        }

        /// <summary>
        ///     The imports tests' tenant, provisioned with the imports tester as its first
        ///     administrator, holds the sample data but no other individual, so no other principal's
        ///     sign-in lists it.
        /// </summary>
        /// <returns>A task that completes when the tenant is checked.</returns>
        [Fact]
        public Task The_imports_tests_tenant_holds_its_administrator_and_no_other_individual()
        {
            return TenantOfItsOwnAsync(
                "acme_sample_imports", AcmeDevelopmentPrincipals.ImportsTenantId, "Acme Imports", AcmeDevelopmentPrincipals.ImportsTester);
        }

        /// <summary>
        ///     The Arabic imports tests' tenant, provisioned with the Arabic imports tester as its first
        ///     administrator, holds the sample data but no other individual, so no other principal's
        ///     sign-in lists it.
        /// </summary>
        /// <returns>A task that completes when the tenant is checked.</returns>
        [Fact]
        public Task The_arabic_imports_tests_tenant_holds_its_administrator_and_no_other_individual()
        {
            return TenantOfItsOwnAsync(
                "acme_sample_imports_ar",
                AcmeDevelopmentPrincipals.ImportsArabicTenantId,
                "Acme Imports (Arabic)",
                AcmeDevelopmentPrincipals.ImportsTesterArabic);
        }

        /// <summary>
        ///     The jobs tests' tenant, provisioned with the jobs tester as its first administrator,
        ///     holds the sample data but no other individual, so no other principal's sign-in lists it.
        /// </summary>
        /// <returns>A task that completes when the tenant is checked.</returns>
        [Fact]
        public Task The_jobs_tests_tenant_holds_its_administrator_and_no_other_individual()
        {
            return TenantOfItsOwnAsync("acme_sample_jobs", AcmeDevelopmentPrincipals.JobsTenantId, "Acme Jobs", AcmeDevelopmentPrincipals.JobsTester);
        }

        /// <summary>
        ///     The Arabic jobs tests' tenant, provisioned with the Arabic jobs tester as its first
        ///     administrator, holds the sample data but no other individual, so no other principal's
        ///     sign-in lists it.
        /// </summary>
        /// <returns>A task that completes when the tenant is checked.</returns>
        [Fact]
        public Task The_arabic_jobs_tests_tenant_holds_its_administrator_and_no_other_individual()
        {
            return TenantOfItsOwnAsync(
                "acme_sample_jobs_ar",
                AcmeDevelopmentPrincipals.JobsArabicTenantId,
                "Acme Jobs (Arabic)",
                AcmeDevelopmentPrincipals.JobsTesterArabic);
        }

        /// <summary>
        ///     Provisions a tenant with a tester as its first administrator, and checks that it holds
        ///     the sample data, the tester alone of the individuals the sample data binds, and that the
        ///     catalog lists it for the tester's sign-in alone.
        /// </summary>
        /// <param name="name">The test's database name.</param>
        /// <param name="tenantId">The tenant's id.</param>
        /// <param name="tenantName">The tenant's name.</param>
        /// <param name="tester">The tenant's first administrator.</param>
        /// <returns>A task that completes when the tenant is checked.</returns>
        private async Task TenantOfItsOwnAsync(string name, int tenantId, string tenantName, AcmeDevelopmentPrincipal tester)
        {
            AcmeMigrator acme = new(sql, name);
            string tenant = tenantId.ToString(CultureInfo.InvariantCulture);
            MigratorResult migrated = await acme.RunAsync("migrate", "--catalog-only");
            Assert.True(migrated.ExitCode == MigratorExitCodes.Converged, migrated.ToString());
            MigratorResult provisioned = await acme.RunAsync(
                "provision", "--tenant", tenant, "--name", tenantName, "--category", "Live", "--admin-email", tester.Email, "--admin-subject", tester.Subject);
            Assert.True(provisioned.ExitCode == MigratorExitCodes.Converged, provisioned.ToString());

            // --- The sample data, and of the individuals the sample data binds, the tester alone, an administrator ---
            string db = acme.TenantConnectionString(tenantId);
            Assert.Equal(AcmeSampleData.CustomerCount, await ScalarAsync<int>(db, "SELECT COUNT(*) FROM [acme].[Customers];"));
            string emails = string.Join(", ", AcmeDevelopmentPrincipals.Individuals.Select(static principal => $"N'{principal.Email}'"));
            Assert.Equal([tester.Email], await ColumnAsync(db, $"SELECT [Email] FROM [core].[Users] WHERE [Email] IN ({emails});"));
            Assert.Equal(1, await ScalarAsync<int>(
                db,
                "SELECT COUNT(*) FROM [core].[RoleMemberships] AS M JOIN [core].[Users] AS U ON U.[Id] = M.[UserId] JOIN [core].[Roles] AS R ON R.[Id] = M.[RoleId] "
                + $"WHERE U.[Email] = N'{tester.Email}' AND R.[Code] = N'{AdministratorRoleCode}';"));

            // --- The catalog lists the tenant for the tester's sign-in and for no other individual's ---
            Assert.Equal(
                [tester.Subject],
                await ColumnAsync(acme.CatalogConnectionString, $"SELECT [Subject] FROM [catalog].[TenantMemberships] WHERE [TenantId] = {tenant} AND [IsActive] = 1;"));
        }

        /// <summary>
        ///     A tenant provisioned outside Development holds none of the sample data, though both
        ///     sample steps are recorded as complete.
        /// </summary>
        /// <returns>A task that completes when the tenant is checked.</returns>
        [Fact]
        public async Task A_tenant_provisioned_outside_development_holds_none_of_the_sample_data()
        {
            AcmeMigrator acme = new(sql, "acme_sample_prod") { EnvironmentName = "Production" };

            // --- A deployment's own settings: the engine elsewhere, encrypted connections, its server listed ---
            acme.Values["Tellma:Identity:Authority"] = "https://identity.acme.test";
            acme.Values["Tellma:Identity:ServiceClientSecret"] = "test-service-client-secret";
            acme.Values["Tellma:Catalog:ConnectionString"] = Encrypted(acme.Values["Tellma:Catalog:ConnectionString"]);
            acme.Values["Tellma:Sql:Profiles:default"] = Encrypted(acme.Values["Tellma:Sql:Profiles:default"]);
            acme.Values["Tellma:Sql:AllowSqlPassword"] = "true";
            acme.Values["Tellma:Sql:AllowedServers:0"] = Host(sql.MasterConnectionString);

            // Outside Development the Azure defaults compose the Azure blob store, whose startup check
            // requires its account; the migrator serves the in-memory store in its place.
            acme.Values["Tellma:Blobs:Azure:ServiceUri"] = "https://acmesample.blob.core.windows.net/";

            // Outside Development a deployment names a real email transport; the migrator sends nothing through it.
            acme.Values["Email:Provider"] = "acs-email";
            acme.Values["Email:AcsEmail:Endpoint"] = "https://acmesample.communication.azure.com";
            acme.Values["Email:AcsEmail:From:Address"] = "no-reply@example.com";

            MigratorResult migrated = await acme.RunAsync("migrate");
            Assert.True(migrated.ExitCode == MigratorExitCodes.Converged, migrated.ToString());
            MigratorResult provisioned = await acme.RunAsync("provision", "--name", "Acme Trading", "--category", "Live");
            Assert.True(provisioned.ExitCode == MigratorExitCodes.Converged, provisioned.ToString());

            string db = acme.TenantConnectionString(1000);
            Assert.Equal(
                ["gl.sample-centers|1", $"{AcmeSampleDataStep.StepName}|{AcmeSampleDataStep.StepVersion}"],
                await ColumnAsync(db, "SELECT CONCAT([Step], '|', [Version]) FROM [dbo].[__TellmaProvisioning] WHERE [Step] LIKE '%sample%' ORDER BY [Step] DESC;"));
            Assert.Equal(0, await ScalarAsync<int>(db, Census));
        }

        /// <summary>
        ///     The sample sales representative signs in with an email code from a fresh checkout, holds
        ///     the <c>Sales</c> grants, and joins the tenant on that first request.
        /// </summary>
        /// <returns>A task that completes when the session is checked.</returns>
        [Fact]
        public async Task The_sample_sales_representative_signs_in_and_joins_with_the_sales_grants()
        {
            AcmeHost host = development.Host;
            using OidcFlowClient flow = host.CreateFlowClient();
            await AcmeSignIn.SignInAsync(flow, AcmeDevelopmentPrincipals.SalesMember.Email);

            using HttpRequestMessage request = new(HttpMethod.Post, new Uri($"/{Sandbox}/api/web/users/me", UriKind.Relative));
            _ = request.Headers.TryAddWithoutValidation(TellmaAuthentication.CsrfHeaderName, ClientHeaderValue);
            using HttpResponseMessage me = await flow.Browser.SendAsync(request, Token);
            Assert.True(me.StatusCode == HttpStatusCode.OK, $"{(int)me.StatusCode} {await me.Content.ReadAsStringAsync(Token)}\n{host.Warnings}");
            MeResult envelope = (await me.Content.ReadFromJsonAsync<MeResult>(TellmaJson.Options, Token))!;

            Assert.Equal(AcmeDevelopmentPrincipals.SalesMember.Email, envelope.User.Email);
            Assert.Contains(envelope.Access.Securables, static securable => securable is { Resource: "acme.SalesInvoice", Action: "Close", HasFilter: false });
            Assert.DoesNotContain(envelope.Access.Securables, static securable => securable.Resource == "acme.Customer" && securable.Action == AccessActions.Save);
            Assert.Equal("Joined", await ScalarAsync<string>(development.Acme.TenantConnectionString(Sandbox), $"SELECT [State] FROM [core].[Users] WHERE [Email] = N'{AcmeDevelopmentPrincipals.SalesMember.Email}';"));
        }

        /// <summary>
        ///     The set-credit-limit action writes its argument to every target, a negative limit is
        ///     refused at the argument, and close closes invoices.
        /// </summary>
        /// <returns>A task that completes when the actions are checked.</returns>
        [Fact]
        public async Task Set_credit_limit_writes_its_argument_refuses_a_negative_one_and_close_closes_invoices()
        {
            await using TenantScope scope = await SystemScopeAsync(development.Host, Sandbox);
            EntityService<Customer, int> customers = scope.Services.GetRequiredService<EntityService<Customer, int>>();
            int[] targets = [.. await IdsAsync(customers, "Code", "C-001", "C-002")];

            // --- Both targets take the new limit, read back ---
            EntitiesResult<Customer> set = await customers.ExecuteActionAsync(
                CustomerService.SetCreditLimitAction, targets, new SetCreditLimitArguments(123_456.78m), new ActionOptions(ReturnEntities: true), Token);
            Assert.Equal([123_456.78m, 123_456.78m], set.Entities.Select(static customer => customer.CreditLimit));

            // --- A negative limit: refused at the argument, nothing written ---
            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => customers.ExecuteActionAsync(
                CustomerService.SetCreditLimitAction, targets, new SetCreditLimitArguments(-1m), new ActionOptions(), Token));
            ValidationError error = Assert.Single(refused.Errors);
            Assert.Equal(("Arguments.CreditLimit", AcmeValidationCodes.NegativeCreditLimit), (error.Path.ToString(), error.Code));
            Assert.Equal(123_456.78m, await ScalarAsync<decimal>(development.Acme.TenantConnectionString(Sandbox), "SELECT [CreditLimit] FROM [acme].[Customers] WHERE [Code] = N'C-001';"));

            // --- A save of a negative limit is refused at the row ---
            EntitiesResult<Customer> loaded = await customers.GetByIdAsync(targets[1], DetailsRequest.None, Token);
            Customer customer = Assert.Single(loaded.Entities);
            customer.CreditLimit = -5m;
            ValidationException saveRefused = await Assert.ThrowsAsync<ValidationException>(() => customers.SaveAsync([customer], new SaveOptions { ReturnEntities = false }, Token));
            Assert.Equal(AcmeValidationCodes.NegativeCreditLimit, Assert.Single(saveRefused.Errors).Code);

            // --- Close: an open invoice reads closed ---
            EntityService<SalesInvoice, int> invoices = scope.Services.GetRequiredService<EntityService<SalesInvoice, int>>();
            int[] open = [.. await IdsAsync(invoices, "SerialNumber", 20)];
            EntitiesResult<SalesInvoice> closed = await invoices.ExecuteActionAsync(SalesInvoiceService.CloseAction, open, null, new ActionOptions(ReturnEntities: true), Token);
            Assert.True(Assert.Single(closed.Entities).IsClosed);
        }

        /// <summary>
        ///     A customer saved new, or with its credit limit raised, above the high-limit threshold
        ///     waits for the caller to confirm the warning, whose message names the threshold, and
        ///     writes nothing meanwhile; confirmed, it saves; saved again with that limit unchanged, or
        ///     lowered back, it asks nothing. The set-credit-limit action above the threshold waits for
        ///     the same warning. No sample customer comes near the threshold.
        /// </summary>
        /// <returns>A task that completes when the warning is checked.</returns>
        [Fact]
        public async Task A_credit_limit_set_above_the_threshold_waits_for_its_confirmation()
        {
            AcmeHost host = development.Host;
            using OidcFlowClient flow = host.CreateFlowClient();
            await AcmeSignIn.SignInAsync(flow);
            string db = development.Acme.TenantConnectionString(Sandbox);
            decimal high = CustomerService.HighCreditLimit + 0.5m;

            // --- A new customer above the threshold: a 409 naming the warning and its threshold; nothing written ---
            JsonObject created = new() { ["code"] = "C-HIGH", ["name1"] = "High limit", ["customerType"] = nameof(CustomerType.Retail), ["creditLimit"] = high };
            using (HttpResponseMessage waits = await SaveCustomerAsync(flow.Browser, created, confirm: null))
            {
                string body = await waits.Content.ReadAsStringAsync(Token);
                Assert.True(waits.StatusCode == HttpStatusCode.Conflict, $"{(int)waits.StatusCode} {body}\n{host.Warnings}");
                using var problem = JsonDocument.Parse(body);
                Assert.Equal("confirmation-required", problem.RootElement.GetProperty("code").GetString());
                Assert.Equal("The credit limit is above 10,000,000, which is unusually high. Confirm that it’s correct.", problem.RootElement.GetProperty("detail").GetString());
                Assert.Contains(AcmeConfirmations.HighCreditLimit, body, StringComparison.Ordinal);
            }

            Assert.Equal(0, await ScalarAsync<int>(db, "SELECT COUNT(*) FROM [acme].[Customers] WHERE [Code] = N'C-HIGH';"));

            // --- A sample customer, as its page reads it ---
            int id = await ScalarAsync<int>(db, "SELECT [Id] FROM [acme].[Customers] WHERE [Code] = N'C-003';");
            JsonObject customer = await ReadCustomerAsync(flow.Browser, id);
            JsonNode original = customer["creditLimit"]!.DeepClone();
            Assert.True(Number(JsonSerializer.SerializeToElement(original)) <= CustomerService.HighCreditLimit);

            // --- Its limit raised above the threshold: waits, then saves once confirmed ---
            customer["creditLimit"] = high;
            using (HttpResponseMessage waits = await SaveCustomerAsync(flow.Browser, customer, confirm: null))
            {
                Assert.Equal(HttpStatusCode.Conflict, waits.StatusCode);
            }

            using (HttpResponseMessage saved = await SaveCustomerAsync(flow.Browser, customer, AcmeConfirmations.HighCreditLimit))
            {
                Assert.True(saved.IsSuccessStatusCode, $"{(int)saved.StatusCode} {await saved.Content.ReadAsStringAsync(Token)}");
            }

            Assert.Equal(high, await ScalarAsync<decimal>(db, "SELECT [CreditLimit] FROM [acme].[Customers] WHERE [Code] = N'C-003';"));

            // --- Saved again with the high limit unchanged, then lowered back: neither asks ---
            customer = await ReadCustomerAsync(flow.Browser, id);
            using (HttpResponseMessage unchanged = await SaveCustomerAsync(flow.Browser, customer, confirm: null))
            {
                Assert.True(unchanged.IsSuccessStatusCode, $"{(int)unchanged.StatusCode} {await unchanged.Content.ReadAsStringAsync(Token)}");
            }

            customer = await ReadCustomerAsync(flow.Browser, id);
            customer["creditLimit"] = original;
            using (HttpResponseMessage lowered = await SaveCustomerAsync(flow.Browser, customer, confirm: null))
            {
                Assert.True(lowered.IsSuccessStatusCode, $"{(int)lowered.StatusCode} {await lowered.Content.ReadAsStringAsync(Token)}");
            }

            // --- The set-credit-limit action above the threshold: the same warning, then the limit once confirmed ---
            JsonObject action = new() { ["ids"] = new JsonArray(id), ["arguments"] = new JsonObject { ["creditLimit"] = high } };
            using (HttpResponseMessage waits = await PostWebAsync(flow.Browser, "customers/" + CustomerService.SetCreditLimitAction, action, confirm: null))
            {
                string body = await waits.Content.ReadAsStringAsync(Token);
                Assert.True(waits.StatusCode == HttpStatusCode.Conflict, $"{(int)waits.StatusCode} {body}");
                using var problem = JsonDocument.Parse(body);
                Assert.Equal("confirmation-required", problem.RootElement.GetProperty("code").GetString());
                Assert.Equal("The credit limit is above 10,000,000, which is unusually high. Confirm that it’s correct.", problem.RootElement.GetProperty("detail").GetString());
            }

            Assert.Equal(Number(JsonSerializer.SerializeToElement(original)), await ScalarAsync<decimal>(db, "SELECT [CreditLimit] FROM [acme].[Customers] WHERE [Code] = N'C-003';"));
            using (HttpResponseMessage set = await PostWebAsync(flow.Browser, "customers/" + CustomerService.SetCreditLimitAction, action, AcmeConfirmations.HighCreditLimit))
            {
                Assert.True(set.IsSuccessStatusCode, $"{(int)set.StatusCode} {await set.Content.ReadAsStringAsync(Token)}");
            }

            Assert.Equal(high, await ScalarAsync<decimal>(db, "SELECT [CreditLimit] FROM [acme].[Customers] WHERE [Code] = N'C-003';"));
            customer = await ReadCustomerAsync(flow.Browser, id);
            customer["creditLimit"] = original.DeepClone();
            using (HttpResponseMessage restored = await SaveCustomerAsync(flow.Browser, customer, confirm: null))
            {
                Assert.True(restored.IsSuccessStatusCode, $"{(int)restored.StatusCode} {await restored.Content.ReadAsStringAsync(Token)}");
            }

            // --- The sample data stays clear of the threshold, so no seeded save or import raises the warning ---
            Assert.True(await ScalarAsync<decimal>(development.Acme.TenantConnectionString(Live), "SELECT MAX([CreditLimit]) FROM [acme].[Customers];") <= CustomerService.HighCreditLimit);
        }

        /// <summary>
        ///     Assign hands invoices to a member with a comment, captioned by serial number: one invoice
        ///     raises the detailed <c>acme.invoice.assigned</c> email with it as the target, and several
        ///     raise one <c>acme.invoices.assigned</c> summary, for the member who turned them on; it
        ///     refuses an assignee who is not an active individual, and a missing assignee or an
        ///     overlong comment at the arguments, writing nothing; and post posts the invoices and
        ///     completes their assignments.
        /// </summary>
        /// <returns>A task that completes when the actions are checked.</returns>
        [Fact]
        public async Task Assign_hands_invoices_to_a_member_and_post_completes_their_assignments()
        {
            await using TenantScope scope = await SystemScopeAsync(development.Host, Sandbox);
            EntityService<SalesInvoice, int> invoices = scope.Services.GetRequiredService<EntityService<SalesInvoice, int>>();
            int[] targets = [.. await IdsAsync(invoices, "SerialNumber", 16, 17)];
            string db = development.Acme.TenantConnectionString(Sandbox);
            int member = await ScalarAsync<int>(db, $"SELECT [Id] FROM [core].[Users] WHERE [Email] = N'{AcmeDevelopmentPrincipals.SalesMember.Email}';");
            int service = await ScalarAsync<int>(db, $"SELECT [Id] FROM [core].[Users] WHERE [Kind] = 'Service' AND [Name1] = N'{AcmeDevelopmentPrincipals.ServiceAccountName}';");
            string rows = string.Create(CultureInfo.InvariantCulture, $"""
                SELECT CONCAT(I.[SerialNumber], '|', A.[State], '|', A.[AssigneeId], '|', A.[Comment], '|', A.[CaptionJson]) FROM [core].[Assignments] AS A
                JOIN [acme].[SalesInvoices] AS I ON I.[Id] = A.[TargetId] WHERE A.[Resource] = 'acme.SalesInvoice' AND A.[TargetId] IN ({targets[0]}, {targets[1]}) ORDER BY A.[Id];
                """);

            // The email channel is off by default: the member turns it on for both types, so each
            // notice enqueues a delivery job, whose arguments carry the request.
            await EmailAssignmentsToAsync(db, member);
            string notices = AssignmentEmails(member);

            // --- Assign one: the detailed email, which links to the invoice ---
            _ = await invoices.ExecuteActionAsync(SalesInvoiceService.AssignAction, [targets[0]], new AssignInvoiceArguments(member, "Please review"), new ActionOptions(), Token);
            string detailed = string.Create(CultureInfo.InvariantCulture, $$"""acme.invoice.assigned|acme.SalesInvoice|{{targets[0]}}|[{{member}}]|{"number":"16","comment":"Please review"}""");
            Assert.Equal([detailed], await ColumnAsync(db, notices));

            // --- Assign both: one open row per invoice, for the member, the first handed on again, and one summary, of no invoice ---
            _ = await invoices.ExecuteActionAsync(SalesInvoiceService.AssignAction, targets, new AssignInvoiceArguments(member, "Please review"), new ActionOptions(), Token);
            Assert.Equal(
                [
                    string.Create(CultureInfo.InvariantCulture, $$"""16|Handed|{{member}}|Please review|{"code":"16"}"""),
                    string.Create(CultureInfo.InvariantCulture, $$"""16|Open|{{member}}|Please review|{"code":"16"}"""),
                    string.Create(CultureInfo.InvariantCulture, $$"""17|Open|{{member}}|Please review|{"code":"17"}"""),
                ],
                await ColumnAsync(db, rows));
            Assert.Equal(
                [
                    detailed,
                    string.Create(CultureInfo.InvariantCulture, $$"""acme.invoices.assigned|||[{{member}}]|{"count":2,"byUser":false,"hasComment":true,"comment":"Please review"}"""),
                ],
                await ColumnAsync(db, notices));

            List<string> assigned = await ColumnAsync(db, rows);

            // --- A service account: refused at the root, every row as it was and no email ---
            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => invoices.ExecuteActionAsync(
                SalesInvoiceService.AssignAction, targets, new AssignInvoiceArguments(service, null), new ActionOptions(), Token));
            Assert.Equal(AssignmentsValidationCodes.AssigneeInvalid, Assert.Single(refused.Errors).Code);
            Assert.Equal(assigned, await ColumnAsync(db, rows));
            Assert.Equal(2, (await ColumnAsync(db, notices)).Count);

            // --- No assignee and an overlong comment: refused at the arguments, every row as it was ---
            ValidationException invalid = await Assert.ThrowsAsync<ValidationException>(() => invoices.ExecuteActionAsync(
                SalesInvoiceService.AssignAction, targets, new AssignInvoiceArguments(0, new string('x', Assignment.CommentLength + 1)), new ActionOptions(), Token));
            Assert.Equal(
                [("Arguments.AssigneeId", ValidationCodes.Range), ("Arguments.Comment", ValidationCodes.MaxLength)],
                invalid.Errors.Select(static error => (error.Path.ToString(), error.Code)).Order());
            Assert.Equal(assigned, await ColumnAsync(db, rows));

            // --- Post: the invoices posted, their assignments completed ---
            EntitiesResult<SalesInvoice> posted = await invoices.ExecuteActionAsync(SalesInvoiceService.PostAction, targets, null, new ActionOptions(ReturnEntities: true), Token);
            Assert.All(posted.Entities, static invoice => Assert.True(invoice.IsPosted));
            Assert.Equal(["Handed", "Completed", "Completed"], (await ColumnAsync(db, rows)).Select(static row => row.Split('|')[1]));
        }

        /// <summary>
        ///     Assign hands on hundreds of invoices in one action, each with its own assignment, and
        ///     raises one delivery for them all; none for a member whose emails are off.
        /// </summary>
        /// <returns>A task that completes when the invoices are assigned.</returns>
        [Fact]
        public async Task Assign_hands_on_hundreds_of_invoices_in_one_action()
        {
            await using TenantScope scope = await SystemScopeAsync(development.Host, Sandbox);
            EntityService<SalesInvoice, int> invoices = scope.Services.GetRequiredService<EntityService<SalesInvoice, int>>();
            string db = development.Acme.TenantConnectionString(Sandbox);
            int member = await ScalarAsync<int>(db, $"SELECT [Id] FROM [core].[Users] WHERE [Email] = N'{AcmeDevelopmentPrincipals.CustomerEditor.Email}';");

            // --- Hundreds of invoices, of a customer no other test reads the invoices of ---
            const int Count = 600;
            int customerId = Assert.Single(await IdsAsync(scope.Services.GetRequiredService<EntityService<Customer, int>>(), "Code", "C-050"));
            var today = DateOnly.FromDateTime(DateTime.UtcNow);
            EntitiesResult<SalesInvoice> saved = await invoices.SaveAsync(
                [.. Enumerable.Range(1001, Count).Select(serial => new SalesInvoice { SerialNumber = serial, PostingDate = today, CustomerId = customerId, Lines = [] })],
                new SaveOptions { ReturnEntities = false },
                Token);
            int[] ids = [.. saved.Ids.Select(static id => checked((int)id))];
            string count = string.Create(CultureInfo.InvariantCulture, $"SELECT COUNT(*) FROM [core].[Assignments] WHERE [Resource] = 'acme.SalesInvoice' AND [State] = 'Open' AND [AssigneeId] = {member};");

            // --- Every invoice assigned; the member's emails are off, so nothing is delivered ---
            _ = await invoices.ExecuteActionAsync(SalesInvoiceService.AssignAction, ids, new AssignInvoiceArguments(member, null), new ActionOptions(), Token);
            Assert.Equal(Count, await ScalarAsync<int>(db, count));
            Assert.Empty(await ColumnAsync(db, AssignmentEmails(member)));

            // --- With them on, the same assignment raises one delivery, whatever the number of invoices ---
            await EmailAssignmentsToAsync(db, member);
            _ = await invoices.ExecuteActionAsync(SalesInvoiceService.AssignAction, ids, new AssignInvoiceArguments(member, null), new ActionOptions(), Token);
            Assert.Equal(Count, await ScalarAsync<int>(db, count));
            Assert.Equal(
                [string.Create(CultureInfo.InvariantCulture, $$"""acme.invoices.assigned|||[{{member}}]|{"count":600,"byUser":false,"hasComment":false}""")],
                await ColumnAsync(db, AssignmentEmails(member)));
        }

        /// <summary>
        ///     The email of one invoice and the summary of several are two switches: a member who turned
        ///     on the first alone is emailed an invoice assigned on its own, and nothing for several
        ///     assigned at once until the second is on too.
        /// </summary>
        /// <returns>A task that completes when the invoices are assigned.</returns>
        [Fact]
        public async Task A_member_with_the_single_invoice_email_alone_gets_no_email_for_several_invoices()
        {
            await using TenantScope scope = await SystemScopeAsync(development.Host, Sandbox);
            EntityService<SalesInvoice, int> invoices = scope.Services.GetRequiredService<EntityService<SalesInvoice, int>>();
            string db = development.Acme.TenantConnectionString(Sandbox);
            int[] targets = [.. await IdsAsync(invoices, "SerialNumber", 5, 6)];
            int member = await MemberAsync(scope, "SingleInvoiceEmails", "single.invoice.emails@example.com");
            await EmailAssignmentsToAsync(db, member, AcmeNotifications.InvoiceAssignedType);

            // --- Several at once: an assignment each, and no email ---
            _ = await invoices.ExecuteActionAsync(SalesInvoiceService.AssignAction, targets, new AssignInvoiceArguments(member, null), new ActionOptions(), Token);
            Assert.Equal(2, await ScalarAsync<int>(db, string.Create(CultureInfo.InvariantCulture, $"SELECT COUNT(*) FROM [core].[Assignments] WHERE [Resource] = 'acme.SalesInvoice' AND [State] = 'Open' AND [AssigneeId] = {member};")));
            Assert.Empty(await ColumnAsync(db, AssignmentEmails(member)));

            // --- One on its own: its email ---
            _ = await invoices.ExecuteActionAsync(SalesInvoiceService.AssignAction, [targets[0]], new AssignInvoiceArguments(member, null), new ActionOptions(), Token);
            Assert.StartsWith(AcmeNotifications.InvoiceAssignedType + "|", Assert.Single(await ColumnAsync(db, AssignmentEmails(member))), StringComparison.Ordinal);

            // --- The second switch on too: the summary ---
            await EmailAssignmentsToAsync(db, member, AcmeNotifications.InvoicesAssignedType);
            _ = await invoices.ExecuteActionAsync(SalesInvoiceService.AssignAction, targets, new AssignInvoiceArguments(member, null), new ActionOptions(), Token);
            Assert.StartsWith(AcmeNotifications.InvoicesAssignedType + "|", (await ColumnAsync(db, AssignmentEmails(member)))[^1], StringComparison.Ordinal);
        }

        /// <summary>
        ///     A summary names the member who assigned the invoices, counts them in the reader's grammar
        ///     and quotes the comment on a line of its own, in English and in Arabic.
        /// </summary>
        /// <returns>A task that completes when the texts are checked.</returns>
        [Fact]
        public async Task An_assignment_summary_names_the_assigner_counts_the_invoices_and_quotes_the_comment()
        {
            string db = development.Acme.TenantConnectionString(Sandbox);
            int[] targets;
            int assigner, assignee;
            await using (TenantScope system = await SystemScopeAsync(development.Host, Sandbox))
            {
                targets = [.. await IdsAsync(system.Services.GetRequiredService<EntityService<SalesInvoice, int>>(), "SerialNumber", 2, 3, 4)];
                assignee = await MemberAsync(system, "InvoiceAssignees", "invoice.assignees@example.com");
                assigner = await MemberAsync(
                    system,
                    "InvoiceAssigners",
                    "invoice.assigners@example.com",
                    new Permission { Resource = "acme.SalesInvoice", Action = AccessActions.Read },
                    new Permission { Resource = "acme.SalesInvoice", Action = "Assign" });
            }

            await SqlServerFixture.ExecuteAsync(db, string.Create(CultureInfo.InvariantCulture, $"UPDATE [core].[Users] SET [Name1] = N'Farah', [Name2] = N'فرح' WHERE [Id] = {assigner};"));
            await EmailAssignmentsToAsync(db, assignee);
            await using TenantScope scope = await MemberScopeAsync(development.Host, Sandbox, assigner);
            _ = await scope.Services.GetRequiredService<EntityService<SalesInvoice, int>>()
                .ExecuteActionAsync(SalesInvoiceService.AssignAction, targets, new AssignInvoiceArguments(assignee, "Before month end"), new ActionOptions(), Token);

            // --- The arguments as the delivery carries them, with the assigner's name in every content language ---
            string[] email = Assert.Single(await ColumnAsync(db, AssignmentEmails(assignee))).Split('|');
            Assert.Equal([AcmeNotifications.InvoicesAssignedType, "", ""], email[..3]);

            // --- The text, by the reader's language ---
            INotificationRenderer renderer = scope.Services.GetRequiredService<INotificationRenderer>();
            LocalizationContext english = scope.Services.GetRequiredService<IRequestContextAccessor>().Current.Localization;
            LocalizationContext arabic = english with { Culture = CultureInfo.GetCultureInfo("ar"), CultureTag = "ar", Language = "ar", ContentLanguageIndex = 2 };
            Assert.Equal("Farah assigned 3 sales invoices to you\nBefore month end", Text(email[4], english));
            Assert.Equal("أسند إليك فرح 3 فواتير مبيعات\nBefore month end", Text(email[4], arabic));

            // --- The platform's own work names no one, a pair has its own form in Arabic, and no comment adds no line ---
            const string Pair = /*lang=json,strict*/ """{"count":2,"byUser":false,"hasComment":false}""";
            Assert.Equal("2 sales invoices were assigned to you", Text(Pair, english));
            Assert.Equal("أُسندت إليك فاتورتا مبيعات", Text(Pair, arabic));

            string Text(string arguments, LocalizationContext reader)
            {
                return renderer.Render(AcmeNotifications.InvoicesAssignedType, arguments, null, null, reader);
            }
        }

        /// <summary>
        ///     The related-documents extra answers each requested invoice's customer's other invoices,
        ///     latest first, at most ten, the requested invoices themselves left out.
        /// </summary>
        /// <returns>A task that completes when the extra is checked.</returns>
        [Fact]
        public async Task The_related_documents_are_the_customer_s_other_invoices_latest_first_at_most_ten()
        {
            await using TenantScope scope = await SystemScopeAsync(development.Host, Sandbox);
            EntityService<SalesInvoice, int> invoices = scope.Services.GetRequiredService<EntityService<SalesInvoice, int>>();
            DetailsRequest related = new() { Include = [RelatedDocumentsContributor.RelatedDocumentsExtra] };

            // --- Invoice 1's customer holds invoices 1, 9 and 17: the other two, the later first ---
            Dictionary<int, int> serials = await SerialsAsync(invoices);
            EntitiesResult<SalesInvoice> one = await invoices.GetByIdAsync(serials[1], related, Token);
            Assert.Equal([17, 9], RelatedSerials(one));

            // --- Invoices 1 and 9 together: only 17 is neither ---
            EntitiesResult<SalesInvoice> two = await invoices.GetByIdsAsync([serials[1], serials[9]], related, Token);
            Assert.Equal([17], RelatedSerials(two));

            // --- Twelve more invoices of that customer: the ten latest of the fourteen others ---
            int customerId = Assert.Single(one.Entities).CustomerId;
            var today = DateOnly.FromDateTime(DateTime.UtcNow);
            _ = await invoices.SaveAsync(
                [.. Enumerable.Range(101, 12).Select(serial => new SalesInvoice { SerialNumber = serial, PostingDate = today.AddDays(serial - 100), CustomerId = customerId, Lines = [] })],
                new SaveOptions { ReturnEntities = false },
                Token);
            EntitiesResult<SalesInvoice> many = await invoices.GetByIdAsync(serials[1], related, Token);
            Assert.Equal([.. Enumerable.Range(103, 10).Reverse()], RelatedSerials(many));
        }

        /// <summary>
        ///     A member's related documents follow the member's own filtered read of the invoices: a
        ///     hidden invoice of the same customer is not listed, a hidden invoice requested beside a
        ///     visible one reveals nothing of its customer, and a read of more than 128 invoices carries
        ///     no extra.
        /// </summary>
        /// <returns>A task that completes when the extra is checked.</returns>
        [Fact]
        public async Task A_member_s_related_documents_are_only_invoices_the_member_may_read()
        {
            Dictionary<int, int> serials;
            int member;
            await using (TenantScope system = await SystemScopeAsync(development.Host, Sandbox))
            {
                serials = await SerialsAsync(system.Services.GetRequiredService<EntityService<SalesInvoice, int>>());
                member = await MemberAsync(system, "OpenInvoiceReaders", "open.readers@example.com", new Permission { Resource = "acme.SalesInvoice", Action = AccessActions.Read, Filter = "IsClosed = false" });
            }

            await using TenantScope scope = await MemberScopeAsync(development.Host, Sandbox, member);
            EntityService<SalesInvoice, int> invoices = scope.Services.GetRequiredService<EntityService<SalesInvoice, int>>();
            DetailsRequest related = new() { Include = [RelatedDocumentsContributor.RelatedDocumentsExtra] };

            // --- Invoice 10's customer holds 2, 10 and 18; invoice 2 is closed, so only 18 is listed ---
            EntitiesResult<SalesInvoice> open = await invoices.GetByIdAsync(serials[10], related, Token);
            Assert.Equal([18], RelatedSerials(open));

            // --- Closed invoice 2 beside open invoice 11: only 11's customer's other open invoice, 19 ---
            int[] hiddenBesideVisible = [serials[2], serials[11]];
            EntitiesResult<SalesInvoice> mixed = await invoices.GetByIdsAsync(hiddenBesideVisible, related, Token);
            Assert.Equal([serials[11]], mixed.Entities.Select(static invoice => invoice.Id));
            Assert.Equal([19], RelatedSerials(mixed));

            // --- 128 targets carry the extra; 129 do not ---
            int[] unknown = [.. Enumerable.Range(1_000_001, RelatedDocumentsContributor.MaxTargets)];
            int[] most = [serials[10], .. unknown[..^1]];
            int[] tooMany = [serials[10], .. unknown];
            EntitiesResult<SalesInvoice> within = await invoices.GetByIdsAsync(most, related, Token);
            Assert.Equal([18], RelatedSerials(within));
            EntitiesResult<SalesInvoice> beyond = await invoices.GetByIdsAsync(tooMany, related, Token);
            Assert.Single(beyond.Entities);
            Assert.False(beyond.Extras?.ContainsKey(RelatedDocumentsContributor.RelatedDocumentsExtra) ?? false);
        }

        /// <summary>
        ///     A member with no grant on invoices is refused the read itself, so no related document
        ///     reaches them; a member whose one invoice grant is a filtered save reads by the read it
        ///     implies, and a save's read-back lists only the related invoices that filter admits.
        /// </summary>
        /// <returns>A task that completes when the extra is checked.</returns>
        [Fact]
        public async Task The_related_documents_of_a_member_without_an_invoice_read_follow_the_read_their_grants_imply()
        {
            Dictionary<int, int> serials;
            int customerId;
            int outsider;
            int saver;
            await using (TenantScope system = await SystemScopeAsync(development.Host, Sandbox))
            {
                serials = await SerialsAsync(system.Services.GetRequiredService<EntityService<SalesInvoice, int>>());
                customerId = Assert.Single(await IdsAsync(system.Services.GetRequiredService<EntityService<Customer, int>>(), "Code", "C-005"));
                Permission customers = new() { Resource = "acme.Customer", Action = AccessActions.Read };
                outsider = await MemberAsync(system, "CustomerReaders", "customer.readers@example.com", customers);
                saver = await MemberAsync(
                    system,
                    "OpenInvoiceSavers",
                    "open.savers@example.com",
                    new Permission { Resource = "acme.SalesInvoice", Action = AccessActions.Save, Filter = "IsClosed = false" },
                    new Permission { Resource = "acme.Customer", Action = AccessActions.Read });
            }

            DetailsRequest related = new() { Include = [RelatedDocumentsContributor.RelatedDocumentsExtra] };

            // --- No grant on invoices: the read is refused before any extra is composed ---
            await using (TenantScope scope = await MemberScopeAsync(development.Host, Sandbox, outsider))
            {
                EntityService<SalesInvoice, int> invoices = scope.Services.GetRequiredService<EntityService<SalesInvoice, int>>();
                ForbiddenException refused = await Assert.ThrowsAsync<ForbiddenException>(() => invoices.GetByIdAsync(serials[13], related, Token));
                Assert.Equal("acme.SalesInvoice", refused.Resource);
            }

            // --- A filtered save implies the filtered read: customer C-005 holds 5 (closed) and 13 (open) ---
            await using (TenantScope scope = await MemberScopeAsync(development.Host, Sandbox, saver))
            {
                EntityService<SalesInvoice, int> invoices = scope.Services.GetRequiredService<EntityService<SalesInvoice, int>>();
                EntitiesResult<SalesInvoice> saved = await invoices.SaveAsync(
                    [new SalesInvoice { SerialNumber = 201, PostingDate = DateOnly.FromDateTime(DateTime.UtcNow), CustomerId = customerId, Lines = [] }],
                    new SaveOptions { ReturnEntities = true, Details = related },
                    Token);
                Assert.Equal([13], RelatedSerials(saved));
            }
        }

        // --- The credit exposure report ---

        /// <summary>
        ///     The credit exposure report sums the lines of each customer's open invoices posted by the
        ///     date beside the credit limit, least headroom first, as the tenant's own rows add up, and
        ///     leaves out a customer whose open invoices are all unposted; the
        ///     date omitted is the document's today, echoed as a default; one customer narrows it to
        ///     that customer's row.
        /// </summary>
        /// <returns>A task that completes when the report is checked.</returns>
        [Fact]
        public async Task The_credit_exposure_report_sums_each_customers_open_invoices_against_the_limit()
        {
            int member;
            int customerId;
            int unposted;
            await using (TenantScope system = await SystemScopeAsync(development.Host, Sandbox))
            {
                customerId = Assert.Single(await IdsAsync(system.Services.GetRequiredService<EntityService<Customer, int>>(), "Code", "C-003"));

                // The sample posts no invoice: open invoices 10 and 11 (customers C-002 and C-003)
                // are posted here, which no other test reads; C-004's one open invoice, 12, stays a
                // draft (its others are closed), so C-004 has no exposure.
                unposted = Assert.Single(await IdsAsync(system.Services.GetRequiredService<EntityService<Customer, int>>(), "Code", "C-004"));
                EntityService<SalesInvoice, int> invoices = system.Services.GetRequiredService<EntityService<SalesInvoice, int>>();
                _ = await invoices.ExecuteActionAsync(SalesInvoiceService.PostAction, [.. await IdsAsync(invoices, "SerialNumber", 10, 11)], null, new ActionOptions(), Token);
                member = await MemberAsync(
                    system,
                    "ExposureReaders",
                    "exposure.readers@example.com",
                    new Permission { Resource = AcmeReports.CreditExposureResource, Action = AccessActions.Read },
                    new Permission { Resource = "acme.SalesInvoice", Action = AccessActions.Read },
                    new Permission { Resource = "acme.Customer", Action = AccessActions.Read });
            }

            // --- What the tenant's own rows add up to, per customer with open posted lines ---
            DateOnly asOf = new(2100, 1, 1);
            List<string> expected = await ColumnAsync(
                development.Acme.TenantConnectionString(Sandbox),
                """
                SELECT CONCAT([C].[Id], '|', FORMAT([C].[CreditLimit], '0.0000', 'en-US'), '|', FORMAT(SUM([L].[Amount]), '0.0000', 'en-US'))
                FROM [acme].[SalesInvoiceLines] AS [L]
                JOIN [acme].[SalesInvoices] AS [I] ON [I].[Id] = [L].[InvoiceId]
                JOIN [acme].[Customers] AS [C] ON [C].[Id] = [I].[CustomerId]
                WHERE [I].[IsClosed] = 0 AND [I].[IsPosted] = 1 AND [I].[PostingDate] <= '2100-01-01'
                GROUP BY [C].[Id], [C].[CreditLimit];
                """);
            Assert.NotEmpty(expected);

            await using TenantScope scope = await MemberScopeAsync(development.Host, Sandbox, member);

            // --- Every customer with open posted lines, least headroom first, its flag the limit's breach; no draft counts ---
            ReportResult all = await CreditExposureAsync(scope, new CreditExposureArguments(asOf, null, null));
            Assert.Equal((ReportKind.Summary, "Credit exposure"), (all.Kind, all.Title));
            List<(int Customer, decimal Limit, decimal Open, decimal Headroom, bool Over)> rows = ExposureRows(all);
            Assert.Equal(
                expected.Order(StringComparer.Ordinal),
                rows.Select(static row => string.Create(CultureInfo.InvariantCulture, $"{row.Customer}|{row.Limit:0.0000}|{row.Open:0.0000}")).Order(StringComparer.Ordinal));
            Assert.All(rows, static row => Assert.Equal((row.Limit - row.Open, row.Open > row.Limit), (row.Headroom, row.Over)));
            Assert.Equal(rows.Select(static row => row.Headroom).Order(), rows.Select(static row => row.Headroom));
            Assert.Contains(rows, row => row.Customer == customerId);
            Assert.DoesNotContain(rows, row => row.Customer == unposted);

            // --- The date omitted: today, a default; the customer given: that customer's row alone ---
            ReportResult one = await CreditExposureAsync(scope, new CreditExposureArguments(null, customerId, null));
            Assert.Equal(
                [(nameof(CreditExposureArguments.AsOf), ReportArgumentSource.Default), (nameof(CreditExposureArguments.Customer), ReportArgumentSource.Supplied)],
                one.Arguments.Select(static argument => (argument.Key, argument.Source)));
            Assert.All(ExposureRows(one), row => Assert.Equal(customerId, row.Customer));
        }

        /// <summary>
        ///     The report's least share of the credit limit in use keeps the customers whose open
        ///     amount is at least that share of a positive limit: one exactly at the share is listed,
        ///     one the smallest amount under it is not, and a customer without a limit never is.
        ///     Omitted, the share leaves every customer in, the one without a limit included, and the
        ///     customer parameter narrows a run with a share as it does one without.
        /// </summary>
        /// <returns>A task that completes when the shares are checked.</returns>
        [Fact]
        public async Task The_credit_exposure_report_lists_the_customers_from_a_share_of_their_limit()
        {
            // --- Customers with a limit, and one without, whose only invoices on the date are the test's own ---
            string db = development.Acme.TenantConnectionString(Sandbox);
            DateOnly asOf = new(1990, 6, 30);
            List<(int Id, decimal Limit)> limited =
            [
                .. (await ColumnAsync(db, "SELECT TOP (5) CONCAT([Id], '|', FORMAT([CreditLimit], '0.0000', 'en-US')) FROM [acme].[Customers] WHERE [IsActive] = 1 AND [CreditLimit] > 0 AND [Code] > N'C-020' ORDER BY [Code];"))
                    .Select(static row => row.Split('|'))
                    .Select(static cells => (int.Parse(cells[0], CultureInfo.InvariantCulture), decimal.Parse(cells[1], CultureInfo.InvariantCulture))),
            ];
            int unlimited = await ScalarAsync<int>(db, "SELECT TOP (1) [Id] FROM [acme].[Customers] WHERE [IsActive] = 1 AND [CreditLimit] = 0 AND [Code] > N'C-020' ORDER BY [Code];");
            int center = await ScalarAsync<int>(db, "SELECT TOP (1) [CenterId] FROM [acme].[SalesInvoiceLines];");
            Assert.Equal(5, limited.Count);
            const decimal Step = 0.0001m;
            (int Customer, decimal Amount)[] exposures =
            [
                (limited[0].Id, (limited[0].Limit * 0.9m) - Step),
                (limited[1].Id, limited[1].Limit * 0.9m),
                (limited[2].Id, limited[2].Limit - Step),
                (limited[3].Id, limited[3].Limit),
                (limited[4].Id, limited[4].Limit + Step),
                (unlimited, 1m),
            ];

            await using TenantScope scope = await SystemScopeAsync(development.Host, Sandbox);
            EntityService<SalesInvoice, int> invoices = scope.Services.GetRequiredService<EntityService<SalesInvoice, int>>();
            EntitiesResult<SalesInvoice> saved = await invoices.SaveAsync(
                [
                    .. exposures.Select((exposure, index) => new SalesInvoice
                    {
                        SerialNumber = 301 + index,
                        PostingDate = asOf,
                        CustomerId = exposure.Customer,
                        Lines = [new SalesInvoiceLine { CenterId = center, Amount = exposure.Amount }],
                    }),
                ],
                new SaveOptions { ReturnEntities = true },
                Token);
            int[] ids = [.. saved.Entities.Select(static invoice => invoice.Id)];
            try
            {
                _ = await invoices.ExecuteActionAsync(SalesInvoiceService.PostAction, ids, null, new ActionOptions(), Token);

                async Task<int[]> ListedAsync(decimal? share, int? customer = null)
                {
                    ReportResult result = await CreditExposureAsync(scope, new CreditExposureArguments(asOf, customer, share));
                    return [.. ExposureRows(result).Select(static row => row.Customer).Order()];
                }

                // --- At 90 percent: the one exactly at it and those above; at 100, the one exactly at its limit and the one over it ---
                Assert.Equal(new[] { limited[1].Id, limited[2].Id, limited[3].Id, limited[4].Id }.Order(), await ListedAsync(90m));
                Assert.Equal(new[] { limited[3].Id, limited[4].Id }.Order(), await ListedAsync(100m));

                // --- Even at nothing, a customer without a limit has no share of it in use ---
                Assert.Equal(limited.Select(static customer => customer.Id).Order(), await ListedAsync(0m));

                // --- Omitted: every customer, the one without a limit included ---
                Assert.Equal(exposures.Select(static exposure => exposure.Customer).Order(), await ListedAsync(null));

                // --- With one customer: that customer's share alone decides ---
                Assert.Equal([limited[3].Id], await ListedAsync(100m, limited[3].Id));
                Assert.Empty(await ListedAsync(100m, limited[2].Id));

                // --- The share is echoed as the run's own argument ---
                ReportResult echoed = await CreditExposureAsync(scope, new CreditExposureArguments(asOf, null, 90m));
                Assert.Equal(
                    ReportArgumentSource.Supplied,
                    echoed.Arguments.Single(static argument => argument.Key == nameof(CreditExposureArguments.MinimumUtilizationPercent)).Source);
            }
            finally
            {
                // --- The test's own invoices go, so no other test counts them ---
                _ = await invoices.DeleteByIdsAsync(ids, cancellationToken: Token);
            }
        }

        /// <summary>
        ///     The report never widens access: a member without its grant is refused by the action's
        ///     securable, and a member with its grant alone is refused the invoices it reads, with a
        ///     least share of the limit as without one.
        /// </summary>
        /// <returns>A task that completes when the refusals are checked.</returns>
        [Fact]
        public async Task The_credit_exposure_report_needs_its_grant_and_the_reads_beneath_it()
        {
            int unreported;
            int unread;
            await using (TenantScope system = await SystemScopeAsync(development.Host, Sandbox))
            {
                unreported = await MemberAsync(
                    system,
                    "ExposureUngranted",
                    "exposure.ungranted@example.com",
                    new Permission { Resource = "acme.SalesInvoice", Action = AccessActions.Read },
                    new Permission { Resource = "acme.Customer", Action = AccessActions.Read });
                unread = await MemberAsync(
                    system,
                    "ExposureUnread",
                    "exposure.unread@example.com",
                    new Permission { Resource = AcmeReports.CreditExposureResource, Action = AccessActions.Read });
            }

            await using (TenantScope scope = await MemberScopeAsync(development.Host, Sandbox, unreported))
            {
                foreach (decimal? share in (decimal?[])[null, 90m])
                {
                    ForbiddenException refused = await Assert.ThrowsAsync<ForbiddenException>(() => CreditExposureAsync(scope, new CreditExposureArguments(null, null, share)));
                    Assert.Equal(AcmeReports.CreditExposureResource, refused.Resource);
                }
            }

            await using (TenantScope scope = await MemberScopeAsync(development.Host, Sandbox, unread))
            {
                foreach (decimal? share in (decimal?[])[null, 90m])
                {
                    ForbiddenException refused = await Assert.ThrowsAsync<ForbiddenException>(() => CreditExposureAsync(scope, new CreditExposureArguments(null, null, share)));
                    Assert.NotEqual(AcmeReports.CreditExposureResource, refused.Resource);
                }
            }
        }

        /// <summary>
        ///     The credit exposure report exports by its key through the reports' export, and through its
        ///     start in a job the worker runs: its action runs under its own securable with the arguments
        ///     bound by key ignoring case, and each workbook, named by the report's title, holds the rows
        ///     the report shows; with a customer picked, the arguments the run echoes export as they are.
        /// </summary>
        /// <returns>A task that completes when the exports are checked.</returns>
        [Fact]
        public async Task The_credit_exposure_report_exports_by_its_key_the_rows_it_shows_synchronously_and_in_the_background()
        {
            int member;
            await using (TenantScope system = await SystemScopeAsync(development.Host, Sandbox))
            {
                member = await MemberAsync(
                    system,
                    "ExposureExporters",
                    "exposure.exporters@example.com",
                    new Permission { Resource = AcmeReports.CreditExposureResource, Action = AccessActions.Read },
                    new Permission { Resource = "acme.SalesInvoice", Action = AccessActions.Read },
                    new Permission { Resource = "acme.Customer", Action = AccessActions.Read });

                // The sample posts no invoice: the open invoices 10 and 11 that the exposure sums test
                // posts are posted here too when it has not run first, so a customer has a row to pick.
                List<string> drafts = await ColumnAsync(
                    development.Acme.TenantConnectionString(Sandbox),
                    "SELECT CONCAT([Id], '') FROM [acme].[SalesInvoices] WHERE [SerialNumber] IN (10, 11) AND [IsPosted] = 0;");
                if (drafts.Count > 0)
                {
                    EntityService<SalesInvoice, int> invoices = system.Services.GetRequiredService<EntityService<SalesInvoice, int>>();
                    _ = await invoices.ExecuteActionAsync(SalesInvoiceService.PostAction, [.. drafts.Select(static id => int.Parse(id, CultureInfo.InvariantCulture))], null, new ActionOptions(), Token);
                }
            }

            await using TenantScope scope = await MemberScopeAsync(development.Host, Sandbox, member);
            DateOnly asOf = new(2100, 1, 1);
            ReportResult shown = await CreditExposureAsync(scope, new CreditExposureArguments(asOf, null, null));

            // --- The export by key, its date's key in another case ---
            ApiActionDescriptor export = scope.Services.GetRequiredService<IStackRegistry>().Find("core.Report")!.Actions
                .OfType<ApiActionDescriptor>()
                .Single(static candidate => candidate.Name == "export");
            Dictionary<string, JsonElement> arguments = new(StringComparer.Ordinal) { ["asOf"] = JsonSerializer.SerializeToElement(asOf, TellmaJson.Options) };
            object? answered = await scope.Services.GetRequiredService<IApiActionInvoker>().InvokeAsync(
                export,
                new ReportExportRequest(null, null, AcmeReports.CreditExposureKey, arguments),
                Token);
            await using ExportOutcome outcome = Assert.IsType<ExportOutcome>(answered);

            Assert.Equal(shown.Table!.Rows.RowCount, outcome.Rows);
            Assert.StartsWith(shown.Title + " ", outcome.FileName, StringComparison.Ordinal);
            Assert.EndsWith(".xlsx", outcome.FileName, StringComparison.Ordinal);
            Assert.Equal((byte)'P', (byte)outcome.Workbook.ReadByte());

            // --- The same export started in the background: the worker runs the action in the job and keeps the workbook ---
            JobAccepted accepted = Assert.IsType<JobAccepted>(await ReportsActionAsync(scope, "export/start", new ReportExportRequest(null, null, AcmeReports.CreditExposureKey, arguments)));
            await AssertExportedAsync(accepted.JobId, outcome.Rows, shown.Title!);

            // --- With a customer picked: the export sends the run's own echo back, which writes the customer as decimal text ---
            Assert.True(shown.Table.Rows.RowCount > 0, "The sample data holds no open posted invoice.");
            int customer = Convert.ToInt32(shown.Table.Rows.GetBuffer(shown.Table.ColumnOrdinals[0][0]).GetValue(0), CultureInfo.InvariantCulture);
            ReportResult picked = await CreditExposureAsync(scope, new CreditExposureArguments(asOf, customer, null));
            var echoed = picked.Arguments
                .Where(static argument => argument.Value is not null)
                .ToDictionary(static argument => argument.Key, static argument => argument.Value!.Value, StringComparer.Ordinal);
            Assert.Equal(JsonValueKind.String, echoed[nameof(CreditExposureArguments.Customer)].ValueKind);
            await using ExportOutcome one = Assert.IsType<ExportOutcome>(await ReportsActionAsync(scope, "export", new ReportExportRequest(null, null, AcmeReports.CreditExposureKey, echoed)));
            Assert.Equal((1, 1), (picked.Table!.Rows.RowCount, one.Rows));
            JobAccepted started = Assert.IsType<JobAccepted>(await ReportsActionAsync(scope, "export/start", new ReportExportRequest(null, null, AcmeReports.CreditExposureKey, echoed)));
            await AssertExportedAsync(started.JobId, 1, shown.Title!);
        }

        /// <summary>
        ///     The standard sales-by-center report is provisioned into the tenant without an owner,
        ///     titled and described in English and Arabic, and shared with the <c>Sales</c> role to view, and a member of that role alone runs it as a
        ///     pivot of centers by quarter whose grand total is the year's lines' sum and count, every
        ///     center of those lines a row member.
        /// </summary>
        /// <returns>A task that completes when the report is checked.</returns>
        [Fact]
        public async Task The_standard_sales_by_center_report_is_shared_with_sales_and_runs_as_its_pivot_for_a_member()
        {
            string db = development.Acme.TenantConnectionString(Sandbox);

            // --- The row: no owner, a pivot over the invoice lines, titled and described in each of
            // the tenant's two languages, its one grant the Sales role's view ---
            Assert.Equal(
                "-1|Pivot|acme.SalesInvoiceLine",
                await ScalarAsync<string>(db, $"SELECT CONCAT(ISNULL([OwnerId], -1), '|', [Kind], '|', [Root]) FROM [core].[Reports] WHERE [Code] = N'{AcmeReportSeeds.SalesByCenterCode}';"));
            Assert.Equal(
                [
                    "Sales by center",
                    "المبيعات حسب المركز",
                    "(none)",
                    "Sales by center and quarter for a year, with row and column totals.",
                    "المبيعات حسب المركز والربع لسنة، مع إجماليات الصفوف والأعمدة.",
                    "(none)",
                ],
                await ColumnAsync(db, $"""
                    SELECT ISNULL([Text], N'(none)') FROM [core].[Reports]
                    CROSS APPLY (VALUES (1, [Title1]), (2, [Title2]), (3, [Title3]), (4, [Description1]), (5, [Description2]), (6, [Description3])) AS [T]([Slot], [Text])
                    WHERE [Code] = N'{AcmeReportSeeds.SalesByCenterCode}' ORDER BY [Slot];
                    """));
            int reportId = await ScalarAsync<int>(db, $"SELECT [Id] FROM [core].[Reports] WHERE [Code] = N'{AcmeReportSeeds.SalesByCenterCode}';");
            Assert.Equal(
                [$"{AcmeSampleData.SalesRoleCode}|View|{WellKnownIds.SystemUserId}"],
                await ColumnAsync(db, string.Create(CultureInfo.InvariantCulture, $"""
                    SELECT CONCAT([R].[Code], '|', [S].[Access], '|', [S].[SharedById])
                    FROM [core].[ReportShares] AS [S] JOIN [core].[Roles] AS [R] ON [R].[Id] = [S].[RoleId]
                    WHERE [S].[ReportId] = {reportId} AND [S].[UserId] IS NULL;
                    """)));

            // --- A member of Sales and of no other role ---
            int member;
            await using (TenantScope system = await SystemScopeAsync(development.Host, Sandbox))
            {
                int sales = await ScalarAsync<int>(db, $"SELECT [Id] FROM [core].[Roles] WHERE [Code] = N'{AcmeSampleData.SalesRoleCode}';");
                EntitiesResult<User> user = await system.Services.GetRequiredService<EntityService<User, int>>().SaveAsync(
                    [new User { Kind = UserKind.Individual, Email = "sales.viewer@example.com", Name1 = "Sales viewer", RoleMemberships = [new RoleMembership { RoleId = sales }] }],
                    new SaveOptions { ReturnEntities = false },
                    Token);
                member = checked((int)Assert.Single(user.Ids));
            }

            // --- What the year of the latest posted line adds up to, from the tenant's own rows ---
            // The year of a line's invoice, not of any invoice: other tests of the class save invoices without lines,
            // up to twelve days ahead, so from 20 December the latest invoice can fall in a year with no line to pivot.
            int year = await ScalarAsync<int>(db, """
                SELECT YEAR(MAX([I].[PostingDate]))
                FROM [acme].[SalesInvoiceLines] AS [L] JOIN [acme].[SalesInvoices] AS [I] ON [I].[Id] = [L].[InvoiceId];
                """);
            string expected = await ScalarAsync<string>(db, string.Create(CultureInfo.InvariantCulture, $"""
                SELECT CONCAT(FORMAT(SUM([L].[Amount]), '0.0000', 'en-US'), '|', COUNT(*))
                FROM [acme].[SalesInvoiceLines] AS [L] JOIN [acme].[SalesInvoices] AS [I] ON [I].[Id] = [L].[InvoiceId]
                WHERE YEAR([I].[PostingDate]) = {year};
                """));
            List<string> centers = await ColumnAsync(db, string.Create(CultureInfo.InvariantCulture, $"""
                SELECT DISTINCT CONCAT([L].[CenterId], '')
                FROM [acme].[SalesInvoiceLines] AS [L] JOIN [acme].[SalesInvoices] AS [I] ON [I].[Id] = [L].[InvoiceId]
                WHERE YEAR([I].[PostingDate]) = {year};
                """));

            // --- The run: a pivot of the year's centers by quarter, its grand total the lines' sum and count ---
            await using TenantScope scope = await MemberScopeAsync(development.Host, Sandbox, member);
            Dictionary<string, JsonElement> arguments = new(StringComparer.Ordinal) { ["Year"] = JsonSerializer.SerializeToElement(year) };
            ReportResult result = Assert.IsType<ReportResult>(await ReportsActionAsync(scope, "run", new ReportRunRequest(reportId, null, arguments)));
            Assert.Equal((ReportKind.Pivot, "Sales by center"), (result.Kind, result.Title));
            ReportCube cube = Assert.IsType<ReportCube>(result.Cube);
            CubeCell total = Assert.Single(cube.Cells, static cell => cell.Row == 0 && cell.Column == 0);
            Assert.Equal(
                expected,
                string.Create(CultureInfo.InvariantCulture, $"{Number(total.Values[0]):0.0000}|{Number(total.Values[1]):0}"));
            // Every center the year's lines name is a row member; a tree's ancestors may add more.
            Assert.Subset(
                cube.RowMembers.Where(static row => row.Key is not null).Select(static row => row.Key!.Value.GetRawText()).ToHashSet(StringComparer.Ordinal),
                centers.ToHashSet(StringComparer.Ordinal));
            Assert.All(
                cube.ColumnMembers.Where(static column => column.Kind == CubeMemberKind.Member),
                static column => Assert.InRange(Number(column.Key), 1m, 4m));
        }

        /// <summary>
        ///     A stored report of every kind exports through the reports' export and through its start in
        ///     a job the worker runs, as its owner: each workbook is named by the report's title and holds
        ///     the rows the synchronous one does, and a list's rows are the customers in its order.
        /// </summary>
        /// <returns>A task that completes when the exports are checked.</returns>
        [Fact]
        public async Task A_stored_report_of_every_kind_exports_synchronously_and_in_the_background()
        {
            int member;
            await using (TenantScope system = await SystemScopeAsync(development.Host, Sandbox))
            {
                member = await MemberAsync(
                    system,
                    "ReportExporters",
                    "report.exporters@example.com",
                    new Permission { Resource = "core.Report", Action = AccessActions.Read },
                    new Permission { Resource = "core.Report", Action = AccessActions.Save },
                    new Permission { Resource = "acme.Customer", Action = AccessActions.Read });
            }

            (ReportKind Kind, string Document)[] reports =
            [
                (ReportKind.List, /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Code" }, { "path": "Name" } ], "orderBy": [ { "term": 0 } ] } }"""),
                (ReportKind.Summary, /*lang=json,strict*/ """{ "formatVersion": 2, "summary": { "columns": [ { "path": "CustomerType" }, { "expr": "count()" }, { "expr": "sum(CreditLimit)" } ], "totals": true } }"""),
                (ReportKind.Pivot, /*lang=json,strict*/ """{ "formatVersion": 2, "pivot": { "rows": [ { "path": "CustomerType" } ], "columns": [], "measures": [ { "expr": "count()" } ], "rowTotals": true, "columnTotals": true } }"""),
                (ReportKind.Chart, /*lang=json,strict*/ """{ "formatVersion": 2, "chart": { "type": "bar", "dimensions": [ { "path": "CustomerType" } ], "measure": { "expr": "sum(CreditLimit)" } } }"""),
            ];
            List<string> codes = await ColumnAsync(development.Acme.TenantConnectionString(Sandbox), "SELECT [Code] FROM [acme].[Customers] ORDER BY [Code];");

            await using TenantScope scope = await MemberScopeAsync(development.Host, Sandbox, member);
            foreach ((ReportKind kind, string document) in reports)
            {
                // --- The report, saved by its owner ---
                string title = "Customers " + kind.ToString().ToLowerInvariant();
                EntitiesResult<Report> saved = await scope.Services.GetRequiredService<EntityService<Report, int>>().SaveAsync(
                    [new Report { Title1 = title, Root = "acme.Customer", Kind = kind, DefinitionJson = document }],
                    new SaveOptions { ReturnEntities = false },
                    Token);
                ReportExportRequest request = new(checked((int)Assert.Single(saved.Ids)), null, null, null);

                // --- The synchronous export: named by the title, a list's rows the customers in order ---
                await using ExportOutcome outcome = Assert.IsType<ExportOutcome>(await ReportsActionAsync(scope, "export", request));
                Assert.StartsWith(title + " ", outcome.FileName, StringComparison.Ordinal);
                Assert.True(outcome.Rows > 0, kind.ToString());
                List<string> first = FirstColumn(outcome.Workbook);
                if (kind == ReportKind.List)
                {
                    Assert.Equal(["Code", .. codes], first);
                }
                else
                {
                    Assert.Equal(outcome.Rows + 1, first.Count);
                }

                // --- The background export: the job writes as many rows, under the same name ---
                JobAccepted accepted = Assert.IsType<JobAccepted>(await ReportsActionAsync(scope, "export/start", request));
                await AssertExportedAsync(accepted.JobId, outcome.Rows, title);
            }
        }

        // --- Helpers ---

        /// <summary>The code of the one role the sample data gives a development individual.</summary>
        /// <param name="principal">The individual.</param>
        /// <returns>The role's code.</returns>
        private static string RoleOf(AcmeDevelopmentPrincipal principal)
        {
            return principal == AcmeDevelopmentPrincipals.CenterReader ? AcmeSampleData.CenterReadersRoleCode
                : principal == AcmeDevelopmentPrincipals.CustomerEditor ? AcmeSampleData.CustomerEditorsRoleCode
                : principal == AcmeDevelopmentPrincipals.AuditorEnglish
                    || principal == AcmeDevelopmentPrincipals.AuditorArabic
                    || principal == AcmeDevelopmentPrincipals.ExpiringEnglish
                    || principal == AcmeDevelopmentPrincipals.ExpiringArabic ? AcmeSampleData.UserReadersRoleCode
                : principal == AcmeDevelopmentPrincipals.AdministratorArabic
                    || principal == AcmeDevelopmentPrincipals.SessionEnglish
                    || principal == AcmeDevelopmentPrincipals.SessionArabic
                    || principal == AcmeDevelopmentPrincipals.StewardEnglish
                    || principal == AcmeDevelopmentPrincipals.StewardArabic ? AdministratorRoleCode
                : principal == AcmeDevelopmentPrincipals.AssignerEnglish || principal == AcmeDevelopmentPrincipals.AssigneeEnglish
                    || principal == AcmeDevelopmentPrincipals.AssignerArabic || principal == AcmeDevelopmentPrincipals.AssigneeArabic
                    ? AcmeSampleData.InvoiceApproversRoleCode
                : AcmeSampleData.SalesRoleCode;
        }

        /// <summary>The serial numbers of an invoice read's related documents, in the extra's order.</summary>
        /// <param name="result">The read.</param>
        /// <returns>The serial numbers.</returns>
        private static int[] RelatedSerials(EntitiesResult<SalesInvoice> result)
        {
            JsonElement extra = result.Extras![RelatedDocumentsContributor.RelatedDocumentsExtra];
            return [.. RowValues(extra, nameof(SalesInvoice.SerialNumber)).Select(static value => value.GetInt32())];
        }

        /// <summary>The values of one column of a row set's JSON.</summary>
        /// <param name="rows">The row set.</param>
        /// <param name="column">The column's name.</param>
        /// <returns>The values, in row order.</returns>
        private static IEnumerable<JsonElement> RowValues(JsonElement rows, string column)
        {
            // The columns, then the rows as arrays of cells in column order.
            int index = rows.GetProperty("columns").EnumerateArray()
                .TakeWhile(entry => !string.Equals(entry.GetProperty("name").GetString(), column, StringComparison.OrdinalIgnoreCase))
                .Count();
            return rows.GetProperty("rows").EnumerateArray().Select(row => row[index]);
        }

        /// <summary>The ids of the sample invoices by serial number.</summary>
        /// <param name="invoices">The invoices' service.</param>
        /// <returns>The ids by serial number.</returns>
        private static async Task<Dictionary<int, int>> SerialsAsync(EntityService<SalesInvoice, int> invoices)
        {
            // The sample's serials alone: other tests save invoices of their own, more than a page.
            RowPage page = await invoices.QueryAsync(
                new QueryRequest
                {
                    Select = "Id, SerialNumber",
                    Filters = ["SerialNumber <= @last"],
                    Arguments = new Dictionary<string, JsonElement> { ["last"] = JsonSerializer.SerializeToElement(AcmeSampleData.InvoiceCount) },
                    Take = 100,
                },
                Token);
            int[] ids = (int[])page.Rows.GetBuffer(0);
            int[] serials = (int[])page.Rows.GetBuffer(1);
            return Enumerable.Range(0, page.Rows.RowCount).ToDictionary(row => serials[row], row => ids[row]);
        }

        /// <summary>The ids of rows by a key, in key order.</summary>
        /// <typeparam name="TEntity">The entity type.</typeparam>
        /// <param name="service">The stack's service.</param>
        /// <param name="key">The key's column.</param>
        /// <param name="values">The keys.</param>
        /// <returns>The ids.</returns>
        private static async Task<IEnumerable<int>> IdsAsync<TEntity>(EntityService<TEntity, int> service, string key, params object[] values)
            where TEntity : Entity<int>
        {
            List<int> ids = [];
            foreach (object value in values)
            {
                RowPage page = await service.QueryAsync(
                    new QueryRequest
                    {
                        Select = "Id",
                        Filters = [$"{key} = @k"],
                        Arguments = new Dictionary<string, JsonElement> { ["k"] = JsonSerializer.SerializeToElement(value) },
                        IncludeInactive = true,
                    },
                    Token);
                ids.Add(Assert.Single(((int[])page.Rows.GetBuffer(0))[..page.Rows.RowCount]));
            }

            return ids;
        }

        /// <summary>Runs the credit exposure report's action through the invoker, as its route does.</summary>
        /// <param name="scope">The member's scope.</param>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The result.</returns>
        private static async Task<ReportResult> CreditExposureAsync(TenantScope scope, CreditExposureArguments arguments)
        {
            ApiActionDescriptor action = scope.Services.GetRequiredService<IStackRegistry>().Services
                .Single(static service => service.Route == "acme-reports")
                .Actions.Single(static candidate => candidate.Name == "credit-exposure");
            return Assert.IsType<ReportResult>(await scope.Services.GetRequiredService<IApiActionInvoker>().InvokeAsync(action, arguments, Token));
        }

        /// <summary>The credit exposure report's rows: each customer's id, credit limit, open amount, headroom and over-limit flag.</summary>
        /// <param name="result">The result.</param>
        /// <returns>The rows, in the result's order.</returns>
        private static List<(int Customer, decimal Limit, decimal Open, decimal Headroom, bool Over)> ExposureRows(ReportResult result)
        {
            ReportTable table = result.Table!;
            object? Cell(int column, int row)
            {
                return table.Rows.GetBuffer(table.ColumnOrdinals[column][0]).GetValue(row);
            }

            return [.. Enumerable.Range(0, table.Rows.RowCount).Select(row => (
                Convert.ToInt32(Cell(0, row), CultureInfo.InvariantCulture),
                Convert.ToDecimal(Cell(1, row), CultureInfo.InvariantCulture),
                Convert.ToDecimal(Cell(2, row), CultureInfo.InvariantCulture),
                Convert.ToDecimal(Cell(3, row), CultureInfo.InvariantCulture),
                Convert.ToBoolean(Cell(4, row), CultureInfo.InvariantCulture)))];
        }

        /// <summary>A pivot's numeric value as the wire writes it: a decimal as a string, any other number as a number.</summary>
        /// <param name="value">The value.</param>
        /// <returns>The number.</returns>
        private static decimal Number(JsonElement? value)
        {
            JsonElement element = Assert.NotNull(value);
            return element.ValueKind == JsonValueKind.String
                ? decimal.Parse(element.GetString()!, NumberStyles.Float, CultureInfo.InvariantCulture)
                : element.GetDecimal();
        }

        /// <summary>Turns a user's emails of assignment notices on.</summary>
        /// <param name="db">The tenant database's connection string.</param>
        /// <param name="userId">The user.</param>
        /// <param name="types">The notices' types; both when none is given.</param>
        /// <returns>A task that completes when the preferences are written.</returns>
        private static async Task EmailAssignmentsToAsync(string db, int userId, params string[] types)
        {
            foreach (string type in types.Length == 0 ? [AcmeNotifications.InvoiceAssignedType, AcmeNotifications.InvoicesAssignedType] : types)
            {
                await SqlServerFixture.ExecuteAsync(db, string.Create(
                    CultureInfo.InvariantCulture,
                    $"INSERT INTO [core].[NotificationPreferences] ([UserId], [Type], [Channel], [Enabled]) VALUES ({userId}, N'{type}', 'email', 1);"));
            }
        }

        /// <summary>The query of the assignment notices a user is sent, one row per delivery job: its type, target, recipients and arguments.</summary>
        /// <param name="userId">The user.</param>
        /// <returns>The query, in the order the jobs were enqueued.</returns>
        private static string AssignmentEmails(int userId)
        {
            return string.Create(CultureInfo.InvariantCulture, $"""
                SELECT CONCAT(JSON_VALUE(J.[ArgumentsJson], '$.type'), '|', JSON_VALUE(J.[ArgumentsJson], '$.targetResource'), '|', JSON_VALUE(J.[ArgumentsJson], '$.targetId'), '|',
                    JSON_QUERY(J.[ArgumentsJson], '$.recipientIds'), '|', JSON_VALUE(J.[ArgumentsJson], '$.argumentsJson'))
                FROM [core].[Jobs] AS J
                WHERE J.[HandlerKey] = N'core.notification-delivery' AND JSON_VALUE(J.[ArgumentsJson], '$.type') LIKE N'acme.invoice%.assigned'
                  AND JSON_QUERY(J.[ArgumentsJson], '$.recipientIds') = N'[{userId}]'
                ORDER BY J.[Id];
                """);
        }

        /// <summary>Saves a role with some grants, and an active individual holding it alone.</summary>
        /// <param name="system">The platform's own scope of the tenant.</param>
        /// <param name="code">The role's code, also its name.</param>
        /// <param name="email">The individual's email address.</param>
        /// <param name="grants">The role's grants.</param>
        /// <returns>The individual's id.</returns>
        private static async Task<int> MemberAsync(TenantScope system, string code, string email, params Permission[] grants)
        {
            EntitiesResult<Role> role = await system.Services.GetRequiredService<EntityService<Role, int>>().SaveAsync(
                [new Role { Code = code, Name1 = code, Permissions = [.. grants] }], new SaveOptions { ReturnEntities = false }, Token);
            EntitiesResult<User> user = await system.Services.GetRequiredService<EntityService<User, int>>().SaveAsync(
                [new User { Kind = UserKind.Individual, Email = email, Name1 = code, RoleMemberships = [new RoleMembership { RoleId = checked((int)Assert.Single(role.Ids)) }] }],
                new SaveOptions { ReturnEntities = false },
                Token);
            return checked((int)Assert.Single(user.Ids));
        }

        /// <summary>Invokes one of the reports' actions in a scope, as its route does.</summary>
        /// <param name="scope">The scope.</param>
        /// <param name="name">The action's name.</param>
        /// <param name="body">The body.</param>
        /// <returns>The action's result.</returns>
        private static async Task<object?> ReportsActionAsync(TenantScope scope, string name, object body)
        {
            ApiActionDescriptor action = scope.Services.GetRequiredService<IStackRegistry>().Find("core.Report")!.Actions
                .OfType<ApiActionDescriptor>()
                .Single(candidate => candidate.Name == name);
            return await scope.Services.GetRequiredService<IApiActionInvoker>().InvokeAsync(action, body, Token);
        }

        /// <summary>
        ///     Waits for the worker to end a report's background export, then checks it succeeded and
        ///     kept the reports' export row over the rows and its committed workbook, named by the title.
        /// </summary>
        /// <param name="jobId">The export's job.</param>
        /// <param name="rows">The rows the workbook holds.</param>
        /// <param name="title">The report's title.</param>
        /// <returns>A task that completes when the export is checked.</returns>
        private async Task AssertExportedAsync(int jobId, int rows, string title)
        {
            string db = development.Acme.TenantConnectionString(Sandbox);
            string status = string.Empty;
            var elapsed = System.Diagnostics.Stopwatch.StartNew();
            while (elapsed.Elapsed < TimeSpan.FromSeconds(60) && status is not (nameof(JobStatus.Succeeded) or nameof(JobStatus.Failed) or nameof(JobStatus.Cancelled)))
            {
                await Task.Delay(TimeSpan.FromMilliseconds(250), Token);
                status = await ScalarAsync<string>(db, string.Create(CultureInfo.InvariantCulture, $"SELECT CONCAT([Status], '') FROM [core].[Jobs] WHERE [Id] = {jobId};"));
            }

            string ended = await ScalarAsync<string>(db, string.Create(CultureInfo.InvariantCulture, $"SELECT CONCAT([Status], '|', [ErrorCode]) FROM [core].[Jobs] WHERE [Id] = {jobId};"));
            Assert.True(status == nameof(JobStatus.Succeeded), $"The job ended {ended}.\n{development.Host.Warnings}");
            Assert.Equal(
                string.Create(CultureInfo.InvariantCulture, $"core.Report|Report|{rows}|Committed|{BlobContentTypes.Xlsx}"),
                await ScalarAsync<string>(db, string.Create(CultureInfo.InvariantCulture, $"""
                    SELECT CONCAT(E.[Resource], '|', E.[Kind], '|', E.[RowCount], '|', B.[State], '|', B.[ContentType])
                    FROM [core].[Exports] AS E JOIN [core].[Blobs] AS B ON B.[Id] = E.[FileId] WHERE E.[JobId] = {jobId};
                    """)));
            string fileName = await ScalarAsync<string>(db, string.Create(CultureInfo.InvariantCulture, $"SELECT [FileName] FROM [core].[Exports] WHERE [JobId] = {jobId};"));
            Assert.StartsWith(title + " ", fileName, StringComparison.Ordinal);
        }

        /// <summary>The first column of a workbook's first sheet, its header first, each cell as its text.</summary>
        /// <param name="workbook">The workbook, rewound after reading.</param>
        /// <returns>The cells, by row.</returns>
        private static List<string> FirstColumn(Stream workbook)
        {
            using MemoryStream copy = new();
            workbook.Position = 0;
            workbook.CopyTo(copy);
            workbook.Position = 0;
            using var document = SpreadsheetDocument.Open(copy, isEditable: false);
            WorkbookPart part = document.WorkbookPart!;
            Spreadsheet.Sheet sheet = part.Workbook!.Sheets!.Elements<Spreadsheet.Sheet>().First();
            Spreadsheet.Worksheet worksheet = ((WorksheetPart)part.GetPartById(sheet.Id!.Value!)).Worksheet!;
            return
            [
                .. worksheet.Descendants<Spreadsheet.Row>().Select(static row => row.Elements<Spreadsheet.Cell>().FirstOrDefault(static cell => cell.CellReference!.Value!.StartsWith('A')) is Spreadsheet.Cell cell
                    ? cell.InlineString?.InnerText ?? cell.CellValue?.Text ?? string.Empty
                    : string.Empty),
            ];
        }

        /// <summary>Saves one customer through the sandbox's web API, as its page does.</summary>
        /// <param name="browser">The signed-in browser.</param>
        /// <param name="customer">The customer, in details shape.</param>
        /// <param name="confirm">The warning the save confirms; null for none.</param>
        /// <returns>The response.</returns>
        private static Task<HttpResponseMessage> SaveCustomerAsync(HttpClient browser, JsonObject customer, string? confirm)
        {
            return PostWebAsync(browser, "customers/save", new JsonObject { ["entities"] = new JsonArray(customer.DeepClone()), ["returnEntities"] = false }, confirm);
        }

        /// <summary>Reads one sandbox customer through the web API, as its page does, with its current stamp.</summary>
        /// <param name="browser">The signed-in browser.</param>
        /// <param name="id">The customer's id.</param>
        /// <returns>The customer, in details shape.</returns>
        private static async Task<JsonObject> ReadCustomerAsync(HttpClient browser, int id)
        {
            using HttpResponseMessage read = await PostWebAsync(browser, "customers/get-by-ids", new JsonObject { ["ids"] = new JsonArray(id) }, confirm: null);
            Assert.True(read.StatusCode == HttpStatusCode.OK, await read.Content.ReadAsStringAsync(Token));
            JsonNode? answer = await read.Content.ReadFromJsonAsync<JsonNode>(Token);
            return answer?["entities"]?[0]?.AsObject() ?? throw new InvalidOperationException($"The read answered no customer: {answer}");
        }

        /// <summary>Posts a JSON body to the sandbox's web API, with the client header and any confirmation.</summary>
        /// <param name="browser">The signed-in browser.</param>
        /// <param name="route">The route after <c>api/web/</c>.</param>
        /// <param name="body">The body.</param>
        /// <param name="confirm">The warning the request confirms, sent as its confirmation header; null for none.</param>
        /// <returns>The response.</returns>
        private static async Task<HttpResponseMessage> PostWebAsync(HttpClient browser, string route, JsonObject body, string? confirm)
        {
            using HttpRequestMessage request = new(HttpMethod.Post, new Uri($"/{Sandbox}/api/web/{route}", UriKind.Relative))
            {
                Content = JsonContent.Create(body),
            };
            _ = request.Headers.TryAddWithoutValidation(TellmaAuthentication.CsrfHeaderName, ClientHeaderValue);
            if (confirm is not null)
            {
                _ = request.Headers.TryAddWithoutValidation(TellmaHeaders.Confirm, confirm);
            }

            return await browser.SendAsync(request, Token);
        }

        /// <summary>A member's own scope of a tenant, as a background job of theirs runs.</summary>
        /// <param name="host">The host.</param>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="userId">The member.</param>
        /// <returns>The scope.</returns>
        private static Task<TenantScope> MemberScopeAsync(AcmeHost host, int tenantId, int userId)
        {
            RequestContextSnapshot member = new(tenantId, PrincipalKind.User, Subject: null, userId, "worker", TraceParent: null);
            return host.Services.GetRequiredService<ITenantScopeFactory>().CreateScopeAsync(member, allowNonActive: false, Token);
        }

        /// <summary>The platform's own scope of a tenant.</summary>
        /// <param name="host">The host.</param>
        /// <param name="tenantId">The tenant.</param>
        /// <returns>The scope.</returns>
        private static Task<TenantScope> SystemScopeAsync(AcmeHost host, int tenantId)
        {
            RequestContextSnapshot system = new(tenantId, PrincipalKind.System, "system", WellKnownIds.SystemUserId, "worker", TraceParent: null);
            return host.Services.GetRequiredService<ITenantScopeFactory>().CreateScopeAsync(system, allowNonActive: false, Token);
        }

        /// <summary>Reads one value.</summary>
        /// <typeparam name="T">The value's type.</typeparam>
        /// <param name="connectionString">The database.</param>
        /// <param name="query">The query.</param>
        /// <returns>The value.</returns>
        private static async Task<T> ScalarAsync<T>(string connectionString, string query)
        {
            return (await SqlServerFixture.ScalarAsync<T>(connectionString, query))!;
        }

        /// <summary>Reads one text column.</summary>
        /// <param name="connectionString">The database.</param>
        /// <param name="query">The query.</param>
        /// <returns>The values, in row order.</returns>
        private static async Task<List<string>> ColumnAsync(string connectionString, string query)
        {
            await using SqlConnection connection = new(connectionString);
            await connection.OpenAsync(Token);
            await using SqlCommand command = connection.CreateCommand();
            command.CommandText = query;
            await using SqlDataReader reader = await command.ExecuteReaderAsync(Token);
            List<string> values = [];
            while (await reader.ReadAsync(Token))
            {
                values.Add(reader.GetString(0));
            }

            return values;
        }

        /// <summary>A connection string that requires encryption, as every connection outside Development does.</summary>
        /// <param name="connectionString">The connection string.</param>
        /// <returns>The encrypted one.</returns>
        private static string Encrypted(string? connectionString)
        {
            return new SqlConnectionStringBuilder(connectionString) { Encrypt = SqlConnectionEncryptOption.Mandatory, TrustServerCertificate = true }.ConnectionString;
        }

        /// <summary>The host of a connection string's server, as an allowed-servers entry names it.</summary>
        /// <param name="connectionString">The connection string.</param>
        /// <returns>The host.</returns>
        private static string Host(string connectionString)
        {
            string server = new SqlConnectionStringBuilder(connectionString).DataSource;
            server = server.StartsWith("tcp:", StringComparison.OrdinalIgnoreCase) ? server[4..] : server;
            return server.Split(',', '\\')[0];
        }

        /// <summary>The class's deployment: one migrated from an empty server, as a fresh checkout's <c>migrate</c> leaves it, and its web host.</summary>
        /// <param name="sql">The shared SQL Server.</param>
        public sealed class Deployment(SqlServerFixture sql) : IAsyncLifetime
        {
            /// <summary>The deployment's migrator.</summary>
            internal AcmeMigrator Acme { get; } = new(sql, "acme_sample");

            /// <summary>The web host over the deployment, started once it is migrated.</summary>
            internal AcmeHost Host { get; private set; } = null!;

            /// <inheritdoc />
            public async ValueTask InitializeAsync()
            {
                _ = await Acme.MigrateAsync();
                Host = await AcmeHost.StartAsync(Acme.Values);
            }

            /// <inheritdoc />
            public async ValueTask DisposeAsync()
            {
                if (Host is not null)
                {
                    await Host.DisposeAsync();
                }
            }
        }
    }
}
