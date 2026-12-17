// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using DocumentFormat.OpenXml.Spreadsheet;
using Tellma.Core.Abstractions.Calendars;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Calendars;
using Tellma.Core.Excel;
using Tellma.Core.Localization;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;
using Tellma.Core.Tests.Excel;
using static Tellma.Core.Tests.Excel.ExcelTestKit;

namespace Tellma.Core.Tests.Reports
{
    /// <summary>
    ///     The report workbook writer: the sheet's header rows and frozen pane, each row kind's style
    ///     and its depth's indent, a right-to-left sheet, and each display's number format, a month a
    ///     date serial in a calendar Excel knows and text in one it does not, and a year, a weekday's
    ///     name and an enum's label as text.
    /// </summary>
    public sealed class ReportExcelWriterTests
    {
        /// <summary>The sheet's name, its report's title.</summary>
        private const string Title = "Sales";

        /// <summary>The registered calendars.</summary>
        private static readonly CalendarRegistry Calendars = new([Gregorian, UmAlQura, Ethiopian]);

        // --- Headers, styles, indent and panes (spec 0033 §12.3) ---

        [Fact]
        public async Task The_header_rows_are_written_and_the_pane_freezes_below_them_after_the_row_headers()
        {
            using WrittenWorkbook workbook = new(await WriteAsync(Grouped(), GroupedRows()));
            IReadOnlyList<IReadOnlyDictionary<string, ExcelRawCell>> rows = workbook.Rows(Title);

            // --- Two header rows, then the data rows ---
            Assert.Equal(["Kind", "2026"], rows[0].Values.Select(static cell => cell.Text));
            Assert.Equal(["Kind", "Count", "Amount"], rows[1].Values.Select(static cell => cell.Text));
            Assert.Equal(6 + 2, rows.Count);

            // --- The pane: below both header rows and after the one row-header column ---
            Pane pane = workbook.Worksheet(Title).Descendants<Pane>().Single();
            Assert.Equal(2d, pane.VerticalSplit!.Value);
            Assert.Equal(1d, pane.HorizontalSplit!.Value);
            Assert.Empty(workbook.ValidationErrors());
        }

        [Fact]
        public async Task Each_row_kind_takes_its_style_and_each_depth_indents_the_row_header_one_step_less()
        {
            using WrittenWorkbook workbook = new(await WriteAsync(Grouped(), GroupedRows()));

            // Rows 3 to 8: a subtotal at depth 1, a subtotal at 2, a subtotal at 3, a phantom at 4, a
            // normal row at 3, the total at 0.
            Assert.Equal(
                [ExcelRowStyle.Subtotal1, ExcelRowStyle.Subtotal2, ExcelRowStyle.Subtotal3, ExcelRowStyle.Phantom, ExcelRowStyle.Normal, ExcelRowStyle.Total],
                GroupedRowsOf().Select(static row => ReportExcelWriter.StyleOf(row.Kind, row.Depth)));
            Assert.Equal(("bold", true), Look(workbook, "C3"));
            Assert.Equal(("italic", false), Look(workbook, "C6"));
            Assert.Equal(("regular", false), Look(workbook, "C7"));
            Assert.Equal(("bold", false), Look(workbook, "C8"));
            Assert.Equal([0u, 1u, 2u, 3u, 2u, 0u], Enumerable.Range(3, 6).Select(row => Indent(workbook, "A" + row)));
        }

        [Fact]
        public async Task A_right_to_left_culture_writes_a_right_to_left_sheet_indented_from_the_right()
        {
            using WrittenWorkbook workbook = new(await WriteAsync(Grouped(), GroupedRows(), Context(ArSa)));

            Assert.True(workbook.Worksheet(Title).Descendants<SheetView>().Single().RightToLeft!.Value);
            Assert.Equal(HorizontalAlignmentValues.Right, workbook.StyleOf(workbook.Cell(Title, "A4")).Alignment!.Horizontal!.Value);
            Assert.Empty(workbook.ValidationErrors());
        }

        // --- Formats (spec 0033 §12.3) ---

