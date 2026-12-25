// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Logging;
using System.Diagnostics;
using System.Runtime.CompilerServices;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Blobs;
using Tellma.Core.Excel;

namespace Tellma.Core.Reports
{
    // Spec 0033 §12.1: an export writes a report's pages into one compact sheet. The first page is
    // read before any file exists, so a list or a summary whose count passes the export's cap is
    // refused without writing a row; a synchronous refusal names export/start when the background
    // cap is higher. A pivot or a chart always fits, since the engine already bounds it (§8.8), so
    // only a list's or a summary's rows meet the cap. The first page's count, when it is exact, is
    // the total a job's progress is a percent of (spec 0019 §12.3). The workbook lands in a scratch file the outcome owns, rewound, and its name is
    // the report's title stamped with the reader's local time (spec 0019 §4.4).
    /// <summary>Writes a report's pages as a workbook. Scoped.</summary>
    /// <param name="layout">Lays the pages out as a sheet.</param>
    /// <param name="writer">Writes the sheet as a workbook.</param>
    /// <param name="scratch">The scratch directory the workbook is written in.</param>
    /// <param name="metrics">The reports' instruments, which time each export.</param>
    /// <param name="loggerFactory">Creates the logger, under the Excel category.</param>
    internal sealed class ReportWorkbooks(IReportLayout layout, ReportExcelWriter writer, ScratchDirectory scratch, ReportMetrics metrics, ILoggerFactory loggerFactory)
    {
        /// <summary>The layout.</summary>
        private readonly IReportLayout _layout = layout ?? throw new ArgumentNullException(nameof(layout));

        /// <summary>The workbook writer.</summary>
        private readonly ReportExcelWriter _writer = writer ?? throw new ArgumentNullException(nameof(writer));

        /// <summary>The scratch directory.</summary>
        private readonly ScratchDirectory _scratch = scratch ?? throw new ArgumentNullException(nameof(scratch));

        /// <summary>The reports' instruments.</summary>
        private readonly ReportMetrics _metrics = metrics ?? throw new ArgumentNullException(nameof(metrics));

        /// <summary>The Excel logger.</summary>
        private readonly ILogger _logger = (loggerFactory ?? throw new ArgumentNullException(nameof(loggerFactory))).CreateLogger(ExcelLog.Category);

        /// <summary>Writes a report's pages as a workbook.</summary>
        /// <param name="pages">The pages, in order; a list's or a summary's first counts its rows.</param>
        /// <param name="export">How the export runs: its context, cap, remedy, mode and progress.</param>
        /// <param name="cancellationToken">Stops the export between rows.</param>
        /// <returns>The workbook over its scratch file, rewound.</returns>
        /// <exception cref="LimitExceededException">A list's or a summary's rows exceed the export's cap, or a pivot's sheet a worksheet.</exception>
        public async Task<ExportOutcome> WriteAsync(IAsyncEnumerable<ReportResult> pages, ReportWorkbookRun export, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(pages);
            ArgumentNullException.ThrowIfNull(export);

            long started = Stopwatch.GetTimestamp();
            IAsyncEnumerator<ReportResult> enumerator = pages.GetAsyncEnumerator(cancellationToken);
            FileStream? file = null;
            try
            {
                // --- The first page, its count refused past the cap before any file exists ---
                if (!await enumerator.MoveNextAsync().ConfigureAwait(false))
                {
                    throw new InvalidOperationException("The report answered no page to export.");
                }

                ReportResult first = enumerator.Current;
                if (string.IsNullOrWhiteSpace(first.Title) && export.Title is string title)
                {
                    first = first with { Title = title };
                }

                // A coded report's one page may carry no count: its rows are all there is.
                bool capped = first.Kind is ReportKind.List or ReportKind.Summary;
                if (capped && first.Table is { } table && (table.Count ?? table.Rows.RowCount) is int count && (table.CountCapped || count > export.Cap))
                {
                    // A capped count stops one past the cap, so the refusal names the first row past it.
                    int actual = Math.Max(count, export.Cap + 1);
                    ExcelLog.ExportRejected(_logger, CoreResources.Report, actual, export.Cap);
                    throw new LimitExceededException(ExcelErrorCodes.ExportRowLimitExceeded, actual, export.Cap, export.Remedy);
                }

                // --- The total the progress is a percent of: the first page's exact count of a list or a summary ---
                int? total = capped && first.Table is { Count: int counted, CountCapped: false } ? counted : null;

                // --- The sheet, then its rows, page by page, into a scratch file ---
                ReportSheet sheet = _layout.Plan(first, ReportSheetShape.Compact);
                file = ScratchFiles.Create(_scratch.Path);
                int written = await _writer.WriteAsync(
                    sheet,
                    _layout.Rows(sheet, Remaining(first, enumerator, total, export.Progress, cancellationToken)),
                    export.Context,
                    file,
                    cancellationToken).ConfigureAwait(false);
                file.Position = 0;

                // --- Timed and logged; the outcome owns the file from here ---
                TimeSpan elapsed = Stopwatch.GetElapsedTime(started);
                _metrics.RecordExport(first.Kind, export.Mode, elapsed);
                ExcelLog.ExportCompleted(_logger, CoreResources.Report, written, (long)elapsed.TotalMilliseconds);
                string name = ExcelFileNames.Compose(first.Title ?? string.Empty, ExcelFileNames.ReportStem, export.Context.Now, export.Context.TimeZone);
                ExportOutcome outcome = new(file, name, written);
                file = null;
                return outcome;
            }
            finally
            {
                file?.Dispose();
                await enumerator.DisposeAsync().ConfigureAwait(false);
            }
        }

        /// <summary>The first page, then every page after it, reporting the rows read after each.</summary>
        /// <param name="first">The first page, already read.</param>
        /// <param name="rest">The pages after it.</param>
        /// <param name="total">The rows the export writes in all; null when unknown.</param>
        /// <param name="progress">Receives the rows read so far and the total; null for none.</param>
        /// <param name="cancellationToken">Stops the enumeration.</param>
        /// <returns>The pages.</returns>
        private static async IAsyncEnumerable<ReportResult> Remaining(
            ReportResult first,
            IAsyncEnumerator<ReportResult> rest,
            int? total,
            Action<int, int?>? progress,
            [EnumeratorCancellation] CancellationToken cancellationToken)
        {
            int rows = first.Table?.Rows.RowCount ?? 0;
            yield return first;
            progress?.Invoke(rows, total);
            while (await rest.MoveNextAsync().ConfigureAwait(false))
            {
                cancellationToken.ThrowIfCancellationRequested();
                rows += rest.Current.Table?.Rows.RowCount ?? 0;
                yield return rest.Current;
                progress?.Invoke(rows, total);
            }
        }
    }

    /// <summary>How one export runs.</summary>
    /// <param name="Context">The localization and tenant the workbook is written for.</param>
    /// <param name="Cap">The most rows of a list or a summary it writes.</param>
    /// <param name="Remedy">The route a refusal past the cap names; null for none.</param>
    /// <param name="Mode">Its telemetry mode: <see cref="ReportMetrics.SyncMode" /> or <see cref="ReportMetrics.BackgroundMode" />.</param>
    /// <param name="Title">The title of a result that has none; null for none.</param>
    /// <param name="Progress">Receives the rows read after each page, and the rows in all when the first page counted them; null for none.</param>
    internal sealed record ReportWorkbookRun(ExcelContext Context, int Cap, string? Remedy, string Mode, string? Title, Action<int, int?>? Progress);
}
