// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using System.Text;
using System.Text.Json;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Calendars;
using Tellma.Core.Queryex;

namespace Tellma.Core.Crud.Query
{
    // The ceilings are spec 0015 §2.5 and §5.2 step 2; the named filters and the search strip are
    // §5.2 step 3 and §5.2.1.
    /// <summary>
    ///     A query request admitted against its surface's ceilings, read once: the page, the search
    ///     text without its bidi controls, the clauses the caller sent and the named filters
    ///     resolved. Admission performs no I/O, so it refuses before any round trip.
    /// </summary>
    internal sealed class QueryShape
    {
        /// <summary>The page size of a request that sends none.</summary>
        public const int DefaultTake = 50;

        /// <summary>The ordering of a tree read whose root declares none: by key.</summary>
        public const string KeyOrder = "Id";

        /// <summary>Creates a shape; through the admitting factories only.</summary>
        private QueryShape()
        {
        }

        /// <summary>The caller's select; null when the caller sent none.</summary>
        public string? Select { get; private init; }

        /// <summary>The caller's filters that carry text, each with its index in the request.</summary>
        public IReadOnlyList<(int Index, string Text)> Filters { get; private init; } = [];

        /// <summary>The named filters, each with its index in the request and its tree.</summary>
        public IReadOnlyList<(int Index, string Name, FilterTree Tree)> NamedFilters { get; private init; } = [];

        /// <summary>The caller's having clause; null when the caller sent none.</summary>
        public string? Having { get; private init; }

        /// <summary>The caller's ordering; null when the caller sent none.</summary>
        public string? OrderBy { get; private init; }

        /// <summary>The rows to skip.</summary>
        public int Skip { get; private init; }

        /// <summary>The page size.</summary>
        public int Take { get; private init; }

        /// <summary>The search text without its bidi controls; null when there is no search.</summary>
        public string? Search { get; private init; }

        /// <summary>The caller's arguments, by parameter name ignoring case.</summary>
        public IReadOnlyDictionary<string, JsonElement> Arguments { get; private init; } = new Dictionary<string, JsonElement>(StringComparer.OrdinalIgnoreCase);

        /// <summary>Whether the page carries the capped count.</summary>
        public bool IncludeCount { get; private init; }

        /// <summary>Whether the page carries its matches' ancestors: asked for, on a tree stack, of a page of rows.</summary>
        public bool IncludeAncestors { get; private init; }

        /// <summary>Whether inactive rows are included.</summary>
        public bool IncludeInactive { get; private init; }

        /// <summary>
        ///     While inactive rows are excluded, whether the activatable conjunct still keeps an inactive
        ///     row that holds an active descendant, as an activatable tree's read by parent does, so
        ///     every active row it reads comes with its ancestors and no branch is dropped.
        /// </summary>
        public bool KeepsActiveAncestors { get; private init; }

        /// <summary>Whether the select is an aggregation.</summary>
        public bool Aggregate { get; private init; }

        /// <summary>The ordering of a shape that sends none, in place of the surface's; null keeps the surface's.</summary>
        public string? DefaultOrderBy { get; private init; }

        /// <summary>The platform's own conjuncts beside the caller's, such as the roots-only leaf of a tree read; empty for a query.</summary>
        public IReadOnlyList<FilterTree> PlatformFilters { get; private init; } = [];

