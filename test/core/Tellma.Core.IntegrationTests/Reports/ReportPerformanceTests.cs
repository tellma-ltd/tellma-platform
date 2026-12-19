// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.Diagnostics;
using System.Globalization;
using System.Text.Json;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.IntegrationTests.Infrastructure;

namespace Tellma.Core.IntegrationTests.Reports
{
    // Spec 0033 §15 "Performance": a pivot over a million lines with a six-level tree and two column
    // dimensions runs under two seconds, and a pivot at the caps keeps the managed heap under 512 MB.
    // "Runs" is read as every warm run: the plan cache (§8.10) makes a warm run the steady state, so
    // the cold first run is reported but not held to the budget.
    /// <summary>
    ///     The reports' performance over a generated million lines, run nightly and alone on the
    ///     server: the time a pivot over a six-level tree and two column dimensions takes, and the
    ///     managed heap a pivot at the leaf-row, cell and cell-partial caps holds.
    /// </summary>
    /// <remarks>
    ///     The time budget is two seconds unless the environment variable
    ///     <c>TELLMA_REPORT_PIVOT_BUDGET_MS</c> names another, in milliseconds, for a server slower or
    ///     faster than the one the budget was set on. Every one of several warm runs is held to it;
    ///     the cold first run, which compiles and fills the caches, is reported but not held.
    /// </remarks>
    /// <param name="fixture">The tenant databases with their generated load.</param>
    [Trait("Category", "Integration")]
    [Trait("Category", "Nightly")]
    [Collection(SerialSuites.Name)]
    public sealed class ReportPerformanceTests(ReportLoadDatabase fixture) : IClassFixture<ReportLoadDatabase>
    {
        /// <summary>The environment variable that overrides the time budget, in milliseconds.</summary>
        private const string BudgetVariable = "TELLMA_REPORT_PIVOT_BUDGET_MS";

        /// <summary>The time budget when the environment names none.</summary>
        private static readonly TimeSpan DefaultBudget = TimeSpan.FromSeconds(2);

        /// <summary>The managed heap a pivot at the caps must stay under.</summary>
        private const long HeapBudget = 512L * 1024 * 1024;

        /// <summary>The timed runs after the cold first run, each of which is held to the budget.</summary>
        private const int TimedRuns = 3;

        /// <summary>The measures of the pivot at the caps: ten aggregations, each one distinct partial.</summary>
        private const string CapMeasures = /*lang=json,strict*/ """
            [
              { "expr": "count()" },
              { "expr": "sum(Id)" }, { "expr": "min(Id)" }, { "expr": "max(Id)" },
              { "expr": "sum(OtherNodeId)" }, { "expr": "min(OtherNodeId)" }, { "expr": "max(OtherNodeId)" },
              { "expr": "sum(Id % 3)" }, { "expr": "min(Id % 3)" }, { "expr": "max(Id % 3)" }
            ]
            """;

        /// <summary>The partials each cell of the pivot at the caps holds, one per measure.</summary>
        private const int CapPartials = 10;

        /// <summary>A pivot over a million lines, a six-level tree by two column dimensions, runs within the budget.</summary>
        /// <returns>A task that completes when the runs were timed.</returns>
        [Fact]
        public async Task A_pivot_over_a_million_lines_with_a_six_level_tree_and_two_column_dimensions_runs_within_the_budget()
        {
            string subject = await fixture.SeedReaderAsync("Timed");
            const string Document = /*lang=json,strict*/ """
                {
                  "formatVersion": 1,
                  "pivot": {
                    "rows": [ { "path": "Node" } ],
                    "columns": [ { "expr": "Id % 7" }, { "expr": "Id % 5" } ],
                    "measures": [ { "expr": "count()" }, { "expr": "sum(OtherNodeId)" } ],
                    "rowTotals": true,
                    "columnTotals": true
                  }
                }
                """;
            ReportRunRequest request = Inline(Document);

            // --- The cold first run compiles and caches: timed and reported, and its cube checked against the load's shape ---
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject);
            long coldStarted = Stopwatch.GetTimestamp();
            ReportCube cube = Assert.IsType<ReportCube>((await ReportRunDatabase.RunAsync(scope, request)).Cube);
            TimeSpan cold = Stopwatch.GetElapsedTime(coldStarted);
            CubeCell total = Assert.Single(cube.Cells, static cell => cell.Row == 0 && cell.Column == 0);
            Assert.Equal(ReportLoadDatabase.Lines, Number(total.Values[0]));
            Assert.Equal(1 + ReportLoadDatabase.Nodes + ReportLoadDatabase.InnerNodes, cube.RowMembers.Count);
            Assert.Equal(1 + 7 + (7 * 5), cube.ColumnMembers.Count);

