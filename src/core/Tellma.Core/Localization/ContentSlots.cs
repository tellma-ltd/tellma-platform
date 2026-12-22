// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Tenancy;

namespace Tellma.Core.Localization
{
    // Spec 0012 §5.1: one batch answers in one language, the ambient scope's before the request's.
    /// <summary>
    ///     The content slot a piece of work reads and renders in: which of a record's names names it
    ///     for the reader.
    /// </summary>
    internal static class ContentSlots
    {
        /// <summary>The reader's content slot, 1 to 3.</summary>
        /// <param name="request">The scope's request context, whose slot is 1 when it has no reader.</param>
        /// <returns>The calling flow's localization scope's slot, else the request's.</returns>
        public static int Of(RequestContext request)
        {
            ArgumentNullException.ThrowIfNull(request);
            return LocalizationScope.Current?.ContentLanguageIndex ?? request.ContentLanguageIndex;
        }
    }
}
