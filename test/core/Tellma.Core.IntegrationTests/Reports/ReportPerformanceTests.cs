// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.Diagnostics;
using System.Globalization;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.Json;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.IntegrationTests.Infrastructure;
using Tellma.Testing.Support.Performance;
using Xunit.Sdk;
using Xunit.v3;

namespace Tellma.Core.IntegrationTests.Reports
{
    // Spec 0033 §15 "Performance": a pivot over a million lines with a six-level tree and two column
    // dimensions runs under two seconds, and a pivot at the caps keeps the memory in use
    // on the managed heap under 512 MB.
    // Each of the three warm runs is held to it. The cold first run is timed and reported on its own,
    // with an alert on a regression: the nightly job's summary raises a GitHub warning over its line.
    /// <summary>
    ///     The reports' performance over a generated million lines, run nightly and alone on the
    ///     server: the time a pivot over a six-level tree and two column dimensions takes, and the
    ///     memory a pivot at the leaf-row, cell and cell-partial caps holds on the managed heap.
    /// </summary>
    /// <remarks>
    ///     <para>
    ///         The time budget is two seconds, and every one of several warm runs is held to it. On a
    ///         developer's machine the environment variable <c>TELLMA_REPORT_PIVOT_BUDGET_MS</c> may
    ///         name another, in milliseconds, for diagnostics; on CI it has no effect.
    ///     </para>
    ///     <para>
    ///         The cold first run is reported on its own and never fails. It is the first report this
    ///         process runs, so it covers compiling the reports' code, reading their metadata, and the
    ///         first plan of the statement here and on the server. It does not cover reading the rows
    ///         from disk: the generator has just written them through the same server, whose memory
    ///         may still hold them. Nor does it cover the data access code that seeding the databases,
    ///         or an earlier suite of the same process, has already run. The timed test therefore
    ///         runs first in its class, and fails when another report ran before it.
    ///     </para>
    ///     <para>
    ///         Each test writes its figures through <see cref="PerformanceFigures" /> and judges them
    ///         whether or not that succeeds, so a night that fails still shows what it measured.
    ///     </para>
    /// </remarks>
    /// <param name="fixture">The tenant databases with their generated load.</param>
    /// <param name="sql">The SQL Server, whose image and version the figures state.</param>
    [Trait("Category", "Integration")]
    [Trait("Category", "Nightly")]
    [Collection(SerialSuites.Name)]
    [TestCaseOrderer(typeof(ColdRunFirst))]
    public sealed class ReportPerformanceTests(ReportLoadDatabase fixture, SqlServerFixture sql) : IClassFixture<ReportLoadDatabase>
    {
        /// <summary>The environment variable that overrides the time budget off CI, in milliseconds.</summary>
        private const string BudgetVariable = "TELLMA_REPORT_PIVOT_BUDGET_MS";

        /// <summary>The time budget of the gate.</summary>
        private static readonly TimeSpan GateBudget = TimeSpan.FromSeconds(2);

        // The nightly's Linux runner took 1.2 seconds. That is one night's figure, on one of the
        // processors its machines have, so the line is to be reviewed with the next ones.
        /// <summary>
        ///     The line a cold run is watched against, which warns and never fails: twice the first
        ///     cold run measured on the nightly's runner.
        /// </summary>
        private static readonly TimeSpan ColdRunLine = TimeSpan.FromSeconds(2.4);

        /// <summary>The memory in use on the managed heap a pivot at the caps must stay under.</summary>
        private const long HeapBudget = 512L * 1024 * 1024;

        /// <summary>The bytes of a megabyte, which the heap's figures are stated in.</summary>
        private const double Megabyte = 1024 * 1024;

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

        /// <summary>Whether a test of this class has run a report, after which no run of the process is cold.</summary>
        private static bool s_reportRan;

