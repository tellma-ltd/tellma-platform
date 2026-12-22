// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Queryex;

namespace Tellma.Core.Crud.Query
{
    // The composition is spec 0015 §5.2 steps 3 to 5; the search is §5.2.1; the arguments are §4.3.
    /// <summary>
    ///     Composes an admitted query into the spec, the arguments and the options of the batch's one
    ///     row read, and compiles it under the pipeline's ceilings so every diagnostic is reported
    ///     before the round trip, located in the clause the caller wrote. A singleton: it holds no
    ///     caller state.
    /// </summary>
    /// <param name="engine">The engine.</param>
    /// <param name="discoveries">The discovery cache.</param>
    internal sealed class QueryPlanner(QueryexEngine engine, QueryDiscoveries discoveries)
    {
        /// <summary>The active-only conjunct of an activatable surface.</summary>
        public const string ActiveOnly = "IsActive = true";

        /// <summary>
        ///     The second branch of an activatable tree's conjunct when a read keeps the ancestors of its
        ///     active rows: a row whose active subtree, which counts the row itself only while it is
        ///     active, holds any active row.
        /// </summary>
        public const string HoldsActive = "ActiveSubtreeCount > 0";

        /// <summary>Composes and compiles a query.</summary>
        /// <param name="surface">The surface it runs on.</param>
        /// <param name="shape">The admitted request.</param>
        /// <param name="schema">The tenant's schema.</param>
        /// <param name="root">The root, of that schema.</param>
        /// <param name="accessFilter">The caller's read filter on the root; null when unrestricted.</param>
        /// <param name="customSearch">The service's branch replacing the searchable columns'; null for the platform's.</param>
        /// <param name="hasUser">Whether the batch runs for a user, so the engine admits <c>me</c>.</param>
        /// <param name="contentSlot">The reader's content slot, which the batch compiles the plan's localized fields for.</param>
        /// <returns>The plan.</returns>
        /// <exception cref="BadRequestException">An argument does not convert, or a parameter takes a name the search binds.</exception>
        /// <exception cref="InvalidQueryException">The composed query does not compile.</exception>
        /// <exception cref="InvalidOperationException">The platform's own text does not compile.</exception>
        public PlannedQuery Plan(
            QuerySurface surface, QueryShape shape, QueryexSchema schema, EntityDescriptor root, FilterTree? accessFilter, FilterTree? customSearch, bool hasUser, int contentSlot)
        {
            ArgumentNullException.ThrowIfNull(surface);
            ArgumentNullException.ThrowIfNull(shape);
            ArgumentNullException.ThrowIfNull(schema);
            ArgumentNullException.ThrowIfNull(root);

            // --- The caller's parameters: discovered once per clause texts, bound from the JSON ---
            QueryDiscovery discovery = discoveries.Discover(schema, root, shape);
            QueryArguments arguments = QueryArgumentValues.Bind(discovery.Declarations, shape.Arguments);

            // --- The filter: the caller's leaves, the named filters, then the platform's conjuncts ---
            List<FilterTree> conjuncts = [];
            List<Conjunct> origins = [];
            foreach ((int index, string text) in shape.Filters)
            {
                conjuncts.Add(FilterTree.Leaf(text));
                origins.Add(new Conjunct(ConjunctKind.UserFilter, index));
            }

            foreach ((int index, _, FilterTree tree) in shape.NamedFilters)
            {
                conjuncts.Add(tree);
                origins.Add(new Conjunct(ConjunctKind.NamedFilter, index));
            }

            // The rows a tree read picks, such as its roots: the platform's, never located on the caller's text.
            foreach (FilterTree tree in shape.PlatformFilters)
            {
                conjuncts.Add(tree);
                origins.Add(new Conjunct(ConjunctKind.Platform, -1));
            }

            // Spec 0030 §16.2: an activatable tree's read by parent keeps the inactive rows that hold an
            // active one, so a browse tree never drops a branch whose ancestor was deactivated.
            if (surface.IsActivatable && !shape.IncludeInactive)
            {
                conjuncts.Add(shape.KeepsActiveAncestors ? FilterTree.Or([FilterTree.Leaf(ActiveOnly), FilterTree.Leaf(HoldsActive)]) : FilterTree.Leaf(ActiveOnly));
                origins.Add(new Conjunct(ConjunctKind.Platform, -1));
            }

            if (shape.Search is string search)
            {
                SearchFilter lowered = QuerySearch.Lower(surface, root, search, customSearch);
                Bind(arguments, discovery.Result, lowered);
                conjuncts.Add(lowered.Tree);
                origins.Add(new Conjunct(ConjunctKind.Platform, -1));
            }

            if (accessFilter is not null)
            {
                conjuncts.Add(accessFilter);
                origins.Add(new Conjunct(ConjunctKind.Platform, -1));
            }

            // --- The select and the ordering: the caller's, else the surface's ---
            // An aggregate has no Id to order by, so its select orders its groups: paging needs an
            // ordering, and the select is the only list every grouped query can order by.
            string select = shape.Select ?? surface.DefaultSelectFor(schema, root);
            (string orderBy, OrderingSource ordering) = shape.OrderBy is string sent
                ? (sent, OrderingSource.Sent)
                : shape.Aggregate ? (select, OrderingSource.Select) : (shape.DefaultOrderBy ?? surface.DefaultOrderBy, OrderingSource.Default);
            QuerySpec spec = new()
            {
                Root = root,
                Select = select,
                Aggregate = shape.Aggregate,
                Filter = conjuncts.Count == 0 ? null : FilterTree.And(conjuncts),
                Having = shape.Having is string having ? FilterTree.Leaf(having) : null,
                OrderBy = orderBy,
                Skip = shape.Skip,
                Take = shape.Take,
            };

            // --- The compilation: under the pipeline's ceilings, every diagnostic before the round trip ---
            QueryexResult<CompiledQuery> compiled = engine.CompileQuery(spec, new QueryCompilationOptions
            {
                Schema = schema,
                QueryexVersion = QueryexLanguage.Version,
                Parameters = arguments.Declarations,
                OmittedParameters = arguments.Omitted,
                HasUser = hasUser,
                ContentSlot = contentSlot,
                Limits = QueryexProfiles.PipelineLimits,
            });
            if (compiled.Value is not CompiledQuery query)
            {
                CompositionMap map = new(origins, shape.Select is not null, ordering);
                throw new InvalidQueryException(QueryDiagnostics.Locate(compiled.Diagnostics, map, surface.Resource));
            }

            // --- The options: the count under its cap, the ancestors through the access filter alone ---
            RowQueryOptions options = new()
            {
                CountCap = shape.IncludeCount ? surface.Limits.CountCap : null,
                IncludeAncestors = shape.IncludeAncestors,
                AncestorsFilter = shape.IncludeAncestors ? accessFilter : null,
                CaptureKeys = shape.IncludeAncestors,
            };
            return new PlannedQuery(spec, arguments, options, discovery.Result, query, shape.Select is not null);
        }

