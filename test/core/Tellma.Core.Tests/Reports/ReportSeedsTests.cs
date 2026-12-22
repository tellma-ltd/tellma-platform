// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Caching;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Abstractions.Sharing;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Composition;
using Tellma.Core.Reports;
using Tellma.Core.Tests.Crud;
using Tellma.Core.Tests.Infrastructure;

namespace Tellma.Core.Tests.Reports
{
    /// <summary>
    ///     The standard reports' composition: the realiser's refusals, the provisioning
    ///     step each seed becomes, the <c>core.report-seeds</c> startup check, and the grants a step
    ///     resolves against the tenant's roles.
    /// </summary>
    public class ReportSeedsTests
    {
        /// <summary>The seeds' startup check.</summary>
        private const string Check = "core.report-seeds";

        /// <summary>The prefix of the embedded seed documents' logical names.</summary>
        private const string Documents = "Tellma.Core.Tests.Reports.Seeds.";

        // --- The steps ---

        /// <summary>Each sound seed is recorded with its document and runs as a step named by its code, at order 900, at its version.</summary>
        /// <returns>A task that completes when the checks ran.</returns>
        [Fact]
        public async Task Each_sound_seed_is_recorded_and_runs_as_a_step_named_by_its_code_at_order_900_and_its_version()
        {
            IServiceCollection services = Compose(static contribution => contribution
                .ReportSeed(Seed())
                .ReportSeed(Seed(code: "sm.gadget-codes", version: 4)));
            TellmaCompositionRecord record = Record(services);

            // --- Recorded with the document's text, in contribution order ---
            Assert.Equal(["sm.gadgets", "sm.gadget-codes"], record.ReportSeeds.Select(static seed => seed.Seed.Code));
            Assert.All(record.ReportSeeds, static seed => Assert.Contains("\"Code\"", seed.Document, StringComparison.Ordinal));

            // --- One step class, one instance per seed, each owned by the seed's feature ---
            await using ServiceProvider provider = services.BuildServiceProvider(validateScopes: true);
            await using AsyncServiceScope scope = provider.CreateAsyncScope();
            List<ITenantProvisioningStep> steps = [.. record.ProvisioningSteps
                .Where(static step => step.StepType == typeof(ReportSeedProvisioningStep))
                .Select(step =>
                {
                    Assert.Equal("sm", step.Owner.Name);
                    return step.Create(scope.ServiceProvider);
                })];
            Assert.Equal(
                [("core.report-seeds/sm.gadgets", 900, 1), ("core.report-seeds/sm.gadget-codes", 900, 4)],
                steps.Select(static step => (step.Name, step.Order, step.Version)));

            // --- The gate passes the seeds and their steps ---
            IReadOnlyList<CompositionProblem> problems = await TellmaStartupGate.RunChecksAsync(provider, includeInfrastructure: false, TestContext.Current.CancellationToken);
            Assert.Empty(problems.From(Check));
            Assert.Empty(problems.From("core.provisioning-steps"));
        }

        /// <summary>The step class enlists reports, so the registry admits its saves.</summary>
        /// <returns>A task that completes when the registry was read.</returns>
        [Fact]
        public async Task The_step_class_is_a_declared_writer_of_reports()
        {
            await using ServiceProvider provider = Compose(static contribution => contribution.ReportSeed(Seed())).BuildServiceProvider(validateScopes: true);
            IStackRegistry registry = provider.GetRequiredService<IStackRegistry>();

            Assert.Contains(
                registry.Enlistments,
                static pair => pair.WriterKey == typeof(ReportSeedProvisioningStep) && pair.TargetResource == "core.Report");
        }

        // --- The realiser's refusals ---

        /// <summary>A code outside the feature's prefix, or one a report cannot hold, is a composition problem.</summary>
        /// <param name="code">The code.</param>
        [Theory]
        [InlineData("other.gadgets")]
        [InlineData("gadgets")]
        [InlineData("sm.")]
        [InlineData("smx.gadgets")]
        [InlineData("sm.two words")]
        [InlineData("sm.a-code-of-fifty-one-characters-which-is-too-long")]
        public void A_code_outside_the_features_prefix_or_one_a_report_cannot_hold_is_a_composition_problem(string code)
        {
            IReadOnlyList<CompositionProblem> problems = Problems(contribution => contribution.ReportSeed(Seed(code: code)));

            CompositionProblem problem = Assert.Single(problems);
            Assert.Equal("core.composition", problem.Source);
            Assert.Contains($"the report seed '{code}'", problem.Problem, StringComparison.Ordinal);
        }

