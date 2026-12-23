// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Diagnostics;
using System.Runtime.CompilerServices;
using System.Text.Json;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    // Spec 0033 §8.1 and §12.1: an export reads a list or a summary as every page of MaxTake rows, in
    // order, under the caller's permissions as a run reads one page. The first page counts every row
    // up to the lower of the report's top and the export's cap, so a larger export is refused before
    // any row is written; each later page reads on from where the last stopped. A summary's partials
    // fold page by page into one cell, so the last page carries the totals over every page (§12.2). A
    // pivot or a chart is one page, bounded by §8.8's caps; a document built in code is one page too.
    // The export is one run in telemetry: one span and one duration, by its kind, source and outcome.
    /// <summary>The report engine: an export's pages.</summary>
    internal sealed partial class ReportEngine
    {
        /// <inheritdoc />
        public IAsyncEnumerable<ReportResult> PagesAsync(
            ReportSource source,
            IReadOnlyDictionary<string, JsonElement>? arguments,
            int countCap,
            CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(source);
            ArgumentOutOfRangeException.ThrowIfLessThan(countCap, 1);
            return source is ReportSource.Code
                ? OnePageAsync(source, arguments, cancellationToken)
                : PagedAsync(source, arguments, countCap, cancellationToken);
        }

        /// <summary>
        ///     Loads a stored or an inline report, checks the root's grant and sorts and converts the
        ///     arguments without reading a row, as a background export checks its report before it is
        ///     queued. Defaults are not evaluated: the job evaluates them when it runs.
        /// </summary>
        /// <param name="source">The report: stored or inline.</param>
        /// <param name="arguments">The arguments, by parameter key; null for none.</param>
        /// <param name="cancellationToken">Cancels the load.</param>
        /// <returns>The report's kind, its title in the request's content slot, and the entities whose read its run asks for.</returns>
        /// <exception cref="NotFoundException">The stored report does not exist, or the caller may not see it.</exception>
        /// <exception cref="ForbiddenException">The caller may not read the report's root.</exception>
        /// <exception cref="ValidationException">An inline document is invalid, or an argument is missing or does not convert, at <c>arguments.&lt;key&gt;</c>.</exception>
        /// <exception cref="BadRequestException">The arguments name a parameter more than once, in keys that differ only in case.</exception>
        /// <exception cref="InvalidQueryException">A stored report's document no longer plans.</exception>
        internal async Task<(ReportKind Kind, string? Title, IReadOnlyList<string> Reads)> DescribeAsync(ReportSource source, IReadOnlyDictionary<string, JsonElement>? arguments, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(source);
            Run run = new(this, source, arguments, page: null);
            return await run.DescribeAsync(cancellationToken).ConfigureAwait(false);
        }

        /// <summary>A document built in code, as the one page its run answers.</summary>
        /// <param name="source">The document.</param>
        /// <param name="arguments">The arguments.</param>
        /// <param name="cancellationToken">Cancels the run.</param>
        /// <returns>The one page.</returns>
        private async IAsyncEnumerable<ReportResult> OnePageAsync(
            ReportSource source,
            IReadOnlyDictionary<string, JsonElement>? arguments,
            [EnumeratorCancellation] CancellationToken cancellationToken)
        {
            yield return await RunAsync(source, arguments, page: null, cancellationToken).ConfigureAwait(false);
        }

        /// <summary>A stored or an inline report's pages, spanned and timed as one run.</summary>
        /// <param name="source">The report.</param>
        /// <param name="arguments">The arguments.</param>
        /// <param name="countCap">The most rows of a list or a summary the export writes.</param>
        /// <param name="cancellationToken">Cancels the run.</param>
        /// <returns>The pages, in order.</returns>
        private async IAsyncEnumerable<ReportResult> PagedAsync(
            ReportSource source,
            IReadOnlyDictionary<string, JsonElement>? arguments,
            int countCap,
            [EnumeratorCancellation] CancellationToken cancellationToken)
        {
            // --- The span, tagged as a run's ---
            using Activity? activity = Activities.StartActivity(ReportTelemetryNames.RunActivity);
            string sourceTag = source switch
            {
                ReportSource.Stored stored => Tag(activity, ReportTelemetryNames.IdActivityTag, stored.Id, ReportMetrics.StoredSource),
                ReportSource.Inline inline => Tag(activity, ReportTelemetryNames.InlineActivityTag, inline.Name ?? string.Empty, ReportMetrics.InlineSource),
                _ => throw new ArgumentException($"The source {source.GetType().Name} is not a stored or an inline report.", nameof(source)),
            };

            // --- The pages, each step timed: a failure records the run's outcome once, as it is thrown ---
            long started = Stopwatch.GetTimestamp();
            Run run = new(this, source, arguments, page: null);
            IAsyncEnumerator<ReportResult> pages = run.PagesAsync(activity, countCap, cancellationToken).GetAsyncEnumerator(cancellationToken);
            StrongBox<bool> failed = new(false);
            try
            {
                while (await StepAsync(pages, run, sourceTag, started, activity, failed, cancellationToken).ConfigureAwait(false))
                {
                    yield return pages.Current;
                }
            }
            finally
            {
                await pages.DisposeAsync().ConfigureAwait(false);

                // A consumer that stops early, as a refused count does, still ends a run that answered.
                if (!failed.Value)
                {
                    _metrics.RecordRun(run.Kind, sourceTag, ReportMetrics.Ok, Stopwatch.GetElapsedTime(started));
                    if (run.Kind is ReportKind kind)
                    {
                        _metrics.RecordRows(kind, run.Rows);
                    }
                }
            }
        }

        /// <summary>Reads the next page under the run's span, recording the run's outcome when the read fails.</summary>
        /// <param name="pages">The run's pages.</param>
        /// <param name="run">The run.</param>
        /// <param name="sourceTag">The source tag.</param>
        /// <param name="started">When the run started.</param>
        /// <param name="activity">The run's span; null when nothing listens.</param>
        /// <param name="failed">Set when the read fails, so the run's outcome is recorded once.</param>
        /// <param name="cancellationToken">The run's cancellation.</param>
        /// <returns>Whether a page was read.</returns>
        private async ValueTask<bool> StepAsync(
            IAsyncEnumerator<ReportResult> pages,
            Run run,
            string sourceTag,
            long started,
            Activity? activity,
            StrongBox<bool> failed,
            CancellationToken cancellationToken)
        {
            // Each page's statements are children of the run's span, whichever flow asks for the page.
            if (activity is not null)
            {
                Activity.Current = activity;
            }

            try
            {
                return await pages.MoveNextAsync().ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                failed.Value = true;
                _metrics.RecordCancelled();
                _metrics.RecordRun(run.Kind, sourceTag, ReportMetrics.Cancelled, Stopwatch.GetElapsedTime(started));
                throw;
            }
            catch (Exception failure)
            {
                failed.Value = true;
                _metrics.RecordRun(run.Kind, sourceTag, ReportMetrics.Error, Stopwatch.GetElapsedTime(started));
                _ = activity?.SetStatus(ActivityStatusCode.Error, failure.GetType().Name);
                throw;
            }
        }

        /// <summary>One run: an export's pages.</summary>
        private sealed partial class Run
        {
            /// <summary>
            ///     Reads the report as an export's pages: a list's or a summary's every page of the most
            ///     rows a page holds, up to the count's cap; a pivot or a chart as its one page.
            /// </summary>
            /// <param name="activity">The run's span; null when nothing listens.</param>
            /// <param name="countCap">The most rows of a list or a summary the export writes.</param>
            /// <param name="cancellationToken">Cancels the reads.</param>
            /// <returns>The pages, in order.</returns>
            public async IAsyncEnumerable<ReportResult> PagesAsync(Activity? activity, int countCap, [EnumeratorCancellation] CancellationToken cancellationToken)
            {
                // --- 1-3. The report, the root's grant, the arguments and their defaults ---
                ReportArguments sorted = await PrepareAsync(activity, cancellationToken).ConfigureAwait(false);

                // --- A pivot or a chart: its one page, as a run reads it (§8.8 bounds both) ---
                if (Kind is not (ReportKind.List or ReportKind.Summary))
                {
                    ReportPage asked = Asked();
                    Executed one = await ReadAsync(sorted, asked, exportCap: null, cancellationToken).ConfigureAwait(false);
                    yield return Kind == ReportKind.Pivot ? ShapePivot(sorted, one, cancellationToken) : Shape(sorted, asked, one);
                    yield break;
                }

                // --- A list or a summary: page after page, the first counting every row up to the cap ---
                int take = engine.Options.MaxTake;
                int limit = countCap;
                int skip = 0;
                TotalsFold? fold = null;
                ReportDrill? drill = Drill(sorted);
                while (true)
                {
                    int asking = Math.Min(take, limit - skip);
                    Executed executed = await ReadAsync(sorted, new ReportPage(skip, asking, IncludeCount: skip == 0), countCap, cancellationToken).ConfigureAwait(false);
                    RowPage page = executed.Rows.Value;
                    QueryRowSet read = page.Rows;

                    // --- The first page's count: past the cap, the export is refused by its writer ---
                    (int? count, bool capped) = (null, false);
                    if (skip == 0)
                    {
                        int counted = page.Count ?? read.RowCount;
                        count = page.CountCap is int cap ? Math.Min(counted, cap) : counted;

                        // A top within the cap stops the rows itself, so only a top past it, or none, caps them.
                        capped = counted > countCap && (Plan.Top is not int top || top > countCap);
                        limit = Math.Min(count.Value, countCap);
                    }

                    // --- The rows this page shows, within the count, folded into the totals ---
                    int kept = executed.Beyond ? 0 : Math.Clamp(Math.Min(read.RowCount, limit - skip), 0, read.RowCount);
                    if (Plan.Totals && executed.Statement.Measured)
                    {
                        CompiledMeasures measures = executed.Measures ?? throw new InvalidOperationException("A statement that carries its measures compiled none.");
                        fold ??= Fold(read, sorted, measures);
                        Fold(fold, read, kept);
                    }

                    // --- The last page: the count is reached, or the data ran out before it ---
                    bool last = kept < asking || skip + kept >= limit;
                    QueryRowSet rows = read.Slice(kept, Plan.SelectCount);
                    QueryRowSet? totals = last && fold is not null ? Total(fold, rows) : null;
                    Rows += kept;
                    yield return Tabled(sorted, rows, totals, totalsOmitted: false, count, capped, drill);
                    if (last)
                    {
                        yield break;
                    }

                    skip += kept;
                }
            }
        }
    }
}
