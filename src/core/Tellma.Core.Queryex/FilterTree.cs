// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using static System.FormattableString;

namespace Tellma.Core.Queryex
{
    /// <summary>
    ///     A predicate composed structurally from independent expression leaves.
    /// </summary>
    /// <remarks>
    ///     <para>
    ///         Plain data: serializable, loggable, diffable. The engine parses and binds each leaf
    ///         itself and then combines the bound trees, so a caller never produces or consumes a
    ///         bound tree and never concatenates text.
    ///     </para>
    ///     <para>
    ///         That the conjunction happens over complete trees is what makes composition safe: no
    ///         operator inside a leaf can bind more tightly than the connective above it. Textual
    ///         concatenation cannot promise that, and gets it wrong in exactly the case that
    ///         matters — appending a criterion <c>C</c> to a user filter of <c>A or B</c> yields
    ///         <c>A or B and C</c>, which grants access to every row matching <c>A</c>.
    ///     </para>
    /// </remarks>
    public abstract class FilterTree
    {
        /// <summary>
        ///     The deepest a composed tree may be.
        /// </summary>
        /// <remarks>
        ///     Composition nests as deep as there are criteria to combine, which in practice is two
        ///     or three: a reader's own filter under a conjunction with a disjunction of the
        ///     criteria they are permitted by. The ceiling is here because the engine reads this tree
        ///     by recursion in several places, one of them before it has looked at any of the
        ///     caller's limits, and an arbitrarily deep tree would end those walks on the stack
        ///     rather than in a diagnostic.
        /// </remarks>
        public const int MaxDepth = 64;

        /// <summary>Initializes the node. The set of node kinds is closed.</summary>
        /// <param name="depth">The height of this subtree, this node included.</param>
        private protected FilterTree(int depth)
        {
            Depth = depth;
        }

        /// <summary>The height of this subtree, this node included.</summary>
        internal int Depth { get; }

        /// <summary>A single expression.</summary>
        /// <param name="text">The expression text, which must not be empty or whitespace.</param>
        /// <returns>The leaf node.</returns>
        /// <exception cref="ArgumentException">
        ///     <paramref name="text" /> is null, empty, or whitespace. "Empty means unrestricted" is
        ///     the right reading for a user's filter and a catastrophic one for an access-control
        ///     criterion, and this type cannot tell the two apart; a caller with nothing to
        ///     contribute omits the node instead.
        /// </exception>
        public static FilterTree Leaf(string text)
        {
            return new LeafNode(RequireText(text), null);
        }

        /// <summary>A single expression, stamped with the Queryex version it was validated under.</summary>
        /// <param name="text">The expression text, which must not be empty or whitespace.</param>
        /// <param name="queryexVersion">
        ///     The version stored beside the text. The leaf binds under it, whatever version the rest
        ///     of the compilation names.
        /// </param>
        /// <returns>The leaf node.</returns>
        /// <exception cref="ArgumentException">
        ///     <paramref name="text" /> is null, empty, or whitespace.
        /// </exception>
        /// <exception cref="ArgumentOutOfRangeException">
        ///     <paramref name="queryexVersion" /> is one this engine does not compile.
        /// </exception>
        /// <remarks>
        ///     A composed tree mixes criteria saved at different times: an access criterion stored
        ///     years ago beside a filter typed a moment ago. Each was validated under the version
        ///     stamped beside it, so each binds under that version rather than under one chosen for
        ///     the whole query. Refused here rather than at compilation, so a stale stamp is reported
        ///     at the call that read it from storage.
        /// </remarks>
        public static FilterTree Leaf(string text, int queryexVersion)
        {
            string required = RequireText(text);
            return QueryexLanguage.IsSupported(queryexVersion)
                ? new LeafNode(required, queryexVersion)
                : throw new ArgumentOutOfRangeException(
                    nameof(queryexVersion),
                    queryexVersion,
                    "This engine does not compile that Queryex version.");
        }

        /// <summary>Checks a leaf's text.</summary>
        /// <param name="text">The expression text.</param>
        /// <returns>The same text.</returns>
        /// <exception cref="ArgumentException">The text is null, empty, or whitespace.</exception>
        private static string RequireText(string text)
        {
            return string.IsNullOrWhiteSpace(text)
                ? throw new ArgumentException(
                    "A filter leaf must carry an expression. Omit the node instead of passing empty text.",
                    nameof(text))
                : text;
        }

