// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using System.Globalization;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Data;
using Tellma.Core.IntegrationTests.Access;
using Tellma.Core.Localization;

namespace Tellma.Core.IntegrationTests.Reports
{
    /// <summary>
    ///     The pivots: two trees rolled up cell by cell as SQL Server reads the same rows, the same
    ///     members and ids from two runs with the same arguments, a text member's display row, a tree
    ///     attribute that reads a parameter, a measure failing in a subtotal named by its captions as
    ///     a 422 or in the log of a 500, a tree shown whole under a filtered read of it, a tree
    ///     attribute past the tree's projection refused to a viewer who reads the tree filtered, and the
    ///     leaf rows' cap.
    /// </summary>
    public sealed partial class ReportRunTests
    {
        /// <summary>The links' measures: a count, an integer sum, their ratio, and the greatest and least text.</summary>
        private const string LinkMeasures = /*lang=json,strict*/ """
            [ { "expr": "count()" }, { "expr": "sum(Id)" }, { "expr": "sum(Id) / count()" }, { "expr": "max(OtherNode.Code)" }, { "expr": "min(Node.Name)" } ]
            """;

        /// <summary>
        ///     Widgets by kind and code, then by the year they are due: each widget's divisor is
        ///     non-zero, but Plain's W1, W3 and W5 add 1, -2 and 1 in 2026.
        /// </summary>
        private const string PlainSubtotalFailure = /*lang=json,strict*/ """
            {
              "formatVersion": 2,
              "pivot": {
                "rows": [ { "path": "Kind" }, { "path": "Code" } ],
                "columns": [ { "expr": "year(DueOn)" } ],
                "measures": [ { "expr": "count()" }, { "expr": "count() / sum(if(Code = 'W3', -2, 1))" } ]
              }
            }
            """;

        /// <summary>A grant to read every link.</summary>
        private static readonly (string, string, string?) ReadLinks = (ReportRunDatabase.Links, AccessActions.Read, null);

        /// <summary>A grant to read every node, its position in the tree included.</summary>
        private static readonly (string, string, string?) ReadNodes = (ReportRunDatabase.Nodes, AccessActions.Read, null);

        // --- Pivots (spec 0033 §8.5, §8.6, §9.3) ---

        [Fact]
        public async Task Every_cell_of_a_two_tree_pivot_equals_sql_servers_own_value_over_the_rows_below_its_members()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Two trees", ReadLinks, ReadNodes);
            string document = $$"""
                { "formatVersion": 2, "pivot": { "rows": [ { "path": "Node" } ], "columns": [ { "path": "OtherNode" } ], "measures": {{LinkMeasures}}, "rowTotals": true, "columnTotals": true } }
                """;

            ReportResult result = await fixture.RunAsync(subject, Inline(ReportKind.Pivot, document, root: ReportRunDatabase.Links));
            ReportCube cube = result.Cube!;

            // --- Every node a link names on either side, with its ancestors and its phantom; N3 nowhere ---
            Assert.Equal(
                ["Total", "N1", "N1 (own)", "N11", "N11 (own)", "N111", "N12", "N2"],
                cube.RowMembers.Select(Caption));
            Assert.Equal(
                ["Total", "N1", "N1 (own)", "N11", "N11 (own)", "N111", "N12", "N2"],
                cube.ColumnMembers.Select(Caption));

            // --- Each member's rows by the brute-force predicate over the tree; a cell exists exactly where a row survives ---
            Dictionary<(int, int), CubeCell> cells = cube.Cells.ToDictionary(static cell => (cell.Row, cell.Column));
            foreach (CubeMember row in cube.RowMembers)
            {
                foreach (CubeMember column in cube.ColumnMembers)
                {
                    string?[] expected = await BruteForceAsync(subject, Under("Node", row), Under("OtherNode", column));
                    if (cells.TryGetValue((row.Id, column.Id), out CubeCell? cell))
                    {
                        Assert.Equal(expected, cell.Values.Select(Text));
                    }
                    else
                    {
                        Assert.Equal("0", expected[0]);
                    }
                }
            }

