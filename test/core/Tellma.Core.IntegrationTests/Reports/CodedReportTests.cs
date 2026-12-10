// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.Metrics.Testing;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Testing;
using System.Data;
using System.Diagnostics;
using System.Diagnostics.CodeAnalysis;
using System.Diagnostics.Metrics;
using System.Globalization;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;
using Tellma.Testing.Entities;

namespace Tellma.Core.IntegrationTests.Reports
{
    /// <summary>
    ///     The coded reports' runtime over the widgets: the interceptor around a report action, the
    ///     results a method builds from rows it read or a document it runs, and the viewer's own
    ///     grants beneath both.
    /// </summary>
    /// <param name="fixture">The tenants, their widgets and the report seams.</param>
    [Trait("Category", "Integration")]
    public sealed class CodedReportTests(ReportRunDatabase fixture) : IClassFixture<ReportRunDatabase>
    {
        /// <summary>The coded reports' securable resource, which a role grants with Read.</summary>
        private const string ReportResource = "coded.WidgetReport";

        /// <summary>The name of the test's own span source.</summary>
        private const string TestActivitiesName = "Tellma.Core.IntegrationTests.Reports.CodedReportTests";

        /// <summary>The test's own span source, whose span parents the runs a test makes.</summary>
        private static readonly ActivitySource TestActivities = new(TestActivitiesName);

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        // --- The composition: every report the suite runs is one the gate admits ---

        [Fact]
        public async Task The_suites_reports_are_declared_with_no_problem_and_all_listed()
        {
            await using ServiceProvider instance = CreateInstance();
            CodedReportRegistry registry = instance.GetRequiredService<CodedReportRegistry>();

            Assert.Empty(registry.Problems);
            Assert.Equal(
                ["coded-widgets", "coded-loose", "coded-wrong-kind", "coded-every", "coded-broken", "coded-table"],
                registry.Reports.Select(static report => report.Key));
        }

        // --- The interceptor: required arguments, defaults, titles and kinds (spec 0033 §11.3) ---

        [Fact]
        public async Task A_missing_required_argument_the_method_does_not_default_is_refused_at_its_member()
        {
            await using ServiceProvider instance = CreateInstance();
            string subject = await CallerAsync("Missing kind", (ReportResource, AccessActions.Read, null), (ReportRunDatabase.Widgets, AccessActions.Read, null));

            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => InvokeAsync(instance, subject, "widgets", new WidgetArguments(null, null)));

            ValidationError error = Assert.Single(refused.Errors);
            Assert.Equal(("Kind", ReportValidationCodes.ArgumentRequired, "Kind"), (error.Path.ToString(), error.Code, error.Arguments["key"]));
        }

        [Fact]
        public async Task A_missing_required_argument_is_timed_as_a_failed_coded_run_under_the_reports_span()
        {
            await using ServiceProvider instance = CreateInstance();
            string subject = await CallerAsync("Missing kind timed", (ReportResource, AccessActions.Read, null), (ReportRunDatabase.Widgets, AccessActions.Read, null));
            using Telemetry telemetry = new(instance);

            _ = await Assert.ThrowsAsync<ValidationException>(() => telemetry.RunAsync(() => InvokeAsync(instance, subject, "widgets", new WidgetArguments(null, null))));

            // --- One failed run of the report's kind, as a stored or inline run's missing argument is; no rows ---
            Assert.Equal([("summary", ReportMetrics.CodedSource, ReportMetrics.Error)], telemetry.Durations());
            Assert.Empty(telemetry.Rows());
            Activity span = Assert.Single(telemetry.Spans());
            Assert.Equal(("coded-widgets", ActivityStatusCode.Error), (span.GetTagItem(ReportTelemetryNames.KeyActivityTag) as string, span.Status));
        }

