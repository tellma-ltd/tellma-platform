// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Buffers;
using System.Globalization;
using System.Text.Json;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Calendars;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    /// <summary>The caps a pivot's cube is held to, each checked as members and cells appear.</summary>
    /// <param name="RowMembers">The most row members, the total aside.</param>
    /// <param name="ColumnMembers">The most column members, the total aside.</param>
    /// <param name="Cells">The most cells.</param>
    /// <param name="CellPartials">The most cells times partials.</param>
    internal sealed record CubeLimits(int RowMembers, int ColumnMembers, int Cells, int CellPartials);

    /// <summary>How a cube's members read in the request: their captions' language, collation, digits and calendar.</summary>
    /// <param name="DisplayNames">The renderer of a navigation member's display name.</param>
    /// <param name="Slot">The request's content slot, 1 to 3.</param>
    /// <param name="Culture">The request's culture, whose collation orders captions.</param>
    /// <param name="Calendar">The request's calendar, which dates in a display name render in.</param>
    internal sealed record CubeCulture(IDisplayNames DisplayNames, int Slot, CultureInfo Culture, ICalendarSystem Calendar);

    /// <summary>The phases of a cube's build, in the order it runs them.</summary>
    internal enum CubePhase
    {
        /// <summary>Reading the rows into each axis's members.</summary>
        Members,

        /// <summary>Loading each leaf row into its cell.</summary>
        Load,

        /// <summary>Folding the cells up the row chains.</summary>
        RowFold,

        /// <summary>Folding the cells up the column chains.</summary>
        ColumnFold,

        /// <summary>Evaluating every cell's measures.</summary>
        Evaluate,
    }

    /// <summary>A view into a build for tests: how often it looks at its cancellation token, and each phase as it starts.</summary>
    /// <param name="CheckEvery">How many rows or cells pass between two looks at the token; a power of two.</param>
    /// <param name="Entering">Called as each phase starts.</param>
    internal sealed record CubeProbe(int CheckEvery, Action<CubePhase> Entering);

    // Spec 0033 §8.6 and §9.3: the cube builder rolls a pivot's leaf rows up in C#. It reads the
    // leaf rows in a canonical order (their exact keys), so nothing it emits depends on the order SQL
    // returned them in; builds each axis's member tree dimension by dimension; sorts and numbers the
    // members; loads each leaf row into its cell, folds the cells up the row chains and then the
    // column chains; and evaluates every cell's measures. Only leaf rows that survived `having` reach
    // it, so every total is visual.
    /// <summary>Builds a pivot's cube from its leaf rows and its trees' member rows.</summary>
    internal sealed partial class CubeBuilder
    {
        /// <summary>How many rows or cells pass between two looks at the cancellation token.</summary>
        private const int CheckEvery = 4096;

        /// <summary>The pivot's layout among the rows' columns.</summary>
        private readonly CubeLayout _layout;

        /// <summary>The leaf rows: the keys, the labels and attributes of the flat dimensions, then the partials.</summary>
        private readonly QueryRowSet _leaf;

        /// <summary>The member statements' rows, one per tree dimension.</summary>
        private readonly IReadOnlyList<QueryRowSet> _members;

        /// <summary>The pivot's measures, whose partials the leaf rows carry.</summary>
        private readonly CompiledMeasures _measures;

        /// <summary>The run's evaluator of the measures.</summary>
        private readonly MeasureEvaluator _evaluator;

        /// <summary>The caps.</summary>
        private readonly CubeLimits _limits;

        /// <summary>How members read in the request.</summary>
        private readonly CubeCulture _culture;

        /// <summary>The order captions sort in.</summary>
        private readonly CubeColumn.TextOrder _captions;

        /// <summary>The run's cancellation.</summary>
        private readonly CancellationToken _cancellationToken;

        /// <summary>One less than the rows or cells between two looks at the cancellation token, a power of two.</summary>
        private readonly int _checkMask;

        /// <summary>The test's view into the build; null in a run.</summary>
        private readonly CubeProbe? _probe;

        /// <summary>The rows and cells handled so far, which pace the looks at the cancellation token.</summary>
        private int _ticks;

        /// <summary>The leaf rows in canonical order: the leaf row at each position.</summary>
        private int[] _order = [];

        /// <summary>Initializes a build.</summary>
        /// <param name="layout">The pivot's layout.</param>
        /// <param name="leaf">The leaf rows.</param>
        /// <param name="members">The member statements' rows.</param>
        /// <param name="measures">The pivot's measures.</param>
        /// <param name="evaluator">The run's evaluator.</param>
        /// <param name="limits">The caps.</param>
        /// <param name="culture">How members read in the request.</param>
        /// <param name="probe">The test's view into the build; null in a run.</param>
        /// <param name="cancellationToken">The run's cancellation.</param>
        private CubeBuilder(
            CubeLayout layout,
            QueryRowSet leaf,
            IReadOnlyList<QueryRowSet> members,
            CompiledMeasures measures,
            MeasureEvaluator evaluator,
            CubeLimits limits,
            CubeCulture culture,
            CubeProbe? probe,
            CancellationToken cancellationToken)
        {
            _layout = layout;
            _leaf = leaf;
            _members = members;
            _measures = measures;
            _evaluator = evaluator;
            _limits = limits;
            _culture = culture;
            _captions = new CubeColumn.TextOrder(culture.Culture.CompareInfo);
            _cancellationToken = cancellationToken;
            _checkMask = (probe?.CheckEvery ?? CheckEvery) - 1;
            _probe = probe;
        }

        /// <summary>Builds a pivot's cube.</summary>
        /// <param name="layout">The pivot's layout among the rows' columns.</param>
        /// <param name="leaf">The leaf rows, each a combination of keys that survived the pivot's having, with its partials.</param>
        /// <param name="members">The member statements' rows, one per tree dimension in the layout's order.</param>
        /// <param name="measures">The pivot's measures, whose partials sit among the leaf rows' columns.</param>
        /// <param name="evaluator">The run's evaluator of the measures.</param>
        /// <param name="limits">The caps.</param>
        /// <param name="culture">How members read in the request.</param>
        /// <param name="cancellationToken">Cancels the build; observed every 4,096 rows or cells, in every phase.</param>
        /// <returns>The cube.</returns>
        /// <exception cref="LimitExceededException">An axis has more members, or the cube more cells or cells times partials, than its cap.</exception>
        /// <exception cref="CubeMeasureFailedException">
        ///     A measure divided by zero or overflowed in a cell, or a cell's partials overflowed
        ///     loading or folding; the first such cell in member order.
        /// </exception>
        /// <exception cref="OperationCanceledException">The build was cancelled.</exception>
        public static ReportCube Build(
            CubeLayout layout,
            QueryRowSet leaf,
            IReadOnlyList<QueryRowSet> members,
            CompiledMeasures measures,
            MeasureEvaluator evaluator,
            CubeLimits limits,
            CubeCulture culture,
            CancellationToken cancellationToken)
        {
            return Build(layout, leaf, members, measures, evaluator, limits, culture, probe: null, cancellationToken);
        }

        /// <summary>Builds a pivot's cube under a test's view into the build.</summary>
        /// <param name="layout">The pivot's layout among the rows' columns.</param>
        /// <param name="leaf">The leaf rows, each a combination of keys that survived the pivot's having, with its partials.</param>
        /// <param name="members">The member statements' rows, one per tree dimension in the layout's order.</param>
        /// <param name="measures">The pivot's measures, whose partials sit among the leaf rows' columns.</param>
        /// <param name="evaluator">The run's evaluator of the measures.</param>
        /// <param name="limits">The caps.</param>
        /// <param name="culture">How members read in the request.</param>
        /// <param name="probe">The test's view into the build; null for none.</param>
        /// <param name="cancellationToken">Cancels the build; observed at the probe's interval, else every 4,096 rows or cells, in every phase.</param>
        /// <returns>The cube.</returns>
        /// <exception cref="LimitExceededException">An axis has more members, or the cube more cells or cells times partials, than its cap.</exception>
        /// <exception cref="CubeMeasureFailedException">
        ///     A measure divided by zero or overflowed in a cell, or a cell's partials overflowed
        ///     loading or folding; the first such cell in member order.
        /// </exception>
        /// <exception cref="OperationCanceledException">The build was cancelled.</exception>
        /// <exception cref="ArgumentException">The probe's interval is not a positive power of two.</exception>
        public static ReportCube Build(
            CubeLayout layout,
            QueryRowSet leaf,
            IReadOnlyList<QueryRowSet> members,
            CompiledMeasures measures,
            MeasureEvaluator evaluator,
            CubeLimits limits,
            CubeCulture culture,
            CubeProbe? probe,
            CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(layout);
            ArgumentNullException.ThrowIfNull(leaf);
            ArgumentNullException.ThrowIfNull(members);
            ArgumentNullException.ThrowIfNull(measures);
            ArgumentNullException.ThrowIfNull(evaluator);
            ArgumentNullException.ThrowIfNull(limits);
            ArgumentNullException.ThrowIfNull(culture);
            return probe is not null && (probe.CheckEvery <= 0 || (probe.CheckEvery & (probe.CheckEvery - 1)) != 0)
                ? throw new ArgumentException($"A cube probe looks at the cancellation token every {probe.CheckEvery} rows or cells; a positive power of two is needed.", nameof(probe))
                : new CubeBuilder(layout, leaf, members, measures, evaluator, limits, culture, probe, cancellationToken).Run();
        }

        /// <summary>Runs the build.</summary>
        /// <returns>The cube.</returns>
        private ReportCube Run()
        {
            // --- The partials sit among the leaf rows' columns ---
            if (_measures.Partials.Any(partial => partial.Ordinal >= _leaf.Columns.Count))
            {
                throw new InvalidOperationException($"The pivot's leaf rows have {_leaf.Columns.Count} columns, too few for its measures' partials.");
            }

            // --- The dimensions, the leaf rows in canonical order, and each row's member of each dimension ---
            Enter(CubePhase.Members);
            Dimension[] rows = [.. _layout.Rows.Select(Open)];
            Dimension[] columns = [.. _layout.Columns.Select(Open)];
            _order = Canonical([.. rows, .. columns]);
            foreach (Dimension dimension in (ReadOnlySpan<Dimension>)[.. rows, .. columns])
            {
                Classify(dimension);
            }

            // --- Each axis: its member tree, its members' JSON, then sorted and numbered ---
            Axis rowAxis = Build(rows, _layout.RowTotals, _limits.RowMembers);
            Axis columnAxis = Build(columns, _layout.ColumnTotals, _limits.ColumnMembers);
            foreach (Axis axis in (ReadOnlySpan<Axis>)[rowAxis, columnAxis])
            {
                Describe(axis);
                Sort(axis);
                Number(axis);
            }

            // --- The cells: loaded, folded and evaluated ---
            IReadOnlyList<CubeCell> cells = Cells(rowAxis, columnAxis);
            return new ReportCube(Levels(rowAxis), Levels(columnAxis), Emit(rowAxis), Emit(columnAxis), cells);
        }

        /// <summary>Looks at the cancellation token every 4,096 rows or cells.</summary>
        private void Tick()
        {
            if ((++_ticks & _checkMask) == 0)
            {
                _cancellationToken.ThrowIfCancellationRequested();
            }
        }

        /// <summary>Marks the start of a phase for a test's probe.</summary>
        /// <param name="phase">The phase.</param>
        private void Enter(CubePhase phase)
        {
            _probe?.Entering(phase);
        }

        // ---------------------------------------------------------------------------------------
        // Dimensions
        // ---------------------------------------------------------------------------------------

        /// <summary>Reads a dimension's columns, and a tree dimension's tree.</summary>
        /// <param name="layout">The dimension's layout.</param>
        /// <param name="position">Its position on its axis.</param>
        /// <returns>The dimension.</returns>
        private Dimension Open(CubeDimension layout, int position)
        {
            CultureInfo culture = _culture.Culture;
            CubeColumn[] keys = [.. layout.Keys.Select(ordinal => CubeColumn.Of(_leaf, ordinal, culture))];
            if (keys.Length is 0 or > 3 || (layout.Tree is not null && keys.Length != 1))
            {
                throw new InvalidOperationException($"A pivot dimension groups by {keys.Length} columns.");
            }

            // A tree's display row and attributes are its member rows'; a flat dimension's are the leaf rows'.
            TreeIndex? tree = layout.Tree is CubeTree statement ? Tree(statement) : null;
            QueryRowSet source = tree?.Rows ?? _leaf;
            return new Dimension(
                position,
                layout,
                keys,
                layout.Display is CubeDisplay display ? Display(display, source) : null,
                [.. layout.Attributes.Select(attribute => attribute.Display is CubeDisplay shown
                    ? new AttributeColumns(Value: null, Display(shown, source))
                    : new AttributeColumns(CubeColumn.Of(source, attribute.Ordinal ?? throw new InvalidOperationException("A pivot attribute has neither a value nor a display row."), culture), Display: null))],
                tree);
        }

        /// <summary>Reads a display row's columns.</summary>
        /// <param name="display">The display row's layout.</param>
        /// <param name="rows">The rows it is read from.</param>
        /// <returns>The display row's columns.</returns>
        private DisplayColumns Display(CubeDisplay display, QueryRowSet rows)
        {
            return display.Columns.Count != display.Ordinals.Count || display.Columns.Count == 0
                ? throw new InvalidOperationException($"A pivot display row names {display.Columns.Count} columns over {display.Ordinals.Count} ordinals.")
                : new DisplayColumns(
                    display.Entity,
                    [.. display.Columns.Select(static name => JsonNamingPolicy.CamelCase.ConvertName(name))],
                    [.. display.Ordinals.Select(ordinal => CubeColumn.Of(rows, ordinal, _culture.Culture))]);
        }

        // Spec 0033 §8.6 step 1: a tree's parent map, from its member statement. A parent the
        // statement did not read makes its child a root; a cycle, which the platform's trees never
        // hold, is cut where a walk in id order first meets it, so the walks always end.
        /// <summary>Reads a tree dimension's member rows into its parent map.</summary>
        /// <param name="statement">The tree's member statement.</param>
        /// <returns>The tree.</returns>
        private TreeIndex Tree(CubeTree statement)
        {
            QueryRowSet rows = statement.Statement < _members.Count
                ? _members[statement.Statement]
                : throw new InvalidOperationException($"The pivot reads member statement {statement.Statement} of {_members.Count}.");
            var id = CubeColumn.Of(rows, statement.Id, _culture.Culture);
            var parentId = CubeColumn.Of(rows, statement.Parent, _culture.Culture);
            int count = rows.RowCount;

            // --- Each node by its id; the first row of an id is its node ---
            List<int> nodeOfClass = [];
            for (int row = 0; row < count; row++)
            {
                Tick();
                if (id.Classify(row) == nodeOfClass.Count)
                {
                    nodeOfClass.Add(row);
                }
            }

            int[] parent = new int[count];
            for (int row = 0; row < count; row++)
            {
                int found = id.Find(parentId, row);
                parent[row] = found < 0 ? -1 : nodeOfClass[found];
            }

            // --- Each node's rank in id order, which settles ties and the walks' order ---
            int[] byId = [.. Enumerable.Range(0, count)];
            Array.Sort(byId, (x, y) => id.CompareExact(x, y) is int order and not 0 ? order : x.CompareTo(y));
            int[] rank = new int[count];
            for (int index = 0; index < count; index++)
            {
                rank[byId[index]] = index;
            }

            // --- Each node's level, 1 at a root; a cycle cut at the walk's last node ---
            int[] level = new int[count];
            int[] walked = new int[count];
            List<int> path = [];
            for (int index = 0; index < count; index++)
            {
                path.Clear();
                int node = byId[index];
                while (node >= 0 && level[node] == 0 && walked[node] != index + 1)
                {
                    walked[node] = index + 1;
                    path.Add(node);
                    node = parent[node];
                }

                int top = 0;
                if (node >= 0 && level[node] == 0)
                {
                    parent[path[^1]] = -1;
                }
                else if (node >= 0)
                {
                    top = level[node];
                }

                for (int step = path.Count - 1; step >= 0; step--)
                {
                    level[path[step]] = top + (path.Count - step);
                }
            }

            return new TreeIndex(rows, id, nodeOfClass, parent, level, rank);
        }

        /// <summary>The leaf rows in canonical order: by every dimension's exact keys, rows first.</summary>
        /// <param name="dimensions">The dimensions, row dimensions first.</param>
        /// <returns>The leaf row at each position.</returns>
        private int[] Canonical(IReadOnlyList<Dimension> dimensions)
        {
            // Two leaf rows never share every exact key, since SQL grouped by them; the row's own
            // position only makes the comparison total.
            CubeColumn[] keys = [.. dimensions.SelectMany(static dimension => dimension.Keys)];
            int[] order = [.. Enumerable.Range(0, _leaf.RowCount)];
            Array.Sort(order, (x, y) =>
            {
                foreach (CubeColumn key in keys)
                {
                    int compared = key.CompareExact(x, y);
                    if (compared != 0)
                    {
                        return compared;
                    }
                }

                return x.CompareTo(y);
            });
            return order;
        }

        // Spec 0033 §8.6 step 2: each leaf row's member of a dimension, as a class: a flat
        // dimension's values as SQL groups them, all keys null meaning (None); a tree's node.
        /// <summary>Classifies each leaf row's key of a dimension, in canonical order.</summary>
        /// <param name="dimension">The dimension.</param>
        private void Classify(Dimension dimension)
        {
            int count = _order.Length;
            int[] classes = new int[count];
            Dictionary<(int, int, int), int> tuples = [];
            for (int position = 0; position < count; position++)
            {
                Tick();
                int row = _order[position];
                if (dimension.Tree is TreeIndex tree)
                {
                    // A node the member statement did not read stands as a root of its own.
                    CubeColumn key = dimension.Keys[0];
                    int found = key.IsNull(row) ? -1 : tree.Id.Find(key, row);
                    classes[position] = key.IsNull(row) ? -1 : found >= 0 ? tree.NodeOfClass[found] : tree.Unread(key.Classify(row), position);
                }
                else if (dimension.Keys.Length == 1)
                {
                    classes[position] = dimension.Keys[0].Classify(row);
                }
                else
                {
                    // A text's twins, together; null in every slot is (None).
                    int Twin(int index)
                    {
                        return index < dimension.Keys.Length ? dimension.Keys[index].Classify(row) : -1;
                    }

                    (int, int, int) tuple = (Twin(0), Twin(1), Twin(2));
                    classes[position] = tuple == (-1, -1, -1) ? -1 : tuples.TryGetValue(tuple, out int known) ? known : tuples[tuple] = tuples.Count;
                }
            }

            dimension.Classes = classes;
        }

        // ---------------------------------------------------------------------------------------
        // Axes
        // ---------------------------------------------------------------------------------------

        // Spec 0033 §8.6 steps 1-2 and §9.3: an axis's members, dimension by dimension. Each leaf row
        // finds or adds its member of the next dimension under its deepest member of the previous one;
        // a tree inserts the node with its ancestors. Once every row has its node, a node with leaf
        // rows of its own and something below it gets its phantom child, which is then those rows'
        // deepest member. Members appear only for surviving rows, so the totals are visual.
        /// <summary>Builds an axis's member tree.</summary>
        /// <param name="dimensions">The axis's dimensions, outermost first.</param>
        /// <param name="totals">Whether the axis has its total.</param>
        /// <param name="cap">The most members, the total aside.</param>
        /// <returns>The axis.</returns>
        /// <exception cref="LimitExceededException">The axis has more members than its cap.</exception>
        private Axis Build(Dimension[] dimensions, bool totals, int cap)
        {
            Axis axis = new(dimensions, totals || dimensions.Length == 0, cap, _order.Length);
            int count = _order.Length;
            foreach (Dimension dimension in dimensions)
            {
                // --- Each row's member of this dimension, under its deepest member of the previous ---
                Dictionary<(int Anchor, int Key), int> index = [];
                int[] own = new int[count];
                for (int position = 0; position < count; position++)
                {
                    Tick();
                    int anchor = axis.Deepest[position];
                    int key = dimension.Classes[position];
                    own[position] = dimension.Tree is TreeIndex tree && key >= 0
                        ? Node(axis, index, anchor, key, dimension, tree, position)
                        : Child(axis, index, anchor, key, dimension, position);
                }

                // --- Each row's deepest member: a node with something below it holds its own rows in its phantom ---
                for (int position = 0; position < count; position++)
                {
                    int member = own[position];
                    axis.Deepest[position] = dimension.Tree is not null && axis.Members[member] is { Kind: CubeMemberKind.Member, Children.Count: > 0 }
                        ? Phantom(axis, member, position)
                        : member;
                }
            }

            return axis;
        }

        /// <summary>Finds or adds a flat dimension's member, or any dimension's (None), under an anchor.</summary>
        /// <param name="axis">The axis.</param>
        /// <param name="index">The dimension's members by anchor and key.</param>
        /// <param name="anchor">The member it hangs under.</param>
        /// <param name="key">Its class; -1 for (None).</param>
        /// <param name="dimension">The dimension.</param>
        /// <param name="position">The canonical position of the leaf row that reaches it.</param>
        /// <returns>The member.</returns>
        private static int Child(Axis axis, Dictionary<(int Anchor, int Key), int> index, int anchor, int key, Dimension dimension, int position)
        {
            if (!index.TryGetValue((anchor, key), out int member))
            {
                // (None) of a tree sits at its first level; a flat dimension has none but 0.
                CubeMemberKind kind = key < 0 ? CubeMemberKind.None : CubeMemberKind.Member;
                member = axis.Add(new Member(anchor, kind, dimension.Position, dimension.Tree is null ? 0 : 1, key, position));
                index[(anchor, key)] = member;
            }

            return member;
        }

        /// <summary>Finds or adds a tree node's member under an anchor, with each ancestor not yet there.</summary>
        /// <param name="axis">The axis.</param>
        /// <param name="index">The dimension's members by anchor and node.</param>
        /// <param name="anchor">The member the tree hangs under.</param>
        /// <param name="node">The node.</param>
        /// <param name="dimension">The dimension.</param>
        /// <param name="tree">The dimension's tree.</param>
        /// <param name="position">The canonical position of the leaf row that reaches it.</param>
        /// <returns>The node's member.</returns>
        private static int Node(Axis axis, Dictionary<(int Anchor, int Key), int> index, int anchor, int node, Dimension dimension, TreeIndex tree, int position)
        {
            if (index.TryGetValue((anchor, node), out int found))
            {
                return found;
            }

            // --- The chain up to the first ancestor already there, or the root ---
            List<int> chain = axis.Chain;
            chain.Clear();
            int current = node;
            while (current >= 0 && !index.ContainsKey((anchor, current)))
            {
                chain.Add(current);
                current = tree.ParentOf(current);
            }

            // --- Added top-down ---
            int parent = current >= 0 ? index[(anchor, current)] : anchor;
            for (int step = chain.Count - 1; step >= 0; step--)
            {
                int added = chain[step];
                parent = axis.Add(new Member(parent, CubeMemberKind.Member, dimension.Position, tree.LevelOf(added), added, position));
                index[(anchor, added)] = parent;
            }

            return parent;
        }

        /// <summary>A node's phantom child, added on first need.</summary>
        /// <param name="axis">The axis.</param>
        /// <param name="member">The node's member.</param>
        /// <param name="position">The canonical position of the leaf row that needs it.</param>
        /// <returns>The phantom.</returns>
        private static int Phantom(Axis axis, int member, int position)
        {
            Member node = axis.Members[member];
            if (node.Phantom < 0)
            {
                node.Phantom = axis.Add(new Member(member, CubeMemberKind.Phantom, node.Dimension, node.Level + 1, node.Node, position));
            }

            return node.Phantom;
        }

        // Spec 0033 §9.3: siblings sort by their dimension's order: values by value, navigations and
        // text by caption in the request's culture with digits compared as numbers, as the client's
        // collator sorts them. A phantom comes first and (None) last whatever the direction; a tie
        // falls to the exact keys, so the order is total.
        /// <summary>Sorts every member's children.</summary>
        /// <param name="axis">The axis.</param>
        private void Sort(Axis axis)
        {
            foreach (Member member in axis.Members)
            {
                if (member.Children is { Count: > 1 } children)
                {
                    children.Sort((x, y) => Compare(axis, axis.Members[x], axis.Members[y]));
                }
            }
        }

        /// <summary>Compares two siblings.</summary>
        /// <param name="axis">The axis.</param>
        /// <param name="x">One sibling.</param>
        /// <param name="y">The other.</param>
        /// <returns>Negative when the first shows first.</returns>
        private int Compare(Axis axis, Member x, Member y)
        {
            static int Rank(CubeMemberKind kind)
            {
                return kind switch
                {
                    CubeMemberKind.Phantom => 0,
                    CubeMemberKind.Member => 1,
                    CubeMemberKind.None or CubeMemberKind.Total => 2,
                    _ => 2,
                };
            }

            int ranked = Rank(x.Kind).CompareTo(Rank(y.Kind));
            if (ranked != 0 || x.Kind != CubeMemberKind.Member)
            {
                return ranked != 0 ? ranked : x.Row.CompareTo(y.Row);
            }

            // --- By caption or by value, then by the exact keys ---
            Dimension dimension = axis.Dimensions[x.Dimension];
            int order = dimension.Layout.Kind is ReportTermKind.Navigation or ReportTermKind.Text
                ? _captions.Compare(Caption(axis, x) ?? string.Empty, Caption(axis, y) ?? string.Empty)
                : dimension.Keys[0].CompareValues(_order[x.Row], _order[y.Row]);
            if (order == 0)
            {
                order = dimension.Tree is TreeIndex tree ? tree.RankOf(x.Node).CompareTo(tree.RankOf(y.Node)) : Exact(dimension, x.Row, y.Row);
            }

            return dimension.Layout.Descending ? -order : order;
        }

        /// <summary>Compares two leaf rows' exact keys of a flat dimension, then their canonical positions.</summary>
        /// <param name="dimension">The dimension.</param>
        /// <param name="x">One canonical position.</param>
        /// <param name="y">The other.</param>
        /// <returns>Negative when the first comes first.</returns>
        private int Exact(Dimension dimension, int x, int y)
        {
            foreach (CubeColumn key in dimension.Keys)
            {
                int compared = key.CompareExact(_order[x], _order[y]);
                if (compared != 0)
                {
                    return compared;
                }
            }

            return x.CompareTo(y);
        }

        // Spec 0033 §9.3: ids in pre-order after sorting; the total is 0 and the rest count from 1.
        /// <summary>Numbers an axis's members in pre-order, and sets their depths.</summary>
        /// <param name="axis">The axis.</param>
        private static void Number(Axis axis)
        {
            List<Member> ordered = [];
            Member root = axis.Members[0];
            if (axis.HasTotal)
            {
                root.Id = 0;
                ordered.Add(root);
            }

            // --- Depth first, children in their sorted order ---
            Stack<(int Member, int Depth)> pending = new();
            void Push(Member parent, int depth)
            {
                for (int index = (parent.Children?.Count ?? 0) - 1; index >= 0; index--)
                {
                    pending.Push((parent.Children![index], depth));
                }
            }

            Push(root, 1);
            while (pending.TryPop(out (int Member, int Depth) next))
            {
                Member member = axis.Members[next.Member];
                member.Id = ordered.Count + (axis.HasTotal ? 0 : 1);
                member.Depth = next.Depth;
                ordered.Add(member);
                Push(member, next.Depth + 1);
            }

            axis.Ordered = ordered;
        }

        /// <summary>An axis's levels present in the data, by dimension, then level.</summary>
        /// <param name="axis">The axis.</param>
        /// <returns>The levels.</returns>
        private static IReadOnlyList<CubeLevel> Levels(Axis axis)
        {
            return [.. axis.Ordered
                .Where(static member => member.Kind != CubeMemberKind.Total)
                .Select(static member => (member.Dimension, member.Level))
                .Distinct()
                .Order()
                .Select(static level => new CubeLevel(level.Dimension, level.Level))];
        }

        /// <summary>An axis's members as the result carries them, in id order.</summary>
        /// <param name="axis">The axis.</param>
        /// <returns>The members.</returns>
        private static IReadOnlyList<CubeMember> Emit(Axis axis)
        {
            return [.. axis.Ordered.Select(member => new CubeMember(
                member.Id,
                member.Parent < 0 ? null : member.Parent == 0 ? (axis.HasTotal ? 0 : null) : axis.Members[member.Parent].Id,
                member.Depth,
                member.Kind,
                member.Dimension,
                member.Level,
                member.Key,
                member.Display,
                member.Attributes))];
        }

        // ---------------------------------------------------------------------------------------
        // Members' JSON and captions
        // ---------------------------------------------------------------------------------------

        // Spec 0033 §9.3: a member's key is its id or value, its display row a navigation's display
        // columns or a text's twins, keyed by their camel-cased names, and its attributes parallel
        // to its dimension's; a phantom repeats its node's. Every member's JSON is written into one
        // document, parsed once.
        /// <summary>Writes an axis's members' keys, display rows and attributes.</summary>
        /// <param name="axis">The axis.</param>
        private void Describe(Axis axis)
        {
            ArrayBufferWriter<byte> buffer = new();
            using (Utf8JsonWriter writer = new(buffer, new JsonWriterOptions { Encoder = TellmaJson.Options.Encoder }))
            {
                writer.WriteStartArray();
                foreach (Member member in axis.Members)
                {
                    writer.WriteStartArray();
                    if (member.Kind is CubeMemberKind.Member or CubeMemberKind.Phantom)
                    {
                        Describe(writer, axis.Dimensions[member.Dimension], member);
                    }
                    else
                    {
                        writer.WriteNullValue();
                        writer.WriteNullValue();
                        writer.WriteNullValue();
                    }

                    writer.WriteEndArray();
                }

                writer.WriteEndArray();
            }

            // --- Parsed once; each member's three parts read from its entry ---
            Utf8JsonReader reader = new(buffer.WrittenSpan);
            _ = reader.Read();
            int index = 0;
            foreach (JsonElement entry in JsonElement.ParseValue(ref reader).EnumerateArray())
            {
                Member member = axis.Members[index++];
                JsonElement[] parts = [.. entry.EnumerateArray()];
                member.Key = Present(parts[0]);
                member.Display = Present(parts[1]);
                member.Attributes = parts[2].ValueKind == JsonValueKind.Array ? [.. parts[2].EnumerateArray().Select(Present)] : null;
            }
        }

        /// <summary>Writes one member's key, display row and attributes, each null when it has none.</summary>
        /// <param name="writer">The writer.</param>
        /// <param name="dimension">The member's dimension.</param>
        /// <param name="member">The member, or a phantom, which repeats its node's.</param>
        private void Describe(Utf8JsonWriter writer, Dimension dimension, Member member)
        {
            // --- A node the member statement did not read: its key alone, as its id ---
            if (dimension.Tree is TreeIndex tree && !tree.Read(member.Node))
            {
                int row = _order[tree.UnreadPosition(member.Node)];
                dimension.Keys[0].Write(writer, row);
                writer.WriteStartObject();
                writer.WritePropertyName(dimension.Display?.Names[0] ?? "id");
                dimension.Keys[0].Write(writer, row);
                writer.WriteEndObject();
                writer.WriteNullValue();
                return;
            }

            // --- The key: a node's id, a text's first twin with a value, else the key's value ---
            int source = dimension.Tree is null ? _order[member.Row] : member.Node;
            if (dimension.Tree is TreeIndex read)
            {
                read.Id.Write(writer, source);
            }
            else if (dimension.Layout.Kind == ReportTermKind.Text)
            {
                (dimension.Keys.FirstOrDefault(key => !key.IsNull(source)) ?? dimension.Keys[0]).Write(writer, source);
            }
            else
            {
                dimension.Keys[0].Write(writer, source);
            }

            // --- The display row ---
            if (dimension.Display is DisplayColumns display)
            {
                Write(writer, display, source);
            }
            else
            {
                writer.WriteNullValue();
            }

            // --- The attributes, parallel to the dimension's ---
            if (dimension.Attributes.Count == 0)
            {
                writer.WriteNullValue();
                return;
            }

            writer.WriteStartArray();
            foreach (AttributeColumns attribute in dimension.Attributes)
            {
                if (attribute.Display is DisplayColumns shown)
                {
                    Write(writer, shown, source);
                }
                else
                {
                    attribute.Value!.Write(writer, source);
                }
            }

            writer.WriteEndArray();
        }

        /// <summary>Writes a display row: each column with a value, by its camel-cased name.</summary>
        /// <param name="writer">The writer.</param>
        /// <param name="display">The display row's columns.</param>
        /// <param name="row">The row.</param>
        private static void Write(Utf8JsonWriter writer, DisplayColumns display, int row)
        {
            writer.WriteStartObject();
            for (int index = 0; index < display.Columns.Count; index++)
            {
                if (!display.Columns[index].IsNull(row))
                {
                    writer.WritePropertyName(display.Names[index]);
                    display.Columns[index].Write(writer, row);
                }
            }

            writer.WriteEndObject();
        }

        /// <summary>A JSON value, or null for a JSON null.</summary>
        /// <param name="value">The value.</param>
        /// <returns>The value; null for a JSON null.</returns>
        private static JsonElement? Present(JsonElement value)
        {
            return value.ValueKind == JsonValueKind.Null ? null : value;
        }

        // Spec 0033 §8.11: a navigation's or a text's caption is its display text in the request's
        // content slot; a phantom's is its node's; a value's is its key as the wire encodes it; null
        // stands only for (None).
        /// <summary>A member's caption, rendered once.</summary>
        /// <param name="axis">The axis.</param>
        /// <param name="member">The member.</param>
        /// <returns>The caption; null for (None) and the total.</returns>
        private string? Caption(Axis axis, Member member)
        {
            if (!member.Captioned)
            {
                member.Caption = member.Kind switch
                {
                    CubeMemberKind.Phantom => Caption(axis, axis.Members[member.Parent]),
                    CubeMemberKind.Member => Text(axis.Dimensions[member.Dimension], member),
                    CubeMemberKind.None or CubeMemberKind.Total => null,
                    _ => null,
                };
                member.Captioned = true;
            }

            return member.Caption;
        }

        /// <summary>A member's display text.</summary>
        /// <param name="dimension">Its dimension.</param>
        /// <param name="member">The member.</param>
        /// <returns>The text.</returns>
        private string Text(Dimension dimension, Member member)
        {
            // --- A navigation: its display name, by the same rule the client renders ---
            if (dimension.Layout.Kind == ReportTermKind.Navigation
                && dimension.Display is { Entity: string entity } display
                && (dimension.Tree is not TreeIndex tree || tree.Read(member.Node)))
            {
                int row = dimension.Tree is null ? _order[member.Row] : member.Node;
                return _culture.DisplayNames.Render(entity, [.. display.Columns.Select(column => column.Box(row))], _culture.Slot, _culture.Culture, _culture.Calendar);
            }

            // --- A text: the slot's twin, else the first slot's, else any with a value ---
            if (dimension.Layout.Kind == ReportTermKind.Text)
            {
                int source = _order[member.Row];
                string?[] twins = [.. dimension.Keys.Select(key => key.Box(source) as string)];
                int slot = _culture.Slot - 1;
                return slot < twins.Length && !string.IsNullOrEmpty(twins[slot]) ? twins[slot]!
                    : !string.IsNullOrEmpty(twins[0]) ? twins[0]!
                    : twins.FirstOrDefault(static twin => twin is not null) ?? string.Empty;
            }

            // --- Anything else: its key as the wire encodes it ---
            return member.Key is not JsonElement key ? string.Empty
                : key.ValueKind == JsonValueKind.String ? key.GetString()!
                : key.GetRawText();
        }

        /// <summary>
        ///     A member's captions as a failure names its cell: one per dimension of its axis,
        ///     outermost first, ending at the member itself; empty for the total.
        /// </summary>
        /// <param name="axis">The axis.</param>
        /// <param name="id">The member's id.</param>
        /// <returns>The captions.</returns>
        private List<string?> Captions(Axis axis, int id)
        {
            Member member = axis.ById(id);
            if (member.Kind == CubeMemberKind.Total)
            {
                return [];
            }

            // --- The member, then the deepest member it sits under on each outer dimension ---
            List<string?> captions = [Caption(axis, member)];
            int dimension = member.Dimension;
            for (int parent = member.Parent; parent > 0; parent = axis.Members[parent].Parent)
            {
                Member above = axis.Members[parent];
                if (above.Dimension != dimension)
                {
                    captions.Add(Caption(axis, above));
                    dimension = above.Dimension;
                }
            }

            captions.Reverse();
            return captions;
        }

        // ---------------------------------------------------------------------------------------
        // The build's state
        // ---------------------------------------------------------------------------------------

        /// <summary>One dimension, as the build reads it.</summary>
        /// <param name="Position">Its position on its axis.</param>
        /// <param name="Layout">Its layout.</param>
        /// <param name="Keys">The leaf rows' key columns.</param>
        /// <param name="Display">Its display row's columns; null for a value or an expression.</param>
        /// <param name="Attributes">Its attributes' columns.</param>
        /// <param name="Tree">Its tree; null for a flat dimension.</param>
        private sealed record Dimension(
            int Position,
            CubeDimension Layout,
            CubeColumn[] Keys,
            DisplayColumns? Display,
            IReadOnlyList<AttributeColumns> Attributes,
            TreeIndex? Tree)
        {
            /// <summary>Each canonical position's member: a flat dimension's class or a tree's node; -1 for (None).</summary>
            public int[] Classes { get; set; } = [];
        }

        /// <summary>A display row's columns.</summary>
        /// <param name="Entity">A navigation's target, which renders its display name; null for a text, or a target with no metadata.</param>
        /// <param name="Names">The columns' camel-cased names, the display row's keys.</param>
        /// <param name="Columns">The columns.</param>
        private sealed record DisplayColumns(string? Entity, IReadOnlyList<string> Names, IReadOnlyList<CubeColumn> Columns);

        /// <summary>An attribute's columns: one value, or a display row.</summary>
        /// <param name="Value">A value's or an expression's column; null for a display row.</param>
        /// <param name="Display">A navigation's or a text's display row; null for a value.</param>
        private sealed record AttributeColumns(CubeColumn? Value, DisplayColumns? Display);

        /// <summary>A tree's parent map, with the nodes the leaf rows name that its member statement did not read.</summary>
        /// <param name="Rows">The member rows.</param>
        /// <param name="Id">The nodes' key column.</param>
        /// <param name="NodeOfClass">Each key class's node: its member row.</param>
        /// <param name="Parent">Each read node's parent; -1 at a root.</param>
        /// <param name="Level">Each read node's level, 1 at a root.</param>
        /// <param name="Rank">Each read node's rank in key order.</param>
        private sealed record TreeIndex(QueryRowSet Rows, CubeColumn Id, IReadOnlyList<int> NodeOfClass, int[] Parent, int[] Level, int[] Rank)
        {
            /// <summary>The unread nodes, by the leaf key's class.</summary>
            private readonly Dictionary<int, int> _unread = [];

            /// <summary>Each unread node's first canonical position.</summary>
            private readonly List<int> _positions = [];

            /// <summary>Whether a node was read by the member statement.</summary>
            /// <param name="node">The node.</param>
            /// <returns>True when it was.</returns>
            public bool Read(int node)
            {
                return node < Rows.RowCount;
            }

            /// <summary>The node of a key the member statement did not read: a root, numbered after the read nodes.</summary>
            /// <param name="key">The leaf key's class.</param>
            /// <param name="position">The canonical position that names it.</param>
            /// <returns>The node.</returns>
            public int Unread(int key, int position)
            {
                if (!_unread.TryGetValue(key, out int node))
                {
                    node = Rows.RowCount + _positions.Count;
                    _unread[key] = node;
                    _positions.Add(position);
                }

                return node;
            }

            /// <summary>The first canonical position of an unread node.</summary>
            /// <param name="node">The node.</param>
            /// <returns>The position.</returns>
            public int UnreadPosition(int node)
            {
                return _positions[node - Rows.RowCount];
            }

            /// <summary>A node's parent.</summary>
            /// <param name="node">The node.</param>
            /// <returns>The parent; -1 at a root, and for an unread node.</returns>
            public int ParentOf(int node)
            {
                return Read(node) ? Parent[node] : -1;
            }

            /// <summary>A node's level.</summary>
            /// <param name="node">The node.</param>
            /// <returns>The level, 1 at a root.</returns>
            public int LevelOf(int node)
            {
                return Read(node) ? Level[node] : 1;
            }

            /// <summary>A node's rank among the tree's nodes, the unread ones last.</summary>
            /// <param name="node">The node.</param>
            /// <returns>The rank.</returns>
            public int RankOf(int node)
            {
                return Read(node) ? Rank[node] : node;
            }
        }

        /// <summary>One axis's member tree under construction.</summary>
        /// <param name="dimensions">The axis's dimensions, outermost first.</param>
        /// <param name="hasTotal">Whether the axis has its total.</param>
        /// <param name="cap">The most members, the total aside.</param>
        /// <param name="rows">The leaf rows.</param>
        private sealed class Axis(Dimension[] dimensions, bool hasTotal, int cap, int rows)
        {
            /// <summary>The axis's dimensions.</summary>
            public Dimension[] Dimensions { get; } = dimensions;

            /// <summary>Whether the axis has its total.</summary>
            public bool HasTotal { get; } = hasTotal;

            /// <summary>The members in the order they were added; the first is the total, or the root of an axis without one.</summary>
            public List<Member> Members { get; } = [new Member(-1, CubeMemberKind.Total, 0, 0, -1, -1)];

            /// <summary>Each canonical position's deepest member so far.</summary>
            public int[] Deepest { get; } = new int[rows];

            /// <summary>The chain a tree insertion walks, reused.</summary>
            public List<int> Chain { get; } = [];

            /// <summary>The members in id order, the total first when the axis has one; set when numbered.</summary>
            public List<Member> Ordered { get; set; } = [];

            /// <summary>Adds a member under its parent.</summary>
            /// <param name="member">The member.</param>
            /// <returns>Its position.</returns>
            /// <exception cref="LimitExceededException">The axis passes its cap.</exception>
            public int Add(Member member)
            {
                // The total is never counted against the cap.
                if (Members.Count > cap)
                {
                    throw new LimitExceededException(ReportLimitNames.TooManyCells, Members.Count, cap);
                }

                Members.Add(member);
                (Members[member.Parent].Children ??= []).Add(Members.Count - 1);
                return Members.Count - 1;
            }

            /// <summary>The member of an id.</summary>
            /// <param name="id">The id.</param>
            /// <returns>The member.</returns>
            public Member ById(int id)
            {
                return Ordered[id - (HasTotal ? 0 : 1)];
            }
        }

        /// <summary>One member of an axis under construction.</summary>
        /// <param name="parent">The position of the member it hangs under; -1 for the axis's root.</param>
        /// <param name="kind">What it stands for.</param>
        /// <param name="dimension">Its dimension's position on the axis.</param>
        /// <param name="level">Its level in its dimension.</param>
        /// <param name="node">A flat member's class, or a tree member's node; -1 for (None) and the root.</param>
        /// <param name="row">The canonical position of the first leaf row that reached it.</param>
        private sealed class Member(int parent, CubeMemberKind kind, int dimension, int level, int node, int row)
        {
            /// <summary>The position of the member it hangs under; -1 for the axis's root.</summary>
            public int Parent { get; } = parent;

            /// <summary>What it stands for.</summary>
            public CubeMemberKind Kind { get; } = kind;

            /// <summary>Its dimension's position on the axis.</summary>
            public int Dimension { get; } = dimension;

            /// <summary>Its level in its dimension.</summary>
            public int Level { get; } = level;

            /// <summary>A flat member's class, or a tree member's node.</summary>
            public int Node { get; } = node;

            /// <summary>The canonical position of the first leaf row that reached it: a flat member's representative row.</summary>
            public int Row { get; } = row;

            /// <summary>Its children's positions; null for none.</summary>
            public List<int>? Children { get; set; }

            /// <summary>A node's phantom child; -1 for none.</summary>
            public int Phantom { get; set; } = -1;

            /// <summary>Its id, once numbered.</summary>
            public int Id { get; set; } = -1;

            /// <summary>Its depth, once numbered.</summary>
            public int Depth { get; set; }

            /// <summary>Its key as the result carries it.</summary>
            public JsonElement? Key { get; set; }

            /// <summary>Its display row as the result carries it.</summary>
            public JsonElement? Display { get; set; }

            /// <summary>Its attributes as the result carries them.</summary>
            public IReadOnlyList<JsonElement?>? Attributes { get; set; }

            /// <summary>Its caption, once rendered.</summary>
            public string? Caption { get; set; }

            /// <summary>Whether its caption is rendered.</summary>
            public bool Captioned { get; set; }
        }
    }
}
