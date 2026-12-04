// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Notifications;
using Tellma.Core.Abstractions.Support;
using Tellma.Core.Composition;

namespace Tellma.Core.Support
{
    /// <summary>
    ///     Registers what the support requests' stack needs beyond <see cref="CoreFeature" />'s
    ///     contribution: its options, bound from <c>Tellma:Support</c> and validated by the startup
    ///     gate, which every host reads (the web host's distribution document among them); the
    ///     instrument; and the service's collaborators.
    /// </summary>
    internal static class SupportComposition
    {
        /// <summary>Registers the options, the instrument and the service's collaborators.</summary>
        /// <param name="services">The composition's services.</param>
        /// <param name="options">The options registrar, whose bindings the startup gate validates.</param>
        public static void Register(IServiceCollection services, OptionsRegistrar options)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentNullException.ThrowIfNull(options);

            // --- The options, through the gate's validation: a value out of range fails startup ---
            options.Bind<SupportOptions>(SupportOptions.SectionPath, CoreFeature.FeatureName);

            // --- The instrument, on the host's meter factory ---
            _ = services.AddMetrics();
            services.TryAddSingleton<SupportMetrics>();

            // --- The service's bundle, one per process: its collaborators are all singletons ---
            // A factory, so the container's build-time validation leaves the options to the gate.
            services.TryAddSingleton(static provider => new SupportRequestServiceDependencies(
                provider.GetRequiredService<IOptions<SupportOptions>>().Value,
                provider.GetRequiredService<IOptions<NotificationsOptions>>().Value,
                provider.GetRequiredService<DeploymentVersions>(),
                provider.GetRequiredService<SupportMetrics>(),
                provider.GetRequiredService<ILoggerFactory>().CreateLogger(SupportLog.Category)));
        }
    }
}
