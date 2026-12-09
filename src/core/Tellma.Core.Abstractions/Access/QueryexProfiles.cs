// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Queryex;

namespace Tellma.Core.Abstractions.Access
{
    /// <summary>
    ///     The platform's Queryex limit profiles: one for validating a single stored permission filter,
    ///     one for every pipeline compile, which must admit the disjunction a caller's grants compose,
    ///     and one for a report's statements, which a report's checks and runs compile under.
    /// </summary>
    public static class QueryexProfiles
    {
        /// <summary>
        ///     The profile a stored permission filter is validated under: at most 2048 characters (the
        ///     column's width), 8 joins, 64 parameters and 512 typed nodes; every other limit at the
        ///     engine's default.
        /// </summary>
        public static QueryexLimits AccessLimits { get; } = QueryexLimits.Default with
        {
            MaxInputLength = AccessOptions.FilterColumnLength,
            MaxJoins = 8,
            MaxParameters = 64,
            MaxTypedNodes = 512,
        };

        /// <summary>
        ///     The profile of every pipeline compile: 1024 parameters and 64 joins, the floor the
        ///     composed permission disjunction needs, and 512 list items, as a report's run admits, so
        ///     a filter a report runs also runs on its drill-through list; every other limit at the
        ///     engine's default.
        /// </summary>
        public static QueryexLimits PipelineLimits { get; } = QueryexLimits.Default with
        {
            MaxParameters = 1024,
            MaxJoins = 64,
            MaxListItems = 512,
        };

        /// <summary>
        ///     The profile of a report's statements, at save and at every run: 512 list items, since a
        ///     report's terms expand into several items each, 64 joins and 1024 parameters, as the
        ///     pipeline admits, and 8192 typed nodes for the larger statements a report composes; and
        ///     65,536 characters and 16,384 tokens per clause, so the select a report of the most
        ///     columns expands into is not refused for its length before those limits judge it. Every
        ///     other limit is at the engine's default.
        /// </summary>
        public static QueryexLimits ReportLimits { get; } = QueryexLimits.Default with
        {
            MaxListItems = 512,
            MaxJoins = 64,
            MaxParameters = 1024,
            MaxTypedNodes = 8192,

            // Spec 0033 §8.8 names only the four limits above, but at the default 8192 characters a
            // list of 100 navigation columns, each expanding into a key and three name twins, is refused
            // for its select's length alone.
            MaxInputLength = 65_536,
            MaxTokens = 16_384,
        };
    }
}
