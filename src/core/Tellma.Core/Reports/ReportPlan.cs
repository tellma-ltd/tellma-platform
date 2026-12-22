// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using System.Text;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Crud.Query;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    // Spec 0033 §8.3 steps 4–5, §8.4 and §8.10: a plan is what a run of a report reuses across
    // viewers. It holds the kind's statement text without the viewer's filter, where each term's items
    // sit among the statement's columns, how a list row opens its record, and the paths the statement
    // reads, which every run checks with the traversal rule. Each run binds its page, its viewer's
    // filter and its arguments; none of them enters the plan, so one plan serves every viewer.
    /// <summary>A report's planned statement, shared by every viewer of the report.</summary>
    internal sealed class ReportPlan
    {
        /// <summary>The engine's location of the composed filter's first conjunct, the document's own filter.</summary>
        private const string DocumentConjunct = "Filter.And[0]";

        /// <summary>The select list.</summary>
        private readonly ReportClause _select;

        /// <summary>The select list with the items of the attributes a tree's members carry, which locates what discovery finds in either.</summary>
        private readonly ReportClause _discovered;

        /// <summary>The ordering; null when the statement has none.</summary>
        private readonly ReportClause? _orderBy;

        /// <summary>The measures; null when the statement computes none.</summary>
        private readonly ReportClause? _measures;

        /// <summary>The pointer of the group-level predicate.</summary>
        private readonly string _havingPointer;

        /// <summary>The take of a list or summary page that names none.</summary>
        private readonly int _defaultTake;

        /// <summary>The take of a chart without a top, one past its cap: the probe of a chart with too many points.</summary>
        private readonly int _chartProbe;

        /// <summary>The take of a pivot's leaf statement, one past its cap: the probe of a pivot with too many rows.</summary>
        private readonly int _pivotProbe;

        /// <summary>Creates a plan.</summary>
        /// <param name="parts">The plan's parts.</param>
        internal ReportPlan(ReportPlanParts parts)
        {
            ArgumentNullException.ThrowIfNull(parts);
            Kind = parts.Kind;
            Root = parts.Root;
            QueryexVersion = parts.QueryexVersion;
            ContentSlot = parts.ContentSlot;
            _select = parts.Select;
            _discovered = parts.Discovered;
            Aggregate = parts.Aggregate;
            Filter = parts.Filter;
            Having = parts.Having;
            _havingPointer = parts.HavingPointer;
            _orderBy = parts.OrderBy;
            _measures = parts.Measures;
            Totals = parts.Totals;
            Top = parts.Top;
            Terms = parts.Terms;
            Identity = parts.Identity;
            Discovery = parts.Discovery;
            Localized = parts.ReadersOrder || SchemaLookup.ReadsLocalized(parts.Root, parts.Discovery.Paths);
            Complete = parts.Complete;
            ReadInFull = parts.ReadInFull;
            _defaultTake = parts.DefaultTake;
            _chartProbe = parts.ChartProbe;
            _pivotProbe = parts.PivotProbe;
            Cube = parts.Cube;
            Members = parts.Members;
        }

        /// <summary>The report's kind.</summary>
        public ReportKind Kind { get; }

        /// <summary>
        ///     The content slot the plan is for: the slot its texts and navigations order by, and the
        ///     one a localized field of its expressions reads.
        /// </summary>
        public int ContentSlot { get; }

        /// <summary>The report's root, in the schema of the tenant's shape.</summary>
        public EntityDescriptor Root { get; }

        /// <summary>The Queryex version the document's expressions are written in.</summary>
        public int QueryexVersion { get; }

        /// <summary>The select list's text.</summary>
        public string Select => _select.Text;

        /// <summary>The select list's items: the row-set columns a run keeps, before the partial columns a summary's totals read.</summary>
        public int SelectCount => _select.Segments.Count;

        /// <summary>Whether the statement groups: every kind but a list.</summary>
        public bool Aggregate { get; }

        /// <summary>The document's row filter; null when it has none.</summary>
        public string? Filter { get; }

        /// <summary>The document's group-level predicate; null when it has none.</summary>
        public string? Having { get; }

        /// <summary>The ordering's text; null when the statement has none.</summary>
        public string? OrderBy => _orderBy?.Text;

        /// <summary>
        ///     The measures' text: a pivot's measures, which every leaf statement carries, or a summary's
        ///     aggregating terms when it shows totals, which its first page and every export page carry;
        ///     null otherwise.
        /// </summary>
        public string? Measures => _measures?.Text;

        /// <summary>Whether a summary shows a totals row.</summary>
        public bool Totals { get; }

        /// <summary>The most rows the report shows; null for no cap but the kind's own.</summary>
        public int? Top { get; }

        /// <summary>
        ///     The planned terms in result order: a list's or a summary's columns; a chart's dimensions,
        ///     then its measure; a pivot's row and column dimensions, their attributes, then its measures.
        /// </summary>
        public IReadOnlyList<ReportPlannedTerm> Terms { get; }

        /// <summary>The select items each term occupies, parallel to <see cref="Terms" />.</summary>
        public IReadOnlyList<IReadOnlyList<int>> ColumnOrdinals => [.. Terms.Select(static term => term.Ordinals)];

        /// <summary>How a list's row opens its record; null for the other kinds.</summary>
        public ReportPlanIdentity? Identity { get; }

        /// <summary>
        ///     Where a pivot's dimensions and attributes sit among its leaf rows' and member rows'
        ///     columns, as the cube builder reads them; null for the other kinds, and for a pivot with
        ///     a term left out for a problem of its own.
        /// </summary>
        public CubeLayout? Cube { get; }

        /// <summary>
        ///     A pivot's member statements, one per tree dimension in the order the layout names them,
        ///     each run beside the leaf statement in the same batch; empty for the other kinds.
        /// </summary>
        public IReadOnlyList<ReportMemberPlan> Members { get; }

        /// <summary>
        ///     What the document's expressions refer to: the statement's clauses and the attributes a
        ///     tree's members carry, their paths, which every run checks, and their parameters.
        /// </summary>
        public DiscoveryResult Discovery { get; }

        /// <summary>
        ///     Whether the result depends on the reader's language: an expression of the document reads
        ///     a localized field, or the server orders the rows of a list, a summary or a chart by a
        ///     text or a navigation of several languages. A path alone selects and groups by every
        ///     slot, and a pivot's reader sorts its members, so neither sets it.
        /// </summary>
        public bool Localized { get; }

        /// <summary>
        ///     Whether every term of the document is planned, none left out for a problem of its own,
        ///     and discovery read every text.
        /// </summary>
        public bool Complete { get; }

        /// <summary>
        ///     Whether discovery read every text: false when one of its ceilings stopped it, which
        ///     leaves the paths and parameters of the texts after the one at fault unknown.
        /// </summary>
        public bool ReadInFull { get; }

        /// <summary>
        ///     The statement of one run: the plan's clauses under the viewer's filter, paged for a list
        ///     or a summary, and capped for a chart or a pivot.
        /// </summary>
        /// <param name="restriction">The viewer's filter, joined to the document's by <c>and</c>; null for none.</param>
        /// <param name="skip">The rows of a list or a summary to skip; ignored for a chart or a pivot.</param>
        /// <param name="take">The rows of a list or a summary to take; the default page when null; ignored for a chart or a pivot.</param>
        /// <param name="export">Whether the page is one of an export, which carries a summary's measures on every page and needs no probe.</param>
        /// <param name="whole">
        ///     Whether the page must hold every row, as the one page of a document built in code does: a
        ///     list's as well as a summary's takes a probe row, unless the top fits the page, so a
        ///     result that does not fit is told apart from one that does.
        /// </param>
        /// <returns>The statement; null when the page starts at or past the report's top, which leaves it empty.</returns>
        /// <exception cref="ArgumentOutOfRangeException">The skip is negative or the take is not positive.</exception>
        /// <exception cref="ArgumentException">A whole page is asked to skip rows, or to be an export's.</exception>
        public ReportStatement? Statement(FilterTree? restriction = null, int skip = 0, int? take = null, bool export = false, bool whole = false)
        {
            if (whole && (skip != 0 || export))
            {
                throw new ArgumentException("A page that must hold every row starts at the first row and is no export's.", nameof(whole));
            }

            ArgumentOutOfRangeException.ThrowIfNegative(skip);
            if (take is int asked)
            {
                ArgumentOutOfRangeException.ThrowIfNegativeOrZero(asked);
            }

            // --- The filter: the document's leaf under its own version, and the viewer's beside it ---
            FilterTree? document = Filter is null ? null : FilterTree.Leaf(Filter, QueryexVersion);
            FilterTree? filter = (document, restriction) switch
            {
                (FilterTree both, FilterTree viewer) => FilterTree.And([both, viewer]),
                (FilterTree only, null) => only,
                (null, FilterTree viewer) => viewer,
                _ => null,
            };
            QuerySpec spec = new()
            {
                Root = Root,
                Select = Select,
                Aggregate = Aggregate,
                Filter = filter,
                Having = Having is null ? null : FilterTree.Leaf(Having, QueryexVersion),
                OrderBy = OrderBy,
            };
            bool restricted = document is not null && restriction is not null;

            // --- A chart takes its top, else one past its cap; a pivot always one past its cap, with its measures (§8.4, §8.5) ---
            if (Kind == ReportKind.Chart)
            {
                return new ReportStatement(this, spec with { Skip = 0, Take = Top ?? _chartProbe }, Probe: Top is null, CountCap: null, Measured: false, restricted);
            }

            if (Kind == ReportKind.Pivot)
            {
                return new ReportStatement(this, spec with { Measures = Measures, Skip = 0, Take = _pivotProbe }, Probe: true, CountCap: null, Measured: true, restricted);
            }

            // --- A list or a summary pages within its top: the take is min(Take, top − Skip), the count capped at top ---
            int page = take ?? _defaultTake;
            if (Top is int top)
            {
                if (skip >= top)
                {
                    return null;
                }

                page = Math.Min(page, top - skip);
            }

            // --- A summary's totals: its measures on the first page and every export page; a probe row when the page may not hold every row ---
            // A whole page probes whatever the kind, so the engine refuses a result the page cannot hold.
            bool measured = Totals && (skip == 0 || export);
            bool probe = (Totals || whole) && skip == 0 && !export && (Top is not int capped || capped > page);
            return new ReportStatement(
                this,
                spec with { Measures = measured ? Measures : null, Skip = skip, Take = probe ? page + 1 : page },
                probe,
                Top,
                measured,
                restricted);
        }

        /// <summary>Locates a diagnostic of a statement of this plan in the document, as a problem.</summary>
        /// <param name="diagnostic">The engine's diagnostic.</param>
        /// <param name="restricted">Whether the statement joined a viewer's filter to the document's.</param>
        /// <returns>The problem: <c>Report.InvalidExpression</c> at the member whose text the span indexes.</returns>
        public ReportProblem Problem(QueryexDiagnostic diagnostic, bool restricted = false)
        {
            ArgumentNullException.ThrowIfNull(diagnostic);
            (string pointer, QueryexSpan span) = (Clause(diagnostic.Location) is ReportClause clause ? Overlong(clause, diagnostic) : null)
                ?? Locate(diagnostic.Location, diagnostic.Span, restricted);
            return Invalid(diagnostic, pointer, span);
        }

        /// <summary>Locates a site the engine names in a statement of this plan in the document.</summary>
        /// <param name="site">The site, as discovery reports it.</param>
        /// <returns>The pointer of the member the site's text is in, and the span within that member's text.</returns>
        public (string Pointer, QueryexSpan Span) Locate(QueryexTextSite site)
        {
            ArgumentNullException.ThrowIfNull(site);
            return Locate(site.Location, site.Span, restricted: false);
        }

        /// <summary>An engine diagnostic as a problem at a member of the document.</summary>
        /// <param name="diagnostic">The diagnostic.</param>
        /// <param name="pointer">The member's pointer.</param>
        /// <param name="span">The span within the member's text.</param>
        /// <returns>The problem, with the code, the span and the diagnostic's own arguments.</returns>
        internal static ReportProblem Invalid(QueryexDiagnostic diagnostic, string pointer, QueryexSpan span)
        {
            ArgumentNullException.ThrowIfNull(diagnostic);
            List<(string Name, object? Value)> arguments =
            [
                ("code", diagnostic.Code),
                ("start", span.Start),
                ("length", span.Length),
            ];

            // The engine's own arguments follow, each once; a name the problem already carries keeps the problem's.
            foreach (KeyValuePair<string, string> argument in diagnostic.Arguments)
            {
                if (argument.Key != "pointer" && !arguments.Any(existing => existing.Name == argument.Key))
                {
                    arguments.Add((argument.Key, argument.Value));
                }
            }

            return ReportProblem.Of(ReportValidationCodes.InvalidExpression, pointer, [.. arguments]);
        }

        /// <summary>Locates an engine location and span in the document.</summary>
        /// <param name="location">The engine's location, such as <c>Select[2]</c> or <c>Filter.And[0]</c>.</param>
        /// <param name="span">The span within the location's text.</param>
        /// <param name="restricted">Whether the statement joined a viewer's filter to the document's.</param>
        /// <returns>
        ///     The member's pointer and the span within its text. A ceiling the statement as a whole
        ///     exceeds, and anything in the platform's own text or the viewer's filter, is located at
        ///     what the document composes there with no span, since the author can only shrink that.
        /// </returns>
        private (string Pointer, QueryexSpan Span) Locate(string? location, QueryexSpan span, bool restricted)
        {
            // --- The clauses the plan composed from items: by where the span falls among them ---
            ReportClause? clause = Clause(location);
            if (clause is not null)
            {
                return clause.Locate(span);
            }

            // --- The document's filter: the whole filter alone, or the first conjunct beside the viewer's ---
            if (location is not null && Filter is not null
                && (restricted ? location.StartsWith(DocumentConjunct, StringComparison.Ordinal) : location == "Filter"))
            {
                return ("/filter", span);
            }

            // --- The group-level predicate ---
            if (location == "Having" && Having is not null)
            {
                return (_havingPointer, span);
            }

            // --- The viewer's filter or no location: the whole document, with no span an author could edit ---
            return (string.Empty, default);
        }

        /// <summary>Locates a diagnostic of a statement that selects one composed clause, such as a member statement, in the document.</summary>
        /// <param name="select">The statement's select list.</param>
        /// <param name="diagnostic">The engine's diagnostic.</param>
        /// <returns>
        ///     The pointer and span of the member the select item at fault came from; the clause's
        ///     owner with no span for anything else.
        /// </returns>
        internal static (string Pointer, QueryexSpan Span) Locate(ReportClause select, QueryexDiagnostic diagnostic)
        {
            ArgumentNullException.ThrowIfNull(select);
            ArgumentNullException.ThrowIfNull(diagnostic);
            return diagnostic.Location is string location && Under(location, "Select")
                ? Overlong(select, diagnostic) ?? select.Locate(diagnostic.Span)
                : (select.Owner, default);
        }

        /// <summary>
        ///     Locates a composed clause past its length or token ceiling at the item that crosses the
        ///     ceiling: the item the author can shorten or move, since a shorter clause compiles.
        /// </summary>
        /// <param name="clause">The clause the diagnostic's location names.</param>
        /// <param name="diagnostic">The engine's diagnostic.</param>
        /// <returns>
        ///     The pointer and span of the member whose item crosses; null when the diagnostic is not
        ///     a composed clause's ceiling, or the token that crosses is in an item the usual way locates.
        /// </returns>
        private static (string Pointer, QueryexSpan Span)? Overlong(ReportClause clause, QueryexDiagnostic diagnostic)
        {
            // --- Past the length: the engine spans the whole clause, so the item is the one the ceiling falls in ---
            if (diagnostic.Code == ReportCompiler.MaxInputLength)
            {
                return diagnostic.Arguments.FirstOrDefault(static argument => argument.Key == "limit").Value is string text
                    && int.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out int limit)
                    ? clause.Crossing(limit)
                    : null;
            }

            // --- Past the tokens: a separator or the platform's text that crosses blames the next item of the document's ---
            return diagnostic.Code == ReportCompiler.MaxTokens && clause.Locate(diagnostic.Span) == (clause.Owner, default)
                ? clause.Crossing(diagnostic.Span.Start)
                : null;
        }

        /// <summary>The composed clause an engine location names.</summary>
        /// <param name="location">The location.</param>
        /// <returns>The clause; null for the filter, the group-level predicate and anything else.</returns>
        private ReportClause? Clause(string? location)
        {
            return location is null ? null
                : Under(location, "Select") ? _discovered
                : Under(location, "OrderBy") ? _orderBy
                : Under(location, "Measures") ? _measures
                : null;
        }

        /// <summary>Whether a location is a clause or one of its items.</summary>
        /// <param name="location">The location.</param>
        /// <param name="clause">The clause's name.</param>
        /// <returns>True when the location is the clause, or an item of it.</returns>
        private static bool Under(string location, string clause)
        {
            return location.StartsWith(clause, StringComparison.Ordinal)
                && (location.Length == clause.Length || location[clause.Length] == '[');
        }
    }

    /// <summary>The parts a plan is made of.</summary>
    /// <param name="Kind">The report's kind.</param>
    /// <param name="Root">The report's root.</param>
    /// <param name="QueryexVersion">The Queryex version of the document's expressions.</param>
    /// <param name="ContentSlot">The content slot the plan is for, 1 to 3.</param>
    /// <param name="Select">The select list.</param>
    /// <param name="Discovered">
    ///     The select list with the items of the attributes a tree's members carry after it, as
    ///     discovery reads it: its text starts with the select's, so it locates both.
    /// </param>
    /// <param name="Aggregate">Whether the statement groups.</param>
    /// <param name="Filter">The document's row filter; null for none.</param>
    /// <param name="Having">The document's group-level predicate; null for none.</param>
    /// <param name="HavingPointer">The group-level predicate's pointer.</param>
    /// <param name="OrderBy">The ordering; null for none.</param>
    /// <param name="Measures">The measures; null for none.</param>
    /// <param name="Totals">Whether a summary shows a totals row.</param>
    /// <param name="Top">The report's top; null for none.</param>
    /// <param name="Terms">The planned terms, in result order.</param>
    /// <param name="Identity">A list's row identity; null for the other kinds.</param>
    /// <param name="Discovery">What the clauses refer to.</param>
    /// <param name="ReadersOrder">Whether the server orders the rows of a list, a summary or a chart by a text or a name in one of several languages.</param>
    /// <param name="DefaultTake">The take of a page that names none.</param>
    /// <param name="ChartProbe">A chart's take without a top.</param>
    /// <param name="PivotProbe">A pivot leaf statement's take.</param>
    /// <param name="Complete">Whether every term of the document is planned and discovery read every text.</param>
    /// <param name="ReadInFull">Whether discovery read every text, no ceiling stopping it.</param>
    /// <param name="Cube">A pivot's layout among its rows' columns; null for the other kinds.</param>
    /// <param name="Members">A pivot's member statements, one per tree dimension; empty for the other kinds.</param>
    internal sealed record ReportPlanParts(
        ReportKind Kind,
        EntityDescriptor Root,
        int QueryexVersion,
        int ContentSlot,
        ReportClause Select,
        ReportClause Discovered,
        bool Aggregate,
        string? Filter,
        string? Having,
        string HavingPointer,
        ReportClause? OrderBy,
        ReportClause? Measures,
        bool Totals,
        int? Top,
        IReadOnlyList<ReportPlannedTerm> Terms,
        ReportPlanIdentity? Identity,
        DiscoveryResult Discovery,
        bool ReadersOrder,
        int DefaultTake,
        int ChartProbe,
        int PivotProbe,
        bool Complete,
        bool ReadInFull,
        CubeLayout? Cube,
        IReadOnlyList<ReportMemberPlan> Members);

    /// <summary>One run's statement of a plan.</summary>
    /// <param name="Plan">The plan.</param>
    /// <param name="Spec">The statement.</param>
    /// <param name="Probe">Whether the take is one past what the page shows, so an extra row proves there are more.</param>
    /// <param name="CountCap">The most rows a count reports: the report's top; null for none.</param>
    /// <param name="Measured">Whether the statement carries the measures, whose partial columns follow the select items.</param>
    /// <param name="Restricted">Whether the statement joins a viewer's filter to the document's.</param>
    internal sealed record ReportStatement(ReportPlan Plan, QuerySpec Spec, bool Probe, int? CountCap, bool Measured, bool Restricted)
    {
        /// <summary>Locates a diagnostic of this statement in the document, as a problem.</summary>
        /// <param name="diagnostic">The engine's diagnostic.</param>
        /// <returns>The problem.</returns>
        public ReportProblem Problem(QueryexDiagnostic diagnostic)
        {
            return Plan.Problem(diagnostic, Restricted);
        }
    }

    // Spec 0033 §8.5 step 5: a tree dimension's members come from a statement over the tree entity
    // with no row filter. Its key and its parent's key are structural; its display columns are the
    // tree's related projection, which any viewer may read through a navigation; its attributes are
    // the document's, made relative to the tree. Because the statement reads them on every node,
    // the ones the viewer's filter hides included, §8.2's "a report never widens access" decides
    // over step 5's "like every other path": every run checks their paths as a navigation into the
    // tree reads them, under the viewer's own decision on the tree entity, with no child surface's
    // owner counting as the root. The cube builder keeps only the nodes a leaf row needs.
    /// <summary>A pivot's member statement: one tree's nodes, each with its parent, its display columns and its attributes.</summary>
    /// <param name="Root">The tree entity.</param>
    /// <param name="Select">
    ///     The select list: the node's key, its parent's key, its display columns, then each attribute's
    ///     items made relative to the tree; owned by the dimension's member.
    /// </param>
    /// <param name="Under">The dimension's navigations from the report's root, which lead to the tree entity.</param>
    /// <param name="Reads">Every path the attributes' items read, from the tree entity, each at its attribute's text.</param>
    internal sealed record ReportMemberPlan(EntityDescriptor Root, ReportClause Select, IReadOnlyList<string> Under, IReadOnlyList<PathUse> Reads)
    {
        /// <summary>The statement: every node of the tree, unordered and with no row filter.</summary>
        public QuerySpec Spec { get; } = new() { Root = Root, Select = Select.Text };

        /// <summary>Locates a diagnostic of the statement in the document, as a problem.</summary>
        /// <param name="diagnostic">The engine's diagnostic.</param>
        /// <returns>The problem: <c>Report.InvalidExpression</c> at the attribute whose item is at fault, else at the dimension.</returns>
        public ReportProblem Problem(QueryexDiagnostic diagnostic)
        {
            (string pointer, QueryexSpan span) = ReportPlan.Locate(Select, diagnostic);
            return ReportPlan.Invalid(diagnostic, pointer, span);
        }
    }

    /// <summary>One planned term: what it reads, and the select items it occupies.</summary>
    /// <param name="Pointer">The term's pointer.</param>
    /// <param name="Role">The term's role in its kind's statement.</param>
    /// <param name="Kind">The term's kind.</param>
    /// <param name="Path">The resolved column key; null for an expression.</param>
    /// <param name="Expression">The expression's text; null for a path.</param>
    /// <param name="Aggregates">Whether an expression aggregates, read from its syntax; false for a path.</param>
    /// <param name="ReadsPath">Whether the term reads a path: a path always, an expression when it names one.</param>
    /// <param name="Ordinals">The select items the term occupies, in row-set order; empty for a term only the measures hold.</param>
    internal sealed record ReportPlannedTerm(
        string Pointer,
        ReportTermRole Role,
        ReportTermKind Kind,
        ReportPath? Path,
        string? Expression,
        bool Aggregates,
        bool ReadsPath,
        IReadOnlyList<int> Ordinals)
    {
        /// <summary>The pointer of the member whose text the term is: its <c>path</c> or its <c>expr</c>.</summary>
        public string Member => Pointer + (Path is null ? "/expr" : "/path");

        /// <summary>The text of the member: the path as written, or the expression.</summary>
        public string Text => Expression ?? string.Join('.', Path!.Segments);
    }

    /// <summary>The role a term plays in its kind's statement.</summary>
    internal enum ReportTermRole
    {
        /// <summary>A list's column: one row-level value per record.</summary>
        Column,

        /// <summary>A summary's column: a grouping key or a measure.</summary>
        Group,

        /// <summary>A chart's or a pivot's dimension: a grouping key.</summary>
        Dimension,

        /// <summary>A pivot's attribute: a detail of its dimension, read beside it.</summary>
        Attribute,

        /// <summary>A chart's or a pivot's measure: an aggregation.</summary>
        Measure,
    }

    /// <summary>How a list's row opens its record: where the ids sit among the select items.</summary>
    /// <param name="IdOrdinal">The root's id item.</param>
    /// <param name="Entity">The root entity.</param>
    /// <param name="OwnerIdOrdinal">A child root's top-level owner's id item; null for a top-level root.</param>
    /// <param name="OwnerEntity">A child root's top-level owner; null for a top-level root.</param>
    /// <param name="Collection">A child root's collection in its top-level owner, the one the link opens; null for a top-level root.</param>
    /// <param name="ChildIdOrdinal">A deeper root's id item of the child under its top-level owner; null otherwise.</param>
    internal sealed record ReportPlanIdentity(
        int IdOrdinal,
        string Entity,
        int? OwnerIdOrdinal,
        string? OwnerEntity,
        string? Collection,
        int? ChildIdOrdinal);

    /// <summary>One composed clause of a plan: its text and where each of its items came from.</summary>
    /// <param name="Text">The clause's text, its items separated by commas.</param>
    /// <param name="Owner">The pointer of what the clause composes, where a problem with no item of its own is reported.</param>
    /// <param name="Segments">The items' origins, in text order.</param>
    internal sealed record ReportClause(string Text, string Owner, IReadOnlyList<ReportSegment> Segments)
    {
        /// <summary>Locates a span of the clause's text in the document.</summary>
        /// <param name="span">The span.</param>
        /// <returns>
        ///     The pointer and span of the member the span falls within: the span itself within a
        ///     written expression, the whole member for an item derived from a path or for a span over
        ///     an item and the platform's text around it; the clause's owner with no span for platform
        ///     text, a span across items, or an empty span.
        /// </returns>
        public (string Pointer, QueryexSpan Span) Locate(QueryexSpan span)
        {
            foreach (ReportSegment segment in Segments)
            {
                if (span.Length == 0)
                {
                    break;
                }

                // --- Within the item: where in its member's text ---
                if (span.Start >= segment.Start && span.End <= segment.Start + segment.Length)
                {
                    return segment.Source switch
                    {
                        ReportSegmentSource.Written => (segment.Pointer, new QueryexSpan(span.Start - segment.Start, span.Length)),
                        ReportSegmentSource.Derived => (segment.Pointer, new QueryexSpan(0, segment.Extent)),
                        ReportSegmentSource.Platform or _ => (Owner, default),
                    };
                }

                // --- Over the item and what the platform wrote around it, such as the aggregate an attribute is read as: the whole member ---
                if (segment.Source != ReportSegmentSource.Platform
                    && span.Start >= segment.Start - segment.Before
                    && span.End <= segment.Start + segment.Length + segment.After)
                {
                    return (segment.Pointer, new QueryexSpan(0, segment.Extent));
                }
            }

            return (Owner, default);
        }

        /// <summary>The clause with more items after its own.</summary>
        /// <param name="items">The items: each one's text, whose text it is, its member and the member's text's length.</param>
        /// <returns>The longer clause; this one when there are no items.</returns>
        public ReportClause With(IReadOnlyList<(string Text, ReportSegmentSource Source, string Pointer, int Extent)> items)
        {
            ArgumentNullException.ThrowIfNull(items);
            if (items.Count == 0)
            {
                return this;
            }

            // --- Each item after a separator, its segment where its text starts ---
            StringBuilder text = new(Text);
            List<ReportSegment> segments = [.. Segments];
            foreach ((string item, ReportSegmentSource source, string pointer, int extent) in items)
            {
                if (text.Length > 0)
                {
                    _ = text.Append(", ");
                }

                segments.Add(new ReportSegment(text.Length, item.Length, pointer, source, extent, Before: 0, After: 0));
                _ = text.Append(item);
            }

            return this with { Text = text.ToString(), Segments = segments };
        }

        /// <summary>Locates the document's item that an offset of the clause's text falls in or before.</summary>
        /// <param name="offset">The offset, such as the clause's ceiling on its length.</param>
        /// <returns>
        ///     The pointer and the whole text of the member whose item is the first of the document's
        ///     to end past the offset, else of the document's last item; the clause's owner with no
        ///     span when it holds only the platform's items.
        /// </returns>
        public (string Pointer, QueryexSpan Span) Crossing(int offset)
        {
            // The platform's items, such as the identity columns, are no member an author could shorten.
            ReportSegment? found = null;
            foreach (ReportSegment segment in Segments)
            {
                if (segment.Source == ReportSegmentSource.Platform)
                {
                    continue;
                }

                found = segment;
                if (segment.Start + segment.Length > offset)
                {
                    break;
                }
            }

            return found is ReportSegment item ? (item.Pointer, new QueryexSpan(0, item.Extent)) : (Owner, default);
        }

        /// <summary>A clause's text with its items, for a test or a log.</summary>
        /// <returns>The text.</returns>
        public override string ToString()
        {
            return string.Create(CultureInfo.InvariantCulture, $"{Text} ({Segments.Count} items)");
        }
    }

    /// <summary>Where one item of a composed clause came from.</summary>
    /// <param name="Start">The item's start in the clause's text.</param>
    /// <param name="Length">The item's length, its direction left out.</param>
    /// <param name="Pointer">The member the item came from.</param>
    /// <param name="Source">Whether the item is the member's text, derived from it, or the platform's.</param>
    /// <param name="Extent">The member's text's length, which a derived item's problems span.</param>
    /// <param name="Before">The length of the platform's text written just before the item, such as an aggregate's name and parenthesis.</param>
    /// <param name="After">The length of the platform's text written just after the item, such as a closing parenthesis or a direction.</param>
    internal readonly record struct ReportSegment(int Start, int Length, string Pointer, ReportSegmentSource Source, int Extent, int Before, int After);

    /// <summary>Whose text an item of a composed clause is.</summary>
    internal enum ReportSegmentSource
    {
        /// <summary>The member's own text, verbatim: a span within the item is a span within the member.</summary>
        Written,

        /// <summary>Text the platform derived from the member, such as a path's columns: a problem spans the whole member.</summary>
        Derived,

        /// <summary>The platform's own text, such as an identity column or a default ordering.</summary>
        Platform,
    }
}