        /// <summary>A pivot over a million lines, a six-level tree by two column dimensions, runs within the budget.</summary>
        /// <returns>A task that completes when the runs were timed.</returns>
        [Fact]
        public async Task A_pivot_over_a_million_lines_with_a_six_level_tree_and_two_column_dimensions_runs_within_the_budget()
        {
            Assert.False(s_reportRan, "Another report ran in this process first, so the first run timed here would not be a cold one.");
            s_reportRan = true;
            string subject = await fixture.SeedReaderAsync("Timed");
            Dictionary<string, string> conditions = await ConditionsAsync();
            const string Document = /*lang=json,strict*/ """
                {
                  "formatVersion": 2,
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

            // --- The figures, the cold run apart from the warm ones ---
            (TimeSpan budget, string? refused) = TimeBudget.Resolve(GateBudget, BudgetVariable);
            if (refused is not null)
            {
                conditions["override refused on CI"] = refused;
            }

            string timings = string.Create(
                CultureInfo.InvariantCulture,
                $"cold {cold.TotalMilliseconds:0} ms, warm {string.Join(", ", warm.Select(static elapsed => elapsed.TotalMilliseconds.ToString("0", CultureInfo.InvariantCulture)))} ms, budget {budget.TotalMilliseconds:0} ms");
            TestContext.Current.SendDiagnosticMessage($"Pivot over {ReportLoadDatabase.Lines.ToString(CultureInfo.InvariantCulture)} lines: {timings}.");

            // --- Recorded and judged, each whatever becomes of the other: a file that cannot be written must not hide the verdict ---
            Assert.Multiple(
                () => PerformanceFigures.Write(
                    "Report pivot over a million lines",
                    conditions,
                    [
                        new PerformanceFigure("Cold run", "ms", [cold.TotalMilliseconds], new FigureLimit(ColdRunLine.TotalMilliseconds, FigureRule.Warning)),
                        new PerformanceFigure("Warm runs", "ms", [.. warm.Select(static elapsed => elapsed.TotalMilliseconds)], new FigureLimit(budget.TotalMilliseconds, FigureRule.Enforced)),
                    ]),
                () => Assert.True(warm.TrueForAll(elapsed => elapsed < budget), $"A warm run took longer than the budget: {timings}."));
        }

        /// <summary>
        ///     A pivot at the caps, of leaf rows just under their cap, a six-level tree by three column
        ///     dimensions, and cells times partials just under theirs, keeps the memory in use on the
        ///     managed heap under its budget. Garbage does not count.
        /// </summary>
        /// <returns>A task that completes when the run was measured.</returns>
        [Fact]
        public async Task A_pivot_at_the_caps_keeps_the_managed_heap_under_its_budget()
        {
            s_reportRan = true;
            string subject = await fixture.SeedReaderAsync("At the caps");
            Dictionary<string, string> conditions = await ConditionsAsync();
            string document = $$"""
                {
                  "formatVersion": 2,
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

            // --- The run, the heap sampled throughout ---
            await using AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject);
            using HeapSampler sampler = new(HeapBudget);
            ReportResult result = await ReportRunDatabase.RunAsync(scope, Inline(document));
            (long peak, int collections) = sampler.Stop();

            // --- The cube is at the caps, and the heap stayed under its budget ---
            ReportCube cube = Assert.IsType<ReportCube>(result.Cube);
            Assert.Equal(1 + ReportLoadDatabase.Nodes + ReportLoadDatabase.InnerNodes, cube.RowMembers.Count);
            Assert.Equal(1 + 7 + (7 * 5) + (7 * 5 * 4), cube.ColumnMembers.Count);
            Assert.Equal(cube.RowMembers.Count * cube.ColumnMembers.Count, cube.Cells.Count);
            Assert.InRange(cube.Cells.Count, 1, caps.MaxPivotCells);
            Assert.InRange((long)cube.Cells.Count * CapPartials, caps.MaxPivotCellPartials * 95L / 100, caps.MaxPivotCellPartials);
            TestContext.Current.SendDiagnosticMessage(string.Create(CultureInfo.InvariantCulture, $"Pivot at the caps: {cube.Cells.Count} cells, at most {peak / (1024 * 1024)} MB of managed heap in use, {collections} collections forced, budget {HeapBudget / (1024 * 1024)} MB."));
            Assert.Multiple(
                () => PerformanceFigures.Write(
                    "Report pivot at the caps",
                    conditions,
                    [new PerformanceFigure("Managed heap in use, at most", "MB", [peak / Megabyte], new FigureLimit(HeapBudget / Megabyte, FigureRule.Enforced))]),
                () => Assert.True(peak < HeapBudget, string.Create(CultureInfo.InvariantCulture, $"The managed heap in use peaked at {peak / (1024 * 1024)} MB, over the budget of {HeapBudget / (1024 * 1024)} MB.")));
        }

        /// <summary>An inline pivot over the links, the default page.</summary>
        /// <param name="document">The definition document.</param>
        /// <returns>The request.</returns>
        private static ReportRunRequest Inline(string document)
        {
            using var parsed = JsonDocument.Parse(document);
            return new ReportRunRequest(null, new ReportInline(ReportLoadDatabase.Links, ReportKind.Pivot, parsed.RootElement.Clone(), null, null), null);
        }

