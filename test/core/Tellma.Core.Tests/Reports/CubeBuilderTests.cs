// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Data;
using System.Data.Common;
using System.Globalization;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Calendars;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Calendars;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;

namespace Tellma.Core.Tests.Reports
{
    /// <summary>
    ///     The cube builder over hand-made leaf rows and member rows: the member chains, phantoms and
    ///     (None), several dimensions on one axis, every combine rule, composite measures over the
    ///     rolled-up partials, the visual totals a having leaves, member order, every cap, cancellation
    ///     in every phase, the first failing cell in member order and its captions, and output that
    ///     does not depend on the order the rows arrive in.
    /// </summary>
    /// <param name="fixture">The composed platform, whose engine compiles the measures.</param>
    public sealed class CubeBuilderTests(ReportValidatorFixture fixture) : IClassFixture<ReportValidatorFixture>
    {
        /// <summary>Sales, a corporate share and an average line: three measures over three partials.</summary>
        private const string Sales = "sum(Price), sum(Price, Kind = 'Plain') / sum(Price), avg(Price)";

        // ---------------------------------------------------------------------------------------
        // Trees, phantoms and visual totals
        // ---------------------------------------------------------------------------------------

        [Fact]
        public void A_tree_rolls_up_its_composite_measures_over_the_summed_partials_with_a_phantom_for_the_parents_own_rows()
        {
            Harness harness = new(fixture, keys: 1, Sales);
            QueryRowSet leaf = harness.Leaf([Key("Center")], Row(10, 2000m, 500m, 1L), Row(11, 30000m, 9000m, 4L), Row(12, 20000m, 4000m, 2L));

            ReportCube cube = harness.Build(new CubeLayout([Tree(0)], [], RowTotals: true, ColumnTotals: false), leaf, [Centers()]);

            // --- Head office, its own rows first, then its children by caption; no other node reaches the cube ---
            Assert.Equal(
                [
                    "0 ^- d0 Total 0.0 -",
                    "1 ^0 d1 Member 0.1 10 {\"id\":10,\"name1\":\"Head office\"}",
                    "2 ^1 d2 Phantom 0.2 10 {\"id\":10,\"name1\":\"Head office\"}",
                    "3 ^1 d2 Member 0.2 12 {\"id\":12,\"name1\":\"Jeddah\"}",
                    "4 ^1 d2 Member 0.2 11 {\"id\":11,\"name1\":\"Riyadh\"}",
                ],
                Members(cube.RowMembers));
            Assert.Equal(["0 ^- d0 Total 0.0 -"], Members(cube.ColumnMembers));
            Assert.Equal([new CubeLevel(0, 1), new CubeLevel(0, 2)], cube.RowLevels);
            Assert.Empty(cube.ColumnLevels);

            // --- Each subtotal divides its rolled-up sums, never averaging its children's ratios ---
            Assert.Equal(
                """
                [[0,0,"52000.0000","0.259615","7428.571428"],[1,0,"52000.0000","0.259615","7428.571428"],[2,0,"2000.0000","0.250000","2000.000000"],[3,0,"20000.0000","0.200000","10000.000000"],[4,0,"30000.0000","0.300000","7500.000000"]]
                """,
                Wire(cube.Cells));
        }

        [Fact]
        public void A_having_that_drops_the_parents_own_row_drops_its_phantom_and_its_total_covers_the_survivors()
        {
            Harness harness = new(fixture, keys: 1, Sales);
            QueryRowSet leaf = harness.Leaf([Key("Center")], Row(11, 30000m, 9000m, 4L), Row(12, 20000m, 4000m, 2L));

            ReportCube cube = harness.Build(new CubeLayout([Tree(0)], [], RowTotals: true, ColumnTotals: false), leaf, [Centers()]);

            Assert.Equal(["0 ^- d0 Total 0.0 -", "1 ^0 d1 Member 0.1 10", "2 ^1 d2 Member 0.2 12", "3 ^1 d2 Member 0.2 11"], Members(cube.RowMembers, display: false));
            Assert.Equal("""[[0,0,"50000.0000","0.260000","8333.333333"],[1,0,"50000.0000","0.260000","8333.333333"],[2,0,"20000.0000","0.200000","10000.000000"],[3,0,"30000.0000","0.300000","7500.000000"]]""", Wire(cube.Cells));
        }

        [Fact]
        public void A_node_with_rows_of_its_own_and_none_below_is_its_own_deepest_member_without_a_phantom()
        {
            Harness harness = new(fixture, keys: 1, "count()");
            QueryRowSet leaf = harness.Leaf([Key("Center")], Row(10, 3L));

            ReportCube cube = harness.Build(new CubeLayout([Tree(0)], [], RowTotals: false, ColumnTotals: false), leaf, [Centers()]);

            // No total row, so the root's parent is none, and the column axis keeps its total for want of a dimension.
            Assert.Equal(["1 ^- d1 Member 0.1 10"], Members(cube.RowMembers, display: false));
            Assert.Equal(["0 ^- d0 Total 0.0 -"], Members(cube.ColumnMembers));
            Assert.Equal("""[[1,0,"3"]]""", Wire(cube.Cells));
        }