        [Fact]
        public void A_numeric_displays_format_is_grouped_unless_stated_otherwise_with_its_places_and_a_percents_sign()
        {
            Assert.Equal("#,##0.00", ReportExcelWriter.NumberFormat(ReportDisplay.Number, Format(decimals: 2), scale: 4));
            Assert.Equal("0", ReportExcelWriter.NumberFormat(ReportDisplay.Integer, Format(grouping: false), scale: 0));
            Assert.Equal("#,##0.0%", ReportExcelWriter.NumberFormat(ReportDisplay.Percent, Format(decimals: 1), scale: 4));
            Assert.Equal("0%", ReportExcelWriter.NumberFormat(ReportDisplay.Percent, Format(decimals: 0, grouping: false), scale: 4));
        }

        [Fact]
        public async Task Each_display_writes_its_format_and_a_month_is_a_serial_where_excel_knows_its_calendar_and_text_where_it_does_not()
        {
            DateOnly gregorianMarch = new(2026, 3, 1);
            DateOnly hijriMonth = StartOf(UmAlQura, gregorianMarch);
            DateOnly ethiopianMonth = StartOf(Ethiopian, gregorianMarch);
            ReportSheet sheet = Sheet(
                Column("Amount", QueryexType.QxNumeric, ReportDisplay.Number, Format(decimals: 2)),
                Column("Share", QueryexType.QxNumeric, ReportDisplay.Percent, Format(decimals: 1)),
                Column("Month", QueryexType.QxDate, ReportDisplay.Month, Format(calendar: "gc")),
                Column("Hijri month", QueryexType.QxDate, ReportDisplay.Month, Format(calendar: "uq")),
                Column("Ethiopian month", QueryexType.QxDate, ReportDisplay.Month, Format(calendar: "et")),
                Column("Quarter", QueryexType.QxDate, ReportDisplay.Quarter, Format(calendar: "gc")),
                Column("Month name", QueryexType.QxNumeric, ReportDisplay.MonthName, Format(calendar: "gc")),
                Column("Label", QueryexType.QxString, ReportDisplay.Text, null));
            ReportSheetRow row = new([1234.5m, 0.125m, gregorianMarch, hijriMonth, ethiopianMonth, new DateOnly(2026, 4, 1), 3, "x"], ReportRowKind.Normal, 1);
            ReportSheetRow total = new(["Total", null, null, null, null, null, null, null], ReportRowKind.Total, 0);

            using WrittenWorkbook workbook = new(await WriteAsync(sheet, Of(row, total)));
            IReadOnlyDictionary<string, ExcelRawCell> cells = workbook.Rows(Title)[1];

            // --- The numbers, as the numbers they are, under their displays' formats ---
            Assert.Equal(new ExcelRawCell(ExcelCellKind.Number, "1234.5"), cells["A"]);
            // Excel's built-in format 4 is #,##0.00, so the writer names it by its id.
            Assert.Equal("#4", workbook.FormatOf(workbook.Cell(Title, "A2")));
            Assert.Equal("#,##0.0%", workbook.FormatOf(workbook.Cell(Title, "B2")));

            // --- The months Excel's calendars hold: the start's serial, shown as the month in its calendar ---
            Assert.True(ExcelSerial.TryFrom(gregorianMarch, out int march));
            Assert.True(ExcelSerial.TryFrom(hijriMonth, out int hijri));
            Assert.Equal(new ExcelRawCell(ExcelCellKind.Number, march.ToString(System.Globalization.CultureInfo.InvariantCulture)), cells["C"]);
            Assert.Equal(new ExcelRawCell(ExcelCellKind.Number, hijri.ToString(System.Globalization.CultureInfo.InvariantCulture)), cells["D"]);
            Assert.Equal(NumberFormatBuilder.LocaleTag(EnUs, "gc") + "mmm yyyy", workbook.FormatOf(workbook.Cell(Title, "C2")));
            Assert.Equal(NumberFormatBuilder.LocaleTag(EnUs, "uq") + "mmm yyyy", workbook.FormatOf(workbook.Cell(Title, "D2")));

            // --- The Ethiopian month, the quarter and the month's name, which no format shows: text ---
            Assert.Equal(new ExcelRawCell(ExcelCellKind.Text, ReportValues.MonthText(ethiopianMonth, Ethiopian, EnUs)), cells["E"]);
            Assert.Equal("#49", workbook.FormatOf(workbook.Cell(Title, "E2"))); // Excel's built-in text format, @
            Assert.Equal(new ExcelRawCell(ExcelCellKind.Text, "2026-Q2"), cells["F"]);
            Assert.Equal(new ExcelRawCell(ExcelCellKind.Text, "March"), cells["G"]);
            Assert.Equal(new ExcelRawCell(ExcelCellKind.Text, "x"), cells["H"]);

            // --- A marker the layout wrote in a numeric column stays text ---
            Assert.Equal(new ExcelRawCell(ExcelCellKind.Text, "Total"), workbook.Rows(Title)[2]["A"]);
            Assert.Empty(workbook.ValidationErrors());
        }

