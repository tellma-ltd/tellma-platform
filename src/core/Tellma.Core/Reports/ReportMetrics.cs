// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Diagnostics.Metrics;
using Tellma.Core.Abstractions.Reports;

namespace Tellma.Core.Reports
{
    // The instruments are spec 0033 §14's run and export rows.
    /// <summary>
    ///     The report engine's instruments on the core meter: each run's duration and rows, the runs
    ///     cancelled, and each export's duration. No instrument carries a tenant, a user or a report;
    ///     those are span tags and log properties. One per process.
    /// </summary>
    internal sealed class ReportMetrics
    {
        /// <summary>The source tag of a stored report.</summary>
        public const string StoredSource = "stored";

        /// <summary>The source tag of an inline report.</summary>
        public const string InlineSource = "inline";

        /// <summary>The source tag of a coded report.</summary>
        public const string CodedSource = "coded";

        /// <summary>The outcome tag of a run that answered.</summary>
        public const string Ok = "ok";

        /// <summary>The outcome tag of a run that failed.</summary>
        public const string Error = "error";

        /// <summary>The outcome tag of a run the caller cancelled.</summary>
        public const string Cancelled = "cancelled";

        /// <summary>The mode tag of an export written in its request.</summary>
        public const string SyncMode = "sync";

        /// <summary>The mode tag of an export written in a background job.</summary>
        public const string BackgroundMode = "background";

        /// <summary>Each run's duration in seconds.</summary>
        private readonly Histogram<double> _duration;

        /// <summary>The rows each run returned.</summary>
        private readonly Histogram<long> _rows;

        /// <summary>The runs cancelled.</summary>
        private readonly Counter<long> _cancelled;

        /// <summary>Each completed export's duration in seconds.</summary>
        private readonly Histogram<double> _export;

        /// <summary>Creates the instruments.</summary>
        /// <param name="meterFactory">The host's meter factory, which owns the meter's lifetime.</param>
        public ReportMetrics(IMeterFactory meterFactory)
        {
            ArgumentNullException.ThrowIfNull(meterFactory);

            Meter meter = meterFactory.Create(ReportTelemetryNames.MeterName);
            _duration = meter.CreateHistogram<double>(ReportTelemetryNames.RunDuration, "s", "Duration of each report run, by kind, source and outcome.");
            _rows = meter.CreateHistogram<long>(ReportTelemetryNames.Rows, "{row}", "Rows each report run read, by kind: a table's rows, or a pivot's leaf rows.");
            _cancelled = meter.CreateCounter<long>(ReportTelemetryNames.Cancelled, "{run}", "Report runs the caller cancelled.");
            _export = meter.CreateHistogram<double>(ReportTelemetryNames.ExportDuration, "s", "Duration of each completed report export, by kind and mode.");
        }

        /// <summary>The kind tag's value of a kind: its name in lower case.</summary>
        /// <param name="kind">The kind.</param>
        /// <returns>The tag's value.</returns>
        public static string KindName(ReportKind kind)
        {
            return kind switch
            {
                ReportKind.List => "list",
                ReportKind.Summary => "summary",
                ReportKind.Pivot => "pivot",
                ReportKind.Chart => "chart",
                _ => throw new ArgumentOutOfRangeException(nameof(kind), kind, "The kind is not a report kind."),
            };
        }

        /// <summary>Records one run's duration.</summary>
        /// <param name="kind">The report's kind; null when the run ended before it was known.</param>
        /// <param name="source">The source tag: <see cref="StoredSource" />, <see cref="InlineSource" /> or <see cref="CodedSource" />.</param>
        /// <param name="outcome">The outcome tag: <see cref="Ok" />, <see cref="Error" /> or <see cref="Cancelled" />.</param>
        /// <param name="elapsed">How long the run took.</param>
        public void RecordRun(ReportKind? kind, string source, string outcome, TimeSpan elapsed)
        {
            _duration.Record(
                elapsed.TotalSeconds,
                new KeyValuePair<string, object?>(ReportTelemetryNames.KindTag, kind is ReportKind known ? KindName(known) : null),
                new KeyValuePair<string, object?>(ReportTelemetryNames.SourceTag, source),
                new KeyValuePair<string, object?>(ReportTelemetryNames.OutcomeTag, outcome));
        }

        /// <summary>Records the rows one run returned.</summary>
        /// <param name="kind">The report's kind.</param>
        /// <param name="rows">The rows.</param>
        public void RecordRows(ReportKind kind, int rows)
        {
            _rows.Record(rows, new KeyValuePair<string, object?>(ReportTelemetryNames.KindTag, KindName(kind)));
        }

        /// <summary>Records a completed export's duration.</summary>
        /// <param name="kind">The report's kind.</param>
        /// <param name="mode">How it ran: <see cref="SyncMode" /> or <see cref="BackgroundMode" />.</param>
        /// <param name="elapsed">How long it took.</param>
        public void RecordExport(ReportKind kind, string mode, TimeSpan elapsed)
        {
            _export.Record(
                elapsed.TotalSeconds,
                new KeyValuePair<string, object?>(ReportTelemetryNames.KindTag, KindName(kind)),
                new KeyValuePair<string, object?>(ReportTelemetryNames.ModeTag, mode));
        }

        /// <summary>Counts one run the caller cancelled.</summary>
        public void RecordCancelled()
        {
            _cancelled.Add(1);
        }
    }
}