        [Fact]
        public void A_null_key_is_the_last_member_none_and_a_node_no_member_row_names_stands_as_a_root()
        {
            Harness harness = new(fixture, keys: 1, "count()");
            QueryRowSet leaf = harness.Leaf([Key("Center")], Row(null, 2L), Row(99, 1L), Row(11, 5L));

            ReportCube cube = harness.Build(new CubeLayout([Tree(0)], [], RowTotals: true, ColumnTotals: false), leaf, [Centers()]);

            // The unread node shows by its id, as a caption sorts it before the names.
            Assert.Equal(
                [
                    "0 ^- d0 Total 0.0 -",
                    "1 ^0 d1 Member 0.1 99 {\"id\":99}",
                    "2 ^0 d1 Member 0.1 10 {\"id\":10,\"name1\":\"Head office\"}",
                    "3 ^2 d2 Member 0.2 11 {\"id\":11,\"name1\":\"Riyadh\"}",
                    "4 ^0 d1 None 0.1 -",
                ],
                Members(cube.RowMembers));
            Assert.Equal("""[[0,0,"8"],[1,0,"1"],[2,0,"5"],[3,0,"5"],[4,0,"2"]]""", Wire(cube.Cells));
        }

        [Fact]
        public void Two_trees_on_one_axis_hang_the_inner_tree_under_each_deepest_member_of_the_outer()
        {
            Harness harness = new(fixture, keys: 2, "count()");
            QueryRowSet leaf = harness.Leaf([Key("Center"), Key("Other")], Row(10, 12, 1L), Row(11, 11, 2L), Row(11, 12, 4L));

            ReportCube cube = harness.Build(new CubeLayout([Tree(0, statement: 0), Tree(1, statement: 1)], [], RowTotals: true, ColumnTotals: false), leaf, [Centers(), Centers()]);

            // Head office's own rows sit in its phantom, under which the inner tree climbs from its root.
            Assert.Equal(
                [
                    "0 ^- d0 Total 0.0 -",
                    "1 ^0 d1 Member 0.1 10",
                    "2 ^1 d2 Phantom 0.2 10",
                    "3 ^2 d3 Member 1.1 10",
                    "4 ^3 d4 Member 1.2 12",
                    "5 ^1 d2 Member 0.2 11",
                    "6 ^5 d3 Member 1.1 10",
                    "7 ^6 d4 Member 1.2 12",
                    "8 ^6 d4 Member 1.2 11",
                ],
                Members(cube.RowMembers, display: false));
            Assert.Equal([new CubeLevel(0, 1), new CubeLevel(0, 2), new CubeLevel(1, 1), new CubeLevel(1, 2)], cube.RowLevels);
            Assert.Equal("""[[0,0,"7"],[1,0,"7"],[2,0,"1"],[3,0,"1"],[4,0,"1"],[5,0,"6"],[6,0,"6"],[7,0,"4"],[8,0,"2"]]""", Wire(cube.Cells));
        }

        [Fact]
        public void Rows_fold_before_columns_so_every_subtotal_and_the_grand_total_reconcile()
        {
            Harness harness = new(fixture, keys: 2, "sum(Price)");
            QueryRowSet leaf = harness.Leaf([Key("Center"), Key("Quarter")], Row(11, 1, 10m), Row(11, 2, 20m), Row(12, 2, 40m));

            ReportCube cube = harness.Build(new CubeLayout([Tree(0)], [Flat(1)], RowTotals: true, ColumnTotals: true), leaf, [Centers()]);

            Assert.Equal(["0 ^- d0 Total 0.0 -", "1 ^0 d1 Member 0.0 1", "2 ^0 d1 Member 0.0 2"], Members(cube.ColumnMembers));
            Assert.Equal(
                """[[0,0,"70.0000"],[0,1,"10.0000"],[0,2,"60.0000"],[1,0,"70.0000"],[1,1,"10.0000"],[1,2,"60.0000"],[2,0,"40.0000"],[2,2,"40.0000"],[3,0,"30.0000"],[3,1,"10.0000"],[3,2,"20.0000"]]""",
                Wire(cube.Cells));
        }

        // ---------------------------------------------------------------------------------------
        // Combine rules
        // ---------------------------------------------------------------------------------------

        [Fact]
        public void Least_and_greatest_text_ignore_case_and_skip_nulls_as_they_roll_up()
        {
            Harness harness = new(fixture, keys: 1, "max(Code), min(Code), count()");
            QueryRowSet leaf = harness.Leaf([Key("Center")], Row(10, "apple", "apple", 1L), Row(11, "Banana", "Banana", 1L), Row(12, null, null, 1L));

            ReportCube cube = harness.Build(new CubeLayout([Tree(0)], [], RowTotals: true, ColumnTotals: false), leaf, [Centers()]);

            Assert.Equal("""[[0,0,"Banana","apple","3"],[1,0,"Banana","apple","3"],[2,0,"apple","apple","1"],[3,0,null,null,"1"],[4,0,"Banana","Banana","1"]]""", Wire(cube.Cells));
        }