        [Fact]
        public async Task A_year_a_weekdays_name_and_an_enums_label_are_text_in_their_calendar_and_culture()
        {
            DateOnly start = new(2026, 3, 1);
            int hijriYear = UmAlQura.Decompose(start).Year;
            ReportSheet sheet = Sheet(
                Column("Year", QueryexType.QxDate, ReportDisplay.Year, Format(calendar: "gc")),
                Column("Hijri year", QueryexType.QxDate, ReportDisplay.Year, Format(calendar: "uq")),
                Column("Weekday", QueryexType.QxNumeric, ReportDisplay.WeekdayName, null),
                Column("Kind", QueryexType.QxString, ReportDisplay.Enum, null));
            ReportSheetRow monday = new([start, start, 1, "Fancy"], ReportRowKind.Normal, 1);
            ReportSheetRow sunday = new([start, start, 7, null], ReportRowKind.Normal, 1);

            using WrittenWorkbook workbook = new(await WriteAsync(sheet, Of(monday, sunday)));
            IReadOnlyList<IReadOnlyDictionary<string, ExcelRawCell>> rows = workbook.Rows(Title);

            // --- The year in each column's calendar, the day's name from Monday, the label as it is: all text ---
            Assert.Equal(new ExcelRawCell(ExcelCellKind.Text, "2026"), rows[1]["A"]);
            Assert.Equal(new ExcelRawCell(ExcelCellKind.Text, hijriYear.ToString(System.Globalization.CultureInfo.InvariantCulture)), rows[1]["B"]);
            Assert.Equal(new ExcelRawCell(ExcelCellKind.Text, "Monday"), rows[1]["C"]);
            Assert.Equal(new ExcelRawCell(ExcelCellKind.Text, "Fancy"), rows[1]["D"]);
            Assert.Equal(new ExcelRawCell(ExcelCellKind.Text, "Sunday"), rows[2]["C"]);
            Assert.All(["A2", "B2", "C2", "D2"], cell => Assert.Equal("#49", workbook.FormatOf(workbook.Cell(Title, cell))));
            Assert.Empty(workbook.ValidationErrors());
        }

        /// <summary>The start of the month a date falls in, in a calendar.</summary>
        /// <param name="calendar">The calendar.</param>
        /// <param name="date">The date.</param>
        /// <returns>The month's first day.</returns>
        private static DateOnly StartOf(ICalendarSystem calendar, DateOnly date)
        {
            return date.AddDays(1 - calendar.Decompose(date).Day);
        }

        /// <summary>A sheet of one header row over the columns, nothing frozen.</summary>
        /// <param name="columns">The columns.</param>
        /// <returns>The sheet.</returns>
        private static ReportSheet Sheet(params ReportSheetColumn[] columns)
        {
            return new ReportSheet(Title, [[.. columns.Select(static column => column.Header)]], columns, FrozenColumns: 0);
        }

        /// <summary>A measure-like column.</summary>
        /// <param name="header">Its header.</param>
        /// <param name="type">Its type.</param>
        /// <param name="display">Its display.</param>
        /// <param name="format">Its format.</param>
        /// <returns>The column.</returns>
        private static ReportSheetColumn Column(string header, QueryexType type, ReportDisplay? display, ReportFormat? format)
        {
            return new ReportSheetColumn(header, Path: null, type, Scale: type == QueryexType.QxNumeric ? 4 : null, display, format, ReportColumnRole.Measure);
        }

        /// <summary>A format of the members given.</summary>
        /// <param name="decimals">The places.</param>
        /// <param name="grouping">The grouping.</param>
        /// <param name="calendar">The calendar.</param>
        /// <returns>The format.</returns>
        private static ReportFormat Format(int? decimals = null, bool? grouping = null, string? calendar = null)
        {
            return new ReportFormat(decimals, grouping, DateStyle: null, calendar, Enum: null, Choices: null);
        }

