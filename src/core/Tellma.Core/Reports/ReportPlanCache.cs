// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Options;
using System.Diagnostics.CodeAnalysis;
using Tellma.Core.Abstractions.Reports;

namespace Tellma.Core.Reports
{
    // Spec 0033 §8.10: one least-recently-used cache of PlanCacheSize plans per process. A plan
    // holds no viewer's part, so one entry serves every viewer; nothing invalidates an entry, since
    // a save or a settings change that adds a language changes the key and the old entry ages out.
    /// <summary>The process's cache of planned reports, least recently used out first.</summary>
    internal sealed class ReportPlanCache
    {
        /// <summary>The most plans the cache holds.</summary>
        private readonly int _capacity;

        /// <summary>Guards the entries and their order, which move together.</summary>
        private readonly Lock _gate = new();

        /// <summary>The entries, by key.</summary>
        private readonly Dictionary<ReportPlanKey, LinkedListNode<(ReportPlanKey Key, ReportPlan Plan)>> _entries = [];

        /// <summary>The entries in use order, the least recently used first.</summary>
        private readonly LinkedList<(ReportPlanKey Key, ReportPlan Plan)> _order = new();

        /// <summary>Creates the cache.</summary>
        /// <param name="options">The reports' options, whose plan cache size bounds it.</param>
        public ReportPlanCache(IOptions<ReportsOptions> options)
        {
            ArgumentNullException.ThrowIfNull(options);
            _capacity = options.Value.PlanCacheSize;
        }

        /// <summary>How many plans the cache holds.</summary>
        public int Count
        {
            get
            {
                lock (_gate)
                {
                    return _entries.Count;
                }
            }
        }

        /// <summary>Looks a plan up, marking it as the most recently used.</summary>
        /// <param name="key">The key.</param>
        /// <param name="plan">The plan, when the cache holds it.</param>
        /// <returns>True when the cache holds it.</returns>
        public bool TryGet(ReportPlanKey key, [NotNullWhen(true)] out ReportPlan? plan)
        {
            ArgumentNullException.ThrowIfNull(key);
            lock (_gate)
            {
                if (!_entries.TryGetValue(key, out LinkedListNode<(ReportPlanKey Key, ReportPlan Plan)>? node))
                {
                    plan = null;
                    return false;
                }

                _order.Remove(node);
                _order.AddLast(node);
                plan = node.Value.Plan;
                return true;
            }
        }

        /// <summary>Stores a plan, dropping the least recently used ones past the capacity.</summary>
        /// <param name="key">The key.</param>
        /// <param name="plan">The plan, which must have no problem.</param>
        public void Set(ReportPlanKey key, ReportPlan plan)
        {
            ArgumentNullException.ThrowIfNull(key);
            ArgumentNullException.ThrowIfNull(plan);
            lock (_gate)
            {
                // --- A key already held takes the new plan as the most recently used ---
                if (_entries.Remove(key, out LinkedListNode<(ReportPlanKey Key, ReportPlan Plan)>? existing))
                {
                    _order.Remove(existing);
                }

                _entries[key] = _order.AddLast((key, plan));

                // --- Past the capacity, the least recently used go ---
                while (_entries.Count > _capacity && _order.First is LinkedListNode<(ReportPlanKey Key, ReportPlan Plan)> oldest)
                {
                    _order.RemoveFirst();
                    _ = _entries.Remove(oldest.Value.Key);
                }
            }
        }

        /// <summary>
        ///     The plan under a key: the cached one, else the one planned now, cached when planning
        ///     found no problem. Two callers that miss at once may both plan; the later plan wins.
        /// </summary>
        /// <param name="key">The key.</param>
        /// <param name="plan">Plans the report on a miss.</param>
        /// <returns>The planning: the cached plan with no problem, or what planning found.</returns>
        public ReportPlanning GetOrPlan(ReportPlanKey key, Func<ReportPlanning> plan)
        {
            ArgumentNullException.ThrowIfNull(key);
            ArgumentNullException.ThrowIfNull(plan);
            if (TryGet(key, out ReportPlan? cached))
            {
                return new ReportPlanning(cached, []);
            }

            // Planning runs outside the lock: it reads only the schema, and the engine's own caches are thread-safe.
            ReportPlanning planned = plan();
            if (planned is { Plan: ReportPlan fresh, Problems.Count: 0 })
            {
                Set(key, fresh);
            }

            return planned;
        }
    }
}
