// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Collections.Frozen;
using System.Collections.Immutable;
using Tellma.Core.Queryex.Binding;
using Tellma.Core.Queryex.Diagnostics;
using Tellma.Core.Queryex.Emit;
using Tellma.Core.Queryex.Lowering;
using Tellma.Core.Queryex.Measures;
using Tellma.Core.Queryex.Nullity;
using Tellma.Core.Queryex.Syntax;

namespace Tellma.Core.Queryex.Pipeline
{
    /// <summary>
    ///     The clauses of one query while it is being compiled.
    /// </summary>
    /// <remarks>
    ///     Holds the state the clauses share, which is most of what makes a query more than a set of
    ///     independent expressions: the grouping the select list derives, the keys the ordering is
    ///     checked against, and the one lowering that gives every clause the same joins, the same
    ///     aliases, and the same parameters.
    /// </remarks>
    internal sealed class QueryClauses
    {
        /// <summary>The stage runner, which remembers what it has already done.</summary>
        private readonly ExpressionCompiler _compiler;

        /// <summary>The query.</summary>
        private readonly QuerySpec _spec;

        /// <summary>The compilation options.</summary>
        private readonly QueryCompilationOptions _options;

        /// <summary>Where problems are recorded.</summary>
        private readonly DiagnosticSink _sink;

        /// <summary>The ceilings shared across the compilation.</summary>
        private readonly CompilationBudget _budget;

        /// <summary>Every clause's nullity answers, merged.</summary>
        private readonly NullityMap _nullity;

        /// <summary>The select items that become grouping keys, by position.</summary>
        private readonly List<int> _keys = [];

        /// <summary>The declared parameters, resolved once.</summary>
        private readonly FrozenDictionary<string, ParameterSymbol> _symbols;

        /// <summary>The key-set restrictions, resolved against the schema.</summary>
        private readonly ImmutableArray<ResolvedRestriction> _restrictions;

        /// <summary>The parameters the compilation leaves out.</summary>
        private readonly OmittedParameters _omitted;

        /// <summary>The root of the join tree, once lowering has created it.</summary>
        private JoinNode? _root;

        /// <summary>The bound select list.</summary>
        private BoundExpression _select = new([], NullityMap.Empty, 0, []);

        /// <summary>The bound ordering list.</summary>
        private BoundExpression _orderBy = new([], NullityMap.Empty, 0, []);

        /// <summary>
        ///     Which ordering terms leaving parameters out rewrote, by position; empty when it
        ///     rewrote none.
        /// </summary>
        private bool[] _rewrittenTerms = [];

        /// <summary>
        ///     The positions of the ordering terms that leaving parameters out turned into repeats of
        ///     an earlier term, and which are therefore not written.
        /// </summary>
        private readonly HashSet<int> _repeatedTerms = [];

        /// <summary>The bound row-level predicate, when there is one.</summary>
        private TypedExpr? _filter;

        /// <summary>The bound group-level predicate, when there is one.</summary>
        private TypedExpr? _having;

        /// <summary>Whether the select list derives at least one grouping key.</summary>
        private bool _hasGroupingKeys;

        /// <summary>The bound measures, when there are any.</summary>
        private BoundExpression? _measures;

        /// <summary>The measures' nullity as a grand total has it, which their evaluation trees fold by.</summary>
        private NullityMap? _measureNullity;

        /// <summary>The measures' evaluation trees and the partials they read, once planned.</summary>
        private MeasureTreeBuilder? _measureTrees;

        /// <summary>Each measure's evaluation tree, parallel to the bound measures.</summary>
        private ImmutableArray<MeasureNode> _measureRoots = [];

        /// <summary>Initializes the clauses of one compilation.</summary>
        /// <param name="compiler">The stage runner, which remembers what it has already done.</param>
        /// <param name="spec">The query.</param>
        /// <param name="options">The compilation options.</param>
        /// <param name="sink">Where problems are recorded.</param>
        /// <param name="budget">The ceilings shared across the compilation.</param>
        /// <param name="nullity">Every clause's nullity answers, merged.</param>
        /// <param name="restrictions">The key-set restrictions, resolved against the schema.</param>
        /// <param name="omitted">The parameters the compilation leaves out.</param>
        internal QueryClauses(
            ExpressionCompiler compiler,
            QuerySpec spec,
            QueryCompilationOptions options,
            DiagnosticSink sink,
            CompilationBudget budget,
            NullityMap nullity,
            ImmutableArray<ResolvedRestriction> restrictions,
            OmittedParameters omitted)
        {
            _compiler = compiler;
            _spec = spec;
            _options = options;
            _sink = sink;
            _budget = budget;
            _nullity = nullity;
            _symbols = Symbols.From(options.Parameters);
            _restrictions = restrictions;
            _omitted = omitted;
        }

