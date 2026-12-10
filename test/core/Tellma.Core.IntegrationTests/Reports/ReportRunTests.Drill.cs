// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Reports;

namespace Tellma.Core.IntegrationTests.Reports
{
    /// <summary>
    ///     The drill payloads of summaries and charts, against the vectors the client's drill-through
    ///     reads too: one rule, one file.
    /// </summary>
    public sealed partial class ReportRunTests
    {
        /// <summary>The drill vectors, read once.</summary>
        private static readonly Lazy<DrillGolden> Drills = new(static () =>
            JsonSerializer.Deserialize<DrillGolden>(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Reports", "drill-golden.json")), TellmaJson.Options)
                ?? throw new InvalidOperationException("The drill vectors are empty."));

        /// <summary>The names of the drill vectors.</summary>
        public static TheoryData<string> DrillVectors { get; } = [.. Drills.Value.Vectors.Select(static vector => vector.Name)];

        [Theory]
        [MemberData(nameof(DrillVectors))]
        public async Task A_drill_payload_matches_its_vector(string name)
        {
            DrillVector vector = Drills.Value.Vectors.Single(candidate => candidate.Name == name);
            (_, string subject) = await fixture.SeedCallerAsync("Drill", ReadWidgets);
            ReportRunRequest request = new(null, new ReportInline(vector.Root, vector.Kind, vector.Document, null, null), vector.Arguments);

            ReportResult result = await fixture.RunAsync(subject, request);

            // --- Member by member, so a mismatch names the member ---
            ReportDrill drill = Assert.IsType<ReportDrill>(result.Drill);
            Assert.Equal(vector.Drill.Segment, drill.Segment);
            Assert.Equal(vector.Drill.Filter, drill.Filter);
            Assert.Equal(vector.Drill.Terms, drill.Terms);
            Assert.Equal(vector.Drill.Columns, drill.Columns);
            Assert.Equal(vector.Drill.LeavesOnly, drill.LeavesOnly);
        }

        [Fact]
        public async Task A_list_has_no_drill()
        {
            (_, string subject) = await fixture.SeedCallerAsync("No drill", ReadWidgets);

            ReportResult result = await fixture.RunAsync(subject, Inline(ReportKind.List, Codes));

            Assert.Null(result.Drill);
        }

        /// <summary>The drill vectors' file.</summary>
        /// <param name="Vectors">The vectors.</param>
        private sealed record DrillGolden(IReadOnlyList<DrillVector> Vectors);

        /// <summary>One drill vector: an inline report, its arguments, and the drill its run answers.</summary>
        /// <param name="Name">What the vector shows.</param>
        /// <param name="Root">The report's root.</param>
        /// <param name="Kind">The report's kind.</param>
        /// <param name="Document">The definition document.</param>
        /// <param name="Arguments">The run's arguments by key.</param>
        /// <param name="Drill">The drill the run answers.</param>
        private sealed record DrillVector(
            string Name,
            string Root,
            ReportKind Kind,
            JsonElement Document,
            IReadOnlyDictionary<string, JsonElement> Arguments,
            ReportDrill Drill);
    }
}
