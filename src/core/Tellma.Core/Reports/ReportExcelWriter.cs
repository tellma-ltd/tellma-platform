// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Runtime.CompilerServices;
using Tellma.Core.Abstractions.Calendars;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Excel;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    // Spec 0033 §12.4: a sheet maps onto spec 0019 §4.4's one-sheet table. A number writes #,##0
    // with its places, or 0 in place of #,##0 without grouping, and a percent as Excel's percent; a
    // month writes a date serial formatted [$-CCLLLL]mmm yyyy in the column's calendar when that
    // calendar has a Windows code, and text when it has none (et); a quarter, a year, a month name,
    // a weekday name and an enum's label write text; a date, a date and time and an instant write
    // as the table writer writes them. A cell the layout rendered as text (a display name, a label,
    // a caption, a total's marker) writes as text whatever its column. A row's kind picks its style
    // and its depth its first cell's indent; the table writer freezes the panes and mirrors the
    // sheet under a right-to-left culture.
    /// <summary>Writes a report's sheet as a one-sheet workbook. Singleton.</summary>
    /// <param name="exporter">The workbook writer.</param>
    /// <param name="calendars">The registered calendars, which a column's format names.</param>
    internal sealed class ReportExcelWriter(IExcelExporter exporter, ICalendarRegistry calendars)
    {
        /// <summary>The sheet name of a report without a title.</summary>
        public const string DefaultSheetName = "Report";

        /// <summary>The workbook writer.</summary>
        private readonly IExcelExporter _exporter = exporter ?? throw new ArgumentNullException(nameof(exporter));

        /// <summary>The registered calendars.</summary>
        private readonly ICalendarRegistry _calendars = calendars ?? throw new ArgumentNullException(nameof(calendars));

        /// <summary>Writes a sheet and its rows.</summary>
        /// <param name="sheet">The sheet.</param>
        /// <param name="rows">Its rows, in order.</param>
        /// <param name="context">The localization and tenant the workbook is written for.</param>
        /// <param name="destination">The writable stream the package is written to.</param>
        /// <param name="cancellationToken">Stops the write between rows.</param>
        /// <returns>The data rows written.</returns>
        /// <exception cref="Abstractions.Errors.LimitExceededException">The rows do not fit one worksheet below the header rows.</exception>
        public Task<int> WriteAsync(ReportSheet sheet, IAsyncEnumerable<ReportSheetRow> rows, ExcelContext context, Stream destination, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(sheet);
            ArgumentNullException.ThrowIfNull(rows);
            ArgumentNullException.ThrowIfNull(context);
            ArgumentNullException.ThrowIfNull(destination);

            // --- Each column's encoding: its type and number format, and how its cells convert ---
            ReportCulture culture = new(context.Culture, context.Calendar, context.TimeZone, Slot: 1);
            Encoding[] encodings = [.. sheet.Columns.Select(column => Encode(column, context))];
            string name = string.IsNullOrWhiteSpace(sheet.Title) ? DefaultSheetName : sheet.Title;
            ExcelTableSpec spec = new(
                name,
                name,
                sheet.HeaderRows,
                [.. sheet.Columns.Select((column, index) => new ExcelColumnSpec(column.Header, encodings[index].Type, encodings[index].Scale, Path: null))],
                [.. encodings.Select(static encoding => encoding.Format)],
                sheet.FrozenColumns);
            return _exporter.WriteTableAsync(spec, Table(sheet, rows, encodings, culture, cancellationToken), context, destination, cancellationToken);
        }

        /// <summary>The style of a row of a kind and depth.</summary>
        /// <param name="kind">The row's kind.</param>
        /// <param name="depth">Its depth.</param>
        /// <returns>The style.</returns>
        public static ExcelRowStyle StyleOf(ReportRowKind kind, int depth)
        {
            return kind switch
            {
                ReportRowKind.Total => ExcelRowStyle.Total,
                ReportRowKind.Subtotal => depth <= 1 ? ExcelRowStyle.Subtotal1 : depth == 2 ? ExcelRowStyle.Subtotal2 : ExcelRowStyle.Subtotal3,
                ReportRowKind.Phantom => ExcelRowStyle.Phantom,
                ReportRowKind.Normal => ExcelRowStyle.Normal,
                _ => ExcelRowStyle.Normal,
            };
        }

        /// <summary>The number format of a numeric display: grouped or not, with its places, a percent's with its sign.</summary>
        /// <param name="display">The display.</param>
        /// <param name="format">The format.</param>
        /// <param name="scale">The column's scale.</param>
        /// <returns>The format code.</returns>
        public static string NumberFormat(ReportDisplay display, ReportFormat? format, int? scale)
        {
            int decimals = ReportValues.DecimalsOf(display, format, scale);
            string code = (format?.Grouping ?? true) ? "#,##0" : "0";
            if (decimals > 0)
            {
                code = string.Concat(code, ".", new string('0', decimals));
            }

            return display == ReportDisplay.Percent ? code + "%" : code;
        }

        /// <summary>The table's rows: each sheet row's cells converted by their columns' encodings.</summary>
        /// <param name="sheet">The sheet.</param>
        /// <param name="rows">The sheet's rows.</param>
        /// <param name="encodings">The columns' encodings.</param>
        /// <param name="culture">The localization text renders in.</param>
        /// <param name="cancellationToken">Stops the enumeration.</param>
        /// <returns>The table's rows.</returns>
        private async IAsyncEnumerable<ExcelTableRow> Table(
            ReportSheet sheet,
            IAsyncEnumerable<ReportSheetRow> rows,
            Encoding[] encodings,
            ReportCulture culture,
            [EnumeratorCancellation] CancellationToken cancellationToken)
        {
            await foreach (ReportSheetRow row in rows.WithCancellation(cancellationToken).ConfigureAwait(false))
            {
                object?[] cells = new object?[encodings.Length];
                for (int index = 0; index < encodings.Length && index < row.Cells.Count; index++)
                {
                    cells[index] = Convert(row.Cells[index], sheet.Columns[index], encodings[index], culture);
                }

                int indent = Math.Clamp(row.Depth - 1, 0, ExcelTableRow.MaxIndent);
                yield return new ExcelTableRow(cells, StyleOf(row.Kind, row.Depth), indent);
            }
        }

        /// <summary>A column's encoding, by its display: its table type, scale and number format, and whether its cells are text.</summary>
        /// <param name="column">The column.</param>
        /// <param name="context">The workbook's localization.</param>
        /// <returns>The encoding.</returns>
        private Encoding Encode(ReportSheetColumn column, ExcelContext context)
        {
            int? scale = column.Scale is int known ? Math.Clamp(known, 0, 28) : null;
            Encoding text = new(QueryexType.QxString, Scale: null, NumberFormatBuilder.Text, Kind.Text);
            return column.Display switch
            {
                // --- The numeric displays: Excel's number and percent formats ---
                ReportDisplay.Number or ReportDisplay.Integer or ReportDisplay.Percent => new Encoding(QueryexType.QxNumeric, scale, NumberFormat(column.Display.Value, column.Format, column.Scale), Kind.Number),

                // --- A month: a serial in a calendar with a Windows code, else text ---
                ReportDisplay.Month => Month(ReportValues.CalendarOf(column.Format, column.Display, context.Calendar, _calendars), context) ?? text,

                // --- The periods and names a format cannot show, and every label: text ---
                ReportDisplay.Quarter or ReportDisplay.Year or ReportDisplay.MonthName or ReportDisplay.WeekdayName or ReportDisplay.Enum or ReportDisplay.Text => text,

                // --- The dates and Booleans, as the table writer writes them ---
                ReportDisplay.Date => new Encoding(QueryexType.QxDate, Scale: null, Format: null, Kind.Date),
                ReportDisplay.DateTime => new Encoding(QueryexType.QxDateTime, Scale: null, Format: null, Kind.Value),
                ReportDisplay.Instant => new Encoding(QueryexType.QxDateTimeOffset, Scale: null, Format: null, Kind.Value),
                ReportDisplay.Bool => new Encoding(QueryexType.QxBool, Scale: null, Format: null, Kind.Value),

                // --- No display: text the layout rendered, else the column's type ---
                null => column.Type switch
                {
                    QueryexType.QxNumeric => new Encoding(QueryexType.QxNumeric, scale, Format: null, Kind.Value),
                    QueryexType.QxDate or QueryexType.QxDateTime or QueryexType.QxDateTimeOffset or QueryexType.QxBool => new Encoding(column.Type, Scale: null, Format: null, Kind.Value),
                    QueryexType.QxString or QueryexType.QxGuid or QueryexType.QxHierarchyId or QueryexType.QxGeography => text,
                    _ => text,
                },
                _ => text,
            };
        }

        /// <summary>A month column's encoding: a date serial in the calendar's Windows format.</summary>
        /// <param name="calendar">The column's calendar.</param>
        /// <param name="context">The workbook's localization.</param>
        /// <returns>The encoding; null for a calendar without a Windows code, whose months are text.</returns>
        private static Encoding? Month(ICalendarSystem calendar, ExcelContext context)
        {
            return NumberFormatBuilder.HasWindowsCalendar(calendar.Code)
                ? new Encoding(QueryexType.QxNumeric, Scale: 0, NumberFormatBuilder.LocaleTag(context.Culture, calendar.Code) + "mmm yyyy", Kind.MonthSerial)
                : null;
        }

        /// <summary>A cell as its column's encoding writes it: text the layout rendered as itself, else by the encoding.</summary>
        /// <param name="value">The cell.</param>
        /// <param name="column">The column.</param>
        /// <param name="encoding">The column's encoding.</param>
        /// <param name="culture">The localization text renders in.</param>
        /// <returns>The value the table writer encodes.</returns>
        private object? Convert(object? value, ReportSheetColumn column, Encoding encoding, ReportCulture culture)
        {
            return value is null or string ? value : encoding.Kind switch
            {
                Kind.Text => ReportValues.Text(value, column, culture, _calendars),

                // A month's start is its serial; a date Excel cannot hold is text.
                Kind.MonthSerial => ReportValues.DateOf(value, culture.TimeZone) is DateOnly date && ExcelSerial.TryFrom(date, out int serial)
                    ? serial
                    : ReportValues.Text(value, column, culture, _calendars),

                // An instant's date is the reader's, in their zone.
                Kind.Date when value is DateTimeOffset instant => ReportValues.DateOf(instant, culture.TimeZone),
                Kind.Number when value is double number && !double.IsFinite(number) => ReportValues.Text(value, column, culture, _calendars),
                Kind.Value or Kind.Number or Kind.Date => value,
                _ => value,
            };
        }

        /// <summary>How a column's cells convert before the table writer encodes them.</summary>
        private enum Kind
        {
            /// <summary>As they are.</summary>
            Value,

            /// <summary>A number.</summary>
            Number,

            /// <summary>Text in the culture.</summary>
            Text,

            /// <summary>A month's start as a date serial.</summary>
            MonthSerial,

            /// <summary>A date; an instant's in the reader's zone.</summary>
            Date,
        }

        /// <summary>A column's encoding.</summary>
        /// <param name="Type">The table column's type, which picks its value kind.</param>
        /// <param name="Scale">The table column's scale.</param>
        /// <param name="Format">The number format; null for the type's default.</param>
        /// <param name="Kind">How the cells convert.</param>
        private sealed record Encoding(QueryexType Type, int? Scale, string? Format, Kind Kind);
    }
}
