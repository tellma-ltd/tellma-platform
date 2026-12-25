// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Caching;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Data.Queries;
using Tellma.Core.Queryex;

namespace Tellma.Core.Crud.Save
{
    // Spec 0015 §5.1 composes every batch for the permission set its prologue confirms, so the round
    // trips of one write may run under different sets. A write already under way may finish under the
    // set it began with, but one consistent set must authorise all of it: a row judged inside the
    // old Save filter and checked after the write under the new one would make a move neither set
    // allows. So the decisions the rounds relied on are kept, and a batch composed under different
    // ones is refused as stale before anything commits. The comparison is of decisions (the outcome
    // and the filter), never of sets, and does not tell a narrower filter from a wider one. It is
    // made in memory while a batch is composed, so it costs no round trip and takes no lock.
    /// <summary>
    ///     The access one write was judged under: the decisions its validation rounds relied on, and
    ///     the permission sets its validators ran under.
    /// </summary>
    /// <remarks>
    ///     A role membership whose window opens or closes while the write runs moves no version tag
    ///     and leaves the set's grants as they are, so it is not seen as a change of the set. A
    ///     row-level decision is taken again at the time of each batch, so one that rests on the
    ///     window is compared as it stands then; what a validator judged from the set itself is not
    ///     judged again. A write is judged at the time it checks, and the exposure lasts no longer
    ///     than the write.
    /// </remarks>
    internal sealed class JudgedAccess
    {
        /// <summary>The decisions relied on, each as first used, by securable and by whether the persist can check it again.</summary>
        private readonly Dictionary<(string Resource, string Action, bool Target), Reliance> _relied = [];

        /// <summary>The permission set the validators started under; null until noted, or until a first batch is composed.</summary>
        private UserAccess? _began;

        /// <summary>The permission set the first round that ran was answered under; null before any ran.</summary>
        private UserAccess? _answered;

        /// <summary>Whether the validators started under another permission set than a batch is composed for.</summary>
        /// <param name="user">The connected user the batch is composed for.</param>
        /// <returns>True when the set moved since; false before the write's first batch.</returns>
        public bool Moved(ConnectedUser user)
        {
            ArgumentNullException.ThrowIfNull(user);
            return _began is not null && !SameSet(_began, user.Access);
        }

        // An open frame's work may have run rounds of its own before it enlisted anything; they
        // answered no validator, so they say nothing of what the validators judged. The decisions
        // they relied on are kept.
        /// <summary>Notes the permission set the write's validators start under; the rounds before them answered none.</summary>
        /// <param name="access">The caller's set, as the scope holds it when they start.</param>
        public void Begin(UserAccess access)
        {
            ArgumentNullException.ThrowIfNull(access);
            _began = access;
            _answered = null;
        }

        // A recomposition of the first round takes every row-level decision again, so it is never
        // refused here. A set that moved between two rounds with every decision the same is no
        // refusal either: the persist deals with what the validators judged under the set before,
        // running the write's own again in memory and refusing the groups', which cannot run again.
        /// <summary>Refuses a round composed for a user for whom a decision an earlier round relied on is no longer the same.</summary>
        /// <param name="user">The connected user the round is composed for.</param>
        /// <param name="rechecksTargets">Whether the persist checks the target rows again under its own decisions.</param>
        /// <exception cref="StaleContextException">The earlier rounds were judged under other permissions.</exception>
        public void EnterRound(ConnectedUser user, bool rechecksTargets)
        {
            ArgumentNullException.ThrowIfNull(user);
            _began ??= user.Access;
            EnsureDecisionsHold(user, rechecksTargets);
        }

        /// <summary>Notes the permission set a round was answered under, once its results were read; the first round's is kept.</summary>
        /// <param name="user">The connected user the round ran for.</param>
        public void CompleteRound(ConnectedUser user)
        {
            ArgumentNullException.ThrowIfNull(user);
            _answered ??= user.Access;
        }

        // A host's own validators run again in memory when the set moved; an enlisted group's never do,
        // so a group they judged is refused.
        /// <summary>
        ///     Refuses a persist composed for a permission set a group it carries was not judged under,
        ///     or for a user for whom a decision a round relied on is no longer the same.
        /// </summary>
        /// <param name="user">The connected user the persist is composed for.</param>
        /// <param name="groupsValidated">Whether a validator judged the rows of a group the persist carries.</param>
        /// <param name="rechecksTargets">Whether the persist checks the target rows again under its own decisions.</param>
        /// <exception cref="StaleContextException">What the persist would commit was judged under other permissions.</exception>
        public void EnterPersist(ConnectedUser user, Func<bool> groupsValidated, bool rechecksTargets)
        {
            ArgumentNullException.ThrowIfNull(user);
            ArgumentNullException.ThrowIfNull(groupsValidated);
            if (!JudgedAllUnder(user.Access) && groupsValidated())
            {
                throw Stale();
            }

            _began ??= user.Access;
            EnsureDecisionsHold(user, rechecksTargets);
        }

