// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Assignments
{
    /// <summary>
    ///     The names of the assignment instruments and their tags, on the platform's
    ///     <see cref="MeterName" /> meter. Dashboards and alerts key on these strings, so they never
    ///     change. Every tag takes a closed set of values; the tenant and the user are never tags.
    /// </summary>
    public static class AssignmentsTelemetryNames
    {
        /// <summary>The meter every Core instrument is created on.</summary>
        public const string MeterName = "Tellma.Core";

        /// <summary>
        ///     Counter (<c>{assignment}</c>): assignment rows a committed write inserted, closed or
        ///     deleted. Tagged <see cref="OperationTag" /> and <see cref="ResourceTag" />.
        /// </summary>
        public const string Written = "tellma.assignments.written";

        /// <summary>Counter (<c>{summary}</c>): summaries read, each one call of the tray's or the home lists' summary. Untagged.</summary>
        public const string Summaries = "tellma.assignments.summaries";

        /// <summary>
        ///     The operation tag: <see cref="AssignOperation" />, <see cref="HandOffOperation" />,
        ///     <see cref="CompleteOperation" />, <see cref="WithdrawOperation" /> or
        ///     <see cref="DeleteOperation" />.
        /// </summary>
        public const string OperationTag = "op";

        /// <summary>The resource tag: the target's entity name, one of the assignable stacks' resources.</summary>
        public const string ResourceTag = "resource";

        /// <summary>The operation of a row inserted for a target that had no open assignment.</summary>
        public const string AssignOperation = "assign";

        /// <summary>The operation of a row inserted for a target whose open assignment it replaced.</summary>
        public const string HandOffOperation = "hand-off";

        /// <summary>The operation of an open row completed.</summary>
        public const string CompleteOperation = "complete";

        /// <summary>The operation of an open row withdrawn.</summary>
        public const string WithdrawOperation = "withdraw";

        /// <summary>The operation of a row, in any state, deleted with its target.</summary>
        public const string DeleteOperation = "delete";
    }
}