        [Fact]
        public async Task A_document_run_echoes_the_methods_default_and_takes_the_reports_title()
        {
            await using ServiceProvider instance = CreateInstance();
            string subject = await CallerAsync("Plain total", (ReportResource, AccessActions.Read, null), (ReportRunDatabase.Widgets, AccessActions.Read, null));

            // --- The date omitted: the document's today(), echoed as a default the record declares ---
            ReportResult defaulted = await InvokeAsync(instance, subject, "widgets", new WidgetArguments(null, "Plain"));
            Assert.Equal(ReportKind.Summary, defaulted.Kind);
            Assert.Equal("Coded_Widgets", defaulted.Title);
            Assert.Equal(
                [("AsOf", ReportArgumentSource.Default), ("Kind", ReportArgumentSource.Supplied)],
                defaulted.Arguments.Select(static argument => (argument.Key, argument.Source)));
            Assert.Empty(Logged(instance, ReportEvents.DefaultUndeclared));

            // --- The date sent: only the plain widgets due by then count ---
            ReportResult sent = await InvokeAsync(instance, subject, "widgets", new WidgetArguments(new DateOnly(2026, 3, 31), "Plain"));
            Assert.Equal(1, sent.Table!.Rows.RowCount);
            Assert.Equal(40.5m, Number(sent, 1));
        }

        [Fact]
        public async Task A_default_the_arguments_record_does_not_declare_is_warned_of_never_refused()
        {
            await using ServiceProvider instance = CreateInstance();
            string subject = await CallerAsync("Undeclared default", (ReportResource, AccessActions.Read, null), (ReportRunDatabase.Widgets, AccessActions.Read, null));

            ReportResult result = await InvokeAsync(instance, subject, "loose", new LooseArguments(null, "Fancy"));

            Assert.Equal(ReportArgumentSource.Default, result.Arguments[0].Source);
            FakeLogRecord record = Assert.Single(Logged(instance, ReportEvents.DefaultUndeclared));
            Assert.Equal(LogLevel.Warning, record.Level);
            Assert.Contains("coded-loose", record.Message, StringComparison.Ordinal);
            Assert.Contains("AsOf", record.Message, StringComparison.Ordinal);
        }

        [Fact]
        public async Task A_result_of_another_kind_than_the_reports_is_a_server_error()
        {
            await using ServiceProvider instance = CreateInstance();
            string subject = await CallerAsync("Wrong kind", (ReportResource, AccessActions.Read, null), (ReportRunDatabase.Widgets, AccessActions.Read, null));

            InvalidOperationException refused = await Assert.ThrowsAsync<InvalidOperationException>(() => InvokeAsync(instance, subject, "wrong-kind", new LooseArguments(null, "Plain")));

            Assert.Equal("The coded report 'coded-wrong-kind' is declared a List report but answered a Summary result.", refused.Message);
        }

        // --- A document built in code: the viewer's grants, its page and its rules (spec 0033 §11.3) ---

        [Fact]
        public async Task A_report_never_widens_access_its_document_reads_under_the_viewers_own_grants()
        {
            await using ServiceProvider instance = CreateInstance();

            // --- The report's grant without the widgets' read: refused by the engine ---
            string reportOnly = await CallerAsync("Report only", (ReportResource, AccessActions.Read, null));
            _ = await Assert.ThrowsAsync<ForbiddenException>(() => InvokeAsync(instance, reportOnly, "widgets", new WidgetArguments(null, "Plain")));

            // --- The widgets' read without the report's grant: refused by the action's securable ---
            string widgetsOnly = await CallerAsync("Widgets only", (ReportRunDatabase.Widgets, AccessActions.Read, null));
            _ = await Assert.ThrowsAsync<ForbiddenException>(() => InvokeAsync(instance, widgetsOnly, "widgets", new WidgetArguments(null, "Plain")));

            // --- A filtered read of the widgets: the report sums only the widgets the viewer may read ---
            string filtered = await CallerAsync("Cheap widgets", (ReportResource, AccessActions.Read, null), (ReportRunDatabase.Widgets, AccessActions.Read, "Price < 20"));
            ReportResult result = await InvokeAsync(instance, filtered, "widgets", new WidgetArguments(new DateOnly(2026, 12, 31), "Plain"));
            Assert.Equal(10.5m, Number(result, 1));
        }

        [Fact]
        public async Task A_document_past_a_page_of_the_most_rows_is_refused_and_logged_under_the_reports_key()
        {
            await using ServiceProvider instance = CreateInstance();
            string subject = await CallerAsync("Every widget", (ReportResource, AccessActions.Read, null), (ReportRunDatabase.Widgets, AccessActions.Read, null));

            LimitExceededException refused = await Assert.ThrowsAsync<LimitExceededException>(() => InvokeAsync(instance, subject, "every", new NoArguments()));

            Assert.Equal(LimitNames.MaxTake, refused.Limit);
            FakeLogRecord record = Assert.Single(Logged(instance, ReportEvents.LimitExceeded));
            Assert.Contains("coded-every", record.Message, StringComparison.Ordinal);
        }

