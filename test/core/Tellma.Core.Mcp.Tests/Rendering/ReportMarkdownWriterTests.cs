// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Options;
using System.Globalization;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Calendars;
using Tellma.Core.Mcp.Rendering;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;

namespace Tellma.Core.Mcp.Tests.Rendering
{
    /// <summary>
    ///     The report Markdown writer: a legend naming each header's path, display and calendar, one
    ///     table of the flat sheet with every value in the invariant encoding and every cell escaped,
    ///     and the size cap stopping it at a row boundary.
    /// </summary>
    public sealed class ReportMarkdownWriterTests
    {
        /// <summary>The Gregorian calendar.</summary>
        private static readonly GregorianCalendarSystem Gregorian = new();

        /// <summary>The Umm al-Qura calendar.</summary>
        private static readonly UmAlQuraCalendarSystem UmAlQura = new();

        /// <summary>The columns of the sheet most tests write.</summary>
        private static readonly ReportSheetColumn[] Columns =
        [
            new("Code", "Code", QueryexType.QxString, null, ReportDisplay.Text, null, ReportColumnRole.Dimension),
            new("Amount", null, QueryexType.QxNumeric, 4, ReportDisplay.Number, Format(decimals: 2), ReportColumnRole.Measure),
            new("Share", null, QueryexType.QxNumeric, 4, ReportDisplay.Percent, Format(decimals: 1), ReportColumnRole.Measure),
            new("Month", null, QueryexType.QxDate, null, ReportDisplay.Month, Format(calendar: "uq"), ReportColumnRole.Dimension),
            new("Quarter", null, QueryexType.QxDate, null, ReportDisplay.Quarter, Format(calendar: "gc"), ReportColumnRole.Dimension),
            new("Month name", null, QueryexType.QxNumeric, null, ReportDisplay.MonthName, Format(calendar: "gc"), ReportColumnRole.Dimension),
            new("Due", "DueOn", QueryexType.QxDate, null, ReportDisplay.Date, null, ReportColumnRole.Dimension),
            new("At", "CreatedAt", QueryexType.QxDateTimeOffset, null, null, null, ReportColumnRole.Dimension),
        ];

        [Fact]
        public async Task The_legend_names_each_headers_path_display_and_calendar_and_the_values_are_invariant()
        {
            DateOnly month = new DateOnly(2026, 3, 10).AddDays(1 - UmAlQura.Decompose(new DateOnly(2026, 3, 10)).Day);
            (int year, int number, _) = UmAlQura.Decompose(month);
            ReportSheetRow row = new(
                ["A|1", 12345.678m, 0.125m, month, new DateOnly(2026, 4, 1), 3, new DateOnly(2026, 1, 15), new DateTimeOffset(2026, 1, 15, 21, 30, 0, TimeSpan.Zero)],
                ReportRowKind.Normal,
                1);
            ReportSheetRow blank = new(["line\nbreak", null, null, null, null, null, null, null], ReportRowKind.Total, 0);

            RenderedText rendered = await Writer(new FixedLayout(Columns, row, blank), 60000).WriteAsync(Page(), TestContext.Current.CancellationToken);

            // --- The title, then a legend line per header ---
            Assert.False(rendered.Truncated);
            Assert.StartsWith("## Sales\n\nColumns:\n- Code: path `Code`, text\n- Amount: computed, number\n", rendered.Text, StringComparison.Ordinal);
            Assert.Contains("\n- Month: computed, month, calendar uq\n", rendered.Text, StringComparison.Ordinal);
            Assert.Contains("\n- At: path `CreatedAt`, DateTimeOffset\n", rendered.Text, StringComparison.Ordinal);

            // --- The table: no grouping, a percent times 100, the periods in their calendars, a name as its
            // number, an instant in the tenant's zone, a pipe escaped, a line break a space, a null empty ---
            string expected = string.Create(
                CultureInfo.InvariantCulture,
                $"| A\\|1 | 12345.68 | 12.5% | {year:D4}-{number:D2} | 2026-Q2 | 3 | 2026-01-15 | 2026-01-16T00:30:00+03:00 |");
            Assert.Contains("\n| Code | Amount | Share | Month | Quarter | Month name | Due | At |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n" + expected + "\n", rendered.Text, StringComparison.Ordinal);
            Assert.Contains("\n| line break |  |  |  |  |  |  |  |\n\nrows: 2", rendered.Text, StringComparison.Ordinal);
            Assert.EndsWith("rows: 2", rendered.Text, StringComparison.Ordinal);
        }

