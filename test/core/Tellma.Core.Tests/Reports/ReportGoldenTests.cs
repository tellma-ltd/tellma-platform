// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using System.Runtime.CompilerServices;
using System.Text;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;

namespace Tellma.Core.Tests.Reports
{
    /// <summary>
    ///     The SQL each report kind compiles to, a pivot's member statements over its trees among it,
    ///     and the SQL of each query language feature a report leans on: an omitted parameter, a
    ///     constant statement of defaults, the Umm al-Qura and Ethiopic calendars, the start of a
    ///     quarter, and a statement's measures and their partials.
    /// </summary>
    /// <remarks>
    ///     <para>
    ///         Each case is checked and normalized as a save would, planned, and its statement compiled
    ///         as a run compiles it; the stored file holds the statement's shape, the SQL, the
    ///         parameter table, the result columns and any measures, then a pivot's cube layout and
    ///         each of its member statements. A change in planning then arrives as a diff somebody
    ///         reads.
    ///     </para>
    ///     <para>
    ///         Setting <c>TELLMA_UPDATE_GOLDENS=1</c> rewrites the files and then fails on purpose, so a
    ///         variable left set in an environment can never pass for a green run.
    ///     </para>
    /// </remarks>
    /// <param name="fixture">The composed platform.</param>
    public sealed class ReportGoldenTests(ReportValidatorFixture fixture) : IClassFixture<ReportValidatorFixture>
    {
        /// <summary>The variable that turns a run into a rewrite.</summary>
        private const string UpdateVariable = "TELLMA_UPDATE_GOLDENS";