        /// <summary>
        ///     Refuses a select item the wire cannot carry: a geography value has no JSON encoding,
        ///     so selecting one is refused, while filters, orderings and having may use it.
        /// </summary>
        /// <param name="plan">The plan.</param>
        /// <param name="resource">The root's resource, for a defect's message.</param>
        /// <exception cref="InvalidQueryException">The caller's select has a geography item: one diagnostic per such item.</exception>
        /// <exception cref="InvalidOperationException">The surface's default select has a geography item.</exception>
        public static void RequireSelectable(PlannedQuery plan, string resource)
        {
            ArgumentNullException.ThrowIfNull(plan);
            IReadOnlyList<QueryexDiagnostic> refused = Unselectable(plan.Compiled, plan.Spec.Select);
            if (refused.Count == 0)
            {
                return;
            }

            // The surface's own select is the platform's defect, not the caller's.
            if (!plan.SelectSent)
            {
                string item = refused[0].Arguments.Single(static argument => argument.Key == "item").Value;
                throw new InvalidOperationException(
                    string.Create(CultureInfo.InvariantCulture, $"The {resource} default select reads the geography value '{item}', which no page can carry."));
            }

            throw new InvalidQueryException(refused);
        }

        /// <summary>
        ///     The select items of a compiled statement that no page can carry: each geography item,
        ///     as a diagnostic at its select item with its span in the select and its text.
        /// </summary>
        /// <param name="compiled">The compiled statement.</param>
        /// <param name="select">The statement's select, whose items the compiled columns are slices of.</param>
        /// <returns>One diagnostic per geography item, in select order; empty when every item can be carried.</returns>
        internal static IReadOnlyList<QueryexDiagnostic> Unselectable(CompiledQuery compiled, string select)
        {
            ArgumentNullException.ThrowIfNull(compiled);
            ArgumentNullException.ThrowIfNull(select);
            List<QueryexDiagnostic> refused = [];
            int from = 0;
            foreach (QueryexColumn column in compiled.Columns)
            {
                // Each item's text is a slice of the select, in order, so its span is found after the previous item.
                int start = select.IndexOf(column.Text, from, StringComparison.Ordinal);
                if (start >= 0)
                {
                    from = start + column.Text.Length;
                }

                if (column.Type == QueryexType.QxGeography)
                {
                    refused.Add(new QueryexDiagnostic(
                        ValidationCodes.QueryGeographyNotSelectable,
                        new QueryexSpan(Math.Max(start, 0), column.Text.Length),
                        QueryDiagnostics.SelectItem(column.Ordinal),
                        [new KeyValuePair<string, string>("item", column.Text)]));
                }
            }

            return refused;
        }

