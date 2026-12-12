// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Logging;

namespace Tellma.Core.Assignments
{
    /// <summary>Source-generated log messages of the assignment writer.</summary>
    /// <remarks>
    ///     The tenant's and the acting user's ids reach these events through the log scope, never as
    ///     parameters.
    /// </remarks>
    internal static partial class AssignmentsLog
    {
        /// <summary>The category of the assignment writer's events.</summary>
        public const string Category = "Tellma.Core.Assignments";

        /// <summary>A committed statement's outcome: what it did, to which resource's targets, and how many rows it wrote.</summary>
        /// <param name="logger">The logger.</param>
        /// <param name="operation">The statement: <c>assign</c>, <c>complete</c>, <c>withdraw</c> or <c>delete</c>.</param>
        /// <param name="resource">The targets' entity name.</param>
        /// <param name="written">The rows it inserted, closed or deleted.</param>
        /// <param name="handed">Of an assign, the open rows it handed on.</param>
        [LoggerMessage(
            EventName = "AssignmentsWritten",
            Level = LogLevel.Debug,
            Message = "The {Operation} of {Resource} assignments wrote {Written} rows and handed on {Handed}.")]
        public static partial void AssignmentsWritten(ILogger logger, string operation, string resource, int written, int handed);

        /// <summary>
        ///     The <c>assignments.changed</c> event after a committed batch failed; the rows are
        ///     committed, and the clients catch up on their next read.
        /// </summary>
        /// <param name="logger">The logger.</param>
        /// <param name="exception">The failure.</param>
        [LoggerMessage(
            EventName = "AssignmentsEventFailed",
            Level = LogLevel.Warning,
            Message = "The assignments event after a committed batch of assignments failed; clients catch up on their next read.")]
        public static partial void AssignmentsEventFailed(ILogger logger, Exception exception);
    }
}
