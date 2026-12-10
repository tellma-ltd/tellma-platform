// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.Text;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Client;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Composition;
using Tellma.Core.Crud;
using Tellma.Core.Reports;
using Tellma.Core.Tests.Crud;
using Tellma.Core.Tests.Infrastructure;

namespace Tellma.Core.Tests.Reports
{
    /// <summary>
    ///     The coded reports: the registry of both declaration forms, the <c>core.coded-reports</c>
    ///     startup check, the registration sugar, and the <c>codedReports</c> section of the client
    ///     metadata.
    /// </summary>
    public class CodedReportsTests
    {
        private const string Check = "core.coded-reports";

        // --- The registry, as composed ---

        [Fact]
        public async Task The_registry_lists_the_report_actions_then_the_registrations()
        {
            await using ServiceProvider provider = Compose(static contribution => contribution
                .ApiService<SmReports>()
                .CodedReport<NoArguments>("sm-ledger", "Sm_Ledger", ReportKind.Pivot, ("sm.Ledger", "Read"))
                .CodedReport<ExposureArguments>(
                    "sm-exported",
                    "Sm_Exported",
                    ReportKind.List,
                    ("sm.Exposure", "Read"),
                    exportAction: (typeof(SmReports), nameof(SmReports.ExportExposureAsync)),
                    descriptionKey: "Sm_Exported_Description"))
                .BuildServiceProvider(validateScopes: true);
            ICodedReportRegistry registry = provider.GetRequiredService<ICodedReportRegistry>();

            // --- Each report's place, securable, kind, keys and export ---
            Assert.Equal(
                [
                    ("sm-exposure", "sm", "sm-reports/exposure", new SecurableRef("sm.Exposure", "Read"), ReportKind.Summary, "Sm_Exposure", "Sm_Exposure_Description", CodedReportExport.Custom, "sm-reports/export-exposure"),
                    ("sm-aging", "sm", "sm-reports/aging", new SecurableRef("sm.Aging", "Read"), ReportKind.List, "Sm_Aging", null, CodedReportExport.Platform, null),
                    ("sm-ledger", "sm", null, new SecurableRef("sm.Ledger", "Read"), ReportKind.Pivot, "Sm_Ledger", null, CodedReportExport.None, null),
                    ("sm-exported", "sm", null, new SecurableRef("sm.Exposure", "Read"), ReportKind.List, "Sm_Exported", "Sm_Exported_Description", CodedReportExport.Custom, "sm-reports/export-exposure"),
                ],
                registry.Reports.Select(static report => (report.Key, report.Feature, report.Route, report.Securable, report.Kind, report.TitleKey, report.DescriptionKey, report.Export, report.ExportRoute)));

            // --- The parameters, in the record's order, with their types, hints and label keys ---
            Assert.Equal(
                [
                    ("AsOf", "Date", false, null, true, true, "Sm_Exposure_AsOf", null),
                    ("Gadget", "Numeric", true, "sm.SmGadget", false, false, "Sm_Exposure_Gadget", null),
                    ("Share", "Numeric", false, null, false, false, "Sm_Share", (ReportDisplay?)ReportDisplay.Percent),
                    ("State", "String", false, null, false, false, "Sm_Exposure_State", ReportDisplay.Enum),
                    ("Note", "String", false, null, false, false, "Sm_Exposure_Note", null),
                ],
                registry.Reports[0].Parameters.Select(static parameter => (parameter.Key, parameter.Type, parameter.Integer, parameter.Entity, parameter.Required, parameter.HasDefault, parameter.LabelKey, parameter.Display)));
            Assert.Equal((1, false), (registry.Reports[0].Parameters[2].Format?.Decimals, registry.Reports[0].Parameters[2].Format?.Grouping));
            Assert.Equal(["Sm_Exported_AsOf", "Sm_Exported_Gadget", "Sm_Share", "Sm_Exported_State", "Sm_Exported_Note"], registry.Reports[3].Parameters.Select(static parameter => parameter.LabelKey));
        }

