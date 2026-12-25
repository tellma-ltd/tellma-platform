// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Assignments
{
    /// <summary>What one assignment statement did.</summary>
    /// <param name="Counts">The rows it wrote, per resource it named, in resource order.</param>
    /// <param name="UserIds">The distinct users whose assignments it changed, which the event after the commit reaches.</param>
    internal sealed record AssignmentOutcome(IReadOnlyList<AssignmentCount> Counts, IReadOnlyList<int> UserIds);

    /// <summary>The rows one assignment statement wrote for the targets of one resource.</summary>
    /// <param name="Resource">The targets' entity name.</param>
    /// <param name="Written">The rows it inserted, closed or deleted.</param>
    /// <param name="Handed">Of an assign, the open rows it handed on; 0 for any other statement.</param>
    internal sealed record AssignmentCount(string Resource, int Written, int Handed);
}
