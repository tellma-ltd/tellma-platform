// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Collections.Immutable;
using Tellma.Core.Queryex.Diagnostics;
using Tellma.Core.Queryex.Emit;
using Tellma.Core.Queryex.Lowering;
using Tellma.Core.Queryex.Nullity;
using Tellma.Core.Queryex.Syntax;

namespace Tellma.Core.Queryex.Pipeline
{
    /// <summary>
    ///     Compiles a whole query: every clause against one shared context, and then one statement.
    /// </summary>
    /// <remarks>
    ///     The clauses cannot be compiled apart and stitched together afterwards. They share a join
    ///     tree, an alias sequence, and a parameter table, and the select list decides facts the
    ///     other clauses are compiled against — so the order things happen in here is part of what
    ///     the output means, not an implementation detail.
    /// </remarks>
    internal static class QueryCompiler
    {
        /// <summary>Compiles one query.</summary>
        /// <param name="compiler">The stage runner, which remembers what it has already done.</param>
        /// <param name="spec">The query.</param>
        /// <param name="options">The compilation options.</param>
        /// <param name="restrictions">The query's key-set restrictions, resolved against the schema.</param>
        /// <param name="omitted">The parameters the compilation leaves out, resolved.</param>
        /// <returns>The compiled query, or the diagnostics that stopped it.</returns>
        internal static QueryexResult<CompiledQuery> Compile(
            ExpressionCompiler compiler,
            QuerySpec spec,
            QueryCompilationOptions options,
            ImmutableArray<ResolvedRestriction> restrictions,
            OmittedParameters omitted)
        {
            DiagnosticSink sink = new();
            CompilationBudget budget = new(options.Limits);
            NullityMap nullity = new();
            QueryClauses clauses = new(compiler, spec, options, sink, budget, nullity, restrictions, omitted);

            if (!clauses.TryBind())
            {
                return new QueryexResult<CompiledQuery>(sink.Drain());
            }

            RelationalPlan plan = clauses.Lower();
            if (sink.Count > 0)
            {
                return new QueryexResult<CompiledQuery>(sink.Drain());
            }

            // The batch is assembled from the two parts rather than the parts cut out of the batch,
            // so the identity a host composing the statement relies on holds by construction. A
            // table-calendar value computed ahead of the statement is opaque to the optimizer unless
            // the statement is planned against it, which matters only where a predicate reads it
            // (0010 §F.11). The hint follows the body rather than sitting in it, since a body is
            // embedded where the backend takes no hint (0010 §F.3).
            (string prologue, string body) = StatementEmitter.Write(plan);
            bool recompile = PlanWalk.PredicatesReadAComputedVariable(plan);
            return new QueryexResult<CompiledQuery>(new CompiledQuery
            {
                Sql = StatementEmitter.Batch(prologue, body, recompile),
                Prologue = prologue,
                Body = body,
                Recompile = recompile,
                Parameters = StatementEmitter.Parameters(plan.Parameters),
                Columns = [.. plan.Select.Select(static item => item.Column)],
                Measures = clauses.Measures,
                ContainsLocalized = clauses.ContainsLocalized,
            });
        }

        /// <summary>
        ///     Whether a parsed select list would derive at least one grouping key.
        /// </summary>
        /// <param name="list">The parsed select list.</param>
        /// <returns>True when at least one item would become a key.</returns>
        /// <remarks>
        ///     Read off the parse rather than the bound tree, because binding needs the answer: an
        ///     aggregation over a query that groups by nothing can yield no value at all, and an
        ///     aggregation over one that does yields one per group. Nothing here needs a schema —
        ///     whether a name is a function call or a path is settled by the grammar, and which
        ///     functions aggregate is fixed by the registry.
        /// </remarks>
        internal static bool DerivesGroupingKeys(ExpressionListSyntax list)
        {
            foreach (ExpressionItemSyntax item in list.Items)
            {
                if (!ContainsAggregation(item.Expression) && ContainsPath(item.Expression))
                {
                    return true;
                }
            }

            return false;
        }

        /// <summary>Whether a parsed expression calls an aggregating function anywhere.</summary>
        /// <param name="node">The parsed expression.</param>
        /// <returns>True when it does.</returns>
        private static bool ContainsAggregation(SyntaxNode node)
        {
            if (node is CallSyntax call && Functions.FunctionRegistry.IsAggregate(call.Name))
            {
                return true;
            }

            foreach (SyntaxNode child in node.Children)
            {
                if (ContainsAggregation(child))
                {
                    return true;
                }
            }

            return false;
        }

        /// <summary>Whether a parsed expression names a path anywhere.</summary>
        /// <param name="node">The parsed expression.</param>
        /// <returns>True when it does.</returns>
        private static bool ContainsPath(SyntaxNode node)
        {
            if (node is PathSyntax)
            {
                return true;
            }

            foreach (SyntaxNode child in node.Children)
            {
                if (ContainsPath(child))
                {
                    return true;
                }
            }

            return false;
        }
    }
}
