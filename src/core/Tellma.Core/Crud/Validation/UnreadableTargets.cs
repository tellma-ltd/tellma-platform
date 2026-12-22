// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Logging;
using System.Collections.Concurrent;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Data;

namespace Tellma.Core.Crud.Validation
{
    // The startup check of the reference targets judges properties, and a load is code, so a visible
    // load that no grant could ever admit shows only when it runs.
    /// <summary>
    ///     Warns of a visible load of an entity nobody can read, once per entity for the life of the
    ///     process: the load finds no row for any caller, and without the warning nothing says why.
    ///     Singleton, safe to call from concurrent operations.
    /// </summary>
    /// <param name="logger">The log.</param>
    internal sealed class UnreadableTargets(ILogger<UnreadableTargets> logger)
    {
        /// <summary>The entities warned of, by name.</summary>
        private readonly ConcurrentDictionary<string, bool> _warned = new(StringComparer.Ordinal);

        /// <summary>Warns of an entity, unless it was already warned of.</summary>
        /// <param name="target">The entity loaded.</param>
        /// <param name="guarded">The resource whose securables guard it with no read among them; null when nothing guards it.</param>
        public void Report(EntityMetadata target, string? guarded)
        {
            ArgumentNullException.ThrowIfNull(target);
            if (!_warned.TryAdd(target.Name, true))
            {
                return;
            }

            if (guarded is null)
            {
                CrudLog.VisibleLoadUnguarded(logger, target.Name);
            }
            else
            {
                CrudLog.VisibleLoadUnreadable(logger, target.Name, guarded, AccessActions.Read);
            }
        }
    }
}
