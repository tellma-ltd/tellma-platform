// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Tellma.Core.Abstractions.Dashboards;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Composition;
using Tellma.Core.Reports;

namespace Tellma.Core.Dashboards
{
    /// <summary>
    ///     Registers what the stored dashboards' stack needs beyond <see cref="CoreFeature" />'s
    ///     contribution: its options, bound from <c>Tellma:Dashboards</c> and validated by the
    ///     startup gate; the read-through the reports' runs and deletes reach dashboards through; and
    ///     the service's collaborators.
    /// </summary>
    internal static class DashboardsComposition
    {
        /// <summary>Registers the options, the read-through and the service's collaborators.</summary>
        /// <param name="services">The composition's services.</param>
        /// <param name="options">The options registrar, whose bindings the startup gate validates.</param>
        public static void Register(IServiceCollection services, OptionsRegistrar options)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentNullException.ThrowIfNull(options);

            // --- The options, through the gate's validation: a value out of range fails startup ---
            options.Bind<DashboardOptions>(DashboardOptions.SectionPath, CoreFeature.FeatureName);

            // --- The read-through, one per scope: it answers for the scope's caller (spec 0035 §6.3) ---
            services.TryAddScoped<IDashboardReadThrough, DashboardReadThrough>();

            // --- The service's bundle, one per process: the reports' title renderer writes the default title ---
            services.TryAddSingleton(static provider => new DashboardServiceDependencies(
                provider.GetRequiredService<ReportServiceDependencies>().Titles,
                provider.GetRequiredService<IEntityMetadataProvider>()));
        }
    }
}
