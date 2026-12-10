// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Options;
using System.Globalization;
using System.Text;
using Tellma.Core.Abstractions.Calendars;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Reports;

namespace Tellma.Core.Mcp.Rendering
{
    // Spec 0033 §12.4: the Markdown writer writes a report's flat sheet as one GFM table under a
    // legend naming each header's path, type and calendar, so an agent can follow up with
    // tellma_query. Labels stay content in the request's slot (the layout renders them); values are
    // culture-invariant, in spec 0016 §3.2's encoding: numbers with their places and no grouping, a
    // percent as 12.5%, ISO dates, an instant in the tenant's zone with its offset, a month, quarter
    // or year as 2026-03, 2026-Q1 or 2026 in its column's calendar, a month name or a weekday name as
    // its number. A null is an empty cell; a pipe escapes and a line break becomes a space, as
    // tellma_query's renderer writes them, and the text stops at the same size cap.
    /// <summary>Writes a report's results as a Markdown table for an agent. Scoped.</summary>
    /// <param name="layout">Lays the results out as a flat sheet.</param>
    /// <param name="calendars">The registered calendars, which a column's format names.</param>
    /// <param name="accessor">The request's context: its calendar and the tenant's zone.</param>
    /// <param name="options">The server's options: the cap on a tool result's length.</param>
    internal sealed class ReportMarkdownWriter(IReportLayout layout, ICalendarRegistry calendars, IRequestContextAccessor accessor, IOptions<McpOptions> options)
    {
        /// <summary>The guidance a truncated table ends with.</summary>
        public const string TruncatedGuidance = "narrow the report's arguments to read fewer rows";

        /// <summary>The layout.</summary>
        private readonly IReportLayout _layout = layout ?? throw new ArgumentNullException(nameof(layout));

        /// <summary>The registered calendars.</summary>
        private readonly ICalendarRegistry _calendars = calendars ?? throw new ArgumentNullException(nameof(calendars));

        /// <summary>The request's context.</summary>
        private readonly IRequestContextAccessor _accessor = accessor ?? throw new ArgumentNullException(nameof(accessor));

        /// <summary>The server's options.</summary>
        private readonly IOptions<McpOptions> _options = options ?? throw new ArgumentNullException(nameof(options));

        /// <summary>Writes a report's pages as a legend and one table.</summary>
        /// <param name="pages">The pages, in order.</param>
        /// <param name="cancellationToken">Stops the write between rows.</param>
        /// <returns>The text, and whether the size cap left rows out.</returns>
        public async Task<RenderedText> WriteAsync(IAsyncEnumerable<ReportResult> pages, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(pages);
            IAsyncEnumerator<ReportResult> enumerator = pages.GetAsyncEnumerator(cancellationToken);
            try
            {
                if (!await enumerator.MoveNextAsync().ConfigureAwait(false))
                {
                    throw new InvalidOperationException("The report answered no page to write.");
                }

                // --- The sheet, its legend and the table's header ---
                ReportSheet sheet = _layout.Plan(enumerator.Current, ReportSheetShape.Flat);
                RequestContext context = _accessor.Current;
                TimeZoneInfo zone = TimeZoneInfo.TryFindSystemTimeZoneById(context.TenantTimeZone, out TimeZoneInfo? tenant) ? tenant : TimeZoneInfo.Utc;
                StringBuilder text = new();
                Legend(text, sheet, context.CalendarSystem);
                Header(text, sheet);

                // --- The rows, one at a time under the budget ---
                int budget = Math.Max(0, _options.Value.MaxToolResultChars - RowRendering.FooterReserve);
                int written = 0;
                bool truncated = false;
                StringBuilder line = new();
                await foreach (ReportSheetRow row in _layout.Rows(sheet, Pages(enumerator)).WithCancellation(cancellationToken).ConfigureAwait(false))
                {
                    _ = line.Clear().Append('\n').Append('|');
                    for (int index = 0; index < sheet.Columns.Count; index++)
                    {
                        string? cell = index < row.Cells.Count ? Invariant(row.Cells[index], sheet.Columns[index], context.CalendarSystem, zone) : null;
                        _ = line.Append(' ').Append(cell is null ? string.Empty : RowRendering.Escape(cell)).Append(" |");
                    }

                    if (text.Length + line.Length > budget)
                    {
                        truncated = true;
                        break;
                    }

                    _ = text.Append(line);
                    written++;
                }

                // --- The footer: the rows written, and how to read fewer when the cap left some out ---
                _ = text.Append('\n').Append('\n').Append(CultureInfo.InvariantCulture, $"rows: {written}");
                if (truncated)
                {
                    _ = text.Append(CultureInfo.InvariantCulture, $"\ntruncated: true — the result reached its size limit after {written} rows; {TruncatedGuidance}.");
                }

                return new RenderedText(text.ToString(), truncated);
            }
            finally
            {
                await enumerator.DisposeAsync().ConfigureAwait(false);
            }
        }

