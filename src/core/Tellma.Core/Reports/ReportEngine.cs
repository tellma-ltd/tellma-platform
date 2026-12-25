// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using System.Diagnostics;
using System.Globalization;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Access;
using Tellma.Core.Crud.Query;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    // Spec 0033 §8: a run checks that the caller may see the report and read its data, sorts its
    // arguments, evaluates its defaults in one constant statement, then runs the kind's one statement
    // under the root decision's filter in one guarded Read batch, and shapes the answer (§9). Each
    // source has its own report check: a stored report loads under the caller's Read decision on the
    // reports, widened through a dashboard the caller may read; an inline document is validated in
    // full; a document built in code is validated the same way, its problems a developer's defect.
    // §14: every run is timed by kind, source and outcome, under a "report run" span; a document a
    // coded report's action runs is timed and spanned once, as that action's run, by the interceptor.
    /// <summary>The report engine: runs stored, inline and coded reports under the caller's permissions. Scoped.</summary>
    /// <param name="evaluator">The caller's access decisions.</param>
    /// <param name="securables">The registered securables.</param>
    /// <param name="runner">The guarded batch runner.</param>
    /// <param name="database">The tenant's database: its schema and the request's context values.</param>
    /// <param name="traversal">The traversal rule over a statement's paths.</param>
    /// <param name="reads">Finds what a report's text reads, for a background export's start.</param>
    /// <param name="unattended">Refuses work a job running as the caller could never finish.</param>
    /// <param name="accessor">The request's context: the tenant, its settings and the content slot.</param>
    /// <param name="dashboards">The read-through into dashboards, through which a viewer may see a stored report.</param>
    /// <param name="collaborators">The report compiler, its plan cache, the documents' validator and the default titles.</param>
    /// <param name="options">The reports' limits.</param>
    /// <param name="metrics">The engine's instruments.</param>
    /// <param name="loggerFactory">Creates the engine's logger, under the reports' category.</param>
    internal sealed partial class ReportEngine(
        AccessEvaluator evaluator,
        ISecurableRegistry securables,
        IGuardedBatchRunner runner,
        ITenantDatabase database,
        QueryTraversalRule traversal,
        UnattendedReads reads,
        UnattendedWork unattended,
        IRequestContextAccessor accessor,
        IDashboardReadThrough dashboards,
        ReportEngineCollaborators collaborators,
        IOptions<ReportsOptions> options,
        ReportMetrics metrics,
        ILoggerFactory loggerFactory) : IReportEngine
    {
        /// <summary>The span source of every run.</summary>
        private static readonly ActivitySource Activities = new(ReportTelemetryNames.ActivitySourceName);

        /// <summary>The caller's access decisions.</summary>
        private readonly AccessEvaluator _evaluator = evaluator ?? throw new ArgumentNullException(nameof(evaluator));

        /// <summary>The registered securables.</summary>
        private readonly ISecurableRegistry _securables = securables ?? throw new ArgumentNullException(nameof(securables));

        /// <summary>The guarded batch runner.</summary>
        private readonly IGuardedBatchRunner _runner = runner ?? throw new ArgumentNullException(nameof(runner));

        /// <summary>The tenant's database.</summary>
        private readonly ITenantDatabase _database = database ?? throw new ArgumentNullException(nameof(database));

        /// <summary>The traversal rule.</summary>
        private readonly QueryTraversalRule _traversal = traversal ?? throw new ArgumentNullException(nameof(traversal));

        /// <summary>Finds what a report's text reads, for a background export's start.</summary>
        private readonly UnattendedReads _reads = reads ?? throw new ArgumentNullException(nameof(reads));

        /// <summary>Refuses work a job running as the caller could never finish.</summary>
        private readonly UnattendedWork _unattended = unattended ?? throw new ArgumentNullException(nameof(unattended));

        /// <summary>The request's context.</summary>
        private readonly IRequestContextAccessor _accessor = accessor ?? throw new ArgumentNullException(nameof(accessor));

        /// <summary>The read-through into dashboards.</summary>
        private readonly IDashboardReadThrough _dashboards = dashboards ?? throw new ArgumentNullException(nameof(dashboards));

        /// <summary>The process-wide collaborators.</summary>
        private readonly ReportEngineCollaborators _collaborators = collaborators ?? throw new ArgumentNullException(nameof(collaborators));

        /// <summary>The reports' limits.</summary>
        private readonly IOptions<ReportsOptions> _options = options ?? throw new ArgumentNullException(nameof(options));

        /// <summary>The engine's instruments.</summary>
        private readonly ReportMetrics _metrics = metrics ?? throw new ArgumentNullException(nameof(metrics));

        /// <summary>The engine's logger.</summary>
        private readonly ILogger _logger = (loggerFactory ?? throw new ArgumentNullException(nameof(loggerFactory))).CreateLogger(ReportEvents.Category);

        /// <summary>The reports' limits.</summary>
        private ReportsOptions Options => _options.Value;

        /// <inheritdoc />
        public async Task<ReportResult> RunAsync(
            ReportSource source,
            IReadOnlyDictionary<string, JsonElement>? arguments,
            ReportPage? page,
            CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(source);

            // --- A document a coded report's action runs is part of that action's run, which the
            // interceptor spans and times: this run records only the rows it read ---
            if (source is ReportSource.Code && CodedReportRun.Current is CodedReportRun coded)
            {
                Run nested = new(this, source, arguments, page);
                ReportResult answered = await nested.ExecuteAsync(activity: null, cancellationToken).ConfigureAwait(false);
                _metrics.RecordRows(answered.Kind, nested.Rows);
                coded.RowsRecorded = true;
                return answered;
            }

            // --- The span, tagged with what names the report: an unnamed inline report by an empty name,
            // so its span is told apart from a coded report's, which names none ---
            using Activity? activity = Activities.StartActivity(ReportTelemetryNames.RunActivity);
            string sourceTag = source switch
            {
                ReportSource.Stored stored => Tag(activity, ReportTelemetryNames.IdActivityTag, stored.Id, ReportMetrics.StoredSource),
                ReportSource.Inline inline => Tag(activity, ReportTelemetryNames.InlineActivityTag, inline.Name ?? string.Empty, ReportMetrics.InlineSource),
                ReportSource.Code => ReportMetrics.CodedSource,
                _ => throw new ArgumentException($"The source {source.GetType().Name} is not a report source.", nameof(source)),
            };

            // --- The run, timed by kind, source and outcome ---
            long started = Stopwatch.GetTimestamp();
            Run run = new(this, source, arguments, page);
            try
            {
                ReportResult result = await run.ExecuteAsync(activity, cancellationToken).ConfigureAwait(false);
                _metrics.RecordRun(result.Kind, sourceTag, ReportMetrics.Ok, Stopwatch.GetElapsedTime(started));
                _metrics.RecordRows(result.Kind, run.Rows);
                return result;
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                // The abort reached the statement; nothing was written.
                _metrics.RecordCancelled();
                _metrics.RecordRun(run.Kind, sourceTag, ReportMetrics.Cancelled, Stopwatch.GetElapsedTime(started));
                throw;
            }
            catch (Exception failure)
            {
                _metrics.RecordRun(run.Kind, sourceTag, ReportMetrics.Error, Stopwatch.GetElapsedTime(started));
                _ = activity?.SetStatus(ActivityStatusCode.Error, failure.GetType().Name);
                throw;
            }
        }

        /// <summary>
        ///     A document's problem as the query diagnostic a <c>query-invalid</c> answer carries: the
        ///     engine's code and span for an invalid expression, else the problem's own code; located
        ///     at the member's pointer, which the wire carries as the clause.
        /// </summary>
        /// <param name="problem">The problem.</param>
        /// <returns>The diagnostic.</returns>
        internal static QueryexDiagnostic Diagnostic(ReportProblem problem)
        {
            ArgumentNullException.ThrowIfNull(problem);
            bool expression = problem.Code == ReportValidationCodes.InvalidExpression;
            string code = expression && problem.Arguments.GetValueOrDefault("code") is string engineCode ? engineCode : problem.Code;
            QueryexSpan span = expression && problem.Arguments.GetValueOrDefault("start") is int start && problem.Arguments.GetValueOrDefault("length") is int length
                ? new QueryexSpan(start, length)
                : new QueryexSpan(0, 0);

            // The rest of the arguments verbatim, as text; the pointer is the location itself.
            string[] located = expression ? ["pointer", "code", "start", "length"] : ["pointer"];
            KeyValuePair<string, string>[] rest = [.. problem.Arguments
                .Where(argument => !located.Contains(argument.Key, StringComparer.Ordinal) && argument.Value is not null)
                .Select(static argument => new KeyValuePair<string, string>(argument.Key, Convert.ToString(argument.Value, CultureInfo.InvariantCulture)!))];
            return new QueryexDiagnostic(code, span, problem.Pointer, rest);
        }

        /// <summary>Tags the span with what names the report, and answers the source tag.</summary>
        /// <param name="activity">The span; null when nothing listens.</param>
        /// <param name="tag">The tag's name.</param>
        /// <param name="value">The tag's value: a stored report's id, or an inline report's name, empty when it has none.</param>
        /// <param name="source">The source tag.</param>
        /// <returns><paramref name="source" />.</returns>
        private static string Tag(Activity? activity, string tag, object value, string source)
        {
            _ = activity?.SetTag(tag, value);
            return source;
        }
    }
}
