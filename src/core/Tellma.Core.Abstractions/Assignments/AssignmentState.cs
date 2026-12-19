// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Assignments
{
    /// <summary>
    ///     Where an assignment stands, stored by name. A target has at most one <see cref="Open" />
    ///     assignment; every other state is terminal, so nothing reopens a row.
    /// </summary>
    public enum AssignmentState
    {
        /// <summary>The target's current assignment: the assignee holds the work.</summary>
        Open,

        /// <summary>The next assignment of the same target replaced it.</summary>
        Handed,

        /// <summary>The work is done: the target was posted, approved or closed.</summary>
        Completed,

        /// <summary>The assignment was recalled or cancelled.</summary>
        Withdrawn,
    }
}
