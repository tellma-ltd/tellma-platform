// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Caching;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.IntegrationTests.Access;
using Tellma.Core.IntegrationTests.Data;
using Tellma.Core.Queryex;

namespace Tellma.Core.IntegrationTests.Reports
{
    /// <summary>
    ///     The two tenant databases of <see cref="ConnectDatabase" />, served by the real connect
    ///     prologue, runner, evaluator and report engine, each seeded once with its own widgets: five
    ///     in the first tenant and two in the second. The first tenant also holds a tree of nodes and
    ///     the links between them that the pivots read. Each test seeds its own callers, roles and
    ///     reports.
    /// </summary>
    /// <param name="sql">The SQL Server the databases are created on.</param>
    public sealed class ReportRunDatabase(SqlServerFixture sql) : IAsyncLifetime
    {
        /// <summary>The widgets' resource.</summary>
        public const string Widgets = "fixture.Widget";

        /// <summary>The reports' resource.</summary>
        public const string Reports = "core.Report";

        /// <summary>The nodes' resource.</summary>
        public const string Nodes = "fixture.Node";

        /// <summary>The widgets' parts' resource, a child query surface.</summary>
        public const string Parts = "fixture.WidgetPart";

        /// <summary>The parts' notes' resource, a grandchild query surface.</summary>
        public const string PartNotes = "fixture.WidgetPartNote";

        /// <summary>The links' resource.</summary>
        public const string Links = "fixture.Link";

        /// <summary>
        ///     The first tenant's widgets: W1 to W5, of kinds Plain, Fancy, Plain, Fancy and Plain,
        ///     priced 10.5, none, 30, 40 and 0, due on 2026-01-15, 2026-02-20, 2026-03-10, never and
        ///     2026-04-05, and of the optional kinds Plain, none, Fancy, none and Plain. Then its nodes:
        ///     N1 (1) with N11 (2) below it, N111 (3) below N11 and N12 (5) below N1; the roots N2 (4)
        ///     and N3 (6), which no link names. Then eight links, each on one node pointing at another:
        ///     N1 at N2 and at N111, N11 at N111, N111 at N12, N111 and N2, N12 at N1, and N2 at N11.
        ///     Then the widgets' parts: a (11) and b (12) of W1, c (21) of W2, d (31) of W3 and e (41)
        ///     of W4; and the parts' notes: n1 (111) and n2 (112) of a, n3 (211) of c and n4 (311) of d.
        /// </summary>
        private static readonly string[] SeedA =
        [
            DataQueryDatabase.Stamped(
                "[fixture].[Widgets]",
                "[Id], [Code], [Kind], [Name1], [Subject], [Price], [DueOn], [OptionalKind]",
                "(1, 'W1', 'Plain', N'Alpha', N'r1', 10.5, '2026-01-15', 'Plain')",
                "(2, 'W2', 'Fancy', N'Beta', N'r2', NULL, '2026-02-20', NULL)",
                "(3, 'W3', 'Plain', N'Gamma', N'r3', 30, '2026-03-10', 'Fancy')",
                "(4, 'W4', 'Fancy', N'Delta', N'r4', 40, NULL, NULL)",
                "(5, 'W5', 'Plain', N'Epsilon', N'r5', 0, '2026-04-05', 'Plain')"),
            DataQueryDatabase.Stamped(
                "[fixture].[Nodes]",
                "[Id], [Code], [Name], [Node], [ParentId]",
                "(1, 'N1', N'Root', '/1/', NULL)",
                "(2, 'N11', N'Branch', '/1/1/', 1)",
                "(3, 'N111', N'Leaf', '/1/1/1/', 2)",
                "(4, 'N2', N'Other', '/2/', NULL)",
                "(5, 'N12', N'Twig', '/1/2/', 1)",
                "(6, 'N3', N'Unused', '/3/', NULL)"),
            "INSERT INTO [fixture].[Links] ([Id], [NodeId], [OtherNodeId]) VALUES (1, 1, 4), (2, 2, 3), (3, 3, 5), (4, 3, 3), (5, 5, 1), (6, 4, 2), (7, 1, 3), (8, 3, 4);",
            "INSERT INTO [fixture].[WidgetParts] ([Id], [WidgetId], [Ordinal], [Notes]) VALUES (11, 1, 1, N'a'), (12, 1, 2, N'b'), (21, 2, 1, N'c'), (31, 3, 1, N'd'), (41, 4, 1, N'e');",
            "INSERT INTO [fixture].[WidgetPartNotes] ([Id], [WidgetPartId], [Text]) VALUES (111, 11, N'n1'), (112, 11, N'n2'), (211, 21, N'n3'), (311, 31, N'n4');",
        ];

