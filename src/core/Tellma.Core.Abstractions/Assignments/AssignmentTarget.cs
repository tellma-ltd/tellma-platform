// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Assignments
{
    /// <summary>
    ///     One row of a context's stack that <see cref="BatchAssignments.Assign(IReadOnlyList{AssignmentTarget}, int, string?)" />
    ///     hands on, with how its assignment reads.
    /// </summary>
    /// <param name="TargetId">The row's id; positive.</param>
    /// <param name="Caption">How the assignment reads in the assignee's list; null for the default.</param>
    public sealed record AssignmentTarget(long TargetId, AssignmentCaption? Caption = null);
}
