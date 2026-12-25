// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.IntegrationTests.Access;
using Tellma.Core.IntegrationTests.Jobs;

namespace Tellma.Core.IntegrationTests.Assignments
{
    /// <summary>
    ///     The tenant databases of <see cref="ConnectDatabase" />, with read-committed snapshot on as
    ///     provisioning creates them, served by an instance whose client events are recorded once their
    ///     batches commit and whose summary lists and trail hold a few rows, so a test reaches the caps
    ///     with few rows. Each test seeds its own members, roles, nodes and assignments under fresh ids,
    ///     so the tests of a class never see each other's rows.
    /// </summary>
    /// <param name="sql">The SQL Server the databases are created on.</param>
    public sealed class AssignmentReadsDatabase(SqlServerFixture sql) : IAsyncLifetime
    {
        /// <summary>How many rows each of the summary's lists holds on the instance.</summary>
        public const int LatestCount = 3;

        /// <summary>How many rows a trail holds on the instance.</summary>
        public const int TrailRowCount = 2;

        /// <summary>The assignable nodes' resource.</summary>
        public const string NodeResource = "fixture.Node";

        /// <summary>The next node id a test seeds, far above the ids other fixtures use.</summary>
        private int _nextNodeId = 50_000;

        /// <summary>The next target id a test assigns without a node, far above the node ids.</summary>
        private long _nextTargetId = 1_000_000;

        /// <summary>The instance that serves the tests; null until initialised.</summary>
        private ServiceProvider? _instance;

        /// <summary>The tenant databases and their composition.</summary>
        public ConnectDatabase Connect { get; } = new(sql);

        /// <summary>The instance with the recorded client events and the small lists.</summary>
        public IServiceProvider Instance => _instance ?? throw new InvalidOperationException("The databases are not created yet.");

        /// <summary>The client events committed batches published.</summary>
        public CommittedEvents Events { get; } = new();

        /// <summary>The cancellation token of the running test.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        /// <inheritdoc />
        public async ValueTask InitializeAsync()
        {
            await Connect.InitializeAsync();
            _instance = Connect.CreateInstance(configure: services =>
            {
                _ = services.Replace(ServiceDescriptor.Scoped(Events.PublisherFor));
                _ = services.PostConfigure<AssignmentsOptions>(static options =>
                {
                    options.SummaryLatestCount = LatestCount;
                    options.TrailRowCount = TrailRowCount;
                });
            });
        }

        /// <inheritdoc />
        public async ValueTask DisposeAsync()
        {
            if (_instance is not null)
            {
                await _instance.DisposeAsync();
            }

            await Connect.DisposeAsync();
        }

        /// <summary>Seeds a member of the first tenant, with a stamp row and the users' read.</summary>
        /// <param name="name">The member's name.</param>
        /// <returns>The member's id and subject.</returns>
        public Task<(int UserId, string Subject)> SeedMemberAsync(string name)
        {
            return Connect.SeedCallerAsync(name);
        }

        /// <summary>Grants a member one role holding the permissions.</summary>
        /// <param name="userId">The member.</param>
        /// <param name="permissions">The role's permissions: a resource, an action and a filter, null for none.</param>
        /// <returns>A task that completes when the member holds the role.</returns>
        public async Task GrantAsync(int userId, params (string Resource, string Action, string? Filter)[] permissions)
        {
            int roleId = await Connect.SeedRoleAsync(permissions);
            await Connect.SeedMembershipAsync(userId, roleId);
            await Connect.BumpPermissionsAsync(userId);
        }

        /// <summary>A request scope of the first tenant on the instance, for a member.</summary>
        /// <param name="subject">The member's subject.</param>
        /// <param name="state">The state the request sees the tenant in.</param>
        /// <param name="background">Whether the request stamps no activity.</param>
        /// <returns>The scope.</returns>
        public Task<AsyncServiceScope> ScopeAsync(string subject, TenantState state = TenantState.Active, bool background = false)
        {
            return Connect.ScopeAsync(subject, state: state, background: background, services: Instance);
        }

        /// <summary>Invokes one of the assignments' stack actions as a member, through the action invoker.</summary>
        /// <typeparam name="T">What the action answers.</typeparam>
        /// <param name="subject">The member's subject.</param>
        /// <param name="action">The action's name.</param>
        /// <param name="state">The state the request sees the tenant in.</param>
        /// <returns>The answer.</returns>
        public async Task<T> InvokeAsync<T>(string subject, string action, TenantState state = TenantState.Active)
        {
            await using AsyncServiceScope scope = await ScopeAsync(subject, state);
            return await InvokeAsync<T>(scope, action);
        }

