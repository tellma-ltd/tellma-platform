// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Data.Queries;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    /// <summary>One document's check.</summary>
    internal sealed partial class ReportValidator
    {
        /// <summary>What a checked term reads, as the display and role rules need it.</summary>
        /// <param name="Kind">The term's kind.</param>
        /// <param name="Type">The term's type; null when it is not known (a navigation, or an expression that does not type).</param>
        /// <param name="NamedEnum">The named enum a value path draws from; null for none.</param>
        /// <param name="Outermost">An expression's outermost form; null for a path.</param>
        /// <param name="Aggregates">Whether an expression aggregates: false for a path, null when the expression does not type.</param>
        /// <param name="Path">The resolved column key; null for an expression.</param>
        private sealed record TermInfo(
            ReportTermKind Kind,
            QueryexType? Type,
            string? NamedEnum,
            QueryexOutermost? Outermost,
            bool? Aggregates,
            ReportPath? Path);

        /// <summary>
        ///     One document's check: the rules in document order, the parameters' inference, the
        ///     compile check, and the normalized document.
        /// </summary>
        /// <param name="validator">The validator, whose collaborators the rules read.</param>
        /// <param name="map">The tenant's query schema with its metadata.</param>
        /// <param name="rootName">The report's root, as stored.</param>
        /// <param name="kind">The report's kind.</param>
        /// <param name="document">The bound document.</param>
        /// <param name="before">The stored form the save replaces, and its Queryex version; null for a new report.</param>
        private sealed partial class Run(
            ReportValidator validator,
            QueryexSchemaMap map,
            string rootName,
            ReportKind kind,
            ReportDocument document,
            (ReportDocument Document, int QueryexVersion)? before)
        {
            /// <summary>The problems found so far.</summary>
            private readonly List<ReportProblem> _problems = [];

            /// <summary>The parameters whose key and type are valid, declared to type the expressions.</summary>
            private readonly List<QueryexParameterDeclaration> _declarations = [];

            /// <summary>The root's descriptor; null when the root is not a queryable entity.</summary>
            private EntityDescriptor? _root;

            /// <summary>The document as written; normalized once every rule passes.</summary>
            public ReportDocument Document { get; private set; } = document;

            /// <summary>The problems found.</summary>
            public IReadOnlyList<ReportProblem> Problems => _problems;

            /// <summary>Whether normalizing changed the document.</summary>
            public bool Changed { get; private set; }

            /// <summary>Runs every rule.</summary>
            public void Check()
            {
                CheckRoot();

                // --- What the expressions reference, read from the planned statement; then the parameters, typed by it ---
                Plan();
                CheckParameters();
                CheckReferences();
                CheckDefaults();

                // --- The kind block, when the document holds the one the kind names ---
                if (CheckKindBlocks())
                {
                    switch (kind)
                    {
                        case ReportKind.List:
                            CheckList(Document.List!);
                            break;
                        case ReportKind.Summary:
                            CheckSummary(Document.Summary!);
                            break;
                        case ReportKind.Pivot:
                            CheckPivot(Document.Pivot!);
                            break;
                        case ReportKind.Chart:
                            CheckChart(Document.Chart!);
                            break;
                        default:
                            throw new InvalidOperationException($"The report kind {kind} has no block.");
                    }
                }

                CheckDrillColumns();

                // --- Rule 5: the statement a run compiles, with every referenced parameter declared ---
                CheckCompile();

                // --- The stored form, once the document as written passes: every pointer names what its author wrote ---
                if (_problems.Count == 0)
                {
                    Normalize();
                }
            }

            /// <summary>Runs the parameters' rules alone, for parameters declared in code rather than in a document.</summary>
            public void CheckDeclaredParameters()
            {
                CheckParameters();
            }

            /// <summary>The root is a stack that serves queries, or a child query surface.</summary>
            private void CheckRoot()
            {
                bool queryable = (validator._stacks.Find(rootName) is StackDescriptor stack && (stack.Operations & StackOperations.Query) != 0)
                    || validator._stacks.FindChildQuery(rootName) is not null;
                _root = queryable ? map.Schema.FindEntity(rootName) : null;
                if (_root is null)
                {
                    Add(ReportValidationCodes.UnknownRoot, string.Empty, ("root", rootName));
                }
            }

            /// <summary>
            ///     Stores each term's expression that is lexically a bare path to a value as that path,
            ///     when the path renders it alike; and the parameters as the expressions use them: each
            ///     type in its canonical spelling, an absent type and entity inferred, an unreferenced
            ///     parameter removed and a referenced one the list lacks added.
            /// </summary>
            private void Normalize()
            {
                ReportDocument written = Document;
                ReportDocument normalized = Rewritten(written) with { Parameters = NormalizedParameters(written.Parameters) };

                // An unchanged list or term is the same instance, so only a change makes the records differ.
                if (!Equals(normalized, written))
                {
                    Changed = true;
                    Document = normalized;
                }
            }

            /// <summary>A document with each term's bare-path expression stored as its path.</summary>
            /// <param name="written">The document.</param>
            /// <returns>The document; its blocks' unchanged lists and terms the same instances.</returns>
            private ReportDocument Rewritten(ReportDocument written)
            {
                return written with
                {
                    List = written.List is ReportList list ? list with { Columns = Each(list.Columns, Term) } : null,
                    Summary = written.Summary is ReportSummary summary ? summary with { Columns = Each(summary.Columns, Term) } : null,
                    Pivot = written.Pivot is ReportPivot pivot
                        ? pivot with { Rows = Each(pivot.Rows, Term), Columns = Each(pivot.Columns, Term), Measures = Each(pivot.Measures, Term) }
                        : null,
                    Chart = written.Chart is ReportChart chart
                        ? chart with { Dimensions = Each(chart.Dimensions, Term), Measure = chart.Measure is null ? chart.Measure! : Term(chart.Measure) }
                        : null,
                };
            }

            /// <summary>
            ///     A term, its bare-path expression stored as its path, and its attributes likewise.
            ///     An expression stays one when its path would read otherwise: a navigation, text,
            ///     image or file column, or a value the path displays differently, such as an enum.
            /// </summary>
            /// <typeparam name="TTerm">The term's type.</typeparam>
            /// <param name="term">The term.</param>
            /// <returns>The term; itself when nothing changed.</returns>
            private TTerm Term<TTerm>(TTerm term)
                where TTerm : ReportTerm
            {
                ReportTerm normalized = term;
                if (term is { Path: null, Expr: string expression }
                    && _root is not null
                    && validator._engine.Outermost(expression, QueryexProfiles.ReportLimits) is { Path: [_, ..] segments }
                    && segments.All(static segment => Identifier().IsMatch(segment))
                    && string.Join('.', segments) is string path
                    && ReportPath.Resolve(map, _root, path, validator._enums) is { Kind: ReportTermKind.Value } value
                    && RendersAlike(term, value, validator._engine.Outermost(expression, QueryexProfiles.ReportLimits)))
                {
                    normalized = normalized with { Path = path, Expr = null };
                }

                if (normalized is ReportDimension { Attributes: IReadOnlyList<ReportTerm> attributes } dimension)
                {
                    IReadOnlyList<ReportTerm>? rewritten = Each(attributes, Term);
                    if (!ReferenceEquals(rewritten, attributes))
                    {
                        normalized = dimension with { Attributes = rewritten };
                    }
                }

                return (TTerm)normalized;
            }

            /// <summary>Whether a value path renders a term as its bare-path expression does.</summary>
            /// <param name="term">The term, as written.</param>
            /// <param name="value">The path the expression names.</param>
            /// <param name="outermost">The expression's outermost form.</param>
            /// <returns>True when the display and format in effect are the same under either.</returns>
            private static bool RendersAlike(ReportTerm term, ReportPath value, QueryexOutermost? outermost)
            {
                // A bare column reads the column's own scale, so only what the path infers (an enum) can differ.
                return ReportDisplays.Effective(ReportTermKind.Value, value.Type, value.Scale, value.NamedEnum, null, term.Display, term.Format)
                    == ReportDisplays.Effective(ReportTermKind.Expression, value.Type, value.Scale, null, outermost, term.Display, term.Format);
            }

            /// <summary>A parameter with its type in its canonical spelling.</summary>
            /// <param name="parameter">The parameter.</param>
            /// <returns>The parameter; itself when its type is already canonical or no type.</returns>
            private static ReportParameter CanonicalType(ReportParameter parameter)
            {
                return parameter.Type is string written
                    && ParameterType(written) is (string canonical, _)
                    && !string.Equals(canonical, written, StringComparison.Ordinal)
                    ? parameter with { Type = canonical }
                    : parameter;
            }

            /// <summary>Normalizes each item of a list, keeping the list when none changed.</summary>
            /// <typeparam name="T">The items' type.</typeparam>
            /// <param name="items">The list; null for none.</param>
            /// <param name="normalize">Normalizes one item, returning it when nothing changes.</param>
            /// <returns>The list, or a new one when an item changed.</returns>
            [return: NotNullIfNotNull(nameof(items))]
            private static IReadOnlyList<T>? Each<T>(IReadOnlyList<T>? items, Func<T, T> normalize)
                where T : class
            {
                if (items is null)
                {
                    return null;
                }

                // A null item stays for the rules to refuse.
                T[] normalized = [.. items.Select(item => item is null ? item! : normalize(item))];
                return normalized.Where((item, index) => !ReferenceEquals(item, items[index])).Any() ? normalized : items;
            }

            /// <summary>The document holds exactly the block the kind names.</summary>
            /// <returns>True when it holds that block.</returns>
            private bool CheckKindBlocks()
            {
                string expected = BlockName(kind);
                (ReportKind Kind, bool Present)[] blocks =
                [
                    (ReportKind.List, Document.List is not null),
                    (ReportKind.Summary, Document.Summary is not null),
                    (ReportKind.Pivot, Document.Pivot is not null),
                    (ReportKind.Chart, Document.Chart is not null),
                ];

                // The missing block first, at the document; then each other kind's, at its own pointer.
                bool found = blocks.Any(block => block.Kind == kind && block.Present);
                if (!found)
                {
                    Add(ReportValidationCodes.KindMismatch, string.Empty, ("kind", expected));
                }

                foreach ((ReportKind other, bool present) in blocks)
                {
                    if (other != kind && present)
                    {
                        Add(ReportValidationCodes.KindMismatch, "/" + BlockName(other), ("kind", expected));
                    }
                }

                return found;
            }

            /// <summary>A list block's rules: its columns, ordering and top.</summary>
            /// <param name="list">The block.</param>
            private void CheckList(ReportList list)
            {
                const string At = "/list";
                if (Count(At + "/columns", list.Columns, 1, MaxListColumns))
                {
                    for (int index = 0; index < list.Columns.Count; index++)
                    {
                        _ = CheckTerm(list.Columns[index], Child(At + "/columns", index), inList: true);
                    }
                }

                CheckOrders(At + "/orderBy", list.OrderBy, list.Columns?.Count);
                CheckTop(At + "/top", list.Top, MaxListTop);
            }

            /// <summary>A summary block's rules: its terms, ordering, top and totals.</summary>
            /// <param name="summary">The block.</param>
            private void CheckSummary(ReportSummary summary)
            {
                const string At = "/summary";
                List<TermInfo?> terms = [];
                if (Count(At + "/columns", summary.Columns, 1, MaxSummaryColumns))
                {
                    for (int index = 0; index < summary.Columns.Count; index++)
                    {
                        terms.Add(CheckTerm(summary.Columns[index], Child(At + "/columns", index), inList: false));
                    }
                }

                CheckOrders(At + "/orderBy", summary.OrderBy, summary.Columns?.Count);
                CheckTop(At + "/top", summary.Top, MaxGroupedTop);

                // Rule 6: a totals row totals measures. Only judged when every term typed: a term
                // that did not is reported by the compile check, and may be the measure.
                if (summary.Totals == true
                    && terms.Count > 0
                    && terms.All(static term => term?.Aggregates is not null)
                    && !terms.Any(static term => term!.Aggregates == true))
                {
                    Add(ReportValidationCodes.TotalsNeedMeasure, At + "/totals");
                }
            }

            /// <summary>A pivot block's rules: its axes, attributes and measures.</summary>
            /// <param name="pivot">The block.</param>
            private void CheckPivot(ReportPivot pivot)
            {
                const string At = "/pivot";
                bool rows = Count(At + "/rows", pivot.Rows, 0, MaxPivotRows);
                bool columns = Count(At + "/columns", pivot.Columns, 0, MaxPivotColumns);
                bool measures = Count(At + "/measures", pivot.Measures, 1, MaxPivotMeasures);
                if (rows && columns && pivot.Rows.Count == 0 && pivot.Columns.Count == 0)
                {
                    Add(ReportValidationCodes.TermCount, At, ("count", 0), ("min", 1), ("max", MaxPivotRows + MaxPivotColumns));
                }

                // --- The row dimensions; attributes only when there is exactly one ---
                if (rows)
                {
                    for (int index = 0; index < pivot.Rows.Count; index++)
                    {
                        string pointer = Child(At + "/rows", index);
                        TermInfo? dimension = CheckTerm(pivot.Rows[index], pointer, inList: false);
                        if (pivot.Rows.Count == 1)
                        {
                            CheckAttributes(pivot.Rows[index], dimension, pointer);
                        }
                        else
                        {
                            NoAttributes(pivot.Rows[index], pointer);
                        }
                    }
                }

                // --- The column dimensions, which take no attributes ---
                if (columns)
                {
                    for (int index = 0; index < pivot.Columns.Count; index++)
                    {
                        string pointer = Child(At + "/columns", index);
                        _ = CheckTerm(pivot.Columns[index], pointer, inList: false);
                        NoAttributes(pivot.Columns[index], pointer);
                    }
                }

                if (measures)
                {
                    for (int index = 0; index < pivot.Measures.Count; index++)
                    {
                        _ = CheckTerm(pivot.Measures[index], Child(At + "/measures", index), inList: false);
                    }
                }
            }

            /// <summary>A chart block's rules: its dimensions per type, its numeric measure, and its top.</summary>
            /// <param name="chart">The block.</param>
            private void CheckChart(ReportChart chart)
            {
                const string At = "/chart";

                // --- Rule 9: the dimensions the type takes ---
                if (Required(At + "/dimensions", chart.Dimensions))
                {
                    (int min, int max) = chart.Type switch
                    {
                        ReportChartType.Pie or ReportChartType.Doughnut => (1, 1),
                        ReportChartType.Card => (0, 0),
                        ReportChartType.Column or ReportChartType.Bar or ReportChartType.Line or ReportChartType.Area => (1, 2),
                        _ => throw new InvalidOperationException($"The chart type {chart.Type} takes no known dimensions."),
                    };
                    if (chart.Dimensions.Count < min || chart.Dimensions.Count > max)
                    {
                        string? type = JsonSerializer.SerializeToElement(chart.Type, TellmaJson.Options).GetString();
                        Add(ReportValidationCodes.ChartDimensions, At + "/dimensions", ("type", type), ("count", chart.Dimensions.Count), ("min", min), ("max", max));
                    }

                    for (int index = 0; index < chart.Dimensions.Count; index++)
                    {
                        string pointer = Child(At + "/dimensions", index);
                        _ = CheckTerm(chart.Dimensions[index], pointer, inList: false);
                        NoAttributes(chart.Dimensions[index], pointer);
                    }
                }

                // --- The one measure: numeric, with a display an axis can plot ---
                if (Required(At + "/measure", chart.Measure)
                    && CheckTerm(chart.Measure, At + "/measure", inList: false) is TermInfo measure)
                {
                    CheckChartMeasure(chart.Measure, measure);
                }

                CheckTop(At + "/top", chart.Top, MaxGroupedTop);

                // --- The options' thresholds ---
                IReadOnlyList<ReportThreshold>? thresholds = chart.Options?.Thresholds;
                for (int index = 0; index < (thresholds?.Count ?? 0); index++)
                {
                    _ = Required(Child(At + "/options/thresholds", index), thresholds![index]);
                }
            }

            /// <summary>A chart's measure is numeric, with a display an axis can plot.</summary>
            /// <param name="term">The measure.</param>
            /// <param name="measure">What it reads.</param>
            private void CheckChartMeasure(ReportTerm term, TermInfo measure)
            {
                const string At = "/chart/measure";
                if (measure.Kind is ReportTermKind.Navigation or ReportTermKind.Image or ReportTermKind.File
                    || (measure.Type is QueryexType type && type != QueryexType.QxNumeric))
                {
                    Add(ReportValidationCodes.ChartMeasureNotNumeric, At, ("type", Spelling(measure.Type)));
                    return;
                }

                // A display the type does not take was reported with the term; a numeric display
                // that labels values cannot be plotted.
                (ReportDisplay? display, _) = ReportDisplays.Effective(measure.Kind, measure.Type, null, measure.NamedEnum, measure.Outermost, term.Display, term.Format);
                if (measure.Type == QueryexType.QxNumeric
                    && display is ReportDisplay effective
                    && ReportDisplays.TermTakes(QueryexType.QxNumeric, effective)
                    && effective is not (ReportDisplay.Number or ReportDisplay.Integer or ReportDisplay.Percent))
                {
                    Add(
                        ReportValidationCodes.DisplayIncompatible,
                        term.Display is null ? At : At + "/display",
                        ("display", Spelling(effective)),
                        ("type", Spelling(measure.Type)));
                }
            }

            /// <summary>Rules 4, 7 and 11 for one term: its path or expression, its tree and its display.</summary>
            /// <param name="term">The term; null when the document holds a null.</param>
            /// <param name="pointer">The term's pointer.</param>
            /// <param name="inList">Whether the term is a list's column, the one place images and files appear.</param>
            /// <returns>What the term reads; null when it reads nothing the rules can judge.</returns>
            private TermInfo? CheckTerm(ReportTerm? term, string pointer, bool inList)
            {
                if (!Required(pointer, term))
                {
                    return null;
                }

                CheckLabels(pointer, term.Label1, term.Label2, term.Label3);

                // --- Exactly one of a path and an expression ---
                if (term.Path is not null && term.Expr is not null)
                {
                    Add(ReportValidationCodes.UnknownMember, pointer + "/expr");
                    return null;
                }

                if (term.Path is null && term.Expr is null)
                {
                    Add(ReportValidationCodes.UnknownMember, pointer);
                    return null;
                }

                // --- A path: a column key of the root; an image or file only in a list ---
                TermInfo info;
                if (term.Path is string path)
                {
                    if (_root is null)
                    {
                        return null;
                    }

                    if (ReportPath.Resolve(map, _root, path, validator._enums) is not ReportPath resolved)
                    {
                        Add(ReportValidationCodes.UnknownPath, pointer + "/path", ("path", path));
                        return null;
                    }

                    if (resolved.Kind is ReportTermKind.Image or ReportTermKind.File && !inList)
                    {
                        Add(ReportValidationCodes.BlobTermNotInList, pointer + "/path", ("path", path));
                    }

                    info = new TermInfo(resolved.Kind, resolved.Type, resolved.NamedEnum, Outermost: null, Aggregates: false, resolved);
                }

                // --- An expression: typed when it can be, its outermost form read from its syntax ---
                else
                {
                    string expression = term.Expr!;
                    (QueryexType? type, bool? aggregates) = TypeOf(expression);
                    info = new TermInfo(ReportTermKind.Expression, type, NamedEnum: null, validator._engine.Outermost(expression, QueryexProfiles.ReportLimits), aggregates, Path: null);
                }

                CheckTermDisplay(term, pointer, info);

                // --- Rule 7: a tree only on a navigation to a tree entity ---
                if (term is ReportDimension { Tree: true } && info.Path?.IsTree != true)
                {
                    Add(ReportValidationCodes.NotATree, pointer + "/tree");
                }

                return info;
            }

            /// <summary>Types an expression term under the declared parameters: as a row-level value, else as a group-level one.</summary>
            /// <param name="expression">The expression.</param>
            /// <returns>Its type and whether it aggregates; both null when it does not type, which the compile check reports.</returns>
            private (QueryexType? Type, bool? Aggregates) TypeOf(string expression)
            {
                if (_root is null)
                {
                    return (null, null);
                }

                foreach (QueryexMode mode in (ReadOnlySpan<QueryexMode>)[QueryexMode.Value, QueryexMode.Aggregate])
                {
                    QueryexResult<ValidatedExpression> result = validator._engine.Validate(expression, new ValidationOptions
                    {
                        Schema = map.Schema,
                        Root = _root,
                        Mode = mode,
                        QueryexVersion = QueryexLanguage.Version,
                        Parameters = _declarations,
                        HasGroupingKeys = mode == QueryexMode.Aggregate,
                        Limits = QueryexProfiles.ReportLimits,
                    });
                    if (result.Value is { Items: [ValidatedItem item] })
                    {
                        return (item.Type, item.UsesAggregation);
                    }
                }

                return (null, null);
            }

            /// <summary>A term's display and format suit what it reads.</summary>
            /// <param name="term">The term.</param>
            /// <param name="pointer">The term's pointer.</param>
            /// <param name="info">What the term reads.</param>
            private void CheckTermDisplay(ReportTerm term, string pointer, TermInfo info)
            {
                // --- Navigation, text, image and file terms take no override ---
                if (info.Kind is ReportTermKind.Navigation or ReportTermKind.Image or ReportTermKind.File or ReportTermKind.Text)
                {
                    RefuseOverride(pointer, term.Display, term.Format, info.Type);
                    return;
                }

                (ReportDisplay? display, ReportFormat? format) = ReportDisplays.Effective(info.Kind, info.Type, null, info.NamedEnum, info.Outermost, term.Display, term.Format);
                CheckDisplay(pointer, info.Type, term.Display, display, term.Format, format, parameter: false);
            }

            /// <summary>Refuses a display and a format where none is taken.</summary>
            /// <param name="pointer">The owner's pointer.</param>
            /// <param name="display">The stated display.</param>
            /// <param name="format">The stated format.</param>
            /// <param name="type">The owner's type, when known.</param>
            private void RefuseOverride(string pointer, ReportDisplay? display, ReportFormat? format, QueryexType? type)
            {
                if (display is not null)
                {
                    Add(ReportValidationCodes.DisplayIncompatible, pointer + "/display", ("display", Spelling(display)), ("type", Spelling(type)));
                }

                if (format is not null)
                {
                    Add(ReportValidationCodes.DisplayIncompatible, pointer + "/format", ("display", Spelling(display)), ("type", Spelling(type)));
                }
            }

            /// <summary>
            ///     A stated display suits the type; each format member suits the type and the display
            ///     in effect; an enum display has exactly one source of labels, and neither source
            ///     appears without it.
            /// </summary>
            /// <param name="pointer">The owner's pointer.</param>
            /// <param name="type">The owner's type; null when it is not known, which skips the rules that need it.</param>
            /// <param name="stated">The stated display.</param>
            /// <param name="effective">The display in effect; null when it is not known.</param>
            /// <param name="statedFormat">The stated format.</param>
            /// <param name="effectiveFormat">The format in effect.</param>
            /// <param name="parameter">Whether the owner is a parameter, which takes a parameter's displays.</param>
            private void CheckDisplay(
                string pointer,
                QueryexType? type,
                ReportDisplay? stated,
                ReportDisplay? effective,
                ReportFormat? statedFormat,
                ReportFormat? effectiveFormat,
                bool parameter)
            {
                // --- The stated display suits the type; past a refusal, the format is not judged against it ---
                if (stated is ReportDisplay display
                    && type is QueryexType known
                    && !(parameter ? ReportDisplays.ParameterTakes(known, display) : ReportDisplays.TermTakes(known, display)))
                {
                    Add(ReportValidationCodes.DisplayIncompatible, pointer + "/display", ("display", Spelling(display)), ("type", Spelling(type)));
                    return;
                }

                // --- Each stated format member ---
                if (statedFormat is ReportFormat format)
                {
                    CheckFormat(pointer + "/format", type, effective, format, parameter);
                }

                // --- An enum display's one source of labels, stated or inferred ---
                if (effective == ReportDisplay.Enum)
                {
                    if (statedFormat is { Enum: not null, Choices: not null })
                    {
                        Add(ReportValidationCodes.EnumSourceInvalid, pointer + "/format");
                    }
                    else if (effectiveFormat is null or { Enum: null, Choices: null })
                    {
                        Add(ReportValidationCodes.EnumSourceInvalid, stated is null ? pointer : pointer + "/display");
                    }
                }
            }

            /// <summary>Each stated format member suits the type and the display in effect.</summary>
            /// <param name="at">The format's pointer.</param>
            /// <param name="type">The owner's type; null when it is not known.</param>
            /// <param name="effective">The display in effect; null when it is not known.</param>
            /// <param name="format">The stated format.</param>
            /// <param name="parameter">Whether the owner is a parameter.</param>
            private void CheckFormat(string at, QueryexType? type, ReportDisplay? effective, ReportFormat format, bool parameter)
            {
                bool numeric = type is null or QueryexType.QxNumeric;

                // --- The numeric members: decimals within 0–6, and grouping ---
                if (format.Decimals is int decimals && (decimals < ReportDisplays.MinDecimals || decimals > ReportDisplays.MaxDecimals || !numeric))
                {
                    Incompatible(at + "/decimals", effective, type);
                }

                if (format.Grouping is not null && !numeric)
                {
                    Incompatible(at + "/grouping", effective, type);
                }

                // --- The date style: a term's date types, a parameter's dates ---
                if (format.DateStyle is not null
                    && type is QueryexType dated
                    && !(parameter ? dated == QueryexType.QxDate : dated is QueryexType.QxDate or QueryexType.QxDateTime or QueryexType.QxDateTimeOffset))
                {
                    Incompatible(at + "/dateStyle", effective, type);
                }

                // --- The calendar: one of the vocabulary's, under a display that renders one ---
                if (format.Calendar is string calendar)
                {
                    if (!ReportDisplays.Calendars.Contains(calendar))
                    {
                        Add(ReportValidationCodes.UnknownMember, at + "/calendar");
                    }
                    else if (effective is ReportDisplay shown
                        && !(parameter
                            ? shown is ReportDisplay.MonthName or ReportDisplay.Date
                            : shown is ReportDisplay.MonthName or ReportDisplay.Month or ReportDisplay.Quarter or ReportDisplay.Year))
                    {
                        Incompatible(at + "/calendar", effective, type);
                    }
                }

                // --- The sources of labels: only under an enum display; a named enum only on text ---
                if (format.Enum is string named)
                {
                    if (effective != ReportDisplay.Enum)
                    {
                        Add(ReportValidationCodes.EnumSourceInvalid, at + "/enum");
                    }
                    else if (type is QueryexType text && text != QueryexType.QxString)
                    {
                        Incompatible(at + "/enum", effective, type);
                    }
                    else if (!KnownEnum(named))
                    {
                        Add(ReportValidationCodes.UnknownEnum, at + "/enum", ("enum", named));
                    }
                }

                if (format.Choices is IReadOnlyList<ReportChoice> choices)
                {
                    if (effective != ReportDisplay.Enum)
                    {
                        Add(ReportValidationCodes.EnumSourceInvalid, at + "/choices");
                    }
                    else
                    {
                        CheckChoices(at + "/choices", type, choices);
                    }
                }
            }

            /// <summary>
            ///     1–100 choices, each with labels of at most 255 characters and a value that
            ///     converts to the type and repeats no other's (a number as a decimal, text ignoring case).
            /// </summary>
            /// <param name="at">The choices' pointer.</param>
            /// <param name="type">The owner's type; null when it is not known, which checks only that each value is a scalar.</param>
            /// <param name="choices">The choices.</param>
            private void CheckChoices(string at, QueryexType? type, IReadOnlyList<ReportChoice> choices)
            {
                if (choices.Count is 0 or > MaxChoices)
                {
                    Add(ReportValidationCodes.ChoiceInvalid, at);
                    return;
                }

                HashSet<decimal> numbers = [];
                HashSet<string> texts = new(StringComparer.OrdinalIgnoreCase);
                HashSet<bool> flags = [];
                for (int index = 0; index < choices.Count; index++)
                {
                    string pointer = Child(at, index);
                    ReportChoice? choice = choices[index];
                    if (!Required(pointer, choice))
                    {
                        continue;
                    }

                    // A value is a scalar whatever the type, so one that is not yet known still takes none other.
                    bool valid = Fits(choice.Label1) && Fits(choice.Label2) && Fits(choice.Label3)
                        && choice.Value.ValueKind is JsonValueKind.String or JsonValueKind.Number or JsonValueKind.True or JsonValueKind.False
                        && type switch
                        {
                            QueryexType.QxNumeric => Number(choice.Value) is decimal number && numbers.Add(number),
                            QueryexType.QxString => choice.Value.ValueKind == JsonValueKind.String && texts.Add(choice.Value.GetString()!),
                            QueryexType.QxBool => choice.Value.ValueKind is JsonValueKind.True or JsonValueKind.False && flags.Add(choice.Value.GetBoolean()),

                            // Not known, or a type that takes no enum display, which was refused as such.
                            QueryexType.QxDate or QueryexType.QxDateTime or QueryexType.QxDateTimeOffset or QueryexType.QxGuid
                                or QueryexType.QxHierarchyId or QueryexType.QxGeography or null => true,
                            _ => true,
                        };
                    if (!valid)
                    {
                        Add(ReportValidationCodes.ChoiceInvalid, pointer, ("index", index));
                    }
                }
            }

            /// <summary>
            ///     A pivot's row dimension's attributes: each a term whose paths start with the
            ///     dimension's own, and, unless the row is a tree, of a type whose values have an order.
            /// </summary>
            /// <param name="dimension">The dimension.</param>
            /// <param name="info">What the dimension reads; null when it is not valid, which skips the paths.</param>
            /// <param name="pointer">The dimension's pointer.</param>
            private void CheckAttributes(ReportDimension? dimension, TermInfo? info, string pointer)
            {
                if (dimension?.Attributes is not IReadOnlyList<ReportTerm> attributes)
                {
                    return;
                }

                // A tree's members carry its attributes; any other row shows the greatest of an attribute's values beside its key.
                bool tree = dimension.Tree != false && info?.Path is { IsTree: true };
                for (int index = 0; index < attributes.Count; index++)
                {
                    string at = Child(pointer + "/attributes", index);
                    if (CheckTerm(attributes[index], at, inList: false) is not TermInfo attribute)
                    {
                        continue;
                    }

                    if (info is not null && !OfDimension(info, attribute, attributes[index]))
                    {
                        Add(ReportValidationCodes.AttributeNotOfDimension, at);
                    }
                    else if (!tree && attribute.Type is QueryexType.QxGuid or QueryexType.QxGeography)
                    {
                        // The engine orders neither identifiers nor spatial values, so it would refuse the attribute's max() as the statement's.
                        _ = _unorderable.Add(at);
                        Add(ReportValidationCodes.AttributeNotOrderable, at, ("type", Spelling(attribute.Type)));
                    }
                }
            }

            /// <summary>Whether an attribute's paths start with its dimension's path.</summary>
            /// <param name="dimension">What the dimension reads.</param>
            /// <param name="attribute">What the attribute reads.</param>
            /// <param name="term">The attribute.</param>
            /// <returns>True when they do; false under a dimension with no path.</returns>
            private bool OfDimension(TermInfo dimension, TermInfo attribute, ReportTerm term)
            {
                if (dimension.Path is not ReportPath owner)
                {
                    return false;
                }

                if (attribute.Path is ReportPath path)
                {
                    return StartsWith(path.Segments, owner.Segments);
                }

                // An expression's every resolved path; one that reads no path is a constant.
                DiscoveryResult discovered = validator._engine.Discover(term.Expr!, new DiscoveryOptions
                {
                    Schema = map.Schema,
                    Root = _root,
                    Mode = QueryexMode.Value,
                    Limits = QueryexProfiles.ReportLimits,
                });
                return discovered.Paths.All(use => StartsWith(use.Segments, owner.Segments));
            }

            /// <summary>Refuses attributes on a dimension that is not a pivot's only row dimension.</summary>
            /// <param name="dimension">The dimension.</param>
            /// <param name="pointer">The dimension's pointer.</param>
            private void NoAttributes(ReportDimension? dimension, string pointer)
            {
                if (dimension?.Attributes is { Count: > 0 })
                {
                    Add(ReportValidationCodes.AttributesNeedOneRow, pointer + "/attributes");
                }
            }

            /// <summary>Each ordering names a column by its index, or is an expression.</summary>
            /// <param name="at">The orderings' pointer.</param>
            /// <param name="orders">The orderings; null for none.</param>
            /// <param name="columns">The block's column count; null when it has none to name.</param>
            private void CheckOrders(string at, IReadOnlyList<ReportOrder>? orders, int? columns)
            {
                for (int index = 0; index < (orders?.Count ?? 0); index++)
                {
                    string pointer = Child(at, index);
                    ReportOrder? order = orders![index];
                    if (!Required(pointer, order))
                    {
                        continue;
                    }

                    if (order.Term is not null && order.Expr is not null)
                    {
                        Add(ReportValidationCodes.UnknownMember, pointer + "/expr");
                    }
                    else if (order.Term is null && order.Expr is null)
                    {
                        Add(ReportValidationCodes.UnknownMember, pointer);
                    }
                    else if (order.Term is int term && columns is int count && (term < 0 || term >= count))
                    {
                        Add(ReportValidationCodes.UnknownMember, pointer + "/term");
                    }
                }
            }

            /// <summary>A block's top within its range.</summary>
            /// <param name="at">The top's pointer.</param>
            /// <param name="top">The top; null for none.</param>
            /// <param name="max">The largest the block takes.</param>
            private void CheckTop(string at, int? top, int max)
            {
                if (top is int value && (value < 1 || value > max))
                {
                    Add(ReportValidationCodes.TopOutOfRange, at, ("top", value), ("min", 1), ("max", max));
                }
            }

            /// <summary>Drill-through columns, on a grouped kind only, at most 50, each a key of the root.</summary>
            private void CheckDrillColumns()
            {
                const string At = "/drillColumns";
                if (Document.DrillColumns is not IReadOnlyList<string> columns)
                {
                    return;
                }

                // A list's rows open their own records.
                if (kind == ReportKind.List)
                {
                    Add(ReportValidationCodes.KindMismatch, At, ("kind", BlockName(kind)));
                    return;
                }

                _ = Count(At, columns, 0, MaxDrillColumns);
                for (int index = 0; index < columns.Count; index++)
                {
                    string pointer = Child(At, index);
                    if (Required(pointer, columns[index])
                        && _root is not null
                        && ReportPath.Resolve(map, _root, columns[index], validator._enums) is null)
                    {
                        Add(ReportValidationCodes.UnknownPath, pointer, ("path", columns[index]));
                    }
                }
            }

            /// <summary>The parameters' count, keys, labels, types, entities and displays, each type and entity as its uses infer it.</summary>
            private void CheckParameters()
            {
                const string At = "/parameters";
                if (Document.Parameters is not IReadOnlyList<ReportParameter> parameters)
                {
                    return;
                }

                _ = Count(At, parameters, 0, MaxParameters);
                HashSet<string> keys = new(StringComparer.OrdinalIgnoreCase);
                for (int index = 0; index < parameters.Count; index++)
                {
                    string pointer = Child(At, index);
                    ReportParameter? parameter = parameters[index];
                    if (!Required(pointer, parameter))
                    {
                        continue;
                    }

                    // --- The key: the grammar, then unique ignoring case ---
                    bool declarable = false;
                    if (parameter.Key is null)
                    {
                        Add(ReportValidationCodes.UnknownMember, pointer + "/key");
                    }
                    else if (!ParameterKey().IsMatch(parameter.Key))
                    {
                        Add(ReportValidationCodes.ParameterKeyInvalid, pointer + "/key", ("key", parameter.Key));
                    }
                    else if (!keys.Add(parameter.Key))
                    {
                        Add(ReportValidationCodes.ParameterKeyDuplicate, pointer + "/key", ("key", parameter.Key));
                    }
                    else
                    {
                        declarable = true;
                    }

                    CheckLabels(pointer, parameter.Label1, parameter.Label2, parameter.Label3);

                    // --- The stated type, spelled as a parameter type ---
                    QueryexType? type = null;
                    if (parameter.Type is string name)
                    {
                        if (ParameterType(name) is (_, QueryexType stated))
                        {
                            type = stated;
                        }
                        else
                        {
                            Add(ReportValidationCodes.UnknownMember, pointer + "/type");
                        }
                    }

                    // --- The type the expressions see: stated, else inferred; one stated against its uses is not declared ---
                    ParameterUse? use = declarable ? Use(parameter.Key!) : null;
                    QueryexType? declared = InferType(parameter, use, type, pointer);
                    if (declarable && declared is QueryexType known)
                    {
                        _declarations.Add(new QueryexParameterDeclaration(parameter.Key!, known, IsNotNull: false));
                        _types[index] = known;
                    }

                    // --- The entity: on a numeric parameter, naming a queryable top-level entity, the one its uses imply ---
                    QueryexType? effective = type ?? declared;
                    string? implied = use is null ? null : Implied(use);
                    if (parameter.Entity is string entity)
                    {
                        if (effective is QueryexType typed && typed != QueryexType.QxNumeric)
                        {
                            Add(ReportValidationCodes.ParameterEntityNotNumeric, pointer + "/entity", ("key", parameter.Key));
                        }

                        if (!Pickable(entity))
                        {
                            Add(ReportValidationCodes.ParameterEntityInvalid, pointer + "/entity", ("entity", entity));
                        }

                        if (implied is not null && !string.Equals(implied, entity, StringComparison.Ordinal))
                        {
                            Add(ReportValidationCodes.ParameterEntityIncompatible, pointer + "/entity", ("key", parameter.Key), ("entity", entity), ("inferred", implied));
                        }
                    }

                    // --- What the stored form fills in: an absent type, and an absent entity the uses imply ---
                    if (use is not null)
                    {
                        _filled[index] = (
                            parameter.Type is null && declared is QueryexType inferred ? Spelling(inferred) : null,
                            InferredEntity(parameter, effective, implied));
                    }

                    CheckParameterDisplay(parameter, pointer, effective);
                }
            }

            /// <summary>A parameter's display and format; an entity's picker, and the types without a display, take none.</summary>
            /// <param name="parameter">The parameter.</param>
            /// <param name="pointer">The parameter's pointer.</param>
            /// <param name="type">The parameter's type, stated or inferred; null when neither is known.</param>
            private void CheckParameterDisplay(ReportParameter parameter, string pointer, QueryexType? type)
            {
                if (parameter.Entity is not null || (type is QueryexType none && ReportDisplays.ParameterDefault(none) is null))
                {
                    RefuseOverride(pointer, parameter.Display, parameter.Format, type);
                    return;
                }

                ReportDisplay? effective = parameter.Display ?? (type is QueryexType known ? ReportDisplays.ParameterDefault(known) : null);
                CheckDisplay(pointer, type, parameter.Display, effective, parameter.Format, parameter.Format, parameter: true);
            }

            /// <summary>Each label within 255 characters.</summary>
            /// <param name="pointer">The owner's pointer.</param>
            /// <param name="label">The label in content slot 1.</param>
            /// <param name="label2">The label in content slot 2.</param>
            /// <param name="label3">The label in content slot 3.</param>
            private void CheckLabels(string pointer, string? label, string? label2, string? label3)
            {
                foreach ((string member, string? text) in (ReadOnlySpan<(string, string?)>)[(MultilingualSlots.NameOf("label", 1), label), (MultilingualSlots.NameOf("label", 2), label2), (MultilingualSlots.NameOf("label", 3), label3)])
                {
                    if (text?.Length > MaxLabelLength)
                    {
                        Add(ReportValidationCodes.UnknownMember, pointer + "/" + member);
                    }
                }
            }

            /// <summary>Refuses a required member the document holds as null.</summary>
            /// <param name="pointer">The member's pointer.</param>
            /// <param name="value">The member's value.</param>
            /// <returns>True when the member holds a value.</returns>
            private bool Required(string pointer, [NotNullWhen(true)] object? value)
            {
                if (value is null)
                {
                    Add(ReportValidationCodes.UnknownMember, pointer);
                    return false;
                }

                return true;
            }

            /// <summary>A list is present and holds from <paramref name="min" /> to <paramref name="max" /> entries.</summary>
            /// <typeparam name="T">The entries' type.</typeparam>
            /// <param name="at">The list's pointer.</param>
            /// <param name="items">The list.</param>
            /// <param name="min">The fewest entries.</param>
            /// <param name="max">The most entries.</param>
            /// <returns>True when the list is present, whatever its count.</returns>
            private bool Count<T>(string at, [NotNullWhen(true)] IReadOnlyList<T>? items, int min, int max)
            {
                if (!Required(at, items))
                {
                    return false;
                }

                if (items.Count < min || items.Count > max)
                {
                    Add(ReportValidationCodes.TermCount, at, ("count", items.Count), ("min", min), ("max", max));
                }

                return true;
            }

            /// <summary>Whether a format may name an enum: a named C# enum's or a value set's name.</summary>
            /// <param name="name">The name.</param>
            /// <returns>True when the composition knows it.</returns>
            private bool KnownEnum(string name)
            {
                return validator._enums.All.Any(named => string.Equals(named.Name, name, StringComparison.Ordinal))
                    || validator._valueSets.Find(name) is not null;
            }

            /// <summary>Whether a parameter may pick an entity's records: a top-level entity whose stack serves queries.</summary>
            /// <param name="entity">The entity's name.</param>
            /// <returns>True when it may.</returns>
            private bool Pickable(string entity)
            {
                return validator._metadata.All.Any(candidate => candidate.IsTopLevel && string.Equals(candidate.Name, entity, StringComparison.Ordinal))
                    && validator._stacks.Find(entity) is StackDescriptor stack
                    && (stack.Operations & StackOperations.Query) != 0;
            }

            /// <summary>Records a problem.</summary>
            /// <param name="code">The code.</param>
            /// <param name="pointer">The member's pointer.</param>
            /// <param name="arguments">The rule's own arguments.</param>
            private void Add(string code, string pointer, params (string Name, object? Value)[] arguments)
            {
                _problems.Add(ReportProblem.Of(code, pointer, arguments));
            }

            /// <summary>Records a display or format member that does not suit its owner.</summary>
            /// <param name="pointer">The member's pointer.</param>
            /// <param name="display">The display in effect, when known.</param>
            /// <param name="type">The owner's type, when known.</param>
            private void Incompatible(string pointer, ReportDisplay? display, QueryexType? type)
            {
                Add(ReportValidationCodes.DisplayIncompatible, pointer, ("display", Spelling(display)), ("type", Spelling(type)));
            }

            /// <summary>The block a kind names.</summary>
            /// <param name="kind">The kind.</param>
            /// <returns>The block's member name.</returns>
            private static string BlockName(ReportKind kind)
            {
                return kind switch
                {
                    ReportKind.List => "list",
                    ReportKind.Summary => "summary",
                    ReportKind.Pivot => "pivot",
                    ReportKind.Chart => "chart",
                    _ => throw new InvalidOperationException($"The report kind {kind} has no block."),
                };
            }

            /// <summary>Whether a label is within 255 characters.</summary>
            /// <param name="label">The label; null for none.</param>
            /// <returns>True when it is absent or short enough.</returns>
            private static bool Fits(string? label)
            {
                return label is null || label.Length <= MaxLabelLength;
            }

            /// <summary>The pointer of a list's entry.</summary>
            /// <param name="pointer">The list's pointer.</param>
            /// <param name="index">The entry's index.</param>
            /// <returns>The entry's pointer.</returns>
            private static string Child(string pointer, int index)
            {
                return string.Create(CultureInfo.InvariantCulture, $"{pointer}/{index}");
            }

            /// <summary>Whether a path's segments start with another's, ignoring case.</summary>
            /// <param name="path">The path.</param>
            /// <param name="prefix">The prefix.</param>
            /// <returns>True when the path starts with the prefix, or equals it.</returns>
            private static bool StartsWith(IReadOnlyList<string> path, IReadOnlyList<string> prefix)
            {
                return path.Count >= prefix.Count
                    && prefix.Select((segment, index) => string.Equals(segment, path[index], StringComparison.OrdinalIgnoreCase)).All(static same => same);
            }

            /// <summary>A choice's value as a decimal: a JSON number, or a string in the platform's decimal encoding.</summary>
            /// <param name="value">The value.</param>
            /// <returns>The decimal; null when the value is neither.</returns>
            private static decimal? Number(JsonElement value)
            {
                return value.ValueKind switch
                {
                    JsonValueKind.Number => value.TryGetDecimal(out decimal number) ? number : null,
                    JsonValueKind.String => decimal.TryParse(
                        value.GetString(),
                        NumberStyles.AllowLeadingSign | NumberStyles.AllowDecimalPoint,
                        CultureInfo.InvariantCulture,
                        out decimal parsed) ? parsed : null,
                    JsonValueKind.Undefined or JsonValueKind.Object or JsonValueKind.Array or JsonValueKind.True or JsonValueKind.False or JsonValueKind.Null => null,
                    _ => null,
                };
            }
        }
    }
}
