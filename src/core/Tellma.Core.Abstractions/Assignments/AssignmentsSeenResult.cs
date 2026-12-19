// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Assignments
{
    /// <summary>What marking the tray seen stored: from then on, no open row assigned before it is new.</summary>
    /// <remarks>
    ///     An <see cref="AssignmentsSummary" /> whose <see cref="AssignmentsSummary.SeenAt" /> is at or
    ///     after <see cref="SeenAt" /> was read after the mark committed, so it already counts no row
    ///     the mark covered as new.
    /// </remarks>
    /// <param name="SeenAt">The seen stamp the mark wrote, the database's clock at the time.</param>
    public sealed record AssignmentsSeenResult(DateTimeOffset SeenAt);
}