        /// <summary>The height one node adds to the deepest of its children.</summary>
        /// <param name="children">The children.</param>
        /// <param name="parameterName">The caller's parameter name, for the exception.</param>
        /// <returns>The node's own height.</returns>
        /// <exception cref="ArgumentException">The result would exceed the ceiling.</exception>
        private static int DepthOf(IReadOnlyList<FilterTree> children, string parameterName)
        {
            int deepest = 0;
            foreach (FilterTree child in children)
            {
                deepest = Math.Max(deepest, child.Depth);
            }

            // Rejected as it is built rather than when it is compiled, so that a caller assembling a
            // tree in a loop learns at the step that went wrong.
            return deepest < MaxDepth
                ? deepest + 1
                : throw new ArgumentException(
                    Invariant($"A composed filter must not nest deeper than {MaxDepth} levels."),
                    parameterName);
        }

        /// <summary>The conjunction of the given children.</summary>
        /// <param name="children">The conjuncts. An empty set is <c>true</c>.</param>
        /// <returns>The conjunction node.</returns>
        /// <exception cref="ArgumentNullException"><paramref name="children" /> is null.</exception>
        /// <exception cref="ArgumentException">
        ///     A child is null, or the result would nest deeper than <see cref="MaxDepth" />.
        /// </exception>
        public static FilterTree And(IReadOnlyList<FilterTree> children)
        {
            FilterTree[] copy = Copy(children, nameof(children));
            return new AndNode(copy, DepthOf(copy, nameof(children)));
        }

        /// <summary>The disjunction of the given children.</summary>
        /// <param name="children">
        ///     The disjuncts. An empty set is <c>false</c>: an empty set of permissions must deny
        ///     access, not grant it. A fold with the wrong identity is a privilege-escalation bug,
        ///     which is why the value is fixed here rather than left to each caller's helper.
        /// </param>
        /// <returns>The disjunction node.</returns>
        /// <exception cref="ArgumentNullException"><paramref name="children" /> is null.</exception>
        /// <exception cref="ArgumentException">
        ///     A child is null, or the result would nest deeper than <see cref="MaxDepth" />.
        /// </exception>
        public static FilterTree Or(IReadOnlyList<FilterTree> children)
        {
            FilterTree[] copy = Copy(children, nameof(children));
            return new OrNode(copy, DepthOf(copy, nameof(children)));
        }

        /// <summary>The negation of the given operand.</summary>
        /// <param name="operand">The operand to negate.</param>
        /// <returns>The negation node.</returns>
        /// <exception cref="ArgumentNullException"><paramref name="operand" /> is null.</exception>
        /// <exception cref="ArgumentException">
        ///     The result would nest deeper than <see cref="MaxDepth" />.
        /// </exception>
        public static FilterTree Not(FilterTree operand)
        {
            ArgumentNullException.ThrowIfNull(operand);

            return new NotNode(operand, DepthOf([operand], nameof(operand)));
        }

        /// <summary>A criterion written against the row a to-one navigation path reaches.</summary>
        /// <param name="navigation">
        ///     The dotted path of to-one navigations from the current root, such as <c>Invoice</c> or
        ///     <c>Line.Invoice</c>. Each segment is resolved against the schema when the tree is
        ///     compiled.
        /// </param>
        /// <param name="inner">
        ///     The criterion, whose paths resolve from the entity the navigation path reaches.
        /// </param>
        /// <returns>The node.</returns>
        /// <exception cref="ArgumentNullException">An argument is null.</exception>
        /// <exception cref="ArgumentException">
        ///     The path is empty or has an empty segment, or the result would nest deeper than
        ///     <see cref="MaxDepth" />.
        /// </exception>
        /// <remarks>
        ///     <para>
        ///         True for a row whose navigation path reaches a row on which <paramref name="inner" />
        ///         is true, and false when the path reaches no row. The criterion is rebased onto the
        ///         navigation structurally rather than rewritten as text, which would need a parser on
        ///         the host's side, mangle literals and context functions, and lose each leaf's version
        ///         stamp.
        ///     </para>
        ///     <para>
        ///         A row-level construct: it is refused in a group-level predicate.
        ///     </para>
        /// </remarks>
        public static FilterTree Via(string navigation, FilterTree inner)
        {
            ArgumentNullException.ThrowIfNull(navigation);
            ArgumentNullException.ThrowIfNull(inner);

            // Checked for shape here, where the caller built it; whether each segment is a
            // navigation is a question for the schema, which only compilation has.
            foreach (string segment in navigation.Split('.'))
            {
                if (string.IsNullOrWhiteSpace(segment))
                {
                    throw new ArgumentException(
                        "A navigation path is one or more navigation names separated by dots, with none of them empty.",
                        nameof(navigation));
                }
            }

            return new ViaNode(navigation, inner, DepthOf([inner], nameof(inner)));
        }

