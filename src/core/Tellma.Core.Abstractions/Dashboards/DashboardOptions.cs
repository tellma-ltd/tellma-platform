// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.ComponentModel.DataAnnotations;

namespace Tellma.Core.Abstractions.Dashboards
{
    /// <summary>
    ///     The limits of dashboards, bound from <c>Tellma:Dashboards</c> and validated by the startup
    ///     gate: a value outside its range fails startup.
    /// </summary>
    public sealed class DashboardOptions
    {
        /// <summary>The configuration section the options bind from.</summary>
        public const string SectionPath = "Tellma:Dashboards";

        /// <summary>The longest refresh interval a dashboard or a widget may have, in minutes: one day.</summary>
        public const int MaxRefreshMinutes = 1_440;

        /// <summary>The shortest refresh interval a save accepts, in minutes; 1 by default, from 1 to 60.</summary>
        [Range(1, 60)]
        public int MinRefreshMinutes { get; set; } = 1;
    }
}
