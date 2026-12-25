// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Collections.Immutable;
using Tellma.Core.Queryex.Binding;
using Tellma.Core.Queryex.Emit;

namespace Tellma.Core.Queryex.Lowering
{
    /// <summary>
    ///     One node of a lowered plan.
    /// </summary>
    /// <remarks>
    ///     Split by how the result is consumed rather than by what it is: whether something is read
    ///     as a truth value or as a scalar is a property of where it sits, and making that the
    ///     shape of the tree means the top-down walk that decides it happens once, during lowering,
    ///     and the writer that follows has no decisions left to make.
    /// </remarks>
    internal abstract class PlanNode
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        private protected PlanNode(QueryexSpan span)
        {
            Span = span;
        }

        /// <summary>Where the expression it came from sits in the input.</summary>
        internal QueryexSpan Span { get; }
    }

    /// <summary>A plan node consumed as a scalar.</summary>
    internal abstract class PlanValue : PlanNode
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="type">The value's type in the language.</param>
        /// <param name="storeType">The type the backend will hold the result in.</param>
        private protected PlanValue(QueryexSpan span, BoundType type, QueryexStoreType storeType)
            : base(span)
        {
            Type = type;
            StoreType = storeType;
        }

        /// <summary>The value's type in the language.</summary>
        internal BoundType Type { get; }

        /// <summary>
        ///     The type the backend will hold the result in.
        /// </summary>
        /// <remarks>
        ///     Carried rather than worked out again when the statement is written, because several
        ///     of the writer's decisions turn on it and every one of them is silent when it goes
        ///     wrong: whether a division keeps its remainder, whether a running total overflows, and
        ///     whether joining two pieces of text clips them.
        /// </remarks>
        internal QueryexStoreType StoreType { get; }

        /// <summary>
        ///     Whether this node costs nothing to write twice.
        /// </summary>
        /// <remarks>
        ///     The guards that make comparison total need their operands more than once, so this is
        ///     what decides whether an operand has to be given a name first. Only a column, a bound
        ///     parameter, a hoisted variable, a binding, and an engine-authored constant qualify.
        /// </remarks>
        internal virtual bool IsAtomic => false;
    }

    /// <summary>A plan node consumed as a truth value.</summary>
    /// <remarks>
    ///     Every form here is two-valued but one. Nothing else the plan can express evaluates to the
    ///     backend's third possibility, which is what makes wrapping any of them in a negation sound;
    ///     the key-set restriction is the exception, and lowering only ever conjoins it at the top of
    ///     the row filter.
    /// </remarks>
    internal abstract class PlanPredicate : PlanNode
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        private protected PlanPredicate(QueryexSpan span)
            : base(span)
        {
        }
    }

    /// <summary>A column of one joined table.</summary>
    /// <remarks>The only place a host-authored column name enters the plan.</remarks>
    internal sealed class PlanColumn : PlanValue
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the path sits in the input.</param>
        /// <param name="table">The join whose alias qualifies the column.</param>
        /// <param name="property">The property whose column is read.</param>
        /// <param name="origin">Where the reference was written.</param>
        /// <param name="column">The column, when it is a localized field's later slot; null for the property's own.</param>
        internal PlanColumn(
            QueryexSpan span,
            JoinNode table,
            PropertyDescriptor property,
            PlanOrigin origin,
            string? column = null)
            : base(span, BoundTypes.FromPublic(property.Type), StoreTypes.OfProperty(property))
        {
            Table = table;
            Property = property;
            Column = column ?? property.Column;
            Origin = origin;
        }

        /// <summary>Where the reference was written.</summary>
        /// <remarks>
        ///     What a join is blamed on when it pushes the join ceiling over: the first surviving
        ///     reference that reads it, rather than whatever created it — which may have folded away.
        /// </remarks>
        internal PlanOrigin Origin { get; }

        /// <summary>The join whose alias qualifies the column.</summary>
        internal JoinNode Table { get; }

        /// <summary>The property that is read.</summary>
        internal PropertyDescriptor Property { get; }

        /// <summary>The physical column that is read, unquoted.</summary>
        internal string Column { get; }

        /// <inheritdoc />
        internal override bool IsAtomic => true;
    }

    /// <summary>A localized field, read for a reader of one of its later slots.</summary>
    internal sealed class PlanLocalizedColumn : PlanValue
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="preferred">The reader's slot.</param>
        /// <param name="fallback">Slot 1, read where the reader's is absent.</param>
        internal PlanLocalizedColumn(PlanColumn preferred, PlanColumn fallback)
            : base(fallback.Span, fallback.Type, fallback.StoreType)
        {
            Preferred = preferred;
            Fallback = fallback;
        }

        /// <summary>The reader's slot.</summary>
        internal PlanColumn Preferred { get; }

        /// <summary>Slot 1, read where the reader's is absent.</summary>
        internal PlanColumn Fallback { get; }
    }

    /// <summary>A bound parameter.</summary>
    internal sealed class PlanParameterRef : PlanValue
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="slot">The slot the host binds.</param>
        /// <param name="origin">Where the reference was written.</param>
        internal PlanParameterRef(QueryexSpan span, ParameterSlot slot, PlanOrigin origin)
            : base(span, slot.Type, slot.StoreType)
        {
            Slot = slot;
            Origin = origin;
        }

        /// <summary>Where the reference was written.</summary>
        /// <remarks>
        ///     What a slot is blamed on when it pushes the parameter ceiling over: the first surviving
        ///     reference to it, since equal values share one slot and the one that created it may have
        ///     folded away.
        /// </remarks>
        internal PlanOrigin Origin { get; }

        /// <summary>The slot the host binds.</summary>
        internal ParameterSlot Slot { get; }

        /// <inheritdoc />
        internal override bool IsAtomic => true;
    }

    /// <summary>A variable computed once before the statement runs.</summary>
    internal sealed class PlanVariableRef : PlanValue
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="variable">The variable.</param>
        internal PlanVariableRef(QueryexSpan span, HoistedVariable variable)
            : base(span, variable.Type, variable.StoreType)
        {
            Variable = variable;
        }

        /// <summary>The variable.</summary>
        internal HoistedVariable Variable { get; }

        /// <inheritdoc />
        internal override bool IsAtomic => true;
    }

    /// <summary>A value computed once per row and given a name.</summary>
    internal sealed class PlanBindingRef : PlanValue
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="binding">The binding.</param>
        internal PlanBindingRef(QueryexSpan span, ValueBinding binding)
            : base(span, binding.Type, binding.Value.StoreType)
        {
            Binding = binding;
        }

        /// <summary>The binding.</summary>
        internal ValueBinding Binding { get; }

        /// <inheritdoc />
        internal override bool IsAtomic => true;
    }

    /// <summary>A column of a calendar lookup: a month's year, number, first day or end.</summary>
    /// <remarks>
    ///     Written as the lookup's alias and the column, whether the lookup is a lateral source of
    ///     the statement or a level of a scalar lookup — the alias says which.
    /// </remarks>
    internal sealed class PlanLookupColumn : PlanValue
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the call it serves sits in the input.</param>
        /// <param name="lookup">The lookup.</param>
        /// <param name="column">The column read.</param>
        internal PlanLookupColumn(QueryexSpan span, CalendarLookup lookup, CalendarColumn column)
            : base(span, TypeOf(column), StoreTypeOf(column))
        {
            Lookup = lookup;
            Column = column;
        }

        /// <summary>The lookup.</summary>
        internal CalendarLookup Lookup { get; }

        /// <summary>The column read.</summary>
        internal CalendarColumn Column { get; }

        /// <inheritdoc />
        internal override bool IsAtomic => true;

        /// <summary>A month table column's type in the language.</summary>
        /// <param name="column">The column.</param>
        /// <returns>The type.</returns>
        private static BoundType TypeOf(CalendarColumn column)
        {
            return column is CalendarColumn.Year or CalendarColumn.Month ? BoundType.Numeric : BoundType.Date;
        }

        /// <summary>A month table column's store type.</summary>
        /// <param name="column">The column.</param>
        /// <returns>The type.</returns>
        private static QueryexStoreType StoreTypeOf(CalendarColumn column)
        {
            return column is CalendarColumn.Year or CalendarColumn.Month
                ? QueryexStoreType.QxInt
                : QueryexStoreType.QxDate;
        }
    }

    /// <summary>
    ///     A table calendar's answer computed in place, as a scalar subquery that nests one level per
    ///     month it looks up.
    /// </summary>
    /// <remarks>
    ///     <para>
    ///         The form for a call whose operand aggregates, which no lateral source could compute,
    ///         and for a statement with no row source; also a hoisted variable's initializer. Each
    ///         level is one row of the month table, sought from the values outside it, and the
    ///         innermost level selects the result, which can read every level around it.
    ///     </para>
    ///     <para>
    ///         Any level that finds no row leaves the subquery with no row at all, and a scalar
    ///         subquery with no row is the absent value — which is exactly the answer for a date the
    ///         month table does not cover.
    ///     </para>
    /// </remarks>
    internal sealed class PlanScalarLookup : PlanValue
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the call sits in the input.</param>
        /// <param name="levels">The lookups, outermost first, each able to read the ones before it.</param>
        /// <param name="result">What the innermost level selects.</param>
        internal PlanScalarLookup(QueryexSpan span, ImmutableArray<CalendarLookup> levels, PlanValue result)
            : base(span, result.Type, result.StoreType)
        {
            Levels = levels;
            Result = result;
        }

        /// <summary>The lookups, outermost first.</summary>
        internal ImmutableArray<CalendarLookup> Levels { get; }

        /// <summary>What the innermost level selects.</summary>
        internal PlanValue Result { get; }
    }

    /// <summary>
    ///     A value computed over operands named once inside it, as a scalar subquery.
    /// </summary>
    /// <remarks>
    ///     The single-emission form for a pattern that writes an operand more than once where no
    ///     lateral binding can name it: at group grain, in a constant statement, and in a hoisted
    ///     declaration. Each operand is a one-row source of the subquery and the pattern reads it by
    ///     name, so a call nested in another's operand is written once however many times the outer
    ///     pattern mentions it, and what is emitted grows with the nesting rather than multiplying.
    /// </remarks>
    internal sealed class PlanNamedScalar : PlanValue
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the call sits in the input.</param>
        /// <param name="bindings">The operands, each named once, in the order they are written.</param>
        /// <param name="result">The value computed over the names.</param>
        internal PlanNamedScalar(QueryexSpan span, ImmutableArray<ValueBinding> bindings, PlanValue result)
            : base(span, result.Type, result.StoreType)
        {
            Bindings = bindings;
            Result = result;
        }

        /// <summary>The operands, each named once, in the order they are written.</summary>
        internal ImmutableArray<ValueBinding> Bindings { get; }

        /// <summary>The value computed over the names.</summary>
        internal PlanValue Result { get; }
    }

    /// <summary>The absent value, typed.</summary>
    internal sealed class PlanNullValue : PlanValue
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="type">The type it stands in for.</param>
        internal PlanNullValue(QueryexSpan span, BoundType type)
            : base(span, type, StoreTypes.Default(type, null, 0, 0))
        {
        }

        /// <inheritdoc />
        internal override bool IsAtomic => true;
    }

    /// <summary>A truth value written as one of the backend's own, which is engine-authored text.</summary>
    internal sealed class PlanBoolConstant : PlanValue
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="value">The value.</param>
        internal PlanBoolConstant(QueryexSpan span, bool value)
            : base(span, BoundType.Bool, QueryexStoreType.QxInt)
        {
            Value = value;
        }

        /// <summary>The value.</summary>
        internal bool Value { get; }

        /// <inheritdoc />
        internal override bool IsAtomic => true;
    }

    /// <summary>A value produced by one of the function library's emission patterns.</summary>
    internal sealed class PlanTemplateValue : PlanValue
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="type">The value's type in the language.</param>
        /// <param name="storeType">The type the backend will hold the result in.</param>
        /// <param name="template">The pattern.</param>
        /// <param name="operands">The operands, positional to the pattern's placeholders.</param>
        internal PlanTemplateValue(
            QueryexSpan span,
            BoundType type,
            QueryexStoreType storeType,
            EmitTemplate template,
            ImmutableArray<PlanNode> operands)
            : base(span, type, storeType)
        {
            Template = template;
            Operands = operands;
        }

        /// <summary>The pattern.</summary>
        internal EmitTemplate Template { get; }

        /// <summary>The operands, positional to the pattern's placeholders.</summary>
        internal ImmutableArray<PlanNode> Operands { get; }
    }

    /// <summary>A truth value produced by one of the function library's emission patterns.</summary>
    internal sealed class PlanTemplatePredicate : PlanPredicate
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="template">The pattern.</param>
        /// <param name="operands">The operands, positional to the pattern's placeholders.</param>
        internal PlanTemplatePredicate(
            QueryexSpan span,
            EmitTemplate template,
            ImmutableArray<PlanNode> operands)
            : base(span)
        {
            Template = template;
            Operands = operands;
        }

        /// <summary>The pattern.</summary>
        internal EmitTemplate Template { get; }

        /// <summary>The operands, positional to the pattern's placeholders.</summary>
        internal ImmutableArray<PlanNode> Operands { get; }
    }

    /// <summary>An aggregation over the rows of a group.</summary>
    internal sealed class PlanAggregate : PlanValue
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="kind">Which aggregate is computed.</param>
        /// <param name="argument">The value aggregated, when there is one.</param>
        /// <param name="condition">The per-row condition, when there is one.</param>
        /// <param name="argumentType">The argument's type in the language.</param>
        internal PlanAggregate(
            QueryexSpan span,
            AggregateKind kind,
            PlanValue? argument,
            PlanPredicate? condition,
            BoundType argumentType)
            : base(
                span,
                kind == AggregateKind.Count ? BoundType.Numeric : argumentType,
                ResultOf(kind, argument))
        {
            Kind = kind;
            Argument = argument;
            Condition = condition;
            ArgumentType = argumentType;
        }

        /// <summary>Which aggregate is computed.</summary>
        internal AggregateKind Kind { get; }

        /// <summary>The value aggregated, when there is one.</summary>
        internal PlanValue? Argument { get; }

        /// <summary>The per-row condition, when there is one.</summary>
        internal PlanPredicate? Condition { get; }

        /// <summary>The argument's type in the language.</summary>
        internal BoundType ArgumentType { get; }

        /// <summary>
        ///     The root's key, when nothing the aggregation reads is a column; null otherwise.
        /// </summary>
        /// <remarks>
        ///     Written into the aggregation only where it sits inside a subquery of its own, such as
        ///     the operand of a calendar call. The backend gives an aggregation there to the outer
        ///     statement only when what it reads refers to the outer statement's rows, and one that
        ///     reads no column refers to nothing: it would count the subquery's single row, or be
        ///     refused. The root's key is never absent on a row, so reading it changes no answer.
        /// </remarks>
        internal PlanColumn? Anchor { get; init; }

        /// <summary>The type the backend holds an aggregation's result in.</summary>
        /// <param name="kind">Which aggregate is computed.</param>
        /// <param name="argument">The value aggregated, when there is one.</param>
        /// <returns>The result type.</returns>
        /// <remarks>
        ///     A count is taken in the wide form, and a total or an average over whole numbers is
        ///     widened before it is taken — so both come back wider than they went in, and the
        ///     result type has to say so.
        /// </remarks>
        private static QueryexStoreType ResultOf(AggregateKind kind, PlanValue? argument)
        {
            if (kind == AggregateKind.Count)
            {
                return QueryexStoreType.QxBigInt;
            }

            QueryexStoreType inner = argument?.StoreType ?? SqlTypes.Decimal;
            return kind switch
            {
                AggregateKind.Sum => SqlTypes.SumOf(inner),
                AggregateKind.Average => SqlTypes.AverageOf(inner),
                AggregateKind.Count or AggregateKind.Minimum or AggregateKind.Maximum => inner,
                _ => inner,
            };
        }
    }

    /// <summary>
    ///     Arithmetic, or joining text.
    /// </summary>
    /// <remarks>
    ///     Kept as an operator rather than flattened into a pattern, because division has to be
    ///     written differently depending on how its operands are stored — two whole-number columns
    ///     divide to a whole number unless one side is widened first — and how something is stored
    ///     is known only when the statement is written.
    /// </remarks>
    internal sealed class PlanArithmetic : PlanValue
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="op">The operator.</param>
        /// <param name="left">The left operand.</param>
        /// <param name="right">The right operand.</param>
        internal PlanArithmetic(
            QueryexSpan span,
            ArithmeticOperator op,
            PlanValue left,
            PlanValue right)
            : base(
                span,
                op == ArithmeticOperator.Concat ? BoundType.String : BoundType.Numeric,
                SqlTypes.ArithmeticOf(op, left.StoreType, right.StoreType))
        {
            Operator = op;
            Left = left;
            Right = right;
        }

        /// <summary>The operator.</summary>
        internal ArithmeticOperator Operator { get; }

        /// <summary>The left operand.</summary>
        internal PlanValue Left { get; }

        /// <summary>The right operand.</summary>
        internal PlanValue Right { get; }
    }

    /// <summary>Arithmetic negation.</summary>
    internal sealed class PlanNegate : PlanValue
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="operand">The operand.</param>
        internal PlanNegate(QueryexSpan span, PlanValue operand)
            : base(span, BoundType.Numeric, SqlTypes.NegationOf(operand.StoreType))
        {
            Operand = operand;
        }

        /// <summary>The operand.</summary>
        internal PlanValue Operand { get; }
    }

    /// <summary>A truth value read as a scalar.</summary>
    internal sealed class PlanValueOfPredicate : PlanValue
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="inner">The predicate.</param>
        internal PlanValueOfPredicate(QueryexSpan span, PlanPredicate inner)
            : base(span, BoundType.Bool, QueryexStoreType.QxInt)
        {
            Inner = inner;
        }

        /// <summary>The predicate.</summary>
        internal PlanPredicate Inner { get; }
    }

    /// <summary>How reading a scalar as a truth value deals with the scalar being absent.</summary>
    internal enum PlanBoolGuard
    {
        /// <summary>None needed: the value is certainly present.</summary>
        None,

        /// <summary>
        ///     Test for presence, then compare. Costs a second mention of the value, so it is used
        ///     only where the value is atomic — and it is worth it there, because it leaves a plain
        ///     column comparison the backend can seek on.
        /// </summary>
        TestPresence,

        /// <summary>
        ///     Substitute falsehood for absence, then compare. Mentions the value once, at the price
        ///     of wrapping the column so the backend can no longer seek on it — which is moot,
        ///     because the values that need this form are computed rather than stored.
        /// </summary>
        SubstituteAbsent,
    }

    /// <summary>A scalar read as a truth value.</summary>
    /// <remarks>
    ///     An absent truth value has to read as false rather than as undecided. Leaving it undecided
    ///     would make a negation of it drop the row instead of keeping it, which is the one place
    ///     where the backend's three-valued logic would become visible in the language.
    /// </remarks>
    internal sealed class PlanPredicateOfValue : PlanPredicate
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="inner">The value.</param>
        /// <param name="guard">How absence is dealt with.</param>
        internal PlanPredicateOfValue(QueryexSpan span, PlanValue inner, PlanBoolGuard guard)
            : base(span)
        {
            Inner = inner;
            Guard = guard;
        }

        /// <summary>The value.</summary>
        internal PlanValue Inner { get; }

        /// <summary>How absence is dealt with.</summary>
        internal PlanBoolGuard Guard { get; }
    }

    /// <summary>A conjunction or a disjunction.</summary>
    internal sealed class PlanJunction : PlanPredicate
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="isConjunction">Whether every operand has to hold.</param>
        /// <param name="operands">The operands.</param>
        internal PlanJunction(QueryexSpan span, bool isConjunction, ImmutableArray<PlanPredicate> operands)
            : base(span)
        {
            IsConjunction = isConjunction;
            Operands = operands;
        }

        /// <summary>Whether every operand has to hold.</summary>
        internal bool IsConjunction { get; }

        /// <summary>The operands.</summary>
        internal ImmutableArray<PlanPredicate> Operands { get; }
    }

    /// <summary>A negation.</summary>
    internal sealed class PlanNegation : PlanPredicate
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="operand">The operand.</param>
        internal PlanNegation(QueryexSpan span, PlanPredicate operand)
            : base(span)
        {
            Operand = operand;
        }

        /// <summary>The operand.</summary>
        internal PlanPredicate Operand { get; }
    }

    /// <summary>A truth value already known at compile time.</summary>
    internal sealed class PlanConstantPredicate : PlanPredicate
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="value">The value.</param>
        internal PlanConstantPredicate(QueryexSpan span, bool value)
            : base(span)
        {
            Value = value;
        }

        /// <summary>The value.</summary>
        internal bool Value { get; }
    }

    /// <summary>Which way one raw comparison goes.</summary>
    internal enum PlanComparison
    {
        /// <summary>Equality.</summary>
        Equal,

        /// <summary>Inequality.</summary>
        NotEqual,

        /// <summary>Strictly less.</summary>
        Less,

        /// <summary>Less or equal.</summary>
        LessOrEqual,

        /// <summary>Strictly greater.</summary>
        Greater,

        /// <summary>Greater or equal.</summary>
        GreaterOrEqual,
    }

    /// <summary>
    ///     One raw comparison, with whatever guards it needs already built around it.
    /// </summary>
    /// <remarks>
    ///     The guards are not part of this node: they are ordinary conjunctions and absence tests
    ///     that lowering assembles, which is what keeps the writer from having to know the rules.
    /// </remarks>
    internal sealed class PlanCompare : PlanPredicate
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="comparison">Which way it goes.</param>
        /// <param name="left">The left operand.</param>
        /// <param name="right">The right operand.</param>
        internal PlanCompare(
            QueryexSpan span,
            PlanComparison comparison,
            PlanValue left,
            PlanValue right)
            : base(span)
        {
            Comparison = comparison;
            Left = left;
            Right = right;
        }

        /// <summary>Which way it goes.</summary>
        internal PlanComparison Comparison { get; }

        /// <summary>The left operand.</summary>
        internal PlanValue Left { get; }

        /// <summary>The right operand.</summary>
        internal PlanValue Right { get; }
    }

    /// <summary>An absence test.</summary>
    internal sealed class PlanIsNull : PlanPredicate
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="value">The value tested.</param>
        /// <param name="negated">Whether the test is for presence instead.</param>
        internal PlanIsNull(QueryexSpan span, PlanValue value, bool negated)
            : base(span)
        {
            Value = value;
            Negated = negated;
        }

        /// <summary>The value tested.</summary>
        internal PlanValue Value { get; }

        /// <summary>Whether the test is for presence instead.</summary>
        internal bool Negated { get; }
    }

    /// <summary>
    ///     A set-membership test the backend can seek on.
    /// </summary>
    /// <remarks>
    ///     Kept as one node rather than expanded into a chain of equalities, because that is the
    ///     whole reason the language has the construct: on an indexed column the single form is what
    ///     the backend can turn into a seek.
    /// </remarks>
    internal sealed class PlanIn : PlanPredicate
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="value">The value tested.</param>
        /// <param name="elements">The elements, every one of them certainly present.</param>
        internal PlanIn(QueryexSpan span, PlanValue value, ImmutableArray<PlanValue> elements)
            : base(span)
        {
            Value = value;
            Elements = elements;
        }

        /// <summary>The value tested.</summary>
        internal PlanValue Value { get; }

        /// <summary>The elements.</summary>
        internal ImmutableArray<PlanValue> Elements { get; }
    }

    /// <summary>
    ///     A comparison written so that each operand appears exactly once.
    /// </summary>
    /// <remarks>
    ///     Used where a group-level value cannot be given a name first: an aggregate is computed
    ///     after grouping, and the per-row mechanism that names a value runs before it. The form is
    ///     total by construction — absence matches absence and nothing else — which is exactly the
    ///     equality the language promises.
    /// </remarks>
    internal sealed class PlanSetComparison : PlanPredicate
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="left">The left operand.</param>
        /// <param name="right">The right operand.</param>
        /// <param name="negated">Whether the test is for inequality instead.</param>
        internal PlanSetComparison(QueryexSpan span, PlanValue left, PlanValue right, bool negated)
            : base(span)
        {
            Left = left;
            Right = right;
            Negated = negated;
        }

        /// <summary>The left operand.</summary>
        internal PlanValue Left { get; }

        /// <summary>The right operand.</summary>
        internal PlanValue Right { get; }

        /// <summary>Whether the test is for inequality instead.</summary>
        internal bool Negated { get; }
    }

    /// <summary>
    ///     A membership test written so that each operand appears exactly once.
    /// </summary>
    internal sealed class PlanSetMembership : PlanPredicate
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="value">The value tested.</param>
        /// <param name="elements">The elements.</param>
        internal PlanSetMembership(
            QueryexSpan span,
            PlanValue value,
            ImmutableArray<PlanValue> elements)
            : base(span)
        {
            Value = value;
            Elements = elements;
        }

        /// <summary>The value tested.</summary>
        internal PlanValue Value { get; }

        /// <summary>The elements.</summary>
        internal ImmutableArray<PlanValue> Elements { get; }
    }

    /// <summary>
    ///     One row's position in a hierarchy tested against one looked-up position.
    /// </summary>
    /// <remarks>
    ///     The raw test only. Whatever presence checks it needs are ordinary absence tests that
    ///     lowering conjoins around it, exactly as for a comparison — the backend's own test yields
    ///     its third possibility when either side is missing, and a predicate that did that would
    ///     stop being the complement of its own negation.
    /// </remarks>
    internal sealed class PlanHierarchyTest : PlanPredicate
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="span">Where the expression it came from sits in the input.</param>
        /// <param name="direction">Which way the test looks.</param>
        /// <param name="node">The row's own position.</param>
        /// <param name="key">The looked-up position.</param>
        internal PlanHierarchyTest(
            QueryexSpan span,
            HierarchyDirection direction,
            PlanValue node,
            PlanValue key)
            : base(span)
        {
            Direction = direction;
            Node = node;
            Key = key;
        }

        /// <summary>Which way the test looks.</summary>
        internal HierarchyDirection Direction { get; }

        /// <summary>The row's own position.</summary>
        internal PlanValue Node { get; }

        /// <summary>The looked-up position.</summary>
        internal PlanValue Key { get; }
    }

    /// <summary>
    ///     A semi-join: whether the subquery finds any row.
    /// </summary>
    /// <remarks>
    ///     Two-valued however its predicate is written, since an existence test has no third answer,
    ///     so it negates soundly. It reads the statement's row only through the correlation, which
    ///     compares the searched row's foreign key with the current root's key.
    /// </remarks>
    internal sealed class PlanExists : PlanPredicate
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="subquery">The subquery, its predicate already lowered.</param>
        internal PlanExists(PlanSubquery subquery)
            : base(default)
        {
            Subquery = subquery;
        }

        /// <summary>The subquery.</summary>
        internal PlanSubquery Subquery { get; }
    }

    /// <summary>
    ///     A column of the root's source that the schema leaves out, read as it is stored.
    /// </summary>
    /// <remarks>
    ///     The second place a host-authored column name enters the plan. Nothing but the select list
    ///     ever holds one: no clause can name an undeclared column, so it claims no join, no binding
    ///     and no parameter.
    /// </remarks>
    internal sealed class PlanUndeclaredColumn : PlanValue
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="table">The root, whose alias qualifies the column.</param>
        /// <param name="column">The physical column name, unquoted.</param>
        internal PlanUndeclaredColumn(JoinNode table, string column)
            : base(default, BoundType.String, QueryexStoreType.QxNVarChar(null))
        {
            Table = table;
            Column = column;
        }

        /// <summary>The root, whose alias qualifies the column.</summary>
        internal JoinNode Table { get; }

        /// <summary>The physical column name, unquoted.</summary>
        internal string Column { get; }

        /// <inheritdoc />
        internal override bool IsAtomic => true;
    }

    /// <summary>
    ///     A row's key tested against a table of keys the host supplies.
    /// </summary>
    /// <remarks>
    ///     The one predicate here that is not two-valued: an absent key, or an absent key in the
    ///     table, makes the backend's membership test neither true nor false. That is sound only
    ///     because lowering never puts one anywhere but at the top of the row filter, conjoined with
    ///     everything else, where neither true nor false keeps the row out exactly as false does — and
    ///     a row whose key is absent is never in a key set.
    /// </remarks>
    internal sealed class PlanKeySetRestriction : PlanPredicate
    {
        /// <summary>Initializes the node.</summary>
        /// <param name="key">The row's key.</param>
        /// <param name="tableSource">The host's table of keys, written as it was supplied.</param>
        internal PlanKeySetRestriction(PlanColumn key, string tableSource)
            : base(default)
        {
            Key = key;
            TableSource = tableSource;
        }

        /// <summary>The row's key.</summary>
        internal PlanColumn Key { get; }

        /// <summary>The host's table of keys, written as it was supplied.</summary>
        internal string TableSource { get; }
    }
}
