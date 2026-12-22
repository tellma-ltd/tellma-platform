// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using System.Text;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Blobs;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Crud.Query;
using Tellma.Core.Data.Queries;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    /// <summary>One document's planning.</summary>
    internal sealed partial class ReportCompiler
    {
        /// <summary>One document's planning: its terms' items, its ordering, its measures and its identity.</summary>
        /// <param name="compiler">The compiler, whose collaborators planning reads.</param>
        /// <param name="map">The tenant's query schema with its metadata.</param>
        /// <param name="request">What the plan is made from.</param>
        private sealed class Planner(ReportCompiler compiler, QueryexSchemaMap map, ReportPlanRequest request)
        {
            /// <summary>The problems found so far.</summary>
            private readonly List<ReportProblem> _problems = [];

            /// <summary>The planned terms, in result order.</summary>
            private readonly List<ReportPlannedTerm> _terms = [];

            /// <summary>
            ///     The items of the attributes a tree's members carry: no clause of the statement selects
            ///     them, but what they reference is the document's, so discovery reads them beside the select.
            /// </summary>
            private readonly List<(string Text, ReportSegmentSource Source, string Pointer, int Extent)> _unselected = [];

            /// <summary>The root's descriptor, once found.</summary>
            private EntityDescriptor _root = null!;

            /// <summary>The select list being composed.</summary>
            private Clause _select = null!;

            /// <summary>The ordering being composed.</summary>
            private Clause _orderBy = null!;

            /// <summary>The measures being composed.</summary>
            private Clause _measures = null!;

            /// <summary>The document's group-level predicate; null for none.</summary>
            private string? _having;

            /// <summary>The group-level predicate's pointer.</summary>
            private string _havingPointer = string.Empty;

            /// <summary>The report's top; null for none.</summary>
            private int? _top;

            /// <summary>Whether a summary shows totals.</summary>
            private bool _totals;

            /// <summary>A list's row identity.</summary>
            private ReportPlanIdentity? _identity;

            /// <summary>Whether the ordering reads a text or a name in one of several languages: the reader's.</summary>
            private bool _readersOrder;

            /// <summary>A pivot's layout among its rows' columns, once laid out.</summary>
            private CubeLayout? _cube;

            /// <summary>A pivot's member statements, one per tree dimension.</summary>
            private readonly List<ReportMemberPlan> _members = [];

            /// <summary>Whether the statement groups.</summary>
            private bool Aggregate => request.Kind != ReportKind.List;

            /// <summary>Plans the document.</summary>
            /// <returns>The plan and the problems found.</returns>
            public ReportPlanning Run()
            {
                // --- The root: a stack that serves queries, or a child query surface ---
                bool queryable = (compiler._stacks.Find(request.Root) is StackDescriptor stack && (stack.Operations & StackOperations.Query) != 0)
                    || compiler._stacks.FindChildQuery(request.Root) is not null;
                if (!queryable || map.Schema.FindEntity(request.Root) is not EntityDescriptor root)
                {
                    Add(ReportValidationCodes.UnknownRoot, string.Empty, ("root", request.Root));
                    return new ReportPlanning(null, _problems);
                }

                _root = root;

                // --- The kind's block ---
                ReportDocument document = request.Document;
                switch (request.Kind)
                {
                    case ReportKind.List when document.List is ReportList list:
                        PlanList(list);
                        break;
                    case ReportKind.Summary when document.Summary is ReportSummary summary:
                        PlanSummary(summary);
                        break;
                    case ReportKind.Pivot when document.Pivot is ReportPivot pivot:
                        PlanPivot(pivot);
                        break;
                    case ReportKind.Chart when document.Chart is ReportChart chart:
                        PlanChart(chart);
                        break;
                    case ReportKind.List or ReportKind.Summary or ReportKind.Pivot or ReportKind.Chart:
                        Add(ReportValidationCodes.KindMismatch, string.Empty, ("kind", request.Kind.ToString().ToLowerInvariant()));
                        return new ReportPlanning(null, _problems);
                    default:
                        throw new InvalidOperationException($"The report kind {request.Kind} has no block.");
                }

                // --- Nothing to select: no statement to plan ---
                if (_select.IsEmpty)
                {
                    return new ReportPlanning(null, _problems);
                }

                // --- What every clause refers to, read once across them all (spec 0010 §F.13), a tree's attributes beside the select ---
                string? filter = Text(document.Filter);
                ReportClause select = _select.Build()!;
                ReportClause discovered = select.With(_unselected);
                ReportClause? orderBy = _orderBy.Build();
                ReportClause? measures = _measures.Build();
                DiscoveryResult discovery = compiler._engine.DiscoverQuery(
                    new QueryDiscoverySpec
                    {
                        Select = discovered.Text,
                        Aggregate = Aggregate,
                        Filter = filter is null ? null : FilterTree.Leaf(filter, request.QueryexVersion),
                        Having = _having is null ? null : FilterTree.Leaf(_having, request.QueryexVersion),
                        OrderBy = orderBy?.Text,
                        Measures = measures?.Text,
                    },
                    new DiscoveryOptions { Schema = map.Schema, Root = _root, QueryexVersion = request.QueryexVersion, Limits = QueryexProfiles.ReportLimits });

                ReportsOptions options = compiler._options.Value;
                ReportPlanParts parts = new(
                    request.Kind,
                    _root,
                    request.QueryexVersion,
                    request.ContentSlot,
                    select,
                    discovered,
                    Aggregate,
                    filter,
                    _having,
                    _havingPointer,
                    orderBy,
                    measures,
                    _totals,
                    _top,
                    _terms,
                    _identity,
                    discovery,
                    ReadersOrder: _readersOrder,
                    options.DefaultTake,
                    options.MaxChartPoints + 1,
                    options.MaxPivotRows + 1,
                    Complete: _problems.Count == 0,
                    ReadInFull: true,
                    _cube,
                    _members);
                ReportPlan plan = new(parts);

                // --- A ceiling that stopped discovery leaves references no check or run would see: the document's problem, where the text crosses it ---
                ReportProblem[] unread = [.. discovery.Diagnostics.Where(static diagnostic => IsCeiling(diagnostic.Code)).Select(diagnostic => plan.Problem(diagnostic))];
                if (unread.Length > 0)
                {
                    _problems.AddRange(unread);
                    plan = new ReportPlan(parts with { Complete = false, ReadInFull = false });
                }

                return new ReportPlanning(plan, _problems);
            }

            /// <summary>A list: the identity columns first, then each column's items; its ordering, else the root's default.</summary>
            /// <param name="list">The block.</param>
            private void PlanList(ReportList list)
            {
                const string At = "/list";
                Open(At + "/columns", list.OrderBy is null ? At : At + "/orderBy", measures: At + "/columns");
                _identity = Identity();

                // --- The columns, each as a list selects it (§8.4) ---
                List<ReportPlannedTerm?> columns = [];
                for (int index = 0; index < (list.Columns?.Count ?? 0); index++)
                {
                    columns.Add(Plan(list.Columns![index], Child(At + "/columns", index), ReportTermRole.Column));
                }

                // --- The ordering as written; else, or when it orders by nothing, the root's default ---
                Orders(list.OrderBy, At + "/orderBy", columns);
                if (_orderBy.IsEmpty && compiler._surfaces.Root(request.Root) is QuerySurface surface)
                {
                    _ = _orderBy.Add(surface.DefaultOrderBy, ReportSegmentSource.Platform, At, 0);
                }

                _top = Top(list.Top);
            }

            /// <summary>A summary: each term a grouping key or a measure; its measures again when it shows totals; its ordering, else its first key.</summary>
            /// <param name="summary">The block.</param>
            private void PlanSummary(ReportSummary summary)
            {
                const string At = "/summary";
                Open(At + "/columns", summary.OrderBy is null ? At : At + "/orderBy", measures: At + "/columns");
                List<ReportPlannedTerm?> columns = [];
                for (int index = 0; index < (summary.Columns?.Count ?? 0); index++)
                {
                    columns.Add(Plan(summary.Columns![index], Child(At + "/columns", index), ReportTermRole.Group));
                }

                // --- Totals: the aggregating terms as the statement's measures, whose partials the totals row folds (§8.4) ---
                _totals = summary.Totals == true;
                if (_totals)
                {
                    foreach (ReportPlannedTerm term in columns.OfType<ReportPlannedTerm>().Where(static term => term.Aggregates))
                    {
                        _ = _measures.Add(term.Text, ReportSegmentSource.Written, term.Member, term.Text.Length);
                    }
                }

                // --- The ordering as written; else the first grouping key as its term orders, else the first measure, else the first term ---
                Orders(summary.OrderBy, At + "/orderBy", columns);
                ReportPlannedTerm[] planned = [.. columns.OfType<ReportPlannedTerm>()];
                if (_orderBy.IsEmpty
                    && (planned.FirstOrDefault(static term => term is { Aggregates: false, ReadsPath: true })
                        ?? planned.FirstOrDefault(static term => term.Aggregates)
                        ?? planned.FirstOrDefault()) is ReportPlannedTerm first)
                {
                    // A navigation by its name and a text by its twin in the reader's slot, as { term: 0 } and a chart order them.
                    Order(first, descending: false);
                }

                Having(summary.Having, At + "/having");
                _top = Top(summary.Top);
            }

            /// <summary>A chart: its dimensions' keys and labels, then its measure; ordered by the measure or the first dimension.</summary>
            /// <param name="chart">The block.</param>
            private void PlanChart(ReportChart chart)
            {
                const string At = "/chart";
                Open(At, At, measures: At);

                // --- The dimensions, flat whatever their tree, then the measure (§8.4, §9.2) ---
                List<ReportPlannedTerm> dimensions = [];
                for (int index = 0; index < (chart.Dimensions?.Count ?? 0); index++)
                {
                    if (Plan(chart.Dimensions![index], Child(At + "/dimensions", index), ReportTermRole.Dimension) is ReportPlannedTerm dimension)
                    {
                        dimensions.Add(dimension);
                    }
                }

                ReportPlannedTerm? measure = Plan(chart.Measure, At + "/measure", ReportTermRole.Measure);

                // --- Ordered by the measure when asked, else by the first dimension; a card has only its measure ---
                bool descending = chart.Order == ReportSortOrder.Desc;
                ReportPlannedTerm? by = chart.OrderBy == ReportChartOrderBy.Measure || dimensions.Count == 0 ? measure : dimensions[0];
                if (by is not null)
                {
                    Order(by, descending);
                }

                Having(chart.Having, At + "/having");
                _top = Top(chart.Top);
            }

            // Spec 0033 §8.5: a pivot reads its facts at leaf grain. Each dimension groups by one key, a
            // tree by the fact's own node; a flat navigation's labels and its attributes read as max()
            // beside its key, while a tree's come from its member statement; the measures go to the
            // statement's measures, never to its select; the rows are ordered by the first key.
            /// <summary>
            ///     A pivot's leaf statement: one key per dimension, row dimensions first, with a flat
            ///     navigation's labels and its attributes as aggregates; its measures as the statement's
            ///     measures; ordered by the first key. Then its layout, with a member statement per tree.
            /// </summary>
            /// <param name="pivot">The block.</param>
            private void PlanPivot(ReportPivot pivot)
            {
                const string At = "/pivot";
                Open(At, At, measures: At + "/measures");

                // --- The dimensions: rows, then columns; a tree's labels come from its member statement ---
                List<PivotDimension> dimensions = [];
                bool complete = true;
                foreach ((string axis, IReadOnlyList<ReportDimension>? written) in (ReadOnlySpan<(string, IReadOnlyList<ReportDimension>?)>)[("rows", pivot.Rows), ("columns", pivot.Columns)])
                {
                    for (int index = 0; index < (written?.Count ?? 0); index++)
                    {
                        string pointer = Child($"{At}/{axis}", index);
                        bool tree = written![index] is ReportDimension candidate && IsTree(candidate);
                        if (written[index] is ReportDimension dimension
                            && Plan(dimension, pointer, ReportTermRole.Dimension, labels: !tree) is ReportPlannedTerm planned)
                        {
                            dimensions.Add(new PivotDimension(planned, dimension, axis == "rows", tree));
                        }
                        else
                        {
                            complete = false;
                        }
                    }
                }

                // --- The attributes of a pivot's only row dimension, each an aggregate beside it unless its tree's members carry it ---
                List<ReportPlannedTerm?> attributes = [];
                if (pivot.Rows is [ReportDimension row] && row.Attributes is IReadOnlyList<ReportTerm> terms)
                {
                    bool tree = IsTree(row);
                    for (int index = 0; index < terms.Count; index++)
                    {
                        attributes.Add(Plan(terms[index], Child(At + "/rows/0/attributes", index), ReportTermRole.Attribute, labels: !tree));
                    }
                }

                // --- The measures, never selected: the engine appends their partials (spec 0010 §F.14) ---
                for (int index = 0; index < (pivot.Measures?.Count ?? 0); index++)
                {
                    _ = Plan(pivot.Measures![index], Child(At + "/measures", index), ReportTermRole.Measure);
                }

                // --- Ordered by the first key, the leaf rows' grain ---
                if (dimensions.Count > 0)
                {
                    OrderByKey(dimensions[0].Term);
                }

                Having(pivot.Having, At + "/having");

                // --- The layout the cube builder reads, with a member statement per tree; none while a term is at fault ---
                if (complete && attributes.TrueForAll(static attribute => attribute is not null))
                {
                    _cube = Layout(pivot, dimensions, [.. attributes.OfType<ReportPlannedTerm>()]);
                }
            }

            /// <summary>Lays a pivot's planned dimensions and attributes out for the cube builder, planning a member statement per tree.</summary>
            /// <param name="pivot">The block.</param>
            /// <param name="dimensions">The planned dimensions: rows, then columns.</param>
            /// <param name="attributes">The planned attributes of the only row dimension; empty for none.</param>
            /// <returns>The layout; null when an attribute of a tree is not under its dimension, which the document's rules refuse.</returns>
            private CubeLayout? Layout(ReportPivot pivot, List<PivotDimension> dimensions, IReadOnlyList<ReportPlannedTerm> attributes)
            {
                List<CubeDimension> rows = [];
                List<CubeDimension> columns = [];
                foreach (PivotDimension dimension in dimensions)
                {
                    // Only a pivot's only row dimension has attributes (§3.4 rule 6).
                    IReadOnlyList<ReportPlannedTerm> own = dimension.Row && pivot.Rows is [_] ? attributes : [];
                    CubeDimension? laid = dimension.Tree ? TreeDimension(dimension, own) : FlatDimension(dimension, own);
                    if (laid is null)
                    {
                        return null;
                    }

                    (dimension.Row ? rows : columns).Add(laid);
                }

                return new CubeLayout(rows, columns, pivot.RowTotals == true, pivot.ColumnTotals == true);
            }

            /// <summary>A flat dimension: its key, its display row and its attributes all among the leaf rows' columns.</summary>
            /// <param name="dimension">The planned dimension.</param>
            /// <param name="attributes">Its planned attributes, each read as an aggregate beside it.</param>
            /// <returns>The dimension's layout.</returns>
            private CubeDimension FlatDimension(PivotDimension dimension, IReadOnlyList<ReportPlannedTerm> attributes)
            {
                ReportPlannedTerm term = dimension.Term;
                return new CubeDimension(
                    term.Kind,
                    term.Kind == ReportTermKind.Text ? term.Ordinals : [term.Ordinals[0]],
                    Display(term, term.Ordinals),
                    Tree: null,
                    dimension.Written.Order == ReportSortOrder.Desc,
                    [.. attributes.Select(attribute => Attribute(attribute, attribute.Ordinals))]);
            }

            /// <summary>
            ///     A tree dimension: its key among the leaf rows' columns; its nodes, their display rows
            ///     and their attributes from a member statement over the tree, planned here.
            /// </summary>
            /// <param name="dimension">The planned dimension.</param>
            /// <param name="attributes">Its planned attributes, which its member statement reads relative to the tree.</param>
            /// <returns>The dimension's layout; null when an attribute is not under the dimension.</returns>
            private CubeDimension? TreeDimension(PivotDimension dimension, IReadOnlyList<ReportPlannedTerm> attributes)
            {
                ReportPlannedTerm term = dimension.Term;
                ReportPath path = term.Path!;
                EntityDescriptor target = path.Navigation!.Target;
                if (map.Find(target)?.Tree is not TreeMetadata tree)
                {
                    throw new InvalidOperationException($"The tree entity {target.Name} has no tree metadata in the query schema.");
                }

                // --- The structural keys, read without a traversal check (§8.5 step 5) ---
                Clause select = new(term.Member);
                int id = select.Add(Path([target.Key.Name]), ReportSegmentSource.Platform, term.Member, 0);
                int parent = select.Add(Path([tree.ParentKey.Name]), ReportSegmentSource.Platform, term.Member, 0);

                // --- The display columns: the tree's related projection, which any viewer may read through a navigation ---
                IReadOnlyList<string> names = DisplayNames(target);
                List<int> display = [];
                foreach (string name in names)
                {
                    display.Add(string.Equals(name, target.Key.Name, StringComparison.Ordinal)
                        ? id
                        : select.Add(Path(name.Split('.')), ReportSegmentSource.Platform, term.Member, 0));
                }

                // --- The attributes, made relative to the tree, with the paths they read on it, which every run checks
                // as a navigation into the tree (§8.2) ---
                List<CubeAttribute> laid = [];
                List<PathUse> reads = [];
                foreach (ReportPlannedTerm attribute in attributes)
                {
                    if (RelativeItems(attribute, path.Names, reads) is not List<string> items)
                    {
                        return null;
                    }

                    List<int> ordinals = [.. items.Select(item => select.Add(item, ReportSegmentSource.Derived, attribute.Member, attribute.Text.Length))];
                    laid.Add(Attribute(attribute, ordinals));
                }

                int statement = _members.Count;
                _members.Add(new ReportMemberPlan(target, select.Build()!, path.Names, reads));
                return new CubeDimension(
                    ReportTermKind.Navigation,
                    [term.Ordinals[0]],
                    new CubeDisplay(map.Find(target)?.Name, names, display),
                    new CubeTree(statement, id, parent),
                    dimension.Written.Order == ReportSortOrder.Desc,
                    laid);
            }

            /// <summary>An attribute's layout over the columns that hold its items.</summary>
            /// <param name="attribute">The planned attribute.</param>
            /// <param name="ordinals">The columns of its items, in the order its kind selects them.</param>
            /// <returns>The attribute: a display row for a navigation or a text, else one value.</returns>
            private CubeAttribute Attribute(ReportPlannedTerm attribute, IReadOnlyList<int> ordinals)
            {
                return Display(attribute, ordinals) is CubeDisplay display
                    ? new CubeAttribute(Ordinal: null, display)
                    : new CubeAttribute(ordinals[0], Display: null);
            }

            /// <summary>The display row of a navigation or a text term over the columns that hold its items.</summary>
            /// <param name="term">The term.</param>
            /// <param name="ordinals">The columns: a navigation's key and display-name columns, or a text's twins.</param>
            /// <returns>The display row; null for a value or an expression.</returns>
            private CubeDisplay? Display(ReportPlannedTerm term, IReadOnlyList<int> ordinals)
            {
                return term.Path switch
                {
                    { Kind: ReportTermKind.Navigation, Navigation: NavigationDescriptor navigation } => new CubeDisplay(map.Find(navigation.Target)?.Name, DisplayNames(navigation.Target), ordinals),
                    { Kind: ReportTermKind.Text } text => new CubeDisplay(Entity: null, text.Twins, ordinals),
                    _ => null,
                };
            }

            /// <summary>
            ///     An attribute's items made relative to its tree dimension's entity, as the member
            ///     statement selects them: <c>Center.Code</c> becomes <c>Code</c>.
            /// </summary>
            /// <param name="attribute">The planned attribute.</param>
            /// <param name="under">The dimension's navigations from the root, in the schema's spelling.</param>
            /// <param name="reads">Receives each path the items read, from the tree entity.</param>
            /// <returns>The items; null when a path of the attribute is not under the dimension.</returns>
            private List<string>? RelativeItems(ReportPlannedTerm attribute, IReadOnlyList<string> under, List<PathUse> reads)
            {
                // --- A path: the items a list reads, without the dimension's navigations ---
                if (attribute.Path is ReportPath path)
                {
                    if (!Under(path.Names, under, allowEqual: path.Kind == ReportTermKind.Navigation))
                    {
                        return null;
                    }

                    string[] relative = [.. path.Names.Skip(under.Count)];
                    List<string[]>? segments = path.Kind switch
                    {
                        ReportTermKind.Value => [relative],
                        ReportTermKind.Text => [.. path.Twins.Select(twin => (string[])[.. relative[..^1], twin])],
                        ReportTermKind.Navigation => [.. DisplayNames(path.Navigation!.Target).Select(column => (string[])[.. relative, .. column.Split('.')])],
                        ReportTermKind.Image or ReportTermKind.File or ReportTermKind.Expression or _ => null,
                    };
                    if (segments is null)
                    {
                        return null;
                    }

                    QueryexTextSite site = new(attribute.Member, new QueryexSpan(0, attribute.Text.Length));
                    reads.AddRange(segments.Select(read => new PathUse(read, site)));
                    return [.. segments.Select(static read => Path(read))];
                }

                // --- An expression: each path it reads, rewritten in place, the last first so earlier spans hold ---
                string text = attribute.Expression!;
                DiscoveryResult discovered = compiler._engine.Discover(text, new DiscoveryOptions
                {
                    Schema = map.Schema,
                    Root = _root,
                    Mode = QueryexMode.Value,
                    QueryexVersion = request.QueryexVersion,
                    Limits = QueryexProfiles.ReportLimits,
                });

                // A hierarchy predicate reports its key path twice, at one site; the first is the path as written.
                PathUse[] uses = [.. discovered.Paths.DistinctBy(static use => use.Site.Span).OrderByDescending(static use => use.Site.Span.Start)];
                StringBuilder rewritten = new(text);
                foreach (PathUse use in uses)
                {
                    if (!Under(use.Segments, under, allowEqual: false))
                    {
                        return null;
                    }

                    _ = rewritten.Remove(use.Site.Span.Start, use.Site.Span.Length)
                        .Insert(use.Site.Span.Start, Path(use.Segments.Skip(under.Count)));
                }

                // Every path it reads, a hierarchy predicate's tree position included, from the tree entity.
                foreach (PathUse use in discovered.Paths)
                {
                    if (!Under(use.Segments, under, allowEqual: false))
                    {
                        return null;
                    }

                    reads.Add(new PathUse([.. use.Segments.Skip(under.Count)], use.Site));
                }

                return [rewritten.ToString()];
            }

            /// <summary>Whether a path starts with a dimension's navigations, ignoring case as the query language matches names.</summary>
            /// <param name="names">The path's segments.</param>
            /// <param name="under">The dimension's navigations.</param>
            /// <param name="allowEqual">Whether the path may be the dimension itself.</param>
            /// <returns>True when it does.</returns>
            private static bool Under(IReadOnlyList<string> names, IReadOnlyList<string> under, bool allowEqual)
            {
                return (names.Count > under.Count || (allowEqual && names.Count == under.Count))
                    && under.Select((name, index) => string.Equals(name, names[index], StringComparison.OrdinalIgnoreCase)).All(static same => same);
            }

            /// <summary>Plans one term: resolves it, adds its items where its role puts them, and records it.</summary>
            /// <param name="term">The term; null when the document holds a null.</param>
            /// <param name="pointer">The term's pointer.</param>
            /// <param name="role">The term's role.</param>
            /// <param name="labels">Whether a navigation in a grouping kind selects its label items.</param>
            /// <returns>The planned term; null when it cannot be planned, which is a problem.</returns>
            private ReportPlannedTerm? Plan(ReportTerm? term, string pointer, ReportTermRole role, bool labels = true)
            {
                if (Resolve(term, pointer, role) is not ReportPlannedTerm resolved)
                {
                    return null;
                }

                // --- The items: a pivot's and a chart's measures and the select hold them differently ---
                List<int> ordinals = [];
                if (role == ReportTermRole.Measure && request.Kind == ReportKind.Pivot)
                {
                    _ = _measures.Add(resolved.Path is null ? resolved.Text : Path(resolved.Path.Names), resolved.Path is null ? ReportSegmentSource.Written : ReportSegmentSource.Derived, resolved.Member, resolved.Text.Length);
                }
                else if (role == ReportTermRole.Attribute)
                {
                    // An attribute depends on its dimension's key, so it reads as an aggregate and keeps one key per dimension;
                    // a tree's members carry it instead, so only discovery reads it.
                    foreach ((string text, ReportSegmentSource source) in Items(resolved, labels: false, list: true))
                    {
                        if (labels)
                        {
                            ordinals.Add(_select.Add(text, source, resolved.Member, resolved.Text.Length, "max(", ")"));
                        }
                        else
                        {
                            _unselected.Add((text, source, resolved.Member, resolved.Text.Length));
                        }
                    }
                }
                else
                {
                    foreach ((string text, ReportSegmentSource source) in Items(resolved, labels))
                    {
                        ordinals.Add(_select.Add(text, source, resolved.Member, resolved.Text.Length));
                    }
                }

                ReportPlannedTerm planned = resolved with { Ordinals = ordinals };
                _terms.Add(planned);
                return planned;
            }

            /// <summary>Resolves one term: exactly one of a path that resolves and an expression that is one item.</summary>
            /// <param name="term">The term; null when the document holds a null.</param>
            /// <param name="pointer">The term's pointer.</param>
            /// <param name="role">The term's role.</param>
            /// <returns>The term, with no items yet; null when it is at fault.</returns>
            private ReportPlannedTerm? Resolve(ReportTerm? term, string pointer, ReportTermRole role)
            {
                // --- Exactly one of a path and an expression ---
                if (term is null || (term.Path is null && term.Expr is null))
                {
                    Add(ReportValidationCodes.UnknownMember, pointer);
                    return null;
                }

                if (term.Path is not null && term.Expr is not null)
                {
                    Add(ReportValidationCodes.UnknownMember, pointer + "/expr");
                    return null;
                }

                // --- A path: a column key of the root; an image or a file only in a list ---
                if (term.Path is string path)
                {
                    if (ReportPath.Resolve(map, _root, path, compiler._enums) is not ReportPath resolved)
                    {
                        Add(ReportValidationCodes.UnknownPath, pointer + "/path", ("path", path));
                        return null;
                    }

                    if (resolved.Kind is ReportTermKind.Image or ReportTermKind.File && role != ReportTermRole.Column)
                    {
                        Add(ReportValidationCodes.BlobTermNotInList, pointer + "/path", ("path", path));
                        return null;
                    }

                    return new ReportPlannedTerm(pointer, role, resolved.Kind, resolved, Expression: null, Aggregates: false, ReadsPath: true, []);
                }

                // --- An expression: exactly one item, whose aggregation and paths its syntax and the schema tell ---
                string expression = term.Expr!;
                return Single(expression, pointer + "/expr", Mode(role)) is DiscoveryResult discovered
                    ? new ReportPlannedTerm(pointer, role, ReportTermKind.Expression, Path: null, expression, discovered.UsesAggregation, discovered.Paths.Count > 0, [])
                    : null;
            }

            /// <summary>
            ///     Reads an expression that must be exactly one item without a direction. One that is
            ///     not is refused here, with what the engine finds in it, so the statement composed
            ///     around it never misreads where its items begin.
            /// </summary>
            /// <param name="text">The expression.</param>
            /// <param name="member">The pointer of the member holding it.</param>
            /// <param name="mode">The position it is written for.</param>
            /// <returns>What it refers to; null when it is not one item, which is a problem.</returns>
            private DiscoveryResult? Single(string text, string member, QueryexMode mode)
            {
                DiscoveryResult discovered = compiler._engine.Discover(text, new DiscoveryOptions
                {
                    Schema = map.Schema,
                    Root = _root,
                    Mode = mode,
                    QueryexVersion = request.QueryexVersion,
                    Limits = QueryexProfiles.ReportLimits,
                });
                if (compiler._engine.Outermost(text, QueryexProfiles.ReportLimits) is not null)
                {
                    return discovered;
                }

                // Not one parsed item: its syntax problems, or else the list it is (QX2009, as in a predicate).
                IReadOnlyList<QueryexDiagnostic> diagnostics = discovered.Diagnostics.Count > 0
                    ? discovered.Diagnostics
                    : [new QueryexDiagnostic(ListNotPermitted, new QueryexSpan(0, text.Length), null, [])];
                _problems.AddRange(diagnostics.Select(diagnostic => ReportPlan.Invalid(diagnostic, member, diagnostic.Span)));
                return null;
            }

            /// <summary>The select items of a term, as its kind selects them.</summary>
            /// <param name="term">The term.</param>
            /// <param name="labels">Whether a navigation in a grouping kind adds its label items.</param>
            /// <param name="list">Whether the term is read as a list reads it, whatever the kind.</param>
            /// <returns>Each item's text, and whether it is the term's own text or derived from its path.</returns>
            private List<(string Text, ReportSegmentSource Source)> Items(ReportPlannedTerm term, bool labels, bool list = false)
            {
                if (term.Path is not ReportPath path)
                {
                    return [(term.Text, ReportSegmentSource.Written)];
                }

                bool grouped = Aggregate && !list;
                List<string> items = path.Kind switch
                {
                    // A value: the path.
                    ReportTermKind.Value => [Path(path.Names)],

                    // A text: every twin the shape admits, the anchor first.
                    ReportTermKind.Text => [.. path.Twins.Select(twin => Path([.. path.Owners, twin]))],

                    // A navigation: its key and display-name columns; grouped, its key with its labels as aggregates.
                    ReportTermKind.Navigation => grouped
                        ? [.. DisplayColumns(path).Take(1), .. labels ? DisplayColumns(path).Skip(1).Select(static column => $"max({column})") : []]
                        : DisplayColumns(path),

                    // An image: its id and its variants; a file: its id and its name.
                    ReportTermKind.Image => [Path([.. path.Owners, path.Navigation!.ForeignKey.Name]), Path([.. path.Names, nameof(Blob.Variants)])],
                    ReportTermKind.File => [Path([.. path.Owners, path.Navigation!.ForeignKey.Name]), Path([.. path.Names, nameof(Blob.FileName)])],
                    ReportTermKind.Expression or _ => throw new InvalidOperationException($"A path of kind {path.Kind} selects no item."),
                };
                return [.. items.Select(static item => (item, ReportSegmentSource.Derived))];
            }

            /// <summary>The ordering items of a term, in the active content slot.</summary>
            /// <param name="term">The term.</param>
            /// <returns>Each item's text, and whether it is the term's own text or derived from its path; none for an image.</returns>
            private List<(string Text, ReportSegmentSource Source)> OrderItems(ReportPlannedTerm term)
            {
                if (term.Path is not ReportPath path)
                {
                    return [(term.Text, ReportSegmentSource.Written)];
                }

                // Spec 0033 §9.1: the rows' order and what a page or a top cuts by it are the server's,
                // so one by a text of several languages is one reader's. A pivot orders by its first
                // key instead (OrderByKey), the same column for every reader.
                _readersOrder |= path.Kind == ReportTermKind.Text && path.Twins.Count > 1;

                // A grouping kind orders by its keys as they are, and by anything else through an aggregate (QX4005).
                List<string> items = path.Kind switch
                {
                    ReportTermKind.Value => [Path(path.Names)],
                    ReportTermKind.Text => [Slot([.. path.Twins.Select(twin => Path([.. path.Owners, twin]))], aggregated: false)],
                    ReportTermKind.Navigation => NavigationOrder(path),
                    ReportTermKind.File => [Path([.. path.Names, nameof(Blob.FileName)])],
                    ReportTermKind.Image => [],
                    ReportTermKind.Expression or _ => throw new InvalidOperationException($"A path of kind {path.Kind} orders by no item."),
                };
                return [.. items.Select(static item => (item, ReportSegmentSource.Derived))];
            }

            /// <summary>A navigation's ordering: by its display name's prefix, then by its name in the active slot.</summary>
            /// <param name="path">The navigation's key.</param>
            /// <returns>The ordering items; aggregates in a grouping kind, which groups by the key alone.</returns>
            private List<string> NavigationOrder(ReportPath path)
            {
                EntityDescriptor target = path.Navigation!.Target;
                if (map.Find(target) is not EntityMetadata entity)
                {
                    return [Aggregated(Path([.. path.Names, target.Key.Name]))];
                }

                // --- The name's columns: a group's twins the shape admits, else the one source; then the prefix ---
                DisplayNameMetadata rule = entity.DisplayName;
                IReadOnlyList<string> names = rule.Group is MultilingualGroup group && ReportPath.Admitted(target, group) is { Count: > 0 } twins
                    ? twins
                    : [rule.Source.Name];
                _readersOrder |= names.Count > 1;
                List<string> items = [];
                if (rule.Prefix is PropertyMetadata prefix && !names.Contains(prefix.Name, StringComparer.Ordinal))
                {
                    items.Add(Aggregated(Path([.. path.Names, prefix.Name])));
                }

                items.Add(Slot([.. names.Select(name => Path([.. path.Names, name]))], aggregated: Aggregate));
                return items;
            }

            /// <summary>A name's columns, in slot order, as one ordering item in the active slot: its column, falling back to the first's.</summary>
            /// <param name="columns">The columns, slot 1 first.</param>
            /// <param name="aggregated">Whether each column reads as an aggregate.</param>
            /// <returns>The item: the first column at slot 1 or past the admitted ones, else <c>coalesce(active, first)</c>.</returns>
            private string Slot(IReadOnlyList<string> columns, bool aggregated)
            {
                // A text term in a grouping kind groups by every twin, so its first is a key as it is;
                // the coalesce is no key, so it reads its twins as aggregates (QX4005).
                int slot = request.ContentSlot <= columns.Count ? request.ContentSlot : 1;
                bool wrap = aggregated || (Aggregate && slot > 1);
                string first = wrap ? $"max({columns[0]})" : columns[0];
                return slot == 1 ? first : $"coalesce({(wrap ? $"max({columns[slot - 1]})" : columns[slot - 1])}, {first})";
            }

            /// <summary>A column read as a grouping kind orders it: an aggregate; as it is in a list.</summary>
            /// <param name="column">The column.</param>
            /// <returns>The ordering item.</returns>
            private string Aggregated(string column)
            {
                return Aggregate ? $"max({column})" : column;
            }

            /// <summary>A navigation's key and display-name columns, as the display names' renderer lays them out.</summary>
            /// <param name="path">The navigation's key.</param>
            /// <returns>The columns' paths, the key first.</returns>
            private List<string> DisplayColumns(ReportPath path)
            {
                return [.. DisplayNames(path.Navigation!.Target).Select(column => Path([.. path.Names, .. column.Split('.')]))];
            }

            /// <summary>An entity's key and display-name columns, as the display names' renderer lists them for the tenant's shape.</summary>
            /// <param name="target">The entity.</param>
            /// <returns>The columns' names, dotted past a navigation, the key first.</returns>
            private IReadOnlyList<string> DisplayNames(EntityDescriptor target)
            {
                return map.Find(target) is EntityMetadata entity
                    ? compiler._displayNames.Columns(entity.Name, map.Shape)
                    : [target.Key.Name];
            }

            /// <summary>The orderings as written: each column's ordering items, or an expression.</summary>
            /// <param name="orders">The orderings; null for none.</param>
            /// <param name="at">Their pointer.</param>
            /// <param name="columns">The block's planned columns, by index; null where a column is at fault.</param>
            private void Orders(IReadOnlyList<ReportOrder>? orders, string at, List<ReportPlannedTerm?> columns)
            {
                for (int index = 0; index < (orders?.Count ?? 0); index++)
                {
                    string pointer = Child(at, index);
                    ReportOrder? order = orders![index];
                    bool descending = order?.Desc == true;
                    if (order is null || (order.Term is null && order.Expr is null))
                    {
                        Add(ReportValidationCodes.UnknownMember, pointer);
                    }
                    else if (order.Term is not null && order.Expr is not null)
                    {
                        Add(ReportValidationCodes.UnknownMember, pointer + "/expr");
                    }
                    else if (order.Term is int term)
                    {
                        // A column at fault orders by nothing; its own problem stands.
                        if (term < 0 || term >= columns.Count)
                        {
                            Add(ReportValidationCodes.UnknownMember, pointer + "/term");
                        }
                        else if (columns[term] is ReportPlannedTerm column)
                        {
                            Order(column, descending, pointer);
                        }
                    }
                    else if (Single(order.Expr!, pointer + "/expr", Aggregate ? QueryexMode.Aggregate : QueryexMode.Value) is not null)
                    {
                        _ = _orderBy.Add(order.Expr!, ReportSegmentSource.Written, pointer + "/expr", order.Expr!.Length, suffix: descending ? " desc" : null);
                    }
                }
            }

            /// <summary>Orders by a grouping term's first key: a value's path, a text's anchor, a navigation's key, or the expression.</summary>
            /// <param name="term">The term.</param>
            private void OrderByKey(ReportPlannedTerm term)
            {
                (string text, ReportSegmentSource source) = Items(term, labels: false)[0];
                _ = _orderBy.Add(text, source, term.Member, term.Text.Length);
            }

            /// <summary>Orders by a term's ordering items.</summary>
            /// <param name="term">The term.</param>
            /// <param name="descending">Whether the order is descending.</param>
            /// <param name="entry">
            ///     The pointer of the written ordering that names the term, where its items' problems are
            ///     reported; null for an ordering the platform chose, whose problems are the term's.
            /// </param>
            private void Order(ReportPlannedTerm term, bool descending, string? entry = null)
            {
                string? suffix = descending ? " desc" : null;
                foreach ((string text, ReportSegmentSource source) in OrderItems(term))
                {
                    // An entry that names a column holds no text of its own, so a problem spans none of it.
                    _ = entry is null
                        ? _orderBy.Add(text, source, term.Member, term.Text.Length, suffix: suffix)
                        : _orderBy.Add(text, ReportSegmentSource.Derived, entry, extent: 0, suffix: suffix);
                }
            }

            /// <summary>
            ///     A list's identity columns: the root's key; a child root's top-level owner's key
            ///     through its owner navigations; a deeper root's key of the child under that owner,
            ///     the one the link opens.
            /// </summary>
            /// <returns>The identity.</returns>
            private ReportPlanIdentity Identity()
            {
                string owner = _select.Owner;
                int id = _select.Add(Path([_root.Key.Name]), ReportSegmentSource.Platform, owner, 0);

                // --- The owners above a child root, the nearest first ---
                List<ChildQueryDescriptor> chain = [];
                for (ChildQueryDescriptor? child = compiler._stacks.FindChildQuery(request.Root); child is not null; child = compiler._stacks.FindChildQuery(child.OwnerResource))
                {
                    chain.Add(child);
                }

                if (chain.Count == 0)
                {
                    return new ReportPlanIdentity(id, request.Root, null, null, null, null);
                }

                // --- The child under the top-level owner, below a grandchild or deeper; then the top-level owner ---
                string[] navigations = [.. chain.Select(static child => child.OwnerNavigation)];
                int? childId = chain.Count > 1
                    ? _select.Add(Path([.. navigations[..^1], KeyAt(navigations[..^1])]), ReportSegmentSource.Platform, owner, 0)
                    : null;
                int ownerId = _select.Add(Path([.. navigations, KeyAt(navigations)]), ReportSegmentSource.Platform, owner, 0);
                return new ReportPlanIdentity(id, request.Root, ownerId, chain[^1].OwnerResource, chain[^1].Collection, childId);
            }

            /// <summary>The key's name of the entity a walk of navigations from the root reaches.</summary>
            /// <param name="navigations">The navigations' names.</param>
            /// <returns>The key's name.</returns>
            private string KeyAt(IReadOnlyList<string> navigations)
            {
                EntityDescriptor entity = _root;
                foreach (string name in navigations)
                {
                    entity = entity.Navigations.FirstOrDefault(navigation => string.Equals(navigation.Name, name, StringComparison.Ordinal))?.Target
                        ?? throw new InvalidOperationException($"The entity {entity.Name} has no navigation {name} to its owner in the query schema.");
                }

                return entity.Key.Name;
            }

            /// <summary>Records a block's group-level predicate.</summary>
            /// <param name="having">The predicate; null or blank for none.</param>
            /// <param name="pointer">Its pointer.</param>
            private void Having(string? having, string pointer)
            {
                _having = Text(having);
                _havingPointer = pointer;
            }

            /// <summary>Opens the block's clauses.</summary>
            /// <param name="select">Where a problem of the select list as a whole is reported.</param>
            /// <param name="orderBy">Where a problem of the ordering as a whole is reported.</param>
            /// <param name="measures">Where a problem of the measures as a whole is reported.</param>
            private void Open(string select, string orderBy, string measures)
            {
                _select = new Clause(select);
                _orderBy = new Clause(orderBy, distinct: true);
                _measures = new Clause(measures);
            }

            /// <summary>Whether a dimension is shown as a tree: a navigation to a tree entity that does not ask to be flat.</summary>
            /// <param name="dimension">The dimension.</param>
            /// <returns>True when it is.</returns>
            private bool IsTree(ReportDimension dimension)
            {
                return dimension.Tree != false
                    && dimension.Path is string path
                    && ReportPath.Resolve(map, _root, path, compiler._enums) is { IsTree: true };
            }

            /// <summary>Records a problem.</summary>
            /// <param name="code">The code.</param>
            /// <param name="pointer">The member's pointer.</param>
            /// <param name="arguments">The rule's own arguments.</param>
            private void Add(string code, string pointer, params (string Name, object? Value)[] arguments)
            {
                _problems.Add(ReportProblem.Of(code, pointer, arguments));
            }

            /// <summary>The position a term's expression is written for.</summary>
            /// <param name="role">The term's role.</param>
            /// <returns>A row-level value in a list, else a value of a grouped statement.</returns>
            private QueryexMode Mode(ReportTermRole role)
            {
                return role == ReportTermRole.Column || !Aggregate ? QueryexMode.Value : QueryexMode.Aggregate;
            }

            /// <summary>A block's top, as the plan caps rows with it.</summary>
            /// <param name="top">The top as written; null for none.</param>
            /// <returns>
            ///     The top; null for none, and for one below 1, which the rules refuse
            ///     (<c>Report.TopOutOfRange</c>) and the compile check reads as none, so the rest of
            ///     the statement is still checked.
            /// </returns>
            private static int? Top(int? top)
            {
                return top is >= 1 ? top : null;
            }

            /// <summary>A text that holds something; null for a blank one, which restricts nothing.</summary>
            /// <param name="text">The text.</param>
            /// <returns>The text, or null.</returns>
            private static string? Text(string? text)
            {
                return string.IsNullOrWhiteSpace(text) ? null : text;
            }

            /// <summary>The pointer of a list's entry.</summary>
            /// <param name="pointer">The list's pointer.</param>
            /// <param name="index">The entry's index.</param>
            /// <returns>The entry's pointer.</returns>
            private static string Child(string pointer, int index)
            {
                return string.Create(CultureInfo.InvariantCulture, $"{pointer}/{index}");
            }

            /// <summary>
            ///     A path's text with every segment bracketed, so that no name reads as a word the
            ///     query language reserves, now or in a later version.
            /// </summary>
            /// <param name="names">The segments' names.</param>
            /// <returns>The text.</returns>
            private static string Path(IEnumerable<string> names)
            {
                return string.Join('.', names.Select(static name => $"[{name}]"));
            }
        }

        /// <summary>One planned dimension of a pivot.</summary>
        /// <param name="Term">The planned term.</param>
        /// <param name="Written">The dimension as the document writes it.</param>
        /// <param name="Row">Whether it is a row dimension; false for a column dimension.</param>
        /// <param name="Tree">Whether it is shown as a tree.</param>
        private sealed record PivotDimension(ReportPlannedTerm Term, ReportDimension Written, bool Row, bool Tree);

        /// <summary>A clause being composed: its items, separated by commas, and where each came from.</summary>
        /// <param name="owner">The pointer a problem of the clause as a whole is reported at.</param>
        /// <param name="distinct">Whether an item equal to an earlier one, ignoring case, is left out, as a repeated ordering orders nothing more.</param>
        private sealed class Clause(string owner, bool distinct = false)
        {
            /// <summary>The text so far.</summary>
            private readonly StringBuilder _text = new();

            /// <summary>The items' origins so far.</summary>
            private readonly List<ReportSegment> _segments = [];

            /// <summary>The items' texts so far, for leaving out a repeat.</summary>
            private readonly HashSet<string> _items = new(StringComparer.OrdinalIgnoreCase);

            /// <summary>The pointer a problem of the clause as a whole is reported at.</summary>
            public string Owner => owner;

            /// <summary>Whether the clause has no item.</summary>
            public bool IsEmpty => _segments.Count == 0;

            /// <summary>Adds an item.</summary>
            /// <param name="item">The item's text.</param>
            /// <param name="source">Whose text it is.</param>
            /// <param name="pointer">The member it came from.</param>
            /// <param name="extent">The member's text's length.</param>
            /// <param name="prefix">Text before the item, such as an aggregate's name; null for none.</param>
            /// <param name="suffix">Text after the item, such as a direction; null for none.</param>
            /// <returns>The item's index; -1 when it repeats an earlier one and is left out.</returns>
            public int Add(string item, ReportSegmentSource source, string pointer, int extent, string? prefix = null, string? suffix = null)
            {
                string whole = prefix + item + suffix;
                if (distinct && !_items.Add(whole))
                {
                    return -1;
                }

                if (_segments.Count > 0)
                {
                    _ = _text.Append(", ");
                }

                _ = _text.Append(prefix);
                int start = _text.Length;
                _ = _text.Append(item).Append(suffix);
                _segments.Add(new ReportSegment(start, item.Length, pointer, source, extent, prefix?.Length ?? 0, suffix?.Length ?? 0));
                return _segments.Count - 1;
            }

            /// <summary>The composed clause.</summary>
            /// <returns>The clause; null when it has no item.</returns>
            public ReportClause? Build()
            {
                return IsEmpty ? null : new ReportClause(_text.ToString(), owner, [.. _segments]);
            }
        }
    }
}
