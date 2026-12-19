// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Abstractions.Notifications;
using Tellma.Core.Access;
using Tellma.Core.Composition;
using Tellma.Core.Composition.Checks;
using Tellma.Core.Localization;
using Tellma.Core.Tests.Access;
using Tellma.Core.Tests.Infrastructure;

namespace Tellma.Core.Tests.Composition.Checks
{
    /// <summary>
    ///     <c>core.securables</c>: the registry composed in the realised gate, its problems reported,
    ///     and the composed securables judged against the features, the owners and the model.
    /// </summary>
    public class SecurablesCheckTests
    {
        private const string Check = "core.securables";

        [Fact]
        public async Task The_core_securables_pass_and_compose()
        {
            Assert.Empty((await TestComposition.CheckAsync(static _ => { })).From(Check));

            await using ServiceProvider provider = TestComposition.Compose(static _ => { }).BuildServiceProvider(validateScopes: true);
            ISecurableRegistry registry = provider.GetRequiredService<ISecurableRegistry>();
            // The stacks' securables, the typed settings' read and save, then the stamps' Core registers itself; a child surface's read is owned.
            Assert.Equal(
                [
                    new SecurableDescriptor("core.Assignment", "Read", "core.Assignment", false, "core", null),
                    new SecurableDescriptor("core.Dashboard", "Read", "core.Dashboard", false, "core", null),
                    new SecurableDescriptor("core.Dashboard", "Save", "core.Dashboard", false, "core", null),
                    new SecurableDescriptor("core.Dashboard", "Delete", "core.Dashboard", false, "core", null),
                    new SecurableDescriptor("core.Dashboard", "Activate", "core.Dashboard", false, "core", null),
                    new SecurableDescriptor("core.Dashboard", "Share", "core.Dashboard", false, "core", null),
                    new SecurableDescriptor("core.Dashboard", "Publish", "core.Dashboard", false, "core", null),
                    new SecurableDescriptor("core.Dashboard", "Transfer", "core.Dashboard", false, "core", null),
                    new SecurableDescriptor("core.DashboardWidget", "Read", "core.DashboardWidget", false, "core", new SecurableOwner("core.Dashboard", "Dashboard")),
                    new SecurableDescriptor("core.Export", "Read", "core.Export", false, "core", null),
                    new SecurableDescriptor("core.Export", "Delete", "core.Export", false, "core", null),
                    new SecurableDescriptor("core.Import", "Read", "core.Import", false, "core", null),
                    new SecurableDescriptor("core.Import", "Delete", "core.Import", false, "core", null),
                    new SecurableDescriptor("core.Job", "Read", "core.Job", false, "core", null),
                    new SecurableDescriptor("core.Job", "Retry", "core.Job", false, "core", null),
                    new SecurableDescriptor("core.Job", "Cancel", "core.Job", false, "core", null),
                    new SecurableDescriptor("core.Job", "Resume", "core.Job", false, "core", null),
                    new SecurableDescriptor("core.Job", "Confirm", "core.Job", false, "core", null),
                    new SecurableDescriptor("core.Notification", "Read", "core.Notification", false, "core", null),
                    new SecurableDescriptor("core.OutgoingEmail", "Read", "core.OutgoingEmail", false, "core", null),
                    new SecurableDescriptor("core.OutgoingEmail", "Delete", "core.OutgoingEmail", false, "core", null),
                    new SecurableDescriptor("core.OutgoingEmail", "Retry", "core.OutgoingEmail", false, "core", null),
                    new SecurableDescriptor("core.OutgoingEmail", "Cancel", "core.OutgoingEmail", false, "core", null),
                    new SecurableDescriptor("core.OutgoingEmailAttachment", "Read", "core.OutgoingEmailAttachment", false, "core", new SecurableOwner("core.OutgoingEmail", "OutgoingEmail")),
                    new SecurableDescriptor("core.Permission", "Read", "core.Permission", false, "core", new SecurableOwner("core.Role", "Role")),
                    new SecurableDescriptor("core.Report", "Read", "core.Report", false, "core", null),
                    new SecurableDescriptor("core.Report", "Save", "core.Report", false, "core", null),
                    new SecurableDescriptor("core.Report", "Delete", "core.Report", false, "core", null),
                    new SecurableDescriptor("core.Report", "Activate", "core.Report", false, "core", null),
                    new SecurableDescriptor("core.Report", "Share", "core.Report", false, "core", null),
                    new SecurableDescriptor("core.Report", "Publish", "core.Report", false, "core", null),
                    new SecurableDescriptor("core.Report", "Transfer", "core.Report", false, "core", null),
                    new SecurableDescriptor("core.Role", "Read", "core.Role", false, "core", null),
                    new SecurableDescriptor("core.Role", "Save", "core.Role", true, "core", null),
                    new SecurableDescriptor("core.Role", "Delete", "core.Role", true, "core", null),
                    new SecurableDescriptor("core.Role", "Activate", "core.Role", true, "core", null),
                    new SecurableDescriptor("core.RoleMembership", "Read", "core.RoleMembership", false, "core", new SecurableOwner("core.User", "User")),
                    new SecurableDescriptor("core.Schedule", "Read", "core.Schedule", false, "core", null),
                    new SecurableDescriptor("core.Schedule", "Save", "core.Schedule", true, "core", null),
                    new SecurableDescriptor("core.Schedule", "Delete", "core.Schedule", true, "core", null),
                    new SecurableDescriptor("core.Schedule", "Activate", "core.Schedule", true, "core", null),
                    new SecurableDescriptor("core.Settings.General", "Read", null, false, "core", null),
                    new SecurableDescriptor("core.Settings.General", "Save", null, true, "core", null),
                    new SecurableDescriptor("core.SupportRequest", "Read", "core.SupportRequest", false, "core", null),
                    new SecurableDescriptor("core.SupportRequest", "Delete", "core.SupportRequest", false, "core", null),
                    new SecurableDescriptor("core.User", "Read", "core.User", false, "core", null),
                    new SecurableDescriptor("core.User", "Save", "core.User", true, "core", null),
                    new SecurableDescriptor("core.User", "Delete", "core.User", true, "core", null),
                    new SecurableDescriptor("core.User", "Activate", "core.User", true, "core", null),
                    new SecurableDescriptor("core.User", "Invite", "core.User", true, "core", null),
                    new SecurableDescriptor("core.User", "Preferences", "core.User", false, "core", null),
                    new SecurableDescriptor("core.User", "Credentials", "core.User", true, "core", null),
                    new SecurableDescriptor("core.UserStamp", "Read", "core.UserStamp", false, "core", new SecurableOwner("core.User", "User")),
                ],
                registry.All);
            Assert.Same(registry, provider.GetRequiredService<ISecurableRegistry>());
        }