            // --- The warm runs: every one is held to the budget ---
            List<TimeSpan> warm = [];
            for (int run = 0; run < TimedRuns; run++)
            {
                long started = Stopwatch.GetTimestamp();
                _ = await ReportRunDatabase.RunAsync(scope, request);
                warm.Add(Stopwatch.GetElapsedTime(started));
            }

            TimeSpan budget = Budget();
            string timings = string.Create(
                CultureInfo.InvariantCulture,
                $"cold {cold.TotalMilliseconds:0} ms, warm {string.Join(", ", warm.Select(static elapsed => elapsed.TotalMilliseconds.ToString("0", CultureInfo.InvariantCulture)))} ms, budget {budget.TotalMilliseconds:0} ms");
            TestContext.Current.SendDiagnosticMessage($"Pivot over {ReportLoadDatabase.Lines.ToString(CultureInfo.InvariantCulture)} lines: {timings}.");
            Assert.True(warm.TrueForAll(elapsed => elapsed < budget), $"A warm run took longer than the budget: {timings}.");
        }

        /// <summary>
        ///     A pivot at the caps, of leaf rows just under their cap, a six-level tree by three column
        ///     dimensions, and cells times partials just under theirs, keeps the managed heap under its
        ///     budget.
        /// </summary>
        /// <returns>A task that completes when the run was measured.</returns>
        [Fact]
        public async Task A_pivot_at_the_caps_keeps_the_managed_heap_under_its_budget()
        {
            string subject = await fixture.SeedReaderAsync("At the caps");
            string document = $$"""
                {
                  "formatVersion": 1,
                  "pivot": {
                    "rows": [ { "path": "Node" } ],
                    "columns": [ { "expr": "Id % 7" }, { "expr": "Id % 5" }, { "expr": "Id % 4" } ],
                    "measures": {{CapMeasures}},
                    "rowTotals": true,
                    "columnTotals": true
                  }
                }
                """;
            ReportsOptions caps = new();

            // --- The load at the caps: every node by every combination of the three columns ---
            int leafRows = ReportLoadDatabase.Nodes * 7 * 5 * 4;
            Assert.InRange(leafRows, caps.MaxPivotRows * 95L / 100, caps.MaxPivotRows);

            // --- The run, the heap sampled throughout from a settled start ---
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject);
            GC.Collect();
            GC.WaitForPendingFinalizers();
            GC.Collect();
            using HeapSampler sampler = new();
            ReportResult result = await ReportRunDatabase.RunAsync(scope, Inline(document));
            long peak = sampler.Stop();