        /// <summary>Binds every clause and checks the rules that span them.</summary>
        /// <returns>True when nothing was reported.</returns>
        internal bool TryBind()
        {
            // The select list is parsed before anything is bound, because whether the query groups
            // by anything follows from its shape and every other clause is bound against that fact.
            var selectAt = DiagnosticLocation.Clause(QueryexClause.Select);
            if (!_compiler.TryParse(
                _spec.Select,
                _options.Limits,
                _sink,
                selectAt,
                out ExpressionListSyntax? selectSyntax))
            {
                return false;
            }

            // Folded before its shape is read: what an omitted parameter leaves behind is what the
            // grouping is derived from, and what is bound.
            ExpressionListSyntax select = _omitted.FoldValues(selectSyntax!, out AppliedFolding? folding);
            _hasGroupingKeys = _spec.Aggregate && QueryCompiler.DerivesGroupingKeys(select);

            BindFilter();
            BindSelect(select, folding, selectAt);
            BindHaving();
            BindOrderBy();
            BindMeasures();

            if (_sink.Count > 0)
            {
                return false;
            }

            DeriveKeys();
            CheckOrdering();
            CheckPaging();
            if (_sink.Count > 0)
            {
                return false;
            }

            PlanMeasures();
            return true;
        }

        /// <summary>Whether a bound clause reads a localized field.</summary>
        internal bool ContainsLocalized =>
            _filter?.ContainsLocalized == true
            || _having?.ContainsLocalized == true
            || _select.Items.Concat(_orderBy.Items).Concat(_measures?.Items ?? []).Any(static item => item.Expression.ContainsLocalized);

        /// <summary>The measures, compiled; null until the clauses are lowered, and when there are none.</summary>
        internal CompiledMeasures? Measures { get; private set; }

        /// <summary>Lowers every clause into one plan.</summary>
        /// <returns>The plan.</returns>
        internal RelationalPlan Lower()
        {
            Lowerer lowerer = new(_spec.Root, _options.Schema, _options.BatchOrdinal, _options.ContentSlot, _budget, _sink);
            _root = lowerer.Root;

            PlanPredicate? filter = LowerFilter(lowerer);
            (ImmutableArray<PlanSelectItem> select, ImmutableArray<PlanValue> groupBy) = LowerSelect(lowerer);

            // The partials straight after the select items they follow, so their parameters are
            // numbered after the select list's and before every later clause's.
            select = select.AddRange(LowerPartials(lowerer, select));
            PlanPredicate? having = LowerHaving(lowerer);
            ImmutableArray<PlanOrderItem> orderBy = LowerOrdering(lowerer, select);

            // The restrictions are lowered after every clause a user wrote, and reached after them
            // too, so a join they share with one of those clauses is that clause's: a ceiling it
            // pushes over is then reported where a user can see it, and a restriction is named only
            // for the joins no user clause needed. Nothing else depends on the order, since a
            // restriction claims no parameter and aliases follow the schema's declarations.
            ImmutableArray<PlanKeySetRestriction> restrictions = LowerRestrictions(lowerer);
            PlanPredicate? where = Conjoin(filter, restrictions);

            // Read after the compiled items, once the ordering above has matched select items by
            // position without ever seeing them: nothing may name an undeclared column.
            select = select.AddRange(UndeclaredColumns(lowerer, select.Length));

            ParameterSlot? skip = _spec.Skip is int rows ? lowerer.PagingSlot(rows, "skip") : null;
            ParameterSlot? take = _spec.Take is int count ? lowerer.PagingSlot(count, "take") : null;
            ImmutableArray<ParameterSlot> paging = [.. new[] { skip, take }.OfType<ParameterSlot>()];

            // Everything the statement will contain, so that finishing the plan can tell what is
            // still read from what merely got as far as being built — in the order the clauses were
            // lowered, so a join or a slot two clauses read is named for the one written first.
            List<PlanNode> fragments = [];
            if (filter is not null)
            {
                fragments.Add(filter);
            }

            foreach (PlanSelectItem item in select)
            {
                fragments.Add(item.Value);
            }

            fragments.AddRange(groupBy);
            if (having is not null)
            {
                fragments.Add(having);
            }

            foreach (PlanOrderItem term in orderBy)
            {
                if (term.Value is not null)
                {
                    fragments.Add(term.Value);
                }
            }

            // The restrictions only where the row filter still holds them: one already known to be
            // false leaves them out, along with every join they would have needed.
            if (!ReferenceEquals(where, filter))
            {
                fragments.AddRange(restrictions);
            }

            if (where is not null)
            {
                fragments.Add(where);
            }

            ImmutableArray<JoinNode> joins = lowerer.Complete(fragments, paging);

            // An aggregate query that aggregates something and has no key is a grand total, one
            // group, which an aggregation or a group-level predicate in the statement tells the
            // backend (spec 0008 §2.1). Once every aggregation written has folded away and there
            // is no such predicate, nothing does, and the statement says it with a predicate every
            // group passes. A select list that never aggregated anything is the degenerate shape
            // that answers row by row, and stays as written.
            bool aggregated = _select.Items.Any(static item => item.Expression.ContainsAggregate)
                || _measures is not null;
            bool groupsAsOne = _spec.Aggregate
                && aggregated
                && groupBy.Length == 0
                && having is null
                && !select.Any(static item => PlanWalk.Aggregates(item.Value))
                && !orderBy.Any(static term => term.Value is not null && PlanWalk.Aggregates(term.Value));

            return new RelationalPlan
            {
                Root = lowerer.Root,
                Joins = joins,
                Variables = [.. lowerer.Variables],
                Laterals = [.. lowerer.Laterals],

                // The paging slots last, skip before take, so a page change moves nothing else.
                Parameters = [.. lowerer.Slots, .. paging],
                Select = select,
                Where = where,
                GroupBy = groupBy,
                GroupsAsOne = groupsAsOne,
                Having = having,
                OrderBy = orderBy,
                Skip = skip,
                Take = take,
            };
        }

