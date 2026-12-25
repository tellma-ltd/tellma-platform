// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Crud
{
    /// <summary>The users an answer may name as the creator or the last modifier of a row; the default names nobody.</summary>
    internal readonly record struct NamedModifiers
    {
        /// <summary>Whether every user may be named.</summary>
        public bool Everyone { get; private init; }

        /// <summary>The one user who may be named; null for nobody when not everyone may.</summary>
        private int? UserId { get; init; }

        /// <summary>Every user.</summary>
        public static NamedModifiers All { get; } = new() { Everyone = true };

        /// <summary>One user alone.</summary>
        /// <param name="userId">The user's id.</param>
        /// <returns>The users.</returns>
        public static NamedModifiers Only(int userId)
        {
            return new() { UserId = userId };
        }

        /// <summary>Whether a user may be named.</summary>
        /// <param name="modifierId">The user's id; null for a row with no modifier known.</param>
        /// <returns>True when they may.</returns>
        public bool Include(int? modifierId)
        {
            return Everyone || (modifierId is not null && modifierId == UserId);
        }
    }
}