        /// <summary>
        ///     A cell in the invariant encoding: its display's, else its type's; text the layout
        ///     rendered as itself.
        /// </summary>
        /// <param name="value">The cell; null for none.</param>
        /// <param name="column">Its column.</param>
        /// <param name="calendar">The request's calendar, a column's when its format names none.</param>
        /// <param name="zone">The tenant's zone, which an instant is written in.</param>
        /// <returns>The text; null for an empty cell.</returns>
        internal string? Invariant(object? value, ReportSheetColumn column, ICalendarSystem calendar, TimeZoneInfo zone)
        {
            ArgumentNullException.ThrowIfNull(column);
            ArgumentNullException.ThrowIfNull(calendar);
            ArgumentNullException.ThrowIfNull(zone);
            if (value is null or string)
            {
                return value as string;
            }

            CultureInfo invariant = CultureInfo.InvariantCulture;
            ICalendarSystem own = ReportValues.CalendarOf(column.Format, column.Display, calendar, _calendars);
            DateOnly? day = ReportValues.DateOf(value, zone);
            string? shown = column.Display switch
            {
                // --- Numbers: their places, no grouping; a percent times 100 with its sign ---
                ReportDisplay.Number or ReportDisplay.Integer when ReportValues.Numeric(value) is decimal number
                    => number.ToString("F" + ReportValues.DecimalsOf(column.Display.Value, column.Format, column.Scale).ToString(invariant), invariant),
                ReportDisplay.Percent when ReportValues.Numeric(value) is decimal number
                    => (number * 100).ToString("F" + ReportValues.DecimalsOf(ReportDisplay.Percent, column.Format, column.Scale).ToString(invariant), invariant) + "%",

                // --- Periods in the column's calendar ---
                ReportDisplay.Month when day is DateOnly date => Month(date, own),
                ReportDisplay.Quarter when day is DateOnly date => ReportValues.QuarterText(date, own),
                ReportDisplay.Year when day is DateOnly date => own.Decompose(date).Year.ToString(invariant),

                // --- Names as their numbers, so a follow-up filter can use them ---
                ReportDisplay.MonthName or ReportDisplay.WeekdayName when ReportValues.WholeOf(value) is int whole => whole.ToString(invariant),
                ReportDisplay.Date when day is DateOnly date => date.ToString("yyyy-MM-dd", invariant),
                ReportDisplay.Number or ReportDisplay.Integer or ReportDisplay.Percent or ReportDisplay.MonthName or ReportDisplay.WeekdayName or ReportDisplay.Text
                    or ReportDisplay.Enum or ReportDisplay.Date or ReportDisplay.Month or ReportDisplay.Quarter or ReportDisplay.Year or ReportDisplay.DateTime
                    or ReportDisplay.Instant or ReportDisplay.Bool or null => null,
                _ => null,
            };

            // --- Anything else: by its type, ISO for dates, an instant in the tenant's zone ---
            return shown ?? value switch
            {
                bool flag => flag ? "true" : "false",
                DateOnly date => date.ToString("yyyy-MM-dd", invariant),
                DateTime dateTime => dateTime.ToString("yyyy-MM-ddTHH:mm:ss", invariant),
                DateTimeOffset instant => TimeZoneInfo.ConvertTime(instant, zone).ToString("yyyy-MM-ddTHH:mm:sszzz", invariant),
                decimal number => number.ToString(invariant),
                double number => number.ToString("R", invariant),
                IFormattable formattable => formattable.ToString(null, invariant),
                _ => value.ToString(),
            };
        }

        /// <summary>A month's start in a calendar: <c>2026-03</c>.</summary>
        /// <param name="date">The month's start.</param>
        /// <param name="calendar">The calendar.</param>
        /// <returns>The text.</returns>
        private static string Month(DateOnly date, ICalendarSystem calendar)
        {
            (int year, int month, _) = calendar.Decompose(date);
            return string.Create(CultureInfo.InvariantCulture, $"{year:D4}-{month:D2}");
        }

        /// <summary>Writes the title and the legend: each header's path, its type or display, and its calendar.</summary>
        /// <param name="text">The text.</param>
        /// <param name="sheet">The sheet.</param>
        /// <param name="calendar">The request's calendar.</param>
        private void Legend(StringBuilder text, ReportSheet sheet, ICalendarSystem calendar)
        {
            CultureInfo invariant = CultureInfo.InvariantCulture;
            if (!string.IsNullOrWhiteSpace(sheet.Title))
            {
                _ = text.Append("## ").Append(RowRendering.Escape(sheet.Title)).Append('\n').Append('\n');
            }

            _ = text.Append("Columns:");
            foreach (ReportSheetColumn column in sheet.Columns)
            {
                string type = (column.Display is ReportDisplay display ? ReportValidator.Spelling(display) : ReportValidator.Spelling(column.Type)) ?? string.Empty;
                _ = text.Append('\n').Append("- ").Append(RowRendering.Escape(column.Header)).Append(": ");
                _ = column.Path is string path ? text.Append(invariant, $"path `{path}`, ") : text.Append("computed, ");
                _ = text.Append(type);
                if (column.Display is ReportDisplay.Month or ReportDisplay.Quarter or ReportDisplay.Year or ReportDisplay.MonthName)
                {
                    _ = text.Append(invariant, $", calendar {ReportValues.CalendarOf(column.Format, column.Display, calendar, _calendars).Code}");
                }
            }

            _ = text.Append('\n').Append('\n');
        }

        /// <summary>Writes the table's header and its rule.</summary>
        /// <param name="text">The text.</param>
        /// <param name="sheet">The sheet.</param>
        private static void Header(StringBuilder text, ReportSheet sheet)
        {
            _ = text.Append('|');
            foreach (ReportSheetColumn column in sheet.Columns)
            {
                _ = text.Append(' ').Append(RowRendering.Escape(column.Header)).Append(" |");
            }

            _ = text.Append('\n').Append('|');
            for (int column = 0; column < sheet.Columns.Count; column++)
            {
                _ = text.Append(" --- |");
            }
        }

        /// <summary>The first page, already read, then every page after it.</summary>
        /// <param name="pages">The pages, positioned on the first.</param>
        /// <returns>The pages.</returns>
        private static async IAsyncEnumerable<ReportResult> Pages(IAsyncEnumerator<ReportResult> pages)
        {
            yield return pages.Current;
            while (await pages.MoveNextAsync().ConfigureAwait(false))
            {
                yield return pages.Current;
            }
        }
    }
}