        /// <summary>The context every value-shaped clause is bound against.</summary>
        /// <returns>The context.</returns>
        private BindingContext ValueContext()
        {
            return Context(_spec.Aggregate ? QueryexMode.Aggregate : QueryexMode.Value);
        }

        /// <summary>The context for one mode.</summary>
        /// <param name="mode">The mode.</param>
        /// <param name="measures">Whether the items are measures.</param>
        /// <returns>The context.</returns>
        private BindingContext Context(QueryexMode mode, bool measures = false)
        {
            return new BindingContext
            {
                Schema = _options.Schema,
                Root = _spec.Root,
                Mode = mode,
                QueryexVersion = _options.QueryexVersion,
                HasUser = _options.HasUser,
                HasGroupingKeys = _hasGroupingKeys,
                Measures = measures,
                Parameters = _symbols,
            };
        }

        /// <summary>Binds the row-level predicate.</summary>
        private void BindFilter()
        {
            if (_spec.Filter is null)
            {
                return;
            }

            // Row-level whatever the query does: in a grouped query this decides which rows enter
            // the groups, which is why an access-control criterion belongs here and nowhere else.
            _filter = FilterBinder.Bind(
                _compiler,
                _spec.Filter,
                Context(QueryexMode.Filter),
                _options.Limits,
                _sink,
                DiagnosticLocation.Clause(QueryexClause.Filter),
                _budget,
                _nullity,
                _omitted);
        }

        /// <summary>Binds the select list.</summary>
        /// <param name="syntax">The already-parsed list, folded.</param>
        /// <param name="folding">What was folded out of the list, or null when nothing was.</param>
        /// <param name="location">Which input it is.</param>
        private void BindSelect(ExpressionListSyntax syntax, AppliedFolding? folding, DiagnosticLocation location)
        {
            _select = _compiler.Bind(
                _spec.Select,
                syntax,
                ValueContext(),
                directions: false,
                _options.Limits,
                _sink,
                location,
                folding);
            _nullity.Absorb(_select.Nullity);
            _budget.TryConsumeTypedNodes(_select.NodeCount, default, _sink.Scope(location));
        }

        /// <summary>Binds the group-level predicate.</summary>
        private void BindHaving()
        {
            if (_spec.Having is null)
            {
                return;
            }

            _having = FilterBinder.Bind(
                _compiler,
                _spec.Having,
                Context(QueryexMode.AggregateFilter),
                _options.Limits,
                _sink,
                DiagnosticLocation.Clause(QueryexClause.Having),
                _budget,
                _nullity,
                _omitted);
        }

        /// <summary>Binds the ordering list.</summary>
        private void BindOrderBy()
        {
            if (_spec.OrderBy is null)
            {
                return;
            }

            var location = DiagnosticLocation.Clause(QueryexClause.OrderBy);
            if (!_compiler.TryParse(
                _spec.OrderBy,
                _options.Limits,
                _sink,
                location,
                out ExpressionListSyntax? syntax))
            {
                return;
            }

            // An ordering term is a value: an omitted parameter in one is the typed absent value.
            ExpressionListSyntax terms = _omitted.FoldValues(syntax!, out AppliedFolding? folding);
            if (folding is not null)
            {
                // Folding hands back the very item it was given wherever it changed nothing, so
                // identity says which terms it rewrote.
                _rewrittenTerms = new bool[terms.Items.Count];
                for (int index = 0; index < _rewrittenTerms.Length; index++)
                {
                    _rewrittenTerms[index] = !ReferenceEquals(terms.Items[index], syntax!.Items[index]);
                }
            }

            BoundExpression bound = _compiler.Bind(
                _spec.OrderBy,
                terms,
                ValueContext(),
                directions: true,
                _options.Limits,
                _sink,
                location,
                folding);

            _orderBy = bound;
            _nullity.Absorb(bound.Nullity);
            _budget.TryConsumeTypedNodes(bound.NodeCount, default, _sink.Scope(location));
        }