            // --- The columns: a dimension on each axis, each numbered from 0 on its own axis, then the measures' scales ---
            Assert.Equal(
                [(ReportColumnRole.Dimension, 0, 0), (ReportColumnRole.Dimension, 0, 1)],
                result.Columns.Where(static column => column.Role == ReportColumnRole.Dimension).Select(static column => (column.Role, column.Dimension!.Value, column.Axis!.Value)));
            Assert.Equal(5, result.Columns.Count(static column => column.Role == ReportColumnRole.Measure));
            Assert.Null(result.Table);
        }

        [Fact]
        public async Task Two_runs_with_the_same_arguments_over_the_same_rows_give_every_member_the_same_id()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Same ids", ReadLinks, ReadNodes);
            string document = $$"""
                { "formatVersion": 2, "pivot": { "rows": [ { "path": "Node" } ], "columns": [ { "path": "OtherNode" } ], "measures": {{LinkMeasures}}, "rowTotals": true, "columnTotals": true } }
                """;

            ReportResult first = await fixture.RunAsync(subject, Inline(ReportKind.Pivot, document, root: ReportRunDatabase.Links));
            ReportResult second = await fixture.RunAsync(subject, Inline(ReportKind.Pivot, document, root: ReportRunDatabase.Links));

            // The ids number the sorted members in pre-order, so the same rows give the same cube, byte for byte.
            Assert.NotEmpty(first.Cube!.RowMembers);
            Assert.Equal(Serialized(first), Serialized(second));
        }

        [Fact]
        public async Task A_text_members_display_row_is_an_object_of_its_slots_with_a_value_by_their_camel_cased_names()
        {
            await using ServiceProvider instance = fixture.Connect.CreateInstance(
                static services => services.Replace(ServiceDescriptor.Singleton(new LanguageDeclaration(["en", "ar"], []))));
            string subject = await fixture.SeedSecondTenantCallerAsync("Text members", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 2, "pivot": { "rows": [ { "path": "Name" } ], "columns": [], "measures": [ { "expr": "count()" } ] } }
                """;

            try
            {
                // --- Arabic admitted, so the name's slots are Name1 and Name2; only B1 is named in Arabic ---
                await fixture.SetSecondTenantSecondaryLanguageAsync("ar");
                await fixture.Connect.ExecuteAsync(ConnectDatabase.TenantB, "UPDATE [fixture].[Widgets] SET [Name2] = N'برافو' WHERE [Id] = 1;");
                ReportResult result = await fixture.RunAsync(subject, Inline(ReportKind.Pivot, Document), tenantId: ConnectDatabase.TenantB, services: instance);

                // --- The key is the first slot with a value; the display row names each slot with one, in slot order ---
                Assert.Equal(
                    [("Bravo", "name1=Bravo name2=برافو"), ("Charlie", "name1=Charlie")],
                    result.Cube!.RowMembers.Where(static member => member.Kind == CubeMemberKind.Member).Select(static member => (
                        member.Key!.Value.GetString()!,
                        string.Join(' ', member.Display!.Value.EnumerateObject().Select(static slot => slot.Name + "=" + slot.Value.GetString())))));
            }
            finally
            {
                await fixture.Connect.ExecuteAsync(ConnectDatabase.TenantB, "UPDATE [fixture].[Widgets] SET [Name2] = NULL WHERE [Id] = 1;");
                await fixture.SetSecondTenantSecondaryLanguageAsync(null);
            }
        }

        [Fact]
        public async Task A_subtotal_dividing_by_zero_is_a_422_at_its_measure_naming_its_row_and_column_by_their_captions()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Pivot failure", ReadWidgets);

            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => fixture.RunAsync(subject, Inline(ReportKind.Pivot, PlainSubtotalFailure)));

            // --- Fancy and its widgets evaluate first; Plain's subtotal in 2026 fails, named by its one outer caption ---
            ValidationError error = Assert.Single(refused.Errors);
            Assert.Equal(ReportValidationCodes.MeasureFailed, error.Code);
            Assert.Equal((ArithmeticFailureException.DivideByZero, "/pivot/measures/1"), (error.Arguments["reason"], error.Arguments["pointer"]));
            Assert.Equal(["Plain"], Assert.IsAssignableFrom<IEnumerable<string?>>(error.Arguments["row"]));
            Assert.Equal(["2026"], Assert.IsAssignableFrom<IEnumerable<string?>>(error.Arguments["column"]));
        }

        [Fact]
        public async Task The_same_pivot_failure_is_a_500_whose_error_log_names_the_measure_and_the_cell_for_a_document_only_a_developer_can_fix()
        {
            await using ServiceProvider instance = fixture.Connect.CreateInstance(static services => services.AddFakeLogging());
            (_, string subject) = await fixture.SeedCallerAsync("Pivot developer", ReadWidgets);
            int standard = await fixture.NextReportIdAsync();
            await fixture.SeedStandardAsync(ConnectDatabase.TenantA, standard, ReportKind.Pivot, PlainSubtotalFailure);

            // --- A standard report and a named inline report: the caller learns only of a server error ---
            _ = await Assert.ThrowsAsync<InvalidOperationException>(() => fixture.RunAsync(subject, new ReportRunRequest(standard, null, null), services: instance));
            _ = await Assert.ThrowsAsync<InvalidOperationException>(() => fixture.RunAsync(subject, Inline(ReportKind.Pivot, PlainSubtotalFailure, name: "widgets-by-year"), services: instance));

            // --- Each logged at Error with the measure, the reason and the cell's row and column captions ---
            Assert.Equal(
                [
                    (LogLevel.Error, "/pivot/measures/1", ArithmeticFailureException.DivideByZero, ", at row [Plain] and column [2026]"),
                    (LogLevel.Error, "/pivot/measures/1", ArithmeticFailureException.DivideByZero, ", at row [Plain] and column [2026]"),
                ],
                MeasureFailures(instance).Select(static record => (
                    record.Level,
                    record.GetStructuredStateValue("Pointer"),
                    record.GetStructuredStateValue("Reason"),
                    record.GetStructuredStateValue("Cell"))));
        }

        [Fact]
        public async Task A_tree_attribute_reads_its_parameter_in_the_member_statement_and_an_omitted_one_there_is_an_absent_key()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Tree parameter", ReadLinks, ReadNodes);
            const string Document = /*lang=json,strict*/ """
                {
                  "formatVersion": 2,
                  "parameters": [ { "key": "Under", "type": "Numeric" } ],
                  "pivot": { "rows": [ { "path": "Node", "attributes": [ { "expr": "descendantOf(Node.Id, @Under)" } ] } ], "columns": [], "measures": [ { "expr": "count()" } ] }
                }
                """;

            ReportResult supplied = await fixture.RunAsync(subject, Inline(ReportKind.Pivot, Document, arguments: Arguments(("Under", "2")), root: ReportRunDatabase.Links));
            ReportResult omitted = await fixture.RunAsync(subject, Inline(ReportKind.Pivot, Document, root: ReportRunDatabase.Links));

            // --- Supplied: the nodes at or below N11, each phantom as its node ---
            Assert.Equal(["N1 out", "N1 (own) out", "N11 in", "N11 (own) in", "N111 in", "N12 out", "N2 out"], Below(supplied));

            // --- Omitted: outside a filter, a having or a condition the parameter is an absent key, which identifies no node ---
            Assert.Equal(["N1 out", "N1 (own) out", "N11 out", "N11 (own) out", "N111 out", "N12 out", "N2 out"], Below(omitted));
        }

        [Fact]
        public async Task A_tree_pivot_under_a_filtered_read_of_the_tree_shows_the_ancestors_the_filter_hides_and_no_node_beyond()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Filtered tree", ReadLinks, (ReportRunDatabase.Nodes, AccessActions.Read, "Code != 'N1'"));
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 2, "pivot": { "rows": [ { "path": "Node", "attributes": [ { "path": "Node.Code" } ] } ], "columns": [], "measures": [ { "expr": "count()" } ], "rowTotals": true } }
                """;

            ReportResult result = await fixture.RunAsync(subject, Inline(ReportKind.Pivot, Document, root: ReportRunDatabase.Links));
            ReportCube cube = result.Cube!;

            // --- N1, which the filter hides, still heads its subtree with its display row and its attribute ---
            CubeMember root = cube.RowMembers.Single(static member => member is { Kind: CubeMemberKind.Member, Level: 1 } && member.Key!.Value.GetInt32() == 1);
            Assert.Equal(/*lang=json,strict*/ """{"id":1,"code":"N1"}""", root.Display!.Value.GetRawText());
            Assert.Equal("N1", root.Attributes![0]!.Value.GetString());
            Assert.DoesNotContain(cube.RowMembers, static member => member.Key?.GetInt32() == 6);

            // --- The tree's counts reconcile: N1's subtree holds seven of the eight links ---
            Assert.Equal("8", Text(cube.Cells.Single(static cell => cell.Row == 0).Values[0]));
            Assert.Equal("7", Text(cube.Cells.Single(cell => cell.Row == root.Id).Values[0]));
        }

        [Fact]
        public async Task A_tree_attribute_past_the_trees_projection_is_a_restricted_path_for_a_viewer_who_reads_the_tree_filtered()
        {
            // No grant on links: they take the nodes' filtered decision, and their node is a root-like owner.
            (_, string subject) = await fixture.SeedCallerAsync("Hidden ancestor", (ReportRunDatabase.Nodes, AccessActions.Read, "Code != 'N1'"));
            const string Stamped = /*lang=json,strict*/ """
                { "formatVersion": 2, "pivot": { "rows": [ { "path": "Node", "attributes": [ { "path": "Node.CreatedAt" } ] } ], "columns": [], "measures": [ { "expr": "count()" } ] } }
                """;
            const string Coded = /*lang=json,strict*/ """
                { "formatVersion": 2, "pivot": { "rows": [ { "path": "Node", "attributes": [ { "path": "Node.Code" } ] } ], "columns": [], "measures": [ { "expr": "count()" } ] } }
                """;

            // --- N1, which the filter hides, heads its subtree: a column past the projection would show it, so the run is refused ---
            ForbiddenException refused = await Assert.ThrowsAsync<ForbiddenException>(() => fixture.RunAsync(subject, Inline(ReportKind.Pivot, Stamped, root: ReportRunDatabase.Links)));
            Assert.Equal((ForbiddenReason.RestrictedPath, ReportRunDatabase.Nodes, AccessActions.Read, "Node.CreatedAt"), (refused.Reason, refused.Resource, refused.Action, refused.Path));

            // --- Within the projection the same pivot runs, and N1 shows only what any navigation to it shows ---
            ReportResult coded = await fixture.RunAsync(subject, Inline(ReportKind.Pivot, Coded, root: ReportRunDatabase.Links));
            CubeMember hidden = coded.Cube!.RowMembers.Single(static member => member is { Kind: CubeMemberKind.Member, Level: 1 } && member.Key!.Value.GetInt32() == 1);
            Assert.Equal("N1", hidden.Attributes![0]!.Value.GetString());
        }

        [Fact]
        public async Task A_pivot_whose_leaf_rows_pass_their_most_is_refused_naming_the_limit()
        {
            await using ServiceProvider instance = fixture.Connect.CreateInstance(
                static services => services.PostConfigure<ReportsOptions>(static options => options.MaxPivotRows = 2));
            (_, string subject) = await fixture.SeedCallerAsync("Too many leaf rows", ReadWidgets);
            const string Document = /*lang=json,strict*/ """
                { "formatVersion": 2, "pivot": { "rows": [ { "path": "Code" } ], "columns": [], "measures": [ { "expr": "count()" } ] } }
                """;

            LimitExceededException refused = await Assert.ThrowsAsync<LimitExceededException>(
                () => fixture.RunAsync(subject, Inline(ReportKind.Pivot, Document), services: instance));

            // The leaf statement reads one row past the cap, and no more.
            Assert.Equal((ReportLimitNames.TooManyRows, 3, 2), (refused.Limit, refused.Actual, refused.Maximum));
        }

        /// <summary>
        ///     The links' measures over the rows under a row member and a column member, as SQL Server
        ///     computes each in a summary of no dimension.
        /// </summary>
        /// <param name="subject">The caller.</param>
        /// <param name="conditions">Each member's condition; null for a total's.</param>
        /// <returns>Each measure's value in the wire's text, nulls included.</returns>
        private async Task<string?[]> BruteForceAsync(string subject, params string?[] conditions)
        {
            string filter = string.Join(" and ", conditions.OfType<string>());
            string document = $$"""
                { "formatVersion": 2, {{(filter.Length == 0 ? string.Empty : $"\"filter\": \"{filter}\", ")}}"summary": { "columns": {{LinkMeasures}} } }
                """;
            ReportResult result = await fixture.RunAsync(subject, Inline(ReportKind.Summary, document, root: ReportRunDatabase.Links));
            QueryRowSet rows = result.Table!.Rows;
            return [.. result.Table.ColumnOrdinals.Select(ordinals => ordinals[0]).Select(ordinal =>
                rows.IsNull(ordinal, 0) ? null : Convert.ToString(rows.GetBuffer(ordinal).GetValue(0), CultureInfo.InvariantCulture))];
        }

        /// <summary>The condition that keeps the rows under a member of a tree dimension.</summary>
        /// <param name="path">The dimension's path.</param>
        /// <param name="member">The member.</param>
        /// <returns>The condition: a node's subtree, a phantom's node alone; null for a total.</returns>
        private static string? Under(string path, CubeMember member)
        {
            return member.Kind switch
            {
                CubeMemberKind.Member => string.Create(CultureInfo.InvariantCulture, $"descendantOf({path}.Id, {member.Key!.Value.GetInt32()})"),
                CubeMemberKind.Phantom => string.Create(CultureInfo.InvariantCulture, $"{path}.Id = {member.Key!.Value.GetInt32()}"),
                CubeMemberKind.Total => null,
                CubeMemberKind.None or _ => throw new InvalidOperationException("No link has no node."),
            };
        }

        /// <summary>A member's code, from its display row; a phantom's marked as its node's own rows.</summary>
        /// <param name="member">The member.</param>
        /// <returns>The caption.</returns>
        private static string Caption(CubeMember member)
        {
            return member.Kind switch
            {
                CubeMemberKind.Total => "Total",
                CubeMemberKind.Phantom => member.Display!.Value.GetProperty("code").GetString() + " (own)",
                CubeMemberKind.Member or CubeMemberKind.None or _ => member.Display?.GetProperty("code").GetString() ?? "(None)",
            };
        }

        /// <summary>Each row member's code, then whether its one attribute, a hierarchy predicate, holds.</summary>
        /// <param name="result">The pivot's result.</param>
        /// <returns>One line per row member: its caption, then <c>in</c> or <c>out</c>.</returns>
        private static List<string> Below(ReportResult result)
        {
            return [.. result.Cube!.RowMembers.Select(static member => Caption(member) + (member.Attributes![0]!.Value.GetBoolean() ? " in" : " out"))];
        }

        /// <summary>A cell value as its text: a number's or a string's, without the JSON quotes.</summary>
        /// <param name="value">The value.</param>
        /// <returns>The text; null for no value.</returns>
        private static string? Text(JsonElement? value)
        {
            return value is JsonElement { ValueKind: JsonValueKind.String } text ? text.GetString() : value?.GetRawText();
        }
    }
}
