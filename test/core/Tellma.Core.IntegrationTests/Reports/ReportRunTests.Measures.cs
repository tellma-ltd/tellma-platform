// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.Metrics.Testing;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Testing;
using System.Diagnostics;
using System.Diagnostics.Metrics;
using System.Text.Json;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Data;
using Tellma.Core.IntegrationTests.Access;
using Tellma.Core.Reports;

namespace Tellma.Core.IntegrationTests.Reports
{
    /// <summary>The runs' measure failures, answered by who can fix the document, and their telemetry.</summary>
    public sealed partial class ReportRunTests
    {
        /// <summary>A summary whose ratio divides by zero in SQL in every group.</summary>
        private const string ZeroDivisor = /*lang=json,strict*/ """
            { "formatVersion": 1, "summary": { "columns": [ { "path": "Kind" }, { "expr": "sum(Price) / sum(Price - Price)" } ] } }
            """;

        // --- Measure failures (spec 0033 §8.11) ---

        [Fact]
        public async Task A_measure_dividing_by_zero_in_sql_is_a_422_for_a_document_its_user_can_fix_logged_at_information()
        {
            await using ServiceProvider instance = fixture.Connect.CreateInstance(static services => services.AddFakeLogging());
            (_, string subject) = await fixture.SeedCallerAsync("Fixable", ReadWidgets);
            int id = await fixture.SaveAsync(subject, ReportKind.Summary, ZeroDivisor);

            ValidationException stored = await Assert.ThrowsAsync<ValidationException>(() => fixture.RunAsync(subject, new ReportRunRequest(id, null, null), services: instance));
            ValidationException inline = await Assert.ThrowsAsync<ValidationException>(() => fixture.RunAsync(subject, Inline(ReportKind.Summary, ZeroDivisor), services: instance));

            // --- SQL names no term and no group: the whole document, no row and no column ---
            foreach (ValidationException refused in new[] { stored, inline })
            {
                ValidationError error = Assert.Single(refused.Errors);
                Assert.Equal((ValidationPath.Root, ReportValidationCodes.MeasureFailed), (error.Path, error.Code));
                Assert.Equal((ArithmeticFailureException.DivideByZero, string.Empty), (error.Arguments["reason"], error.Arguments["pointer"]));
                Assert.False(error.Arguments.ContainsKey("row"));
                Assert.False(error.Arguments.ContainsKey("column"));
            }

            Assert.Equal([LogLevel.Information, LogLevel.Information], MeasureFailures(instance).Select(static record => record.Level));
        }

        [Fact]
        public async Task The_same_failure_is_a_500_logged_at_error_for_a_document_only_a_developer_can_fix()
        {
            await using ServiceProvider instance = fixture.Connect.CreateInstance(static services => services.AddFakeLogging());
            (_, string subject) = await fixture.SeedCallerAsync("Developer", ReadWidgets);
            int standard = await fixture.NextReportIdAsync();
            await fixture.SeedStandardAsync(ConnectDatabase.TenantA, standard, ReportKind.Summary, ZeroDivisor);

            // --- A standard report, a named inline report, and a document built in code ---
            _ = await Assert.ThrowsAsync<InvalidOperationException>(() => fixture.RunAsync(subject, new ReportRunRequest(standard, null, null), services: instance));
            _ = await Assert.ThrowsAsync<InvalidOperationException>(() => fixture.RunAsync(subject, Inline(ReportKind.Summary, ZeroDivisor, name: "widgets-by-kind"), services: instance));
            await using (AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject, services: instance))
            {
                ReportDocument document = JsonSerializer.Deserialize<ReportDocument>(ZeroDivisor, TellmaJson.Options)!;
                _ = await Assert.ThrowsAsync<InvalidOperationException>(
                    () => scope.ServiceProvider.GetRequiredService<IReportEngine>().RunAsync(new ReportSource.Code(Widgets, ReportKind.Summary, document), null, null, Token));
            }

            Assert.Equal([LogLevel.Error, LogLevel.Error, LogLevel.Error], MeasureFailures(instance).Select(static record => record.Level));
        }

        [Fact]
        public async Task A_totals_row_dividing_by_zero_is_a_422_at_its_measure_with_an_empty_row_and_no_column()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Totals failure", ReadWidgets);

