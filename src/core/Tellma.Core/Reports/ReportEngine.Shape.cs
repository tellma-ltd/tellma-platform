// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Data.SqlTypes;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Data;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    /// <summary>The report engine: a run's answer.</summary>
    internal sealed partial class ReportEngine
    {
        /// <summary>One run: its answer.</summary>
        private sealed partial class Run
        {
            /// <summary>The pointer of a summary's measures as a whole, where a failure no one measure owns is reported.</summary>
            private const string SummaryMeasures = "/summary/columns";

            /// <summary>The pointer of a pivot's measures as a whole, where a partial that overflowed rolling up is reported.</summary>
            private const string PivotMeasures = "/pivot/measures";

            // Spec 0033 §9: the effective arguments, a column per term, and the table: the page's rows
            // with the partial columns dropped, a summary's totals row when the page holds every row,
            // the capped count, a list's identity; a chart's layout; a summary's or chart's drill.
            /// <summary>Shapes what the statement read into the result.</summary>
            /// <param name="sorted">The run's arguments.</param>
            /// <param name="asked">The page.</param>
            /// <param name="executed">What the statement read.</param>
            /// <returns>The result.</returns>
            /// <exception cref="LimitExceededException">A chart has more points than its most, or a coded report more rows than a page holds.</exception>
            private ReportResult Shape(ReportArguments sorted, ReportPage asked, Executed executed)
            {
                ReportsOptions options = engine.Options;
                RowPage page = executed.Rows.Value;
                QueryRowSet read = page.Rows;
                ReportStatement statement = executed.Statement;

                // --- The probe (§8.4): a row past the page proves there are more ---
                int shown = statement.Probe ? statement.Spec.Take!.Value - 1 : read.RowCount;
                bool more = read.RowCount > shown;
                if (more && Kind == ReportKind.Chart)
                {
                    throw LimitExceeded(ReportLimitNames.TooManyPoints, read.RowCount, options.MaxChartPoints);
                }

                if (more && Coded)
                {
                    throw LimitExceeded(LimitNames.MaxTake, read.RowCount, options.MaxTake);
                }

                // --- The rows the page shows, the partial columns dropped once the totals are folded ---
                int kept = executed.Beyond ? 0 : Math.Min(read.RowCount, shown);
                QueryRowSet rows = read.Slice(kept, Plan.SelectCount);
                QueryRowSet? totals = Plan.Totals && statement.Measured && asked.Skip == 0 && !executed.Beyond && !more
                    ? Totals(read, kept, rows, sorted, executed.Measures ?? throw new InvalidOperationException("A statement that carries its measures compiled none."))
                    : null;

                // --- The count: capped at the top, else at the root's cap; a coded report's is its rows ---
                (int? count, bool capped) = Coded
                    ? (kept, false)
                    : page is { Count: int counted, CountCap: int cap }
                        ? (Math.Min(counted, cap), Plan.Top is null && counted > cap)
                        : ((int?)null, false);

                Rows = rows.RowCount;
                return Tabled(sorted, rows, totals, Plan.Totals && totals is null, count, capped, Drill(sorted));
            }

            /// <summary>A list's, a summary's or a chart's result over the rows a page shows.</summary>
            /// <param name="sorted">The run's arguments.</param>
            /// <param name="rows">The rows the page shows, the partial columns dropped.</param>
            /// <param name="totals">A summary's totals row; null for none.</param>
            /// <param name="totalsOmitted">Whether a summary's totals were asked for but the page does not carry them.</param>
            /// <param name="count">The capped count; null when none was asked for.</param>
            /// <param name="capped">Whether the count stopped at its cap.</param>
            /// <param name="drill">How a row or a point opens the rows behind it; null for none.</param>
            /// <returns>The result.</returns>
            private ReportResult Tabled(ReportArguments sorted, QueryRowSet rows, QueryRowSet? totals, bool totalsOmitted, int? count, bool capped, ReportDrill? drill)
            {
                ReportTable table = new(
                    rows,
                    Plan.ColumnOrdinals,
                    Plan.Identity is ReportPlanIdentity identity
                        ? new ReportRowIdentity(identity.IdOrdinal, identity.Entity, identity.OwnerIdOrdinal, identity.OwnerEntity, identity.Collection, identity.ChildIdOrdinal)
                        : null,
                    totals,
                    totalsOmitted,
                    Kind == ReportKind.Chart ? null : count,
                    capped);

                return new ReportResult(
                    _id,
                    Kind!.Value,
                    _root,
                    _title,
                    sorted.Echo(),
                    Columns(rows),
                    table,
                    Cube: null,
                    Document.Chart is ReportChart chart && Kind == ReportKind.Chart ? new ReportChartLayout(Spelled(chart.Type), chart.Options) : null,
                    drill,
                    Plan.Localized,
                    engine._accessor.Current.Now);
            }

            // Spec 0033 §8.5, §8.6 and §9.3: a pivot's leaf rows past its cap are refused; the rest, with
            // its trees' member rows, roll up into the cube in C#. A measure that fails in a cell names
            // the cell by its members' captions (§8.11).
            /// <summary>Shapes what a pivot's statements read into the result.</summary>
            /// <param name="sorted">The run's arguments.</param>
            /// <param name="executed">What the leaf statement and the member statements read.</param>
            /// <param name="cancellationToken">Cancels the roll-up.</param>
            /// <returns>The result, with its cube.</returns>
            /// <exception cref="LimitExceededException">The pivot has more leaf rows, members or cells than its caps.</exception>
            private ReportResult ShapePivot(ReportArguments sorted, Executed executed, CancellationToken cancellationToken)
            {
                ReportsOptions options = engine.Options;
                QueryRowSet read = executed.Rows.Value.Rows;

                // --- The probe (§8.5 step 6): a row past the cap refuses the pivot ---
                if (read.RowCount > options.MaxPivotRows)
                {
                    throw LimitExceeded(ReportLimitNames.TooManyRows, read.RowCount, options.MaxPivotRows);
                }

                // --- The roll-up, under the run's evaluator and the request's culture ---
                CompiledMeasures measures = executed.Measures ?? throw new InvalidOperationException("A pivot's statement compiled no measures.");
                CubeLayout layout = Plan.Cube ?? throw new InvalidOperationException("A complete pivot plan has no layout.");
                IReadOnlyList<QueryRowSet> members = [.. executed.Members.Select(static member => member.Value.Rows)];
                MeasureEvaluator evaluator = Evaluator(read, sorted, measures);
                RequestContext request = engine._accessor.Current;
                LocalizationContext localization = ReportLocalization.Of(request);
                ReportCube cube;
                try
                {
                    cube = CubeBuilder.Build(
                        layout,
                        read,
                        members,
                        measures,
                        evaluator,
                        new CubeLimits(options.MaxPivotRowMembers, options.MaxPivotColumnMembers, options.MaxPivotCells, options.MaxPivotCellPartials),
                        new CubeCulture(engine._collaborators.DisplayNames, localization.ContentLanguageIndex, localization.Culture, localization.Calendar),
                        cancellationToken);
                }
                catch (LimitExceededException failure)
                {
                    // Logged as every limit of a run is.
                    throw LimitExceeded(failure.Limit, failure.Actual, failure.Maximum);
                }
                catch (CubeMeasureFailedException failure)
                {
                    // A partial that overflowed rolling up belongs to the measures as a whole.
                    string pointer = failure.Measure is int measure ? Measures[measure].Pointer : PivotMeasures;
                    throw MeasureFailed(failure.Reason, pointer, failure.Row, failure.Column, failure.InnerException ?? failure);
                }

                Rows = read.RowCount;
                return new ReportResult(
                    _id,
                    Kind!.Value,
                    _root,
                    _title,
                    sorted.Echo(),
                    PivotColumns(read, members, measures, evaluator),
                    Table: null,
                    cube,
                    Chart: null,
                    Drill(sorted),
                    Plan.Localized,
                    request.Now);
            }

            /// <summary>The plan's measures, in document order.</summary>
            private ReportPlannedTerm[] Measures => [.. Plan.Terms.Where(static term => term.Role == ReportTermRole.Measure)];

            // Spec 0033 §8.4 and §8.10: C# folds the partials of every returned row into one cell and
            // evaluates each measure over it, under the reader's decimal types, the run's arguments
            // and the statement's clock and user, so the totals agree with SQL digit for digit.
            /// <summary>The totals row of a summary whose page holds every row.</summary>
            /// <param name="read">The rows as read, the partial columns included.</param>
            /// <param name="kept">The rows the page shows.</param>
            /// <param name="shape">The rows the page shows, whose columns and buffer types the totals row takes.</param>
            /// <param name="sorted">The run's arguments.</param>
            /// <param name="measures">The statement's measures, one per aggregating term in term order.</param>
            /// <returns>The totals row: each measure's total in its term's column, every other cell null.</returns>
            private QueryRowSet Totals(QueryRowSet read, int kept, QueryRowSet shape, ReportArguments sorted, CompiledMeasures measures)
            {
                TotalsFold fold = Fold(read, sorted, measures);
                Fold(fold, read, kept);
                return Total(fold, shape);
            }

            /// <summary>Starts the fold of a summary's totals over the partials of the rows its pages read.</summary>
            /// <param name="read">The first page's rows as read, the partial columns included, whose numeric types the evaluator takes.</param>
            /// <param name="sorted">The run's arguments.</param>
            /// <param name="measures">The statement's measures, one per aggregating term in term order.</param>
            /// <returns>The fold, over no row yet.</returns>
            private TotalsFold Fold(QueryRowSet read, ReportArguments sorted, CompiledMeasures measures)
            {
                ReportPlannedTerm[] aggregating = [.. Plan.Terms.Where(static term => term.Aggregates)];
                if (aggregating.Length != measures.Items.Count)
                {
                    throw new InvalidOperationException($"The summary has {aggregating.Length} aggregating terms but its statement {measures.Items.Count} measures.");
                }

                // --- One cell over every shown row's partials, in the evaluator of this run ---
                MeasureEvaluator evaluator = Evaluator(Accounted(read, measures), sorted, measures);
                PartialTable table = evaluator.CreateTable(1);
                return new TotalsFold(evaluator, measures, aggregating, table, table.AddCell());
            }

            /// <summary>Adds the partials of a page's shown rows to a summary's totals; an absent value contributes nothing.</summary>
            /// <param name="fold">The fold.</param>
            /// <param name="read">The page's rows as read, the partial columns included.</param>
            /// <param name="kept">The rows the page shows.</param>
            private void Fold(TotalsFold fold, QueryRowSet read, int kept)
            {
                CompiledMeasures measures = fold.Measures;
                _ = Accounted(read, measures);
                try
                {
                    for (int partial = 0; partial < measures.Partials.Count; partial++)
                    {
                        int column = measures.Partials[partial].Ordinal;
                        Array buffer = read.GetBuffer(column);
                        for (int row = 0; row < kept; row++)
                        {
                            if (!read.IsNull(column, row))
                            {
                                fold.Table.Add(fold.Cell, partial, buffer, row);
                            }
                        }
                    }
                }
                catch (QueryexEvaluationException failure)
                {
                    // A partial that failed adding up names no member: its row lists none (§8.11).
                    string reason = failure.Code == QueryexEvaluationException.DivisionByZero ? ArithmeticFailureException.DivideByZero : ArithmeticFailureException.Overflow;
                    throw MeasureFailed(reason, SummaryMeasures, row: [], column: null, failure);
                }
                catch (OverflowException failure)
                {
                    throw MeasureFailed(ArithmeticFailureException.Overflow, SummaryMeasures, row: [], column: null, failure);
                }
            }

            /// <summary>Evaluates a summary's totals over every row folded.</summary>
            /// <param name="fold">The fold.</param>
            /// <param name="shape">Rows whose columns and buffer types the totals row takes.</param>
            /// <returns>The totals row: each measure's total in its term's column, every other cell null.</returns>
            private QueryRowSet Total(TotalsFold fold, QueryRowSet shape)
            {
                string pointer = SummaryMeasures;
                object?[] values = new object?[shape.Columns.Count];
                try
                {
                    // --- Each measure's total, in its term's column, as the column's buffer holds it ---
                    for (int measure = 0; measure < fold.Aggregating.Count; measure++)
                    {
                        pointer = fold.Aggregating[measure].Pointer;
                        int ordinal = fold.Aggregating[measure].Ordinals[0];
                        values[ordinal] = Cell(fold.Evaluator.Evaluate(fold.Table, fold.Cell, measure), shape.GetBuffer(ordinal).GetType().GetElementType()!);
                    }
                }
                catch (QueryexEvaluationException failure)
                {
                    // A totals row names no member: its row lists none and it has no column (§8.11).
                    string reason = failure.Code == QueryexEvaluationException.DivisionByZero ? ArithmeticFailureException.DivideByZero : ArithmeticFailureException.Overflow;
                    throw MeasureFailed(reason, pointer, row: [], column: null, failure);
                }
                catch (OverflowException failure)
                {
                    // A total its column's CLR type cannot hold overflows as SQL would converting it.
                    throw MeasureFailed(ArithmeticFailureException.Overflow, pointer, row: [], column: null, failure);
                }

                return QueryRowSet.SingleRow(shape, values);
            }

            /// <summary>
            ///     Checks that rows were read by the batch's compile of the statement: the select list,
            ///     then exactly the partials no select item already holds, each partial within what was read.
            /// </summary>
            /// <param name="read">The rows as read.</param>
            /// <param name="measures">The statement's measures.</param>
            /// <returns><paramref name="read" />.</returns>
            private QueryRowSet Accounted(QueryRowSet read, CompiledMeasures measures)
            {
                int appended = read.Columns.Count - Plan.SelectCount;
                return appended < 0
                    || measures.Partials.Any(partial => partial.Ordinal >= read.Columns.Count)
                    || measures.Partials.Select(static partial => partial.Ordinal).Where(ordinal => ordinal >= Plan.SelectCount).Distinct().Count() != appended
                    ? throw new InvalidOperationException(
                        $"The summary's statement read {read.Columns.Count} columns, which its {Plan.SelectCount} select items and the partials of its measures do not account for.")
                    : read;
            }

            /// <summary>
            ///     The run's evaluator of a statement's measures: the reader's decimal types, the run's
            ///     arguments, and the statement's clock and user.
            /// </summary>
            /// <param name="read">The rows as read, the partial columns included.</param>
            /// <param name="sorted">The run's arguments.</param>
            /// <param name="measures">The statement's measures.</param>
            /// <returns>The evaluator.</returns>
            private MeasureEvaluator Evaluator(QueryRowSet read, ReportArguments sorted, CompiledMeasures measures)
            {
                QueryexContextValues context = engine._database.Context;
                return measures.Prepare(new MeasureContext(
                    [.. measures.Partials.Select(partial => read.Columns[partial.Ordinal] is { Precision: int precision, Scale: int scale }
                        ? new QueryexNumericType((byte)precision, (byte)scale)
                        : (QueryexNumericType?)null)],
                    sorted.Values,
                    context.Today,
                    context.Now,
                    context.UserId));
            }

            /// <summary>A measure's value as a cell of its column: of the buffer's element type, or null.</summary>
            /// <param name="value">The value.</param>
            /// <param name="element">The column buffer's element type.</param>
            /// <returns>The cell.</returns>
            /// <exception cref="OverflowException">A number does not fit the element type.</exception>
            private static object? Cell(MeasureValue value, Type element)
            {
                return value.IsNull ? null : value.Type switch
                {
                    QueryexType.QxNumeric => Number(value.Number, element),
                    QueryexType.QxBool => value.Boolean,
                    QueryexType.QxDate => value.Date,
                    QueryexType.QxDateTime => value.DateTime,
                    QueryexType.QxDateTimeOffset => value.DateTimeOffset,
                    QueryexType.QxString or QueryexType.QxHierarchyId => value.Text,

                    // An identifier or a place is no measure's result: only its presence is ever aggregated.
                    QueryexType.QxGuid or QueryexType.QxGeography => throw new InvalidOperationException($"A measure of type {value.Type} has no cell."),
                    _ => throw new InvalidOperationException($"A measure of type {value.Type} has no cell."),
                };
            }

            /// <summary>A number as a cell of its column: the decimal's value in the column's numeric width.</summary>
            /// <param name="number">The number.</param>
            /// <param name="element">The column buffer's element type.</param>
            /// <returns>The cell.</returns>
            /// <exception cref="OverflowException">The number does not fit the element type.</exception>
            private static object Number(SqlDecimal number, Type element)
            {
                // The cell must be of the buffer's exact element type. The arms share no common type,
                // so the switch takes the return's and boxes each value as its own; a chain of
                // conditionals would instead widen every integer to the double arm's type.
                decimal exact = number.Value;
                return element switch
                {
                    _ when element == typeof(decimal) => exact,
                    _ when element == typeof(long) => decimal.ToInt64(exact),
                    _ when element == typeof(int) => decimal.ToInt32(exact),
                    _ when element == typeof(short) => decimal.ToInt16(exact),
                    _ when element == typeof(byte) => decimal.ToByte(exact),
                    _ when element == typeof(double) => (double)exact,
                    _ => throw new InvalidOperationException($"A numeric measure has no cell in a column of {element.Name}."),
                };
            }

            /// <summary>The result's columns: one per term, in document order, each with its effective display.</summary>
            /// <param name="rows">The page's rows, which give each term's type as read.</param>
            /// <returns>The columns.</returns>
            private IReadOnlyList<ReportColumn> Columns(QueryRowSet rows)
            {
                IReadOnlyList<ReportTerm> terms = Kind switch
                {
                    ReportKind.List => Document.List!.Columns,
                    ReportKind.Summary => Document.Summary!.Columns,
                    ReportKind.Chart => [.. Document.Chart!.Dimensions, Document.Chart.Measure],
                    ReportKind.Pivot or null => throw new InvalidOperationException($"A {Kind} report has no table."),
                    _ => throw new InvalidOperationException($"A {Kind} report has no table."),
                };
                return terms.Count != Plan.Terms.Count
                    ? throw new InvalidOperationException($"The report's {terms.Count} terms were planned as {Plan.Terms.Count}.")
                    : [.. Plan.Terms.Select((planned, index) => Column(planned, terms[index], planned.Ordinals.Count > 0 ? rows.Columns[planned.Ordinals[0]] : null))];
            }

            // Spec 0033 §9.1: a pivot's columns follow its document: the dimensions, rows then columns,
            // each with its position on its own axis, its axis and its expansion; then the only row
            // dimension's attributes, on that dimension; then the measures, typed as the evaluator
            // computes them.
            /// <summary>A pivot's columns: its dimensions, its attributes and its measures, in document order.</summary>
            /// <param name="read">The leaf rows.</param>
            /// <param name="members">The member statements' rows.</param>
            /// <param name="measures">The measures.</param>
            /// <param name="evaluator">The run's evaluator, which types the measures' results.</param>
            /// <returns>The columns.</returns>
            private List<ReportColumn> PivotColumns(QueryRowSet read, IReadOnlyList<QueryRowSet> members, CompiledMeasures measures, MeasureEvaluator evaluator)
            {
                ReportPivot pivot = Document.Pivot!;
                CubeLayout layout = Plan.Cube!;
                IReadOnlyList<ReportTerm> attributes = pivot.Rows is [ReportDimension only] ? only.Attributes ?? [] : [];
                int dimensions = pivot.Rows.Count + pivot.Columns.Count;
                if (Plan.Terms.Count != dimensions + attributes.Count + pivot.Measures.Count)
                {
                    throw new InvalidOperationException($"The pivot's {dimensions + attributes.Count + pivot.Measures.Count} terms were planned as {Plan.Terms.Count}.");
                }

                List<ReportColumn> columns = [];
                for (int index = 0; index < Plan.Terms.Count; index++)
                {
                    ReportPlannedTerm planned = Plan.Terms[index];
                    if (index < dimensions)
                    {
                        // --- A dimension: its key column, its place on its axis, and a descending order, which a client re-sorting its members by text follows ---
                        (int axis, int position) = index < pivot.Rows.Count ? (0, index) : (1, index - pivot.Rows.Count);
                        ReportDimension dimension = axis == 0 ? pivot.Rows[position] : pivot.Columns[position];
                        bool descending = (axis == 0 ? layout.Rows[position] : layout.Columns[position]).Descending;
                        columns.Add(Column(planned, dimension, read.Columns[planned.Ordinals[0]]) with
                        {
                            Dimension = position,
                            Axis = axis,
                            Expand = dimension.Expand ?? true,
                            Order = descending ? ReportSortOrder.Desc : null,
                        });
                    }
                    else if (index < dimensions + attributes.Count)
                    {
                        // --- An attribute: a flat dimension's in the leaf rows, a tree's in its member rows ---
                        int attribute = index - dimensions;
                        QueryColumn first = planned.Ordinals.Count > 0
                            ? read.Columns[planned.Ordinals[0]]
                            : Attribute(layout.Rows[0], attribute, members);
                        columns.Add(Column(planned, attributes[attribute], first) with { Dimension = 0, Axis = 0 });
                    }
                    else
                    {
                        // --- A measure: typed as the evaluator computes it ---
                        int measure = index - dimensions - attributes.Count;
                        columns.Add(Column(planned, pivot.Measures[measure], first: null, (measures.Items[measure].Type, evaluator.ResultTypes[measure]?.Scale)));
                    }
                }

                return columns;
            }

            /// <summary>The member rows' first column of a tree dimension's attribute.</summary>
            /// <param name="dimension">The tree dimension.</param>
            /// <param name="attribute">The attribute's position.</param>
            /// <param name="members">The member statements' rows.</param>
            /// <returns>The column.</returns>
            private static QueryColumn Attribute(CubeDimension dimension, int attribute, IReadOnlyList<QueryRowSet> members)
            {
                CubeTree tree = dimension.Tree ?? throw new InvalidOperationException("A pivot attribute reads no column of the leaf rows, but its dimension is no tree.");
                CubeAttribute laid = dimension.Attributes[attribute];
                return members[tree.Statement].Columns[laid.Ordinal ?? laid.Display!.Ordinals[0]];
            }

            /// <summary>One term's column.</summary>
            /// <param name="planned">The planned term.</param>
            /// <param name="term">The document's term.</param>
            /// <param name="first">The term's first column as read; null for a pivot measure, which no column holds.</param>
            /// <param name="measured">A pivot measure's type and scale, as the evaluator computes it; null otherwise.</param>
            /// <returns>The column.</returns>
            private ReportColumn Column(ReportPlannedTerm planned, ReportTerm term, QueryColumn? first, (QueryexType Type, int? Scale)? measured = null)
            {
                // A summary's grouping key carries the dimension role, so the client links none of its cells as a record's.
                ReportColumnRole role = planned.Role switch
                {
                    ReportTermRole.Column => ReportColumnRole.Column,
                    ReportTermRole.Group => planned.Aggregates ? ReportColumnRole.Measure : ReportColumnRole.Dimension,
                    ReportTermRole.Dimension => ReportColumnRole.Dimension,
                    ReportTermRole.Attribute => ReportColumnRole.Attribute,
                    ReportTermRole.Measure => ReportColumnRole.Measure,
                    _ => throw new InvalidOperationException($"The term role {planned.Role} has no column role."),
                };
                ReportColumnKind kind = planned.Kind switch
                {
                    ReportTermKind.Value => ReportColumnKind.Value,
                    ReportTermKind.Text => ReportColumnKind.Text,
                    ReportTermKind.Navigation => ReportColumnKind.Navigation,
                    ReportTermKind.Image => ReportColumnKind.Image,
                    ReportTermKind.File => ReportColumnKind.File,
                    ReportTermKind.Expression => ReportColumnKind.Expression,
                    _ => throw new InvalidOperationException($"The term kind {planned.Kind} has no column kind."),
                };

                // --- The type as read: a value path's declared type, else its first column's, else the evaluator's ---
                QueryexType type = (planned.Kind == ReportTermKind.Value ? planned.Path?.Type : null)
                    ?? first?.Type
                    ?? measured?.Type
                    ?? throw new InvalidOperationException($"The term at '{planned.Pointer}' occupies no column.");
                int? scale = type == QueryexType.QxNumeric && planned.Kind is ReportTermKind.Value or ReportTermKind.Expression
                    ? planned.Path?.Scale ?? first?.Scale ?? measured?.Scale
                    : null;

                // --- The display in effect: stated, else inferred from the outermost call, else the type's ---
                QueryexOutermost? outermost = planned is { Kind: ReportTermKind.Expression, Expression: string text }
                    ? engine._collaborators.Engine.Outermost(text, QueryexProfiles.ReportLimits)
                    : null;
                (ReportDisplay? display, ReportFormat? format) = ReportDisplays.Effective(planned.Kind, type, scale, planned.Path?.NamedEnum, outermost, term.Display, term.Format);

                return new ReportColumn(
                    role,
                    kind,
                    type,
                    scale,
                    term.Label1,
                    term.Label2,
                    term.Label3,
                    term.LabelKey,
                    term.Path,
                    term.Expr,
                    planned.Kind == ReportTermKind.Navigation ? planned.Path?.Navigation?.Target.Name : null,
                    display,
                    format,
                    planned.Kind is ReportTermKind.Image or ReportTermKind.File ? planned.Path?.BlobKind : null,
                    Dimension: null,
                    Axis: null,
                    Expand: null);
            }

            // Spec 0033 §9.4: the drill list's filter is the document's, its arguments written in as
            // literals and its omitted atoms folded, so it is self-contained; each expression
            // dimension's text is bound the same way, and each measure gives the rows it aggregates.
            /// <summary>How a summary's row, a pivot's cell or a chart's point opens the rows behind it; null for a list, or a root no list shows.</summary>
            /// <param name="sorted">The run's arguments.</param>
            /// <returns>The drill; null when there is none, or a text does not bind.</returns>
            private ReportDrill? Drill(ReportArguments sorted)
            {
                if (Kind is not (ReportKind.Summary or ReportKind.Pivot or ReportKind.Chart)
                    || (engine._collaborators.Stacks.Find(_root)?.ResourceSegment ?? engine._collaborators.Stacks.FindChildQuery(_root)?.ResourceSegment) is not string segment)
                {
                    return null;
                }

                ParameterBindingOptions Binding(QueryexMode mode)
                {
                    return new()
                    {
                        Mode = mode,
                        QueryexVersion = Plan.QueryexVersion,
                        Parameters = sorted.Declarations,
                        Values = sorted.Values,
                        Omitted = sorted.Omitted,
                        Limits = QueryexProfiles.ReportLimits,
                    };
                }

                // --- The document's filter, bound; one that folds away entirely restricts nothing ---
                string? filter = null;
                if (Plan.Filter is string text)
                {
                    if (engine._collaborators.Engine.BindParameters(text, Binding(QueryexMode.Filter)).Value is not string bound)
                    {
                        return null;
                    }

                    filter = bound == "true" ? null : bound;
                }

                // --- Each term: an expression key's bound text, a measure's rows, else nothing; an attribute never filters ---
                List<string?> terms = [];
                foreach (ReportPlannedTerm planned in Plan.Terms)
                {
                    if (planned is { Aggregates: true } or { Role: ReportTermRole.Measure })
                    {
                        if (engine._collaborators.Engine.MeasureCondition(planned.Text, Binding(QueryexMode.Aggregate)).Value is not MeasureRows rows)
                        {
                            return null;
                        }

                        terms.Add(rows.Condition);
                    }
                    else if (planned is { Kind: ReportTermKind.Expression, Expression: string expression, Role: not ReportTermRole.Attribute })
                    {
                        if (engine._collaborators.Engine.BindParameters(expression, Binding(QueryexMode.Value)).Value is not string bound)
                        {
                            return null;
                        }

                        terms.Add(bound);
                    }
                    else
                    {
                        terms.Add(null);
                    }
                }

                // Only leaf rows and cells drill when a having or a summary's top hides rows a subtotal would count.
                return new ReportDrill(segment, filter, terms, Document.DrillColumns ?? [], Plan.Having is not null || (Kind == ReportKind.Summary && Plan.Top is not null));
            }

            /// <summary>A chart type as a document spells it.</summary>
            /// <param name="type">The type.</param>
            /// <returns>The spelling.</returns>
            private static string Spelled(ReportChartType type)
            {
                return JsonSerializer.SerializeToElement(type, TellmaJson.Options).GetString()
                    ?? throw new InvalidOperationException($"The chart type {type} has no spelling.");
            }
        }
    }
}
