// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;

namespace Tellma.Core.Tests.Reports
{
    /// <summary>
    ///     The display vocabulary: which displays each type takes, the display and format a path or
    ///     an expression's outermost call infers, the effective display and format a term renders
    ///     with, and the default decimals.
    /// </summary>
    public sealed class ReportDisplaysTests
    {
        [Theory]
        [InlineData(QueryexType.QxNumeric, "number|integer|percent|monthName|weekdayName|enum")]
        [InlineData(QueryexType.QxString, "text|enum")]
        [InlineData(QueryexType.QxDate, "date|month|quarter|year")]
        [InlineData(QueryexType.QxDateTime, "datetime|date")]
        [InlineData(QueryexType.QxDateTimeOffset, "instant|date")]
        [InlineData(QueryexType.QxBool, "bool|enum")]
        [InlineData(QueryexType.QxGuid, "text")]
        [InlineData(QueryexType.QxHierarchyId, "")]
        [InlineData(QueryexType.QxGeography, "")]
        public void Each_type_takes_its_displays_and_defaults_to_the_first(QueryexType type, string displays)
        {
            string[] taken = displays.Length == 0 ? [] : displays.Split('|');

            Assert.Equal(
                taken.Order(StringComparer.Ordinal),
                Enum.GetValues<ReportDisplay>().Where(display => ReportDisplays.TermTakes(type, display)).Select(Spelling).Order(StringComparer.Ordinal));
            Assert.Equal(taken.FirstOrDefault(), ReportDisplays.TermDefault(type) is ReportDisplay display ? Spelling(display) : null);
        }

        [Theory]
        [InlineData(QueryexType.QxNumeric, "number|integer|percent|monthName|weekdayName|enum")]
        [InlineData(QueryexType.QxString, "text|enum")]
        [InlineData(QueryexType.QxBool, "bool|enum")]
        [InlineData(QueryexType.QxDate, "date")]
        [InlineData(QueryexType.QxDateTime, "")]
        [InlineData(QueryexType.QxDateTimeOffset, "")]
        [InlineData(QueryexType.QxGuid, "")]
        public void A_parameter_takes_the_displays_its_editor_renders(QueryexType type, string displays)
        {
            string[] taken = displays.Length == 0 ? [] : displays.Split('|');

            Assert.Equal(
                taken.Order(StringComparer.Ordinal),
                Enum.GetValues<ReportDisplay>().Where(display => ReportDisplays.ParameterTakes(type, display)).Select(Spelling).Order(StringComparer.Ordinal));
            Assert.Equal(taken.FirstOrDefault(), ReportDisplays.ParameterDefault(type) is ReportDisplay display ? Spelling(display) : null);
        }

        [Theory]
        [InlineData("startOfYear(DueOn)", QueryexType.QxDate, ReportDisplay.Year, "gc")]
        [InlineData("startOfQuarter(DueOn, 'uq')", QueryexType.QxDate, ReportDisplay.Quarter, "uq")]
        [InlineData("startOfMonth(DueOn, 'UQ')", QueryexType.QxDate, ReportDisplay.Month, "uq")]
        [InlineData("startOfMonth(DueOn, 'et')", QueryexType.QxDate, ReportDisplay.Month, "et")]
        [InlineData("month(DueOn)", QueryexType.QxNumeric, ReportDisplay.MonthName, "gc")]
        [InlineData("month(DueOn, 'et')", QueryexType.QxNumeric, ReportDisplay.MonthName, "et")]
        [InlineData("(month(DueOn, 'uq'))", QueryexType.QxNumeric, ReportDisplay.MonthName, "uq")]
        [InlineData("startOfMonth(DueOn, @Calendar)", QueryexType.QxDate, ReportDisplay.Month, null)]
        public void A_calendar_grouping_call_infers_its_display_and_calendar_and_an_omitted_calendar_is_gregorian(string expr, QueryexType type, ReportDisplay display, string? calendar)
        {
            (ReportDisplay? inferred, ReportFormat? format) = ReportDisplays.Inferred(ReportTermKind.Expression, type, null, Outermost(expr));

            Assert.Equal(display, inferred);
            Assert.Equal(calendar, format?.Calendar);
        }

        [Theory]
        [InlineData("weekday(DueOn)", ReportDisplay.WeekdayName)]
        [InlineData("year(DueOn)", ReportDisplay.Integer)]
        [InlineData("quarter(DueOn)", ReportDisplay.Integer)]
        [InlineData("day(DueOn)", ReportDisplay.Integer)]
        [InlineData("week(DueOn)", ReportDisplay.Integer)]
        public void A_part_call_infers_a_name_or_an_ungrouped_integer(string expr, ReportDisplay display)
        {
            (ReportDisplay? inferred, ReportFormat? format) = ReportDisplays.Inferred(ReportTermKind.Expression, QueryexType.QxNumeric, null, Outermost(expr));

            Assert.Equal(display, inferred);
            Assert.Equal(display == ReportDisplay.Integer ? false : null, format?.Grouping);
            Assert.Null(format?.Calendar);
        }