        /// <summary>Binds the measures.</summary>
        /// <remarks>
        ///     Each item binds as a select measure does, at a site of its own. They never become
        ///     grouping keys: the keys come from the select list alone.
        /// </remarks>
        private void BindMeasures()
        {
            if (string.IsNullOrWhiteSpace(_spec.Measures))
            {
                return;
            }

            var location = DiagnosticLocation.Clause(QueryexClause.Measures);
            if (!_compiler.TryParse(
                _spec.Measures,
                _options.Limits,
                _sink,
                location,
                out ExpressionListSyntax? syntax))
            {
                return;
            }

            // A measure is a value: an omitted parameter outside its aggregations is the typed
            // absent value, and inside one folds into the aggregation's condition.
            ExpressionListSyntax items = _omitted.FoldValues(syntax!, out AppliedFolding? folding);
            BoundExpression bound = _compiler.Bind(
                _spec.Measures,
                items,
                Context(QueryexMode.Aggregate, measures: true),
                directions: false,
                _options.Limits,
                _sink,
                location,
                folding);

            _measures = bound;
            _nullity.Absorb(bound.Nullity);
            _budget.TryConsumeTypedNodes(bound.NodeCount, default, _sink.Scope(location));
        }

        /// <summary>Builds the measures' evaluation trees, and with them the partials they read.</summary>
        private void PlanMeasures()
        {
            if (_measures is null)
            {
                return;
            }

            // A measure is evaluated over cells a host combines, and a cell may combine no row: its
            // nullity is a grand total's, whatever the statement groups by. The partial columns keep
            // the statement's own.
            _measureNullity = new NullityAnalyzer(_options.HasUser, hasGroupingKeys: false).Analyze(_measures.Items);
            MeasureTreeBuilder trees = new(_measureNullity, _nullity);
            ImmutableArray<MeasureNode>.Builder roots = ImmutableArray.CreateBuilder<MeasureNode>(_measures.Items.Length);
            for (int index = 0; index < _measures.Items.Length; index++)
            {
                roots.Add(trees.Build(_measures.Items[index].Expression, index));
            }

            _measureTrees = trees;
            _measureRoots = roots.MoveToImmutable();
        }

        /// <summary>
        ///     Lowers the partials the measures read that no select item already computes, and
        ///     compiles the measures.
        /// </summary>
        /// <param name="lowerer">The lowering.</param>
        /// <param name="select">The lowered select list.</param>
        /// <returns>One appended select item per partial no select item computes, in first-use order.</returns>
        private ImmutableArray<PlanSelectItem> LowerPartials(Lowerer lowerer, ImmutableArray<PlanSelectItem> select)
        {
            if (_measureTrees is null || _measures is null)
            {
                return [];
            }

            var location = DiagnosticLocation.Clause(QueryexClause.Measures);
            IReadOnlyList<TypedCall> calls = _measureTrees.Partials;
            ImmutableArray<PlanSelectItem>.Builder appended = ImmutableArray.CreateBuilder<PlanSelectItem>();
            ImmutableArray<MeasurePartial>.Builder partials = ImmutableArray.CreateBuilder<MeasurePartial>(calls.Count);
            ImmutableArray<PartialPlan>.Builder plans = ImmutableArray.CreateBuilder<PartialPlan>(calls.Count);

            for (int index = 0; index < calls.Count; index++)
            {
                TypedCall call = calls[index];
                MeasurePartialKind kind = PartialKindOf(call);
                QueryexType type = kind is MeasurePartialKind.Sum or MeasurePartialKind.Count
                    ? QueryexType.QxNumeric
                    : BoundTypes.ToPublic(call.Type);

                // A select item that is the same aggregation already computes the partial, so its
                // column is read rather than a second copy appended.
                int ordinal = MatchingSelectItem(call);
                PlanValue value;
                if (ordinal >= 0)
                {
                    value = select[ordinal].Value;
                }
                else
                {
                    // Lowered as a select measure is: no lateral binding outside the aggregation, and
                    // folding on, so an omitted parameter folds inside the condition as it would there.
                    lowerer.Begin(
                        _nullity,
                        location.Item(_measureTrees.FirstUses[index]),
                        bindingsAllowed: false,
                        folding: true);

                    value = lowerer.LowerValue(call);
                    ordinal = select.Length + appended.Count;
                    appended.Add(new PlanSelectItem(
                        value,
                        StatementEmitter.ColumnName(ordinal),
                        new QueryexColumn(ordinal, PartialText(call), type, _nullity[call], null, false)));
                }

                partials.Add(new MeasurePartial(ordinal, kind, type));
                plans.Add(PlanOf(kind, call, value));
            }

            ImmutableArray<CompiledMeasure>.Builder items = ImmutableArray.CreateBuilder<CompiledMeasure>(_measures.Items.Length);
            foreach (BoundItem item in _measures.Items)
            {
                items.Add(new CompiledMeasure(
                    _spec.Measures!.Substring(item.Span.Start, item.Span.Length),
                    BoundTypes.ToPublic(item.Expression.Type),
                    _measureNullity![item.Expression]));
            }

            Measures = new CompiledMeasures(
                partials.MoveToImmutable(),
                items.MoveToImmutable(),
                plans.MoveToImmutable(),
                _measureRoots,
                _measureTrees.NodeCount);

            return appended.ToImmutable();
        }

