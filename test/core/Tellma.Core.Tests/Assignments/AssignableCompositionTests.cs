// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Assignments;
using Tellma.Core.Composition;
using Tellma.Core.Crud;
using Tellma.Core.Queryex;
using Tellma.Core.Tests.Infrastructure;

namespace Tellma.Core.Tests.Assignments
{
    /// <summary>
    ///     The realiser of <see cref="AssignableAttribute" />: the <c>assignable</c> capability, the
    ///     trail extra and the delete effect on every assignable stack and on no other, the scoped
    ///     writer, the options' defaults, and the <c>assignments</c> check, which refuses an assignable
    ///     entity whose key no target id holds or whose stack cannot be opened.
    /// </summary>
    public sealed class AssignableCompositionTests : IAsyncDisposable
    {
        /// <summary>The check's name.</summary>
        private const string Check = "assignments";

        /// <summary>The hand-built GUID-keyed entity's class, as the check's messages name it.</summary>
        private const string Token = "Tellma.Core.Tests.Assignments.AssignableCompositionTests.TokenRow";

        /// <summary>The assignment model's composition.</summary>
        private readonly ServiceProvider _provider = TestComposition.Compose(AssignmentTestModel.Compose).BuildServiceProvider(validateScopes: true);

        /// <inheritdoc />
        public ValueTask DisposeAsync()
        {
            return _provider.DisposeAsync();
        }

        // --- The capability and the components ---

        [Fact]
        public void An_assignable_stack_gains_the_capability_and_no_other_stack_does()
        {
            IStackRegistry stacks = _provider.GetRequiredService<IStackRegistry>();

            Assert.Contains("assignable", stacks.Find(AssignmentTestModel.TaskResource)!.Capabilities);
            Assert.Contains("assignable", stacks.Find(AssignmentTestModel.TicketResource)!.Capabilities);
            Assert.DoesNotContain("assignable", stacks.Find(AssignmentTestModel.NoteResource)!.Capabilities);
            Assert.DoesNotContain(stacks.Stacks, static stack => stack.Feature == CoreFeature.FeatureName && stack.Capabilities.Contains("assignable"));
        }

        [Fact]
        public void An_assignable_stack_runs_the_trail_contributor_and_the_delete_effect_last_attached_by_core()
        {
            Assert.Equal(
                [
                    $"DetailsContributor {typeof(AssignmentTrailContributor<AsTask>)} {CoreFeature.FeatureName}",
                    $"PersistEffect {typeof(AssignableDeleteEffect<AsTask>)} {CoreFeature.FeatureName}",
                ],
                Components<AsTask>());

            // --- The container resolves both ---
            using IServiceScope scope = _provider.CreateScope();
            Assert.IsType<AssignableDeleteEffect<AsTask>>(Assert.Single(scope.ServiceProvider.GetServices<IPersistEffect<AsTask>>()));
            Assert.IsType<AssignmentTrailContributor<AsTask>>(Assert.Single(scope.ServiceProvider.GetServices<IDetailsContributor<AsTask>>()));
        }

        [Fact]
        public void An_assignable_stack_serves_the_trail_extra_and_no_other_stack_does()
        {
            IStackRegistry stacks = _provider.GetRequiredService<IStackRegistry>();

            Assert.Contains(AssignmentTrail.ExtraName, stacks.Find(AssignmentTestModel.TaskResource)!.Extras);
            Assert.Contains(AssignmentTrail.ExtraName, stacks.Find(AssignmentTestModel.TicketResource)!.Extras);
            Assert.DoesNotContain(AssignmentTrail.ExtraName, stacks.Find(AssignmentTestModel.NoteResource)!.Extras);
        }

        [Fact]
        public void A_stack_that_is_not_assignable_runs_no_trail_contributor_and_no_delete_effect()
        {
            Assert.Empty(Components<AsNote>());

            using IServiceScope scope = _provider.CreateScope();
            Assert.Empty(scope.ServiceProvider.GetServices<IPersistEffect<AsNote>>());
            Assert.Empty(scope.ServiceProvider.GetServices<IDetailsContributor<AsNote>>());
        }

        [Fact]
        public void The_assignments_stack_is_cores_read_only_stack_scoped_to_each_users_own_rows()
        {
            IStackRegistry stacks = _provider.GetRequiredService<IStackRegistry>();
            StackDescriptor stack = stacks.Find(CoreResources.Assignment)!;

            Assert.Equal(
                (CoreFeature.FeatureName, typeof(AssignmentService), StackOperations.Query | StackOperations.Details, McpExposure.ReadOnly),
                (stack.Feature, stack.ServiceType, stack.Operations, stack.Mcp));
            Assert.Equal(
                [(AssignmentService.SummaryAction, true), (AssignmentService.SeenAction, true)],
                stack.Actions.OfType<ApiActionDescriptor>().Select(static action => (action.Name, action.Securable is null)));

            // --- The self-scope: every member reads the rows assigned to them and by them ---
            AccessCriterion criterion = Assert.Single(Assert.Single(_provider.GetServices<IAccessCriteriaProvider>(), static provider => provider.Resource == CoreResources.Assignment).Criteria);
            Assert.Equal((AccessActions.Read, "AssigneeId = me() or AssignedById = me()", "self"), (criterion.Action, Assert.IsType<FilterTree.LeafNode>(criterion.Filter).Text, criterion.Reason));
        }

