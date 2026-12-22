// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Mcp.Describe;
using Tellma.Core.Mcp.Tests.Hosting;
using Tellma.Core.Mcp.Tools;
using Tellma.Core.Queryex;

namespace Tellma.Core.Mcp.Tests.Describe
{
    /// <summary>
    ///     What an agent is told of the platform's own entities, over the host's real registry: entity
    ///     names matched ignoring case, a hidden stack and its child entities answered as unknown, the
    ///     columns the tenant's shape leaves out, the sensitive operations and actions and the hidden
    ///     actions never described, and whoami's matrix without sensitive or hidden grants.
    /// </summary>
    /// <param name="fixture">The host.</param>
    public sealed class CatalogueTests(McpHost fixture) : IClassFixture<McpHost>
    {
        /// <summary>The host's services.</summary>
        private IServiceProvider Services => fixture.Host.Services;

        /// <summary>The host's stack registry.</summary>
        private IStackRegistry Registry => Services.GetRequiredService<IStackRegistry>();

        [Fact]
        public void An_entity_is_found_ignoring_case_and_a_child_carries_its_root_s_exposure()
        {
            McpEntities entities = new(Registry);

            Assert.Equal(CoreResources.Role, entities.Find("CORE.ROLE")?.Name);
            Assert.NotEmpty(Registry.ChildQueries);
            Assert.All(Registry.ChildQueries, child => Assert.Equal(Registry.Find(child.OwnerResource)!.Mcp, child.Mcp));
        }

        [Fact]
        public void A_hidden_stack_and_its_child_entities_are_answered_as_unknown()
        {
            McpEntities entities = new(new Hiding(Registry, CoreResources.Role));

            Assert.Null(entities.Find(CoreResources.Role));
            ChildQueryDescriptor member = Registry.ChildQueries.First(static child => child.OwnerResource == CoreResources.Role);
            Assert.Null(entities.Find(member.Resource));
            Assert.Throws<BadRequestException>(() => entities.Require(CoreResources.Role, "entity"));
            Assert.NotNull(entities.Find(CoreResources.User));
        }

        [Theory]
        [InlineData(MultilingualShape.Primary, false, false)]
        [InlineData(MultilingualShape.PrimaryAndSecondary, true, false)]
        [InlineData(MultilingualShape.All, true, true)]
        public void A_description_names_only_the_columns_the_tenant_s_languages_fill(MultilingualShape shape, bool secondary, bool tertiary)
        {
            string text = Describe(CoreResources.Role, shape);

            Assert.Contains("\n| Name1 |", text, StringComparison.Ordinal);
            Assert.Equal(secondary, text.Contains("\n| Name2 |", StringComparison.Ordinal));
            Assert.Equal(tertiary, text.Contains("\n| Name3 |", StringComparison.Ordinal));

            // The name in the reader's language comes before its slots, and no save writes it.
            string group = Assert.Single(text.Split('\n'), static line => line.Contains("| query only |", StringComparison.Ordinal));
            Assert.StartsWith("| Name |", group, StringComparison.Ordinal);
            Assert.True(text.IndexOf(group, StringComparison.Ordinal) < text.IndexOf("\n| Name1 |", StringComparison.Ordinal));
        }

        [Fact]
        public void A_description_leaves_out_sensitive_operations_sensitive_actions_and_hidden_actions()
        {
            // --- The user's save and delete are sensitive: query and get alone are offered ---
            string user = Describe(CoreResources.User, MultilingualShape.All);
            Assert.Contains("- Operations: query, get\n", user, StringComparison.Ordinal);
            ISecurableRegistry securables = Services.GetRequiredService<ISecurableRegistry>();
            foreach (EntityActionDescriptor action in Registry.Find(CoreResources.User)!.Actions.OfType<EntityActionDescriptor>())
            {
                if (securables.Find(CoreResources.User, action.Action) is { IsSensitive: true })
                {
                    Assert.DoesNotContain($"\n### {action.Name}\n", user, StringComparison.Ordinal);
                }
            }

            // --- The dashboards' read alone is sensitive: every write reads their rows, so none is offered either ---
            string dashboard = Describe(CoreResources.Dashboard, MultilingualShape.All);
            Assert.Contains("- Operations: none\n", dashboard, StringComparison.Ordinal);
            Assert.DoesNotContain("\n## Actions\n", dashboard, StringComparison.Ordinal);

            // --- So is the schedules': their import saves the rows it matches, though it is an API action ---
            Assert.Contains(Registry.Find(CoreResources.Schedule)!.Actions, static action => action is ApiActionDescriptor { Name: "import", Mcp: not McpExposure.Hidden });
            string schedule = Describe(CoreResources.Schedule, MultilingualShape.All);
            Assert.Contains("- Operations: none\n", schedule, StringComparison.Ordinal);
            Assert.DoesNotContain("\n## Actions\n", schedule, StringComparison.Ordinal);

            // --- A job's confirm is hidden from agents ---
            StackDescriptor job = Registry.Find(CoreResources.Job)!;
            Assert.Contains(job.Actions, static action => action is { Mcp: McpExposure.Hidden, Name: "confirm" });
            Assert.DoesNotContain("\n### confirm\n", Describe(CoreResources.Job, MultilingualShape.All), StringComparison.Ordinal);

            // --- The same action, no longer hidden, is described ---
            StackDescriptor shown = job with { Actions = [.. job.Actions.Select(static action => action is EntityActionDescriptor { Mcp: McpExposure.Hidden } hidden ? Shown(hidden) : action)] };
            Assert.Contains("\n### confirm\n", Describer.Describe(new McpEntity(shown.Resource, shown, null), MultilingualShape.All, Labels), StringComparison.Ordinal);
        }