        [Fact]
        public async Task A_child_filter_root_without_an_owner_fails_the_gate_and_with_its_owner_passes()
        {
            // The line opts out of a child query surface, so the fixture's registrations are its only ones.
            IReadOnlyList<CompositionProblem> problems = await CheckAsync(static builder => builder
                .Add(ScModel.Lines, "Read", ScModel.Lines)
                .Add(ScModel.Lines, "Save", ScModel.Lines, owner: new SecurableOwner(ScModel.Headers, "Header")));

            CompositionProblem problem = Assert.Single(problems);
            Assert.Equal($"The securable '{ScModel.Lines}:Read' of the feature 'fixture' takes the filter root '{ScModel.Lines}', a child entity, without an owner.", problem.Problem);
        }

        [Fact]
        public async Task An_owner_navigation_that_is_no_path_or_leads_elsewhere_is_refused()
        {
            IReadOnlyList<CompositionProblem> problems = await CheckAsync(static builder => builder
                .Add(ScModel.Lines, "Read", ScModel.Lines, owner: new SecurableOwner(ScModel.Headers, "User"))
                .Add(ScModel.Lines, "Save", ScModel.Lines, owner: new SecurableOwner(ScModel.Headers, "Header.Nothing")));

            Assert.Equal(
                [
                    $"The securable '{ScModel.Lines}:Read' of the feature 'fixture' reaches 'core.User' through 'User', not '{ScModel.Headers}', the filter root of its owner '{ScModel.Headers}'.",
                    $"The securable '{ScModel.Lines}:Save' of the feature 'fixture' declares the owner navigation 'Header.Nothing', which is not a path of navigations from '{ScModel.Lines}'.",
                ],
                problems.Select(static problem => problem.Problem));
        }