        /// <summary>The cases by their file's name.</summary>
        private static readonly Dictionary<string, GoldenCase> Cases = new(StringComparer.Ordinal)
        {
            // --- One per kind ---
            ["list"] = new(
                "fixture.Widget",
                ReportKind.List,
                /*lang=json,strict*/ """
                {
                  "formatVersion": 2,
                  "filter": "Price > @Min",
                  "list": {
                    "columns": [ { "path": "Code" }, { "path": "Name" }, { "path": "Kind" }, { "path": "CreatedBy" }, { "path": "Image" }, { "expr": "Price * 2" } ],
                    "orderBy": [ { "term": 1 }, { "term": 3, "desc": true } ]
                  }
                }
                """,
                MultilingualShape.PrimaryAndSecondary,
                Slot: 2),
            ["list-grandchild"] = new(
                "fixture.WidgetPartNote",
                ReportKind.List,
                /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Text" }, { "path": "WidgetPart.Ordinal" } ], "top": 50 } }""",
                Skip: 40),
            ["summary"] = new(
                "fixture.Widget",
                ReportKind.Summary,
                /*lang=json,strict*/ """
                {
                  "formatVersion": 2,
                  "summary": {
                    "columns": [ { "path": "CreatedBy" }, { "path": "Kind" }, { "expr": "sum(Price)" }, { "expr": "count()" }, { "expr": "sum(Price) / count()" } ],
                    "having": "count() > 1",
                    "totals": true
                  }
                }
                """),
            ["chart"] = new(
                "fixture.Widget",
                ReportKind.Chart,
                /*lang=json,strict*/ """{ "formatVersion": 2, "chart": { "type": "bar", "dimensions": [ { "path": "CreatedBy" }, { "path": "Kind" } ], "measure": { "expr": "sum(Price)" }, "orderBy": "measure", "order": "desc" } }"""),
            ["pivot"] = new(
                "fixture.Widget",
                ReportKind.Pivot,
                /*lang=json,strict*/ """
                {
                  "formatVersion": 2,
                  "pivot": {
                    "rows": [ { "path": "CreatedBy", "attributes": [ { "path": "CreatedBy.Email" } ] } ],
                    "columns": [ { "path": "Kind" } ],
                    "measures": [ { "expr": "sum(Price)" }, { "expr": "sum(Price) / count()" } ],
                    "having": "count() > 1"
                  }
                }
                """),
            ["pivot-tree"] = new(
                "fixture.Link",
                ReportKind.Pivot,
                /*lang=json,strict*/ """
                {
                  "formatVersion": 2,
                  "parameters": [ { "key": "Under", "type": "Numeric" } ],
                  "pivot": {
                    "rows": [ { "path": "Node", "order": "desc", "attributes": [ { "path": "Node.Name" }, { "path": "Node.Parent" }, { "expr": "descendantOf(Node.Id, @Under)" } ] } ],
                    "columns": [ { "path": "OtherNode" }, { "path": "OtherNode.Code", "expand": false } ],
                    "measures": [ { "expr": "count()" }, { "expr": "max(OtherNode.Name)" } ],
                    "rowTotals": true,
                    "columnTotals": true
                  }
                }
                """),

            // --- One per query language feature a report leans on ---
            ["omitted-parameter"] = new(
                "fixture.Widget",
                ReportKind.Summary,
                /*lang=json,strict*/ """{ "formatVersion": 2, "filter": "Price > @Min and Kind = @Kind", "summary": { "columns": [ { "path": "Kind" }, { "expr": "count()" } ] } }""",
                Omitted: ["Min"]),
            ["defaults"] = new(
                "fixture.Widget",
                ReportKind.List,
                /*lang=json,strict*/ """
                {
                  "formatVersion": 2,
                  "parameters": [ { "key": "From", "default": "startOfMonth(today())" }, { "key": "Min", "default": "10 * 2" } ],
                  "filter": "DueOn >= @From and Price > @Min",
                  "list": { "columns": [ { "path": "Code" } ] }
                }
                """,
                Defaults: true),
            ["umm-al-qura"] = new(
                "fixture.Widget",
                ReportKind.Summary,
                /*lang=json,strict*/ """{ "formatVersion": 2, "summary": { "columns": [ { "expr": "year(DueOn, 'uq')" }, { "expr": "month(DueOn, 'uq')" }, { "expr": "count()" } ] } }"""),
            ["ethiopic"] = new(
                "fixture.Widget",
                ReportKind.Chart,
                /*lang=json,strict*/ """{ "formatVersion": 2, "chart": { "type": "line", "dimensions": [ { "expr": "month(DueOn, 'et')" } ], "measure": { "expr": "count()" } } }"""),
            ["start-of-quarter"] = new(
                "fixture.Widget",
                ReportKind.Chart,
                /*lang=json,strict*/ """{ "formatVersion": 2, "chart": { "type": "column", "dimensions": [ { "expr": "startOfQuarter(DueOn)" } ], "measure": { "expr": "sum(Price)" }, "top": 8 } }"""),
        };

        /// <summary>The cases' names.</summary>
        public static TheoryData<string> Names => [.. Cases.Keys];

        /// <summary>Whether this run rewrites the files instead of checking them.</summary>
        private static bool Updating => Environment.GetEnvironmentVariable(UpdateVariable) is "1" or "true";

