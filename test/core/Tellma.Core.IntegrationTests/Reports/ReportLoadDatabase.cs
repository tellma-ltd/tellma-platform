// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using System.Globalization;
using System.Text;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.IntegrationTests.Access;
using Tellma.Core.IntegrationTests.Data;

namespace Tellma.Core.IntegrationTests.Reports
{
    /// <summary>
    ///     The tenant databases of <see cref="ConnectDatabase" /> with a generated load in the first
    ///     tenant: a forest of nodes six levels deep and a million links on them, the volume the
    ///     reports' performance suite pivots.
    /// </summary>
    /// <remarks>
    ///     <para>
    ///         The forest is <see cref="Trees" /> complete binary trees of <see cref="Depth" /> levels,
    ///         each numbered in heap order: a tree's node at position <c>p</c> has the children
    ///         <c>2p</c> and <c>2p + 1</c>, and the node's id is its tree's offset plus <c>p</c>.
    ///     </para>
    ///     <para>
    ///         The links are numbered 1 to <see cref="Lines" />, and each node holds one run of
    ///         <see cref="LinesPerNode" /> consecutive ids (the last node fewer). A run is longer than
    ///         <c>7 × 5 × 4</c>, so on every node <c>Id % 7</c>, <c>Id % 5</c> and <c>Id % 4</c>
    ///         take every combination of their values, which fixes the pivots' shapes exactly.
    ///     </para>
    /// </remarks>
    /// <param name="sql">The SQL Server the databases are created on.</param>
    public sealed class ReportLoadDatabase(SqlServerFixture sql) : IAsyncLifetime
    {
        /// <summary>The trees of the forest.</summary>
        public const int Trees = 28;

        /// <summary>The levels of each tree.</summary>
        public const int Depth = 6;

        /// <summary>The nodes of one tree: a complete binary tree of <see cref="Depth" /> levels.</summary>
        public const int NodesPerTree = (1 << Depth) - 1;

        /// <summary>The nodes of the forest.</summary>
        public const int Nodes = Trees * NodesPerTree;

        /// <summary>The nodes of the forest that have children.</summary>
        public const int InnerNodes = Trees * ((1 << (Depth - 1)) - 1);

        /// <summary>The links.</summary>
        public const int Lines = 1_000_000;

        /// <summary>The links on each node but the last.</summary>
        public const int LinesPerNode = 567;

        /// <summary>The links' resource.</summary>
        public const string Links = "fixture.Link";

        /// <summary>The nodes' resource.</summary>
        public const string NodeResource = "fixture.Node";

        /// <summary>How long one statement of the generator may take, in seconds.</summary>
        private const int GeneratorTimeout = 600;

        /// <summary>The most rows one <c>VALUES</c> clause may hold.</summary>
        private const int MaxValuesRows = 1000;

        /// <summary>The tenant databases and their composition.</summary>
        public ConnectDatabase Connect { get; } = new(sql);

        /// <inheritdoc />
        public async ValueTask InitializeAsync()
        {
            await Connect.InitializeAsync();

            // --- The generator: the forest, then the links in one set-based statement ---
            await using SqlConnection connection = new(Connect.ConnectionString(ConnectDatabase.TenantA));
            await connection.OpenAsync(TestContext.Current.CancellationToken);
            foreach (string batch in NodeBatches())
            {
                await ExecuteAsync(connection, batch);
            }

            await ExecuteAsync(connection, string.Create(
                CultureInfo.InvariantCulture,
                $"""
                WITH [Digits] AS (SELECT [d] FROM (VALUES (0), (1), (2), (3), (4), (5), (6), (7), (8), (9)) AS [v]([d])),
                [Numbers] AS (
                    SELECT [a].[d] + 10 * [b].[d] + 100 * [c].[d] + 1000 * [e].[d] + 10000 * [f].[d] + 100000 * [g].[d] + 1 AS [Id]
                    FROM [Digits] AS [a] CROSS JOIN [Digits] AS [b] CROSS JOIN [Digits] AS [c]
                    CROSS JOIN [Digits] AS [e] CROSS JOIN [Digits] AS [f] CROSS JOIN [Digits] AS [g])
                INSERT INTO [fixture].[Links] WITH (TABLOCK) ([Id], [NodeId], [OtherNodeId])
                SELECT [Id], ([Id] - 1) / {LinesPerNode} + 1, ([Id] - 1) % {Nodes} + 1 FROM [Numbers] WHERE [Id] <= {Lines};
                UPDATE STATISTICS [fixture].[Links] WITH FULLSCAN;
                UPDATE STATISTICS [fixture].[Nodes] WITH FULLSCAN;
                """));
        }