        [Fact]
        public async Task A_report_is_found_by_its_exact_key()
        {
            await using ServiceProvider provider = Compose(static contribution => contribution.ApiService<SmReports>()).BuildServiceProvider(validateScopes: true);
            ICodedReportRegistry registry = provider.GetRequiredService<ICodedReportRegistry>();

            Assert.Equal("sm-reports/aging", registry.Find("sm-aging")?.Route);
            Assert.Null(registry.Find("SM-aging"));
            Assert.Null(registry.Find("sm-ledger"));
            Assert.Null(registry.Find(null!));
        }

        // --- The sugar and hand-built items ---

        [Fact]
        public void The_sugar_refuses_a_blank_key_title_key_or_securable_and_an_export_without_its_method()
        {
            FeatureContribution contribution = new();

            _ = Assert.Throws<ArgumentNullException>(() => contribution.CodedReport<NoArguments>(null!, "Sm_Title", ReportKind.List, ("sm.R", "Read")));
            _ = Assert.Throws<ArgumentException>(() => contribution.CodedReport<NoArguments>("sm-report", " ", ReportKind.List, ("sm.R", "Read")));
            _ = Assert.Throws<ArgumentException>(() => contribution.CodedReport<NoArguments>("sm-report", "Sm_Title", ReportKind.List, ("sm.R", "")));
            _ = Assert.Throws<ArgumentException>(() => contribution.CodedReport<NoArguments>("sm-report", "Sm_Title", ReportKind.List, ("sm.R", "Read"), (typeof(SmReports), " ")));
            _ = Assert.Throws<ArgumentException>(() => contribution.CodedReport<NoArguments>("sm-report", "Sm_Title", ReportKind.List, ("sm.R", "Read"), (null!, "ExportAsync")));
            Assert.Empty(contribution.Items);
        }

        [Fact]
        public void An_item_without_its_key_is_a_composition_problem()
        {
            IReadOnlyList<CompositionProblem> problems = TestComposition.Problems(static tellma => tellma
                .AddFeature(new TestFeature<Tag.A>("fixture", contribute: static contribution => contribution
                    .Add(new CodedReportContributionItem(null!, "Fixture_Title", ReportKind.List, new SecurableRef("fixture.R", "Read"), typeof(NoArguments), null, null)))));

            CompositionProblem problem = Assert.Single(problems);
            Assert.Equal("Feature 'fixture' contributes a coded report without its key, title key, securable or arguments type.", problem.Problem);
        }

        // --- core.coded-reports ---

        [Fact]
        public async Task Well_declared_reports_of_both_forms_pass()
        {
            IReadOnlyList<CompositionProblem> problems = await CheckAsync(static contribution => contribution
                .ApiService<SmReports>()
                .CodedReport<NoArguments>("sm-ledger", "Sm_Ledger", ReportKind.Pivot, ("sm.Ledger", "Read")));

            Assert.Empty(problems);
        }

        [Fact]
        public async Task A_report_off_a_routed_service_or_the_entitys_service_or_breaking_the_contract_is_refused()
        {
            IReadOnlyList<CompositionProblem> problems = await CheckAsync(static contribution => contribution
                .ApiService<MisplacedReports>()
                .EntityCompanion<SmGadget, ReportingCompanion<SmGadget>>());

            Assert.Equal(
                [
                    "The API action 'gadgets/gadget-report' (Tellma.Core.Tests.Reports.ReportingCompanion<Tellma.Core.Tests.Crud.SmGadget>.ReportAsync) declares the coded report 'sm-gadget-report' on a stack companion, which every stack it joins projects, so the key would name one report per stack.",
                    "The API action 'sm-misplaced/undeclared' (Tellma.Core.Tests.Reports.MisplacedReports.UndeclaredAsync) returns a report result but declares no coded report, so no launcher, client metadata or export knows it.",
                    "The API action 'sm-misplaced/member-only' (Tellma.Core.Tests.Reports.MisplacedReports.MemberOnlyAsync) declares the coded report 'sm-member-only' but is member-only, so it has no securable a role grants and the launcher gates it by.",
                    "The API action 'sm-misplaced/broken' (Tellma.Core.Tests.Reports.MisplacedReports.BrokenAsync) declares the coded report 'sm-broken' but breaks the report action's contract: it lacks Mutation = false, Idempotent = true, Long = true, one body, its arguments record, the result Task<ReportResult>.",
                    "The method Tellma.Core.Tests.Reports.MisplacedReports.StrayAsync declares a coded report but is no API action the platform runs.",
                ],
                problems.From(Check).Select(static problem => problem.Problem));
        }