        /// <summary>Which aggregation a partial is.</summary>
        /// <param name="call">The partial's aggregation.</param>
        /// <returns>The kind.</returns>
        private static MeasurePartialKind PartialKindOf(TypedCall call)
        {
            return call.Definition.Name.ToUpperInvariant() switch
            {
                "SUM" => MeasurePartialKind.Sum,
                "COUNT" => MeasurePartialKind.Count,
                "MIN" => MeasurePartialKind.Min,
                "MAX" => MeasurePartialKind.Max,
                _ => throw new InvalidOperationException(
                    "The aggregation '" + call.Definition.Name + "' is not a partial, and binding refuses it."),
            };
        }

        /// <summary>How a partial is held, from the type the statement computes it at.</summary>
        /// <param name="kind">Which aggregation it is.</param>
        /// <param name="call">The partial's aggregation.</param>
        /// <param name="value">The lowered aggregation, which carries the backend type.</param>
        /// <returns>The plan.</returns>
        /// <remarks>
        ///     A least or greatest number is held as the whole type the plan computes it at, or as a
        ///     decimal whose precision and scale the reader reports: precision alone cannot tell an
        ///     <c>int</c> from a <c>decimal(10, 0)</c>, and the backend's arithmetic treats them
        ///     differently.
        /// </remarks>
        private static PartialPlan PlanOf(MeasurePartialKind kind, TypedCall call, PlanValue value)
        {
            if (kind == MeasurePartialKind.Sum)
            {
                return new PartialPlan(kind, PartialStorage.Sum, default);
            }

            if (kind == MeasurePartialKind.Count)
            {
                return new PartialPlan(kind, PartialStorage.Count, default);
            }

            WholeWidth? width = WidthOf(value.StoreType.Family);
            PartialStorage storage = call.Type switch
            {
                BoundType.Bool => PartialStorage.Bool,
                BoundType.Numeric => width is null ? PartialStorage.Decimal : PartialStorage.Whole,
                BoundType.Date => PartialStorage.Date,
                BoundType.DateTime => PartialStorage.DateTime,
                BoundType.DateTimeOffset => PartialStorage.DateTimeOffset,
                BoundType.String => PartialStorage.Text,
                BoundType.HierarchyId => PartialStorage.Path,

                // Neither is ordered, and neither the absent value nor a failed node reaches a plan.
                BoundType.Guid or BoundType.Geography or BoundType.Null or BoundType.Error => throw new InvalidOperationException(
                    "A least or greatest " + BoundTypes.Name(call.Type) + " is not a partial, and binding refuses it."),
                _ => throw new InvalidOperationException("The type is not known."),
            };

            return new PartialPlan(kind, storage, storage == PartialStorage.Whole ? width!.Value : default);
        }

        /// <summary>The whole type a stored type is, when it is one.</summary>
        /// <param name="family">The stored type's family.</param>
        /// <returns>The whole type, or null for any other family.</returns>
        private static WholeWidth? WidthOf(QueryexStoreFamily family)
        {
            return family is QueryexStoreFamily.QxTinyInt ? WholeWidth.TinyInt
                : family is QueryexStoreFamily.QxSmallInt ? WholeWidth.SmallInt
                : family is QueryexStoreFamily.QxInt ? WholeWidth.Int
                : family is QueryexStoreFamily.QxBigInt ? WholeWidth.BigInt
                : null;
        }

        /// <summary>The text a partial's column is described by.</summary>
        /// <param name="call">The partial's aggregation.</param>
        /// <returns>The text: the aggregation as written, or for a part of an average, the part written out.</returns>
        private string PartialText(TypedCall call)
        {
            string measures = _spec.Measures!;
            if (!_measureTrees!.IsSynthesized(call))
            {
                return measures.Substring(call.Span.Start, call.Span.Length);
            }

            IEnumerable<string> arguments = call.Arguments.Select(
                argument => measures.Substring(argument.Span.Start, argument.Span.Length));
            return call.Definition.Name + "(" + string.Join(", ", arguments) + ")";
        }

        /// <summary>Works out which select items become grouping keys.</summary>
        /// <remarks>
        ///     From the select list alone. If the ordering could contribute a key, changing how a
        ///     report is sorted would quietly change how many rows it returns.
        /// </remarks>
        private void DeriveKeys()
        {
            if (!_spec.Aggregate)
            {
                return;
            }

            for (int index = 0; index < _select.Items.Length; index++)
            {
                TypedExpr item = _select.Items[index].Expression;
                if (!item.ContainsAggregate && item.ContainsPath)
                {
                    _keys.Add(index);
                }
            }
        }