        /// <summary>
        ///     Admits a get-by-parent-ids request against its tree surface: no paging, no search, no
        ///     count and no ancestors; the read takes one row beyond the page-size ceiling, so a tree
        ///     level beyond it is told from one that fills it.
        /// </summary>
        /// <param name="request">The request.</param>
        /// <param name="surface">The tree surface it runs on.</param>
        /// <param name="platformFilters">The platform's conjuncts that pick the rows, such as the roots-only leaf.</param>
        /// <param name="activeSubtrees">
        ///     Whether the tree counts each row's active subtree, so a read of active rows alone also
        ///     keeps the inactive rows that hold one.
        /// </param>
        /// <returns>The shape.</returns>
        /// <exception cref="BadRequestException">Two arguments whose names differ only in case.</exception>
        /// <exception cref="InvalidQueryException">A named filter the surface does not declare.</exception>
        public static QueryShape AdmitParentIds(ParentIdsRequest request, QuerySurface surface, IReadOnlyList<FilterTree> platformFilters, bool activeSubtrees)
        {
            ArgumentNullException.ThrowIfNull(request);
            ArgumentNullException.ThrowIfNull(surface);
            ArgumentNullException.ThrowIfNull(platformFilters);

            // --- The clauses: blank text is a clause not sent ---
            List<(int, string)> filters = [];
            for (int index = 0; index < (request.Filters?.Count ?? 0); index++)
            {
                if (Text(request.Filters![index]) is string filter)
                {
                    filters.Add((index, filter));
                }
            }

            // --- The ordering of a request that sends none: the declared one, else the key (spec 0015 §5.4) ---
            return new QueryShape
            {
                Select = Text(request.Select),
                Filters = filters,
                NamedFilters = Named(request.NamedFilters, surface),
                OrderBy = Text(request.OrderBy),
                DefaultOrderBy = surface.DeclaredOrderBy ?? KeyOrder,
                Skip = 0,
                Take = surface.Limits.MaxTake == int.MaxValue ? int.MaxValue : surface.Limits.MaxTake + 1,
                Arguments = ByName(request.Arguments),
                IncludeInactive = request.IncludeInactive,
                KeepsActiveAncestors = activeSubtrees,
                PlatformFilters = [.. platformFilters],
            };
        }

        /// <summary>
        ///     Admits one statement of an Excel row source: its select and its ordering, and on the
        ///     row source's own root the clauses of a by-query source. No page-size ceiling, skip
        ///     window or count cap binds it, since the row source pages at the take ceiling itself;
        ///     the search length does.
        /// </summary>
        /// <param name="surface">The surface of the statement's root.</param>
        /// <param name="select">The select, the columns joined.</param>
        /// <param name="orderBy">The ordering the caller names; null for none.</param>
        /// <param name="defaultOrderBy">The platform's ordering when the caller names none, which answers for no path of its own.</param>
        /// <param name="clauses">The by-query source's clauses; null for none.</param>
        /// <param name="skip">The rows to skip.</param>
        /// <param name="take">The page size.</param>
        /// <returns>The shape.</returns>
        /// <exception cref="BadRequestException">Two arguments whose names differ only in case.</exception>
        /// <exception cref="LimitExceededException">The search text exceeds its ceiling.</exception>
        /// <exception cref="InvalidQueryException">A named filter the surface does not declare.</exception>
        public static QueryShape AdmitRows(QuerySurface surface, string select, string? orderBy, string defaultOrderBy, ExportSource.ByQuery? clauses, int skip, int take)
        {
            ArgumentNullException.ThrowIfNull(surface);
            ArgumentException.ThrowIfNullOrWhiteSpace(select);
            ArgumentException.ThrowIfNullOrWhiteSpace(defaultOrderBy);

            // --- The search, once its bidi controls are stripped, under its ceiling: empty is no search ---
            string? search = Strip(clauses?.Search);
            if (search is not null && search.Length > surface.Limits.MaxSearchLength)
            {
                throw new LimitExceededException(LimitNames.MaxSearchLength, search.Length, surface.Limits.MaxSearchLength);
            }

            // --- The clauses: blank text is a clause not sent ---
            List<(int, string)> filters = [];
            for (int index = 0; index < (clauses?.Filters?.Count ?? 0); index++)
            {
                if (Text(clauses!.Filters![index]) is string filter)
                {
                    filters.Add((index, filter));
                }
            }

            // --- Only a by-query source sees active rows alone; by ids, every row, and a dependent or
            // a lookup reads every row its restriction names (spec 0015 §15) ---
            return new QueryShape
            {
                Select = select,
                Filters = filters,
                NamedFilters = Named(clauses?.NamedFilters, surface),
                OrderBy = orderBy,
                DefaultOrderBy = defaultOrderBy,
                Skip = skip,
                Take = take,
                Search = search,
                Arguments = ByName(clauses?.Arguments),
                IncludeInactive = clauses?.IncludeInactive ?? true,
            };
        }