        [Fact]
        public void The_assignments_stack_service_is_resolved_per_scope_with_its_collaborators()
        {
            using IServiceScope first = _provider.CreateScope();
            using IServiceScope second = _provider.CreateScope();

            AssignmentServiceDependencies dependencies = first.ServiceProvider.GetRequiredService<AssignmentServiceDependencies>();

            Assert.Same(dependencies, first.ServiceProvider.GetRequiredService<AssignmentServiceDependencies>());
            Assert.NotSame(dependencies, second.ServiceProvider.GetRequiredService<AssignmentServiceDependencies>());
        }

        [Theory]
        [InlineData(0, 3, false)]
        [InlineData(3, 3, false)]
        [InlineData(4, 3, true)]
        public void The_trail_holds_the_cap_and_tells_whether_the_read_found_more(int read, int cap, bool hasMore)
        {
            Assignment[] rows = [.. Enumerable.Range(1, read).Select(static id => new Assignment { Id = id })];
            RelatedEntities related = new();

            AssignmentTrail trail = AssignmentTrailContributor<AsTask>.Trail(rows, related, cap);

            Assert.Equal(Enumerable.Range(1, Math.Min(read, cap)), trail.Rows.Select(static row => row.Id));
            Assert.Equal(hasMore, trail.HasMore);
            Assert.Empty(trail.Related.Sets);
        }

        [Fact]
        public void A_trimmed_trail_drops_the_users_only_the_row_beyond_its_length_names_and_keeps_each_sets_type()
        {
            Assignment[] rows =
            [
                new() { Id = 3, AssigneeId = 10, AssignedById = 11 },
                new() { Id = 2, AssigneeId = 12, ClosedById = 10 },
                new() { Id = 1, AssigneeId = 13, AssignedById = 11, ClosedById = 13 },
            ];
            RelatedEntities related = new();
            related.Add("core.User", [new User { Id = 10 }, new User { Id = 11 }, new User { Id = 12 }, new User { Id = 13 }], new HashSet<string> { "Id", "Name1" });

            AssignmentTrail trimmed = AssignmentTrailContributor<AsTask>.Trail(rows, related, cap: 2);
            AssignmentTrail whole = AssignmentTrailContributor<AsTask>.Trail(rows, related, cap: 3);

            RelatedEntitySet users = Assert.Single(trimmed.Related.Sets, static set => set.Key == "core.User").Value;
            Assert.Equal([10, 11, 12], users.Entities.Cast<User>().Select(static user => user.Id));
            Assert.Equal((typeof(User), true), (users.EntityType, users.Projection.SetEquals(["Id", "Name1"])));
            Assert.Same(related, whole.Related);
        }

        [Fact]
        public void The_writer_is_a_scoped_service()
        {
            using IServiceScope first = _provider.CreateScope();
            using IServiceScope second = _provider.CreateScope();

            IAssignments assignments = first.ServiceProvider.GetRequiredService<IAssignments>();

            Assert.Same(assignments, first.ServiceProvider.GetRequiredService<IAssignments>());
            Assert.NotSame(assignments, second.ServiceProvider.GetRequiredService<IAssignments>());
        }

        [Fact]
        public void The_options_default_to_the_documented_limits()
        {
            AssignmentsOptions options = _provider.GetRequiredService<IOptions<AssignmentsOptions>>().Value;

            Assert.Equal(
                (10_000, 1024, 4000, 100, 10, 200),
                (options.MaxRequestsPerCall, options.MaxCommentChars, options.MaxCaptionChars, options.SummaryCountCap, options.SummaryLatestCount, options.TrailRowCount));
        }

        [Fact]
        public async Task An_option_out_of_its_range_fails_startup()
        {
            IReadOnlyList<CompositionProblem> problems = await TestComposition.CheckAsync(
                static _ => { },
                configuration: TestComposition.Configuration(TestComposition.Sound(("Tellma:Assignments:MaxCaptionChars", "4001"))));

            Assert.Contains(problems, static problem => problem.Problem.Contains("MaxCaptionChars", StringComparison.Ordinal));
        }

        // --- The check ---

        [Fact]
        public async Task The_core_composition_passes()
        {
            Assert.Empty((await TestComposition.CheckAsync(static _ => { })).From(Check));
        }

