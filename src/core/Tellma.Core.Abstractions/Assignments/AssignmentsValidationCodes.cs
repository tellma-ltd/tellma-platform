// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Assignments
{
    /// <summary>
    ///     The codes a write that assigns rows is refused with, at the root, each a resource key the
    ///     client renders. Neither carries arguments.
    /// </summary>
    public static class AssignmentsValidationCodes
    {
        /// <summary>
        ///     An assignee is missing, inactive or not an individual: only an active individual member
        ///     can be assigned a row. The write that assigned it rolls back.
        /// </summary>
        public const string AssigneeInvalid = "Assignments.AssigneeInvalid";

        /// <summary>
        ///     Another write assigned the same row at the same moment, so this one rolled back; the
        ///     user retries.
        /// </summary>
        public const string Concurrent = "Assignments.Concurrent";
    }
}