        [Theory]
        [InlineData("sum(Price)")]
        [InlineData("Price * 2")]
        [InlineData("Price")]
        [InlineData("'month'")]
        public void Any_other_expression_infers_nothing(string expr)
        {
            Assert.Equal((null, null), ReportDisplays.Inferred(ReportTermKind.Expression, QueryexType.QxNumeric, null, Outermost(expr)));
        }

        [Fact]
        public void A_call_whose_result_cannot_take_its_display_infers_nothing()
        {
            // A user function or a shadowing column of the same name can type otherwise: the call's
            // display applies only when the result's type takes it.
            Assert.Equal((null, null), ReportDisplays.Inferred(ReportTermKind.Expression, QueryexType.QxString, null, Outermost("month(DueOn)")));
            Assert.Equal((ReportDisplay.MonthName, "gc"), ReportDisplays.Inferred(ReportTermKind.Expression, null, null, Outermost("month(DueOn)")) is (ReportDisplay display, ReportFormat format) ? (display, format.Calendar) : default);
        }

        [Fact]
        public void A_path_whose_property_names_an_enum_infers_the_enum_display()
        {
            (ReportDisplay? display, ReportFormat? format) = ReportDisplays.Inferred(ReportTermKind.Value, QueryexType.QxString, "fixture.WidgetKind", null);

            Assert.Equal(ReportDisplay.Enum, display);
            Assert.Equal("fixture.WidgetKind", format?.Enum);
            Assert.Equal((null, null), ReportDisplays.Inferred(ReportTermKind.Value, QueryexType.QxString, null, null));
        }

        [Fact]
        public void Navigation_image_and_file_terms_render_with_no_display_and_a_text_term_as_text()
        {
            ReportFormat stated = new(2, null, null, null, null, null);

            Assert.Equal((null, null), ReportDisplays.Effective(ReportTermKind.Navigation, null, null, null, null, ReportDisplay.Text, stated));
            Assert.Equal((null, null), ReportDisplays.Effective(ReportTermKind.Image, null, null, null, null, null, null));
            Assert.Equal((null, null), ReportDisplays.Effective(ReportTermKind.File, null, null, null, null, null, null));
            Assert.Equal((ReportDisplay.Text, null), ReportDisplays.Effective(ReportTermKind.Text, QueryexType.QxString, null, null, null, null, null));
        }

        [Fact]
        public void A_stated_format_member_overrides_the_inferred_one_member_by_member()
        {
            ReportFormat stated = new(null, true, ReportDateStyle.Long, null, null, null);

            (ReportDisplay? display, ReportFormat? format) = ReportDisplays.Effective(ReportTermKind.Expression, QueryexType.QxNumeric, 0, null, Outermost("year(DueOn)"), null, stated);

            Assert.Equal(ReportDisplay.Integer, display);
            Assert.Equal(new ReportFormat(0, true, ReportDateStyle.Long, null, null, null), format);
        }

        [Fact]
        public void A_stated_calendar_overrides_the_inferred_one_and_the_other_members_stay_inferred()
        {
            ReportFormat stated = new(null, null, null, "et", null, null);

            (ReportDisplay? display, ReportFormat? format) = ReportDisplays.Effective(ReportTermKind.Expression, QueryexType.QxDate, null, null, Outermost("startOfMonth(DueOn, 'uq')"), null, stated);

            Assert.Equal((ReportDisplay.Month, "et"), (display, format?.Calendar));
        }

        [Fact]
        public void A_stated_display_other_than_the_inferred_one_takes_none_of_the_inferred_format()
        {
            (ReportDisplay? display, ReportFormat? format) = ReportDisplays.Effective(ReportTermKind.Expression, QueryexType.QxNumeric, 0, null, Outermost("year(DueOn)"), ReportDisplay.Number, null);

            Assert.Equal(ReportDisplay.Number, display);
            Assert.Equal(new ReportFormat(0, null, null, null, null, null), format);
        }

        [Fact]
        public void Stated_choices_displace_an_inferred_enum()
        {
            ReportChoice[] choices = [new(System.Text.Json.JsonSerializer.SerializeToElement("Plain"), "Ordinary", null, null, null)];

            (ReportDisplay? display, ReportFormat? format) = ReportDisplays.Effective(
                ReportTermKind.Value, QueryexType.QxString, null, "fixture.WidgetKind", null, null, new ReportFormat(null, null, null, null, null, choices));

            Assert.Equal(ReportDisplay.Enum, display);
            Assert.Null(format?.Enum);
            Assert.Same(choices, format?.Choices);
        }