        /// <summary>Keeps a decision a round's rows were judged under.</summary>
        /// <param name="decision">The decision, as the round that ran was composed with.</param>
        /// <param name="again">Takes the decision again for another connected user.</param>
        /// <param name="target">Whether it judged the write's own target rows, which a persist may check again inside its transaction.</param>
        /// <exception cref="StaleContextException">An earlier round relied on another decision for the same securable.</exception>
        public void Rely(AccessDecision decision, Func<ConnectedUser, AccessDecision> again, bool target)
        {
            ArgumentNullException.ThrowIfNull(decision);
            ArgumentNullException.ThrowIfNull(again);
            (string Resource, string Action, bool Target) key = (decision.Resource, decision.Action, target);
            if (!_relied.TryAdd(key, new Reliance(decision, again)) && !Same(_relied[key].Decision, decision))
            {
                throw Stale();
            }
        }

        // What a group's validators judged, they judged from two sources. The rows their rounds loaded,
        // a role's permissions among them, hold while the permissions tag of the first answered round
        // stands. The caller's own set, which they may read before they await that round (the role
        // escalation test does), is compared by its grants: the tenant's tag moves with every change to
        // any role, and a first round recomposed for a change that left the caller's grants alone
        // answered validators that read the same grants, so it is no reason to refuse.
        /// <summary>Whether everything the validators judged, the rows and the caller's own grants, is judged alike under a set.</summary>
        /// <param name="access">The set.</param>
        /// <returns>True when it is; true too before any validator started.</returns>
        private bool JudgedAllUnder(UserAccess access)
        {
            return _began is null || (SameSet(_answered ?? _began, access) && (ReferenceEquals(_began, access) || _began.Grants.SequenceEqual(access.Grants)));
        }

        // An instance reloads a set that reached its maximum age, so the same permissions may come as
        // another object; the two version tags a set was built under name what it holds.
        /// <summary>Whether two sets are the same caller's permissions at the same version.</summary>
        /// <param name="left">One set.</param>
        /// <param name="right">The other.</param>
        /// <returns>True when they are.</returns>
        private static bool SameSet(UserAccess left, UserAccess right)
        {
            return ReferenceEquals(left, right)
                || (left.IsSystem == right.IsSystem
                    && left.TenantId == right.TenantId
                    && left.UserId == right.UserId
                    && left.Tag == right.Tag
                    && left.UserTag == right.UserTag);
        }

        /// <summary>Whether two decisions admit the same rows: the same outcome under the same filter, whatever grants gave it.</summary>
        /// <param name="left">One decision.</param>
        /// <param name="right">The other.</param>
        /// <returns>True when they do.</returns>
        private static bool Same(AccessDecision left, AccessDecision right)
        {
            return ReferenceEquals(left, right)
                || (left.Outcome == right.Outcome && (ReferenceEquals(left.Filter, right.Filter) || string.Equals(Text(left.Filter), Text(right.Filter), StringComparison.Ordinal)));
        }

        /// <summary>A filter's structural text, in which no two filters are alike.</summary>
        /// <param name="filter">The filter; null for a decision without one.</param>
        /// <returns>The text.</returns>
        private static string Text(FilterTree? filter)
        {
            return QueryStatementKey.For("access").Add(filter).Build(QueryexLimits.Default).Text;
        }

        /// <summary>Refuses a connected user for whom a decision the rounds relied on is no longer the same.</summary>
        /// <param name="user">The connected user a batch is composed for.</param>
        /// <param name="rechecksTargets">Whether the persist checks the target rows again, so their decisions may differ.</param>
        /// <exception cref="StaleContextException">A decision differs.</exception>
        private void EnsureDecisionsHold(ConnectedUser user, bool rechecksTargets)
        {
            foreach (((string _, string _, bool target), Reliance relied) in _relied)
            {
                if (!(target && rechecksTargets) && !Same(relied.Decision, relied.Again(user)))
                {
                    throw Stale();
                }
            }
        }

        /// <summary>The refusal, naming the permissions the write was judged under.</summary>
        /// <returns>The exception.</returns>
        private StaleContextException Stale()
        {
            return new StaleContextException([new VersionTagDependency(VersionTagNames.Permissions, new VersionTag(_began?.Tag ?? Guid.Empty), VersionTagMismatchPolicy.Rerun)]);
        }

        /// <summary>A decision relied on, and how to take it again.</summary>
        /// <param name="Decision">The decision as first used.</param>
        /// <param name="Again">Takes the decision for another connected user.</param>
        private sealed record Reliance(AccessDecision Decision, Func<ConnectedUser, AccessDecision> Again);
    }
}
