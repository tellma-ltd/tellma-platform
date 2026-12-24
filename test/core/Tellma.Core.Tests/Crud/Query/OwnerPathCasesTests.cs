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
using Tellma.Core.Composition;
using Tellma.Core.Crud.Query;
using Tellma.Core.Queryex;
using Tellma.Core.Tests.Client;
using Tellma.Core.Users;

namespace Tellma.Core.Tests.Crud.Query
{
    /// <summary>
    ///     The paths a query over a child entity may read, by how the caller holds the child's Read:
    ///     through its owner alone, by a grant of its own, or both, each filtered and not, and the
    ///     same along a chain of two owners, with or without a grant at each level. The cases
    ///     are one table the client's own rule is held to as well: this suite proves that the grants
    ///     of each case compose the access summary the table states and admit exactly the paths it
    ///     lists, and the client's suite proves that the same summary offers the same paths.
    /// </summary>
    public sealed class OwnerPathCasesTests
    {
        private static readonly JsonSerializerOptions TableJson = new(JsonSerializerDefaults.Web);

        /// <summary>Every case of the shared table, by name.</summary>
        public static TheoryData<string> Cases => [.. Load().Cases.Select(static item => item.Name)];

        /// <summary>Every case of the shared table's chain of owners, by name.</summary>
        public static TheoryData<string> ChainCases => [.. Load().Chain.Cases.Select(static item => item.Name)];

        /// <summary>The test's cancellation token.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        [Theory]
        [MemberData(nameof(Cases))]
        public async Task The_callers_grants_compose_the_summary_and_admit_the_paths_the_shared_table_states(string name)
        {
            CaseTable table = Load();
            await using QueryRig rig = new(static tellma => ClientModel.AddTo(tellma));
            await CheckAsync(rig, table.Root, table.Paths, table.Cases.Single(candidate => candidate.Name == name), [ClientModel.Currencies, ClientModel.Customers, ClientModel.Contacts]);
        }

        [Theory]
        [MemberData(nameof(ChainCases))]
        public async Task The_callers_grants_along_a_chain_of_owners_compose_the_summary_and_admit_the_paths_the_shared_table_states(string name)
        {
            ChainTable chain = Load().Chain;
            await using QueryRig rig = new(ComposeChain);
            await CheckAsync(rig, chain.Root, chain.Paths, chain.Cases.Single(candidate => candidate.Name == name), [.. chain.Entities.Select(static entity => entity.Name)]);
        }

        [Fact]
        public async Task The_chain_the_table_describes_is_the_models()
        {
            // The client's suite builds its entities from the table, so the table must say what the model says.
            await using QueryRig rig = new(ComposeChain);
            await using AsyncServiceScope scope = rig.Scope();
            QuerySurfaces surfaces = scope.ServiceProvider.GetRequiredService<QuerySurfaces>();
            Assert.All(Load().Chain.Entities, entity =>
            {
                TraversalFacts facts = surfaces.Facts(entity.Name)!;
                Assert.Equal(entity.Projection.Order(StringComparer.Ordinal), facts.RelatedSelect.Order(StringComparer.Ordinal));
                Assert.Equal(entity.Owner, facts.OwnerNavigation);
                EntityDescriptor described = rig.Schema.FindEntity(entity.Name)!;
                Assert.All(entity.Columns, column => Assert.NotNull(SchemaLookup.Property(described, column)));
                Assert.All(entity.References, reference => Assert.Equal(reference.Value, SchemaLookup.Navigation(described, reference.Key)?.Target.Name));
            });
        }

