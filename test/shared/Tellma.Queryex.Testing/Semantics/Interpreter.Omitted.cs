// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Queryex.Binding;

namespace Tellma.Queryex.Testing.Semantics
{
    /// <summary>
    ///     The second reading of a predicate some of whose parameters were left out.
    /// </summary>
    /// <remarks>
    ///     <para>
    ///         Read from what leaving a parameter out means, never from the tree the compiler
    ///         rewrites: the predicate is bound here with every parameter still in it, and the rule
    ///         is applied while it is evaluated. A parameter left out imposes no restriction, so the
    ///         smallest part of a predicate that mentions one stops deciding anything — it holds
    ///         where it is asserted and fails where it is denied — and one that is merely an element
    ///         of a list leaves the list.
    ///     </para>
    ///     <para>
    ///         A rebase or a semi-join is read on the rows it reaches with the same rule, unless what
    ///         is composed inside it decides nothing whatever the row: it then decides nothing either,
    ///         and no longer asks that a related row exists.
    ///     </para>
    ///     <para>
    ///         Nothing here is remembered per node. What a part of a predicate comes to depends on
    ///         how many negations stand above it, and one bound text can sit at two places in a
    ///         filter that differ in exactly that.
    ///     </para>
    /// </remarks>
    internal sealed partial class Interpreter
    {
        /// <summary>The functions that range over the rows of a group.</summary>
        private static readonly HashSet<string> Aggregations = new(
            ["sum", "avg", "min", "max", "count"],
            StringComparer.OrdinalIgnoreCase);

        /// <summary>The position of an aggregation's condition among its arguments.</summary>
        private const int ConditionIndex = 1;

        /// <summary>Reads a row-level or group-level predicate, or an aggregation's condition.</summary>
        /// <param name="predicate">The bound predicate.</param>
        /// <returns>Whether it holds, with every omitted parameter imposing no restriction.</returns>
        internal bool Decides(TypedExpr predicate)
        {
            // With nothing left out this is the plain reading, node for node.
            return _context.Omitted.Count == 0 ? Truth(predicate) : Holds(predicate, negated: false);
        }

        /// <summary>Reads one part of a predicate's skeleton.</summary>
        /// <param name="node">The part.</param>
        /// <param name="negated">Whether an odd number of negations stand above it.</param>
        /// <returns>Whether it holds.</returns>
        private bool Holds(TypedExpr node, bool negated)
        {
            return node switch
            {
                // The skeleton: where a leaf was placed, negations, and connectives.
                TypedFilterLeaf leaf => Holds(leaf.Expression, negated),
                TypedNot not => !Holds(not.Operand, !negated),
                TypedLogical logical => Junction(logical, negated),

                // A rebase and a semi-join read what is inside them on another row, under the
                // negations above them, unless that decides nothing on any row.
                TypedVia via => Settled(via.Inner, negated) ?? Rebased(via, there => there.Holds(via.Inner, negated)),
                TypedExists exists => Settled(exists.Inner, negated) ?? Found(exists, there => there.Holds(exists.Inner, negated)),

                // The two atoms that carry a list, which an omitted element simply leaves.
                TypedIn membership => Settled(node, negated) ?? Contains(membership, skipOmitted: true),
                TypedCall call when IsHierarchyPredicate(call) => Settled(node, negated) ?? Related(
                    call,
                    string.Equals(call.Definition.Name, "descendantOf", StringComparison.OrdinalIgnoreCase),
                    skipOmitted: true),

                // Every other atom.
                _ => Settled(node, negated) ?? Truth(node),
            };
        }

        /// <summary>Combines the parts of a connective.</summary>
        /// <param name="logical">The connective.</param>
        /// <param name="negated">Whether an odd number of negations stand above it.</param>
        /// <returns>Whether it holds.</returns>
        /// <remarks>
        ///     Every operand is read whatever the answer turns out to be, as in the plain reading.
        /// </remarks>
        private bool Junction(TypedLogical logical, bool negated)
        {
            bool conjunction = logical.Operator == LogicalOperator.And;
            bool result = conjunction;
            foreach (TypedExpr operand in logical.Operands)
            {
                bool truth = Holds(operand, negated);
                result = conjunction ? result && truth : result || truth;
            }

            return result;
        }