        /// <summary>The prefix is matched without regard to case, as a code is compared.</summary>
        [Fact]
        public void The_prefix_is_matched_without_regard_to_case()
        {
            IServiceCollection services = Compose(static contribution => contribution.ReportSeed(Seed(code: "SM.Gadgets")));

            Assert.Equal("SM.Gadgets", Assert.Single(Record(services).ReportSeeds).Seed.Code);
        }

        /// <summary>A code another seed took, in any case, is a composition problem.</summary>
        [Fact]
        public void A_code_another_seed_took_in_any_case_is_a_composition_problem()
        {
            IReadOnlyList<CompositionProblem> problems = Problems(static contribution => contribution
                .ReportSeed(Seed())
                .ReportSeed(Seed(code: "SM.GADGETS")));

            Assert.Contains("whose code feature 'sm' seeds already", Assert.Single(problems).Problem, StringComparison.Ordinal);
        }

        /// <summary>A version below one, a missing field, an undefined kind and unsound grants are each a composition problem.</summary>
        [Fact]
        public void A_version_below_one_a_missing_field_an_undefined_kind_and_unsound_grants_are_composition_problems()
        {
            ReportSeed sound = Seed();
            (string, ShareAccess)[] tooMany = [.. Enumerable.Range(0, ShareableNames.MaxRoleGrants + 1).Select(static index => ($"Role{index}", ShareAccess.View))];
            IReadOnlyList<CompositionProblem> problems = Problems(contribution => contribution
                .ReportSeed(sound with { Code = "sm.version", Version = 0 })
                .ReportSeed(sound with { Code = "sm.root", Root = " " })
                .ReportSeed(sound with { Code = "sm.title", TitleKey = null! })
                .ReportSeed(sound with { Code = "sm.description", DescriptionKey = "" })
                .ReportSeed(sound with { Code = "sm.kind", Kind = (ReportKind)42 })
                .ReportSeed(sound with { Code = "sm.no-grants", PublishTo = null! })
                .ReportSeed(sound with { Code = "sm.blank-role", PublishTo = [(" ", ShareAccess.View)] })
                .ReportSeed(sound with { Code = "sm.twice", PublishTo = [("Sales", ShareAccess.View), ("SALES", ShareAccess.Edit)] })
                .ReportSeed(sound with { Code = "sm.access", PublishTo = [("Sales", (ShareAccess)7)] })
                .ReportSeed(sound with { Code = "sm.too-many", PublishTo = tooMany }));

            Assert.Equal(
                ["sm.version", "sm.root", "sm.title", "sm.description", "sm.kind", "sm.no-grants", "sm.blank-role", "sm.twice", "sm.access", "sm.too-many"],
                problems.Select(static problem => problem.Problem.Split('\'')[3]));
        }

        /// <summary>A document the feature's assembly does not embed, or one that is not a definition document, is a composition problem.</summary>
        [Fact]
        public void A_document_the_assembly_does_not_embed_or_that_does_not_bind_is_a_composition_problem()
        {
            IReadOnlyList<CompositionProblem> problems = Problems(static contribution => contribution
                .ReportSeed(Seed(code: "sm.absent", document: "absent.json"))
                .ReportSeed(Seed(code: "sm.unbound", document: "not-a-document.json")));

            Assert.Equal(2, problems.Count);
            Assert.Contains("does not embed", problems[0].Problem, StringComparison.Ordinal);
            Assert.Contains("is not a definition document", problems[1].Problem, StringComparison.Ordinal);
        }

        // --- The seeds' check ---

        /// <summary>A document that does not validate over its root and kind fails the seeds' check.</summary>
        /// <returns>A task that completes when the checks ran.</returns>
        [Fact]
        public async Task A_document_that_does_not_validate_over_its_root_and_kind_fails_the_seeds_check()
        {
            List<CompositionProblem> problems = (await CheckAsync(static contribution => contribution
                .ReportSeed(Seed(code: "sm.unknown-path", document: "gadgets-unknown-path.json"))
                .ReportSeed(Seed(code: "sm.wrong-kind", kind: ReportKind.Pivot)))).From(Check);

            Assert.Equal(2, problems.Count);
            Assert.StartsWith("The report seed 'sm.unknown-path' of feature 'sm' has a document that does not validate over sm.SmGadget as a List report", problems[0].Problem, StringComparison.Ordinal);
            Assert.StartsWith("The report seed 'sm.wrong-kind' of feature 'sm' has a document that does not validate over sm.SmGadget as a Pivot report", problems[1].Problem, StringComparison.Ordinal);
        }