        /// <inheritdoc />
        public ValueTask DisposeAsync()
        {
            return Connect.DisposeAsync();
        }

        /// <summary>Seeds a caller of the first tenant who may read every node and link.</summary>
        /// <param name="name">The caller's name.</param>
        /// <returns>The caller's subject.</returns>
        public async Task<string> SeedReaderAsync(string name)
        {
            (int userId, string subject) = await Connect.SeedCallerAsync(name);
            int roleId = await Connect.SeedRoleAsync((Links, AccessActions.Read, null), (NodeResource, AccessActions.Read, null));
            await Connect.SeedMembershipAsync(userId, roleId);
            await Connect.BumpPermissionsAsync(userId);
            return subject;
        }

        /// <summary>The forest's insert statements, each within one <c>VALUES</c> clause's rows.</summary>
        /// <returns>The statements.</returns>
        private static IEnumerable<string> NodeBatches()
        {
            List<string> rows = [];
            for (int tree = 0; tree < Trees; tree++)
            {
                for (int position = 1; position <= NodesPerTree; position++)
                {
                    int id = (tree * NodesPerTree) + position;
                    string parent = position == 1 ? "NULL" : ((tree * NodesPerTree) + (position / 2)).ToString(CultureInfo.InvariantCulture);
                    rows.Add(string.Create(CultureInfo.InvariantCulture, $"({id}, 'P{id}', N'Node {id}', '{Path(tree + 1, position)}', {parent})"));
                    if (rows.Count == MaxValuesRows)
                    {
                        yield return DataQueryDatabase.Stamped("[fixture].[Nodes]", "[Id], [Code], [Name], [Node], [ParentId]", [.. rows]);
                        rows.Clear();
                    }
                }
            }

            if (rows.Count > 0)
            {
                yield return DataQueryDatabase.Stamped("[fixture].[Nodes]", "[Id], [Code], [Name], [Node], [ParentId]", [.. rows]);
            }
        }

        /// <summary>A node's hierarchy path: its tree's ordinal, then one step per bit of its heap position below the leading one.</summary>
        /// <param name="tree">The tree's ordinal, from 1.</param>
        /// <param name="position">The node's heap position, from 1.</param>
        /// <returns>The path's text.</returns>
        private static string Path(int tree, int position)
        {
            StringBuilder path = new(string.Create(CultureInfo.InvariantCulture, $"/{tree}/"));
            for (int bit = (int)Math.Log2(position) - 1; bit >= 0; bit--)
            {
                _ = path.Append(((position >> bit) & 1) + 1).Append('/');
            }

            return path.ToString();
        }

        /// <summary>Runs one statement of the generator, which may take longer than a command's default.</summary>
        /// <param name="connection">The open connection.</param>
        /// <param name="statement">The statement.</param>
        /// <returns>A task that completes when it ran.</returns>
        private static async Task ExecuteAsync(SqlConnection connection, string statement)
        {
            await using SqlCommand command = new(statement, connection) { CommandTimeout = GeneratorTimeout };
            _ = await command.ExecuteNonQueryAsync(TestContext.Current.CancellationToken);
        }
    }
}