        /// <summary>Checks the rules an ordering list has to satisfy.</summary>
        private void CheckOrdering()
        {
            DiagnosticScope scope = _sink.Scope(DiagnosticLocation.Clause(QueryexClause.OrderBy));
            for (int index = 0; index < _orderBy.Items.Length; index++)
            {
                BoundItem item = _orderBy.Items[index];
                for (int earlier = 0; earlier < index; earlier++)
                {
                    if (!TypedEquivalence.AreEquivalent(
                        item.Expression,
                        _orderBy.Items[earlier].Expression))
                    {
                        continue;
                    }

                    if (WasRewritten(index) || WasRewritten(earlier))
                    {
                        // Two terms that are the same once a parameter was left out of one of them,
                        // and that as a rule differed as written. Nobody mistyped anything, so there
                        // is nothing to report: the later one could not change the order, and it is
                        // left out of the statement because the backend refuses the repeat.
                        _repeatedTerms.Add(index);
                    }
                    else
                    {
                        // The backend refuses the same column twice in one ordering, and a second
                        // mention could not change the order anyway, so it is a typo either way.
                        scope.Report(DiagnosticCodes.DuplicateOrderingTerm, item.Span);
                    }

                    break;
                }

                if (_repeatedTerms.Contains(index))
                {
                    // Whatever else there is to say about it was said about the term it repeats.
                    continue;
                }

                if (_spec.Aggregate && !OrdersWithinGrouping(item.Expression))
                {
                    scope.Report(DiagnosticCodes.OrderingAltersGrouping, item.Span);
                }
            }
        }

        /// <summary>Whether leaving parameters out rewrote an ordering term.</summary>
        /// <param name="index">The term's position.</param>
        /// <returns>True when it did.</returns>
        private bool WasRewritten(int index)
        {
            return index < _rewrittenTerms.Length && _rewrittenTerms[index];
        }

        /// <summary>Whether an ordering term leaves the grouping alone.</summary>
        /// <param name="term">The bound term.</param>
        /// <returns>True when it does.</returns>
        private bool OrdersWithinGrouping(TypedExpr term)
        {
            // A measure orders groups by what they measure, and a term that reads no column is the
            // same for every group; neither can widen what the query grouped by.
            if (term.ContainsAggregate || !term.ContainsPath)
            {
                return true;
            }

            foreach (int key in _keys)
            {
                if (TypedEquivalence.AreEquivalent(term, _select.Items[key].Expression))
                {
                    return true;
                }
            }

            return false;
        }

        /// <summary>Checks that a paged query says what order it is paging through.</summary>
        private void CheckPaging()
        {
            if (_spec.Skip is null && _spec.Take is null)
            {
                return;
            }

            if (_orderBy.Items.Length > 0)
            {
                return;
            }

            // Without an ordering the backend is free to return the rows in any order it likes, so
            // two requests for the same page can return different rows and a request for every page
            // can miss some entirely.
            _sink.Scope(DiagnosticLocation.Clause(QueryexClause.OrderBy))
                .Report(DiagnosticCodes.PagingRequiresOrdering, default);
        }

        /// <summary>Lowers the row-level predicate.</summary>
        /// <param name="lowerer">The lowering.</param>
        /// <returns>The lowered predicate, or null when there is none.</returns>
        private PlanPredicate? LowerFilter(Lowerer lowerer)
        {
            if (_filter is null)
            {
                return null;
            }

            lowerer.Begin(_nullity, DiagnosticLocation.Clause(QueryexClause.Filter), bindingsAllowed: true);
            return lowerer.LowerPredicate(_filter);
        }

        /// <summary>Lowers the key-set restrictions.</summary>
        /// <param name="lowerer">The lowering.</param>
        /// <returns>One conjunct per restriction, in the order supplied.</returns>
        private ImmutableArray<PlanKeySetRestriction> LowerRestrictions(Lowerer lowerer)
        {
            ImmutableArray<PlanKeySetRestriction>.Builder conjuncts =
                ImmutableArray.CreateBuilder<PlanKeySetRestriction>(_restrictions.Length);

            var location = DiagnosticLocation.Clause(QueryexClause.Restrictions);
            for (int index = 0; index < _restrictions.Length; index++)
            {
                // Begun with a location of its own, so a join ceiling a restriction's path pushes
                // over is reported against that restriction rather than against the filter.
                ResolvedRestriction restriction = _restrictions[index];
                lowerer.Begin(_nullity, location.Item(index), bindingsAllowed: true);
                conjuncts.Add(lowerer.LowerRestriction(
                    restriction.Navigations,
                    restriction.Property,
                    restriction.TableSource));
            }

            return conjuncts.MoveToImmutable();
        }

        /// <summary>Conjoins the key-set restrictions after the row-level predicate.</summary>
        /// <param name="filter">The lowered row-level predicate, when there is one.</param>
        /// <param name="restrictions">The lowered restrictions.</param>
        /// <returns>The row filter, or null when there is none.</returns>
        /// <remarks>
        ///     Each restriction is one more conjunct at the top of the row filter, which is the only
        ///     place its membership test is sound: neither true nor false keeps a row out there
        ///     exactly as false does. A filter already known to be true adds nothing, and one already
        ///     known to be false keeps every row out whatever the restrictions say — so the
        ///     restrictions are left out, and pruning drops the joins they would have needed.
        /// </remarks>
        private static PlanPredicate? Conjoin(
            PlanPredicate? filter,
            ImmutableArray<PlanKeySetRestriction> restrictions)
        {
            if (restrictions.IsEmpty || filter is PlanConstantPredicate { Value: false })
            {
                return filter;
            }

            List<PlanPredicate> conjuncts = [];
            if (filter is not null and not PlanConstantPredicate { Value: true })
            {
                conjuncts.Add(filter);
            }

            conjuncts.AddRange(restrictions);
            return conjuncts.Count == 1
                ? conjuncts[0]
                : new PlanJunction(default, true, [.. conjuncts]);
        }