        [Theory]
        [MemberData(nameof(Names))]
        public void A_report_compiles_to_its_golden(string name)
        {
            GoldenCase golden = Cases[name];

            // --- Checked and normalized as a save stores it ---
            ReportValidation validation = fixture.Check(golden.Root, golden.Kind, golden.Json, golden.Shape);
            Assert.Empty(validation.Problems);
            ReportDocument document = validation.Document!;

            // --- Planned and compiled as a run compiles it ---
            ReportPlanning planning = fixture.Compiler.Plan(new ReportPlanRequest(golden.Root, golden.Kind, document, golden.Shape, golden.Slot, validation.QueryexVersion));
            Assert.Empty(planning.Problems);
            ReportPlan plan = planning.Plan!;
            QueryexSchema schema = fixture.Schemas.Map(golden.Shape).Schema;
            QueryexParameterDeclaration[] declared = [.. Declarations(document)];

            string rendered;
            if (golden.Defaults)
            {
                // The defaults' constant statement, item by item in the parameters' order.
                ConstantItem[] items = [.. (document.Parameters ?? []).Select(static parameter => new ConstantItem(parameter.Default!, ReportValidator.ParameterType(parameter.Type!)!.Value.Type))];
                QueryexResult<CompiledQuery> constant = fixture.Engine.EvaluateConstant(
                    items,
                    new ConstantCompilationOptions { Schema = schema, QueryexVersion = plan.QueryexVersion, Limits = QueryexProfiles.ReportLimits });
                Assert.Empty(constant.Diagnostics);
                rendered = "-- defaults\n" + Render(constant.Value!);
            }
            else
            {
                ReportStatement statement = plan.Statement(skip: golden.Skip)!;
                QueryexResult<CompiledQuery> compiled = fixture.Engine.CompileQuery(
                    statement.Spec,
                    new QueryCompilationOptions
                    {
                        Schema = schema,
                        QueryexVersion = plan.QueryexVersion,
                        ContentSlot = plan.ContentSlot,
                        Parameters = declared,
                        OmittedParameters = golden.Omitted ?? [],
                        Limits = QueryexProfiles.ReportLimits,
                    });
                Assert.Empty(compiled.Diagnostics);
                StringBuilder all = new(Header(plan, statement) + Render(compiled.Value!));

                // --- A pivot's member statements, each compiled as the run compiles it beside the leaf ---
                for (int index = 0; index < plan.Members.Count; index++)
                {
                    ReportMemberPlan members = plan.Members[index];
                    QueryexResult<CompiledQuery> tree = fixture.Engine.CompileQuery(
                        members.Spec,
                        new QueryCompilationOptions { Schema = schema, QueryexVersion = plan.QueryexVersion, ContentSlot = plan.ContentSlot, Parameters = declared, Limits = QueryexProfiles.ReportLimits });
                    Assert.Empty(tree.Diagnostics);
                    _ = all.Append("\n-- members ").Append(index.ToString(CultureInfo.InvariantCulture)).Append(" over ").Append(members.Root.Name).Append('\n')
                        .Append(Render(tree.Value!));
                }

                rendered = all.ToString();
            }

            Check(name, rendered);
        }

        [Fact]
        public void Every_stored_golden_has_its_case()
        {
            string[] stored = Directory.Exists(GoldenDirectory())
                ? [.. Directory.EnumerateFiles(GoldenDirectory(), "*.sql").Select(static path => Path.GetFileNameWithoutExtension(path))]
                : [];

            Assert.All(stored, static name => Assert.True(Cases.ContainsKey(name), "The golden " + name + " has no case."));
        }

        /// <summary>The declarations a run makes: every listed parameter, by its stored type.</summary>
        /// <param name="document">The normalized document.</param>
        /// <returns>The declarations.</returns>
        private static IEnumerable<QueryexParameterDeclaration> Declarations(ReportDocument document)
        {
            return (document.Parameters ?? []).Select(static parameter => new QueryexParameterDeclaration(
                parameter.Key,
                ReportValidator.ParameterType(parameter.Type!)!.Value.Type,
                IsNotNull: false));
        }

