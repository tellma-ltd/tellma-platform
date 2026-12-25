// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Logging;
using System.Diagnostics;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Localization;

namespace Tellma.Core.Reports
{
    // Spec 0033 §11.3: the invoker runs every interceptor after the securable check (spec 0015
    // §11.3), so a report action's required arguments are refused only for a caller who may run
    // it, and before its method reads anything. The run is timed and spanned here (§14), with the
    // report's key, whether the method reads its rows itself or runs a document through the engine.
    // A refused argument is timed too, as an error, as a stored or inline run's is in the engine.
    // §12.1: a custom export action is wrapped too: its required arguments are refused the same
    // way, and its report is ambient, so the workbook of a result without a title takes the report's.
    /// <summary>
    ///     Wraps every coded report's action: refuses a missing required argument the method does
    ///     not default, times the run, warns of a default the arguments record does not declare,
    ///     titles a result that has no title, and fails a result of another kind. Wraps every custom
    ///     export action too, refusing its missing arguments and making its report ambient. Scoped.
    /// </summary>
    /// <param name="registry">The coded reports, by their actions.</param>
    /// <param name="reports">The reports' collaborators, whose titles render a report's title key.</param>
    /// <param name="metrics">The reports' instruments.</param>
    /// <param name="accessor">The request's context: the tenant's settings and the content slot.</param>
    /// <param name="loggerFactory">Creates the logger, under the reports' category.</param>
    internal sealed class CodedReportInterceptor(
        CodedReportRegistry registry,
        ReportServiceDependencies reports,
        ReportMetrics metrics,
        IRequestContextAccessor accessor,
        ILoggerFactory loggerFactory) : IApiActionInterceptor
    {
        /// <summary>The span source of every report run.</summary>
        private static readonly ActivitySource Activities = new(ReportTelemetryNames.ActivitySourceName);

        /// <summary>The coded reports.</summary>
        private readonly CodedReportRegistry _registry = registry ?? throw new ArgumentNullException(nameof(registry));

        /// <summary>The renderer of titles.</summary>
        private readonly ReportTitles _titles = (reports ?? throw new ArgumentNullException(nameof(reports))).Titles;

        /// <summary>The reports' instruments.</summary>
        private readonly ReportMetrics _metrics = metrics ?? throw new ArgumentNullException(nameof(metrics));

        /// <summary>The request's context.</summary>
        private readonly IRequestContextAccessor _accessor = accessor ?? throw new ArgumentNullException(nameof(accessor));

        /// <summary>The reports' logger.</summary>
        private readonly ILogger _logger = (loggerFactory ?? throw new ArgumentNullException(nameof(loggerFactory))).CreateLogger(ReportEvents.Category);

        /// <inheritdoc />
        /// <exception cref="ValidationException">A required argument the method does not default is missing.</exception>
        /// <exception cref="InvalidOperationException">The method answered no report result, or one of another kind than its report's.</exception>
        public async Task<object?> InvokeAsync(ApiActionDescriptor action, object? body, Func<Task<object?>> next, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(action);
            ArgumentNullException.ThrowIfNull(next);

            // --- A custom export action: its required arguments refused, its report ambient for the workbook's title ---
            if (_registry.ExportOf(action) is CodedReportDescriptor exported)
            {
                var export = CodedReportExporting.Enter(exported);
                try
                {
                    RefuseMissing(exported, body);
                    return await next().ConfigureAwait(false);
                }
                finally
                {
                    export.Leave();
                }
            }

            // --- Any other action passes through untouched ---
            if (_registry.Of(action) is not CodedReportDescriptor report)
            {
                return await next().ConfigureAwait(false);
            }

            // --- The run, spanned with the report's key and kind and timed as a coded source ---
            using Activity? activity = Activities.StartActivity(ReportTelemetryNames.RunActivity);
            _ = activity?.SetTag(ReportTelemetryNames.KeyActivityTag, report.Key);
            _ = activity?.SetTag(ReportTelemetryNames.KindActivityTag, ReportMetrics.KindName(report.Kind));
            long started = Stopwatch.GetTimestamp();
            var run = CodedReportRun.Enter(report);
            try
            {
                // --- The required arguments the method does not default, refused before it reads anything ---
                RefuseMissing(report, body);
                ReportResult result = Checked(report, await next().ConfigureAwait(false));

                // --- A default the record does not declare is the client's surprise: warned, never refused ---
                foreach (ReportArgumentValue argument in result.Arguments.Where(static argument => argument.Source == ReportArgumentSource.Default))
                {
                    if (!report.Parameters.Any(parameter => parameter.HasDefault && string.Equals(parameter.Key, argument.Key, StringComparison.OrdinalIgnoreCase)))
                    {
                        ReportsLog.DefaultUndeclared(_logger, report.Key, argument.Key);
                    }
                }

                // --- A result without a title takes the report's, in the content slot the report runs in ---
                if (string.IsNullOrWhiteSpace(result.Title))
                {
                    RequestContext context = _accessor.Current;
                    result = result with { Title = _titles.Keyed(report.TitleKey, context.TenantSettings, ContentSlots.Of(context) - 1) };
                }

                // --- Timed; the rows the method read itself, unless the engine read them and recorded them ---
                _metrics.RecordRun(result.Kind, ReportMetrics.CodedSource, ReportMetrics.Ok, Stopwatch.GetElapsedTime(started));
                if (!run.RowsRecorded)
                {
                    _metrics.RecordRows(result.Kind, result.Table?.Rows.RowCount ?? 0);
                }

                return result;
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                // The abort reached the method's reads; nothing was written.
                _metrics.RecordCancelled();
                _metrics.RecordRun(report.Kind, ReportMetrics.CodedSource, ReportMetrics.Cancelled, Stopwatch.GetElapsedTime(started));
                throw;
            }
            catch (Exception failure)
            {
                _metrics.RecordRun(report.Kind, ReportMetrics.CodedSource, ReportMetrics.Error, Stopwatch.GetElapsedTime(started));
                _ = activity?.SetStatus(ActivityStatusCode.Error, failure.GetType().Name);
                throw;
            }
            finally
            {
                run.Leave();
            }
        }

        /// <summary>
        ///     Refuses every required parameter the method does not default whose member the body
        ///     leaves null, each at the member's path on the report's own route, the body being the
        ///     arguments record.
        /// </summary>
        /// <param name="report">The report.</param>
        /// <param name="body">The arguments record; null when none was passed, which the invoker refuses first.</param>
        /// <exception cref="ValidationException">A required argument is missing.</exception>
        private static void RefuseMissing(CodedReportDescriptor report, object? body)
        {
            if (body is null)
            {
                return;
            }

            List<ValidationError> errors = [];
            Type type = body.GetType();
            foreach (CodedReportParameter parameter in report.Parameters.Where(static parameter => parameter is { Required: true, HasDefault: false }))
            {
                if (type.GetProperty(parameter.Key)?.GetValue(body) is null)
                {
                    errors.Add(new ValidationError(
                        ValidationPath.Root.Property(parameter.Key),
                        ReportValidationCodes.ArgumentRequired,
                        new Dictionary<string, object?>(StringComparer.Ordinal) { ["key"] = parameter.Key }));
                }
            }

            if (errors.Count > 0)
            {
                throw new ValidationException(errors);
            }
        }

        /// <summary>The method's answer, a report result of its report's kind.</summary>
        /// <param name="report">The report.</param>
        /// <param name="answered">What the method answered.</param>
        /// <returns>The result.</returns>
        /// <exception cref="InvalidOperationException">The method answered no result, or a result of another kind.</exception>
        private static ReportResult Checked(CodedReportDescriptor report, object? answered)
        {
            ReportResult result = answered as ReportResult
                ?? throw new InvalidOperationException($"The coded report '{report.Key}' answered no report result.");
            return result.Kind == report.Kind
                ? result
                : throw new InvalidOperationException($"The coded report '{report.Key}' is declared a {report.Kind} report but answered a {result.Kind} result.");
        }
    }
}
