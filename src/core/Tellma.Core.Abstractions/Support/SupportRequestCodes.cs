// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Support
{
    /// <summary>
    ///     The <c>SupportRequests.*</c> validation codes a support request's <c>submit</c> refuses with.
    ///     Each renders from Core's resource its dots make (<c>SupportRequests_DailyLimit</c>).
    /// </summary>
    public static class SupportRequestCodes
    {
        /// <summary>The deployment does not accept support requests. At the body's root.</summary>
        public const string Disabled = "SupportRequests.Disabled";

        /// <summary>
        ///     The sender already sent the most requests a user may send since midnight in the tenant's
        ///     zone, whether the validation counted it or the persist re-counted it under the sender's
        ///     lock. At the body's root. No arguments.
        /// </summary>
        public const string DailyLimit = "SupportRequests.DailyLimit";

        /// <summary>
        ///     A trace id is not 32 lowercase hexadecimal characters, or the body names more than twenty.
        ///     At the trace id's index. Arguments: <c>max</c>.
        /// </summary>
        public const string TraceId = "SupportRequests.TraceId";

        /// <summary>
        ///     The diagnostic document is not an object of the support dump format, or its page data
        ///     flag differs from the body's. At the document.
        /// </summary>
        public const string DumpInvalid = "SupportRequests.DumpInvalid";

        /// <summary>The diagnostic document is over its size limit. At the document. Arguments: <c>maxBytes</c>.</summary>
        public const string DumpTooLarge = "SupportRequests.DumpTooLarge";
    }
}