        [Fact]
        public void Least_and_greatest_dates_and_numbers_keep_the_extremes_as_they_roll_up()
        {
            Harness harness = new(fixture, keys: 1, "min(DueOn), max(Price)");
            QueryRowSet leaf = harness.Leaf([Key("Center")], Row(11, new DateOnly(2026, 3, 1), 7.5m), Row(12, new DateOnly(2025, 12, 31), null));

            ReportCube cube = harness.Build(new CubeLayout([Tree(0)], [], RowTotals: true, ColumnTotals: false), leaf, [Centers()]);

            Assert.Equal("""[[0,0,"2025-12-31","7.5000"],[1,0,"2025-12-31","7.5000"],[2,0,"2025-12-31",null],[3,0,"2026-03-01","7.5000"]]""", Wire(cube.Cells));
        }

        // ---------------------------------------------------------------------------------------
        // Determinism
        // ---------------------------------------------------------------------------------------

        [Fact]
        public void The_cube_is_byte_identical_whatever_order_the_leaf_rows_and_member_rows_arrive_in()
        {
            Harness harness = new(fixture, keys: 3, "sum(Price), min(Code)");
            object?[][] rows =
            [
                Row(10, "east", 1, 5m, "b"),
                Row(11, "East", 2, 7m, "A"),
                Row(12, "west", 1, 11m, "c"),
                Row(11, "west", 1, 13m, "a"),
                Row(null, "east", 2, 17m, null),
                Row(12, null, 2, 19m, "C"),
            ];
            CubeLayout layout = new([Tree(0), Flat(1, ReportTermKind.Text)], [Flat(2, descending: true)], RowTotals: true, ColumnTotals: true);
            QueryColumn[] keys = [Key("Center"), Key("Region", QueryexType.QxString), Key("Quarter")];

            string first = JsonSerializer.Serialize(harness.Build(layout, harness.Leaf(keys, rows), [Centers()]), TellmaJson.Options);
            string shuffled = JsonSerializer.Serialize(harness.Build(layout, harness.Leaf(keys, [.. Enumerable.Reverse(rows)]), [Centers(reversed: true)]), TellmaJson.Options);

            Assert.Equal(first, shuffled);
        }

        [Fact]
        public void Two_spellings_of_one_text_under_one_member_are_one_member_keyed_by_the_ordinally_first()
        {
            Harness harness = new(fixture, keys: 3, "sum(Price)");
            QueryRowSet leaf = harness.Leaf([Key("Center"), Key("Region", QueryexType.QxString), Key("Quarter")], Row(11, "east ", 1, 5m), Row(11, "East", 2, 7m));
            CubeLayout layout = new([Tree(0), Flat(1, ReportTermKind.Text)], [Flat(2)], RowTotals: false, ColumnTotals: false);

            ReportCube cube = harness.Build(layout, leaf, [Centers()]);

            CubeMember region = Assert.Single(cube.RowMembers, static member => member.Dimension == 1);
            Assert.Equal("East", region.Key!.Value.GetString());
            Assert.Equal("""[[1,1,"5.0000"],[1,2,"7.0000"],[2,1,"5.0000"],[2,2,"7.0000"],[3,1,"5.0000"],[3,2,"7.0000"]]""", Wire(cube.Cells));
        }

        // ---------------------------------------------------------------------------------------
        // Member order
        // ---------------------------------------------------------------------------------------

        [Theory]
        [InlineData(false, "1,2,10,-")]
        [InlineData(true, "10,2,1,-")]
        public void Values_order_by_value_in_the_dimensions_direction_with_none_last(bool descending, string expected)
        {
            Harness harness = new(fixture, keys: 1, "count()");
            QueryRowSet leaf = harness.Leaf([Key("Quarter")], Row(10, 1L), Row(null, 1L), Row(2, 1L), Row(1, 1L));

            ReportCube cube = harness.Build(new CubeLayout([Flat(0, descending: descending)], [], RowTotals: false, ColumnTotals: false), leaf, []);

            Assert.Equal(expected, string.Join(',', cube.RowMembers.Select(static member => member.Key?.GetRawText() ?? "-")));
            Assert.Equal([1, 2, 3, 4], cube.RowMembers.Select(static member => member.Id));
        }

        [Fact]
        public void Navigations_order_by_caption_with_digits_as_numbers_and_ties_by_key()
        {
            Harness harness = new(fixture, keys: 2, "count()");
            QueryRowSet leaf = harness.Leaf(
                [Key("Customer"), Key("Name1", QueryexType.QxString)],
                Row(7, "Item 10", 1L),
                Row(5, "Same", 1L),
                Row(8, "item 2", 1L),
                Row(3, "Same", 1L),
                Row(9, "Item 1", 1L));
            CubeDimension customers = new(ReportTermKind.Navigation, [0], new CubeDisplay("fixture.Customer", ["Id", "Name1"], [0, 1]), Tree: null, Descending: false, []);

            ReportCube cube = harness.Build(new CubeLayout([customers], [], RowTotals: false, ColumnTotals: false), leaf, []);

            Assert.Equal("9,8,7,3,5", string.Join(',', cube.RowMembers.Select(static member => member.Key?.GetRawText())));
            Assert.Equal(/*lang=json,strict*/ """{"id":8,"name1":"item 2"}""", cube.RowMembers[1].Display!.Value.GetRawText());
        }