        [Fact]
        public async Task Assignable_stacks_keyed_by_an_int_or_a_long_pass()
        {
            Assert.Empty((await TestComposition.CheckAsync(AssignmentTestModel.Compose)).From(Check));
        }

        [Fact]
        public async Task An_assignable_entity_keyed_by_a_guid_is_refused()
        {
            // No entity class holds a GUID key, so the model is built by hand around the composed stacks.
            ServiceCollection services = new();
            _ = services.AddSingleton<IEntityMetadataProvider>(new HandBuiltMetadata([HandBuiltMetadata.Entity(typeof(TokenRow), "asg.Token", typeof(Guid))]));
            _ = services.AddSingleton(_provider.GetRequiredService<IStackRegistry>());
            await using ServiceProvider provider = services.BuildServiceProvider();

            IReadOnlyList<CompositionProblem> problems = await new AssignmentsCheck().CheckAsync(provider, TestContext.Current.CancellationToken);

            Assert.Equal(
                [
                    $"The assignable entity {Token} (asg.Token) is keyed by Guid; an assignment's target id is a bigint, which holds an int or a long key only.",
                    $"The assignable entity {Token} (asg.Token) has no stack, so no assignment of its rows could link to them.",
                ],
                problems.Select(static problem => problem.Problem));
            Assert.All(problems, static problem => Assert.Equal(Check, problem.Source));
        }

        [Fact]
        public async Task An_assignable_stack_without_details_is_refused()
        {
            IReadOnlyList<CompositionProblem> problems = await TestComposition.CheckAsync(static tellma => AssignmentTestModel.Compose(tellma, static contribution => contribution.Entity<AsMemo>()));

            CompositionProblem problem = Assert.Single(problems.From(Check));
            Assert.StartsWith(
                "The assignable entity Tellma.Core.Tests.Assignments.AsMemo (asg.AsMemo) has a stack with the operations Query, without both Query and Details",
                problem.Problem,
                StringComparison.Ordinal);
        }

        [Fact]
        public async Task An_assignable_entity_with_no_stack_is_refused()
        {
            IReadOnlyList<CompositionProblem> problems = await TestComposition.CheckAsync(static tellma => AssignmentTestModel.Compose(tellma, static contribution => contribution.Model<AsDraftModel>()));

            CompositionProblem problem = Assert.Single(problems.From(Check));
            Assert.Equal(
                "The assignable entity Tellma.Core.Tests.Assignments.AsDraft (asg.AsDraft) has no stack, so no assignment of its rows could link to them.",
                problem.Problem);
        }

        /// <summary>A stack's components, each as its kind, class and attaching feature, in order.</summary>
        /// <typeparam name="TLeaf">The stack's leaf.</typeparam>
        /// <returns>The lines.</returns>
        private string[] Components<TLeaf>()
        {
            ComposedStack stack = _provider.GetRequiredService<StackComposition>().Stacks.Single(static stack => stack.Leaf == typeof(TLeaf));
            return [.. stack.Components.Select(static component => $"{component.Kind} {component.ComponentType} {component.Owner.Name}")];
        }

        /// <summary>The class of the hand-built GUID-keyed entity.</summary>
        [Assignable]
        private sealed class TokenRow;

        /// <summary>Entity metadata built by hand, for shapes no composed model holds.</summary>
        /// <param name="all">The entities.</param>
        private sealed class HandBuiltMetadata(IReadOnlyList<EntityMetadata> all) : IEntityMetadataProvider
        {
            /// <inheritdoc />
            public IReadOnlyList<EntityMetadata> All => all;

            /// <inheritdoc />
            public string StorageFingerprint => "fingerprint";

            /// <inheritdoc />
            public EntityMetadata Get(Type entityType)
            {
                return all.Single(entity => entity.ClrType == entityType);
            }

            /// <summary>The metadata of a top-level entity with nothing but its key.</summary>
            /// <param name="clrType">The entity's class.</param>
            /// <param name="name">The entity's name.</param>
            /// <param name="keyType">The key's type.</param>
            /// <returns>The metadata.</returns>
            public static EntityMetadata Entity(Type clrType, string name, Type keyType)
            {
                PropertyMetadata key = new(
                    "Id", "Id", keyType, PropertyOwnership.ServerOwned, false, false, null, null, null, null, null, null, false, null, false, false,
                    static _ => null, static (_, _) => { });

                return new EntityMetadata(
                    clrType, name, new TableName("asg", name), null, key, [key], [], [], [],
                    isTopLevel: true, isTemporal: false, isActivatable: false, isJobEntity: false, isCacheable: false, tree: null, blobReferences: [],
                    displayName: new DisplayNameMetadata(key, null, null),
                    static () => new object(),
                    children: static _ => [],
                    static _ => [],
                    schemaFingerprint: static _ => "fingerprint");
            }
        }
    }
}