        /// <summary>
        ///     Binds a search's parameters beside the caller's. While a search applies, a caller's
        ///     parameter named as any parameter a search can bind is refused, whichever ones this
        ///     text binds, so whether a query runs never turns on what the user typed to search.
        /// </summary>
        /// <param name="arguments">The caller's bound arguments.</param>
        /// <param name="discovery">The discovery of the caller's clauses.</param>
        /// <param name="search">The lowered search.</param>
        /// <exception cref="BadRequestException">A caller's parameter takes a name a search binds.</exception>
        private static void Bind(QueryArguments arguments, DiscoveryResult discovery, SearchFilter search)
        {
            if (discovery.Parameters.FirstOrDefault(static parameter => QuerySearch.Parameters.Contains(parameter.Name)) is { } taken)
            {
                throw new BadRequestException(
                    $"The parameter '@{taken.Name}' takes a name the search binds while a search applies; rename it in the query.",
                    new Dictionary<string, object?>(StringComparer.Ordinal) { ["parameter"] = taken.Name });
            }

            foreach ((QueryexParameterDeclaration declaration, object? value) in search.Parameters)
            {
                _ = arguments.Add(declaration, value);
            }
        }
    }

    /// <summary>A composed, compiled query: what the batch's row read appends, and what the rules after compilation read.</summary>
    /// <param name="Spec">The spec.</param>
    /// <param name="Arguments">Every parameter's declaration and value: the caller's and the search's.</param>
    /// <param name="Options">The count, the ancestors and the key capture.</param>
    /// <param name="Discovery">The discovery of the caller's own clauses, which the traversal rule checks.</param>
    /// <param name="Compiled">The compilation, whose columns the select-type rule checks.</param>
    /// <param name="SelectSent">Whether the caller sent the select, rather than the surface defaulting it.</param>
    internal sealed record PlannedQuery(QuerySpec Spec, QueryArguments Arguments, RowQueryOptions Options, DiscoveryResult Discovery, CompiledQuery Compiled, bool SelectSent)
    {
        /// <summary>
        ///     Whether a clause reads a localized field, so the page depends on the reader's language:
        ///     the caller's, a named filter's, a custom search's or the default order's. An access
        ///     filter never reads one.
        /// </summary>
        public bool Localized => Compiled.ContainsLocalized;
    }
}