        /// <summary>Invokes one of the assignments' stack actions in a scope, through the action invoker.</summary>
        /// <typeparam name="T">What the action answers.</typeparam>
        /// <param name="scope">The scope.</param>
        /// <param name="action">The action's name.</param>
        /// <returns>The answer.</returns>
        public static async Task<T> InvokeAsync<T>(AsyncServiceScope scope, string action)
        {
            ApiActionDescriptor descriptor = scope.ServiceProvider.GetRequiredService<IStackRegistry>().Find(CoreResources.Assignment)!.Actions
                .OfType<ApiActionDescriptor>()
                .Single(candidate => candidate.Name == action);
            return (T)(await scope.ServiceProvider.GetRequiredService<IApiActionInvoker>().InvokeAsync(descriptor, null, Token))!;
        }

        /// <summary>Seeds nodes of the first tenant under fresh ids, each a root.</summary>
        /// <param name="count">How many nodes.</param>
        /// <returns>The nodes' ids, in order.</returns>
        public async Task<int[]> SeedNodesAsync(int count)
        {
            int[] ids = [.. Enumerable.Range(0, count).Select(_ => Interlocked.Increment(ref _nextNodeId))];
            await Connect.ExecuteAsync(
                ConnectDatabase.TenantA,
                Data.DataQueryDatabase.Stamped(
                    "fixture.Nodes",
                    "[Id], [Code], [Name], [Node], [ParentId]",
                    [.. ids.Select(static id => Invariant($"({id}, 'A{id}', N'Node {id}', '/{id}/', NULL)"))]));
            return ids;
        }

        /// <summary>A fresh target id no node holds, for an assignment no test reads by its target.</summary>
        /// <returns>The id.</returns>
        public long NextTargetId()
        {
            return Interlocked.Increment(ref _nextTargetId);
        }

        /// <summary>Inserts one assignment directly, assigned some seconds ago, closed a second later when it is not open.</summary>
        /// <param name="assigneeId">The assignee.</param>
        /// <param name="assignedById">The assigner; null for the system.</param>
        /// <param name="secondsAgo">How long ago the row was assigned.</param>
        /// <param name="state">The state.</param>
        /// <param name="targetId">The target; a fresh one when null.</param>
        /// <param name="resource">The target's resource.</param>
        /// <param name="comment">The comment; null for none.</param>
        /// <param name="captionJson">The caption; null for none.</param>
        /// <param name="closedById">Who closed a row that is not open.</param>
        /// <returns>The row's id.</returns>
        public Task<int> InsertAsync(
            int assigneeId,
            int? assignedById,
            int secondsAgo,
            AssignmentState state = AssignmentState.Open,
            long? targetId = null,
            string resource = NodeResource,
            string? comment = null,
            string? captionJson = null,
            int? closedById = null)
        {
            string closedAt = state == AssignmentState.Open ? "NULL" : Invariant($"DATEADD(second, -{secondsAgo - 1}, @now)");
            return Connect.ScalarAsync<int>(
                ConnectDatabase.TenantA,
                Invariant($"""
                    DECLARE @now datetimeoffset(3) = SYSUTCDATETIME(), @id int = CAST(NEXT VALUE FOR [core].[sq_Assignments] AS int);
                    INSERT INTO [core].[Assignments] ([Id], [Resource], [TargetId], [State], [AssigneeId], [AssignedById], [AssignedAt], [IsReturn], [Comment], [CaptionJson], [ClosedAt], [ClosedById])
                    VALUES (@id, '{resource}', {targetId ?? NextTargetId()}, '{state}', {assigneeId}, {Sql(assignedById)}, DATEADD(second, -{secondsAgo}, @now), 0, {Text(comment)}, {Text(captionJson)}, {closedAt}, {Sql(closedById)});
                    SELECT @id;
                    """));
        }

