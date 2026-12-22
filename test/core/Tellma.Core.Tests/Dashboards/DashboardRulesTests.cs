// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Dashboards;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Dashboards;
using Tellma.Core.Tests.Reports;

namespace Tellma.Core.Tests.Dashboards
{
    /// <summary>
    ///     A dashboard's save rules over hand-built rows: the refresh intervals, the parameters and
    ///     their displays, each widget's type, subject, coded report key, access, grid cell, overlap
    ///     and settings, and a report widget's bindings against a stored and a coded report's
    ///     parameters, each failure reported with its code at its path.
    /// </summary>
    public sealed class DashboardRulesTests(ReportValidatorFixture fixture) : IClassFixture<ReportValidatorFixture>
    {
        /// <summary>The report widget's type.</summary>
        private const string ReportType = "core.report";

        /// <summary>A type with no settings and no subject.</summary>
        private const string ListType = "core.recents";

        /// <summary>A type whose settings declare an annotated member.</summary>
        private const string GaugeType = "fixture.gauge";

        /// <summary>The stored report whose <c>AsOf</c> is required with no default.</summary>
        private const int OverdueId = 7;

        /// <summary>The stored report whose <c>AsOf</c> has a default and whose <c>Who</c> is a widget.</summary>
        private const int DefaultedId = 8;

        /// <summary>The coded report the saver may run.</summary>
        private const string ExposureKey = "sm-exposure";

        /// <summary>The coded report the saver may not run.</summary>
        private const string SecretKey = "sm-secret";

        /// <summary>The registered widget types.</summary>
        private static readonly FakeWidgetTypes Types = new(
            new WidgetTypeDescriptor(ListType, "core", null, WidgetSubject.None),
            new WidgetTypeDescriptor(ReportType, "core", typeof(ReportWidgetSettings), WidgetSubject.Report),
            new WidgetTypeDescriptor(GaugeType, "fixture", typeof(GaugeSettings), WidgetSubject.None));

        /// <summary>The coded reports: one with a required parameter without a default, a defaulted one and an entity; one the saver may not run.</summary>
        private static readonly FakeCodedReports Coded = new(
            Descriptor(ExposureKey, "sm.Exposure",
                new CodedReportParameter("AsOf", "Date", false, null, Required: true, HasDefault: false, "Sm_AsOf", null, null),
                new CodedReportParameter("From", "Date", false, null, Required: true, HasDefault: true, "Sm_From", null, null),
                new CodedReportParameter("Gadget", "Numeric", true, "fixture.Widget", Required: false, HasDefault: false, "Sm_Gadget", null, null)),
            Descriptor(SecretKey, "sm.Secret"));

        // -----------------------------------------------------------------------------------------
        // The dashboard: refresh and parameters (§5.1)
        // -----------------------------------------------------------------------------------------

        [Theory]
        [InlineData(null, false)]
        [InlineData(5, false)]
        [InlineData(1440, false)]
        [InlineData(4, true)]
        [InlineData(1441, true)]
        [InlineData(0, true)]
        public void The_dashboards_refresh_is_null_or_from_the_minimum_to_a_day(int? minutes, bool refused)
        {
            Dashboard row = Row(refreshMinutes: minutes);

            List<(string Path, string Code)> errors = Codes(Check(row, minRefreshMinutes: 5));

            Assert.Equal(refused ? [("[0].RefreshMinutes", DashboardValidationCodes.RefreshOutOfRange)] : [], errors);
        }