        [Fact]
        public void Text_orders_by_the_slots_twin_and_ties_by_every_twin()
        {
            Harness harness = new(fixture, keys: 2, "count()");
            QueryRowSet leaf = harness.Leaf(
                [Key("Name", QueryexType.QxString), Key("Name2", QueryexType.QxString)],
                Row("Riyadh", "y", 1L),
                Row("Jeddah", "z", 1L),
                Row("Riyadh", "x", 1L),
                Row(null, "w", 1L));
            CubeDimension names = new(ReportTermKind.Text, [0, 1], new CubeDisplay(null, ["Name1", "Name2"], [0, 1]), Tree: null, Descending: false, []);

            ReportCube first = harness.Build(new CubeLayout([names], [], RowTotals: false, ColumnTotals: false), leaf, []);
            ReportCube second = harness.Build(new CubeLayout([names], [], RowTotals: false, ColumnTotals: false), leaf, [], slot: 2);

            // The first slot falls back to the second where it is empty, and a text's key is its first twin with a value.
            Assert.Equal("Jeddah,Riyadh,Riyadh,w", string.Join(',', first.RowMembers.Select(static member => member.Key!.Value.GetString())));
            Assert.Equal(/*lang=json,strict*/ """{"name2":"w"}""", first.RowMembers[3].Display!.Value.GetRawText());
            Assert.Equal("w,Riyadh,Riyadh,Jeddah", string.Join(',', second.RowMembers.Select(static member => member.Key!.Value.GetString())));
            Assert.Equal(/*lang=json,strict*/ """{"name1":"Riyadh","name2":"x"}""", second.RowMembers[1].Display!.Value.GetRawText());
        }

        [Fact]
        public void A_flat_members_attributes_are_its_first_rows_and_a_trees_come_from_its_member_rows()
        {
            Harness harness = new(fixture, keys: 3, "count()");
            QueryRowSet leaf = harness.Leaf([Key("Center"), Key("Customer"), Key("Email", QueryexType.QxString)], Row(11, 5, "a@x.test", 1L), Row(12, 5, "a@x.test", 1L));
            CubeDimension tree = Tree(0) with { Attributes = [new CubeAttribute(2, Display: null)] };
            CubeDimension flat = new(ReportTermKind.Value, [1], Display: null, Tree: null, Descending: false, [new CubeAttribute(2, Display: null)]);

            ReportCube byTree = harness.Build(new CubeLayout([tree], [], RowTotals: false, ColumnTotals: false), leaf, [Centers()]);
            ReportCube byFlat = harness.Build(new CubeLayout([flat], [], RowTotals: false, ColumnTotals: false), leaf, []);

            // The tree's attribute is the member rows' third column, its name; the flat one is the leaf rows' email.
            Assert.Equal(["Head office", "Jeddah", "Riyadh"], byTree.RowMembers.Select(static member => member.Attributes![0]!.Value.GetString()));
            Assert.Equal("a@x.test", byFlat.RowMembers.Single().Attributes![0]!.Value.GetString());
        }

        // ---------------------------------------------------------------------------------------
        // Caps
        // ---------------------------------------------------------------------------------------

        [Theory]
        [InlineData(2, 100, 100, 1000, 3, 2)]
        [InlineData(100, 1, 100, 1000, 2, 1)]
        [InlineData(100, 100, 5, 1000, 6, 5)]
        [InlineData(100, 100, 100, 9, 10, 9)]
        public void Each_cap_refuses_the_pivot_as_too_many_cells_when_it_is_passed(int rowMembers, int columnMembers, int cells, int cellPartials, int actual, int maximum)
        {
            Harness harness = new(fixture, keys: 2, "count()");
            QueryRowSet leaf = harness.Leaf([Key("Center"), Key("Quarter")], Row(11, 1, 1L), Row(12, 2, 1L));

            LimitExceededException refused = Assert.Throws<LimitExceededException>(() => harness.Build(
                new CubeLayout([Tree(0)], [Flat(1)], RowTotals: true, ColumnTotals: true),
                leaf,
                [Centers()],
                new CubeLimits(rowMembers, columnMembers, cells, cellPartials)));

            Assert.Equal(ReportLimitNames.TooManyCells, refused.Limit);
            Assert.Equal((actual, maximum), (refused.Actual, refused.Maximum));
        }

        [Theory]
        [InlineData("Members")]
        [InlineData("Load")]
        [InlineData("RowFold")]
        [InlineData("ColumnFold")]
        [InlineData("Evaluate")]
        public void A_build_cancelled_as_a_phase_starts_stops_within_that_phase(string phase)
        {
            Harness harness = new(fixture, keys: 2, "count()");
            QueryRowSet leaf = harness.Leaf([Key("Center"), Key("Quarter")], Row(11, 1, 1L), Row(12, 2, 1L));
            CubePhase cancelled = Enum.Parse<CubePhase>(phase);
            using CancellationTokenSource cancellation = new();
            List<CubePhase> entered = [];
            CubeProbe probe = new(CheckEvery: 1, entering =>
            {
                entered.Add(entering);
                if (entering == cancelled)
                {
                    cancellation.Cancel();
                }
            });

            _ = Assert.Throws<OperationCanceledException>(() => harness.Build(
                new CubeLayout([Tree(0)], [Flat(1)], RowTotals: true, ColumnTotals: true), leaf, [Centers()], probe: probe, cancellation: cancellation));

            // Looking at the token on every row and cell, the build stops before the next phase starts.
            Assert.Equal(cancelled, entered[^1]);
        }