            // --- The cube is at the caps, and the heap stayed under its budget ---
            ReportCube cube = Assert.IsType<ReportCube>(result.Cube);
            Assert.Equal(1 + ReportLoadDatabase.Nodes + ReportLoadDatabase.InnerNodes, cube.RowMembers.Count);
            Assert.Equal(1 + 7 + (7 * 5) + (7 * 5 * 4), cube.ColumnMembers.Count);
            Assert.Equal(cube.RowMembers.Count * cube.ColumnMembers.Count, cube.Cells.Count);
            Assert.InRange(cube.Cells.Count, 1, caps.MaxPivotCells);
            Assert.InRange((long)cube.Cells.Count * CapPartials, caps.MaxPivotCellPartials * 95L / 100, caps.MaxPivotCellPartials);
            TestContext.Current.SendDiagnosticMessage(string.Create(CultureInfo.InvariantCulture, $"Pivot at the caps: {cube.Cells.Count} cells, managed heap peak {peak / (1024 * 1024)} MB, budget {HeapBudget / (1024 * 1024)} MB."));
            Assert.True(peak < HeapBudget, string.Create(CultureInfo.InvariantCulture, $"The managed heap peaked at {peak / (1024 * 1024)} MB, over the budget of {HeapBudget / (1024 * 1024)} MB."));
        }

        /// <summary>An inline pivot over the links, the default page.</summary>
        /// <param name="document">The definition document.</param>
        /// <returns>The request.</returns>
        private static ReportRunRequest Inline(string document)
        {
            using var parsed = JsonDocument.Parse(document);
            return new ReportRunRequest(null, new ReportInline(ReportLoadDatabase.Links, ReportKind.Pivot, parsed.RootElement.Clone(), null, null), null);
        }

        /// <summary>The time budget: the environment's, or the default.</summary>
        /// <returns>The budget.</returns>
        private static TimeSpan Budget()
        {
            string? stated = Environment.GetEnvironmentVariable(BudgetVariable);
            return int.TryParse(stated, NumberStyles.None, CultureInfo.InvariantCulture, out int milliseconds) && milliseconds > 0
                ? TimeSpan.FromMilliseconds(milliseconds)
                : DefaultBudget;
        }

        /// <summary>A pivot's numeric value as the wire writes it: a decimal as a string, any other number as a number.</summary>
        /// <param name="value">The value.</param>
        /// <returns>The number.</returns>
        private static decimal Number(JsonElement? value)
        {
            JsonElement element = Assert.NotNull(value);
            return element.ValueKind == JsonValueKind.String
                ? decimal.Parse(element.GetString()!, NumberStyles.Float, CultureInfo.InvariantCulture)
                : element.GetDecimal();
        }

        /// <summary>Samples the managed heap on a thread of its own until stopped, keeping the peak.</summary>
        private sealed class HeapSampler : IDisposable
        {
            /// <summary>How often the heap is read.</summary>
            private static readonly TimeSpan Interval = TimeSpan.FromMilliseconds(2);

            /// <summary>Stops the sampling.</summary>
            private readonly CancellationTokenSource _stop = new();

            /// <summary>The sampling thread.</summary>
            private readonly Thread _thread;

            /// <summary>The highest heap read, in bytes, garbage not yet collected included.</summary>
            private long _peak;

            /// <summary>Starts sampling.</summary>
            public HeapSampler()
            {
                _peak = GC.GetTotalMemory(forceFullCollection: false);
                _thread = new Thread(Sample) { IsBackground = true, Name = "Heap sampler" };
                _thread.Start();
            }

            /// <summary>Stops sampling.</summary>
            /// <returns>The peak, in bytes.</returns>
            public long Stop()
            {
                _stop.Cancel();
                _thread.Join();
                return Math.Max(Interlocked.Read(ref _peak), GC.GetTotalMemory(forceFullCollection: false));
            }

            /// <inheritdoc />
            public void Dispose()
            {
                if (!_stop.IsCancellationRequested)
                {
                    _ = Stop();
                }

                _stop.Dispose();
            }

            /// <summary>Reads the heap until stopped.</summary>
            private void Sample()
            {
                while (!_stop.IsCancellationRequested)
                {
                    long now = GC.GetTotalMemory(forceFullCollection: false);
                    if (now > Interlocked.Read(ref _peak))
                    {
                        _ = Interlocked.Exchange(ref _peak, now);
                    }

                    _ = _stop.Token.WaitHandle.WaitOne(Interval);
                }
            }
        }
    }
}
