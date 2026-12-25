// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Queryex;

namespace Tellma.Core.Crud
{
    /// <summary>The users an answer may name as the creator or the last modifier of a row; the default names nobody.</summary>
    internal readonly record struct NamedModifiers
    {
        /// <summary>Whether every user may be named.</summary>
        public bool Everyone { get; private init; }

        /// <summary>The one user who may be named without a query; null for nobody when not everyone may.</summary>
        private int? UserId { get; init; }

        /// <summary>
        ///     The caller's filter on users, which admits further users to be named by an answer that
        ///     reads their rows under it; null when no other user may be named.
        /// </summary>
        public FilterTree? Filter { get; private init; }

        /// <summary>
        ///     Whether a user these leave out is one the caller may not read. False when nobody but the
        ///     caller is named only because the session is below the assurance a read of users asks for,
        ///     so that a read after a step-up may still name them.
        /// </summary>
        public bool IsFinal { get; private init; }

        /// <summary>Every user.</summary>
        public static NamedModifiers All { get; } = new() { Everyone = true, IsFinal = true };

        /// <summary>One user, and the users a filter admits.</summary>
        /// <param name="userId">The user's id.</param>
        /// <param name="filter">The filter on users; null for the one user alone.</param>
        /// <param name="isFinal">Whether a user these leave out is one the caller may not read.</param>
        /// <returns>The users.</returns>
        public static NamedModifiers Only(int userId, FilterTree? filter, bool isFinal)
        {
            return new() { UserId = userId, Filter = filter, IsFinal = isFinal };
        }

        /// <summary>Whether a user may be named without asking <see cref="Filter" />.</summary>
        /// <param name="modifierId">The user's id; null for a row with no modifier known.</param>
        /// <returns>True when they may.</returns>
        public bool Include(int? modifierId)
        {
            return Everyone || (modifierId is not null && modifierId == UserId);
        }
    }
}