        [Fact]
        public async Task A_key_malformed_reserved_another_features_entity_path_or_declared_twice_is_refused()
        {
            IReadOnlyList<CompositionProblem> problems = await CheckAsync(static contribution => contribution
                .ApiService<KeyedReports>()
                .CodedReport<NoArguments>("sm-repeated", "Sm_Keys", ReportKind.List, ("sm.Keys", "Read")));

            Assert.Equal(
                [
                    "The API action 'sm-keys/one-word' (Tellma.Core.Tests.Reports.KeyedReports.OneWordAsync) declares the coded report 'exposure', whose key is not lower-case words of letters and digits joined by single hyphens, at most 64 characters.",
                    "The API action 'sm-keys/reserved' (Tellma.Core.Tests.Reports.KeyedReports.ReservedAsync) declares the coded report 'signed-out', whose key is a path the platform's routes reserve.",
                    "The API action 'sm-keys/entity-path' (Tellma.Core.Tests.Reports.KeyedReports.EntityPathAsync) declares the coded report 'support-requests', whose key is the path of the entity core.SupportRequest of the feature 'core'.",
                    "The coded report 'sm-repeated' is declared more than once: The API action 'sm-keys/repeated' (Tellma.Core.Tests.Reports.KeyedReports.RepeatedAsync); The registration of the feature 'sm'.",
                ],
                problems.From(Check).Select(static problem => problem.Problem));
        }

        [Theory]
        [InlineData("sm-a")]
        [InlineData("sm-report-2")]
        [InlineData("a1-b2-c3")]
        public async Task A_well_formed_key_passes(string key)
        {
            IReadOnlyList<CompositionProblem> problems = await CheckAsync(contribution => contribution
                .CodedReport<NoArguments>(key, "Sm_Title", ReportKind.List, ("sm.Keys", "Read")));

            Assert.Empty(problems.From(Check));
        }

        [Theory]
        [InlineData("sm")]
        [InlineData("Sm-report")]
        [InlineData("sm_report")]
        [InlineData("sm--report")]
        [InlineData("sm-report-")]
        [InlineData("-sm-report")]
        [InlineData("9sm-report")]
        [InlineData("sm.report")]
        [InlineData("sm-report\n")]
        [InlineData("sm-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")]
        public async Task A_malformed_key_is_refused(string key)
        {
            CompositionProblem problem = Assert.Single((await CheckAsync(contribution => contribution
                .CodedReport<NoArguments>(key, "Sm_Title", ReportKind.List, ("sm.Keys", "Read")))).From(Check));

            Assert.Equal(
                $"The registration of the feature 'sm' declares the coded report '{key}', whose key is not lower-case words of letters and digits joined by single hyphens, at most 64 characters.",
                problem.Problem);
        }

