// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json.Nodes;
using Tellma.Core.Abstractions.Reports;

namespace Tellma.Core.Tests.Reports
{
    /// <summary>
    ///     The checked-in corpus of definition documents: each file names a root, a kind and the
    ///     problems, by pointer and code, the validator finds in its document.
    /// </summary>
    public sealed class ReportCorpusTests(ReportValidatorFixture fixture) : IClassFixture<ReportValidatorFixture>
    {
        /// <summary>The corpus's folder beside the test assembly.</summary>
        private static readonly string Folder = Path.Combine(AppContext.BaseDirectory, "Reports", "Corpus");

        /// <summary>The corpus's entries, by file name.</summary>
        /// <returns>Each entry's name.</returns>
        public static TheoryData<string> Entries()
        {
            return [.. Directory.EnumerateFiles(Folder, "*.json").Select(static file => Path.GetFileNameWithoutExtension(file)).Order(StringComparer.Ordinal)];
        }

        [Fact]
        public void The_corpus_has_entries()
        {
            Assert.True(Entries().Count >= 10);
        }

        [Theory]
        [MemberData(nameof(Entries))]
        public void Each_corpus_document_has_exactly_its_expected_problems(string name)
        {
            JsonObject entry = JsonNode.Parse(File.ReadAllText(Path.Combine(Folder, name + ".json")))!.AsObject();
            string root = entry["root"]!.GetValue<string>();
            ReportKind kind = Enum.Parse<ReportKind>(entry["kind"]!.GetValue<string>());
            (string, string)[] expected = [.. entry["expected"]!.AsArray().Select(static problem => (problem!["pointer"]!.GetValue<string>(), problem["code"]!.GetValue<string>()))];

            Assert.Equal(expected, fixture.Problems(root, kind, entry["document"]!.ToJsonString()));
        }
    }
}
