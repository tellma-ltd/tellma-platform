// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Support
{
    /// <summary>
    ///     The names of the support requests' instrument and its tags. The provider's alert keys on
    ///     these strings, so they never change.
    /// </summary>
    /// <remarks>
    ///     Both tags take a boolean. The tenant and the user are never tags; they go to the log scope.
    /// </remarks>
    public static class SupportTelemetryNames
    {
        /// <summary>The meter every Core instrument is created on.</summary>
        public const string MeterName = "Tellma.Core";

        /// <summary>
        ///     Counter (<c>{request}</c>): support requests stored, one per committed submit. Tagged
        ///     <see cref="ScreenshotTag" /> and <see cref="PageDataTag" />.
        /// </summary>
        public const string Requests = "tellma.support.requests";

        /// <summary>Whether the request carries a screenshot.</summary>
        public const string ScreenshotTag = "screenshot";

        /// <summary>Whether the request's diagnostic document carries the data the page showed.</summary>
        public const string PageDataTag = "page_data";
    }
}