        // ---------------------------------------------------------------------------------------
        // Failures
        // ---------------------------------------------------------------------------------------

        [Fact]
        public void A_division_by_zero_names_the_first_failing_cell_by_its_captions_outermost_first()
        {
            // Jeddah's plain sales in the third quarter sum to zero: its subtotal fails before its leaf.
            Harness harness = new(fixture, keys: 3, "sum(Price), sum(Price) / sum(Price, Kind = 'Plain')");
            QueryRowSet leaf = harness.Leaf(
                [Key("Center"), Key("Customer"), Key("Quarter")],
                Row(11, 5, 3, 10m, 4m),
                Row(12, 6, 3, 20m, 0m),
                Row(12, 6, 1, 30m, 3m));
            CubeLayout layout = new([Tree(0), Flat(1)], [Flat(2)], RowTotals: true, ColumnTotals: true);

            CubeMeasureFailedException failed = Assert.Throws<CubeMeasureFailedException>(() => harness.Build(layout, leaf, [Centers()]));

            Assert.Equal(1, failed.Measure);
            Assert.Equal("divide-by-zero", failed.Reason);
            Assert.Equal(["Jeddah"], failed.Row);
            Assert.Equal(["3"], failed.Column);
        }

        [Fact]
        public void A_failure_in_an_outer_subtotal_lists_fewer_captions_and_a_value_member_shows_as_the_wire_encodes_it()
        {
            Harness harness = new(fixture, keys: 3, "sum(Price) / sum(Price, Kind = 'Plain')");
            QueryRowSet leaf = harness.Leaf(
                [Key("Center"), Key("Year"), Key("DueOn", QueryexType.QxDate)],
                Row(11, 2026, new DateOnly(2026, 3, 1), 4m, 1m),
                Row(11, 2026, new DateOnly(2026, 4, 1), 4m, -1m),
                Row(11, 2025, new DateOnly(2025, 4, 1), 4m, 2m));
            CubeLayout layout = new([Tree(0)], [Flat(1), Flat(2)], RowTotals: false, ColumnTotals: true);

            CubeMeasureFailedException failed = Assert.Throws<CubeMeasureFailedException>(() => harness.Build(layout, leaf, [Centers()]));

            // Head office's 2026 subtotal fails first: its column lists the year alone.
            Assert.Equal(["Head office"], failed.Row);
            Assert.Equal(["2026"], failed.Column);
        }

        [Fact]
        public void A_failure_in_a_leaf_cell_under_a_phantom_names_the_phantom_by_its_nodes_caption()
        {
            Harness harness = new(fixture, keys: 3, "sum(Price) / sum(Price, Kind = 'Plain')");
            QueryRowSet leaf = harness.Leaf(
                [Key("Center"), Key("Region", QueryexType.QxString), Key("DueOn", QueryexType.QxDate)],
                Row(10, "east", new DateOnly(2026, 3, 1), 4m, 0m),
                Row(10, "west", new DateOnly(2026, 3, 1), 4m, 2m),
                Row(11, "east", new DateOnly(2026, 3, 1), 4m, 2m));
            CubeLayout layout = new([Tree(0), Flat(1, ReportTermKind.Text)], [Flat(2)], RowTotals: true, ColumnTotals: false);

            CubeMeasureFailedException failed = Assert.Throws<CubeMeasureFailedException>(() => harness.Build(layout, leaf, [Centers()]));

            Assert.Equal(["Head office", "east"], failed.Row);
            Assert.Equal(["2026-03-01"], failed.Column);
        }

        [Fact]
        public void An_axis_total_fails_with_no_captions()
        {
            Harness harness = new(fixture, keys: 1, "sum(Price) / sum(Price, Kind = 'Plain')");
            QueryRowSet leaf = harness.Leaf([Key("Quarter")], Row(1, 4m, 1m), Row(2, 4m, -1m));

            CubeMeasureFailedException failed = Assert.Throws<CubeMeasureFailedException>(() => harness.Build(new CubeLayout([Flat(0)], [], RowTotals: true, ColumnTotals: false), leaf, []));

            Assert.Empty(failed.Row);
            Assert.Empty(failed.Column);
        }

        [Fact]
        public void A_sum_that_passes_38_digits_rolling_up_fails_as_an_overflow_no_one_measure_owns()
        {
            Harness harness = new(fixture, keys: 1, "sum(Price)");
            decimal big = 7_000_000_000_000_000_000_000_000_000m;
            QueryRowSet leaf = harness.Leaf([Key("Quarter")], [.. Enumerable.Range(1, 3).Select(quarter => Row(quarter, big))], scale: 0);

            CubeMeasureFailedException failed = Assert.Throws<CubeMeasureFailedException>(() => harness.Build(new CubeLayout([Flat(0)], [], RowTotals: true, ColumnTotals: false), leaf, [], sumScale: 10));

            Assert.Null(failed.Measure);
            Assert.Equal("overflow", failed.Reason);
            Assert.Empty(failed.Row);
        }