        /// <summary>Renders the statement's shape: its page, its probe, its columns per term and its identity.</summary>
        /// <param name="plan">The plan.</param>
        /// <param name="statement">The statement.</param>
        /// <returns>The rendered lines.</returns>
        private static string Header(ReportPlan plan, ReportStatement statement)
        {
            StringBuilder rendered = new();
            _ = rendered.Append("-- version ").Append(plan.QueryexVersion.ToString(CultureInfo.InvariantCulture))
                .Append(", skip ").Append(statement.Spec.Skip?.ToString(CultureInfo.InvariantCulture) ?? "-")
                .Append(", take ").Append(statement.Spec.Take?.ToString(CultureInfo.InvariantCulture) ?? "-")
                .Append(statement.Probe ? ", probe" : string.Empty)
                .Append(statement.Measured ? ", measured" : string.Empty)
                .Append('\n');
            _ = rendered.Append("-- terms ").Append(string.Join(" | ", plan.ColumnOrdinals.Select(static ordinals => ordinals.Count == 0 ? "-" : string.Join(',', ordinals)))).Append('\n');
            if (plan.Identity is ReportPlanIdentity identity)
            {
                _ = rendered.Append("-- identity ").Append(identity.Entity).Append(" at ").Append(identity.IdOrdinal.ToString(CultureInfo.InvariantCulture));
                if (identity.ChildIdOrdinal is int child)
                {
                    _ = rendered.Append(", child at ").Append(child.ToString(CultureInfo.InvariantCulture));
                }

                if (identity.OwnerIdOrdinal is int owner)
                {
                    _ = rendered.Append(", owner ").Append(identity.OwnerEntity).Append('.').Append(identity.Collection)
                        .Append(" at ").Append(owner.ToString(CultureInfo.InvariantCulture));
                }

                _ = rendered.Append('\n');
            }

            if (plan.Cube is CubeLayout cube)
            {
                _ = rendered.Append("-- cube rows ").Append(Dimensions(cube.Rows))
                    .Append("; columns ").Append(Dimensions(cube.Columns))
                    .Append("; totals ").Append(cube.RowTotals ? "rows" : "-").Append(',').Append(cube.ColumnTotals ? "columns" : "-")
                    .Append('\n');
            }

            return rendered.ToString();
        }

        /// <summary>Renders an axis of a pivot's cube layout: each dimension's kind, keys, tree, display row, order and attributes.</summary>
        /// <param name="dimensions">The axis's dimensions.</param>
        /// <returns>The rendered axis.</returns>
        private static string Dimensions(IReadOnlyList<CubeDimension> dimensions)
        {
            return dimensions.Count == 0 ? "-" : string.Join(" | ", dimensions.Select(static dimension =>
            {
                StringBuilder rendered = new();
                _ = rendered.Append(dimension.Kind).Append(" keys ").Append(string.Join(',', dimension.Keys));
                if (dimension.Tree is CubeTree tree)
                {
                    _ = rendered.Append(" tree ").Append(tree.Statement.ToString(CultureInfo.InvariantCulture))
                        .Append(" (id ").Append(tree.Id.ToString(CultureInfo.InvariantCulture))
                        .Append(", parent ").Append(tree.Parent.ToString(CultureInfo.InvariantCulture)).Append(')');
                }

                if (dimension.Display is CubeDisplay display)
                {
                    _ = rendered.Append(" display ").Append(Display(display));
                }

                if (dimension.Descending)
                {
                    _ = rendered.Append(" desc");
                }

                if (dimension.Attributes.Count > 0)
                {
                    _ = rendered.Append(" attributes ").Append(string.Join(", ", dimension.Attributes.Select(static attribute => attribute.Display is CubeDisplay shown
                        ? Display(shown)
                        : attribute.Ordinal!.Value.ToString(CultureInfo.InvariantCulture))));
                }

                return rendered.ToString();
            }));
        }

        /// <summary>Renders a display row's layout: its entity, then each column at its ordinal.</summary>
        /// <param name="display">The display row's layout.</param>
        /// <returns>The rendered layout.</returns>
        private static string Display(CubeDisplay display)
        {
            return (display.Entity ?? "text") + "(" + string.Join(", ", display.Columns.Zip(display.Ordinals, static (column, ordinal) => column + "@" + ordinal.ToString(CultureInfo.InvariantCulture))) + ")";
        }