            // Each kind's divisor is non-zero, but Plain's three 2s and Fancy's two -3s cancel out.
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 1, "summary": { "columns": [ { "path": "Kind" }, { "expr": "sum(Price) / sum(if(Kind = 'Plain', 2, -3))" } ], "totals": true } }
                """;

            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => fixture.RunAsync(subject, Inline(ReportKind.Summary, Document)));

            ValidationError error = Assert.Single(refused.Errors);
            Assert.Equal(ReportValidationCodes.MeasureFailed, error.Code);
            Assert.Equal((ArithmeticFailureException.DivideByZero, "/summary/columns/1"), (error.Arguments["reason"], error.Arguments["pointer"]));
            Assert.Empty(Assert.IsAssignableFrom<IEnumerable<string?>>(error.Arguments["row"]));
            Assert.False(error.Arguments.ContainsKey("column"));

            // --- Paged, the totals row is never computed, so the rows return ---
            ReportResult paged = await fixture.RunAsync(subject, Inline(ReportKind.Summary, Document, skip: 1));
            Assert.Equal(["Plain"], Strings(paged, 0));
            Assert.True(paged.Table!.TotalsOmitted);
        }

        // --- Telemetry (spec 0033 §14) ---

        [Fact]
        public async Task A_run_is_timed_by_kind_source_and_outcome_under_one_span_naming_its_report()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Telemetry", ReadWidgets);
            int id = await fixture.SaveAsync(subject, ReportKind.List, Codes);
            using MetricCollector<double> durations = new(fixture.Connect.Services.GetRequiredService<IMeterFactory>(), ReportTelemetryNames.MeterName, ReportTelemetryNames.RunDuration);
            List<Activity> spans = [];
            using ActivityListener listener = new()
            {
                ShouldListenTo = static source => source.Name == ReportTelemetryNames.ActivitySourceName,
                Sample = static (ref _) => ActivitySamplingResult.AllDataAndRecorded,
                ActivityStopped = activity =>
                {
                    if (activity.OperationName == ReportTelemetryNames.RunActivity)
                    {
                        lock (spans)
                        {
                            spans.Add(activity);
                        }
                    }
                },
            };
            ActivitySource.AddActivityListener(listener);

            _ = await fixture.RunAsync(subject, new ReportRunRequest(id, null, null));
            _ = await fixture.RunAsync(subject, Inline(ReportKind.List, Codes, name: "widgets-card"));
            _ = await Assert.ThrowsAsync<NotFoundException>(() => fixture.RunAsync(subject, new ReportRunRequest(int.MaxValue, null, null)));

            // --- Each run once, by kind, source and outcome; a report that never loaded has no kind ---
            (string?, string?, string?)[] tagged = [.. durations.GetMeasurementSnapshot().Select(static measurement => (
                measurement.Tags.TryGetValue(ReportTelemetryNames.KindTag, out object? kind) ? kind as string : null,
                measurement.Tags[ReportTelemetryNames.SourceTag] as string,
                measurement.Tags[ReportTelemetryNames.OutcomeTag] as string))];
            Assert.Equal([("list", "stored", "ok"), ("list", "inline", "ok"), (null, "stored", "error")], tagged);

            // --- One span per run, naming the stored report by id and the inline one by name ---
            Activity[] runs;
            lock (spans)
            {
                runs = [.. spans.Where(span => span.GetTagItem(ReportTelemetryNames.IdActivityTag) is int tag ? tag == id : span.GetTagItem(ReportTelemetryNames.InlineActivityTag) is "widgets-card")];
            }

            Assert.Equal(2, runs.Length);
            Assert.All(runs, static span => Assert.Equal("list", span.GetTagItem(ReportTelemetryNames.KindActivityTag)));
        }

        [Fact]
        public async Task An_unnamed_inline_run_is_named_empty_on_its_span_and_an_overlong_name_is_cut_to_a_titles_length_on_its_span_and_log()
        {
            await using ServiceProvider instance = fixture.Connect.CreateInstance(static services => services.AddFakeLogging());
            (_, string subject) = await fixture.SeedCallerAsync("Inline names", ReadWidgets);
            string overlong = new('n', ReportTitles.MaxLength + 45);
            string cut = overlong[..ReportTitles.MaxLength];
            List<Activity> spans = [];
            using ActivityListener listener = new()
            {
                ShouldListenTo = static source => source.Name == ReportTelemetryNames.ActivitySourceName,
                Sample = static (ref _) => ActivitySamplingResult.AllDataAndRecorded,
                ActivityStopped = activity =>
                {
                    if (activity.OperationName == ReportTelemetryNames.RunActivity)
                    {
                        lock (spans)
                        {
                            spans.Add(activity);
                        }
                    }
                },
            };
            ActivitySource.AddActivityListener(listener);

            // --- Both runs under a trace of this test's own, which tells their spans from other tests' ---
            using Activity trace = new Activity("Inline names").Start();
            _ = await fixture.RunAsync(subject, Inline(ReportKind.List, Codes), services: instance);
            _ = await Assert.ThrowsAsync<InvalidOperationException>(() => fixture.RunAsync(subject, Inline(ReportKind.Summary, ZeroDivisor, name: overlong), services: instance));
            trace.Stop();

            // --- The unnamed run's span names it empty, unlike a coded run's, which names no inline report ---
            object?[] names;
            lock (spans)
            {
                names = [.. spans.Where(span => span.TraceId == trace.TraceId).Select(static span => span.GetTagItem(ReportTelemetryNames.InlineActivityTag))];
            }

            Assert.Equal([string.Empty, cut], names);

            // --- The named run's measure failure is logged under the name as its span carries it ---
            FakeLogRecord failure = Assert.Single(MeasureFailures(instance));
            Assert.Equal(cut, failure.GetStructuredStateValue("Report"));
        }

        /// <summary>The measure failures an instance logged, in order.</summary>
        /// <param name="instance">The instance.</param>
        /// <returns>The records.</returns>
        private static FakeLogRecord[] MeasureFailures(IServiceProvider instance)
        {
            return [.. instance.GetFakeLogCollector().GetSnapshot().Where(static record => record.Id.Id == ReportEvents.MeasureFailed)];
        }
    }
}
