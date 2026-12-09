// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Collections.Frozen;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    // Spec 0033 §3.2: which displays each query language type takes, and the display and format a
    // term takes when it states none. A term's path or the outermost call of its expression chooses
    // the display and the format members the term leaves absent, member by member; any other absent
    // display is the type's default. Defaults are never written to the document, so an edited
    // expression takes its new default. Spec 0033 §4.6: a parameter's displays, which save never
    // infers.
    /// <summary>The displays each query language type takes, and the effective display and format of a term.</summary>
    internal static class ReportDisplays
    {
        /// <summary>The calendar a month name, or a grouping function without a calendar argument, takes: the Gregorian one.</summary>
        public const string GregorianCalendar = "gc";

        /// <summary>The fewest fraction digits a numeric display shows.</summary>
        public const int MinDecimals = 0;

        /// <summary>The most fraction digits a numeric display shows.</summary>
        public const int MaxDecimals = 6;

        /// <summary>The calendars a format may name.</summary>
        public static readonly FrozenSet<string> Calendars = FrozenSet.Create(StringComparer.Ordinal, "gc", "uq", "et");

        /// <summary>The displays a term of each type takes, its default first.</summary>
        private static readonly FrozenDictionary<QueryexType, ReportDisplay[]> TermDisplays = new Dictionary<QueryexType, ReportDisplay[]>
        {
            [QueryexType.QxNumeric] = [ReportDisplay.Number, ReportDisplay.Integer, ReportDisplay.Percent, ReportDisplay.MonthName, ReportDisplay.WeekdayName, ReportDisplay.Enum],
            [QueryexType.QxString] = [ReportDisplay.Text, ReportDisplay.Enum],
            [QueryexType.QxDate] = [ReportDisplay.Date, ReportDisplay.Month, ReportDisplay.Quarter, ReportDisplay.Year],
            [QueryexType.QxDateTime] = [ReportDisplay.DateTime, ReportDisplay.Date],
            [QueryexType.QxDateTimeOffset] = [ReportDisplay.Instant, ReportDisplay.Date],
            [QueryexType.QxBool] = [ReportDisplay.Bool, ReportDisplay.Enum],
            [QueryexType.QxGuid] = [ReportDisplay.Text],
        }.ToFrozenDictionary();

        /// <summary>The displays a parameter of each type takes, its default first; a type it lacks takes none.</summary>
        private static readonly FrozenDictionary<QueryexType, ReportDisplay[]> ParameterDisplays = new Dictionary<QueryexType, ReportDisplay[]>
        {
            [QueryexType.QxNumeric] = [ReportDisplay.Number, ReportDisplay.Integer, ReportDisplay.Percent, ReportDisplay.MonthName, ReportDisplay.WeekdayName, ReportDisplay.Enum],
            [QueryexType.QxString] = [ReportDisplay.Text, ReportDisplay.Enum],
            [QueryexType.QxBool] = [ReportDisplay.Bool, ReportDisplay.Enum],
            [QueryexType.QxDate] = [ReportDisplay.Date],
        }.ToFrozenDictionary();

        /// <summary>The displays a function chooses when it is a term's outermost call, by its name ignoring case.</summary>
        private static readonly FrozenDictionary<string, ReportDisplay> CallDisplays = new Dictionary<string, ReportDisplay>(StringComparer.OrdinalIgnoreCase)
        {
            ["startOfYear"] = ReportDisplay.Year,
            ["startOfQuarter"] = ReportDisplay.Quarter,
            ["startOfMonth"] = ReportDisplay.Month,
            ["month"] = ReportDisplay.MonthName,
            ["weekday"] = ReportDisplay.WeekdayName,
            ["year"] = ReportDisplay.Integer,
            ["quarter"] = ReportDisplay.Integer,
            ["day"] = ReportDisplay.Integer,
            ["week"] = ReportDisplay.Integer,
        }.ToFrozenDictionary(StringComparer.OrdinalIgnoreCase);

        /// <summary>Whether a term of a type takes a display.</summary>
        /// <param name="type">The term's type.</param>
        /// <param name="display">The display.</param>
        /// <returns>True when the type takes the display.</returns>
        public static bool TermTakes(QueryexType type, ReportDisplay display)
        {
            return TermDisplays.TryGetValue(type, out ReportDisplay[]? displays) && displays.Contains(display);
        }

        /// <summary>Whether a parameter of a type takes a display.</summary>
        /// <param name="type">The parameter's type.</param>
        /// <param name="display">The display.</param>
        /// <returns>True when the type takes the display.</returns>
        public static bool ParameterTakes(QueryexType type, ReportDisplay display)
        {
            return ParameterDisplays.TryGetValue(type, out ReportDisplay[]? displays) && displays.Contains(display);
        }

        /// <summary>The display a term of a type takes when nothing chooses another.</summary>
        /// <param name="type">The term's type.</param>
        /// <returns>The display; null for a type no term displays.</returns>
        public static ReportDisplay? TermDefault(QueryexType type)
        {
            return TermDisplays.TryGetValue(type, out ReportDisplay[]? displays) ? displays[0] : null;
        }

        /// <summary>The display a parameter of a type takes when it states none.</summary>
        /// <param name="type">The parameter's type.</param>
        /// <returns>The display; null for a type whose parameters take none.</returns>
        public static ReportDisplay? ParameterDefault(QueryexType type)
        {
            return ParameterDisplays.TryGetValue(type, out ReportDisplay[]? displays) ? displays[0] : null;
        }

        /// <summary>
        ///     The display and format a term takes without an override: a path whose property names
        ///     an enum shows its labels; a grouping function shows what it groups by; nothing else
        ///     chooses one.
        /// </summary>
        /// <param name="kind">What the term reads.</param>
        /// <param name="type">The term's type; null when it is not known.</param>
        /// <param name="namedEnum">The named enum a value path's property draws from; null for none.</param>
        /// <param name="outermost">The outermost form of an expression term; null for a path or an expression that does not parse.</param>
        /// <returns>The display and format chosen, each null when nothing chooses one.</returns>
        public static (ReportDisplay? Display, ReportFormat? Format) Inferred(ReportTermKind kind, QueryexType? type, string? namedEnum, QueryexOutermost? outermost)
        {
            // --- A path to an enum property: the enum's labels ---
            if (kind == ReportTermKind.Value && namedEnum is not null)
            {
                return (ReportDisplay.Enum, Format(enumName: namedEnum));
            }

            // --- An expression's outermost call: what the function groups by, its calendar the literal one or the Gregorian ---
            if (kind != ReportTermKind.Expression
                || outermost is not { Function: string function }
                || !CallDisplays.TryGetValue(function, out ReportDisplay display)
                || (type is QueryexType known && !TermTakes(known, display)))
            {
                return (null, null);
            }

            return display is ReportDisplay.Year or ReportDisplay.Quarter or ReportDisplay.Month or ReportDisplay.MonthName
                ? (display, Format(calendar: Calendar(outermost.Arguments)))
                : display == ReportDisplay.Integer
                ? (display, Format(grouping: false))
                : (display, null);
        }

        /// <summary>
        ///     The display and format in effect for a term: each stated member, else the inferred one,
        ///     else the type's default display; then the default decimals and a month name's calendar.
        /// </summary>
        /// <param name="kind">What the term reads.</param>
        /// <param name="type">The term's type; null when it is not known.</param>
        /// <param name="scale">The term's scale, for a numeric term; null for a floating result or none.</param>
        /// <param name="namedEnum">The named enum a value path's property draws from; null for none.</param>
        /// <param name="outermost">The outermost form of an expression term; null otherwise.</param>
        /// <param name="display">The display the term states; null for none.</param>
        /// <param name="format">The format the term states; null for none.</param>
        /// <returns>
        ///     The display and format in effect: none for a navigation, image or file; text for a
        ///     group anchor; the format null when no member is set.
        /// </returns>
        public static (ReportDisplay? Display, ReportFormat? Format) Effective(
            ReportTermKind kind,
            QueryexType? type,
            int? scale,
            string? namedEnum,
            QueryexOutermost? outermost,
            ReportDisplay? display,
            ReportFormat? format)
        {
            // --- The kinds that take no override ---
            if (kind is ReportTermKind.Navigation or ReportTermKind.Image or ReportTermKind.File)
            {
                return (null, null);
            }

            if (kind == ReportTermKind.Text)
            {
                return (ReportDisplay.Text, null);
            }

            // --- The display: stated, else inferred, else the type's default ---
            (ReportDisplay? inferredDisplay, ReportFormat? inferred) = Inferred(kind, type, namedEnum, outermost);
            ReportDisplay? effective = display ?? inferredDisplay ?? (type is QueryexType known ? TermDefault(known) : null);

            // An inferred format belongs to the inferred display: a term that states another display
            // takes none of it.
            if (display is not null && display != inferredDisplay)
            {
                inferred = null;
            }

            // --- The format, member by member; stated choices displace an inferred enum ---
            int? decimals = format?.Decimals ?? inferred?.Decimals;
            bool? grouping = format?.Grouping ?? inferred?.Grouping;
            string? calendar = format?.Calendar ?? inferred?.Calendar;
            string? enumName = format?.Enum ?? (format?.Choices is null ? inferred?.Enum : null);

            // --- The defaults no member states: the decimals of a numeric display, a month name's calendar ---
            if (decimals is null
                && type == QueryexType.QxNumeric
                && effective is ReportDisplay.Number or ReportDisplay.Integer or ReportDisplay.Percent or ReportDisplay.Enum)
            {
                decimals = DefaultDecimals(effective.Value, scale);
            }

            if (calendar is null && effective == ReportDisplay.MonthName)
            {
                calendar = GregorianCalendar;
            }

            return (effective, Format(decimals, grouping, format?.DateStyle, calendar, enumName, format?.Choices));
        }

        /// <summary>
        ///     The fraction digits a numeric display shows when its term states none: none under
        ///     <c>integer</c>; otherwise the scale, or 6 for a floating result, less 2 under
        ///     <c>percent</c>; kept within 0–6.
        /// </summary>
        /// <param name="display">The display.</param>
        /// <param name="scale">The term's scale; null for a floating result.</param>
        /// <returns>The digits.</returns>
        public static int DefaultDecimals(ReportDisplay display, int? scale)
        {
            if (display == ReportDisplay.Integer)
            {
                return MinDecimals;
            }

            int digits = (scale ?? MaxDecimals) - (display == ReportDisplay.Percent ? 2 : 0);
            return Math.Clamp(digits, MinDecimals, MaxDecimals);
        }

        /// <summary>The calendar a grouping call's second argument names, in a format's spelling; the Gregorian one when it has none.</summary>
        /// <param name="arguments">The call's arguments, each a string literal's text or null.</param>
        /// <returns>
        ///     The calendar, matched ignoring case as the language matches it; the literal as written
        ///     when it names no calendar; null when the argument is not a literal, whose calendar
        ///     only a run knows.
        /// </returns>
        private static string? Calendar(IReadOnlyList<string?> arguments)
        {
            if (arguments.Count < 2)
            {
                return GregorianCalendar;
            }

            string? literal = arguments[1];
            return literal is null ? null : Calendars.FirstOrDefault(calendar => string.Equals(calendar, literal, StringComparison.OrdinalIgnoreCase)) ?? literal;
        }

        /// <summary>A format of the given members; null when none is set.</summary>
        /// <param name="decimals">The fraction digits.</param>
        /// <param name="grouping">Whether digits group.</param>
        /// <param name="dateStyle">The date style.</param>
        /// <param name="calendar">The calendar.</param>
        /// <param name="enumName">The named enum.</param>
        /// <param name="choices">The inline choices.</param>
        /// <returns>The format; null when every member is null.</returns>
        private static ReportFormat? Format(
            int? decimals = null,
            bool? grouping = null,
            ReportDateStyle? dateStyle = null,
            string? calendar = null,
            string? enumName = null,
            IReadOnlyList<ReportChoice>? choices = null)
        {
            return decimals is null && grouping is null && dateStyle is null && calendar is null && enumName is null && choices is null
                ? null
                : new ReportFormat(decimals, grouping, dateStyle, calendar, enumName, choices);
        }
    }
}