        [Theory]
        [InlineData(true, "")]
        [InlineData(false, "Head office")]
        public void A_subtotal_whose_sum_passes_38_digits_fails_with_every_cell_that_folds_it_in_and_the_first_in_member_order_is_named(bool totals, string row)
        {
            Harness harness = new(fixture, keys: 1, "sum(Price)");
            decimal big = 7_000_000_000_000_000_000_000_000_000m;
            QueryRowSet leaf = harness.Leaf([Key("Center")], [Row(11, big), Row(12, big)], scale: 0);

            CubeMeasureFailedException failed = Assert.Throws<CubeMeasureFailedException>(
                () => harness.Build(new CubeLayout([Tree(0)], [], RowTotals: totals, ColumnTotals: false), leaf, [Centers()], sumScale: 10));

            // Head office's sum overflows folding Riyadh and Jeddah in; the total folds Head office in, so it fails too, and comes first.
            Assert.Equal((null, "overflow", row), (failed.Measure, failed.Reason, string.Join('/', failed.Row)));
        }

        [Fact]
        public void An_earlier_cells_division_by_zero_is_named_before_a_later_cells_overflow()
        {
            Harness harness = new(fixture, keys: 2, "sum(Price) / sum(Price, Kind = 'Plain')");
            decimal big = 7_000_000_000_000_000_000_000_000_000m;
            QueryRowSet leaf = harness.Leaf([Key("Quarter"), Key("Customer")], [Row(1, 5, 4m, 0m), Row(2, 6, big, big), Row(2, 7, big, big)], scale: 0);

            CubeMeasureFailedException failed = Assert.Throws<CubeMeasureFailedException>(
                () => harness.Build(new CubeLayout([Flat(0), Flat(1)], [], RowTotals: false, ColumnTotals: false), leaf, [], sumScale: 10));

            // The first quarter's plain sales are zero; the second quarter's sales overflow folding its customers in, a later cell.
            Assert.Equal((0, "divide-by-zero", "1"), (failed.Measure, failed.Reason, string.Join('/', failed.Row)));
        }

        [Fact]
        public void An_overflowed_cell_is_named_as_an_overflow_before_its_own_measures_fail()
        {
            Harness harness = new(fixture, keys: 2, "count() / sum(Price, Kind = 'Plain'), sum(Price)");
            decimal big = 7_000_000_000_000_000_000_000_000_000m;
            QueryRowSet leaf = harness.Leaf([Key("Quarter"), Key("Customer")], [Row(2, 6, 1L, 0m, big), Row(2, 7, 1L, 0m, big)], scale: 0);

            CubeMeasureFailedException failed = Assert.Throws<CubeMeasureFailedException>(
                () => harness.Build(new CubeLayout([Flat(0), Flat(1)], [], RowTotals: false, ColumnTotals: false), leaf, [], sumScale: 10));

            // The quarter's first measure would divide by zero, but its sales overflowed: its partials are not whole, so the overflow is named.
            Assert.Equal((null, "overflow", "2"), (failed.Measure, failed.Reason, string.Join('/', failed.Row)));
        }

        // ---------------------------------------------------------------------------------------
        // Helpers
        // ---------------------------------------------------------------------------------------

        /// <summary>A leaf row's cells: its keys, then its partials in partial order.</summary>
        /// <param name="cells">The cells.</param>
        /// <returns>The row.</returns>
        private static object?[] Row(params object?[] cells)
        {
            return cells;
        }

        /// <summary>A key column of the leaf rows.</summary>
        /// <param name="name">The column's name.</param>
        /// <param name="type">Its type: an integer by default.</param>
        /// <returns>The column.</returns>
        private static QueryColumn Key(string name, QueryexType type = QueryexType.QxNumeric)
        {
            return new QueryColumn(name, type, type == QueryexType.QxNumeric ? 0 : null, Precision: null, Nullable: true, Path: null, GroupingKey: true);
        }

        /// <summary>A tree dimension over the centers, its key in a leaf column.</summary>
        /// <param name="ordinal">The leaf column of its key.</param>
        /// <param name="statement">Its member statement.</param>
        /// <returns>The dimension.</returns>
        private static CubeDimension Tree(int ordinal, int statement = 0)
        {
            return new CubeDimension(
                ReportTermKind.Navigation,
                [ordinal],
                new CubeDisplay("fixture.Center", ["Id", "Name1"], [0, 2]),
                new CubeTree(statement, 0, 1),
                Descending: false,
                []);
        }

        /// <summary>A flat value dimension, its key in a leaf column.</summary>
        /// <param name="ordinal">The leaf column of its key.</param>
        /// <param name="kind">Its kind.</param>
        /// <param name="descending">Whether it orders descending.</param>
        /// <returns>The dimension.</returns>
        private static CubeDimension Flat(int ordinal, ReportTermKind kind = ReportTermKind.Value, bool descending = false)
        {
            return kind == ReportTermKind.Text
                ? new CubeDimension(kind, [ordinal], new CubeDisplay(null, ["Name"], [ordinal]), Tree: null, descending, [])
                : new CubeDimension(kind, [ordinal], Display: null, Tree: null, descending, []);
        }

