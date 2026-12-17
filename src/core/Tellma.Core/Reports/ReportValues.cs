// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using System.Text.Json;
using Tellma.Core.Abstractions.Calendars;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    // Spec 0033 §12.4: what both writers share of a value's display. A month, quarter or year is
    // the start of its period in the column's calendar, whose year, month and quarter the calendar
    // decomposes; a month name and a weekday name are numbers (1-12 or 13, and 1 for Monday to 7
    // for Sunday). The culture's text is what a workbook writes for a display Excel has no format
    // for, and what a pivot's caption shows; Markdown writes its own culture-invariant encoding.
    /// <summary>Reads exported values and renders their displays as text.</summary>
    internal static class ReportValues
    {
        /// <summary>The Gregorian calendar's code, the calendar of a month name that names none.</summary>
        public const string Gregorian = "gc";

        /// <summary>A value of a row set, boxed; null for a database null.</summary>
        /// <param name="rows">The rows.</param>
        /// <param name="ordinal">The column.</param>
        /// <param name="row">The row.</param>
        /// <returns>The value; null for none.</returns>
        public static object? Box(QueryRowSet rows, int ordinal, int row)
        {
            return rows.IsNull(ordinal, row) ? null : rows.GetBuffer(ordinal).GetValue(row);
        }

        /// <summary>A cube value as the wire encodes it, read back as a value of its column's type.</summary>
        /// <param name="value">The value; null or a JSON null for none.</param>
        /// <param name="type">The column's type.</param>
        /// <returns>The value: a decimal, a date, a date and time, an instant, a Boolean or a string; null for none.</returns>
        public static object? FromJson(JsonElement? value, QueryexType type)
        {
            if (value is not JsonElement element)
            {
                return null;
            }

            // --- A number travels as a JSON number, or as a string where a double would round it ---
            return element.ValueKind switch
            {
                JsonValueKind.Null or JsonValueKind.Undefined => null,
                JsonValueKind.True or JsonValueKind.False => element.GetBoolean(),
                JsonValueKind.Number => element.TryGetDecimal(out decimal number) ? number : element.GetDouble(),
                JsonValueKind.String => Typed(element.GetString()!, type),
                JsonValueKind.Object or JsonValueKind.Array => element.GetRawText(),
                _ => element.GetRawText(),
            };
        }

        /// <summary>A string of the wire read as a value of its column's type, as its ISO text encodes it.</summary>
        /// <param name="text">The text.</param>
        /// <param name="type">The column's type.</param>
        /// <returns>The value; the text itself when it does not read as the type.</returns>
        private static object Typed(string text, QueryexType type)
        {
            return type switch
            {
                QueryexType.QxNumeric when decimal.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out decimal number) => number,
                QueryexType.QxDate when DateOnly.TryParseExact(text, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out DateOnly date) => date,
                QueryexType.QxDate or QueryexType.QxDateTime when DateTime.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out DateTime dateTime) => dateTime,
                QueryexType.QxDateTimeOffset when DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out DateTimeOffset instant) => instant,
                QueryexType.QxBool or QueryexType.QxNumeric or QueryexType.QxString or QueryexType.QxGuid or QueryexType.QxDate or QueryexType.QxDateTime
                    or QueryexType.QxDateTimeOffset or QueryexType.QxHierarchyId or QueryexType.QxGeography => text,
                _ => text,
            };
        }

        /// <summary>A display row's value read back: text, a number or a Boolean.</summary>
        /// <param name="value">The value.</param>
        /// <returns>The value; null for a JSON null.</returns>
        public static object? FromDisplay(JsonElement value)
        {
            return value.ValueKind switch
            {
                JsonValueKind.String => value.GetString(),
                JsonValueKind.Number => value.TryGetDecimal(out decimal number) ? number : value.GetDouble(),
                JsonValueKind.True or JsonValueKind.False => value.GetBoolean(),
                JsonValueKind.Null or JsonValueKind.Undefined => null,
                JsonValueKind.Object or JsonValueKind.Array => value.GetRawText(),
                _ => value.GetRawText(),
            };
        }

        /// <summary>The date a date, a date and time or an instant falls on: an instant in a zone.</summary>
        /// <param name="value">The value.</param>
        /// <param name="zone">The zone an instant's date is taken in.</param>
        /// <returns>The date; null for a value of another type.</returns>
        public static DateOnly? DateOf(object value, TimeZoneInfo zone)
        {
            return value switch
            {
                DateOnly date => date,
                DateTime dateTime => DateOnly.FromDateTime(dateTime),
                DateTimeOffset instant => DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(instant, zone).DateTime),
                _ => null,
            };
        }

        /// <summary>A whole number a month name's or a weekday name's value holds.</summary>
        /// <param name="value">The value.</param>
        /// <returns>The number; null for a value that is not a whole number within an <see cref="int" />.</returns>
        public static int? WholeOf(object value)
        {
            return value switch
            {
                int whole => whole,
                long whole when whole is >= int.MinValue and <= int.MaxValue => (int)whole,
                short whole => whole,
                byte whole => whole,
                decimal number when number == decimal.Truncate(number) && number is >= int.MinValue and <= int.MaxValue => (int)number,
                double number when number == Math.Truncate(number) && number is >= int.MinValue and <= int.MaxValue => (int)number,
                _ => null,
            };
        }

        /// <summary>The calendar of a column's month, quarter, year or month name: its format's, else the request's.</summary>
        /// <param name="format">The column's format.</param>
        /// <param name="display">The column's display.</param>
        /// <param name="request">The request's calendar.</param>
        /// <param name="calendars">The registered calendars.</param>
        /// <returns>The calendar; the request's when the format names one no system registers.</returns>
        public static ICalendarSystem CalendarOf(ReportFormat? format, ReportDisplay? display, ICalendarSystem request, ICalendarRegistry calendars)
        {
            string? code = format?.Calendar ?? (display == ReportDisplay.MonthName ? Gregorian : null);
            return code is null ? request : calendars.TryGet(code) ?? request;
        }

        /// <summary>A date's quarter in a calendar: its month's third of the year, a thirteenth month in the fourth.</summary>
        /// <param name="month">The month in the calendar.</param>
        /// <returns>The quarter, 1 to 4.</returns>
        public static int QuarterOf(int month)
        {
            return Math.Min((month - 1) / 3, 3) + 1;
        }

        /// <summary>A weekday's name in a culture: 1 for Monday to 7 for Sunday.</summary>
        /// <param name="day">The day.</param>
        /// <param name="culture">The culture.</param>
        /// <returns>The name; the number itself outside 1-7.</returns>
        public static string WeekdayName(int day, CultureInfo culture)
        {
            return day is >= 1 and <= 7
                ? culture.DateTimeFormat.DayNames[day % 7]
                : day.ToString(CultureInfo.InvariantCulture);
        }

        /// <summary>The fraction digits a numeric display shows: its format's, else its default.</summary>
        /// <param name="display">The display.</param>
        /// <param name="format">The format.</param>
        /// <param name="scale">The column's scale.</param>
        /// <returns>The digits.</returns>
        public static int DecimalsOf(ReportDisplay display, ReportFormat? format, int? scale)
        {
            return Math.Clamp(format?.Decimals ?? ReportDisplays.DefaultDecimals(display, scale), ReportDisplays.MinDecimals, ReportDisplays.MaxDecimals);
        }

        /// <summary>
        ///     A value as the culture reads its display: grouped numbers with their places, dates in
        ///     the request's calendar, a period or a name in its column's calendar, the culture's
        ///     weekday names. A string is already text, a label or a caption.
        /// </summary>
        /// <param name="value">The value; null for none.</param>
        /// <param name="column">The column.</param>
        /// <param name="culture">The localization the text renders in.</param>
        /// <param name="calendars">The registered calendars.</param>
        /// <returns>The text; null for no value.</returns>
        public static string? Text(object? value, ReportSheetColumn column, ReportCulture culture, ICalendarRegistry calendars)
        {
            if (value is null)
            {
                return null;
            }

            if (value is string text)
            {
                return text;
            }

            CultureInfo info = culture.Culture;
            ICalendarSystem calendar = CalendarOf(column.Format, column.Display, culture.Calendar, calendars);
            DateStyle style = DateStyleOf(column.Format?.DateStyle);
            DateOnly? day = DateOf(value, culture.TimeZone);
            string? shown = column.Display switch
            {
                // --- The numeric displays: grouped unless the format says otherwise, with their places ---
                ReportDisplay.Number or ReportDisplay.Integer or ReportDisplay.Percent when Numeric(value) is decimal number => Number(number, column, info),

                // --- The periods: the start of each, in the column's calendar ---
                ReportDisplay.Month when day is DateOnly date => MonthText(date, calendar, info),
                ReportDisplay.Quarter when day is DateOnly date => QuarterText(date, calendar),
                ReportDisplay.Year when day is DateOnly date => calendar.Decompose(date).Year.ToString(CultureInfo.InvariantCulture),

                // --- The names: a month's in the column's calendar, a weekday's in the culture ---
                ReportDisplay.MonthName when WholeOf(value) is int month => month >= 1 && month <= calendar.MonthCount
                    ? calendar.MonthName(month, info, abbreviated: false)
                    : month.ToString(CultureInfo.InvariantCulture),
                ReportDisplay.WeekdayName when WholeOf(value) is int weekday => WeekdayName(weekday, info),

                // --- The dates, in the request's calendar; an instant in the reader's zone ---
                ReportDisplay.Date when day is DateOnly date => culture.Calendar.Format(date, info, style),
                ReportDisplay.Number or ReportDisplay.Integer or ReportDisplay.Percent or ReportDisplay.MonthName or ReportDisplay.WeekdayName or ReportDisplay.Text
                    or ReportDisplay.Enum or ReportDisplay.Date or ReportDisplay.Month or ReportDisplay.Quarter or ReportDisplay.Year or ReportDisplay.DateTime
                    or ReportDisplay.Instant or ReportDisplay.Bool or null => null,
                _ => null,
            };
            if (shown is not null)
            {
                return shown;
            }

            // --- Anything else: as the culture writes it ---
            return value switch
            {
                DateOnly date => culture.Calendar.Format(date, info, style),
                DateTime dateTime => culture.Calendar.Format(new DateTimeOffset(DateTime.SpecifyKind(dateTime, DateTimeKind.Unspecified), TimeSpan.Zero), TimeZoneInfo.Utc, info, style),
                DateTimeOffset instant => culture.Calendar.Format(instant, culture.TimeZone, info, style),
                bool flag => flag ? bool.TrueString : bool.FalseString,
                IFormattable formattable => formattable.ToString(null, info),
                _ => value.ToString(),
            };
        }

        /// <summary>The start of a month in a calendar: its abbreviated name and its year.</summary>
        /// <param name="date">The month's start.</param>
        /// <param name="calendar">The calendar.</param>
        /// <param name="culture">The culture the name is written in.</param>
        /// <returns>The text.</returns>
        public static string MonthText(DateOnly date, ICalendarSystem calendar, CultureInfo culture)
        {
            (int year, int month, _) = calendar.Decompose(date);
            return string.Concat(calendar.MonthName(month, culture, abbreviated: true), " ", year.ToString(CultureInfo.InvariantCulture));
        }

        /// <summary>The start of a quarter in a calendar: <c>2026-Q2</c>.</summary>
        /// <param name="date">The quarter's start.</param>
        /// <param name="calendar">The calendar.</param>
        /// <returns>The text.</returns>
        public static string QuarterText(DateOnly date, ICalendarSystem calendar)
        {
            (int year, int month, _) = calendar.Decompose(date);
            return string.Create(CultureInfo.InvariantCulture, $"{year}-Q{QuarterOf(month)}");
        }

        /// <summary>A number in a numeric display: grouped unless the format says otherwise, with its places; a percent's times 100.</summary>
        /// <param name="number">The number.</param>
        /// <param name="column">The column, whose display, format and scale decide.</param>
        /// <param name="culture">The culture.</param>
        /// <returns>The text.</returns>
        private static string Number(decimal number, ReportSheetColumn column, CultureInfo culture)
        {
            int decimals = DecimalsOf(column.Display ?? ReportDisplay.Number, column.Format, column.Scale);
            bool grouping = column.Format?.Grouping ?? true;
            bool percent = column.Display == ReportDisplay.Percent;
            string pattern = (percent ? "P" : grouping ? "N" : "F") + decimals.ToString(CultureInfo.InvariantCulture);
            string rendered = number.ToString(pattern, culture);
            return percent && !grouping ? rendered.Replace(culture.NumberFormat.PercentGroupSeparator, string.Empty, StringComparison.Ordinal) : rendered;
        }

        /// <summary>A numeric value as a decimal.</summary>
        /// <param name="value">The value.</param>
        /// <returns>The decimal; null for a value that is not a number a decimal holds.</returns>
        public static decimal? Numeric(object value)
        {
            try
            {
                return value switch
                {
                    decimal number => number,
                    double number when double.IsFinite(number) => (decimal)number,
                    float number when float.IsFinite(number) => (decimal)number,
                    byte or sbyte or short or ushort or int or uint or long or ulong => Convert.ToDecimal(value, CultureInfo.InvariantCulture),
                    _ => null,
                };
            }
            catch (OverflowException)
            {
                return null;
            }
        }

        /// <summary>The calendar's date style of a format's.</summary>
        /// <param name="style">The format's style; null for the numeric one.</param>
        /// <returns>The style.</returns>
        public static DateStyle DateStyleOf(ReportDateStyle? style)
        {
            return style switch
            {
                ReportDateStyle.Medium => DateStyle.Medium,
                ReportDateStyle.Long => DateStyle.Long,
                ReportDateStyle.Numeric or null => DateStyle.Short,
                _ => DateStyle.Short,
            };
        }
    }

    /// <summary>The localization an export's cells render in.</summary>
    /// <param name="Culture">The culture numbers, names and dates are written in.</param>
    /// <param name="Calendar">The request's calendar.</param>
    /// <param name="TimeZone">The zone an instant is shown in.</param>
    /// <param name="Slot">The request's content slot: 1, 2 or 3.</param>
    internal sealed record ReportCulture(CultureInfo Culture, ICalendarSystem Calendar, TimeZoneInfo TimeZone, int Slot);
}