        /// <summary>A compact pivot's sheet: kinds down, a count and an amount under a year, the kind column frozen.</summary>
        /// <returns>The sheet.</returns>
        private static ReportSheet Grouped()
        {
            return new ReportSheet(
                Title,
                [["Kind", "2026"], ["Kind", "Count", "Amount"]],
                [
                    new ReportSheetColumn("Kind", "Kind", QueryexType.QxString, null, null, null, ReportColumnRole.Dimension),
                    Column("Count", QueryexType.QxNumeric, ReportDisplay.Integer, Format(grouping: false)),
                    Column("Amount", QueryexType.QxNumeric, ReportDisplay.Number, Format(decimals: 2)),
                ],
                FrozenColumns: 1);
        }

        /// <summary>The grouped sheet's rows: three nested subtotals, a phantom, a leaf and the total.</summary>
        /// <returns>The rows.</returns>
        private static ReportSheetRow[] GroupedRowsOf()
        {
            return
            [
                new(["Fancy", 3m, 70m], ReportRowKind.Subtotal, 1),
                new(["Fancy A", 2m, 40m], ReportRowKind.Subtotal, 2),
                new(["Fancy AA", 2m, 40m], ReportRowKind.Subtotal, 3),
                new(["Fancy AA (direct)", 1m, 10m], ReportRowKind.Phantom, 4),
                new(["Fancy B", 1m, 30m], ReportRowKind.Normal, 3),
                new(["Total", 3m, 70m], ReportRowKind.Total, 0),
            ];
        }

        /// <summary>The grouped sheet's rows as a sequence.</summary>
        /// <returns>The rows.</returns>
        private static IAsyncEnumerable<ReportSheetRow> GroupedRows()
        {
            return Of(GroupedRowsOf());
        }

        /// <summary>Rows as an asynchronous sequence.</summary>
        /// <param name="rows">The rows.</param>
        /// <returns>The sequence.</returns>
        private static async IAsyncEnumerable<ReportSheetRow> Of(params ReportSheetRow[] rows)
        {
            foreach (ReportSheetRow row in rows)
            {
                await Task.Yield();
                yield return row;
            }
        }

        /// <summary>Writes a sheet and returns the workbook's bytes.</summary>
        /// <param name="sheet">The sheet.</param>
        /// <param name="rows">Its rows.</param>
        /// <param name="context">The context; English and Gregorian when null.</param>
        /// <returns>The bytes.</returns>
        private static async Task<byte[]> WriteAsync(ReportSheet sheet, IAsyncEnumerable<ReportSheetRow> rows, ExcelContext? context = null)
        {
            ExcelExporter exporter = new(new ExcelOptions(), Path.GetTempPath(), "1.0.0", new ValueSetRegistry(new LanguageCatalog(LanguageDeclaration.None), Calendars, []));
            ReportExcelWriter writer = new(exporter, Calendars);
            using CountingStream destination = new(keep: true);
            _ = await writer.WriteAsync(sheet, rows, context ?? Context(), destination, TestContext.Current.CancellationToken);
            return destination.ToArray();
        }

        /// <summary>A cell's look: its font's weight or slant, and whether it is shaded.</summary>
        /// <param name="workbook">The workbook.</param>
        /// <param name="reference">The cell's reference.</param>
        /// <returns>The look.</returns>
        private static (string Font, bool Shaded) Look(WrittenWorkbook workbook, string reference)
        {
            CellFormat format = workbook.StyleOf(workbook.Cell(Title, reference));
            Font font = workbook.Styles.Fonts!.Elements<Font>().ElementAt((int)format.FontId!.Value);
            Fill fill = workbook.Styles.Fills!.Elements<Fill>().ElementAt((int)format.FillId!.Value);
            string weight = font.GetFirstChild<Bold>() is not null ? "bold" : font.GetFirstChild<Italic>() is not null ? "italic" : "regular";
            return (weight, fill.PatternFill!.PatternType!.Value == PatternValues.Solid);
        }

        /// <summary>A cell's alignment indent.</summary>
        /// <param name="workbook">The workbook.</param>
        /// <param name="reference">The cell's reference.</param>
        /// <returns>The indent; 0 for none.</returns>
        private static uint Indent(WrittenWorkbook workbook, string reference)
        {
            return workbook.StyleOf(workbook.Cell(Title, reference)).Alignment?.Indent?.Value ?? 0u;
        }
    }
}