        [Fact]
        public async Task Arguments_that_break_a_parameters_rules_are_refused()
        {
            IReadOnlyList<CompositionProblem> problems = await CheckAsync(static contribution => contribution.ApiService<BrokenReports>());

            Assert.Equal(
                [
                    "The coded report 'sm-class' takes the arguments Tellma.Core.Tests.Reports.ClassArguments, which is not a concrete positional record with one primary constructor.",
                    "The member 'Renamed' of the arguments Tellma.Core.Tests.Reports.BrokenArguments of the coded report 'sm-members' is renamed by [JsonPropertyName], so its wire name is not its key in camel case.",
                    "The member 'Extra' of the arguments Tellma.Core.Tests.Reports.BrokenArguments of the coded report 'sm-members' has no primary-constructor parameter, so it is no parameter of the report.",
                    "The parameter 'Count' of the arguments Tellma.Core.Tests.Reports.BrokenArguments of the coded report 'sm-members' is of the type int, which cannot be omitted.",
                    "The parameter 'Tags' of the arguments Tellma.Core.Tests.Reports.BrokenArguments of the coded report 'sm-members' is of the type int[], which no report parameter type holds.",
                    "The parameter 'Name' of the arguments Tellma.Core.Tests.Reports.BrokenArguments of the coded report 'sm-members' names the entity 'sm.SmGadget' but is not numeric, so it holds no entity's key.",
                    "The parameter 'Shown' of the arguments Tellma.Core.Tests.Reports.BrokenArguments of the coded report 'sm-members' names the display 'sparkline', which is no report display.",
                    "The parameter 'Styled' of the arguments Tellma.Core.Tests.Reports.BrokenArguments of the coded report 'sm-members' names the date style 'short', which is no report date style.",
                    "The parameter 'Picked' of the arguments Tellma.Core.Tests.Reports.BrokenArguments of the coded report 'sm-members' lists choice values and choice label keys that are not parallel.",
                    "The parameter 'Dated' of the coded report 'sm-members' has a display or format the report rules refuse: Report.DisplayIncompatible at 'display' (display: date, type: Numeric).",
                    "The parameter 'Owner' of the coded report 'sm-members' names the entity 'sm.Nothing', which is not a top-level entity whose stack serves queries.",
                    "The parameter 'code' of the arguments Tellma.Core.Tests.Reports.CaseArguments of the coded report 'sm-cases' has a key that differs from another parameter's only in case.",
                    "The arguments Tellma.Core.Tests.Reports.ManyArguments of the coded report 'sm-many' declare 21 parameters, more than the 20 a report takes.",
                    "The parameter 'Größe' of the arguments Tellma.Core.Tests.Reports.AccentedArguments of the coded report 'sm-accented' has a key that is not a letter followed by up to 63 letters, digits and underscores.",
                    "The coded report 'sm-unexported' exports through Tellma.Core.Tests.Reports.BrokenReports.NotAnAction, which is no API action the platform runs.",
                    "The coded report 'sm-misexported' exports through the API action 'sm-broken/bad-export' (Tellma.Core.Tests.Reports.BrokenReports.BadExportAsync), which is not declared Mutation = false, Idempotent = true and Long = true; is not hidden from the agents' tools; does not return an ExportOutcome; does not take the report's arguments, Tellma.Core.Tests.Reports.NoArguments; is not secured by the report's resource and action, sm.Broken and Read.",
                ],
                problems.From(Check).Select(static problem => problem.Problem));
        }

        [Fact]
        public async Task A_report_on_the_entitys_own_service_passes_and_is_routed_under_the_entity()
        {
            IReadOnlyList<CompositionProblem> problems = await CheckAsync<ReportingGadgetService>(static _ => { });
            await using ServiceProvider provider = Compose<ReportingGadgetService>(static _ => { }).BuildServiceProvider(validateScopes: true);

            Assert.Empty(problems);
            CodedReportDescriptor report = Assert.Single(provider.GetRequiredService<ICodedReportRegistry>().Reports);
            Assert.Equal(("sm-gadget-totals", "sm", "gadgets/gadget-totals", new SecurableRef("sm.SmGadget", "Totals")), (report.Key, report.Feature, report.Route, report.Securable));
        }