        /// <summary>
        ///     The centers' member rows: Head office (10) with Riyadh (11) and Jeddah (12) below it,
        ///     and Dammam (13) and another root (1), which no leaf row names.
        /// </summary>
        /// <param name="reversed">Whether the rows arrive in reverse.</param>
        /// <returns>The member rows: id, parent id, name.</returns>
        private static QueryRowSet Centers(bool reversed = false)
        {
            (int Id, int? Parent, string Name)[] centers = [(1, null, "Other"), (10, null, "Head office"), (11, 10, "Riyadh"), (12, 10, "Jeddah"), (13, 10, "Dammam")];
            using DataTable table = new();
            _ = table.Columns.Add("Id", typeof(int));
            _ = table.Columns.Add("ParentId", typeof(int));
            _ = table.Columns.Add("Name1", typeof(string));
            foreach ((int id, int? parent, string name) in reversed ? Enumerable.Reverse(centers) : centers)
            {
                _ = table.Rows.Add(id, parent is int known ? known : DBNull.Value, name);
            }

            return Read(table, [Key("Id"), Key("ParentId"), Key("Name1", QueryexType.QxString)]);
        }

        /// <summary>Reads a table into a row set, as the batch's reader does.</summary>
        /// <param name="table">The table.</param>
        /// <param name="columns">The columns.</param>
        /// <returns>The row set.</returns>
        private static QueryRowSet Read(DataTable table, IReadOnlyList<QueryColumn> columns)
        {
            using DbDataReader reader = table.CreateDataReader();
            Type[] fieldTypes = [.. Enumerable.Range(0, reader.FieldCount).Select(reader.GetFieldType)];
            QueryRowSet.Builder builder = new(columns, fieldTypes, capacity: 1);
            while (reader.Read())
            {
                builder.AppendRow(reader);
            }

            return builder.Build();
        }

        /// <summary>The members, one line each: id, parent, depth, kind, dimension and level, key, and display row.</summary>
        /// <param name="members">The members.</param>
        /// <param name="display">Whether to show the display rows.</param>
        /// <returns>The lines.</returns>
        private static string[] Members(IReadOnlyList<CubeMember> members, bool display = true)
        {
            return [.. members.Select(member => string.Create(
                CultureInfo.InvariantCulture,
                $"{member.Id} ^{member.Parent?.ToString(CultureInfo.InvariantCulture) ?? "-"} d{member.Depth} {member.Kind} {member.Dimension}.{member.Level} {member.Key?.GetRawText() ?? "-"}{(display && member.Display is JsonElement shown ? " " + shown.GetRawText() : string.Empty)}"))];
        }

        /// <summary>The cells as the wire carries them.</summary>
        /// <param name="cells">The cells.</param>
        /// <returns>The JSON text.</returns>
        private static string Wire(IReadOnlyList<CubeCell> cells)
        {
            return JsonSerializer.Serialize(cells, TellmaJson.Options);
        }

        /// <summary>Measures compiled over the widgets, and cubes built over hand-made rows that carry their partials.</summary>
        private sealed class Harness
        {
            /// <summary>The grouping keys a compiled statement selects before its partials.</summary>
            private static readonly string[] Keys = ["Id", "Code", "Kind", "DueOn"];

            /// <summary>Compiles the measures over the widgets, after as many grouping keys as the leaf rows have.</summary>
            /// <param name="fixture">The platform.</param>
            /// <param name="keys">How many key columns the leaf rows have.</param>
            /// <param name="measures">The measures.</param>
            public Harness(ReportValidatorFixture fixture, int keys, string measures)
            {
                QueryexSchema schema = fixture.Schemas.Map(MultilingualShape.All).Schema;
                QueryexResult<CompiledQuery> compiled = fixture.Engine.CompileQuery(
                    new QuerySpec { Root = schema.FindEntity("fixture.Widget")!, Aggregate = true, Select = string.Join(", ", Keys.Take(keys)), Measures = measures },
                    new QueryCompilationOptions { Schema = schema, QueryexVersion = QueryexLanguage.Version, Limits = QueryexProfiles.ReportLimits });
                Assert.Empty(compiled.Diagnostics);
                Measures = compiled.Value!.Measures!;

                // The partials sit right after the keys, in the order the rows give them.
                Assert.Equal(Enumerable.Range(keys, Measures.Partials.Count), Measures.Partials.Select(static partial => partial.Ordinal));
            }

            /// <summary>The compiled measures.</summary>
            public CompiledMeasures Measures { get; }

            /// <summary>The leaf rows: the keys, then one column per partial.</summary>
            /// <param name="keys">The key columns.</param>
            /// <param name="rows">The rows.</param>
            /// <returns>The row set.</returns>
            public QueryRowSet Leaf(IReadOnlyList<QueryColumn> keys, params object?[][] rows)
            {
                return Leaf(keys, rows, scale: 4);
            }