        [Fact]
        public async Task A_filter_root_outside_the_query_schema_an_unregistered_owner_and_an_owner_without_a_root_are_refused()
        {
            IReadOnlyList<CompositionProblem> problems = await CheckAsync(static builder => builder
                .Add("fixture.Report", "Read", "fixture.Report")
                .Add("fixture.Line", "Read", null, owner: new SecurableOwner("fixture.Header", "Header")));

            Assert.Equal(
                [
                    "The securable 'fixture.Line:Read' of the feature 'fixture' declares the owner 'fixture.Header', which is not a registered resource.",
                    "The securable 'fixture.Line:Read' of the feature 'fixture' declares the owner 'fixture.Header' but takes no filter root, so no navigation leads to the owner.",
                    "The securable 'fixture.Report:Read' of the feature 'fixture' takes the filter root 'fixture.Report', which is not an entity of the query schema.",
                ],
                problems.Select(static problem => problem.Problem));
        }

        [Fact]
        public async Task Registry_problems_and_an_unknown_feature_fail_the_gate()
        {
            IReadOnlyList<CompositionProblem> problems = await CheckAsync(static builder => builder
                .Add("fixture.Report", "Read", null, feature: "nowhere")
                .Add("fixture.Report", "Save", null, feature: "nowhere")
                .Add("fixture.Parcel", "Read", null, feature: "elsewhere")
                .MarkSensitive("fixture.Missing", "Read"));

            Assert.Equal(
                [
                    "The feature 'fixture' marks 'fixture.Missing:Read' sensitive, which is not a registered securable.",
                    "The securable 'fixture.Parcel:Read' belongs to the feature 'elsewhere', which is not composed.",
                    "The securable 'fixture.Report:Read' and 1 more belong to the feature 'nowhere', which is not composed.",
                ],
                problems.Select(static problem => problem.Problem));
        }

        [Fact]
        public void An_owner_cycle_is_refused_once_per_cycle()
        {
            // The chains: alpha → beta → alpha, gamma → gamma, and delta → alpha, which ends in a
            // cycle without being one; epsilon's owner pair is not registered, which ends its chain.
            SecurableRegistry registry = SecurableRegistryTests.Compose(("fixture", static builder => builder
                .Add("fixture.Alpha", "Read", "core.User", owner: new SecurableOwner("fixture.Beta", "User"))
                .Add("fixture.Beta", "Read", "core.User", owner: new SecurableOwner("fixture.Alpha", "User"))
                .Add("fixture.Gamma", "Read", "core.User", owner: new SecurableOwner("fixture.Gamma", "User"))
                .Add("fixture.Delta", "Read", "core.User", owner: new SecurableOwner("fixture.Alpha", "User"))
                .Add("fixture.Epsilon", "Save", "core.User", owner: new SecurableOwner("fixture.Alpha", "User"))));

            List<CompositionProblem> problems = [];
            new SecurablesCheck(Record()).CheckOwnerChains(registry, problems);

            Assert.Equal(
                [
                    "The owners of the securables form a cycle: 'fixture.Alpha:Read' → 'fixture.Beta:Read' → 'fixture.Alpha:Read'.",
                    "The owners of the securables form a cycle: 'fixture.Gamma:Read' → 'fixture.Gamma:Read'.",
                ],
                problems.Select(static problem => problem.Problem));
            Assert.All(problems, static problem => Assert.Equal(Check, problem.Source));
        }

        [Fact]
        public async Task An_owner_cycle_fails_the_gate()
        {
            IReadOnlyList<CompositionProblem> problems = await CheckAsync(static builder => builder
                .Add("fixture.Profile", "Read", CoreResources.User, owner: new SecurableOwner("fixture.Profile", "CreatedBy")));

            Assert.Equal(["The owners of the securables form a cycle: 'fixture.Profile:Read' → 'fixture.Profile:Read'."], problems.Select(static problem => problem.Problem));
        }