        /// <summary>The second tenant's widgets, under the first tenant's ids: B1 and B2, both Plain, priced 7 and 8.</summary>
        private static readonly string[] SeedB =
        [
            DataQueryDatabase.Stamped(
                "[fixture].[Widgets]",
                "[Id], [Code], [Kind], [Name1], [Subject], [Price], [DueOn], [OptionalKind]",
                "(1, 'B1', 'Plain', N'Bravo', N'b1', 7, '2026-05-01', NULL)",
                "(2, 'B2', 'Plain', N'Charlie', N'b2', 8, '2026-06-01', NULL)"),
        ];

        /// <summary>The two tenant databases and their composition.</summary>
        public ConnectDatabase Connect { get; } = new(sql);

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        /// <inheritdoc />
        public async ValueTask InitializeAsync()
        {
            await Connect.InitializeAsync();
            await Connect.ExecuteAsync(ConnectDatabase.TenantA, SeedA);
            await Connect.ExecuteAsync(ConnectDatabase.TenantB, SeedB);
        }

        /// <inheritdoc />
        public ValueTask DisposeAsync()
        {
            return Connect.DisposeAsync();
        }

        /// <summary>Seeds a caller of the first tenant who is a member of one role holding the permissions.</summary>
        /// <param name="name">The caller's name.</param>
        /// <param name="permissions">The role's permissions: a resource, an action and a filter, null for none.</param>
        /// <returns>The caller's id and subject.</returns>
        public async Task<(int UserId, string Subject)> SeedCallerAsync(string name, params (string Resource, string Action, string? Filter)[] permissions)
        {
            (int userId, string subject) = await Connect.SeedCallerAsync(name);
            if (permissions.Length > 0)
            {
                int roleId = await Connect.SeedRoleAsync(permissions);
                await Connect.SeedMembershipAsync(userId, roleId);
                await Connect.BumpPermissionsAsync(userId);
            }

            return (userId, subject);
        }

        /// <summary>Seeds a caller of the second tenant who is a member of one role holding the permissions.</summary>
        /// <param name="name">The caller's name.</param>
        /// <param name="permissions">The role's permissions: a resource, an action and a filter, null for none.</param>
        /// <returns>The caller's subject.</returns>
        public Task<string> SeedSecondTenantCallerAsync(string name, params (string Resource, string Action, string? Filter)[] permissions)
        {
            return SeedSecondTenantCallerAsync(name, preferredLanguage: null, permissions);
        }

        /// <summary>Seeds a caller of the second tenant, reading in a language, who is a member of one role holding the permissions.</summary>
        /// <param name="name">The caller's name.</param>
        /// <param name="preferredLanguage">The caller's preferred language; null for none.</param>
        /// <param name="permissions">The role's permissions: a resource, an action and a filter, null for none.</param>
        /// <returns>The caller's subject.</returns>
        public async Task<string> SeedSecondTenantCallerAsync(string name, string? preferredLanguage, params (string Resource, string Action, string? Filter)[] permissions)
        {
            int userId = Connect.NextUserId();
            string subject = string.Create(CultureInfo.InvariantCulture, $"sub-{userId}");
            await Connect.SeedUserAsync(ConnectDatabase.TenantB, userId, subject, name);
            if (preferredLanguage is not null)
            {
                await Connect.ExecuteAsync(
                    ConnectDatabase.TenantB,
                    string.Create(CultureInfo.InvariantCulture, $"UPDATE [core].[Users] SET [PreferredLanguage] = N'{preferredLanguage}' WHERE [Id] = {userId};"));
            }

            int roleId = await Connect.SeedRoleAsync(ConnectDatabase.TenantB, permissions);
            await Connect.SeedMembershipAsync(userId, roleId, tenantId: ConnectDatabase.TenantB);
            return subject;
        }

        /// <summary>Sets the second tenant's secondary language, and moves the settings' tag so every instance reloads them.</summary>
        /// <param name="language">The language; null for none.</param>
        /// <returns>A task that completes when the settings are written.</returns>
        public Task SetSecondTenantSecondaryLanguageAsync(string? language)
        {
            string value = language is null ? "NULL" : $"'{language}'";
            return Connect.ExecuteAsync(
                ConnectDatabase.TenantB,
                $"UPDATE [core].[Settings] SET [SecondaryLanguage] = {value}; UPDATE [core].[VersionTags] SET [Tag] = NEWID() WHERE [Name] = N'{VersionTagNames.Settings}';");
        }

