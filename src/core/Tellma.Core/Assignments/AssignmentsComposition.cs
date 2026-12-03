// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Composition;

namespace Tellma.Core.Assignments
{
    /// <summary>
    ///     Registers what assignments need beyond <see cref="CoreFeature" />'s contribution: the
    ///     options, bound from <c>Tellma:Assignments</c> and validated by the startup gate, the
    ///     writer's instrument, one per process, and the check that every assignable entity has a
    ///     stack an assignment can link to.
    /// </summary>
    internal static class AssignmentsComposition
    {
        /// <summary>Registers the options, the instrument and the assignments check.</summary>
        /// <param name="services">The composition's services.</param>
        /// <param name="record">The realised composition, which keeps the check among its built-in checks.</param>
        /// <param name="options">The options registrar, whose bindings the startup gate validates.</param>
        public static void Register(IServiceCollection services, TellmaCompositionRecord record, OptionsRegistrar options)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentNullException.ThrowIfNull(record);
            ArgumentNullException.ThrowIfNull(options);

            // --- The options, through the gate's validation: a value out of range fails startup ---
            options.Bind<AssignmentsOptions>(AssignmentsOptions.SectionPath, CoreFeature.FeatureName);

            // --- The writer's instrument, one per process ---
            _ = services.AddSingleton<AssignmentsMetrics>();

            // --- The assignments check, after the built-in checks registered before it ---
            AssignmentsCheck check = new();
            record.BuiltInChecks.Add(check);
            _ = services.AddSingleton<IStartupCheck>(check);
        }
    }
}
