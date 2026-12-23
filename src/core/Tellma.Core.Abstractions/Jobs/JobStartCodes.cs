// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Jobs
{
    /// <summary>
    ///     The codes a route that starts background work as its caller refuses the work with, before
    ///     anything is written or queued. Each is a resource key the client renders.
    /// </summary>
    public static class JobStartCodes
    {
        /// <summary>
        ///     The work reads or writes under a securable that asks for a recent sign-in, which no
        ///     background run has: it runs only while its caller waits. Arguments: <c>resource</c> and
        ///     <c>action</c>, the securable.
        /// </summary>
        public const string InteractiveRequired = "Jobs.InteractiveRequired";
    }
}
