// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Logging;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Notifications;
using Tellma.Core.Abstractions.Support;

namespace Tellma.Core.Support
{
    // The support requests' stack service's constructor is public, so it names only public types; the
    // platform's internal collaborators reach it through this one public bundle, which only the
    // platform can build, as the reports' stack does.
    /// <summary>
    ///     What the support requests' stack service needs from the platform beyond its pipeline and
    ///     its scope: the options, the version it stamps, the instrument and the log. One per process.
    /// </summary>
    public sealed class SupportRequestServiceDependencies
    {
        /// <summary>Gathers the collaborators.</summary>
        /// <param name="options">The support options, bound once for the process.</param>
        /// <param name="notifications">The notification options, whose recipient cap the notices are split by.</param>
        /// <param name="versions">The deployment's versions, whose distribution version a request stores.</param>
        /// <param name="metrics">The support instrument.</param>
        /// <param name="logger">The support log.</param>
        /// <exception cref="ArgumentNullException">An argument is null.</exception>
        internal SupportRequestServiceDependencies(
            SupportOptions options, NotificationsOptions notifications, DeploymentVersions versions, SupportMetrics metrics, ILogger logger)
        {
            Options = options ?? throw new ArgumentNullException(nameof(options));
            Notifications = notifications ?? throw new ArgumentNullException(nameof(notifications));
            Versions = versions ?? throw new ArgumentNullException(nameof(versions));
            Metrics = metrics ?? throw new ArgumentNullException(nameof(metrics));
            Logger = logger ?? throw new ArgumentNullException(nameof(logger));
        }

        /// <summary>The support options.</summary>
        internal SupportOptions Options { get; }

        /// <summary>The notification options.</summary>
        internal NotificationsOptions Notifications { get; }

        /// <summary>The deployment's versions.</summary>
        internal DeploymentVersions Versions { get; }

        /// <summary>The support instrument.</summary>
        internal SupportMetrics Metrics { get; }

        /// <summary>The support log, in the <c>Tellma.Core.Support</c> category.</summary>
        internal ILogger Logger { get; }
    }
}
