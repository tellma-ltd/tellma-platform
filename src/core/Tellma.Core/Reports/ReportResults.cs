// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using System.Text.Json;
using Tellma.Core.Abstractions.Blobs;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Excel;
using Tellma.Core.Localization;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    // Spec 0033 §11.3: a coded result is one page. A table wraps rows the method read itself, a list
    // or a summary only, at most MaxTake rows, so its count is its row count and never capped; a
    // pivot or a chart is a document the engine runs as ReportSource.Code, one page of MaxTake rows
    // behind its take + 1 probe (§8.4). Each column describes itself as the engine's do (§9.2), its
    // type and scale read off the row set, and its display in effect as the type's default unless
    // stated, so a renderer and an export read a coded table as they read a stored report's. §12.1:
    // a custom export writes its one page as the platform's export writes one, synchronously, its
    // refusal past the cap naming no background route, since export/start never runs a custom one.
    /// <summary>Builds coded reports' results: wraps rows read in code, or runs a document built in code. Scoped.</summary>
    /// <param name="engine">The report engine, which runs a document under the caller's permissions.</param>
    /// <param name="reports">The reports' collaborators, whose titles render a title key.</param>
    /// <param name="blobKinds">The registered blob kinds, which an image or file column's kind must be one of.</param>
    /// <param name="accessor">The request's context: the tenant's settings and the content slot.</param>
    /// <param name="options">The reports' limits: the most rows a page holds.</param>
    /// <param name="time">The clock a result is stamped by.</param>
    /// <param name="workbooks">Writes a result as a workbook.</param>
    /// <param name="contexts">Builds the workbook's context from the request's.</param>
    /// <param name="excelOptions">The exports' limits: the most rows a synchronous export writes.</param>
    /// <param name="loggerFactory">Creates the logger, under the reports' category.</param>
    internal sealed class ReportResults(
        IReportEngine engine,
        ReportServiceDependencies reports,
        IBlobKindRegistry blobKinds,
        IRequestContextAccessor accessor,
        IOptions<ReportsOptions> options,
        TimeProvider time,
        ReportWorkbooks workbooks,
        ExcelContextFactory contexts,
        IOptions<ExcelOptions> excelOptions,
        ILoggerFactory loggerFactory) : IReportResults
    {
        /// <summary>The workbook writer.</summary>
        private readonly ReportWorkbooks _workbooks = workbooks ?? throw new ArgumentNullException(nameof(workbooks));

        /// <summary>The workbooks' contexts.</summary>
        private readonly ExcelContextFactory _contexts = contexts ?? throw new ArgumentNullException(nameof(contexts));

        /// <summary>The exports' limits.</summary>
        private readonly IOptions<ExcelOptions> _excelOptions = excelOptions ?? throw new ArgumentNullException(nameof(excelOptions));

        /// <summary>The report engine.</summary>
        private readonly IReportEngine _engine = engine ?? throw new ArgumentNullException(nameof(engine));

        /// <summary>The renderer of titles.</summary>
        private readonly ReportTitles _titles = (reports ?? throw new ArgumentNullException(nameof(reports))).Titles;

        /// <summary>The registered blob kinds.</summary>
        private readonly IBlobKindRegistry _blobKinds = blobKinds ?? throw new ArgumentNullException(nameof(blobKinds));

        /// <summary>The request's context.</summary>
        private readonly IRequestContextAccessor _accessor = accessor ?? throw new ArgumentNullException(nameof(accessor));

        /// <summary>The reports' limits.</summary>
        private readonly IOptions<ReportsOptions> _options = options ?? throw new ArgumentNullException(nameof(options));

        /// <summary>The clock.</summary>
        private readonly TimeProvider _time = time ?? throw new ArgumentNullException(nameof(time));

        /// <summary>The reports' logger.</summary>
        private readonly ILogger _logger = (loggerFactory ?? throw new ArgumentNullException(nameof(loggerFactory))).CreateLogger(ReportEvents.Category);

        /// <inheritdoc />
        public ReportResult Table(
            ReportKind kind,
            QueryRowSet rows,
            IReadOnlyList<ReportColumnSpec> columns,
            IReadOnlyList<ReportArgumentValue> arguments,
            string? titleKey = null)
        {
            ArgumentNullException.ThrowIfNull(rows);
            ArgumentNullException.ThrowIfNull(columns);
            ArgumentNullException.ThrowIfNull(arguments);

            // --- A list or a summary, of at most a page's rows ---
            if (kind is not (ReportKind.List or ReportKind.Summary))
            {
                throw new InvalidOperationException($"A coded table is a list or a summary, not a {kind}; a coded {kind} report runs a document built in code.");
            }

            int maxTake = _options.Value.MaxTake;
            if (rows.RowCount > maxTake)
            {
                ReportsLog.LimitExceeded(_logger, CodedReportRun.Current?.Report.Key ?? string.Empty, LimitNames.MaxTake, rows.RowCount, maxTake);
                throw new LimitExceededException(LimitNames.MaxTake, rows.RowCount, maxTake);
            }

            // --- Each column, over the row set's columns it reads ---
            List<ReportColumn> described = new(columns.Count);
            List<IReadOnlyList<int>> ordinals = new(columns.Count);
            for (int index = 0; index < columns.Count; index++)
            {
                ReportColumnSpec column = columns[index] ?? throw new InvalidOperationException($"The coded table's column {index} is null.");
                described.Add(Column(column, index, rows));
                ordinals.Add([.. column.Ordinals]);
            }

            ReportTable table = new(rows, ordinals, Identity: null, Totals: null, TotalsOmitted: false, Count: rows.RowCount, CountCapped: false);
            return new ReportResult(
                Id: null,
                kind,
                Root: null,
                Title(titleKey),
                arguments,
                described,
                table,
                Cube: null,
                Chart: null,
                Drill: null,
                Localized: false,
                _time.GetUtcNow());
        }

        /// <inheritdoc />
        public async Task<ReportResult> RunAsync(
            string root,
            ReportKind kind,
            ReportDocument document,
            IReadOnlyDictionary<string, JsonElement>? arguments,
            string? titleKey = null,
            CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(root);
            ArgumentNullException.ThrowIfNull(document);

            // The engine runs a coded source as one page of the most rows, its probe refusing more.
            ReportResult result = await _engine.RunAsync(new ReportSource.Code(root, kind, document), arguments, page: null, cancellationToken).ConfigureAwait(false);
            return titleKey is null ? result : result with { Title = Title(titleKey) };
        }

        /// <inheritdoc />
        public async Task<ExportOutcome> ExportAsync(ReportResult result, CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(result);

            // --- The title: the result's, else the running coded report's ---
            string? titleKey = CodedReportExporting.Current?.Report.TitleKey ?? CodedReportRun.Current?.Report.TitleKey;
            ReportWorkbookRun run = new(
                _contexts.Create(),
                _excelOptions.Value.MaxSynchronousExportRows,
                Remedy: null,
                ReportMetrics.SyncMode,
                string.IsNullOrWhiteSpace(result.Title) ? Title(titleKey) : null,
                Progress: null);
            return await _workbooks.WriteAsync(One(result), run, cancellationToken).ConfigureAwait(false);
        }

        /// <summary>A result as the one page of an export.</summary>
        /// <param name="result">The result.</param>
        /// <returns>The page.</returns>
        private static async IAsyncEnumerable<ReportResult> One(ReportResult result)
        {
            await Task.CompletedTask.ConfigureAwait(false);
            yield return result;
        }

        /// <summary>One column of a table: its type and scale read off its first row-set column, its display in effect.</summary>
        /// <param name="column">The column as the method describes it.</param>
        /// <param name="index">Its position, which the refusals name.</param>
        /// <param name="rows">The rows.</param>
        /// <returns>The column.</returns>
        /// <exception cref="InvalidOperationException">The column reads no row-set column, one the row set lacks, or does not suit its kind.</exception>
        private ReportColumn Column(ReportColumnSpec column, int index, QueryRowSet rows)
        {
            string at = $"The coded table's column {index}";

            // --- The row-set columns it reads ---
            if (column.Ordinals is not { Count: > 0 } read)
            {
                throw new InvalidOperationException($"{at} reads no column of the rows.");
            }

            foreach (int ordinal in read)
            {
                if (ordinal < 0 || ordinal >= rows.Columns.Count)
                {
                    throw new InvalidOperationException($"{at} reads the column {ordinal}, which the rows, of {rows.Columns.Count} columns, do not have.");
                }
            }

            // --- An image or a file: a registered blob kind, over its id and its variants; no other column has one ---
            bool blob = column.Kind is ReportColumnKind.Image or ReportColumnKind.File;
            if (blob)
            {
                if (column.BlobKind is not string kind || _blobKinds.Find(kind) is null)
                {
                    throw new InvalidOperationException($"{at} is an {column.Kind} column whose blob kind '{column.BlobKind}' is not a registered blob kind.");
                }

                if (read.Count != 2)
                {
                    throw new InvalidOperationException($"{at} is an {column.Kind} column over {read.Count} columns of the rows; it reads its id and its variants, two.");
                }
            }
            else if (column.BlobKind is not null)
            {
                throw new InvalidOperationException($"{at} is a {column.Kind} column with a blob kind; only an image or a file column has one.");
            }

            // --- A navigation names its target entity; no other column does ---
            bool navigation = column.Kind == ReportColumnKind.Navigation;
            bool named = column.Entity is not null;
            if (navigation != named)
            {
                throw new InvalidOperationException(!named
                    ? $"{at} is a navigation column without the entity it navigates to."
                    : $"{at} is a {column.Kind} column with an entity; only a navigation column names one.");
            }

            // --- The type and scale as read; the display in effect, a stated one suiting the type ---
            QueryColumn first = rows.Columns[read[0]];
            ReportTermKind term = column.Kind switch
            {
                ReportColumnKind.Value => ReportTermKind.Value,
                ReportColumnKind.Text => ReportTermKind.Text,
                ReportColumnKind.Navigation => ReportTermKind.Navigation,
                ReportColumnKind.Image => ReportTermKind.Image,
                ReportColumnKind.File => ReportTermKind.File,
                ReportColumnKind.Expression => ReportTermKind.Expression,
                _ => throw new InvalidOperationException($"{at} is of the kind {column.Kind}, which no column is."),
            };
            int? scale = first.Type == QueryexType.QxNumeric && term is ReportTermKind.Value or ReportTermKind.Expression ? first.Scale : null;
            if (column.Display is ReportDisplay stated && !ReportDisplays.TermTakes(first.Type, stated))
            {
                throw new InvalidOperationException($"{at} shows its {ReportValidator.Spelling(first.Type)} values with the display '{ReportValidator.Spelling(stated)}', which does not suit them.");
            }

            (ReportDisplay? display, ReportFormat? format) = ReportDisplays.Effective(term, first.Type, scale, namedEnum: null, outermost: null, column.Display, column.Format);
            return new ReportColumn(
                column.Role,
                column.Kind,
                first.Type,
                scale,
                Label1: null,
                Label2: null,
                Label3: null,
                column.LabelKey,
                Path: null,
                Expression: null,
                column.Entity,
                display,
                format,
                column.BlobKind,
                Dimension: null,
                Axis: null,
                Expand: null);
        }

        /// <summary>A title key's text in the request's content slot.</summary>
        /// <param name="titleKey">The title key; null for none.</param>
        /// <returns>The title; null for no key.</returns>
        private string? Title(string? titleKey)
        {
            if (titleKey is null)
            {
                return null;
            }

            RequestContext context = _accessor.Current;
            return _titles.Keyed(titleKey, context.TenantSettings, ContentSlots.Of(context) - 1);
        }
    }
}
