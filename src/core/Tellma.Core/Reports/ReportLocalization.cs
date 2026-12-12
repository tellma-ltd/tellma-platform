// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Tenancy;

namespace Tellma.Core.Reports
{
    /// <summary>
    ///     The localization a report runs and renders in: the calling flow's localization scope when
    ///     one is entered, else the request's own. A background export enters the localization of the
    ///     request that started it, which its job scope's context, negotiated from stored preferences
    ///     alone, may not match.
    /// </summary>
    internal static class ReportLocalization
    {
        // Spec 0019 §12.2: a background export renders in its requester's localization. The engine
        // reads its content slot, culture and calendar here, as the layout does, so a report's
        // query, title, name order and pivot captions follow the workbook's labels rather than the
        // job scope's context.

        /// <summary>The localization a report runs in.</summary>
        /// <param name="request">The scope's request context.</param>
        /// <returns>The flow's localization scope, else the request's localization.</returns>
        public static LocalizationContext Of(RequestContext request)
        {
            ArgumentNullException.ThrowIfNull(request);
            return LocalizationScope.Current ?? request.Localization;
        }

        /// <summary>The content slot a report runs in, 1 to 3.</summary>
        /// <param name="request">The scope's request context.</param>
        /// <returns>The flow's localization scope's slot, else the request's.</returns>
        public static int Slot(RequestContext request)
        {
            ArgumentNullException.ThrowIfNull(request);
            return LocalizationScope.Current?.ContentLanguageIndex ?? request.ContentLanguageIndex;
        }
    }
}
