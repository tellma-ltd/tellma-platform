// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Caching;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Access;
using Tellma.Core.Queryex;
using Tellma.Core.Tests.Client;
using Tellma.Core.Users;

namespace Tellma.Core.Tests.Crud.Query
{
    /// <summary>
    ///     The paths a query over a child entity may read, by how the caller holds the child's Read:
    ///     through its owner alone, by a grant of its own, or both, each filtered and not. The cases
    ///     are one table the client's own rule is held to as well: this suite proves that the grants
    ///     of each case compose the access summary the table states and admit exactly the paths it
    ///     lists, and the client's suite proves that the same summary offers the same paths.
    /// </summary>
    public sealed class OwnerPathCasesTests
    {
        private static readonly JsonSerializerOptions TableJson = new(JsonSerializerDefaults.Web);

        /// <summary>Every case of the shared table, by name.</summary>
        public static TheoryData<string> Cases => [.. Load().Cases.Select(static item => item.Name)];

        /// <summary>The test's cancellation token.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        [Theory]
        [MemberData(nameof(Cases))]
        public async Task The_callers_grants_compose_the_summary_and_admit_the_paths_the_shared_table_states(string name)
        {
            CaseTable table = Load();
            PathCase item = table.Cases.Single(candidate => candidate.Name == name);
            await using QueryRig rig = new(static tellma => ClientModel.AddTo(tellma));
            rig.Grant([.. item.Grants.Select(static grant => (grant.Resource, AccessActions.Read, grant.Filter))]);
            await using AsyncServiceScope scope = rig.Scope();
            AccessEvaluator evaluator = scope.ServiceProvider.GetRequiredService<AccessEvaluator>();

            // --- The summary the client reads, for the entities the paths touch ---
            VersionTag tag = new(Guid.NewGuid());
            MeResult me = MeEnvelope.Of(
                MeEnvelope.View(new User { Id = QueryRig.UserId, Name1 = "Ada" }),
                new Dictionary<string, string>(),
                new VersionTagSnapshot(1, new Dictionary<string, VersionTag>(), QueryRig.Now),
                new UserVersionTagSnapshot(1, QueryRig.UserId, tag, tag, QueryRig.Now),
                await evaluator.GetAccessAsync(Token),
                scope.ServiceProvider.GetRequiredService<ISecurableRegistry>(),
                evaluator,
                QueryRig.Now);
            string[] touched = [ClientModel.Currencies, ClientModel.Customers, ClientModel.Contacts];
            Assert.Equal(
                item.Securables.OrderBy(static securable => securable.Resource, StringComparer.Ordinal),
                me.Access.Securables
                    .Where(securable => securable.Action == AccessActions.Read && touched.Contains(securable.Resource))
                    .OrderBy(static securable => securable.Resource, StringComparer.Ordinal));

            // --- The paths the traversal rule admits ---
            Dictionary<string, AccessDecision> decisions = new(StringComparer.OrdinalIgnoreCase);
            foreach (string resource in touched)
            {
                decisions[resource] = await evaluator.EvaluateAsync(resource, AccessActions.Read, Token);
            }

            IQueryTraversalRule rule = scope.ServiceProvider.GetRequiredService<IQueryTraversalRule>();
            QueryexEngine engine = scope.ServiceProvider.GetRequiredService<QueryexEngine>();
            EntityDescriptor root = rig.Schema.FindEntity(table.Root)!;
            IEnumerable<string> admitted = table.Paths.Where(path =>
            {
                DiscoveryResult discovery = engine.DiscoverQuery(
                    new QueryDiscoverySpec { Filter = FilterTree.Leaf(path + " = " + path) },
                    new DiscoveryOptions { Schema = rig.Schema, Root = root });
                Assert.Contains(discovery.Paths, use => string.Join('.', use.Segments) == path);
                return rule.Check(table.Root, discovery, entity => decisions[entity]).Count == 0;
            });
            Assert.Equal(item.Reachable, admitted);
        }

        [Fact]
        public void The_table_keeps_every_way_to_hold_a_child()
        {
            // The file must keep the cases the rule's statement names, whatever else it grows.
            CaseTable table = Load();
            (bool HasOwner, bool HasChild, bool? OwnerFiltered, bool? ChildFiltered)[] held =
            [
                .. table.Cases.Select(static item =>
                {
                    ReadGrant? owner = item.Grants.SingleOrDefault(static grant => grant.Resource == ClientModel.Customers);
                    ReadGrant? child = item.Grants.SingleOrDefault(static grant => grant.Resource == ClientModel.Contacts);
                    return (owner is not null, child is not null, owner is null ? (bool?)null : owner.Filter is not null, child is null ? (bool?)null : child.Filter is not null);
                }),
            ];

            Assert.Equal(ClientModel.Contacts, table.Root);
            foreach (bool filtered in new[] { false, true })
            {
                Assert.Contains((true, false, filtered, null), held);
                Assert.Contains((false, true, null, filtered), held);
                Assert.Contains((true, true, filtered, false), held);
                Assert.Contains((true, true, filtered, true), held);
            }

            // Through the owner alone, a column past the owner's projection reads; with a grant on the child it does not.
            Assert.Contains(table.Cases, static item => item.Reachable.Contains("Customer.CreditLimit") && item.Securables.Any(static securable => securable is { HasFilter: true, HasDirectGrant: false }));
            Assert.Contains(table.Cases, static item => !item.Reachable.Contains("Customer.CreditLimit") && item.Securables.Any(static securable => securable is { Resource: ClientModel.Contacts, HasDirectGrant: true }));
        }

        /// <summary>Reads the shared table copied beside the suite.</summary>
        /// <returns>The table.</returns>
        private static CaseTable Load()
        {
            string path = Path.Combine(AppContext.BaseDirectory, "Crud", "Query", "owner-path-cases.json");
            return JsonSerializer.Deserialize<CaseTable>(File.ReadAllText(path), TableJson)
                ?? throw new InvalidOperationException("The table of owner paths is empty.");
        }

        /// <summary>The shared table.</summary>
        /// <param name="Root">The child entity every path reads from.</param>
        /// <param name="Paths">The paths each case is asked about.</param>
        /// <param name="Cases">The cases.</param>
        private sealed record CaseTable(string Root, IReadOnlyList<string> Paths, IReadOnlyList<PathCase> Cases);

        /// <summary>One case: how the caller holds the entities, and what follows.</summary>
        /// <param name="Name">What the case shows.</param>
        /// <param name="Grants">The caller's Read grants.</param>
        /// <param name="Securables">The access summary's Read entries of the entities the paths touch.</param>
        /// <param name="Reachable">The paths the caller may read, in the table's order.</param>
        private sealed record PathCase(string Name, IReadOnlyList<ReadGrant> Grants, IReadOnlyList<SecurableSummary> Securables, IReadOnlyList<string> Reachable);

        /// <summary>One Read grant of a case's caller.</summary>
        /// <param name="Resource">The resource, or the wildcard.</param>
        /// <param name="Filter">The row filter; null for an unrestricted grant.</param>
        private sealed record ReadGrant(string Resource, string? Filter);
    }
}
