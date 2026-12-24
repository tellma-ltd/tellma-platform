// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json.Nodes;
using Tellma.Testing.Support.Performance;

namespace Tellma.Core.Testing.Tests.Performance
{
    /// <summary>
    ///     The file a .NET performance probe hands its figures over in: the shape the nightly job's
    ///     summary script reads, and the refusal of a probe that measured nothing, which must never
    ///     pass for a good night.
    /// </summary>
    public sealed class PerformanceFiguresTests : IDisposable
    {
        /// <summary>A scratch folder that does not exist yet.</summary>
        private readonly string _folder = Path.Combine(Path.GetTempPath(), $"tellma-figures-{Guid.NewGuid():N}");

        /// <summary>The file holds the version, the probe, its conditions and every figure with its limit.</summary>
        [Fact]
        public void A_probes_file_has_the_shape_the_summary_script_reads()
        {
            string? file = PerformanceFigures.Write(
                "Report pivot, 1,000,000 lines",
                new Dictionary<string, string> { ["SQL Server"] = "16.0" },
                [
                    new PerformanceFigure("Cold run", "ms", [2200.5], new FigureLimit(7600, FigureRule.Warning)),
                    new PerformanceFigure("Warm runs", "ms", [900, 950], new FigureLimit(2000, FigureRule.Enforced)),
                    new PerformanceFigure("Cells", "count", [77]),
                ],
                _folder);

            Assert.Equal(Path.Combine(_folder, "report-pivot-1-000-000-lines.probe.json"), file);
            var expected = JsonNode.Parse(
                /*lang=json,strict*/ """
                {
                  "formatVersion": 1,
                  "probe": "Report pivot, 1,000,000 lines",
                  "conditions": { "SQL Server": "16.0" },
                  "figures": [
                    { "name": "Cold run", "unit": "ms", "samples": [2200.5], "limit": { "value": 7600, "rule": "warning" } },
                    { "name": "Warm runs", "unit": "ms", "samples": [900, 950], "limit": { "value": 2000, "rule": "enforced" } },
                    { "name": "Cells", "unit": "count", "samples": [77] }
                  ]
                }
                """);
            var written = JsonNode.Parse(File.ReadAllText(file!));
            Assert.True(JsonNode.DeepEquals(expected, written), written!.ToJsonString());
        }

        /// <summary>A probe with no figures, or a figure with no samples or one that is no measure, is refused.</summary>
        [Fact]
        public void A_probe_that_measured_nothing_is_refused()
        {
            AssertRefused();
            AssertRefused(new PerformanceFigure("Cold run", "ms", []));
            AssertRefused(new PerformanceFigure("Cold run", "ms", [double.NaN]));
            AssertRefused(new PerformanceFigure("Cold run", "ms", [-1]));
            Assert.False(Directory.Exists(_folder));
        }

        /// <inheritdoc />
        public void Dispose()
        {
            if (Directory.Exists(_folder))
            {
                Directory.Delete(_folder, recursive: true);
            }
        }

        /// <summary>Asserts that the writer refuses the figures.</summary>
        /// <param name="figures">The figures.</param>
        private void AssertRefused(params PerformanceFigure[] figures)
        {
            _ = Assert.Throws<ArgumentException>(() => PerformanceFigures.Write("Probe", new Dictionary<string, string>(), figures, _folder));
        }
    }
}
