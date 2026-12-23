// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Identity.Services.Provisioning
{
    /// <summary>
    ///     A service-account call that cannot be answered now: the calling distribution's origin is
    ///     not among the distribution API's audiences, because the distribution is being moved to
    ///     another origin or its registration is not finished. Surfaced by the management API as a
    ///     503, since the same call succeeds once that is done.
    /// </summary>
    /// <param name="message">What the caller is told.</param>
    public sealed class DistributionMovingException(string message) : Exception(message)
    {
    }
}