        [Fact]
        public async Task A_document_that_breaks_a_rule_is_a_server_error_logged_under_the_reports_key()
        {
            await using ServiceProvider instance = CreateInstance();
            string subject = await CallerAsync("Broken document", (ReportResource, AccessActions.Read, null), (ReportRunDatabase.Widgets, AccessActions.Read, null));

            InvalidOperationException refused = await Assert.ThrowsAsync<InvalidOperationException>(() => InvokeAsync(instance, subject, "broken", new NoArguments()));

            Assert.Contains($"{ReportValidationCodes.UnknownPath} at '/list/columns/0/path'", refused.Message, StringComparison.Ordinal);
            FakeLogRecord record = Assert.Single(Logged(instance, ReportEvents.DefinitionInvalidAtRun));
            Assert.Equal(LogLevel.Error, record.Level);
            Assert.Contains("coded-broken", record.Message, StringComparison.Ordinal);
        }

        // --- Telemetry (spec 0033 §14): the interceptor times and spans the run, the engine within it reads rows alone ---

        [Fact]
        public async Task A_document_run_is_timed_and_spanned_once_as_a_coded_run_and_its_rows_counted_once()
        {
            await using ServiceProvider instance = CreateInstance();
            string subject = await CallerAsync("Timed document", (ReportResource, AccessActions.Read, null), (ReportRunDatabase.Widgets, AccessActions.Read, null));
            using Telemetry telemetry = new(instance);

            _ = await telemetry.RunAsync(() => InvokeAsync(instance, subject, "widgets", new WidgetArguments(new DateOnly(2026, 3, 31), "Plain")));

            // --- The engine's nested run adds neither a duration nor a span of its own ---
            Assert.Equal([("summary", ReportMetrics.CodedSource, ReportMetrics.Ok)], telemetry.Durations());
            Assert.Equal([1L], telemetry.Rows());
            Activity span = Assert.Single(telemetry.Spans());
            Assert.Equal(("coded-widgets", "summary", ActivityStatusCode.Unset), (span.GetTagItem(ReportTelemetryNames.KeyActivityTag) as string, span.GetTagItem(ReportTelemetryNames.KindActivityTag) as string, span.Status));
        }

        [Fact]
        public async Task A_table_run_is_timed_and_spanned_once_as_a_coded_run_and_its_rows_counted_once()
        {
            await using ServiceProvider instance = CreateInstance();
            string subject = await CallerAsync("Timed table", (ReportResource, AccessActions.Read, null));
            using Telemetry telemetry = new(instance);

            _ = await telemetry.RunAsync(() => InvokeAsync(instance, subject, "table", new TableArguments(2, null)));

            Assert.Equal([("list", ReportMetrics.CodedSource, ReportMetrics.Ok)], telemetry.Durations());
            Assert.Equal([2L], telemetry.Rows());
            Activity span = Assert.Single(telemetry.Spans());
            Assert.Equal(("coded-table", "list"), (span.GetTagItem(ReportTelemetryNames.KeyActivityTag) as string, span.GetTagItem(ReportTelemetryNames.KindActivityTag) as string));
        }

        // --- A table of rows the method read itself (spec 0033 §11.3) ---

        [Fact]
        public async Task A_table_describes_its_columns_from_the_rows_and_counts_them_uncapped()
        {
            await using ServiceProvider instance = CreateInstance();
            string subject = await CallerAsync("Table", (ReportResource, AccessActions.Read, null));

            ReportResult result = await InvokeAsync(instance, subject, "table", new TableArguments(2, null));

            Assert.Equal((ReportKind.List, "Coded_Table", 2, false), (result.Kind, result.Title, result.Table!.Count, result.Table.CountCapped));
            Assert.Equal(
                [
                    (ReportColumnKind.Text, QueryexType.QxString, null, "Coded_Table_Code", (ReportDisplay?)ReportDisplay.Text),
                    (ReportColumnKind.Value, QueryexType.QxNumeric, 2, "Coded_Table_Amount", ReportDisplay.Number),
                ],
                result.Columns.Select(static column => (column.Kind, column.Type, column.Scale, column.LabelKey, column.Display)));
            Assert.Equal([[0], [1]], result.Table.ColumnOrdinals);
        }