        [Fact]
        public void A_description_leaves_out_a_reports_run_and_the_audiences_which_agents_reach_only_through_a_report_tool()
        {
            foreach ((string resource, string action) in ((string, string)[])[(CoreResources.Report, "run"), (CoreResources.Report, "audience"), (CoreResources.Dashboard, "audience")])
            {
                Assert.Contains(Registry.Find(resource)!.Actions, candidate => candidate is { Mcp: McpExposure.Hidden } && candidate.Name == action);
                Assert.DoesNotContain($"\n### {action}\n", Describe(resource, MultilingualShape.All), StringComparison.Ordinal);
            }
        }

        [Fact]
        public void Whoami_s_matrix_leaves_out_sensitive_grants_and_hidden_entities_and_lists_filtered_ones()
        {
            McpEntities entities = new(new Hiding(Registry, CoreResources.Job));
            AccessDecision[] decisions =
            [
                Decision(CoreResources.User, AccessActions.Read, AccessOutcome.Unrestricted),
                Decision(CoreResources.User, AccessActions.Save, AccessOutcome.Unrestricted),
                Decision(CoreResources.Role, AccessActions.Read, AccessOutcome.Filtered),
                Decision(CoreResources.Role, AccessActions.Delete, AccessOutcome.Denied),
                Decision(CoreResources.Job, AccessActions.Read, AccessOutcome.Unrestricted),

                // --- Writes that are not sensitive themselves, of an entity whose read is ---
                Decision(CoreResources.Dashboard, AccessActions.Read, AccessOutcome.Unrestricted),
                Decision(CoreResources.Dashboard, AccessActions.Save, AccessOutcome.Unrestricted),
                Decision(CoreResources.Dashboard, AccessActions.Delete, AccessOutcome.Unrestricted),
                Decision(CoreResources.Dashboard, AccessActions.Share, AccessOutcome.Unrestricted),

                // --- And of one whose import asks for its save ---
                Decision(CoreResources.Schedule, AccessActions.Save, AccessOutcome.Unrestricted),
            ];

            IReadOnlyList<WhoamiEntityAccess> matrix = WhoamiTool.Matrix(decisions, entities, Services.GetRequiredService<ISecurableRegistry>());

            Assert.Equal([CoreResources.User, CoreResources.Role], matrix.Select(static entry => entry.Entity));
            Assert.Equal([AccessActions.Read], matrix[0].Operations);
            Assert.Empty(matrix[0].Filtered);
            Assert.Equal([AccessActions.Read], matrix[1].Operations);
            Assert.Equal([AccessActions.Read], matrix[1].Filtered);
        }

        [Fact]
        public void An_api_action_that_asks_for_neither_a_save_a_delete_nor_an_entity_action_of_its_stack_follows_its_own_securable_alone()
        {
            ISecurableRegistry securables = Services.GetRequiredService<ISecurableRegistry>();
            StackDescriptor dashboard = Registry.Find(CoreResources.Dashboard)!;

            // --- The dashboards' read is sensitive: what writes their rows is the web app's, by whatever kind of action ---
            Assert.True(IsSensitive(new SecurableRef(CoreResources.Dashboard, AccessActions.Save)));
            Assert.True(IsSensitive(new SecurableRef(CoreResources.Dashboard, AccessActions.Delete)));
            Assert.True(IsSensitive(new SecurableRef(CoreResources.Dashboard, AccessActions.Share)));

            // --- Another action of theirs, another entity's save, and no securable at all are not ---
            Assert.False(IsSensitive(new SecurableRef(CoreResources.Dashboard, "Render")));
            Assert.False(IsSensitive(new SecurableRef(CoreResources.Report, AccessActions.Save)));
            Assert.False(IsSensitive(null));

            bool IsSensitive(SecurableRef? securable)
            {
                ApiActionDescriptor action = Asking(securable);
                return WriteGates.IsSensitiveAction(securables, dashboard.Resource, [.. dashboard.Actions, action], action);
            }
        }