        [Fact]
        public void The_securables_of_a_resource_that_take_a_filter_share_one_filter_root()
        {
            // Report shares its root, spelt two ways, beside an action that takes none; Parcel does not.
            SecurableRegistry registry = SecurableRegistryTests.Compose(("fixture", static builder => builder
                .Add("fixture.Report", "Read", "core.User")
                .Add("fixture.Report", "Save", "CORE.USER")
                .Add("fixture.Report", "Approve", null)
                .Add("fixture.Parcel", "Read", "core.User")
                .Add("fixture.Parcel", "Save", "core.Role")
                .Add("fixture.Parcel", "Delete", "core.Role")
                .Add("fixture.Audit", "Approve", null)));

            List<CompositionProblem> problems = [];
            new SecurablesCheck(Record()).CheckSharedFilterRoots(registry, problems);

            CompositionProblem problem = Assert.Single(problems);
            Assert.Equal(
                "The securables of the resource 'fixture.Parcel' take different filter roots: 'core.User' ('fixture.Parcel:Read'), 'core.Role' ('fixture.Parcel:Save', 'fixture.Parcel:Delete').",
                problem.Problem);
            Assert.Equal(Check, problem.Source);
        }

        [Fact]
        public async Task Two_filter_roots_on_one_resource_fail_the_gate()
        {
            IReadOnlyList<CompositionProblem> problems = await CheckAsync(static builder => builder
                .Add("fixture.Report", "Read", CoreResources.User)
                .Add("fixture.Report", "Save", CoreResources.Role));

            Assert.Equal(
                ["The securables of the resource 'fixture.Report' take different filter roots: 'core.User' ('fixture.Report:Read'), 'core.Role' ('fixture.Report:Save')."],
                problems.Select(static problem => problem.Problem));
        }

        [Fact]
        public async Task A_contributor_registered_by_type_is_attributed_to_its_feature()
        {
            await using ServiceProvider provider = TestComposition.Compose(static tellma => tellma
                .AddFeature(new TestFeature<Tag.A>("fixture", contribute: static contribution => contribution
                    .Singleton<ISecurableContributor, FixtureSecurables>())))
                .BuildServiceProvider(validateScopes: true);

            ISecurableRegistry registry = provider.GetRequiredService<ISecurableRegistry>();
            Assert.Equal("fixture", registry.Find("fixture.Report", "Read")!.Feature);
            Assert.Equal("core", registry.Find("fixture.Report", "Save")!.Feature);
        }

        [Fact]
        public async Task A_throwing_contributor_is_reported_once_and_the_dependent_checks_point_to_it_keeping_their_own_findings()
        {
            int runs = 0;
            IReadOnlyList<CompositionProblem> problems = await TestComposition.CheckAsync(tellma => tellma
                .AddFeature(new TestFeature<Tag.A>("fixture", contribute: contribution => contribution
                    .Securables(_ =>
                    {
                        runs++;
                        throw new FormatException("bad pair");
                    })
                    .NotificationType(new NotificationTypeDescriptor("fixture.report.ready", "reports", false, "fixture.Report"))
                    .NotificationType(new NotificationTypeDescriptor("Fixture.Bad", "reports", false, null)))));

            // Composed once: the securables check reports it, nothing else re-runs the contributor.
            Assert.Equal(1, runs);
            CompositionProblem failure = Assert.Single(problems.From(Check));
            Assert.Matches("^The securable contributor .+ of the feature 'fixture' failed with FormatException: bad pair$", failure.Problem);

            // The notification types keep their own finding, and point to the securables for the target.
            Assert.Equal(
                [
                    "The notification type 'Fixture.Bad' of the feature 'fixture' does not have a well-formed key.",
                    "1 notification type target that is not a stack resource could not be checked, because the securable registry did not compose.",
                ],
                problems.From(CoreCheckNames.NotificationTypes).Select(static problem => problem.Problem));
            Assert.DoesNotContain(problems, static problem => problem.Problem.StartsWith("The check failed", StringComparison.Ordinal));
        }

