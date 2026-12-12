// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Reports
{
    /// <summary>
    ///     The names of the report engine's instruments, tags and span. A tag carries a kind, a source
    ///     or an outcome, never a tenant, a user or a report, which belong to the span and the log.
    /// </summary>
    public static class ReportTelemetryNames
    {
        /// <summary>The meter every instrument below is created on.</summary>
        public const string MeterName = "Tellma.Core";

        /// <summary>The activity source the run span is started on.</summary>
        public const string ActivitySourceName = "Tellma.Core";

        /// <summary>Histogram of each run's duration in seconds, by kind, source and outcome.</summary>
        public const string RunDuration = "tellma.reports.run.duration";

        /// <summary>Histogram of the rows each run returned, by kind.</summary>
        public const string Rows = "tellma.reports.rows";

        /// <summary>Counter of the runs the caller cancelled.</summary>
        public const string Cancelled = "tellma.reports.cancelled";

        /// <summary>Histogram of each completed export's duration in seconds, by kind and mode.</summary>
        public const string ExportDuration = "tellma.reports.export.duration";

        /// <summary>The tag of how an export ran: <c>sync</c> in its request, or <c>background</c> in a job.</summary>
        public const string ModeTag = "mode";

        /// <summary>The tag of the report's kind: <c>list</c>, <c>summary</c>, <c>pivot</c> or <c>chart</c>.</summary>
        public const string KindTag = "kind";

        /// <summary>The tag of where the report came from: <c>stored</c>, <c>inline</c> or <c>coded</c>.</summary>
        public const string SourceTag = "source";

        /// <summary>The tag of how the run ended: <c>ok</c>, <c>error</c> or <c>cancelled</c>.</summary>
        public const string OutcomeTag = "outcome";

        /// <summary>The name of a run's span.</summary>
        public const string RunActivity = "report run";

        /// <summary>The span tag of a stored report's id.</summary>
        public const string IdActivityTag = "report.id";

        /// <summary>The span tag of a coded report's key.</summary>
        public const string KeyActivityTag = "report.key";

        /// <summary>The span tag of an inline report's name; empty for an unnamed one.</summary>
        public const string InlineActivityTag = "report.inline";

        /// <summary>The span tag of the report's kind.</summary>
        public const string KindActivityTag = "report.kind";
    }
}