        /// <summary>Admits a request against its surface.</summary>
        /// <param name="request">The request.</param>
        /// <param name="surface">The surface it runs on.</param>
        /// <returns>The shape.</returns>
        /// <exception cref="BadRequestException">A negative skip, a page size below one, a having clause without an aggregation, or two arguments whose names differ only in case.</exception>
        /// <exception cref="LimitExceededException">The page size, the skip window or the search length exceeds its ceiling.</exception>
        /// <exception cref="InvalidQueryException">A named filter the surface does not declare.</exception>
        public static QueryShape Admit(QueryRequest request, QuerySurface surface)
        {
            ArgumentNullException.ThrowIfNull(request);
            ArgumentNullException.ThrowIfNull(surface);

            // --- The page: absent is 50; nothing is ever clamped ---
            int skip = request.Skip;
            int take = request.Take ?? DefaultTake;
            if (skip < 0)
            {
                throw new BadRequestException("The rows to skip cannot be negative.", Argument("skip", skip));
            }

            if (take < 1)
            {
                throw new BadRequestException("The page size must be at least one row.", Argument("take", take));
            }

            if (take > surface.Limits.MaxTake)
            {
                throw new LimitExceededException(LimitNames.MaxTake, take, surface.Limits.MaxTake);
            }

            long window = (long)skip + take;
            if (window > surface.Limits.MaxSkipWindow)
            {
                throw new LimitExceededException(LimitNames.SkipWindow, (int)Math.Min(window, int.MaxValue), surface.Limits.MaxSkipWindow);
            }

            // --- The search, once its bidi controls are stripped: empty is no search ---
            string? search = Strip(request.Search);
            if (search is not null && search.Length > surface.Limits.MaxSearchLength)
            {
                throw new LimitExceededException(LimitNames.MaxSearchLength, search.Length, surface.Limits.MaxSearchLength);
            }

            // --- The clauses: blank text is a clause not sent ---
            string? having = Text(request.Having);
            if (having is not null && !request.Aggregate)
            {
                throw new BadRequestException("A having clause applies to an aggregate query only.");
            }

            List<(int, string)> filters = [];
            for (int index = 0; index < (request.Filters?.Count ?? 0); index++)
            {
                if (Text(request.Filters![index]) is string filter)
                {
                    filters.Add((index, filter));
                }
            }

            return new QueryShape
            {
                Select = Text(request.Select),
                Filters = filters,
                NamedFilters = Named(request.NamedFilters, surface),
                Having = having,
                OrderBy = Text(request.OrderBy),
                Skip = skip,
                Take = take,
                Search = search,
                Arguments = ByName(request.Arguments),
                IncludeCount = request.IncludeCount,
                IncludeAncestors = request.IncludeAncestors && surface.IsTree && !request.Aggregate,
                IncludeInactive = request.IncludeInactive,
                Aggregate = request.Aggregate,
            };
        }

        /// <summary>A search text without its bidi controls (ZWJ and ZWNJ kept); null when nothing is left.</summary>
        /// <param name="text">The text as sent.</param>
        /// <returns>The stripped text, or null.</returns>
        internal static string? Strip(string? text)
        {
            if (string.IsNullOrEmpty(text))
            {
                return null;
            }

            // Most texts carry no control, so they are returned as they are.
            if (!text.Any(CalendarText.IsBidiControl))
            {
                return text;
            }

            StringBuilder stripped = new(text.Length);
            foreach (char c in text.Where(static c => !CalendarText.IsBidiControl(c)))
            {
                _ = stripped.Append(c);
            }

            return stripped.Length == 0 ? null : stripped.ToString();
        }