        /// <summary>Reads the undeclared columns after the compiled select items.</summary>
        /// <param name="lowerer">The lowering.</param>
        /// <param name="first">The position of the first one among the result columns.</param>
        /// <returns>One select item per column, in the order supplied.</returns>
        private ImmutableArray<PlanSelectItem> UndeclaredColumns(Lowerer lowerer, int first)
        {
            ImmutableArray<PlanSelectItem>.Builder items =
                ImmutableArray.CreateBuilder<PlanSelectItem>(_spec.UndeclaredColumns.Count);

            for (int index = 0; index < _spec.UndeclaredColumns.Count; index++)
            {
                // Text that may be absent, with no path: the schema says nothing about the column,
                // so nothing stronger can be promised about it.
                string name = _spec.UndeclaredColumns[index];
                int ordinal = first + index;
                items.Add(new PlanSelectItem(
                    lowerer.UndeclaredColumn(name),
                    StatementEmitter.ColumnName(ordinal),
                    new QueryexColumn(ordinal, name, QueryexType.QxString, QueryexNullity.Nullable, null, false)));
            }

            return items.MoveToImmutable();
        }

        /// <summary>Lowers the select list, and the grouping keys along with it.</summary>
        /// <param name="lowerer">The lowering.</param>
        /// <returns>The lowered items and the grouping keys.</returns>
        private (ImmutableArray<PlanSelectItem> Select, ImmutableArray<PlanValue> GroupBy) LowerSelect(
            Lowerer lowerer)
        {
            var location = DiagnosticLocation.Clause(QueryexClause.Select);
            ImmutableArray<PlanSelectItem>.Builder items =
                ImmutableArray.CreateBuilder<PlanSelectItem>(_select.Items.Length);

            ImmutableArray<PlanValue>.Builder keys = ImmutableArray.CreateBuilder<PlanValue>(_keys.Count);

            for (int index = 0; index < _select.Items.Length; index++)
            {
                BoundItem item = _select.Items[index];
                bool isKey = _keys.Contains(index);

                // A grouping key is written into the grouping clause as well as the select list, and
                // a lateral binding is legal in both; a measure is neither, so nothing inside one may
                // refer to a binding except from within the aggregation itself.
                // A key is lowered in the general form. The backend refuses a grouping expression
                // that reads no column, and an item that folded to a constant would be exactly that
                // — while still having to appear in the grouping, because the query is grouped and
                // the item is not an aggregation.
                lowerer.Begin(
                    _nullity,
                    location.Item(index),
                    bindingsAllowed: !_spec.Aggregate || isKey,
                    folding: !isKey);

                PlanValue value = lowerer.LowerValue(item.Expression);
                if (isKey)
                {
                    keys.Add(value);
                }

                items.Add(new PlanSelectItem(
                    value,
                    StatementEmitter.ColumnName(index),
                    Describe(index, item, isKey)));
            }

            return (items.ToImmutable(), keys.ToImmutable());
        }

        /// <summary>Lowers the group-level predicate.</summary>
        /// <param name="lowerer">The lowering.</param>
        /// <returns>The lowered predicate, or null when there is none.</returns>
        private PlanPredicate? LowerHaving(Lowerer lowerer)
        {
            if (_having is null)
            {
                return null;
            }

            // Whatever a group-level predicate reads is read per group, and a lateral binding is per
            // row; the backend rejects a reference to one from here unless the grouping saw it.
            lowerer.Begin(_nullity, DiagnosticLocation.Clause(QueryexClause.Having), bindingsAllowed: false);
            return lowerer.LowerPredicate(_having);
        }