        [Fact]
        public void A_refresh_refusal_names_the_configured_minimum()
        {
            ValidationError error = Assert.Single(Check(Row(refreshMinutes: 2), minRefreshMinutes: 5));

            Assert.Equal(5, error.Arguments["min"]);
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "key": "AsOf" }""")]
        [InlineData(/*lang=json,strict*/ """{ "type": "Date" }""")]
        [InlineData(/*lang=json,strict*/ """{ "key": null, "type": "Date" }""")]
        [InlineData(/*lang=json,strict*/ """{ "Key": "AsOf", "type": "Date" }""")]
        [InlineData(/*lang=json,strict*/ """{ "key": "AsOf", "type": "Money" }""")]
        [InlineData(/*lang=json,strict*/ """{ "key": "AsOf", "type": "Date", "colour": "red" }""")]
        [InlineData(/*lang=json,strict*/ """{ "key": "AsOf", "type": "Date", "required": "yes" }""")]
        [InlineData(/*lang=json,strict*/ """42""")]
        public void A_parameter_that_does_not_bind_is_refused_with_its_index(string item)
        {
            ValidationError error = Assert.Single(Check(Row(parameters: $$"""[ { "key": "Kept", "type": "String" }, {{item}} ]""")));

            Assert.Equal(("[0].ParametersJson", DashboardValidationCodes.ParametersInvalid), (error.Path.ToString(), error.Code));
            Assert.Equal((1, 2), (error.Arguments["index"], error.Arguments["position"]));
        }

        [Theory]
        [InlineData("{}")]
        [InlineData("[")]
        [InlineData("\"AsOf\"")]
        public void A_parameters_document_that_is_no_array_is_refused_as_a_whole(string json)
        {
            ValidationError error = Assert.Single(Check(Row(parameters: json)));

            Assert.Equal(("[0].ParametersJson", DashboardValidationCodes.ParametersInvalid), (error.Path.ToString(), error.Code));
            Assert.Empty(error.Arguments);
        }

        [Fact]
        public void A_parameters_document_over_its_size_is_refused_as_a_whole()
        {
            string json = $$"""[ { "key": "Note", "type": "String", "label1": "{{new string('a', DashboardRules.MaxParametersBytes)}}" } ]""";

            Assert.Equal([("[0].ParametersJson", DashboardValidationCodes.ParametersInvalid)], Codes(Check(Row(parameters: json))));
        }

        [Fact]
        public void A_dashboard_declares_at_most_twenty_parameters()
        {
            string twenty = "[" + string.Join(",", Enumerable.Range(0, 20).Select(static i => $$"""{ "key": "P{{i}}", "type": "String" }""")) + "]";
            string twentyOne = "[" + string.Join(",", Enumerable.Range(0, 21).Select(static i => $$"""{ "key": "P{{i}}", "type": "String" }""")) + "]";

            Assert.Empty(Check(Row(parameters: twenty)));
            ValidationError error = Assert.Single(Check(Row(parameters: twentyOne)));
            Assert.Equal(("[0].ParametersJson", DashboardValidationCodes.TooManyParameters, 20), (error.Path.ToString(), error.Code, error.Arguments["max"]));
        }

        [Theory]
        [InlineData("1st")]
        [InlineData("As Of")]
        [InlineData("As-Of")]
        public void A_parameter_key_follows_the_report_parameters_grammar(string key)
        {
            ValidationError error = Assert.Single(Check(Row(parameters: $$"""[ { "key": "{{key}}", "type": "Date" } ]""")));

            Assert.Equal(("[0].ParametersJson", DashboardValidationCodes.ParameterKeyInvalid, 0, 1), (error.Path.ToString(), error.Code, error.Arguments["index"], error.Arguments["position"]));
        }

        [Fact]
        public void A_parameter_key_is_unique_ignoring_case()
        {
            ValidationError error = Assert.Single(Check(Row(parameters: /*lang=json,strict*/ """[ { "key": "AsOf", "type": "Date" }, { "key": "asof", "type": "Date" } ]""")));

            Assert.Equal(("[0].ParametersJson", DashboardValidationCodes.ParameterKeyDuplicate, 1, 2), (error.Path.ToString(), error.Code, error.Arguments["index"], error.Arguments["position"]));
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "key": "Who", "type": "String", "entity": "fixture.Widget" }""")]
        [InlineData(/*lang=json,strict*/ """{ "key": "Who", "type": "Numeric", "entity": "fixture.WidgetPart" }""")]
        [InlineData(/*lang=json,strict*/ """{ "key": "Who", "type": "Numeric", "entity": "fixture.Nope" }""")]
        public void A_parameter_entity_sits_on_a_numeric_parameter_and_names_a_queryable_entity(string item)
        {
            ValidationError error = Assert.Single(Check(Row(parameters: $$"""[ { "key": "AsOf", "type": "Date" }, {{item}} ]""")));

            Assert.Equal(("[0].ParametersJson", DashboardValidationCodes.ParameterEntityInvalid, 1, 2), (error.Path.ToString(), error.Code, error.Arguments["index"], error.Arguments["position"]));
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "key": "P", "type": "Date", "display": "percent" }""", "display")]
        [InlineData(/*lang=json,strict*/ """{ "key": "P", "type": "Numeric", "display": "number", "format": { "dateStyle": "long" } }""", "display")]
        [InlineData(/*lang=json,strict*/ """{ "key": "P", "type": "String", "display": "enum" }""", "enum-source")]
        [InlineData(/*lang=json,strict*/ """{ "key": "P", "type": "String", "display": "text", "format": { "enum": "fixture.WidgetKind" } }""", "enum-source")]
        [InlineData(/*lang=json,strict*/ """{ "key": "P", "type": "String", "display": "enum", "format": { "enum": "fixture.Nope" } }""", "unknown-enum")]
        [InlineData(/*lang=json,strict*/ """{ "key": "P", "type": "String", "display": "enum", "format": { "choices": [] } }""", "choice")]
        [InlineData(/*lang=json,strict*/ """{ "key": "P", "type": "Numeric", "display": "enum", "format": { "choices": [ { "value": "open" } ] } }""", "choice")]
        public void A_parameter_display_follows_the_report_parameters_rules_and_names_its_rule(string item, string rule)
        {
            ValidationError error = Assert.Single(Check(Row(parameters: $$"""[ { "key": "AsOf", "type": "Date" }, {{item}} ]""")));

            Assert.Equal(("[0].ParametersJson", DashboardValidationCodes.ParameterDisplayInvalid), (error.Path.ToString(), error.Code));
            Assert.Equal((1, 2, rule), (error.Arguments["index"], error.Arguments["position"], error.Arguments["rule"]));
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "key": "P", "type": "String", "format": { "grouping": false } }""")]
        [InlineData(/*lang=json,strict*/ """{ "key": "P", "type": "String", "display": "text", "format": { "decimals": 2 } }""")]
        [InlineData(/*lang=json,strict*/ """{ "key": "P", "type": "Bool", "display": "bool", "format": { "grouping": false } }""")]
        [InlineData(/*lang=json,strict*/ """{ "key": "P", "type": "Numeric", "display": "number", "format": { "decimals": 7 } }""")]
        public void Decimals_and_grouping_suit_only_a_numeric_parameter_and_decimals_stay_within_six(string item)
        {
            ValidationError error = Assert.Single(Check(Row(parameters: $"[ {item} ]")));

            Assert.Equal((DashboardValidationCodes.ParameterDisplayInvalid, 0, "display"), (error.Code, error.Arguments["index"], error.Arguments["rule"]));
        }

        [Fact]
        public void Each_display_with_every_format_member_it_takes_has_no_errors()
        {
            // One parameter per type and display, each with every format member the dashboard's
            // settings dialog offers for it: decimals for number and percent, grouping for those and
            // integer, a calendar for a month name and a date, and a date style for a date.
            string json = /*lang=json,strict*/ """
                [
                  { "key": "N1", "type": "Numeric", "display": "number", "format": { "decimals": 6, "grouping": false } },
                  { "key": "N2", "type": "Numeric", "display": "integer", "format": { "grouping": false } },
                  { "key": "N3", "type": "Numeric", "display": "percent", "format": { "decimals": 0, "grouping": false } },
                  { "key": "N4", "type": "Numeric", "display": "monthName", "format": { "calendar": "uq" } },
                  { "key": "N5", "type": "Numeric", "display": "weekdayName" },
                  { "key": "N6", "type": "Numeric", "display": "enum", "format": { "choices": [ { "value": 1, "label1": "One" } ] } },
                  { "key": "N7", "type": "Numeric", "entity": "fixture.Widget" },
                  { "key": "S1", "type": "String", "display": "text" },
                  { "key": "S2", "type": "String", "display": "enum", "format": { "choices": [ { "value": "open", "label1": "Open" } ] } },
                  { "key": "B1", "type": "Bool", "display": "bool" },
                  { "key": "B2", "type": "Bool", "display": "enum", "format": { "choices": [ { "value": true, "label1": "Yes" } ] } },
                  { "key": "D1", "type": "Date", "display": "date", "format": { "dateStyle": "long", "calendar": "et" } },
                  { "key": "T1", "type": "DateTime" },
                  { "key": "T2", "type": "DateTimeOffset" },
                  { "key": "G1", "type": "Guid" }
                ]
                """;

            Assert.Empty(Check(Row(parameters: json)));
        }

        [Fact]
        public void Valid_parameters_of_every_display_have_no_errors()
        {
            string json = /*lang=json,strict*/ """
                [
                  { "key": "AsOf", "type": "date", "required": true, "label1": "As of", "display": "date" },
                  { "key": "Who", "type": "Numeric", "entity": "fixture.Widget" },
                  { "key": "Share", "type": "Numeric", "display": "percent", "format": { "decimals": 1 } },
                  { "key": "Kind", "type": "String", "display": "enum", "format": { "enum": "fixture.WidgetKind" } },
                  { "key": "State", "type": "String", "display": "enum", "format": { "choices": [ { "value": "open", "label1": "Open" } ] } }
                ]
                """;

            Assert.Empty(Check(Row(parameters: json)));

            // The type accepted in any case is stored as the vocabulary spells it.
            Assert.Equal(["Date", "Numeric", "Numeric", "String", "String"], TypesOf(DashboardRules.CanonicalParameters(json)));
        }

        [Fact]
        public void A_parameters_document_already_canonical_or_malformed_is_stored_as_given()
        {
            const string Canonical = /*lang=json,strict*/ """[ { "key": "AsOf", "type": "Date" } ]""";
            const string Malformed = /*lang=json,strict*/ """[ { "key": "AsOf", "type": "date" }, { "key": "Bad", "type": "Money" } ]""";

            Assert.Same(Canonical, DashboardRules.CanonicalParameters(Canonical));
            Assert.Same(Malformed, DashboardRules.CanonicalParameters(Malformed));
            Assert.Null(DashboardRules.CanonicalParameters(null));
        }

        // -----------------------------------------------------------------------------------------
        // Each widget: type, subject, key, access, grid and settings (§5.2)
        // -----------------------------------------------------------------------------------------

        [Fact]
        public void A_widget_type_is_registered()
        {
            ValidationError error = Assert.Single(Check(Row(Widget("fixture.nope"))));

            Assert.Equal(("[0].Widgets[0].Type", DashboardValidationCodes.WidgetTypeUnknown, "fixture.nope"), (error.Path.ToString(), error.Code, error.Arguments["type"]));
        }

        [Theory]
        [InlineData(ReportType, null, null)]
        [InlineData(ReportType, OverdueId, ExposureKey)]
        [InlineData(ListType, OverdueId, null)]
        [InlineData(ListType, null, ExposureKey)]
        public void A_report_widget_names_exactly_one_report_and_another_names_none(string type, int? reportId, string? reportKey)
        {
            Dashboard row = Row(Widget(type, reportId: reportId, reportKey: reportKey, settings: Bound("AsOf", /*lang=json,strict*/ """{ "value": "2026-12-31" }""")));

            List<(string Path, string Code)> errors = Codes(Check(row));

            Assert.Contains(("[0].Widgets[0]", DashboardValidationCodes.WidgetSubjectInvalid), errors);
        }

        [Theory]
        [InlineData("Sm-exposure")]
        [InlineData("exposure")]
        [InlineData("sm--exposure")]
        [InlineData("sm-unknown")]
        public void An_added_report_key_is_well_formed_and_names_a_coded_report(string key)
        {
            ValidationError error = Assert.Single(Check(Row(Widget(ReportType, reportKey: key))));

            Assert.Equal(("[0].Widgets[0].ReportKey", DashboardValidationCodes.ReportKeyInvalid), (error.Path.ToString(), error.Code));
        }

        [Fact]
        public void A_report_key_longer_than_its_column_is_refused_even_when_kept()
        {
            string key = "sm-" + new string('a', DashboardRules.MaxReportKeyLength);
            DashboardWidget stored = Widget(ReportType, id: 3, reportKey: key);

            ValidationError error = Assert.Single(Check(Row(Widget(ReportType, id: 3, reportKey: key)), before: Row(stored)));

            Assert.Equal(("[0].Widgets[0].ReportKey", DashboardValidationCodes.ReportKeyInvalid), (error.Path.ToString(), error.Code));
        }

        [Fact]
        public void An_added_report_key_names_a_report_the_saver_may_run()
        {
            ValidationError error = Assert.Single(Check(Row(Widget(ReportType, reportKey: SecretKey))));

            Assert.Equal(("[0].Widgets[0].ReportKey", DashboardValidationCodes.ReportInvisible), (error.Path.ToString(), error.Code));
        }

        [Fact]
        public void A_kept_report_key_stays_valid_when_its_report_is_gone_or_the_saver_may_not_run_it()
        {
            Dashboard before = Row(Widget(ReportType, id: 3, reportKey: "sm-removed"), Widget(ReportType, id: 4, reportKey: SecretKey, y: 10));
            Dashboard row = Row(Widget(ReportType, id: 3, reportKey: "sm-removed", w: 4), Widget(ReportType, id: 4, reportKey: SecretKey, y: 12));

            Assert.Empty(Check(row, before: before));
        }

        [Fact]
        public void A_report_key_changed_on_a_kept_widget_is_judged_as_added()
        {
            Dashboard before = Row(Widget(ReportType, id: 3, reportKey: "sm-removed"));
            Dashboard row = Row(Widget(ReportType, id: 3, reportKey: SecretKey));

            Assert.Equal([("[0].Widgets[0].ReportKey", DashboardValidationCodes.ReportInvisible)], Codes(Check(row, before: before)));
        }

        [Fact]
        public void A_kept_widget_moved_to_another_id_is_judged_as_added()
        {
            Dashboard before = Row(Widget(ReportType, id: 3, reportKey: SecretKey));
            Dashboard row = Row(Widget(ReportType, id: 0, reportKey: SecretKey));

            Assert.Equal([("[0].Widgets[0].ReportKey", DashboardValidationCodes.ReportInvisible)], Codes(Check(row, before: before)));
        }

        [Theory]
        [InlineData(0, 0, 12, 24, false)]
        [InlineData(11, 1000, 1, 1, false)]
        [InlineData(-1, 0, 2, 2, true)]
        [InlineData(0, 0, 0, 2, true)]
        [InlineData(0, 0, 13, 2, true)]
        [InlineData(6, 0, 7, 2, true)]
        [InlineData(0, -1, 2, 2, true)]
        [InlineData(0, 1001, 2, 2, true)]
        [InlineData(0, 0, 2, 0, true)]
        [InlineData(0, 0, 2, 25, true)]
        public void A_widget_lies_within_the_grid(int x, int y, int w, int h, bool refused)
        {
            List<(string Path, string Code)> errors = Codes(Check(Row(Widget(ListType, x: x, y: y, w: w, h: h))));

            Assert.Equal(refused ? [("[0].Widgets[0]", DashboardValidationCodes.WidgetOutOfGrid)] : [], errors);
        }

        [Theory]
        [InlineData(0, 0, 4, 4, 3, 3, 2, 2, true)]
        [InlineData(0, 0, 4, 4, 4, 0, 4, 4, false)]
        [InlineData(0, 0, 4, 4, 0, 4, 4, 4, false)]
        [InlineData(2, 2, 4, 4, 0, 0, 3, 3, true)]
        [InlineData(0, 0, 12, 1, 5, 0, 1, 1, true)]
        public void No_two_widgets_overlap(int x1, int y1, int w1, int h1, int x2, int y2, int w2, int h2, bool refused)
        {
            Dashboard row = Row(Widget(ListType, x: x1, y: y1, w: w1, h: h1), Widget(ListType, x: x2, y: y2, w: w2, h: h2));

            List<ValidationError> errors = Check(row);

            if (refused)
            {
                ValidationError error = Assert.Single(errors);
                Assert.Equal(("[0].Widgets[1]", DashboardValidationCodes.WidgetsOverlap, 0, 1), (error.Path.ToString(), error.Code, error.Arguments["other"], error.Arguments["otherPosition"]));
            }
            else
            {
                Assert.Empty(errors);
            }
        }

        [Fact]
        public void An_overlap_names_the_first_earlier_widget_and_ignores_one_out_of_the_grid()
        {
            Dashboard row = Row(
                Widget(ListType, x: 10, y: 0, w: 4, h: 2),
                Widget(ListType, x: 0, y: 0, w: 2, h: 2),
                Widget(ListType, x: 2, y: 0, w: 2, h: 2),
                Widget(ListType, x: 0, y: 1, w: 4, h: 2));

            List<ValidationError> errors = Check(row);

            Assert.Equal([("[0].Widgets[0]", DashboardValidationCodes.WidgetOutOfGrid), ("[0].Widgets[3]", DashboardValidationCodes.WidgetsOverlap)], Codes(errors));
            Assert.Equal(1, errors[1].Arguments["other"]);
        }

        [Fact]
        public void A_widget_refresh_follows_the_dashboards_rule()
        {
            ValidationError error = Assert.Single(Check(Row(Widget(ListType, refreshMinutes: 1441))));

            Assert.Equal(("[0].Widgets[0].RefreshMinutes", DashboardValidationCodes.RefreshOutOfRange), (error.Path.ToString(), error.Code));
        }

        [Theory]
        [InlineData(GaugeType, /*lang=json,strict*/ """{ "rows": 3 }""", false)]
        [InlineData(GaugeType, null, false)]
        [InlineData(GaugeType, /*lang=json,strict*/ """{ "rows": 11 }""", true)]
        [InlineData(GaugeType, /*lang=json,strict*/ """{ "rows": 3, "colour": "red" }""", true)]
        [InlineData(GaugeType, /*lang=json,strict*/ """{ "rows": "three" }""", true)]
        [InlineData(GaugeType, "{", true)]
        [InlineData(GaugeType, /*lang=json,strict*/ """[]""", true)]
        [InlineData(ListType, /*lang=json,strict*/ """{}""", true)]
        public void Settings_bind_strictly_to_the_types_settings_and_their_annotations(string type, string? settings, bool refused)
        {
            List<(string Path, string Code)> errors = Codes(Check(Row(Widget(type, settings: settings))));

            Assert.Equal(refused ? [("[0].Widgets[0].SettingsJson", DashboardValidationCodes.SettingsInvalid)] : [], errors);
        }

        [Fact]
        public void Settings_over_their_size_are_refused()
        {
            string settings = $$"""{ "rows": 3 {{new string(' ', DashboardRules.MaxSettingsBytes)}} }""";

            Assert.Equal([("[0].Widgets[0].SettingsJson", DashboardValidationCodes.SettingsInvalid)], Codes(Check(Row(Widget(GaugeType, settings: settings)))));
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "value": "2026-12-31" }""", false)]
        [InlineData(/*lang=json,strict*/ """{ "value": null }""", false)]
        [InlineData(/*lang=json,strict*/ """{ "parameter": "Period" }""", false)]
        [InlineData(/*lang=json,strict*/ """{ "unbound": true }""", false)]
        [InlineData(/*lang=json,strict*/ """{}""", true)]
        [InlineData(/*lang=json,strict*/ """{ "parameter": "Period", "value": null }""", true)]
        [InlineData(/*lang=json,strict*/ """{ "value": "2026-12-31", "unbound": true }""", true)]
        [InlineData(/*lang=json,strict*/ """{ "unbound": false }""", true)]
        [InlineData(/*lang=json,strict*/ """{ "parameter": "Period", "colour": "red" }""", true)]
        [InlineData(/*lang=json,strict*/ """{ "parameter": null }""", true)]
        [InlineData(/*lang=json,strict*/ """{ "parameter": 5 }""", true)]
        [InlineData(/*lang=json,strict*/ """{ "Unbound": false }""", true)]
        [InlineData(/*lang=json,strict*/ """{ "Value": "2026-12-31" }""", true)]
        [InlineData(/*lang=json,strict*/ """ "2026-12-31" """, true)]
        public void A_binding_holds_exactly_one_member_on_the_json(string binding, bool refused)
        {
            Dashboard row = Row(Widget(ReportType, reportId: DefaultedId, settings: Bound("AsOf", binding)), parameters: /*lang=json,strict*/ """[ { "key": "Period", "type": "Date" } ]""");

            // The shape alone: what a sound binding then feeds is the bindings' rules' to judge.
            List<(string Path, string Code)> errors = [.. Codes(Check(row)).Where(static error => error.Code == DashboardValidationCodes.SettingsInvalid)];

            Assert.Equal(refused ? [("[0].Widgets[0].SettingsJson", DashboardValidationCodes.SettingsInvalid)] : [], errors);
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "Bindings": { "AsOf": { "parameter": "Period", "value": "2026-01-01" } } }""")]
        [InlineData(/*lang=json,strict*/ """{ "bindings": { "AsOf": { "Unbound": false } } }""")]
        [InlineData(/*lang=json,strict*/ """{ "bindings": { "AsOf": { "value": "2026-01-01" }, "asof": { "unbound": true } } }""")]
        public void Settings_bind_only_as_the_camel_case_wire_spells_them_with_each_key_once(string settings)
        {
            Dashboard row = Row(Widget(ReportType, reportId: DefaultedId, settings: settings), parameters: /*lang=json,strict*/ """[ { "key": "Period", "type": "Date" } ]""");

            Assert.Equal([("[0].Widgets[0].SettingsJson", DashboardValidationCodes.SettingsInvalid)], Codes(Check(row)));
        }

        // -----------------------------------------------------------------------------------------
        // A report widget's bindings (§5.3), for a stored and a coded report
        // -----------------------------------------------------------------------------------------

        [Theory]
        [MemberData(nameof(RequiredRows))]
        public void A_required_parameter_without_a_default_follows_the_table(string? parameters, string? settings, bool refused, bool coded)
        {
            Dashboard row = Row(Subject(coded, settings), parameters: parameters);

            List<ValidationError> errors = Check(row);

            if (refused)
            {
                ValidationError error = Assert.Single(errors);
                Assert.Equal(("[0].Widgets[0].SettingsJson", DashboardValidationCodes.WidgetParameterRequired, "AsOf"), (error.Path.ToString(), error.Code, error.Arguments["key"]));
                Assert.Equal(coded ? "As of (coded)" : "As of", error.Arguments["label"]);
            }
            else
            {
                Assert.Empty(errors);
            }
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public void A_required_parameter_with_a_default_needs_nothing(bool coded)
        {
            // The stored report's Since has a default; the coded report's From reports one.
            Dashboard row = Row(Subject(coded, Bound("AsOf", /*lang=json,strict*/ """{ "value": "2026-12-31" }""")));

            Assert.Empty(Check(row));
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public void A_fixed_null_omits_the_parameter_and_does_not_satisfy_a_required_one(bool coded)
        {
            Dashboard row = Row(Subject(coded, Bound("AsOf", /*lang=json,strict*/ """{ "value": null }""")));

            Assert.Equal([("[0].Widgets[0].SettingsJson", DashboardValidationCodes.WidgetParameterRequired)], Codes(Check(row)));
        }

        [Fact]
        public void A_fixed_null_on_a_stored_reports_required_parameter_is_refused_though_it_has_a_default()
        {
            // Since is required with a default: a stored report's run refuses a sent null all the same.
            Dashboard row = Row(Subject(coded: false, Bound(("AsOf", /*lang=json,strict*/ """{ "value": "2026-12-31" }"""), ("Since", /*lang=json,strict*/ """{ "value": null }"""))));

            ValidationError error = Assert.Single(Check(row));

            Assert.Equal(("[0].Widgets[0].SettingsJson", DashboardValidationCodes.WidgetParameterRequired, "Since"), (error.Path.ToString(), error.Code, error.Arguments["key"]));
        }

        [Fact]
        public void A_fixed_null_on_a_coded_reports_required_parameter_with_a_default_is_kept()
        {
            // From is required with a default: a coded report's run lets it be null.
            Dashboard row = Row(Subject(coded: true, Bound(("AsOf", /*lang=json,strict*/ """{ "value": "2026-12-31" }"""), ("From", /*lang=json,strict*/ """{ "value": null }"""))));

            Assert.Empty(Check(row));
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public void A_binding_names_a_report_parameter(bool coded)
        {
            Dashboard row = Row(Subject(coded, Bound(("AsOf", /*lang=json,strict*/ """{ "value": "2026-12-31" }"""), ("Nope", /*lang=json,strict*/ """{ "value": 1 }"""))));

            ValidationError error = Assert.Single(Check(row));

            Assert.Equal(("[0].Widgets[0].SettingsJson", DashboardValidationCodes.BindingUnknown, "Nope"), (error.Path.ToString(), error.Code, error.Arguments["key"]));
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public void A_parameter_binding_names_a_dashboard_parameter(bool coded)
        {
            string key = coded ? "Gadget" : "Who";
            Dashboard row = Row(Subject(coded, Bound(("AsOf", /*lang=json,strict*/ """{ "value": "2026-12-31" }"""), (key, /*lang=json,strict*/ """{ "parameter": "Missing" }"""))));

            ValidationError error = Assert.Single(Check(row));

            Assert.Equal(("[0].Widgets[0].SettingsJson", DashboardValidationCodes.BindingUnknown, "Missing"), (error.Path.ToString(), error.Code, error.Arguments["parameter"]));
        }

        [Theory]
        [InlineData(false, /*lang=json,strict*/ """[ { "key": "AsOf", "type": "String", "required": true } ]""", null, true)]
        [InlineData(true, /*lang=json,strict*/ """[ { "key": "AsOf", "type": "String", "required": true } ]""", null, true)]
        [InlineData(false, /*lang=json,strict*/ """[ { "key": "Period", "type": "Numeric", "required": true } ]""", /*lang=json,strict*/ """{ "parameter": "Period" }""", true)]
        [InlineData(true, /*lang=json,strict*/ """[ { "key": "Period", "type": "Numeric", "required": true } ]""", /*lang=json,strict*/ """{ "parameter": "Period" }""", true)]
        [InlineData(false, /*lang=json,strict*/ """[ { "key": "AsOf", "type": "date", "required": true } ]""", null, false)]
        [InlineData(true, /*lang=json,strict*/ """[ { "key": "asof", "type": "Date", "required": true } ]""", null, false)]
        public void A_feeding_dashboard_parameter_has_the_report_parameters_type(bool coded, string parameters, string? binding, bool refused)
        {
            Dashboard row = Row(Subject(coded, binding is null ? null : Bound("AsOf", binding)), parameters: parameters);

            List<ValidationError> errors = Check(row);

            Assert.Equal(refused, errors.Any(static error => error.Code == DashboardValidationCodes.BindingTypeMismatch && Equals(error.Arguments["key"], "AsOf")));
        }

        [Theory]
        [InlineData(false, "fixture.Widget", false)]
        [InlineData(true, "fixture.Widget", false)]
        [InlineData(false, "core.User", true)]
        [InlineData(true, "core.User", true)]
        [InlineData(false, null, true)]
        [InlineData(true, null, true)]
        public void A_feeding_dashboard_parameter_of_an_entity_has_its_entity(bool coded, string? entity, bool refused)
        {
            string key = coded ? "Gadget" : "Who";
            string parameter = entity is null ? $$"""{ "key": "{{key}}", "type": "Numeric" }""" : $$"""{ "key": "{{key}}", "type": "Numeric", "entity": "{{entity}}" }""";
            Dashboard row = Row(Subject(coded, Bound("AsOf", /*lang=json,strict*/ """{ "value": "2026-12-31" }""")), parameters: $"[ {parameter} ]");

            List<(string Path, string Code)> errors = Codes(Check(row));

            Assert.Equal(refused ? [("[0].Widgets[0].SettingsJson", DashboardValidationCodes.BindingTypeMismatch)] : [], errors);
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public void An_unbound_parameter_is_fed_by_nothing_so_a_same_key_parameter_of_another_type_is_no_mismatch(bool coded)
        {
            string key = coded ? "Gadget" : "Who";
            Dashboard row = Row(
                Subject(coded, Bound(("AsOf", /*lang=json,strict*/ """{ "value": "2026-12-31" }"""), (key, /*lang=json,strict*/ """{ "unbound": true }"""))),
                parameters: $$"""[ { "key": "{{key}}", "type": "String" } ]""");

            Assert.Empty(Check(row));
        }

        [Theory]
        [InlineData(false, "AsOf", /*lang=json,strict*/ """ "2026-12-31" """, false)]
        [InlineData(true, "AsOf", /*lang=json,strict*/ """ "2026-12-31" """, false)]
        [InlineData(false, "AsOf", /*lang=json,strict*/ """ "yesterday" """, true)]
        [InlineData(true, "AsOf", /*lang=json,strict*/ """ "yesterday" """, true)]
        [InlineData(false, "Who", /*lang=json,strict*/ """ 12 """, false)]
        [InlineData(false, "Who", /*lang=json,strict*/ """ "twelve" """, true)]
        [InlineData(true, "Gadget", /*lang=json,strict*/ """ 12 """, false)]
        [InlineData(true, "Gadget", /*lang=json,strict*/ """ 12.5 """, true)]
        [InlineData(true, "Gadget", /*lang=json,strict*/ """ true """, true)]
        public void A_fixed_value_converts_to_the_report_parameters_type(bool coded, string key, string value, bool refused)
        {
            string asOf = key == "AsOf" ? $$"""{ "value": {{value}} }""" : /*lang=json,strict*/ """{ "value": "2026-12-31" }""";
            Dashboard row = key == "AsOf"
                ? Row(Subject(coded, Bound("AsOf", asOf)))
                : Row(Subject(coded, Bound(("AsOf", asOf), (key, $$"""{ "value": {{value}} }"""))));

            List<ValidationError> errors = Check(row);

            Assert.Equal(refused, errors.Any(error => error.Code == DashboardValidationCodes.BindingValueInvalid && Equals(error.Arguments["key"], key)));
            Assert.DoesNotContain(errors, static error => error.Code is not DashboardValidationCodes.BindingValueInvalid and not DashboardValidationCodes.WidgetParameterRequired);
        }

        [Fact]
        public void A_stored_report_that_is_not_loaded_has_its_bindings_left_to_the_reference_check()
        {
            Dashboard row = Row(Widget(ReportType, reportId: 404, settings: Bound("Nope", /*lang=json,strict*/ """{ "value": 1 }""")));

            Assert.Empty(Check(row));
        }

        [Fact]
        public void A_save_that_leaves_the_widgets_out_judges_only_the_dashboard()
        {
            Dashboard row = Row(refreshMinutes: 0);
            row.Widgets = null;

            Assert.Equal([("[0].RefreshMinutes", DashboardValidationCodes.RefreshOutOfRange)], Codes(Check(row)));
        }

        [Fact]
        public void Every_failure_of_a_row_is_reported_in_one_pass()
        {
            Dashboard row = Row(
                Widget("fixture.nope"),
                Widget(ListType, x: 11, w: 2),
                Widget(ReportType, reportKey: SecretKey, y: 4, settings: "{"));
            row.RefreshMinutes = 0;
            row.ParametersJson = /*lang=json,strict*/ """[ { "key": "A", "type": "Date" }, { "key": "a", "type": "Date" } ]""";

            Assert.Equal(
                [
                    ("[0].RefreshMinutes", DashboardValidationCodes.RefreshOutOfRange),
                    ("[0].ParametersJson", DashboardValidationCodes.ParameterKeyDuplicate),
                    ("[0].Widgets[0].Type", DashboardValidationCodes.WidgetTypeUnknown),
                    ("[0].Widgets[1]", DashboardValidationCodes.WidgetOutOfGrid),
                    ("[0].Widgets[2].ReportKey", DashboardValidationCodes.ReportInvisible),
                    ("[0].Widgets[2].SettingsJson", DashboardValidationCodes.SettingsInvalid),
                ],
                Codes(Check(row)));
        }

        // -----------------------------------------------------------------------------------------
        // The table of §5.3, for a stored and a coded report
        // -----------------------------------------------------------------------------------------

        /// <summary>The rows of the required-parameter table, each for a stored and a coded report.</summary>
        /// <returns>The rows: dashboard parameters, settings, whether the save is refused, and whether the report is coded.</returns>
        public static TheoryData<string?, string?, bool, bool> RequiredRows()
        {
            TheoryData<string?, string?, bool, bool> rows = [];
            foreach (bool coded in new[] { false, true })
            {
                rows.Add(null, null, true, coded);
                rows.Add(/*lang=json,strict*/ """[ { "key": "AsOf", "type": "Date" } ]""", null, true, coded);
                rows.Add(/*lang=json,strict*/ """[ { "key": "AsOf", "type": "Date", "required": true } ]""", null, false, coded);
                rows.Add(null, Bound("AsOf", /*lang=json,strict*/ """{ "value": "2026-12-31" }"""), false, coded);
                rows.Add(/*lang=json,strict*/ """[ { "key": "Period", "type": "Date", "required": true } ]""", Bound("AsOf", /*lang=json,strict*/ """{ "parameter": "Period" }"""), false, coded);
            }

            return rows;
        }

        // -----------------------------------------------------------------------------------------
        // Which reports' parameters a save may read
        // -----------------------------------------------------------------------------------------

        [Fact]
        public void An_added_stored_report_the_saver_does_not_read_has_its_bindings_left_unjudged()
        {
            Dashboard row = Row(Widget(ReportType, reportId: OverdueId, settings: Bound("Guess", /*lang=json,strict*/ """{ "value": 1 }""")));

            // The reference check refuses the report; nothing of its parameters is told.
            Assert.Empty(Check(row, readable: new HashSet<int>()));
            Assert.Equal(
                [("[0].Widgets[0].SettingsJson", DashboardValidationCodes.BindingUnknown), ("[0].Widgets[0].SettingsJson", DashboardValidationCodes.WidgetParameterRequired)],
                Codes(Check(row)));
        }

        [Fact]
        public void A_kept_stored_report_has_its_bindings_judged_though_the_saver_does_not_read_it()
        {
            Dashboard before = Row(Widget(ReportType, id: 3, reportId: OverdueId));
            Dashboard row = Row(Widget(ReportType, id: 3, reportId: OverdueId, w: 4));

            List<ValidationError> errors = Check(row, before: before, readable: new HashSet<int>());

            ValidationError error = Assert.Single(errors);
            Assert.Equal(("[0].Widgets[0].SettingsJson", DashboardValidationCodes.WidgetParameterRequired, "AsOf"), (error.Path.ToString(), error.Code, error.Arguments["key"]));
        }

        [Fact]
        public void A_stored_report_changed_on_a_kept_widget_is_judged_as_added()
        {
            Dashboard before = Row(Widget(ReportType, id: 3, reportId: DefaultedId));
            Dashboard row = Row(Widget(ReportType, id: 3, reportId: OverdueId));

            Assert.Empty(Check(row, before: before, readable: new HashSet<int> { DefaultedId }));
        }

        [Fact]
        public void An_added_coded_report_the_saver_may_not_run_has_its_bindings_left_unjudged()
        {
            ValidationError error = Assert.Single(Check(Row(Widget(ReportType, reportKey: SecretKey, settings: Bound("Guess", /*lang=json,strict*/ """{ "value": 1 }""")))));

            Assert.Equal(("[0].Widgets[0].ReportKey", DashboardValidationCodes.ReportInvisible), (error.Path.ToString(), error.Code));
        }

        [Fact]
        public void A_parameters_change_that_leaves_the_widgets_out_rejudges_their_bindings_as_kept()
        {
            DashboardWidget fed = Widget(ReportType, id: 3, reportId: OverdueId, settings: Bound("AsOf", /*lang=json,strict*/ """{ "parameter": "Period" }"""));
            DashboardWidget list = Widget(ListType, id: 4, x: 4);
            Dashboard row = new() { Title1 = "Board", ParametersJson = /*lang=json,strict*/ """[ { "key": "Period", "type": "Date" } ]""" };

            // --- The parameter made optional: the stored tile's required parameter is fed nothing, though the saver reads the report only through the dashboard ---
            ValidationError error = Assert.Single(Check(row, readable: new HashSet<int>(), stored: [fed, list]));
            Assert.Equal(("[0].Widgets[0].SettingsJson", DashboardValidationCodes.WidgetParameterRequired, "AsOf"), (error.Path.ToString(), error.Code, error.Arguments["key"]));

            // --- Kept required, the tile is still fed ---
            row.ParametersJson = /*lang=json,strict*/ """[ { "key": "Period", "type": "Date", "required": true } ]""";
            Assert.Empty(Check(row, readable: new HashSet<int>(), stored: [fed, list]));
        }

        // -----------------------------------------------------------------------------------------
        // Helpers
        // -----------------------------------------------------------------------------------------

        /// <summary>Judges one row as the first of a save.</summary>
        /// <param name="row">The payload row.</param>
        /// <param name="before">Its before image; null for a new row.</param>
        /// <param name="minRefreshMinutes">The configured minimum refresh.</param>
        /// <param name="readable">The stored reports the saver reads directly; null for both.</param>
        /// <param name="stored">The stored widgets of an update that leaves its widgets out and changes the parameters; null for none.</param>
        /// <returns>The errors, in the order the rules add them.</returns>
        private List<ValidationError> Check(Dashboard row, Dashboard? before = null, int minRefreshMinutes = 1, IReadOnlySet<int>? readable = null, IReadOnlyList<DashboardWidget>? stored = null)
        {
            DashboardRules rules = new(Types, Coded, fixture.Validator, minRefreshMinutes);
            Dictionary<int, Report> reports = new()
            {
                // AsOf is required with no default; Since is required with a default; Who is a widget.
                [OverdueId] = Stored(/*lang=json,strict*/ """[ { "key": "AsOf", "type": "Date", "required": true, "label1": "As of" }, { "key": "Since", "type": "Date", "required": true, "default": "today()" }, { "key": "Who", "type": "Numeric", "entity": "fixture.Widget" } ]"""),
                [DefaultedId] = Stored(/*lang=json,strict*/ """[ { "key": "AsOf", "type": "Date", "required": true, "default": "today()" } ]"""),
            };
            DashboardFacts facts = new(
                reports,
                readable ?? new HashSet<int> { OverdueId, DefaultedId },
                static securable => securable.Resource == "sm.Exposure",
                static key => key == "Sm_AsOf" ? "As of (coded)" : null,
                ContentSlot: 1);
            ValidationErrors errors = new();
            rules.Check(errors, ValidationPath.Root.Index(0), row, before, facts, stored);
            return [.. errors.Items];
        }

        /// <summary>The types of a parameters document's items, as stored.</summary>
        /// <param name="json">The document.</param>
        /// <returns>Each item's type.</returns>
        private static List<string?> TypesOf(string? json)
        {
            using var document = JsonDocument.Parse(json!);
            return [.. document.RootElement.EnumerateArray().Select(static item => item.GetProperty("type").GetString())];
        }

        /// <summary>The errors' paths and codes.</summary>
        /// <param name="errors">The errors.</param>
        /// <returns>Each error's path, in bracket form, and code.</returns>
        private static List<(string Path, string Code)> Codes(List<ValidationError> errors)
        {
            return [.. errors.Select(static error => (error.Path.ToString(), error.Code))];
        }

        /// <summary>A dashboard row.</summary>
        /// <param name="widgets">Its widgets.</param>
        /// <returns>The row.</returns>
        private static Dashboard Row(params DashboardWidget[] widgets)
        {
            return new Dashboard { Title1 = "Board", Widgets = widgets };
        }

        /// <summary>A dashboard row with a refresh and parameters.</summary>
        /// <param name="widget">Its one widget; null for none.</param>
        /// <param name="refreshMinutes">Its refresh.</param>
        /// <param name="parameters">Its parameters document.</param>
        /// <returns>The row.</returns>
        private static Dashboard Row(DashboardWidget? widget = null, int? refreshMinutes = null, string? parameters = null)
        {
            return new Dashboard { Title1 = "Board", RefreshMinutes = refreshMinutes, ParametersJson = parameters, Widgets = widget is null ? [] : [widget] };
        }

        /// <summary>A widget.</summary>
        /// <param name="type">Its type.</param>
        /// <param name="id">Its id; 0 for a new one.</param>
        /// <param name="reportId">Its stored report.</param>
        /// <param name="reportKey">Its coded report.</param>
        /// <param name="x">Its column.</param>
        /// <param name="y">Its row.</param>
        /// <param name="w">Its width.</param>
        /// <param name="h">Its height.</param>
        /// <param name="refreshMinutes">Its refresh.</param>
        /// <param name="settings">Its settings.</param>
        /// <returns>The widget.</returns>
        private static DashboardWidget Widget(
            string type, int id = 0, int? reportId = null, string? reportKey = null, int x = 0, int y = 0, int w = 2, int h = 2, int? refreshMinutes = null, string? settings = null)
        {
            return new DashboardWidget { Id = id, Type = type, ReportId = reportId, ReportKey = reportKey, X = x, Y = y, W = w, H = h, RefreshMinutes = refreshMinutes, SettingsJson = settings };
        }

        /// <summary>A report widget on the stored report or the coded one whose <c>AsOf</c> is required with no default.</summary>
        /// <param name="coded">Whether the report is coded.</param>
        /// <param name="settings">The widget's settings.</param>
        /// <returns>The widget.</returns>
        private static DashboardWidget Subject(bool coded, string? settings)
        {
            return coded ? Widget(ReportType, reportKey: ExposureKey, settings: settings) : Widget(ReportType, reportId: OverdueId, settings: settings);
        }

        /// <summary>A report widget's settings with one binding.</summary>
        /// <param name="key">The report parameter's key.</param>
        /// <param name="binding">The binding's JSON.</param>
        /// <returns>The settings.</returns>
        private static string Bound(string key, string binding)
        {
            return Bound((key, binding));
        }

        /// <summary>A report widget's settings with its bindings.</summary>
        /// <param name="bindings">The report parameters' keys and the bindings' JSON.</param>
        /// <returns>The settings.</returns>
        private static string Bound(params (string Key, string Binding)[] bindings)
        {
            return "{ \"bindings\": { " + string.Join(", ", bindings.Select(static binding => $"\"{binding.Key}\": {binding.Binding}")) + " } }";
        }

        /// <summary>A stored widget report with parameters.</summary>
        /// <param name="parameters">The parameters' JSON.</param>
        /// <returns>The report.</returns>
        private static Report Stored(string parameters)
        {
            return new Report
            {
                Title1 = "Overdue",
                Root = "fixture.Widget",
                Kind = ReportKind.List,
                DefinitionJson = $$"""{ "formatVersion": 2, "parameters": {{parameters}}, "list": { "columns": [ { "path": "Name" } ] } }""",
            };
        }

        /// <summary>A coded report's descriptor.</summary>
        /// <param name="key">Its key.</param>
        /// <param name="resource">Its securable's resource.</param>
        /// <param name="parameters">Its parameters.</param>
        /// <returns>The descriptor.</returns>
        private static CodedReportDescriptor Descriptor(string key, string resource, params CodedReportParameter[] parameters)
        {
            return new CodedReportDescriptor(key, "sm", null, new SecurableRef(resource, "Read"), ReportKind.List, "Sm_Title", null, parameters, CodedReportExport.None, null);
        }

        /// <summary>A widget type's settings with one annotated member.</summary>
        /// <param name="Rows">How many rows the gauge shows: 1 to 10.</param>
        public sealed record GaugeSettings([property: Range(1, 10)] int Rows);

        /// <summary>The widget types, by key.</summary>
        /// <param name="types">The types.</param>
        private sealed class FakeWidgetTypes(params WidgetTypeDescriptor[] types) : IWidgetTypeRegistry
        {
            /// <inheritdoc />
            public IReadOnlyList<WidgetTypeDescriptor> Types { get; } = types;

            /// <inheritdoc />
            public WidgetTypeDescriptor? Find(string key)
            {
                return Types.FirstOrDefault(type => type.Key == key);
            }
        }

        /// <summary>The coded reports, by key.</summary>
        /// <param name="reports">The reports.</param>
        private sealed class FakeCodedReports(params CodedReportDescriptor[] reports) : ICodedReportRegistry
        {
            /// <inheritdoc />
            public IReadOnlyList<CodedReportDescriptor> Reports { get; } = reports;

            /// <inheritdoc />
            public CodedReportDescriptor? Find(string key)
            {
                return Reports.FirstOrDefault(report => report.Key == key);
            }
        }
    }
}
