// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.Globalization;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Calendars;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Calendars;
using Tellma.Core.Queryex;

namespace Tellma.Core.IntegrationTests.Reports
{
    /// <summary>
    ///     Report runs against real tenant databases, through the reports' <c>run</c> action: each
    ///     argument from its wire or URL text, its refusals and its echo; defaults evaluated with the
    ///     query's own clock; an omitted parameter's atoms folded away; non-Gregorian grouping; the
    ///     totals rule at its boundaries, a totals row read through the ordinals, the partial columns
    ///     dropped; a list's identity, columns and count; a chart's points and their limit; and the
    ///     envelope's stable encoding. The other parts of the class run the access checks, the plan
    ///     cache, the round trips, the abort, the measure failures, the documents that fail at run,
    ///     what a run asks of its batches, the drill payloads, and the pivots.
    ///     The class has its own databases, so it alone seeds their callers and reports.
    /// </summary>
    /// <param name="fixture">The seeded tenant databases.</param>
    [Trait("Category", "Integration")]
    public sealed partial class ReportRunTests(ReportRunDatabase fixture) : IClassFixture<ReportRunDatabase>
    {
        /// <summary>The widgets' resource.</summary>
        private const string Widgets = ReportRunDatabase.Widgets;

        /// <summary>A list of the widgets' codes, the document many runs here use.</summary>
        private const string Codes = /*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "path": "Code" } ] } }""";

        /// <summary>A grant to read every widget.</summary>
        private static readonly (string, string, string?) ReadWidgets = (Widgets, AccessActions.Read, null);

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        // --- Arguments (spec 0033 §4.4) ---

        [Fact]
        public async Task Every_argument_converts_from_its_url_text_and_is_echoed_in_the_wire_encoding_of_its_type()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Url text", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                {
                  "formatVersion": 1,
                  "parameters": [
                    { "key": "Code", "type": "String" },
                    { "key": "Flag", "type": "Bool" },
                    { "key": "Most", "type": "Numeric" },
                    { "key": "Due", "type": "Date" },
                    { "key": "At", "type": "DateTime" },
                    { "key": "Until", "type": "DateTimeOffset" },
                    { "key": "Key", "type": "Guid" }
                  ],
                  "filter": "Code = @Code and IsActive = @Flag and Price <= @Most and DueOn >= @Due and CreatedAt <= @Until",
                  "list": { "columns": [ { "path": "Code" }, { "expr": "@At" }, { "expr": "@Key" } ] }
                }
                """;

            // The keys match ignoring case; every value is a JSON string, as a link's text is.
            ReportResult result = await fixture.RunAsync(subject, Inline(ReportKind.List, Document, arguments: Arguments(
                ("code", "\"W1\""),
                ("FLAG", "\"true\""),
                ("Most", "\"100\""),
                ("Due", "\"2026-01-01\""),
                ("At", "\"2026-01-31T09:30:00.1234567\""),
                ("Until", "\"2099-01-01T00:00:00+03:00\""),
                ("Key", "\"8f0c2c1e-3d4a-4b5c-9d6e-7f8a9b0c1d2e\""))));

            // --- The one widget, the values its columns read back as sent ---
            Assert.Equal(["W1"], Strings(result, 0));
            ReportTable table = result.Table!;
            Assert.Equal(new DateTime(2026, 1, 31, 9, 30, 0).AddTicks(1_234_567), Assert.Single((DateTime[])table.Rows.GetBuffer(table.ColumnOrdinals[1][0])));
            Assert.Equal(Guid.Parse("8f0c2c1e-3d4a-4b5c-9d6e-7f8a9b0c1d2e"), Assert.Single((Guid[])table.Rows.GetBuffer(table.ColumnOrdinals[2][0])));

            // --- Each echo in document order, its key as declared, its value in its type's wire form ---
            Assert.Equal(["Code", "Flag", "Most", "Due", "At", "Until", "Key"], result.Arguments.Select(static argument => argument.Key));
            Assert.All(result.Arguments, static argument => Assert.Equal(ReportArgumentSource.Supplied, argument.Source));
            Assert.Equal(
                [
                    "\"W1\"",
                    "true",
                    "\"100\"",
                    "\"2026-01-01\"",
                    Wire(new DateTime(2026, 1, 31, 9, 30, 0).AddTicks(1_234_567)),
                    Wire(new DateTimeOffset(2099, 1, 1, 0, 0, 0, TimeSpan.FromHours(3))),
                    "\"8f0c2c1e-3d4a-4b5c-9d6e-7f8a9b0c1d2e\"",
                ],
                result.Arguments.Select(static argument => argument.Value!.Value.GetRawText()));
        }

        [Fact]
        public async Task A_number_may_also_arrive_as_a_json_number_and_is_echoed_as_its_string()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Json number", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 1, "parameters": [ { "key": "Most", "type": "Numeric" } ], "filter": "Price <= @Most", "list": { "columns": [ { "path": "Code" } ] } }
                """;

            ReportResult result = await fixture.RunAsync(subject, Inline(ReportKind.List, Document, arguments: Arguments(("Most", "10.5"))));

            Assert.Equal(["W1", "W5"], Strings(result, 0).Order());
            Assert.Equal("\"10.5\"", Assert.Single(result.Arguments).Value!.Value.GetRawText());
        }

        [Fact]
        public async Task A_null_or_a_missing_value_omits_an_optional_parameter_and_refuses_a_required_one_and_a_bad_value_names_its_type()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Refusals", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                {
                  "formatVersion": 1,
                  "parameters": [
                    { "key": "Optional", "type": "Date" },
                    { "key": "SentNull", "type": "Date", "required": true },
                    { "key": "Missing", "type": "Date", "required": true },
                    { "key": "Bad", "type": "Numeric" }
                  ],
                  "filter": "DueOn >= @Optional and DueOn >= @SentNull and DueOn >= @Missing and Price <= @Bad",
                  "list": { "columns": [ { "path": "Code" } ] }
                }
                """;

            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(
                () => fixture.RunAsync(subject, Inline(ReportKind.List, Document, arguments: Arguments(("Optional", "null"), ("SentNull", "null"), ("Bad", "\"many\""), ("Undeclared", "\"x\"")))));

            // --- Every refusal at once, each at its key ---
            Assert.Equal(
                [
                    ("Arguments.SentNull", ReportValidationCodes.ArgumentRequired),
                    ("Arguments.Missing", ReportValidationCodes.ArgumentRequired),
                    ("Arguments.Bad", ReportValidationCodes.ArgumentInvalid),
                ],
                refused.Errors.Select(static error => (error.Path.ToString(), error.Code)));
            Assert.Equal(("Bad", "Numeric"), (refused.Errors[2].Arguments["key"], refused.Errors[2].Arguments["type"]));
        }

        [Fact]
        public async Task A_required_parameter_with_a_default_takes_it_when_nothing_is_sent_and_refuses_a_sent_null()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Required default", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                {
                  "formatVersion": 1,
                  "parameters": [ { "key": "Before", "type": "Date", "required": true, "default": "today()" } ],
                  "filter": "DueOn < @Before",
                  "list": { "columns": [ { "path": "Code" } ] }
                }
                """;

            ReportResult defaulted = await fixture.RunAsync(subject, Inline(ReportKind.List, Document));
            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(
                () => fixture.RunAsync(subject, Inline(ReportKind.List, Document, arguments: Arguments(("Before", "null")))));

            // --- Nothing sent: the default, every dated widget being past; a sent null: refused, the default notwithstanding ---
            ReportArgumentValue echo = Assert.Single(defaulted.Arguments);
            Assert.Equal(("Before", ReportArgumentSource.Default), (echo.Key, echo.Source));
            Assert.Equal(["W1", "W2", "W3", "W5"], Strings(defaulted, 0).Order());
            ValidationError error = Assert.Single(refused.Errors);
            Assert.Equal(("Arguments.Before", ReportValidationCodes.ArgumentRequired), (error.Path.ToString(), error.Code));
        }

        [Fact]
        public async Task An_omitted_optional_parameter_restricts_nothing_so_every_row_returns_even_one_its_column_has_no_value_for()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Omitted", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 1, "parameters": [ { "key": "From", "type": "Date" } ], "filter": "DueOn >= @From", "list": { "columns": [ { "path": "Code" } ] } }
                """;

            ReportResult omitted = await fixture.RunAsync(subject, Inline(ReportKind.List, Document));
            ReportResult nulled = await fixture.RunAsync(subject, Inline(ReportKind.List, Document, arguments: Arguments(("From", "null"))));
            ReportResult supplied = await fixture.RunAsync(subject, Inline(ReportKind.List, Document, arguments: Arguments(("From", "\"2026-03-01\""))));

            // W4 has no due date, yet the omitted atom folded away and kept it.
            Assert.Equal(["W1", "W2", "W3", "W4", "W5"], Strings(omitted, 0).Order());
            Assert.Equal(["W1", "W2", "W3", "W4", "W5"], Strings(nulled, 0).Order());
            Assert.Equal(["W3", "W5"], Strings(supplied, 0).Order());
            ReportArgumentValue echo = Assert.Single(omitted.Arguments);
            Assert.Equal(("From", null, ReportArgumentSource.Omitted), (echo.Key, echo.Value, echo.Source));
        }

        [Fact]
        public async Task A_measure_condition_naming_an_omitted_parameter_folds_away_and_the_totals_read_the_same_partials()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Measure condition", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                {
                  "formatVersion": 1,
                  "parameters": [ { "key": "From", "type": "Date" } ],
                  "summary": { "columns": [ { "path": "Kind" }, { "expr": "sum(Price, DueOn >= @From)" } ], "totals": true }
                }
                """;

            ReportResult omitted = await fixture.RunAsync(subject, Inline(ReportKind.Summary, Document));
            ReportResult supplied = await fixture.RunAsync(subject, Inline(ReportKind.Summary, Document, arguments: Arguments(("From", "\"2026-03-01\""))));

            // --- Omitted: every price; supplied: those due since the first of March, Fancy then having none ---
            Assert.Equal(["Fancy", "Plain"], Strings(omitted, 0));
            Assert.Equal<decimal?>([40m, 40.5m], Numbers(omitted, 1));
            Assert.Equal(80.5m, TotalOf(omitted, 1));
            Assert.Equal<decimal?>([null, 30m], Numbers(supplied, 1));
            Assert.Equal(30m, TotalOf(supplied, 1));
        }

        // --- Defaults (spec 0033 §4.3) ---

        [Fact]
        public async Task Defaults_apply_to_arguments_left_out_and_share_the_querys_clock_and_are_echoed_as_defaults()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Defaults", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                {
                  "formatVersion": 1,
                  "parameters": [
                    { "key": "AsOf", "type": "Date", "default": "today()" },
                    { "key": "Least", "type": "Numeric", "default": "5 * 2" },
                    { "key": "Sent", "type": "Numeric", "default": "1000" }
                  ],
                  "filter": "Price >= @Least and Price <= @Sent",
                  "list": { "columns": [ { "path": "Code" }, { "expr": "today()" }, { "expr": "@AsOf" } ] }
                }
                """;

            ReportResult result = await fixture.RunAsync(subject, Inline(ReportKind.List, Document, arguments: Arguments(("Sent", "\"35\""))));

            // --- The defaults bound the filter: 10 and up, up to the sent 35 ---
            Assert.Equal(["W1", "W3"], Strings(result, 0).Order());
            Assert.Equal(
                [("AsOf", ReportArgumentSource.Default), ("Least", ReportArgumentSource.Default), ("Sent", ReportArgumentSource.Supplied)],
                result.Arguments.Select(static argument => (argument.Key, argument.Source)));
            Assert.Equal(["\"10\"", "\"35\""], result.Arguments.Skip(1).Select(static argument => argument.Value!.Value.GetRawText()));

            // --- The default's today() is the statement's: one clock for both ---
            var asOf = DateOnly.ParseExact(result.Arguments[0].Value!.Value.GetString()!, "yyyy-MM-dd", CultureInfo.InvariantCulture);
            Assert.All(Dates(result, 1), today => Assert.Equal(asOf, today));
            Assert.All(Dates(result, 2), echoed => Assert.Equal(asOf, echoed));
        }

        // --- Calendars (spec 0033 §8.7) ---

        [Theory]
        [InlineData("uq")]
        [InlineData("et")]
        public async Task A_summary_groups_by_a_month_of_another_calendar(string calendar)
        {
            (_, string subject) = await fixture.SeedCallerAsync("Calendar " + calendar, ReadWidgets);
            string document = $$"""
                {
                  "formatVersion": 1,
                  "filter": "DueOn != null",
                  "summary": { "columns": [ { "expr": "month(DueOn, '{{calendar}}')" }, { "expr": "count()" } ] }
                }
                """;
            ICalendarSystem system = calendar == "uq" ? new UmAlQuraCalendarSystem() : new EthiopianCalendarSystem();
            DateOnly[] due = [new(2026, 1, 15), new(2026, 2, 20), new(2026, 3, 10), new(2026, 4, 5)];

            ReportResult result = await fixture.RunAsync(subject, Inline(ReportKind.Summary, document));

            // --- One row per month in that calendar, ordered by it, counting the widgets due in it ---
            (decimal Month, decimal Count)[] expected = [.. due
                .GroupBy(date => system.Decompose(date).Month)
                .OrderBy(static group => group.Key)
                .Select(static group => ((decimal)group.Key, (decimal)group.Count()))];
            Assert.Equal(expected, Numbers(result, 0).Zip(Numbers(result, 1), static (month, count) => (month!.Value, count!.Value)));
        }

        // --- Totals (spec 0033 §8.4) ---

        [Theory]
        [InlineData(null, 0, 5, 5, true)]
        [InlineData(null, 0, 4, 4, false)]
        [InlineData(5, 0, 5, 5, true)]
        [InlineData(3, 0, 5, 3, true)]
        [InlineData(5, 0, 4, 4, false)]
        [InlineData(null, 1, 10, 4, false)]
        public async Task A_summary_totals_its_rows_only_when_the_page_holds_every_row(int? top, int skip, int take, int rows, bool totalled)
        {
            (_, string subject) = await fixture.SeedCallerAsync("Totals", ReadWidgets);
            string topMember = top is int value ? string.Create(CultureInfo.InvariantCulture, $", \"top\": {value}") : string.Empty;
            string document = $$"""
                { "formatVersion": 1, "summary": { "columns": [ { "path": "Code" }, { "expr": "sum(Price)" }, { "expr": "count()" } ], "totals": true{{topMember}} } }
                """;

            ReportResult result = await fixture.RunAsync(subject, Inline(ReportKind.Summary, document, skip: skip, take: take));

            ReportTable table = result.Table!;
            Assert.Equal(rows, table.Rows.RowCount);
            Assert.Equal((totalled, !totalled), (table.Totals is not null, table.TotalsOmitted));
            if (totalled)
            {
                // The totals are the shown rows', and equal their sum.
                Assert.Equal(Numbers(result, 1).Sum(), TotalOf(result, 1));
                Assert.Equal(rows, TotalOf(result, 2));
            }
        }

        [Theory]
        [InlineData(ReportKind.List, 3)]
        [InlineData(ReportKind.List, 4)]
        [InlineData(ReportKind.Summary, 3)]
        [InlineData(ReportKind.Summary, 4)]
        public async Task A_page_at_or_past_the_top_shows_no_row_and_no_totals_but_counts_up_to_the_top(ReportKind kind, int skip)
        {
            (_, string subject) = await fixture.SeedCallerAsync("Past the top", ReadWidgets);
            string document = kind == ReportKind.List
                ? /*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "path": "Code" } ], "top": 3 } }"""
                : /*lang=json,strict*/ """{ "formatVersion": 1, "summary": { "columns": [ { "path": "Code" }, { "expr": "sum(Price)" } ], "totals": true, "top": 3 } }""";