        /// <summary>A title, description or label key no resource declares fails the seeds' check.</summary>
        /// <returns>A task that completes when the checks ran.</returns>
        [Fact]
        public async Task A_title_description_or_label_key_no_resource_declares_fails_the_seeds_check()
        {
            List<CompositionProblem> problems = (await CheckAsync(static contribution => contribution
                .ReportSeed(Seed(code: "sm.keys", document: "gadgets-undeclared-label.json") with { TitleKey = "Sm_Undeclared_Title", DescriptionKey = "Sm_Undeclared_Description" }))).From(Check);

            Assert.Equal(
                ["Sm_Undeclared_Title", "Sm_Undeclared_Description", "Sm_Undeclared_Label"],
                problems.Select(static problem => problem.Problem.Split('\'')[5]));
        }

        /// <summary>The label keys are collected wherever the document names one.</summary>
        [Fact]
        public void The_label_keys_are_collected_wherever_the_document_names_one()
        {
            string document = /*lang=json,strict*/ """
                { "formatVersion": 2,
                  "parameters": [ { "key": "Year", "labelKey": "K_Year" } ],
                  "pivot": { "rows": [ { "path": "Center", "attributes": [ { "path": "Code", "labelKey": "K_Code" } ] } ],
                             "measures": [ { "expr": "count()", "labelKey": "K_Lines" } ] } }
                """;

            Assert.Equal(["K_Year", "K_Code", "K_Lines"], ReportSeedsCheck.LabelKeys(document));
        }

        // --- The grants ---

        /// <summary>The grants resolve the seed's roles by code in any case, and a role the tenant lacks is returned as missing, unlogged.</summary>
        [Fact]
        public void The_grants_resolve_the_roles_by_code_in_any_case_and_a_missing_role_is_returned_as_missing()
        {
            ReportSeed seed = Seed() with { PublishTo = [("Sales", ShareAccess.View), ("Auditors", ShareAccess.View), ("Managers", ShareAccess.Edit)] };

            (List<(int RoleId, ShareAccess Access)> grants, List<string> missing) = ReportSeedProvisioningStep.Grants(seed, [new Role { Id = 7, Code = "managers" }, new Role { Id = 3, Code = "SALES" }]);

            Assert.Equal([(3, ShareAccess.View), (7, ShareAccess.Edit)], grants);
            Assert.Equal(["Auditors"], missing);
        }

        // --- The row ---

        /// <summary>
        ///     The row renders its title and description keys in each configured slot's tenant
        ///     language, leaves the other slots empty, and cuts a description at its length, never
        ///     inside a surrogate pair.
        /// </summary>
        /// <returns>A task that completes when the rows were checked.</returns>
        [Fact]
        public async Task The_row_renders_each_slot_in_its_tenant_language_and_a_description_is_cut_at_its_length()
        {
            // --- A deployment offering the three languages ---
            IServiceCollection services = TestComposition.Compose(static tellma => tellma
                .Languages(["en", "ar", "am"])
                .AddFeature(Feature(static contribution => contribution.ReportSeed(Seed()))));
            TellmaCompositionRecord record = Record(services);
            await using ServiceProvider provider = services.BuildServiceProvider(validateScopes: true);
            await using AsyncServiceScope scope = provider.CreateAsyncScope();
            var step = (ReportSeedProvisioningStep)Assert.Single(record.ProvisioningSteps, static step => step.StepType == typeof(ReportSeedProvisioningStep)).Create(scope.ServiceProvider);
            ReportTitles titles = scope.ServiceProvider.GetRequiredService<ReportServiceDependencies>().Titles;

            // --- Three languages: each slot in its own; Amharic has neither text, so it falls back to the neutral one ---
            Report three = step.Row(5, titles, Settings("en", "ar", "am"));
            Assert.Equal((5, "sm.gadgets", "List", "قائمة", "List"), (three.Id, three.Code, three.Title1, three.Title2, three.Title3));
            Assert.Equal(("Reports", "التقارير", "Reports"), (three.Description1, three.Description2, three.Description3));

            // --- One language, Arabic: its slot alone, never the current culture's ---
            Report one = step.Row(0, titles, Settings("ar"));
            Assert.Equal(("قائمة", null, null), (one.Title1, one.Title2, one.Title3));
            Assert.Equal(("التقارير", null, null), (one.Description1, one.Description2, one.Description3));

            // --- A description past its length is cut there, or one short where a pair would split ---
            string plain = new('a', ReportTitles.MaxDescriptionLength + 1);
            string paired = new string('a', ReportTitles.MaxDescriptionLength - 1) + "\U0001F600";
            Assert.Equal(new string('a', ReportTitles.MaxDescriptionLength), titles.KeyedDescription(plain, null, 0));
            Assert.Equal(new string('a', ReportTitles.MaxDescriptionLength - 1), titles.KeyedDescription(paired, null, 0));
            Assert.Equal("short", titles.KeyedDescription("short", null, 0));
        }

