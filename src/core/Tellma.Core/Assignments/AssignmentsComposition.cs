// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Realtime;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Composition;
using Tellma.Core.Crud;

namespace Tellma.Core.Assignments
{
    /// <summary>
    ///     Registers what assignments need beyond <see cref="CoreFeature" />'s contribution: the
    ///     options, bound from <c>Tellma:Assignments</c> and validated by the startup gate, the
    ///     instruments, one per process, the stack service's collaborators, one per scope, and the
    ///     check that every assignable entity has a stack an assignment can link to.
    /// </summary>
    internal static class AssignmentsComposition
    {
        /// <summary>Registers the options, the instruments, the stack service's collaborators and the assignments check.</summary>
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

            // --- The instruments, one per process ---
            _ = services.AddSingleton<AssignmentsMetrics>();

            // --- The stack service's bundle, one per scope: the request context, the frames and the publisher are the scope's ---
            // A factory, so the container's build-time validation leaves the options to the gate.
            services.TryAddScoped(static provider => new AssignmentServiceDependencies(
                provider.GetRequiredService<IGuardedBatchRunner>(),
                provider.GetRequiredService<IRequestContextAccessor>(),
                provider.GetRequiredService<WriteFrames>(),
                provider.GetRequiredService<IClientEventPublisher>(),
                provider.GetRequiredService<IStackRegistry>(),
                provider.GetRequiredService<IEntityMetadataProvider>(),
                provider.GetRequiredService<IQueryexSchemaProvider>(),
                provider.GetRequiredService<IOptions<AssignmentsOptions>>(),
                provider.GetRequiredService<AssignmentsMetrics>()));

            // --- The assignments check, after the built-in checks registered before it ---
            AssignmentsCheck check = new();
            record.BuiltInChecks.Add(check);
            _ = services.AddSingleton<IStartupCheck>(check);
        }
    }
}
