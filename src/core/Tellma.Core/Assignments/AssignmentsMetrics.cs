// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Diagnostics.Metrics;
using Tellma.Core.Abstractions.Assignments;

namespace Tellma.Core.Assignments
{
    /// <summary>
    ///     The assignments' instruments on the core meter: the rows a committed write inserted, closed
    ///     or deleted, by operation and resource; and the summaries read. No instrument carries a
    ///     tenant or a user.
    /// </summary>
    internal sealed class AssignmentsMetrics
    {
        /// <summary>Rows written, by operation and resource.</summary>
        private readonly Counter<long> _written;

        /// <summary>Summaries read.</summary>
        private readonly Counter<long> _summaries;

        /// <summary>Creates the instruments.</summary>
        /// <param name="meterFactory">The host's meter factory, which owns the meter's lifetime.</param>
        public AssignmentsMetrics(IMeterFactory meterFactory)
        {
            ArgumentNullException.ThrowIfNull(meterFactory);

            Meter meter = meterFactory.Create(AssignmentsTelemetryNames.MeterName);
            _written = meter.CreateCounter<long>(
                AssignmentsTelemetryNames.Written,
                "{assignment}",
                "Assignment rows a committed write inserted, closed or deleted, by operation and resource.");
            _summaries = meter.CreateCounter<long>(
                AssignmentsTelemetryNames.Summaries,
                "{summary}",
                "Assignment summaries read, each one call of the tray's or the home lists' summary.");
        }

        /// <summary>Records one summary read.</summary>
        public void RecordSummary()
        {
            _summaries.Add(1);
        }

        /// <summary>Records the rows one committed statement wrote; nothing when it wrote none.</summary>
        /// <param name="operation">The operation, one of <see cref="AssignmentsTelemetryNames" />' operation values.</param>
        /// <param name="resource">The targets' entity name.</param>
        /// <param name="rows">The rows written.</param>
        public void RecordWritten(string operation, string resource, int rows)
        {
            ArgumentNullException.ThrowIfNull(operation);
            ArgumentNullException.ThrowIfNull(resource);
            if (rows > 0)
            {
                _written.Add(
                    rows,
                    new KeyValuePair<string, object?>(AssignmentsTelemetryNames.OperationTag, operation),
                    new KeyValuePair<string, object?>(AssignmentsTelemetryNames.ResourceTag, resource));
            }
        }
    }
}