        /// <summary>A tenant's settings in some languages, the first its primary.</summary>
        /// <param name="languages">The languages' codes.</param>
        /// <returns>The settings.</returns>
        private static TenantSettings Settings(params string[] languages)
        {
            return new TenantSettings
            {
                TenantId = 1,
                Tag = new VersionTag(Guid.Empty),
                Names = ["Gadgets", null, null],
                Languages = [.. languages.Select(static code => new LanguageInfo(code, code, code, code == "ar"))],
                Shape = (MultilingualShape)languages.Length,
                Calendars = [],
                TimeZone = TimeZoneInfo.Utc,
                SqlServerTimeZoneName = "UTC",
                ModifiedAt = DateTimeOffset.UnixEpoch,
                Entries = new Dictionary<string, JsonElement>(),
            };
        }

        /// <summary>A seed over a fixture document, its fields overridable.</summary>
        /// <param name="code">The code.</param>
        /// <param name="document">The embedded document's file name.</param>
        /// <param name="kind">The kind.</param>
        /// <param name="version">The version.</param>
        /// <returns>The seed.</returns>
        private static ReportSeed Seed(string code = "sm.gadgets", string document = "gadgets.json", ReportKind kind = ReportKind.List, int version = 1)
        {
            return new ReportSeed(code, "sm.SmGadget", kind, Documents + document, "Core_ReportKind_List", "Core_Report_Plural", [("Sales", ShareAccess.View)], version);
        }

        /// <summary>Composes the gadget feature, <c>sm</c>, with what the test adds.</summary>
        /// <param name="contribute">What the test adds to the feature.</param>
        /// <returns>The composed services.</returns>
        private static IServiceCollection Compose(Action<FeatureContribution> contribute)
        {
            return TestComposition.Compose(tellma => tellma.AddFeature(Feature(contribute)));
        }

        /// <summary>Composes the gadget feature, expecting composition problems.</summary>
        /// <param name="contribute">What the test adds to the feature.</param>
        /// <returns>The problems.</returns>
        private static IReadOnlyList<CompositionProblem> Problems(Action<FeatureContribution> contribute)
        {
            return TestComposition.Problems(tellma => tellma.AddFeature(Feature(contribute)));
        }

        /// <summary>Runs every check over the gadget feature with what the test adds.</summary>
        /// <param name="contribute">What the test adds to the feature.</param>
        /// <returns>The problems.</returns>
        private static Task<IReadOnlyList<CompositionProblem>> CheckAsync(Action<FeatureContribution> contribute)
        {
            return TestComposition.CheckAsync(tellma => tellma.AddFeature(Feature(contribute)));
        }

        /// <summary>The gadget feature, <c>sm</c>: the gadget, the gizmo and the sprocket it references, and what the test adds.</summary>
        /// <param name="contribute">What the test adds to the feature.</param>
        /// <returns>The feature.</returns>
        private static TestFeature<Tag.D> Feature(Action<FeatureContribution> contribute)
        {
            return StackModel.Feature<GadgetService<SmGadget>>(contribution => contribute(contribution.Entity<SmGizmo>().Entity<SmSprocket>()));
        }

        /// <summary>The composition record of composed services.</summary>
        /// <param name="services">The services.</param>
        /// <returns>The record.</returns>
        private static TellmaCompositionRecord Record(IServiceCollection services)
        {
            return (TellmaCompositionRecord)services.Single(static descriptor => descriptor.ServiceType == typeof(TellmaCompositionRecord)).ImplementationInstance!;
        }
    }
}
