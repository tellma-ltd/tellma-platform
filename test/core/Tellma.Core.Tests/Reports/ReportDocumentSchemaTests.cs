// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using Tellma.Core.Reports;

namespace Tellma.Core.Tests.Reports
{
    /// <summary>
    ///     The definition document's JSON Schema, checked in beside the client's report types so
    ///     their conformance test reads what the server binds.
    /// </summary>
    /// <remarks>
    ///     A schema that no longer matches fails with the difference. After an intended change, run
    ///     the suite once with <c>TELLMA_UPDATE_GOLDENS=1</c>: the run rewrites the file and fails on
    ///     purpose, and the next run passes once the diff is reviewed.
    /// </remarks>
    public sealed class ReportDocumentSchemaTests
    {
        /// <summary>The variable that asks the suite to rewrite the file.</summary>
        private const string UpdateVariable = "TELLMA_UPDATE_GOLDENS";

        /// <summary>The checked-in schema's path from the repository's root.</summary>
        private const string SchemaPath = "client/projects/core/tellma-core/src/reports/report-document.schema.json";

        /// <summary>The file's layout: indented by two spaces, line feeds, readable text.</summary>
        private static readonly JsonSerializerOptions Indented = new()
        {
            WriteIndented = true,
            NewLine = "\n",
            Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        };

        [Fact]
        public void The_checked_in_schema_is_what_the_server_exports()
        {
            string rendered = ReportDocumentSchema.Create().ToJsonString(Indented) + "\n";
            string path = Path.Combine(RepositoryRoot(), SchemaPath);
            if (Environment.GetEnvironmentVariable(UpdateVariable) == "1")
            {
                File.WriteAllText(path, rendered, new UTF8Encoding(false));
                Assert.Fail("The report document schema " + SchemaPath + " was rewritten; review the diff and run again without " + UpdateVariable + " set.");
            }

            Assert.True(File.Exists(path), "No report document schema " + SchemaPath + ". Set " + UpdateVariable + " to record one.");
            Assert.Equal(File.ReadAllText(path).ReplaceLineEndings("\n"), rendered);
        }

        [Fact]
        public void The_schema_closes_every_object_and_names_its_required_members()
        {
            JsonObject schema = ReportDocumentSchema.Create();

            Assert.Equal("https://json-schema.org/draft/2020-12/schema", schema["$schema"]!.GetValue<string>());
            Assert.False(schema["additionalProperties"]!.GetValue<bool>());
            Assert.Equal(["formatVersion"], schema["required"]!.AsArray().Select(static name => name!.GetValue<string>()));
            Assert.Equal(["columns"], Member(schema, "list")["required"]!.AsArray().Select(static name => name!.GetValue<string>()));
            Assert.Null(Member(schema, "list")["properties"]!["columns"]!["items"]!["required"]);
        }

        [Fact]
        public void The_schema_spells_each_enum_and_vocabulary_as_the_wire_does()
        {
            JsonObject schema = ReportDocumentSchema.Create();
            JsonObject chart = Member(schema, "chart");
            JsonObject parameter = Member(schema, "parameters")["items"]!.AsObject();

            Assert.Equal(
                ["column", "bar", "line", "area", "pie", "doughnut", "card"],
                chart["properties"]!["type"]!["enum"]!.AsArray().Select(static value => value!.GetValue<string>()));
            Assert.Equal(
                ["Numeric", "String", "Bool", "Date", "DateTime", "DateTimeOffset", "Guid", null],
                parameter["properties"]!["type"]!["enum"]!.AsArray().Select(static value => value?.GetValue<string>()));
            Assert.Equal("^[A-Za-z][A-Za-z0-9_]{0,63}$", parameter["properties"]!["key"]!["pattern"]!.GetValue<string>());
        }

        /// <summary>A member's schema, ignoring a nullable wrapper.</summary>
        /// <param name="schema">The object's schema.</param>
        /// <param name="name">The member's name.</param>
        /// <returns>The member's schema.</returns>
        private static JsonObject Member(JsonObject schema, string name)
        {
            return schema["properties"]![name]!.AsObject();
        }

        /// <summary>The repository's root, four directories above this source file.</summary>
        /// <param name="here">This file's path, supplied by the compiler.</param>
        /// <returns>The directory.</returns>
        private static string RepositoryRoot([CallerFilePath] string here = "")
        {
            return Path.GetFullPath(Path.Combine(Path.GetDirectoryName(here)!, "..", "..", "..", ".."));
        }
    }
}