        [Fact]
        public async Task A_table_past_the_most_rows_is_refused()
        {
            await using ServiceProvider instance = CreateInstance();
            string subject = await CallerAsync("Long table", (ReportResource, AccessActions.Read, null));

            LimitExceededException refused = await Assert.ThrowsAsync<LimitExceededException>(() => InvokeAsync(instance, subject, "table", new TableArguments(MaxTake + 1, null)));

            Assert.Equal((LimitNames.MaxTake, MaxTake + 1, MaxTake), (refused.Limit, refused.Actual, refused.Maximum));
        }

        [Theory]
        [InlineData(ReportKind.Pivot)]
        [InlineData(ReportKind.Chart)]
        public async Task A_table_is_a_list_or_a_summary(ReportKind kind)
        {
            await using ServiceProvider instance = CreateInstance();
            string subject = await CallerAsync($"Table as {kind}", (ReportResource, AccessActions.Read, null));

            InvalidOperationException refused = await Assert.ThrowsAsync<InvalidOperationException>(() => InvokeAsync(instance, subject, "table", new TableArguments(1, kind.ToString())));

            Assert.StartsWith($"A coded table is a list or a summary, not a {kind}", refused.Message, StringComparison.Ordinal);
        }

        /// <summary>The most rows a page holds on the suite's instances.</summary>
        internal const int MaxTake = 3;

        /// <summary>An instance composing the coded reports' feature, with a page of three rows and its logs collected.</summary>
        /// <returns>The instance.</returns>
        private ServiceProvider CreateInstance()
        {
            return fixture.Connect.CreateInstance(
                configure: static services =>
                {
                    _ = services.AddFakeLogging();
                    _ = services.PostConfigure<ReportsOptions>(static options => (options.DefaultTake, options.MaxTake) = (MaxTake, MaxTake));
                },
                compose: static tellma => tellma.AddFeature(new CodedReportsFeature()));
        }

        /// <summary>Seeds a caller of the first tenant holding the permissions.</summary>
        /// <param name="name">The caller's name.</param>
        /// <param name="permissions">The permissions.</param>
        /// <returns>The caller's subject.</returns>
        private async Task<string> CallerAsync(string name, params (string Resource, string Action, string? Filter)[] permissions)
        {
            (_, string subject) = await fixture.SeedCallerAsync(name, permissions);
            return subject;
        }

