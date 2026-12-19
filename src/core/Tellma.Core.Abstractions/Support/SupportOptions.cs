// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.ComponentModel.DataAnnotations;

namespace Tellma.Core.Abstractions.Support
{
    /// <summary>
    ///     Support requests, bound from <c>Tellma:Support</c> and validated by the startup gate. The
    ///     web client learns whether they are on from the distribution document.
    /// </summary>
    public sealed class SupportOptions
    {
        /// <summary>The configuration section the options bind from.</summary>
        public const string SectionPath = "Tellma:Support";

        /// <summary>Whether members may send support requests from inside the app; off by default.</summary>
        public bool Enabled { get; set; }

        /// <summary>How many days a support request and its screenshot are kept; from 1 to 365, 30 by default.</summary>
        [Range(1, 365)]
        public int RetentionDays { get; set; } = 30;

        /// <summary>
        ///     How many support requests one user may send a day, counted from midnight in the tenant's
        ///     zone; from 1 to 1,000, 20 by default.
        /// </summary>
        [Range(1, 1000)]
        public int MaxRequestsPerUserPerDay { get; set; } = 20;
    }
}