        /// <summary>
        ///     True for a row that some row of another entity points at, through one of that entity's
        ///     navigations, while satisfying a criterion.
        /// </summary>
        /// <param name="entity">The logical name of the entity whose rows are searched.</param>
        /// <param name="navigation">
        ///     The navigation of <paramref name="entity" /> that points at the current root.
        /// </param>
        /// <param name="inner">
        ///     The criterion a pointing row must satisfy, whose paths resolve from
        ///     <paramref name="entity" />. <c>And([])</c> asks for any pointing row at all.
        /// </param>
        /// <returns>The node.</returns>
        /// <exception cref="ArgumentNullException">An argument is null.</exception>
        /// <exception cref="ArgumentException">
        ///     A name is empty or whitespace, or the result would nest deeper than
        ///     <see cref="MaxDepth" />.
        /// </exception>
        /// <remarks>
        ///     <para>
        ///         A semi-join, so it never multiplies the rows it filters and an aggregation over
        ///         them stays sound. Its negation is the plain complement: a row with no such pointing
        ///         row. The language itself gains no collection syntax; a host composes this node.
        ///     </para>
        ///     <para>
        ///         A row-level construct: it is refused in a group-level predicate.
        ///     </para>
        /// </remarks>
        public static FilterTree Exists(string entity, string navigation, FilterTree inner)
        {
            ArgumentNullException.ThrowIfNull(entity);
            ArgumentNullException.ThrowIfNull(navigation);
            ArgumentNullException.ThrowIfNull(inner);

            return string.IsNullOrWhiteSpace(entity)
                ? throw new ArgumentException("An entity name must not be empty.", nameof(entity))
                : string.IsNullOrWhiteSpace(navigation)
                    ? throw new ArgumentException("A navigation name must not be empty.", nameof(navigation))
                    : new ExistsNode(entity, navigation, inner, DepthOf([inner], nameof(inner)));
        }

        /// <summary>A criterion that has to mean the same for every reader's language.</summary>
        /// <param name="inner">The criterion.</param>
        /// <returns>The node.</returns>
        /// <exception cref="ArgumentNullException"><paramref name="inner" /> is null.</exception>
        /// <exception cref="ArgumentException">
        ///     The result would nest deeper than <see cref="MaxDepth" />.
        /// </exception>
        /// <remarks>
        ///     True exactly where <paramref name="inner" /> is, and compiled as it is. A localized field
        ///     anywhere inside is refused with a diagnostic, at any depth and through rebases and
        ///     semi-joins, so a stored criterion that decides access never decides it by language.
        ///     What stands beside the node may still read one.
        /// </remarks>
        public static FilterTree LanguageNeutral(FilterTree inner)
        {
            ArgumentNullException.ThrowIfNull(inner);

            return new LanguageNeutralNode(inner, DepthOf([inner], nameof(inner)));
        }

        /// <summary>Validates a child list and takes a defensive copy of it.</summary>
        /// <param name="children">The children supplied by the caller.</param>
        /// <param name="parameterName">The caller's parameter name, for the exception.</param>
        /// <returns>An immutable copy.</returns>
        private static FilterTree[] Copy(IReadOnlyList<FilterTree> children, string parameterName)
        {
            ArgumentNullException.ThrowIfNull(children, parameterName);

            // Copied rather than captured: a tree is compiled and cached, and a caller that kept a
            // mutable list could otherwise change what a cached compilation was keyed on.
            FilterTree[] copy = [.. children];
            foreach (FilterTree child in copy)
            {
                if (child is null)
                {
                    throw new ArgumentException("A filter tree child must not be null.", parameterName);
                }
            }

            return copy;
        }

        /// <summary>A single expression, parsed and bound on its own.</summary>
        public sealed class LeafNode : FilterTree
        {
            /// <summary>Initializes the leaf.</summary>
            /// <param name="text">The expression text.</param>
            /// <param name="queryexVersion">The version stamped on it, or null when it has none.</param>
            internal LeafNode(string text, int? queryexVersion)
                : base(1)
            {
                Text = text;
                QueryexVersion = queryexVersion;
            }