        [Fact]
        public async Task A_refused_report_is_left_out_of_the_list_its_lookups_its_actions_and_the_metadata()
        {
            // --- Two well-declared reports beside a refusal of every kind: placement, contract, key, parameters, export ---
            await using ServiceProvider provider = Compose(static contribution => contribution
                .ApiService<SmReports>()
                .ApiService<MisplacedReports>()
                .ApiService<KeyedReports>()
                .ApiService<BrokenReports>()
                .EntityCompanion<SmGadget, ReportingCompanion<SmGadget>>()
                .CodedReport<NoArguments>("sm-repeated", "Sm_Keys", ReportKind.List, ("sm.Keys", "Read"))
                .CodedReport<BrokenArguments>("sm-registered", "Sm_Registered", ReportKind.List, ("sm.Registered", "Read")))
                .BuildServiceProvider(validateScopes: true);
            CodedReportRegistry registry = provider.GetRequiredService<CodedReportRegistry>();

            // --- Only the two are listed or found; every refused key, a repeated one's every declaration included, is not ---
            Assert.NotEmpty(registry.Problems);
            Assert.Equal(["sm-exposure", "sm-aging"], registry.Reports.Select(static report => report.Key));
            Assert.All(
                ["sm-gadget-report", "sm-member-only", "sm-broken", "exposure", "signed-out", "support-requests", "sm-repeated", "sm-class", "sm-members", "sm-cases", "sm-many", "sm-accented", "sm-unexported", "sm-misexported", "sm-registered"],
                key => Assert.Null(registry.Find(key)));

            // --- The interceptor meets only the two actions ---
            StackRegistry stacks = provider.GetRequiredService<StackRegistry>();
            Assert.Equal(
                ["sm-exposure", "sm-aging"],
                stacks.Services.SelectMany(static service => service.Actions)
                    .Concat(stacks.Stacks.SelectMany(static stack => stack.Actions.OfType<ApiActionDescriptor>()))
                    .Select(registry.Of)
                    .OfType<CodedReportDescriptor>()
                    .Select(static report => report.Key));

            // --- The client metadata carries the two alone ---
            ClientAssetContext context = new(provider);
            provider.GetServices<IClientAssetContributor>().OfType<CodedReportClientAssetContributor>().Single().Contribute(context);
            using var section = JsonDocument.Parse(Assert.Single(context.Sections).Json);
            Assert.Equal(["sm-exposure", "sm-aging"], section.RootElement.EnumerateArray().Select(static report => report.GetProperty("key").GetString()));
        }

        [Fact]
        public async Task A_registrations_securable_is_registered_with_the_composition()
        {
            await using ServiceProvider provider = Compose(static contribution => contribution
                .CodedReport<NoArguments>("sm-ledger", "Sm_Ledger", ReportKind.Pivot, ("sm.Ledger", "Read")))
                .BuildServiceProvider(validateScopes: true);

            Assert.NotNull(provider.GetRequiredService<ISecurableRegistry>().Find("sm.Ledger", "Read"));
        }

        // --- The client metadata ---