        /// <summary>Saves a report of the first tenant as a caller, who then owns it.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="kind">The report's kind.</param>
        /// <param name="document">The definition document.</param>
        /// <param name="root">The report's root.</param>
        /// <returns>The report's id.</returns>
        public async Task<int> SaveAsync(string subject, ReportKind kind, string document, string root = Widgets)
        {
            await using AsyncServiceScope scope = await Connect.ScopeAsync(subject);
            Report report = new()
            {
                Title1 = "Run",
                Root = root,
                Kind = kind,
                DefinitionJson = document,
            };
            EntitiesResult<Report> saved = await scope.ServiceProvider.GetRequiredService<EntityService<Report, int>>()
                .SaveAsync([report], new SaveOptions { ReturnEntities = false }, Token);
            return checked((int)Assert.Single(saved.Ids));
        }

        /// <summary>
        ///     Seeds a standard report, owned by no one and readable by everyone through an Everyone
        ///     grant, under an id and a stamp of the caller's choosing, as a seed writes one.
        /// </summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="id">The report's id.</param>
        /// <param name="kind">The report's kind.</param>
        /// <param name="document">The definition document.</param>
        /// <param name="modifiedAt">The stamp, as SQL text.</param>
        /// <returns>A task that completes when the report is seeded.</returns>
        public Task SeedStandardAsync(int tenantId, int id, ReportKind kind, string document, string modifiedAt = "'2026-12-01T00:00:00+00:00'")
        {
            int system = WellKnownIds.SystemUserId;
            int version = QueryexLanguage.Version;
            string definition = document.Replace("'", "''", StringComparison.Ordinal);
            return Connect.ExecuteAsync(
                tenantId,
                string.Create(
                    CultureInfo.InvariantCulture,
                    $"""
                    INSERT INTO [core].[Reports] ([Id], [Title1], [Root], [Kind], [DefinitionJson], [QueryexVersion], [OwnerId], [IsActive], [CreatedAt], [CreatedById], [ModifiedAt], [ModifiedById])
                    VALUES ({id}, N'Standard {id}', '{Widgets}', '{kind}', N'{definition}', {version}, NULL, 1, {modifiedAt}, {system}, {modifiedAt}, {system});
                    INSERT INTO [core].[ReportShares] ([Id], [ReportId], [UserId], [RoleId], [Access], [SharedById], [SharedAt])
                    VALUES (NEXT VALUE FOR [core].[sq_ReportShares], {id}, NULL, NULL, 'View', {system}, SYSDATETIMEOFFSET());
                    """));
        }

        /// <summary>A fresh report id from the first tenant's sequence, for a report seeded under it in either tenant.</summary>
        /// <returns>The id.</returns>
        public async Task<int> NextReportIdAsync()
        {
            return await Connect.ScalarAsync<int>(ConnectDatabase.TenantA, "SELECT NEXT VALUE FOR [core].[sq_Reports];");
        }

        /// <summary>Runs a report through the reports' <c>run</c> action, as the route does.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="request">The request.</param>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="services">The instance to run on; the fixture's own when null.</param>
        /// <param name="cancellationToken">Cancels the run; the test's when not given.</param>
        /// <returns>The result.</returns>
        public async Task<ReportResult> RunAsync(
            string subject,
            ReportRunRequest request,
            int tenantId = ConnectDatabase.TenantA,
            IServiceProvider? services = null,
            CancellationToken? cancellationToken = null)
        {
            await using AsyncServiceScope scope = await Connect.ScopeAsync(subject, tenantId: tenantId, services: services);
            return await RunAsync(scope, request, cancellationToken);
        }

        /// <summary>Runs a report through the reports' <c>run</c> action in a scope.</summary>
        /// <param name="scope">The scope.</param>
        /// <param name="request">The request.</param>
        /// <param name="cancellationToken">Cancels the run; the test's when not given.</param>
        /// <returns>The result.</returns>
        public static async Task<ReportResult> RunAsync(AsyncServiceScope scope, ReportRunRequest request, CancellationToken? cancellationToken = null)
        {
            ApiActionDescriptor action = scope.ServiceProvider.GetRequiredService<IStackRegistry>().Find(Reports)!.Actions
                .OfType<ApiActionDescriptor>()
                .Single(static candidate => candidate.Name == "run");
            object? result = await scope.ServiceProvider.GetRequiredService<IApiActionInvoker>().InvokeAsync(action, request, cancellationToken ?? Token);
            return Assert.IsType<ReportResult>(result);
        }
    }
}