            ReportResult result = await fixture.RunAsync(subject, Inline(kind, document, skip: skip, take: 10, includeCount: true));

            // --- No row, the count capped at the top; a summary's totals omitted rather than computed over nothing ---
            ReportTable table = result.Table!;
            Assert.Equal(0, table.Rows.RowCount);
            Assert.Equal((3, false), (table.Count, table.CountCapped));
            Assert.Null(table.Totals);
            Assert.Equal(kind == ReportKind.Summary, table.TotalsOmitted);
            Assert.Equal(kind == ReportKind.List ? ["Code"] : ["Code", null], result.Columns.Select(static column => column.Path));
        }

        [Fact]
        public async Task A_summary_total_equals_its_rows_read_through_the_ordinals_with_a_null_key_cell()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Null keys", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 1, "summary": { "columns": [ { "path": "OptionalKind" }, { "expr": "sum(Price)" }, { "expr": "count()" } ], "totals": true } }
                """;

            ReportResult result = await fixture.RunAsync(subject, Inline(ReportKind.Summary, Document));

            // --- (None) first, its key cell null; every key cell of the totals row null ---
            Assert.Equal([null, "Fancy", "Plain"], Strings(result, 0));
            QueryRowSet totals = result.Table!.Totals!;
            Assert.True(totals.IsNull(result.Table.ColumnOrdinals[0][0], 0));

            // --- Each measure's total is the sum of its rows ---
            Assert.Equal<decimal?>([40m, 30m, 10.5m], Numbers(result, 1));
            Assert.Equal(80.5m, TotalOf(result, 1));
            Assert.Equal(5m, TotalOf(result, 2));
            Assert.Equal(Numbers(result, 2).Sum(), TotalOf(result, 2));
        }

        [Fact]
        public async Task A_measure_over_today_and_an_argument_totals_with_the_statements_clock_and_the_runs_value()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Clock and argument", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                {
                  "formatVersion": 1,
                  "parameters": [ { "key": "Rate", "type": "Numeric" } ],
                  "summary": { "columns": [ { "path": "Kind" }, { "expr": "sum(Price, DueOn < today()) * @Rate" } ], "totals": true }
                }
                """;