        [Fact]
        public async Task A_table_past_the_cap_stops_at_a_row_boundary_and_says_how_to_read_fewer_rows()
        {
            ReportSheetColumn[] columns = [Columns[0]];
            ReportSheetRow[] rows = [.. Enumerable.Range(0, 200).Select(static index => new ReportSheetRow([new string('x', 40) + index.ToString(CultureInfo.InvariantCulture)], ReportRowKind.Normal, 1))];

            RenderedText rendered = await Writer(new FixedLayout(columns, rows), 3000).WriteAsync(Page(), TestContext.Current.CancellationToken);

            Assert.True(rendered.Truncated);
            Assert.True(rendered.Text.Length <= 3000, rendered.Text.Length.ToString(CultureInfo.InvariantCulture));
            int written = rendered.Text.Split('\n').Count(static line => line.StartsWith("| x", StringComparison.Ordinal));
            Assert.True(written is > 0 and < 200);
            Assert.EndsWith(
                $"rows: {written}\ntruncated: true — the result reached its size limit after {written} rows; {ReportMarkdownWriter.TruncatedGuidance}.",
                rendered.Text,
                StringComparison.Ordinal);
        }

        [Fact]
        public async Task A_report_without_a_page_is_refused()
        {
            _ = await Assert.ThrowsAsync<InvalidOperationException>(
                () => Writer(new FixedLayout(Columns), 60000).WriteAsync(None(), TestContext.Current.CancellationToken));
        }

        /// <summary>The writer over a layout, in a request of the Gregorian calendar and the Riyadh zone.</summary>
        /// <param name="layout">The layout.</param>
        /// <param name="maxChars">The cap on a tool result's length.</param>
        /// <returns>The writer.</returns>
        private static ReportMarkdownWriter Writer(IReportLayout layout, int maxChars)
        {
            RequestContext context = new() { CalendarSystem = Gregorian, TenantTimeZone = "Asia/Riyadh" };
            return new ReportMarkdownWriter(
                layout,
                new CalendarRegistry([Gregorian, UmAlQura, new EthiopianCalendarSystem()]),
                new FixedAccessor(context),
                Options.Create(new McpOptions { MaxToolResultChars = maxChars }));
        }

        /// <summary>A format of the members given.</summary>
        /// <param name="decimals">The places.</param>
        /// <param name="calendar">The calendar.</param>
        /// <returns>The format.</returns>
        private static ReportFormat Format(int? decimals = null, string? calendar = null)
        {
            return new ReportFormat(decimals, Grouping: null, DateStyle: null, calendar, Enum: null, Choices: null);
        }

        /// <summary>One empty page, which the fixed layout ignores.</summary>
        /// <returns>The pages.</returns>
        private static async IAsyncEnumerable<ReportResult> Page()
        {
            await Task.Yield();
            yield return new ReportResult(null, ReportKind.List, "core.User", null, [], [], null, null, null, null, DateTimeOffset.UnixEpoch);
        }

        /// <summary>No page at all.</summary>
        /// <returns>The pages.</returns>
        private static async IAsyncEnumerable<ReportResult> None()
        {
            await Task.Yield();
            yield break;
        }

        /// <summary>A layout that plans a fixed sheet titled <c>Sales</c> and answers fixed rows.</summary>
        /// <param name="columns">The sheet's columns.</param>
        /// <param name="rows">The rows.</param>
        private sealed class FixedLayout(ReportSheetColumn[] columns, params ReportSheetRow[] rows) : IReportLayout
        {
            /// <inheritdoc />
            public ReportSheet Plan(ReportResult first, ReportSheetShape shape)
            {
                Assert.Equal(ReportSheetShape.Flat, shape);
                return new ReportSheet("Sales", [[.. columns.Select(static column => column.Header)]], columns, FrozenColumns: 0);
            }

            /// <inheritdoc />
            public async IAsyncEnumerable<ReportSheetRow> Rows(ReportSheet sheet, IAsyncEnumerable<ReportResult> pages)
            {
                await foreach (ReportResult _ in pages)
                {
                }

                foreach (ReportSheetRow row in rows)
                {
                    yield return row;
                }
            }
        }

        /// <summary>An accessor of a fixed request context.</summary>
        /// <param name="context">The context.</param>
        private sealed class FixedAccessor(RequestContext context) : IRequestContextAccessor
        {
            /// <inheritdoc />
            public RequestContext Current => context;
        }
    }
}