        /// <summary>A clause's text, or null when it is absent or blank.</summary>
        /// <param name="text">The text as sent.</param>
        /// <returns>The text, or null.</returns>
        private static string? Text(string? text)
        {
            return string.IsNullOrWhiteSpace(text) ? null : text;
        }

        /// <summary>
        ///     Checks named filters against the ones a stack declares, as a query admits them: every
        ///     name it does not declare is one diagnostic at its index, all reported together.
        /// </summary>
        /// <param name="names">The names as sent; null for none.</param>
        /// <param name="declared">The stack's named filters.</param>
        /// <exception cref="InvalidQueryException">A name the stack does not declare.</exception>
        public static void CheckNamedFilters(IReadOnlyList<string>? names, IReadOnlyDictionary<string, FilterTree> declared)
        {
            ArgumentNullException.ThrowIfNull(declared);
            _ = Named(names, declared);
        }

        /// <summary>
        ///     Resolves the named filters in request order; every name the surface does not declare is
        ///     one diagnostic at its index, all reported together.
        /// </summary>
        /// <param name="names">The names as sent.</param>
        /// <param name="surface">The surface.</param>
        /// <returns>The filters.</returns>
        private static List<(int, string, FilterTree)> Named(IReadOnlyList<string>? names, QuerySurface surface)
        {
            return Named(names, surface.NamedFilters);
        }

        /// <summary>Resolves the named filters in request order against the ones declared.</summary>
        /// <param name="names">The names as sent.</param>
        /// <param name="declared">The named filters declared.</param>
        /// <returns>The filters.</returns>
        private static List<(int, string, FilterTree)> Named(IReadOnlyList<string>? names, IReadOnlyDictionary<string, FilterTree> declared)
        {
            List<(int, string, FilterTree)> named = [];
            List<QueryexDiagnostic>? unknown = null;
            for (int index = 0; index < (names?.Count ?? 0); index++)
            {
                string name = names![index] ?? string.Empty;
                if (declared.TryGetValue(name, out FilterTree? tree))
                {
                    named.Add((index, name, tree));
                    continue;
                }

                (unknown ??= []).Add(new QueryexDiagnostic(
                    ValidationCodes.QueryUnknownNamedFilter,
                    new QueryexSpan(0, name.Length),
                    QueryDiagnostics.NamedFilter(index),
                    [new KeyValuePair<string, string>("name", name)]));
            }

            return unknown is null ? named : throw new InvalidQueryException(unknown);
        }

        /// <summary>The arguments by name ignoring case; two names that differ only in case are refused.</summary>
        /// <param name="arguments">The arguments as sent.</param>
        /// <returns>The arguments.</returns>
        private static Dictionary<string, JsonElement> ByName(IReadOnlyDictionary<string, JsonElement>? arguments)
        {
            Dictionary<string, JsonElement> byName = new(StringComparer.OrdinalIgnoreCase);
            foreach ((string name, JsonElement value) in arguments ?? new Dictionary<string, JsonElement>())
            {
                if (!byName.TryAdd(name, value))
                {
                    throw new BadRequestException(
                        string.Create(CultureInfo.InvariantCulture, $"The arguments name the parameter '{name}' twice, in two cases."),
                        Argument("parameter", name));
                }
            }

            return byName;
        }

        /// <summary>One argument of a refusal.</summary>
        /// <param name="name">The argument's name.</param>
        /// <param name="value">Its value.</param>
        /// <returns>The arguments.</returns>
        private static Dictionary<string, object?> Argument(string name, object? value)
        {
            return new Dictionary<string, object?>(StringComparer.Ordinal) { [name] = value };
        }
    }
}