        [Fact]
        public async Task The_contributor_writes_every_report_in_registry_order_without_the_export_route()
        {
            await using ServiceProvider provider = Compose(static contribution => contribution
                .ApiService<SmReports>()
                .CodedReport<NoArguments>("sm-ledger", "Sm_Ledger", ReportKind.Pivot, ("sm.Ledger", "Read")))
                .BuildServiceProvider(validateScopes: true);

            // The coded reports' contributor alone: the core chunk also carries the other sections.
            ClientAssetContext context = new(provider);
            provider.GetServices<IClientAssetContributor>().OfType<CodedReportClientAssetContributor>().Single().Contribute(context);

            ClientMetadataSection section = Assert.Single(context.Sections);
            Assert.Equal(
                (ClientMetadataChunk.Core, "codedReports", /*lang=json,strict*/ """[{"key":"sm-exposure","feature":"sm","route":"sm-reports/exposure","securable":["sm.Exposure","Read"],"kind":"Summary","titleKey":"Sm_Exposure","descriptionKey":"Sm_Exposure_Description","export":"Custom","parameters":[{"key":"AsOf","type":"Date","required":true,"hasDefault":true,"labelKey":"Sm_Exposure_AsOf"},{"key":"Gadget","type":"Numeric","integer":true,"entity":"sm.SmGadget","required":false,"hasDefault":false,"labelKey":"Sm_Exposure_Gadget"},{"key":"Share","type":"Numeric","required":false,"hasDefault":false,"labelKey":"Sm_Share","display":"percent","format":{"decimals":1,"grouping":false}},{"key":"State","type":"String","required":false,"hasDefault":false,"labelKey":"Sm_Exposure_State","display":"enum","format":{"choices":[{"value":"open","labelKey":"Sm_Open"},{"value":"closed","labelKey":"Sm_Closed"}]}},{"key":"Note","type":"String","required":false,"hasDefault":false,"labelKey":"Sm_Exposure_Note"}]},{"key":"sm-aging","feature":"sm","route":"sm-reports/aging","securable":["sm.Aging","Read"],"kind":"List","titleKey":"Sm_Aging","export":"Platform","parameters":[]},{"key":"sm-ledger","feature":"sm","securable":["sm.Ledger","Read"],"kind":"Pivot","titleKey":"Sm_Ledger","export":"None","parameters":[]}]"""),
                (section.Chunk, section.Name, Encoding.UTF8.GetString(section.Json.Span)));
        }

        /// <summary>Composes the gadget feature, <c>sm</c>, whose gadgets a parameter's picker reads, with what the test adds.</summary>
        /// <param name="contribute">What the test adds to the feature.</param>
        /// <returns>The composed services.</returns>
        private static IServiceCollection Compose(Action<FeatureContribution> contribute)
        {
            return Compose<GadgetService<SmGadget>>(contribute);
        }

        /// <summary>Composes the gadget feature, <c>sm</c>, under a gadget service of the test's, with what the test adds.</summary>
        /// <typeparam name="TService">The gadget's service.</typeparam>
        /// <param name="contribute">What the test adds to the feature.</param>
        /// <returns>The composed services.</returns>
        private static IServiceCollection Compose<TService>(Action<FeatureContribution> contribute)
            where TService : class
        {
            return TestComposition.Compose(tellma => Feature<TService>(tellma, contribute));
        }

        /// <summary>Runs every check over the gadget feature, <c>sm</c>, with what the test adds.</summary>
        /// <param name="contribute">What the test adds to the feature.</param>
        /// <returns>The problems.</returns>
        private static Task<IReadOnlyList<CompositionProblem>> CheckAsync(Action<FeatureContribution> contribute)
        {
            return CheckAsync<GadgetService<SmGadget>>(contribute);
        }

        /// <summary>Runs every check over the gadget feature, <c>sm</c>, under a gadget service of the test's, with what the test adds.</summary>
        /// <typeparam name="TService">The gadget's service.</typeparam>
        /// <param name="contribute">What the test adds to the feature.</param>
        /// <returns>The problems.</returns>
        private static Task<IReadOnlyList<CompositionProblem>> CheckAsync<TService>(Action<FeatureContribution> contribute)
            where TService : class
        {
            return TestComposition.CheckAsync(tellma => Feature<TService>(tellma, contribute));
        }

        /// <summary>Adds the gadget feature: the gadget under its service, the gizmo and the sprocket it references, and what the test adds.</summary>
        /// <typeparam name="TService">The gadget's service.</typeparam>
        /// <param name="tellma">The builder.</param>
        /// <param name="contribute">What the test adds to the feature.</param>
        private static void Feature<TService>(TellmaBuilder tellma, Action<FeatureContribution> contribute)
            where TService : class
        {
            _ = tellma.AddFeature(StackModel.Feature<TService>(contribution => contribute(contribution.Entity<SmGizmo>().Entity<SmSprocket>())));
        }
    }
}
