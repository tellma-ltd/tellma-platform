// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Support
{
    /// <summary>What the support requests' <c>submit</c> answers once the request is stored.</summary>
    /// <param name="Id">The stored request's number.</param>
    /// <param name="AdministratorsNotified">
    ///     Whether the tenant has an administrator besides the sender, who was told of the request.
    /// </param>
    public sealed record SupportRequestReceipt(int Id, bool AdministratorsNotified);
}