            ReportResult result = await fixture.RunAsync(subject, Inline(ReportKind.Summary, Document, arguments: Arguments(("Rate", "\"2\""))));

            // --- Every due date is past: Fancy's one dated widget has no price, Plain's three sum to 40.5 ---
            Assert.Equal<decimal?>([null, 81m], Numbers(result, 1));
            Assert.Equal(81m, TotalOf(result, 1));
        }

        [Fact]
        public async Task A_ratios_partial_columns_never_reach_the_rows_and_its_total_is_the_ratio_of_the_sums()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Ratio", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 1, "summary": { "columns": [ { "path": "Kind" }, { "expr": "sum(Price) / count()" } ], "totals": true } }
                """;

            ReportResult result = await fixture.RunAsync(subject, Inline(ReportKind.Summary, Document));

            // --- Only the terms' columns, which the ordinals index exactly ---
            ReportTable table = result.Table!;
            Assert.Equal(table.ColumnOrdinals.Sum(static ordinals => ordinals.Count), table.Rows.Columns.Count);
            Assert.Equal(table.Rows.Columns.Count, table.Totals!.Columns.Count);

            // --- Each group's average, and the total as the average over every row ---
            Assert.Equal(["Fancy", "Plain"], Strings(result, 0));
            Assert.Equal<decimal?>([20m, 13.5m], Numbers(result, 1));
            Assert.Equal(16.1m, TotalOf(result, 1));
        }

        // --- Lists (spec 0033 §9.2) ---

        [Fact]
        public async Task A_list_selects_its_root_id_first_and_describes_each_column_with_its_count()
        {
            (_, string subject) = await fixture.SeedCallerAsync("List", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 1, "list": { "columns": [ { "path": "Code" }, { "path": "Price" }, { "path": "CreatedBy", "label1": "Author" } ], "orderBy": [ { "term": 0 } ] } }
                """;

            ReportResult result = await fixture.RunAsync(subject, Inline(ReportKind.List, Document, take: 2, includeCount: true));

            // --- The page, the count of every row, and the identity: the root's id first ---
            ReportTable table = result.Table!;
            Assert.Equal(["W1", "W2"], Strings(result, 0));
            Assert.Equal((5, false), (table.Count, table.CountCapped));
            Assert.Equal(new ReportRowIdentity(0, Widgets, null, null, null, null), table.Identity);
            Assert.Equal<int[]>([1, 2], [table.ColumnOrdinals[0][0], table.ColumnOrdinals[1][0]]);
            Assert.True(table.ColumnOrdinals[2].Count >= 2);
            Assert.Null(table.Totals);
            Assert.False(table.TotalsOmitted);

            // --- The columns: values and a navigation, labelled as stored ---
            Assert.Equal(
                [
                    (ReportColumnRole.Column, ReportColumnKind.Value, QueryexType.QxString, null, "Code", null, null),
                    (ReportColumnRole.Column, ReportColumnKind.Value, QueryexType.QxNumeric, 4, "Price", null, null),
                    (ReportColumnRole.Column, ReportColumnKind.Navigation, QueryexType.QxNumeric, null, "CreatedBy", "core.User", "Author"),
                ],
                result.Columns.Select(static column => (column.Role, column.Kind, column.Type, column.Scale, column.Path, column.Entity, column.Label1)));
            Assert.Null(result.Drill);
            Assert.Null(result.Id);
            Assert.Equal((ReportKind.List, Widgets), (result.Kind, result.Root));
        }

        [Fact]
        public async Task A_page_above_the_largest_is_refused_naming_the_limit()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Largest page", ReadWidgets);

            LimitExceededException refused = await Assert.ThrowsAsync<LimitExceededException>(
                () => fixture.RunAsync(subject, Inline(ReportKind.List, Codes, take: 10_001)));

            Assert.Equal((LimitNames.MaxTake, 10_001, 10_000), (refused.Limit, refused.Actual, refused.Maximum));
        }

        // --- Charts (spec 0033 §8.4, §9.2) ---

        [Fact]
        public async Task A_chart_returns_every_point_with_its_layout_and_no_count()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Chart", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 1, "chart": { "type": "bar", "dimensions": [ { "path": "Kind" } ], "measure": { "expr": "count()" }, "options": { "legend": "top" } } }
                """;

            ReportResult result = await fixture.RunAsync(subject, Inline(ReportKind.Chart, Document, take: 1, includeCount: true));

            // --- Every point, whatever the page asked; the dimension then the measure ---
            Assert.Equal(["Fancy", "Plain"], Strings(result, 0));
            Assert.Equal<decimal?>([2m, 3m], Numbers(result, 1));
            Assert.Null(result.Table!.Count);
            Assert.Equal([ReportColumnRole.Dimension, ReportColumnRole.Measure], result.Columns.Select(static column => column.Role));
            Assert.Equal("bar", result.Chart!.Type);
            Assert.NotNull(result.Chart.Options);
            Assert.NotNull(result.Drill);
        }

        [Fact]
        public async Task A_chart_with_more_points_than_its_most_is_refused_naming_the_limit()
        {
            await using ServiceProvider instance = fixture.Connect.CreateInstance(
                static services => services.PostConfigure<ReportsOptions>(static options => options.MaxChartPoints = 1));
            (_, string subject) = await fixture.SeedCallerAsync("Too many points", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 1, "chart": { "type": "bar", "dimensions": [ { "path": "Kind" } ], "measure": { "expr": "count()" } } }
                """;

            LimitExceededException refused = await Assert.ThrowsAsync<LimitExceededException>(
                () => fixture.RunAsync(subject, Inline(ReportKind.Chart, Document), services: instance));

            Assert.Equal((ReportLimitNames.TooManyPoints, 2, 1), (refused.Limit, refused.Actual, refused.Maximum));
        }

        // --- The envelope (spec 0033 §9.1) ---

        [Fact]
        public async Task A_stored_reports_envelope_is_byte_stable_and_carries_its_cells_in_the_wire_encoding()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Envelope", ReadWidgets);
            int id = await fixture.SaveAsync(subject, ReportKind.Summary, /*lang=json,strict*/ """
                { "formatVersion": 1, "parameters": [ { "key": "From", "type": "Date" } ], "filter": "DueOn >= @From", "summary": { "columns": [ { "path": "Kind" }, { "expr": "sum(Price)" } ], "totals": true } }
                """);
            ReportRunRequest request = new(id, null, Arguments(("From", "\"2026-01-01\"")));

            ReportResult first = await fixture.RunAsync(subject, request);
            ReportResult second = await fixture.RunAsync(subject, request);

            // --- The same run twice, the same bytes but for the request's time ---
            string text = Serialized(first);
            Assert.Equal(text, Serialized(second));

            // --- The members a client reads, in their wire spelling ---
            using var envelope = JsonDocument.Parse(text);
            JsonElement root = envelope.RootElement;
            Assert.Equal(id, root.GetProperty("id").GetInt32());
            Assert.Equal(Spelled(ReportKind.Summary), root.GetProperty("kind").GetString());
            Assert.Equal("Run", root.GetProperty("title").GetString());
            JsonElement argument = Assert.Single(root.GetProperty("arguments").EnumerateArray());
            Assert.Equal(("From", "2026-01-01", Spelled(ReportArgumentSource.Supplied)), (argument.GetProperty("key").GetString(), argument.GetProperty("value").GetString(), argument.GetProperty("source").GetString()));
            Assert.Equal(Spelled(ReportColumnRole.Dimension), root.GetProperty("columns")[0].GetProperty("role").GetString());

            // A decimal cell and a decimal total both travel as strings at full scale; Fancy's one due widget has no price.
            JsonElement table = root.GetProperty("table");
            Assert.Equal(/*lang=json,strict*/ """[["Fancy",null],["Plain","40.5000"]]""", table.GetProperty("rows").GetProperty("rows").GetRawText());
            Assert.Equal(/*lang=json,strict*/ """[[null,"40.5000"]]""", table.GetProperty("totals").GetProperty("rows").GetRawText());
            Assert.False(table.GetProperty("totalsOmitted").GetBoolean());

            // A member with no value, such as a summary's cube, is left out.
            Assert.False(root.TryGetProperty("cube", out _));
        }

        // --- Helpers ---

        /// <summary>A request for an inline report over the widgets.</summary>
        /// <param name="kind">The kind.</param>
        /// <param name="document">The document.</param>
        /// <param name="name">The name of a report a page declares; null for the studio's.</param>
        /// <param name="arguments">The arguments; null for none.</param>
        /// <param name="skip">The rows to skip.</param>
        /// <param name="take">The rows to take; null for the default page.</param>
        /// <param name="includeCount">Whether to count the rows.</param>
        /// <param name="dashboardId">The dashboard named, which an inline run ignores; null for none.</param>
        /// <param name="root">The report's root.</param>
        /// <returns>The request.</returns>
        private static ReportRunRequest Inline(
            ReportKind kind,
            string document,
            string? name = null,
            Dictionary<string, JsonElement>? arguments = null,
            int skip = 0,
            int? take = null,
            bool includeCount = false,
            int? dashboardId = null,
            string root = Widgets)
        {
            using var parsed = JsonDocument.Parse(document);
            return new ReportRunRequest(null, new ReportInline(root, kind, parsed.RootElement.Clone(), name, null), arguments, dashboardId, skip, take, includeCount);
        }

        /// <summary>A request's arguments, each a key and its JSON text.</summary>
        /// <param name="arguments">The keys and JSON texts.</param>
        /// <returns>The arguments by key, as the request binds them.</returns>
        private static Dictionary<string, JsonElement> Arguments(params (string Key, string Json)[] arguments)
        {
            Dictionary<string, JsonElement> values = new(StringComparer.Ordinal);
            foreach ((string key, string json) in arguments)
            {
                using var parsed = JsonDocument.Parse(json);
                values[key] = parsed.RootElement.Clone();
            }

            return values;
        }

        /// <summary>A value as the platform writes it on the wire.</summary>
        /// <typeparam name="T">The value's type.</typeparam>
        /// <param name="value">The value.</param>
        /// <returns>The JSON text.</returns>
        private static string Wire<T>(T value)
        {
            return JsonSerializer.Serialize(value, TellmaJson.Options);
        }

        /// <summary>An enum value's wire spelling.</summary>
        /// <typeparam name="T">The enum.</typeparam>
        /// <param name="value">The value.</param>
        /// <returns>The spelling.</returns>
        private static string Spelled<T>(T value)
            where T : struct, Enum
        {
            return JsonSerializer.SerializeToElement(value, TellmaJson.Options).GetString()!;
        }

        /// <summary>A result as the route writes it, its request time fixed so two runs compare.</summary>
        /// <param name="result">The result.</param>
        /// <returns>The JSON text.</returns>
        private static string Serialized(ReportResult result)
        {
            return JsonSerializer.Serialize(result with { ExecutedAt = DateTimeOffset.UnixEpoch }, TellmaJson.Options);
        }

        /// <summary>The text cells of a result's column, read through its ordinals, nulls included.</summary>
        /// <param name="result">The result.</param>
        /// <param name="column">The result column.</param>
        /// <returns>The values.</returns>
        private static List<string?> Strings(ReportResult result, int column)
        {
            QueryRowSet rows = result.Table!.Rows;
            int ordinal = result.Table.ColumnOrdinals[column][0];
            string?[] values = (string?[])rows.GetBuffer(ordinal);
            return [.. values.Select((value, row) => rows.IsNull(ordinal, row) ? null : value)];
        }

        /// <summary>The numeric cells of a result's column as decimals, read through its ordinals, nulls included.</summary>
        /// <param name="result">The result.</param>
        /// <param name="column">The result column.</param>
        /// <returns>The values.</returns>
        private static List<decimal?> Numbers(ReportResult result, int column)
        {
            return Numbers(result.Table!.Rows, result.Table.ColumnOrdinals[column][0]);
        }

        /// <summary>The numeric cells of a row-set column as decimals, nulls included.</summary>
        /// <param name="rows">The rows.</param>
        /// <param name="ordinal">The row-set column.</param>
        /// <returns>The values.</returns>
        private static List<decimal?> Numbers(QueryRowSet rows, int ordinal)
        {
            Array buffer = rows.GetBuffer(ordinal);
            return [.. Enumerable.Range(0, rows.RowCount).Select(row => rows.IsNull(ordinal, row) ? (decimal?)null : Convert.ToDecimal(buffer.GetValue(row), CultureInfo.InvariantCulture))];
        }

        /// <summary>The date cells of a result's column, read through its ordinals.</summary>
        /// <param name="result">The result.</param>
        /// <param name="column">The result column.</param>
        /// <returns>The values.</returns>
        private static DateOnly[] Dates(ReportResult result, int column)
        {
            return (DateOnly[])result.Table!.Rows.GetBuffer(result.Table.ColumnOrdinals[column][0]);
        }

        /// <summary>A measure's total in the totals row, read through its column's ordinals.</summary>
        /// <param name="result">The result.</param>
        /// <param name="column">The result column.</param>
        /// <returns>The total; null for an absent one.</returns>
        private static decimal? TotalOf(ReportResult result, int column)
        {
            return Assert.Single(Numbers(Assert.IsType<QueryRowSet>(result.Table!.Totals), result.Table.ColumnOrdinals[column][0]));
        }
    }
}