        /// <summary>
        ///     Inserts many rows directly in one set-based statement, each of a fresh target and assigned
        ///     a second apart, their ids a range the sequence hands out.
        /// </summary>
        /// <param name="count">How many rows.</param>
        /// <param name="assigneeId">Each row's assignee.</param>
        /// <param name="assignedById">Each row's assigner; null for the system.</param>
        /// <param name="state">Each row's state; a row that is not open closed by its assignee.</param>
        /// <returns>A task that completes when the rows are inserted.</returns>
        public Task InsertManyAsync(int count, int assigneeId, int? assignedById, AssignmentState state = AssignmentState.Open)
        {
            // Fresh targets one after another, so the open rows never share a target.
            long firstTarget = Interlocked.Add(ref _nextTargetId, count) - count + 1;
            string closedAt = state == AssignmentState.Open ? "NULL" : "DATEADD(second, -[n].[N], @now)";
            string closedBy = state == AssignmentState.Open ? "NULL" : Sql(assigneeId);
            return Connect.ExecuteAsync(
                ConnectDatabase.TenantA,
                Invariant($"""
                    DECLARE @now datetimeoffset(3) = SYSUTCDATETIME(), @range sql_variant;
                    EXEC [sys].[sp_sequence_get_range] @sequence_name = N'[core].[sq_Assignments]', @range_size = {count}, @range_first_value = @range OUTPUT;
                    DECLARE @first int = CAST(CAST(@range AS bigint) AS int);
                    INSERT INTO [core].[Assignments] ([Id], [Resource], [TargetId], [State], [AssigneeId], [AssignedById], [AssignedAt], [IsReturn], [ClosedAt], [ClosedById])
                    SELECT @first + [n].[N] - 1, '{NodeResource}', {firstTarget} + [n].[N] - 1, '{state}', {assigneeId}, {Sql(assignedById)}, DATEADD(second, -[n].[N] - 1, @now), 0, {closedAt}, {closedBy}
                    FROM (SELECT TOP ({count}) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS [N] FROM sys.all_columns AS [a] CROSS JOIN sys.all_columns AS [b]) AS [n];
                    """));
        }

        /// <summary>Sets a member's seen stamp some seconds ago, or clears it.</summary>
        /// <param name="userId">The member.</param>
        /// <param name="secondsAgo">How long ago the member last opened the tray; null for never.</param>
        /// <returns>A task that completes when the stamp is set.</returns>
        public Task SetSeenAsync(int userId, int? secondsAgo)
        {
            string value = secondsAgo is int seconds ? Invariant($"DATEADD(second, -{seconds}, SYSUTCDATETIME())") : "NULL";
            return Connect.ExecuteAsync(ConnectDatabase.TenantA, Invariant($"UPDATE [core].[UserStamps] SET [AssignmentsSeenAt] = {value} WHERE [UserId] = {userId};"));
        }

        /// <summary>A member's seen stamp as stored.</summary>
        /// <param name="userId">The member.</param>
        /// <returns>The stamp; null when never.</returns>
        public Task<DateTimeOffset?> SeenAtAsync(int userId)
        {
            return Connect.ScalarAsync<DateTimeOffset?>(ConnectDatabase.TenantA, Invariant($"SELECT [AssignmentsSeenAt] FROM [core].[UserStamps] WHERE [UserId] = {userId};"));
        }

        /// <summary>The database's clock, at the precision the rows are stamped with.</summary>
        /// <returns>The time.</returns>
        public Task<DateTimeOffset> ClockAsync()
        {
            return Connect.ScalarAsync<DateTimeOffset>(ConnectDatabase.TenantA, "SELECT CAST(SYSUTCDATETIME() AS datetimeoffset(3));");
        }

        /// <summary>A nullable id as SQL.</summary>
        /// <param name="value">The id.</param>
        /// <returns>The literal.</returns>
        private static string Sql(int? value)
        {
            return value?.ToString(CultureInfo.InvariantCulture) ?? "NULL";
        }

        /// <summary>A nullable text as a SQL literal.</summary>
        /// <param name="value">The text.</param>
        /// <returns>The literal.</returns>
        private static string Text(string? value)
        {
            return value is null ? "NULL" : "N'" + value.Replace("'", "''", StringComparison.Ordinal) + "'";
        }

        /// <summary>Formats text in the invariant culture.</summary>
        /// <param name="text">The text.</param>
        /// <returns>The formatted text.</returns>
        private static string Invariant(FormattableString text)
        {
            return text.ToString(CultureInfo.InvariantCulture);
        }
    }
}