        /// <summary>The describer the host composed.</summary>
        private EntityDescriber Describer => Services.GetRequiredService<EntityDescriber>();

        /// <summary>The host's labels.</summary>
        private ILabelProvider Labels => Services.GetRequiredService<ILabelProvider>();

        /// <summary>Describes one of the host's stacks under a shape.</summary>
        /// <param name="resource">The stack.</param>
        /// <param name="shape">The tenant's multilingual shape.</param>
        /// <returns>The description.</returns>
        private string Describe(string resource, MultilingualShape shape)
        {
            StackDescriptor stack = Registry.Find(resource)!;
            return Describer.Describe(new McpEntity(stack.Resource, stack, null), shape, Labels);
        }

        /// <summary>An entity action exposed to agents in full.</summary>
        /// <param name="action">The action.</param>
        /// <returns>The same action, no longer hidden.</returns>
        private static EntityActionDescriptor Shown(EntityActionDescriptor action)
        {
            return new EntityActionDescriptor(
                action.Name,
                action.Description,
                action.Mutation,
                action.AllowWhenReadOnly,
                action.Idempotent,
                action.Long,
                action.Destructive,
                McpExposure.Full,
                action.ContractRevision,
                action.ResultType,
                action.Action,
                action.SupportsFilter,
                action.LoadChildren,
                action.PostCheck,
                action.SingleTarget,
                action.IsBuiltIn,
                action.ArgumentsType);
        }

        /// <summary>An API action exposed to agents in full, which asks for a securable.</summary>
        /// <param name="securable">The securable; null for an action any member may run.</param>
        /// <returns>The action.</returns>
        private static ApiActionDescriptor Asking(SecurableRef? securable)
        {
            return new ApiActionDescriptor(
                "probe",
                Description: null,
                Mutation: true,
                AllowWhenReadOnly: false,
                Idempotent: false,
                Long: false,
                Destructive: false,
                McpExposure.Full,
                ContractRevision: 0,
                ResultType: typeof(string),
                securable,
                RequestType: null,
                HandlerType: typeof(CatalogueTests));
        }

        /// <summary>An evaluator's decision.</summary>
        /// <param name="resource">The resource.</param>
        /// <param name="action">The action.</param>
        /// <param name="outcome">The outcome.</param>
        /// <returns>The decision.</returns>
        private static AccessDecision Decision(string resource, string action, AccessOutcome outcome)
        {
            return new AccessDecision(resource, action, outcome, outcome == AccessOutcome.Filtered ? FilterTree.Or([FilterTree.Leaf("Id = 1")]) : null, [], []);
        }

        /// <summary>A registry whose one stack, and the child entities under it, are hidden from agents.</summary>
        /// <param name="inner">The registry it reads.</param>
        /// <param name="hidden">The stack hidden.</param>
        private sealed class Hiding(IStackRegistry inner, string hidden) : IStackRegistry
        {
            /// <inheritdoc />
            public IReadOnlyList<StackDescriptor> Stacks => [.. inner.Stacks.Select(stack => stack.Resource == hidden ? stack with { Mcp = McpExposure.Hidden } : stack)];

            /// <inheritdoc />
            public IReadOnlyList<ChildQueryDescriptor> ChildQueries => [.. inner.ChildQueries.Select(child => child.OwnerResource == hidden ? child with { Mcp = McpExposure.Hidden } : child)];

            /// <inheritdoc />
            public IReadOnlyList<ApiServiceDescriptor> Services => inner.Services;

            /// <inheritdoc />
            public IReadOnlyList<EnlistmentDescriptor> Enlistments => inner.Enlistments;

            /// <inheritdoc />
            public StackDescriptor? Find(string resource)
            {
                return Stacks.FirstOrDefault(stack => stack.Resource == resource);
            }

            /// <inheritdoc />
            public ChildQueryDescriptor? FindChildQuery(string resource)
            {
                return ChildQueries.FirstOrDefault(child => child.Resource == resource);
            }

            /// <inheritdoc />
            public StackDescriptor? OwnerOf(TableName table)
            {
                return inner.OwnerOf(table);
            }
        }
    }
}