            /// <summary>The leaf rows: the keys, then one column per partial, a sum at a scale.</summary>
            /// <param name="keys">The key columns.</param>
            /// <param name="rows">The rows.</param>
            /// <param name="scale">The sums' scale.</param>
            /// <returns>The row set.</returns>
            public QueryRowSet Leaf(IReadOnlyList<QueryColumn> keys, object?[][] rows, int scale)
            {
                // --- The partials' columns, as the reader reports them ---
                List<(QueryColumn Column, Type Field)> columns = [.. keys.Select(static key => (key, Field(key.Type)))];
                foreach (MeasurePartial partial in Measures.Partials)
                {
                    columns.Add(partial switch
                    {
                        { Kind: MeasurePartialKind.Count } => (new QueryColumn("count", QueryexType.QxNumeric, 0, null, false, null, false), typeof(long)),
                        { Kind: MeasurePartialKind.Sum } => (new QueryColumn("sum", QueryexType.QxNumeric, scale, 38, true, null, false), typeof(decimal)),
                        { Type: QueryexType.QxNumeric } => (new QueryColumn("extreme", QueryexType.QxNumeric, 4, 19, true, null, false), typeof(decimal)),
                        _ => (new QueryColumn("extreme", partial.Type, null, null, true, null, false), Field(partial.Type)),
                    });
                }

                // --- The rows ---
                using DataTable table = new();
                foreach ((QueryColumn column, Type field) in columns)
                {
                    _ = table.Columns.Add(column.Name + table.Columns.Count.ToString(CultureInfo.InvariantCulture), field);
                }

                foreach (object?[] row in rows)
                {
                    _ = table.Rows.Add([.. row.Select(static cell => cell ?? DBNull.Value)]);
                }

                return Read(table, [.. columns.Select(static column => column.Column)]);
            }

            /// <summary>Builds a cube.</summary>
            /// <param name="layout">The layout.</param>
            /// <param name="leaf">The leaf rows.</param>
            /// <param name="members">The member rows.</param>
            /// <param name="limits">The caps; generous when null.</param>
            /// <param name="slot">The content slot.</param>
            /// <param name="sumScale">The sums' scale, as the reader reports it.</param>
            /// <param name="probe">The view into the build; none when null.</param>
            /// <param name="cancellation">The source that cancels the build; the test's own token when null.</param>
            /// <returns>The cube.</returns>
            public ReportCube Build(
                CubeLayout layout,
                QueryRowSet leaf,
                IReadOnlyList<QueryRowSet> members,
                CubeLimits? limits = null,
                int slot = 1,
                int sumScale = 4,
                CubeProbe? probe = null,
                CancellationTokenSource? cancellation = null)
            {
                MeasureEvaluator evaluator = Measures.Prepare(new MeasureContext(
                    [.. Measures.Partials.Select(partial => leaf.Columns[partial.Ordinal] is { Precision: int precision, Scale: int scale }
                        ? new QueryexNumericType((byte)precision, (byte)(partial.Kind == MeasurePartialKind.Sum ? sumScale : scale))
                        : (QueryexNumericType?)null)],
                    new Dictionary<string, object?>(StringComparer.OrdinalIgnoreCase),
                    new DateOnly(2026, 12, 9),
                    new DateTimeOffset(2026, 12, 9, 9, 0, 0, TimeSpan.Zero),
                    UserId: null));
                return CubeBuilder.Build(
                    layout,
                    leaf,
                    members,
                    Measures,
                    evaluator,
                    limits ?? new CubeLimits(1000, 1000, 1000, 10_000),
                    new CubeCulture(new NamesInSlot(), slot, CultureInfo.GetCultureInfo("en-US"), new GregorianCalendarSystem()),
                    probe,
                    cancellation?.Token ?? TestContext.Current.CancellationToken);
            }

            /// <summary>The reader's field type of a query type.</summary>
            /// <param name="type">The query type.</param>
            /// <returns>The field type.</returns>
            private static Type Field(QueryexType type)
            {
                return type switch
                {
                    QueryexType.QxString => typeof(string),
                    QueryexType.QxDate => typeof(DateOnly),
                    QueryexType.QxNumeric => typeof(int),
                    QueryexType.QxBool or QueryexType.QxGuid or QueryexType.QxDateTime or QueryexType.QxDateTimeOffset or QueryexType.QxHierarchyId or QueryexType.QxGeography or _
                        => throw new ArgumentOutOfRangeException(nameof(type), type, "No test column of this type."),
                };
            }
        }

        /// <summary>A display-name renderer that shows a row's name in the slot, else its first name, else its id.</summary>
        private sealed class NamesInSlot : IDisplayNames
        {
            /// <inheritdoc />
            public IReadOnlyList<string> Columns(string entity, MultilingualShape shape, string? navigationPath = null)
            {
                return ["Id", "Name"];
            }

            /// <inheritdoc />
            public string Render(string entity, IReadOnlyList<object?> values, int contentSlot, CultureInfo culture, ICalendarSystem calendar)
            {
                return (contentSlot < values.Count ? values[contentSlot] as string : null)
                    ?? (values.Count > 1 ? values[1] as string : null)
                    ?? Convert.ToString(values[0], CultureInfo.InvariantCulture)
                    ?? string.Empty;
            }
        }
    }
}