        /// <summary>Renders a compiled statement: the SQL, the parameter table, the columns and any measures.</summary>
        /// <param name="query">The compiled statement.</param>
        /// <returns>The rendered form.</returns>
        private static string Render(CompiledQuery query)
        {
            StringBuilder rendered = new();
            _ = rendered.Append(query.Sql.ReplaceLineEndings("\n")).Append("\n-- parameters\n");
            foreach (QueryexParameterSlot slot in query.Parameters)
            {
                _ = rendered.Append("--   ").Append(slot.Name).Append(" : ").Append(slot.Type).Append(' ').Append(slot.Origin);
                if (slot.DeclaredName is not null)
                {
                    _ = rendered.Append(" <- ").Append(slot.DeclaredName);
                }

                if (slot.Value is not null)
                {
                    _ = rendered.Append(" = ").Append(Literal(slot.Value));
                }

                _ = rendered.Append('\n');
            }

            _ = rendered.Append("-- columns\n");
            foreach (QueryexColumn column in query.Columns)
            {
                _ = rendered.Append("--   ").Append(column.Ordinal.ToString(CultureInfo.InvariantCulture))
                    .Append(" : ").Append(column.Type).Append(' ').Append(column.Nullity)
                    .Append(column.IsGroupingKey ? " key " : " ").Append(column.Text).Append('\n');
            }

            // --- Measures, only where the statement has some ---
            if (query.Measures is CompiledMeasures measures)
            {
                _ = rendered.Append("-- partials\n");
                foreach (MeasurePartial partial in measures.Partials)
                {
                    _ = rendered.Append("--   ").Append(partial.Ordinal.ToString(CultureInfo.InvariantCulture))
                        .Append(" : ").Append(partial.Kind).Append(' ').Append(partial.Type).Append('\n');
                }

                _ = rendered.Append("-- measures\n");
                foreach (CompiledMeasure measure in measures.Items)
                {
                    _ = rendered.Append("--   ").Append(measure.Type).Append(' ').Append(measure.Nullity).Append(' ').Append(measure.Text).Append('\n');
                }
            }

            return rendered.ToString();
        }

        /// <summary>Renders a bound value without reading any culture.</summary>
        /// <param name="value">The value.</param>
        /// <returns>The rendered value.</returns>
        private static string Literal(object value)
        {
            return value switch
            {
                string text => "'" + text + "'",
                IFormattable formattable => formattable.ToString(null, CultureInfo.InvariantCulture),
                _ => value.ToString() ?? string.Empty,
            };
        }

        /// <summary>Compares a rendered statement against its stored file, or rewrites the file.</summary>
        /// <param name="name">The case's name, which is the file's.</param>
        /// <param name="rendered">The rendered statement.</param>
        private static void Check(string name, string rendered)
        {
            string path = Path.Combine(GoldenDirectory(), name + ".sql");
            if (Updating)
            {
                _ = Directory.CreateDirectory(GoldenDirectory());
                File.WriteAllText(path, rendered, new UTF8Encoding(false));
                Assert.Fail("The golden " + name + " was rewritten; run again without " + UpdateVariable + " set.");
            }

            Assert.True(File.Exists(path), "No golden for " + name + ". Set " + UpdateVariable + " to record one.");
            Assert.Equal(File.ReadAllText(path).ReplaceLineEndings("\n"), rendered);
        }

        /// <summary>Where the stored files live: beside this source file, so a rewrite lands in the tree.</summary>
        /// <param name="here">This file's path, filled in by the compiler.</param>
        /// <returns>The directory.</returns>
        private static string GoldenDirectory([CallerFilePath] string here = "")
        {
            return Path.Combine(Path.GetDirectoryName(here)!, "Goldens");
        }

        /// <summary>One golden's report and how its statement is compiled.</summary>
        /// <param name="Root">The report's root.</param>
        /// <param name="Kind">The report's kind.</param>
        /// <param name="Json">The document as written.</param>
        /// <param name="Shape">The tenant's shape.</param>
        /// <param name="Slot">The request's content slot.</param>
        /// <param name="Skip">The page's offset.</param>
        /// <param name="Omitted">The parameters the run leaves out; none when null.</param>
        /// <param name="Defaults">Whether the golden is the defaults' constant statement rather than the report's.</param>
        private sealed record GoldenCase(
            string Root,
            ReportKind Kind,
            string Json,
            MultilingualShape Shape = MultilingualShape.Primary,
            int Slot = 1,
            int Skip = 0,
            string[]? Omitted = null,
            bool Defaults = false);
    }
}