        /// <summary>Runs one of the coded reports' actions through the invoker, as its route does.</summary>
        /// <param name="instance">The instance.</param>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="name">The action's name.</param>
        /// <param name="body">The arguments.</param>
        /// <returns>The result.</returns>
        private async Task<ReportResult> InvokeAsync(ServiceProvider instance, string subject, string name, object body)
        {
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject, services: instance);
            ApiActionDescriptor action = scope.ServiceProvider.GetRequiredService<IStackRegistry>().Services
                .Single(static service => service.Route == CodedReports.Route)
                .Actions.Single(candidate => candidate.Name == name);
            object? result = await scope.ServiceProvider.GetRequiredService<IApiActionInvoker>().InvokeAsync(action, body, Token);
            return Assert.IsType<ReportResult>(result);
        }

        /// <summary>A result's numeric cell in the first row, read through its column's ordinals.</summary>
        /// <param name="result">The result.</param>
        /// <param name="column">The result column.</param>
        /// <returns>The value.</returns>
        private static decimal Number(ReportResult result, int column)
        {
            QueryRowSet rows = result.Table!.Rows;
            return Convert.ToDecimal(rows.GetBuffer(result.Table.ColumnOrdinals[column][0]).GetValue(0), CultureInfo.InvariantCulture);
        }

        /// <summary>The records an instance logged under an event.</summary>
        /// <param name="instance">The instance.</param>
        /// <param name="id">The event's id.</param>
        /// <returns>The records, in order.</returns>
        private static FakeLogRecord[] Logged(IServiceProvider instance, int id)
        {
            return [.. instance.GetFakeLogCollector().GetSnapshot().Where(record => record.Id.Id == id)];
        }

        /// <summary>
        ///     The reports' durations and rows an instance records, and the report spans a test's runs
        ///     start: each run is parented by a span of the test's own, so the spans of runs other
        ///     suites make at the same time are left out.
        /// </summary>
        private sealed class Telemetry : IDisposable
        {
            /// <summary>The runs' durations.</summary>
            private readonly MetricCollector<double> _durations;

            /// <summary>The runs' rows.</summary>
            private readonly MetricCollector<long> _rows;

            /// <summary>The listener to the reports' spans and the test's own.</summary>
            private readonly ActivityListener _listener;

            /// <summary>The report spans stopped, of every trace.</summary>
            private readonly List<Activity> _spans = [];

            /// <summary>The trace of the test's runs, once one ran.</summary>
            private ActivityTraceId? _trace;

            /// <summary>Starts collecting.</summary>
            /// <param name="instance">The instance whose instruments are collected.</param>
            public Telemetry(IServiceProvider instance)
            {
                IMeterFactory meters = instance.GetRequiredService<IMeterFactory>();
                _durations = new(meters, ReportTelemetryNames.MeterName, ReportTelemetryNames.RunDuration);
                _rows = new(meters, ReportTelemetryNames.MeterName, ReportTelemetryNames.Rows);
                _listener = new()
                {
                    // By name: reading the test's source here could create it inside the listener's
                    // own registration, which would then never sample it.
                    ShouldListenTo = static source => source.Name is ReportTelemetryNames.ActivitySourceName or TestActivitiesName,
                    Sample = static (ref _) => ActivitySamplingResult.AllDataAndRecorded,
                    ActivityStopped = activity =>
                    {
                        if (activity.OperationName == ReportTelemetryNames.RunActivity)
                        {
                            lock (_spans)
                            {
                                _spans.Add(activity);
                            }
                        }
                    },
                };
                ActivitySource.AddActivityListener(_listener);
            }

            /// <summary>Runs a call under a span of the test's own, whose trace the report spans are kept from.</summary>
            /// <typeparam name="T">The call's result.</typeparam>
            /// <param name="call">The call.</param>
            /// <returns>The call's result.</returns>
            public async Task<T> RunAsync<T>(Func<Task<T>> call)
            {
                using Activity parent = TestActivities.StartActivity("coded report test") ?? throw new InvalidOperationException("The test's span was not sampled.");
                _trace = parent.TraceId;
                return await call();
            }

            /// <summary>Each duration's kind, source and outcome, in order.</summary>
            /// <returns>The tags.</returns>
            public (string?, string?, string?)[] Durations()
            {
                return [.. _durations.GetMeasurementSnapshot().Select(static measurement => (
                    measurement.Tags[ReportTelemetryNames.KindTag] as string,
                    measurement.Tags[ReportTelemetryNames.SourceTag] as string,
                    measurement.Tags[ReportTelemetryNames.OutcomeTag] as string))];
            }

            /// <summary>Each rows measurement, in order.</summary>
            /// <returns>The values.</returns>
            public long[] Rows()
            {
                return [.. _rows.GetMeasurementSnapshot().Select(static measurement => measurement.Value)];
            }

            /// <summary>The report spans of the test's runs.</summary>
            /// <returns>The spans.</returns>
            public Activity[] Spans()
            {
                lock (_spans)
                {
                    return [.. _spans.Where(span => span.TraceId == _trace)];
                }
            }

            /// <inheritdoc />
            public void Dispose()
            {
                _listener.Dispose();
                _rows.Dispose();
                _durations.Dispose();
            }
        }
    }

    /// <summary>The widget report's arguments: the date its method defaults, and the required kind.</summary>
    /// <param name="AsOf">The date: widgets due by it count; today when omitted.</param>
    /// <param name="Kind">The kind of widget.</param>
    public sealed record WidgetArguments(
        [property: ReportParameter(required: true, hasDefault: true)] DateOnly? AsOf,
        [property: ReportParameter(required: true, hasDefault: false)] string? Kind);

    /// <summary>Arguments that declare no default, for a document that applies one.</summary>
    /// <param name="AsOf">The date.</param>
    /// <param name="Kind">The kind of widget.</param>
    public sealed record LooseArguments(DateOnly? AsOf, string? Kind);

    /// <summary>A table's arguments: how many rows to build, and the kind to answer.</summary>
    /// <param name="Rows">The rows.</param>
    /// <param name="Kind">The name of the kind to answer, such as <c>Pivot</c>; a list when omitted.</param>
    public sealed record TableArguments(int? Rows, string? Kind);

    /// <summary>A report's arguments with no parameter.</summary>
    public sealed record NoArguments;

    /// <summary>The coded reports' feature, <c>coded</c>: one routed service of reports over the fixture's widgets.</summary>
    internal sealed class CodedReportsFeature : ITellmaFeature
    {
        /// <inheritdoc />
        public string Name => "coded";

        /// <inheritdoc />
        public void Declare(FeatureDeclaration declaration)
        {
            ArgumentNullException.ThrowIfNull(declaration);

            // The reports read the fixture's widgets.
            _ = declaration.Requires(FixtureFeature.FeatureName);
        }

        /// <inheritdoc />
        public void Contribute(FeatureContribution contribution)
        {
            ArgumentNullException.ThrowIfNull(contribution);
            _ = contribution.ApiService<CodedReports>();
        }
    }

    /// <summary>The coded reports over the widgets, each under the one securable.</summary>
    /// <param name="results">Builds the results.</param>
    [ApiRoute(Route)]
    [SuppressMessage("Performance", "CA1822:Mark members as static", Justification = "The fixture's actions are instance methods by contract.")]
    [SuppressMessage("Style", "IDE0060:Remove unused parameter", Justification = "A report action takes its arguments record as its body, whether or not it reads it.")]
    public sealed class CodedReports(IReportResults results)
    {
        /// <summary>The service's route.</summary>
        public const string Route = "coded-reports";

        /// <summary>The securable resource.</summary>
        private const string Resource = "coded.WidgetReport";

        /// <summary>The widgets' total price per kind, of one kind, due by a date: the date's default is the document's today().</summary>
        private const string Totals = /*lang=json,strict*/ """
            {
              "formatVersion": 1,
              "parameters": [ { "key": "AsOf", "type": "Date", "required": true, "default": "today()" }, { "key": "Kind", "type": "String", "required": true } ],
              "filter": "Kind = @Kind and DueOn <= @AsOf",
              "summary": { "columns": [ { "path": "Kind" }, { "expr": "sum(Price)" } ] }
            }
            """;

        /// <summary>Every widget's code.</summary>
        private const string Every = /*lang=json,strict*/ """
            { "formatVersion": 1, "list": { "columns": [ { "path": "Code" } ] } }
            """;

        /// <summary>A list whose column is a path the widgets do not have.</summary>
        private const string Broken = /*lang=json,strict*/ """
            { "formatVersion": 1, "list": { "columns": [ { "path": "Nonesuch" } ] } }
            """;

        /// <summary>The widgets' total, by the document; its kind is the record's date default.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <param name="cancellationToken">Cancels the run.</param>
        /// <returns>The summary.</returns>
        [ApiAction("widgets", Resource = Resource, Action = AccessActions.Read, Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("coded-widgets", "Coded_Widgets", ReportKind.Summary)]
        public Task<ReportResult> WidgetsAsync(WidgetArguments arguments, CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(arguments);
            return results.RunAsync(ReportRunDatabase.Widgets, ReportKind.Summary, Document(Totals), Values(arguments.AsOf, arguments.Kind), cancellationToken: cancellationToken);
        }

        /// <summary>The same total, under arguments that declare no default.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <param name="cancellationToken">Cancels the run.</param>
        /// <returns>The summary.</returns>
        [ApiAction("loose", Resource = Resource, Action = AccessActions.Read, Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("coded-loose", "Coded_Loose", ReportKind.Summary)]
        public Task<ReportResult> LooseAsync(LooseArguments arguments, CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(arguments);
            return results.RunAsync(ReportRunDatabase.Widgets, ReportKind.Summary, Document(Totals), Values(arguments.AsOf, arguments.Kind), cancellationToken: cancellationToken);
        }

        /// <summary>A list report that answers a summary.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <param name="cancellationToken">Cancels the run.</param>
        /// <returns>The summary.</returns>
        [ApiAction("wrong-kind", Resource = Resource, Action = AccessActions.Read, Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("coded-wrong-kind", "Coded_WrongKind", ReportKind.List)]
        public Task<ReportResult> WrongKindAsync(LooseArguments arguments, CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(arguments);
            return results.RunAsync(ReportRunDatabase.Widgets, ReportKind.Summary, Document(Totals), Values(arguments.AsOf, arguments.Kind), cancellationToken: cancellationToken);
        }

        /// <summary>Every widget, past a page of the suite's most rows.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <param name="cancellationToken">Cancels the run.</param>
        /// <returns>The list.</returns>
        [ApiAction("every", Resource = Resource, Action = AccessActions.Read, Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("coded-every", "Coded_Every", ReportKind.List)]
        public Task<ReportResult> EveryAsync(NoArguments arguments, CancellationToken cancellationToken = default)
        {
            return results.RunAsync(ReportRunDatabase.Widgets, ReportKind.List, Document(Every), null, cancellationToken: cancellationToken);
        }

        /// <summary>A document that breaks a rule.</summary>
        /// <param name="arguments">The arguments.</param>
        /// <param name="cancellationToken">Cancels the run.</param>
        /// <returns>The list.</returns>
        [ApiAction("broken", Resource = Resource, Action = AccessActions.Read, Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("coded-broken", "Coded_Broken", ReportKind.List)]
        public Task<ReportResult> BrokenAsync(NoArguments arguments, CancellationToken cancellationToken = default)
        {
            return results.RunAsync(ReportRunDatabase.Widgets, ReportKind.List, Document(Broken), null, cancellationToken: cancellationToken);
        }

        /// <summary>A table of rows built in code: a code and an amount per row.</summary>
        /// <param name="arguments">How many rows, and the kind to answer.</param>
        /// <returns>The table.</returns>
        [ApiAction("table", Resource = Resource, Action = AccessActions.Read, Mutation = false, Idempotent = true, Long = true)]
        [CodedReport("coded-table", "Coded_Table", ReportKind.List)]
        public Task<ReportResult> TableAsync(TableArguments arguments)
        {
            ArgumentNullException.ThrowIfNull(arguments);

            // --- The rows, read from a table as a reader would hand them over ---
            using DataTable table = new();
            _ = table.Columns.Add("Code", typeof(string));
            _ = table.Columns.Add("Amount", typeof(decimal));
            for (int row = 0; row < (arguments.Rows ?? 0); row++)
            {
                _ = table.Rows.Add($"R{row}", row * 1.25m);
            }

            QueryRowSet.Builder builder = new(
                [new QueryColumn("Code", QueryexType.QxString, null, null, Nullable: false, null, GroupingKey: false), new QueryColumn("Amount", QueryexType.QxNumeric, 2, 19, Nullable: false, null, GroupingKey: false)],
                [typeof(string), typeof(decimal)],
                table.Rows.Count);
            using DataTableReader reader = table.CreateDataReader();
            while (reader.Read())
            {
                builder.AppendRow(reader);
            }

            // --- The columns, and the result ---
            ReportResult result = results.Table(
                arguments.Kind is string kind ? Enum.Parse<ReportKind>(kind) : ReportKind.List,
                builder.Build(),
                [
                    new ReportColumnSpec("Coded_Table_Code", ReportColumnRole.Column, ReportColumnKind.Text, [0]),
                    new ReportColumnSpec("Coded_Table_Amount", ReportColumnRole.Column, ReportColumnKind.Value, [1]),
                ],
                []);
            return Task.FromResult(result);
        }

        /// <summary>A document from its JSON.</summary>
        /// <param name="json">The JSON.</param>
        /// <returns>The document.</returns>
        private static ReportDocument Document(string json)
        {
            return JsonSerializer.Deserialize<ReportDocument>(json, TellmaJson.Options)!;
        }

        /// <summary>The arguments the request gives, an omitted one left out.</summary>
        /// <param name="asOf">The date.</param>
        /// <param name="kind">The kind.</param>
        /// <returns>The values.</returns>
        private static Dictionary<string, JsonElement> Values(DateOnly? asOf, string? kind)
        {
            Dictionary<string, JsonElement> values = new(StringComparer.Ordinal);
            if (asOf is DateOnly date)
            {
                values["AsOf"] = JsonSerializer.SerializeToElement(date, TellmaJson.Options);
            }

            if (kind is not null)
            {
                values["Kind"] = JsonSerializer.SerializeToElement(kind, TellmaJson.Options);
            }

            return values;
        }
    }
}