        /// <summary>Lowers the ordering list and appends whatever a page needs to be reproducible.</summary>
        /// <param name="lowerer">The lowering.</param>
        /// <param name="select">The lowered select list.</param>
        /// <returns>The ordering terms.</returns>
        private ImmutableArray<PlanOrderItem> LowerOrdering(
            Lowerer lowerer,
            ImmutableArray<PlanSelectItem> select)
        {
            var location = DiagnosticLocation.Clause(QueryexClause.OrderBy);
            ImmutableArray<PlanOrderItem>.Builder terms =
                ImmutableArray.CreateBuilder<PlanOrderItem>(_orderBy.Items.Length + 1);

            List<TypedExpr> ordered = new(_orderBy.Items.Length);
            for (int index = 0; index < _orderBy.Items.Length; index++)
            {
                BoundItem item = _orderBy.Items[index];
                if (_repeatedTerms.Contains(index) || Ordered(ordered, item.Expression))
                {
                    // The same as an earlier term once the omitted parameters were folded out, or for
                    // this reader: a localized field beside the slot it comes down to.
                    continue;
                }

                ordered.Add(item.Expression);
                bool descending = item.Direction == QueryexDirection.Descending;

                int matching = MatchingSelectItem(item.Expression);
                if (matching >= 0)
                {
                    // Ordering by the item's name rather than by a second copy of the expression.
                    // Lowering it again would build a second value binding, and a grouped statement
                    // has to order by the very expression it grouped by.
                    terms.Add(new PlanOrderItem(null, select[matching].Alias, descending));
                    continue;
                }

                lowerer.Begin(_nullity, location.Item(index), bindingsAllowed: !_spec.Aggregate);
                PlanValue term = lowerer.LowerValue(item.Expression);
                if (!PlanWalk.ReadsAColumn(term) && !PlanWalk.Aggregates(term))
                {
                    // The same for every row, so it orders nothing. Dropped rather than written,
                    // because the backend refuses an ordering term that is a bare parameter and
                    // refuses a constant one outright — and either way the reader asked for an
                    // order this term was never going to give them.
                    continue;
                }

                terms.Add(new PlanOrderItem(term, null, descending));
            }

            AppendTiebreakers(select, terms, ordered);

            // CheckPaging proved an ordering was written, but the loop above drops every term that
            // orders nothing and a grand total has no keys for AppendTiebreakers to fall back on —
            // so the ordering can still be empty here, and OFFSET is grammatically part of ORDER BY.
            if ((_spec.Skip is not null || _spec.Take is not null) && terms.Count == 0)
            {
                _sink.Scope(location).Report(DiagnosticCodes.PagingRequiresOrdering, default);
            }

            return terms.ToImmutable();
        }

        /// <summary>Appends what a paged query needs to return the same rows twice running.</summary>
        /// <param name="select">The lowered select list.</param>
        /// <param name="terms">The ordering terms so far.</param>
        /// <param name="ordered">The expressions they order by.</param>
        /// <remarks>
        ///     A reader's ordering rarely settles every tie, and paging through a partial order
        ///     returns overlapping pages and skips rows. What is appended is whatever makes the
        ///     order total: the key of the root row, or, over groups, every key the grouping used.
        /// </remarks>
        private void AppendTiebreakers(
            ImmutableArray<PlanSelectItem> select,
            ImmutableArray<PlanOrderItem>.Builder terms,
            List<TypedExpr> ordered)
        {
            if (_spec.Skip is null && _spec.Take is null)
            {
                return;
            }

            if (_spec.Aggregate)
            {
                for (int index = 0; index < _keys.Count; index++)
                {
                    TypedExpr grouped = _select.Items[_keys[index]].Expression;
                    if (!Ordered(ordered, grouped))
                    {
                        ordered.Add(grouped);
                        terms.Add(new PlanOrderItem(null, select[_keys[index]].Alias, false));
                    }
                }

                return;
            }

            TypedPath key = new(default, [], _spec.Root.Key, [_spec.Root.Key.Name]);
            foreach (BoundItem item in _orderBy.Items)
            {
                if (TypedEquivalence.AreEquivalent(item.Expression, key))
                {
                    // Already ordered by; appending it would change nothing, and the backend refuses
                    // the same column twice in one ordering anyway.
                    return;
                }
            }

            int matching = MatchingSelectItem(key);
            if (matching >= 0)
            {
                terms.Add(new PlanOrderItem(null, select[matching].Alias, false));
                return;
            }

            terms.Add(new PlanOrderItem(
                new PlanColumn(
                    default,
                    _root!,
                    _spec.Root.Key,
                    new PlanOrigin(default, DiagnosticLocation.Clause(QueryexClause.OrderBy))),
                null,
                false));
        }

        /// <summary>Whether the rows are ordered by an expression already, as this reader sees it.</summary>
        /// <param name="ordered">The expressions ordered by so far.</param>
        /// <param name="expression">The expression.</param>
        /// <returns>True when one of them reads the same; the backend refuses the same column twice.</returns>
        private bool Ordered(List<TypedExpr> ordered, TypedExpr expression)
        {
            return ordered.Exists(earlier => TypedEquivalence.AreEquivalent(earlier, expression, _options.ContentSlot));
        }

        /// <summary>Which select item an expression matches, or -1 when none does.</summary>
        /// <param name="expression">The expression.</param>
        /// <returns>The item's position, or -1.</returns>
        private int MatchingSelectItem(TypedExpr expression)
        {
            for (int index = 0; index < _select.Items.Length; index++)
            {
                if (TypedEquivalence.AreEquivalent(expression, _select.Items[index].Expression))
                {
                    return index;
                }
            }

            return -1;
        }

        /// <summary>Describes one select item to the host.</summary>
        /// <param name="ordinal">The item's position.</param>
        /// <param name="item">The bound item.</param>
        /// <param name="isKey">Whether it becomes a grouping key.</param>
        /// <returns>The column description.</returns>
        private QueryexColumn Describe(int ordinal, BoundItem item, bool isKey)
        {
            IReadOnlyList<string>? path = item.Expression is TypedPath bare ? bare.Segments : null;
            return new QueryexColumn(
                ordinal,
                _spec.Select.Substring(item.Span.Start, item.Span.Length),
                BoundTypes.ToPublic(item.Expression.Type),
                _nullity[item.Expression],
                path,
                isKey);
        }
    }
}
