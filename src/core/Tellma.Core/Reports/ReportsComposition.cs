// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Composition;
using Tellma.Core.Data.Queries;
using Tellma.Core.Localization;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    /// <summary>
    ///     Registers what the stored reports' stack needs beyond <see cref="CoreFeature" />'s
    ///     contribution: its options, bound from <c>Tellma:Reports</c> and validated by the startup
    ///     gate; the read-through into dashboards, empty unless the dashboards' feature registers its
    ///     own; the report compiler and its plan cache; the service's collaborators, the
    ///     definition documents' validator among them; the report engine with its instruments; and
    ///     the coded reports' registry, results and interceptor; and the exports' layout, workbook
    ///     writer and exporter.
    /// </summary>
    internal static class ReportsComposition
    {
        /// <summary>Registers the options, the read-through, the service's collaborators, the engine, the coded reports' runtime and the exports.</summary>
        /// <param name="services">The composition's services.</param>
        /// <param name="record">The realised composition, whose features' names reserve the seeds' codes.</param>
        /// <param name="options">The options registrar, whose bindings the startup gate validates.</param>
        public static void Register(IServiceCollection services, TellmaCompositionRecord record, OptionsRegistrar options)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentNullException.ThrowIfNull(record);
            ArgumentNullException.ThrowIfNull(options);

            // --- The options, through the gate's validation: a value out of range fails startup ---
            options.Bind<ReportsOptions>(ReportsOptions.SectionPath, CoreFeature.FeatureName);

            // --- No dashboard shows a report until the dashboards' feature says otherwise ---
            services.TryAddScoped<IDashboardReadThrough, NullDashboardReadThrough>();

            // --- The compiler and its plan cache, one per process: a plan holds no viewer's part ---
            services.TryAddSingleton<ReportCompiler>();
            services.TryAddSingleton<ReportPlanCache>();

            // --- The service's bundle, one per process: its collaborators are all singletons ---
            // spec 0033 §13: a seed's code starts with its feature's name and a dot.
            string[] prefixes = [.. record.Features.Select(static feature => feature.Name + ".").Distinct(StringComparer.OrdinalIgnoreCase)];
            services.TryAddSingleton(provider => new ReportServiceDependencies(
                new ReportTitles(
                    provider.GetRequiredService<ResourceTexts>(),
                    provider.GetRequiredService<ILabelProvider>(),
                    provider.GetRequiredService<ILocalizationNegotiator>(),
                    provider.GetRequiredService<IEntityMetadataProvider>()),
                new ReportValidator(
                    provider.GetRequiredService<IStackRegistry>(),
                    provider.GetRequiredService<QueryexSchemaProvider>(),
                    provider.GetRequiredService<QueryexEngine>(),
                    provider.GetRequiredService<NamedEnums>(),
                    provider.GetRequiredService<IValueSetRegistry>(),
                    provider.GetRequiredService<IEntityMetadataProvider>(),
                    provider.GetRequiredService<ReportCompiler>()),
                prefixes,
                provider.GetRequiredService<IOptions<ReportsOptions>>()));

            // --- The engine, one per scope: it runs as the scope's caller; its instruments one per process ---
            services.TryAddSingleton<ReportMetrics>();
            services.TryAddSingleton<ReportEngineCollaborators>();
            services.TryAddScoped<ReportEngine>();
            services.TryAddScoped<IReportEngine>(static provider => provider.GetRequiredService<ReportEngine>());

            // --- Coded reports: the registry of both declaration forms, the results their methods
            // build, and the interceptor that wraps every report action (spec 0033 §11) ---
            services.TryAddSingleton<CodedReportRegistry>();
            services.TryAddSingleton<ICodedReportRegistry>(static provider => provider.GetRequiredService<CodedReportRegistry>());
            services.TryAddScoped<IReportResults, ReportResults>();
            services.TryAddEnumerable(ServiceDescriptor.Scoped<IApiActionInterceptor, CodedReportInterceptor>());

            // --- Exports (spec 0033 §12): the layout and the workbook writer, the pages' workbooks, and
            // the routes' exporter, which the public service reaches through its holder ---
            services.TryAddScoped<IReportLayout, ReportLayout>();
            services.TryAddSingleton<ReportExcelWriter>();
            services.TryAddScoped<ReportWorkbooks>();
            services.TryAddScoped<ReportExporter>();
            services.TryAddScoped(static provider => new ReportExports(provider.GetRequiredService<ReportExporter>));
        }
    }
}