            /// <summary>The expression text.</summary>
            public string Text { get; }

            /// <summary>
            ///     The Queryex version the leaf was stamped with, or null when it was built without
            ///     one.
            /// </summary>
            /// <remarks>
            ///     A leaf without a stamp binds under the version the compilation or the discovery
            ///     names. A stamped one binds under its own.
            /// </remarks>
            public int? QueryexVersion { get; }
        }

        /// <summary>The conjunction of zero or more children. Empty is <c>true</c>.</summary>
        public sealed class AndNode : FilterTree
        {
            /// <summary>Initializes the conjunction.</summary>
            /// <param name="children">The conjuncts.</param>
            /// <param name="depth">The height of this subtree.</param>
            internal AndNode(IReadOnlyList<FilterTree> children, int depth)
                : base(depth)
            {
                Children = children;
            }

            /// <summary>The conjuncts, in the order the caller supplied them.</summary>
            public IReadOnlyList<FilterTree> Children { get; }
        }

        /// <summary>The disjunction of zero or more children. Empty is <c>false</c>.</summary>
        public sealed class OrNode : FilterTree
        {
            /// <summary>Initializes the disjunction.</summary>
            /// <param name="children">The disjuncts.</param>
            /// <param name="depth">The height of this subtree.</param>
            internal OrNode(IReadOnlyList<FilterTree> children, int depth)
                : base(depth)
            {
                Children = children;
            }

            /// <summary>The disjuncts, in the order the caller supplied them.</summary>
            public IReadOnlyList<FilterTree> Children { get; }
        }

        /// <summary>The negation of one operand.</summary>
        public sealed class NotNode : FilterTree
        {
            /// <summary>Initializes the negation.</summary>
            /// <param name="operand">The operand.</param>
            /// <param name="depth">The height of this subtree.</param>
            internal NotNode(FilterTree operand, int depth)
                : base(depth)
            {
                Operand = operand;
            }

            /// <summary>The negated operand.</summary>
            public FilterTree Operand { get; }
        }

        /// <summary>A criterion rebased onto the row a to-one navigation path reaches.</summary>
        public sealed class ViaNode : FilterTree
        {
            /// <summary>Initializes the node.</summary>
            /// <param name="navigation">The dotted navigation path.</param>
            /// <param name="inner">The rebased criterion.</param>
            /// <param name="depth">The height of this subtree.</param>
            internal ViaNode(string navigation, FilterTree inner, int depth)
                : base(depth)
            {
                Navigation = navigation;
                Inner = inner;
            }

            /// <summary>The dotted navigation path, as the caller wrote it.</summary>
            public string Navigation { get; }

            /// <summary>The criterion, whose paths resolve from the path's target.</summary>
            public FilterTree Inner { get; }
        }

        /// <summary>
        ///     A semi-join: some row of another entity points at this row and satisfies a criterion.
        /// </summary>
        public sealed class ExistsNode : FilterTree
        {
            /// <summary>Initializes the node.</summary>
            /// <param name="entity">The entity whose rows are searched.</param>
            /// <param name="navigation">Its navigation to the current root.</param>
            /// <param name="inner">The criterion a pointing row must satisfy.</param>
            /// <param name="depth">The height of this subtree.</param>
            internal ExistsNode(string entity, string navigation, FilterTree inner, int depth)
                : base(depth)
            {
                Entity = entity;
                Navigation = navigation;
                Inner = inner;
            }

            /// <summary>The logical name of the entity whose rows are searched, as the caller wrote it.</summary>
            public string Entity { get; }

            /// <summary>
            ///     The navigation of <see cref="Entity" /> that points at the current root, as the
            ///     caller wrote it.
            /// </summary>
            public string Navigation { get; }

            /// <summary>The criterion, whose paths resolve from <see cref="Entity" />.</summary>
            public FilterTree Inner { get; }
        }

        /// <summary>A criterion that may read no localized field.</summary>
        public sealed class LanguageNeutralNode : FilterTree
        {
            /// <summary>Initializes the node.</summary>
            /// <param name="inner">The criterion.</param>
            /// <param name="depth">The height of this subtree.</param>
            internal LanguageNeutralNode(FilterTree inner, int depth)
                : base(depth)
            {
                Inner = inner;
            }

            /// <summary>The criterion, whose paths resolve as they would without this node.</summary>
            public FilterTree Inner { get; }
        }
    }
}
