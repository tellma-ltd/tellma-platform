// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Access;
using Tellma.Core.Queryex;

namespace Tellma.Core.Crud.Query
{
    // Spec 0015 §5.2 step 4 and spec 0014 §4.3: the run refuses a path the caller may not read before
    // it asks for the step-up of one they may, so a start says the same of the same text. A caller who
    // may not read a path is told so, never to run the work while they wait, which would refuse it too.
    /// <summary>
    ///     The entities that queued work reads, found from the text of its statements before it is
    ///     queued: a path the caller may not read is refused as the run would refuse it, and what is
    ///     left is every entity whose sensitive read the run would ask a sign-in for. Reads no row.
    ///     Scoped.
    /// </summary>
    /// <param name="evaluator">The caller's access decisions.</param>
    /// <param name="traversal">The traversal rule.</param>
    /// <param name="database">The tenant's database, whose schema the paths resolve in.</param>
    internal sealed class UnattendedReads(AccessEvaluator evaluator, QueryTraversalRule traversal, ITenantDatabase database)
    {
        /// <summary>The entities the statements read, past what they show as a related one.</summary>
        /// <param name="root">The entity the work is of, whose own read the caller has been asked for.</param>
        /// <param name="texts">The statements' paths, in the order the run checks them.</param>
        /// <param name="cancellationToken">Cancels the decisions.</param>
        /// <returns>The entities' names, the root first.</returns>
        /// <exception cref="ForbiddenException">The caller may not read a path, named with the entity that refuses it.</exception>
        public async Task<IReadOnlyList<string>> OfAsync(string root, IReadOnlyList<UnattendedText> texts, CancellationToken cancellationToken)
        {
            ArgumentException.ThrowIfNullOrWhiteSpace(root);
            ArgumentNullException.ThrowIfNull(texts);
            QueryexSchema schema = database.Schema;
            for (bool rechecked = false; ; rechecked = true)
            {
                // --- Every path under the caller's decisions, as the run walks them ---
                UserAccess access = await evaluator.GetAccessAsync(cancellationToken).ConfigureAwait(false);
                Dictionary<string, AccessDecision> decided = new(StringComparer.OrdinalIgnoreCase);
                AccessDecision Decide(string entity)
                {
                    if (!decided.TryGetValue(entity, out AccessDecision? decision))
                    {
                        decision = evaluator.DecideFor(access, [new SecurableRef(entity, AccessActions.Read)])[0];
                        decided[entity] = decision;
                    }

                    return decision;
                }

                List<string> reads = [root];
                ForbiddenException? refused = null;
                foreach (UnattendedText text in texts)
                {
                    (IReadOnlyList<TraversalRefusal> refusals, IReadOnlyCollection<string> fullReads) = traversal.Reads(schema, text.Entity, text.Paths, Decide, text.Under is not null);
                    if (refusals.Count > 0)
                    {
                        refused = QueryTraversalRule.Refused(refusals[0], text.Under);
                        break;
                    }

                    reads.AddRange(fullReads);
                }

                if (refused is null)
                {
                    return reads;
                }

                // --- No batch compared the set's tags for the refusal, so it is re-checked once, as the run re-checks it ---
                if (rechecked || (await evaluator.RecheckAsync(refused.Resource, AccessActions.Read, cancellationToken).ConfigureAwait(false)).Outcome != AccessOutcome.Unrestricted)
                {
                    throw refused;
                }
            }
        }
    }

    /// <summary>The paths of one statement that queued work runs.</summary>
    /// <param name="Entity">The entity the paths read from.</param>
    /// <param name="Paths">The paths.</param>
    /// <param name="Under">The path that reached the entity, when a navigation did, so the entity's own columns are checked too; null when it is the statement's root.</param>
    internal sealed record UnattendedText(string Entity, IReadOnlyList<PathUse> Paths, IReadOnlyList<string>? Under = null);
}