        /// <summary>What a part of a predicate comes to on every row, when what was left out settles it.</summary>
        /// <param name="node">The part.</param>
        /// <param name="negated">Whether an odd number of negations stand above it.</param>
        /// <returns>
        ///     The truth value it has whatever the row, or null when it still decides something. A
        ///     truth value an author wrote, and a connective composed of nothing, settle nothing: only
        ///     a parameter left out does.
        /// </returns>
        private bool? Settled(TypedExpr node, bool negated)
        {
            switch (node)
            {
                // --- The skeleton ---
                case TypedFilterLeaf leaf:
                    return Settled(leaf.Expression, negated);
                case TypedNot not:
                    return !Settled(not.Operand, !negated);
                case TypedLogical logical:
                    // One operand with the deciding truth value settles a connective; one that still
                    // decides something leaves it open otherwise.
                    bool deciding = logical.Operator == LogicalOperator.Or;
                    bool?[] operands = [.. logical.Operands.Select(operand => Settled(operand, negated))];
                    return operands.Contains(deciding)
                        ? deciding
                        : operands.Length == 0 || operands.Contains(null) ? null : !deciding;
                case TypedVia via:
                    return Settled(via.Inner, negated);
                case TypedExists exists:
                    return Settled(exists.Inner, negated);

                // --- The atoms: one that restricts nothing lets every row through at its polarity ---
                case TypedIn membership:
                    return ListLifts(membership.Value, membership.Elements) ? !negated : null;
                case TypedCall call when IsHierarchyPredicate(call) && call.Arguments.Length > 0:
                    // The first argument names the row; the keys are everything after it.
                    return ListLifts(call.Arguments[0], call.Arguments[1..]) ? !negated : null;
                default:
                    return Mentions(node) ? !negated : null;
            }
        }

        /// <summary>Whether a test against a list restricts nothing.</summary>
        /// <param name="value">What is looked for in the list.</param>
        /// <param name="elements">The list's elements.</param>
        /// <returns>
        ///     True when every element was left out of the list, and when the test still mentions an
        ///     omitted parameter somewhere other than as a bare element.
        /// </returns>
        private bool ListLifts(TypedExpr value, IReadOnlyList<TypedExpr> elements)
        {
            TypedExpr[] kept = [.. elements.Where(element => !IsOmittedParameter(element))];
            return (elements.Count > 0 && kept.Length == 0) || Mentions(value) || kept.Any(Mentions);
        }

        /// <summary>Whether a node is one of the two predicates that take a list of keys.</summary>
        /// <param name="call">The call.</param>
        /// <returns>True when it is.</returns>
        private static bool IsHierarchyPredicate(TypedCall call)
        {
            return string.Equals(call.Definition.Name, "descendantOf", StringComparison.OrdinalIgnoreCase)
                || string.Equals(call.Definition.Name, "ancestorOf", StringComparison.OrdinalIgnoreCase);
        }

        /// <summary>Whether a node is, by itself, a parameter that was left out.</summary>
        /// <param name="node">The node.</param>
        /// <returns>True when it is.</returns>
        private bool IsOmittedParameter(TypedExpr node)
        {
            return node is TypedParameter parameter && _context.Omitted.Contains(parameter.Symbol.Name);
        }

        /// <summary>Whether a node mentions a parameter that was left out.</summary>
        /// <param name="node">The node.</param>
        /// <returns>True when it does.</returns>
        /// <remarks>
        ///     The condition of an aggregation is a predicate of its own: it decides which rows the
        ///     aggregation reads, and a parameter left out of it lifts that restriction rather than
        ///     whatever the aggregation's result is compared with.
        /// </remarks>
        private bool Mentions(TypedExpr node)
        {
            if (IsOmittedParameter(node))
            {
                return true;
            }

            bool aggregation = node is TypedCall call && Aggregations.Contains(call.Definition.Name);

            IReadOnlyList<TypedExpr> children = node.Children;
            for (int index = 0; index < children.Count; index++)
            {
                if (aggregation && index == ConditionIndex)
                {
                    continue;
                }

                if (Mentions(children[index]))
                {
                    return true;
                }
            }

            return false;
        }
    }
}