        [Fact]
        public async Task A_contributor_the_container_cannot_build_is_reported_once_by_the_securables_check()
        {
            IReadOnlyList<CompositionProblem> problems = await TestComposition.CheckAsync(static tellma => tellma
                .AddFeature(new TestFeature<Tag.A>("fixture", contribute: static contribution => contribution
                    .Singleton<ISecurableContributor, UnbuildableSecurables>()
                    .NotificationType(new NotificationTypeDescriptor("fixture.report.ready", "reports", false, "fixture.Report")))));

            CompositionProblem failure = Assert.Single(problems.From(Check));
            Assert.StartsWith("The securable registry could not be built: ", failure.Problem, StringComparison.Ordinal);
            Assert.Contains("no stacks", failure.Problem, StringComparison.Ordinal);
            Assert.Equal(
                ["1 notification type target that is not a stack resource could not be checked, because the securable registry did not compose."],
                problems.From(CoreCheckNames.NotificationTypes).Select(static problem => problem.Problem));
        }

        [Fact]
        public void Securables_without_a_configuration_are_a_composition_problem()
        {
            IReadOnlyList<CompositionProblem> problems = TestComposition.Problems(static tellma => tellma
                .AddFeature(new TestFeature<Tag.A>("fixture", contribute: static contribution => contribution.Add(new SecurablesContributionItem(null!)))));

            Assert.Equal(["Feature 'fixture' contributes securables without a configuration."], problems.Select(static problem => problem.Problem));
        }

        /// <summary>
        ///     Runs every check over a composition in which one feature, <c>fixture</c>, stacks the
        ///     header and registers securables.
        /// </summary>
        /// <param name="configure">The registrations.</param>
        /// <returns>The problems of this check.</returns>
        private static async Task<IReadOnlyList<CompositionProblem>> CheckAsync(Action<SecurableRegistryBuilder> configure)
        {
            return (await TestComposition.CheckAsync(tellma => tellma.AddFeature(new TestFeature<Tag.A>("fixture", contribute: contribution => contribution
                .Entity<ScHeader>()
                .Securables(configure))))).From(Check);
        }

        /// <summary>A realised composition of the core feature alone.</summary>
        /// <returns>The record.</returns>
        private static TellmaCompositionRecord Record()
        {
            TellmaCompositionRecord record = new(TestComposition.Slug, TestComposition.Configuration(), new TestEnvironment());
            record.Settle([new CoreFeature()], new Dictionary<Type, Type>(), LanguageDeclaration.None);
            return record;
        }

        /// <summary>A contributor a feature registers by type: one securable of its own, and one it names <c>core</c>'s.</summary>
        private sealed class FixtureSecurables : ISecurableContributor
        {
            /// <inheritdoc />
            public void Contribute(SecurableRegistryBuilder builder)
            {
                _ = builder
                    .Add("fixture.Report", "Read", null)
                    .Add("fixture.Report", "Save", null, feature: "core");
            }
        }

        /// <summary>A contributor whose construction fails, as one reading a service that cannot be built would.</summary>
        private sealed class UnbuildableSecurables : ISecurableContributor
        {
            /// <summary>Fails.</summary>
            /// <exception cref="InvalidOperationException">Always.</exception>
            public UnbuildableSecurables()
            {
                throw new InvalidOperationException("no stacks");
            }

            /// <inheritdoc />
            public void Contribute(SecurableRegistryBuilder builder)
            {
            }
        }
    }
    /// <summary>The securables suite's aggregate: a header whose lines opt out of a child query surface.</summary>
    internal static class ScModel
    {
        /// <summary>The header's resource.</summary>
        public const string Headers = "sc.ScHeader";

        /// <summary>The line's resource.</summary>
        public const string Lines = "sc.ScLine";
    }

    /// <summary>A header with lines.</summary>
    [Table("Headers", Schema = "sc")]
    [TableType]
    public class ScHeader : TopLevelEntity
    {
        /// <summary>The name.</summary>
        [MaxLength(255)]
        public string Name { get; set; } = null!;

        /// <summary>The lines.</summary>
        [NotMapped]
        public List<ScLine>? Lines { get; set; }
    }

    /// <summary>A header's line, which reaches a user as well as its header.</summary>
    [Table("Lines", Schema = "sc")]
    [TableType]
    [ApiResource(Queryable = false)]
    public class ScLine : ChildEntity
    {
        /// <summary>The header.</summary>
        [ParentKey]
        public int HeaderId { get; set; }

        /// <summary>The user the line is for.</summary>
        [References(typeof(User))]
        public int? UserId { get; set; }
    }
}