        /// <summary>
        ///     The conditions a figure was measured under that the job's summary cannot see for itself:
        ///     the server's version and image, the runtime and the build.
        /// </summary>
        /// <returns>The conditions, by name.</returns>
        private async Task<Dictionary<string, string>> ConditionsAsync()
        {
            // The image's tag floats, so the server's own version says which image it was.
            string? version = await SqlServerFixture.ScalarAsync<string>(
                sql.MasterConnectionString,
                "SELECT CONCAT(CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(128)), N' ' + CAST(SERVERPROPERTY('ProductUpdateLevel') AS nvarchar(128)), N', ', CAST(SERVERPROPERTY('Edition') AS nvarchar(128)))");
            Assert.False(string.IsNullOrWhiteSpace(version));
            return new Dictionary<string, string>
            {
                ["SQL Server"] = version,
                ["image"] = sql.Image ?? "none, an existing server",
                ["runtime"] = RuntimeInformation.FrameworkDescription,
                ["build"] = typeof(ReportPerformanceTests).Assembly.GetCustomAttribute<AssemblyConfigurationAttribute>()?.Configuration ?? "unknown",
            };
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

        /// <summary>
        ///     Runs the timed test before the class's others, whose order is otherwise free to change
        ///     with every build: its first run is cold only in a process that has run no report.
        /// </summary>
        private sealed class ColdRunFirst : ITestCaseOrderer
        {
            /// <inheritdoc />
            public IReadOnlyCollection<TTestCase> OrderTestCases<TTestCase>(IReadOnlyCollection<TTestCase> testCases)
                where TTestCase : notnull, ITestCase
            {
                return [.. testCases.OrderByDescending(static testCase =>
                    testCase.TestMethod?.MethodName == nameof(A_pivot_over_a_million_lines_with_a_six_level_tree_and_two_column_dimensions_runs_within_the_budget))];
            }
        }

        /// <summary>
        ///     Samples the managed heap on a thread of its own until stopped, and holds the memory in
        ///     use on it to a budget. A reading counts garbage not yet collected, so one under the
        ///     budget shows that the memory in use is under it too. Any other is taken again after a
        ///     full collection, which leaves only what is in use.
        /// </summary>
        private sealed class HeapSampler : IDisposable
        {
            /// <summary>How long the measured code runs between one sample and the next.</summary>
            private static readonly TimeSpan Interval = TimeSpan.FromMilliseconds(2);

            /// <summary>The budget, in bytes.</summary>
            private readonly long _budget;

            /// <summary>Stops the sampling.</summary>
            private readonly CancellationTokenSource _stop = new();

            /// <summary>The sampling thread.</summary>
            private readonly Thread _thread;

            /// <summary>The highest sample, in bytes.</summary>
            private long _peak;

            /// <summary>The collections forced.</summary>
            private int _collections;

            /// <summary>Starts sampling.</summary>
            /// <param name="budget">The budget, in bytes.</param>
            public HeapSampler(long budget)
            {
                _budget = budget;
                _thread = new Thread(Sample) { IsBackground = true, Name = "Heap sampler" };
                _thread.Start();
            }

            /// <summary>Stops sampling, after one last sample of what is still held.</summary>
            /// <returns>
            ///     The most memory that may have been in use, in bytes, garbage included while that is
            ///     under the budget; and the collections forced.
            /// </returns>
            public (long Peak, int Collections) Stop()
            {
                _stop.Cancel();
                _thread.Join();
                return (_peak, _collections);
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

            /// <summary>Samples the heap until stopped, and once more then.</summary>
            private void Sample()
            {
                bool stopped;
                do
                {
                    stopped = _stop.Token.WaitHandle.WaitOne(Interval);
                    _peak = Math.Max(_peak, Read());
                }
                while (!stopped);
            }

            /// <summary>Reads the heap, and again without its garbage when it is not under the budget.</summary>
            /// <returns>The reading, in bytes.</returns>
            private long Read()
            {
                long size = GC.GetTotalMemory(forceFullCollection: false);
                if (size < _budget)
                {
                    return size;
                }

                GC.Collect(GC.MaxGeneration, GCCollectionMode.Forced, blocking: true);
                _collections++;

                // What the collection itself found, rather than the heap's size now: the measured code
                // is running again and allocating. The free space between the survivors is not in use.
                GCMemoryInfo collected = GC.GetGCMemoryInfo(GCKind.FullBlocking);
                return collected.HeapSizeBytes - collected.FragmentedBytes;
            }
        }
    }
}