        [Fact]
        public void Defaults_are_never_stored_so_an_edited_expression_takes_its_new_default()
        {
            (ReportDisplay? before, ReportFormat? beforeFormat) = ReportDisplays.Effective(ReportTermKind.Expression, QueryexType.QxDate, null, null, Outermost("startOfMonth(DueOn, 'uq')"), null, null);
            (ReportDisplay? after, ReportFormat? afterFormat) = ReportDisplays.Effective(ReportTermKind.Expression, QueryexType.QxDate, null, null, Outermost("startOfYear(DueOn)"), null, null);

            Assert.Equal((ReportDisplay.Month, "uq"), (before, beforeFormat?.Calendar));
            Assert.Equal((ReportDisplay.Year, "gc"), (after, afterFormat?.Calendar));
        }

        [Theory]
        [InlineData(QueryexType.QxNumeric, ReportDisplay.Number)]
        [InlineData(QueryexType.QxString, ReportDisplay.Text)]
        [InlineData(QueryexType.QxDate, ReportDisplay.Date)]
        [InlineData(QueryexType.QxDateTime, ReportDisplay.DateTime)]
        [InlineData(QueryexType.QxDateTimeOffset, ReportDisplay.Instant)]
        [InlineData(QueryexType.QxBool, ReportDisplay.Bool)]
        [InlineData(QueryexType.QxGuid, ReportDisplay.Text)]
        public void Any_other_absent_display_is_the_type_default(QueryexType type, ReportDisplay display)
        {
            Assert.Equal(display, ReportDisplays.Effective(ReportTermKind.Value, type, null, null, null, null, null).Display);
        }

        [Fact]
        public void A_month_name_with_no_calendar_stated_or_inferred_is_gregorian()
        {
            (ReportDisplay? display, ReportFormat? format) = ReportDisplays.Effective(ReportTermKind.Value, QueryexType.QxNumeric, 0, null, null, ReportDisplay.MonthName, null);

            Assert.Equal((ReportDisplay.MonthName, "gc"), (display, format?.Calendar));
        }

        [Theory]
        [InlineData(ReportDisplay.Number, 4, 4)]
        [InlineData(ReportDisplay.Number, 0, 0)]
        [InlineData(ReportDisplay.Number, null, 6)]
        [InlineData(ReportDisplay.Number, 10, 6)]
        [InlineData(ReportDisplay.Integer, 4, 0)]
        [InlineData(ReportDisplay.Integer, null, 0)]
        [InlineData(ReportDisplay.Percent, 4, 2)]
        [InlineData(ReportDisplay.Percent, 1, 0)]
        [InlineData(ReportDisplay.Percent, null, 4)]
        [InlineData(ReportDisplay.Enum, 2, 2)]
        public void Absent_decimals_are_the_scale_less_2_under_percent_none_under_integer_kept_within_0_to_6(ReportDisplay display, int? scale, int decimals)
        {
            Assert.Equal(decimals, ReportDisplays.DefaultDecimals(display, scale));
            Assert.Equal(decimals, ReportDisplays.Effective(ReportTermKind.Value, QueryexType.QxNumeric, scale, null, null, display, null).Format?.Decimals);
        }

        [Fact]
        public void A_count_shows_no_decimals_and_a_stated_count_wins()
        {
            Assert.Equal(0, ReportDisplays.Effective(ReportTermKind.Expression, QueryexType.QxNumeric, 0, null, Outermost("count()"), null, null).Format?.Decimals);
            Assert.Equal(
                2,
                ReportDisplays.Effective(ReportTermKind.Expression, QueryexType.QxNumeric, 4, null, Outermost("sum(Price)"), null, new ReportFormat(2, null, null, null, null, null)).Format?.Decimals);
        }

        [Fact]
        public void A_display_that_is_not_numeric_takes_no_default_decimals()
        {
            Assert.Null(ReportDisplays.Effective(ReportTermKind.Value, QueryexType.QxNumeric, 2, null, null, ReportDisplay.WeekdayName, null).Format);
            Assert.Null(ReportDisplays.Effective(ReportTermKind.Value, QueryexType.QxDate, null, null, null, null, null).Format);
        }

        /// <summary>An expression's outermost form.</summary>
        /// <param name="expr">The expression.</param>
        /// <returns>The form.</returns>
        private static QueryexOutermost Outermost(string expr)
        {
            return new QueryexEngine().Outermost(expr) ?? throw new InvalidOperationException($"'{expr}' has no outermost form.");
        }

        /// <summary>A display's wire spelling.</summary>
        /// <param name="display">The display.</param>
        /// <returns>The spelling.</returns>
        private static string Spelling(ReportDisplay display)
        {
            return ReportValidator.Spelling(display)!;
        }
    }
}