        /// <summary>Checks one case: the summary its grants compose, and the paths the traversal rule admits.</summary>
        /// <param name="rig">The rig, over the case's model.</param>
        /// <param name="rootName">The entity every path reads from.</param>
        /// <param name="paths">The paths the case is asked about.</param>
        /// <param name="item">The case.</param>
        /// <param name="touched">The entities the paths touch.</param>
        /// <returns>A task.</returns>
        private static async Task CheckAsync(QueryRig rig, string rootName, IReadOnlyList<string> paths, PathCase item, string[] touched)
        {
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
            EntityDescriptor root = rig.Schema.FindEntity(rootName)!;
            IEnumerable<string> admitted = paths.Where(path =>
            {
                DiscoveryResult discovery = engine.DiscoverQuery(
                    new QueryDiscoverySpec { Filter = FilterTree.Leaf(path + " = " + path) },
                    new DiscoveryOptions { Schema = rig.Schema, Root = root });
                Assert.Contains(discovery.Paths, use => string.Join('.', use.Segments) == path);
                return rule.Check(rootName, discovery, entity => decisions[entity]).Count == 0;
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

        [Fact]
        public void The_table_keeps_every_way_to_hold_a_chain_of_owners()
        {
            // A grant at each level or none, filtered and not: every combination but no grant at all.
            ChainTable chain = Load().Chain;
            string[] levels = [StackModel.Gadgets, StackModel.Parts, StackModel.Notes];
            HashSet<string> held =
            [
                .. chain.Cases.Select(item => string.Join('+', levels.Where(level => item.Grants.Any(grant => grant.Resource == level)))
                    + (item.Grants.All(static grant => grant.Filter is not null) ? " filtered" : " unfiltered")),
            ];

            Assert.Equal(StackModel.Notes, chain.Root);
            foreach (string[] combination in Enumerable.Range(1, 7).Select(bits => levels.Where((_, index) => (bits & (1 << index)) != 0).ToArray()))
            {
                Assert.Contains(string.Join('+', combination) + " filtered", held);
                Assert.Contains(string.Join('+', combination) + " unfiltered", held);
            }

            // The top owner's column past its projection reads through two owners, and stops at a grant on the child between.
            Assert.Contains(chain.Cases, static item => item.Reachable.Contains("GadgetPart.Gadget.CreatedAt") && item.Securables.Count(static securable => securable is { HasFilter: true, HasDirectGrant: false }) == 2);
            Assert.Contains(chain.Cases, static item => item.Reachable.Contains("GadgetPart.Name") && !item.Reachable.Contains("GadgetPart.Gadget.CreatedAt") && item.Grants.Count == 2);
        }

        /// <summary>Composes the model of the chain: a gadget, its part and the part's note.</summary>
        /// <param name="tellma">The composition's builder.</param>
        private static void ComposeChain(TellmaBuilder tellma)
        {
            _ = tellma.AddFeature(StackModel.Feature<GadgetService<SmGadget>>(static contribution => contribution.Entity<SmGizmo>()));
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
        /// <param name="Chain">The cases of a child whose owner is a child itself.</param>
        private sealed record CaseTable(string Root, IReadOnlyList<string> Paths, IReadOnlyList<PathCase> Cases, ChainTable Chain);

        /// <summary>The shared table's chain of owners.</summary>
        /// <param name="Root">The last child of the chain, which every path reads from.</param>
        /// <param name="Entities">The entities the paths touch, as far as the rule reads them.</param>
        /// <param name="Paths">The paths each case is asked about.</param>
        /// <param name="Cases">The cases.</param>
        private sealed record ChainTable(string Root, IReadOnlyList<ChainEntity> Entities, IReadOnlyList<string> Paths, IReadOnlyList<PathCase> Cases);

        /// <summary>One entity of the chain, from which the client's suite builds its own.</summary>
        /// <param name="Name">The entity's name.</param>
        /// <param name="Columns">The columns the paths read.</param>
        /// <param name="References">The targets of its navigations, by the navigation's name.</param>
        /// <param name="Owner">The navigation to its owner; null for an entity that is no child.</param>
        /// <param name="Projection">Its related projection.</param>
        private sealed record ChainEntity(string Name, IReadOnlyList<string> Columns, IReadOnlyDictionary<string, string> References, string? Owner, IReadOnlyList<string> Projection);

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
