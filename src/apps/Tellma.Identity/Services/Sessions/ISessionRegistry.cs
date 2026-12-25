// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Identity.Data.Entities;

namespace Tellma.Identity.Services.Sessions
{
    /// <summary>The outcome of one prune sweep.</summary>
    /// <param name="Expired">Active sessions marked terminated because their cookie has lapsed.</param>
    /// <param name="Removed">Terminated session rows deleted past the retention window.</param>
    public sealed record SessionPruneResult(int Expired, int Removed);

    /// <summary>
    ///     The <c>sid</c>-keyed session registry: which SSO sessions exist and which
    ///     distributions hold tokens under each. Backed by SQL behind this interface so a
    ///     distributed cache can substitute later as a configuration change (TODO).
    /// </summary>
    public interface ISessionRegistry
    {
        /// <summary>
        ///     Creates or refreshes a session row at interactive sign-in. A session that has ended
        ///     stays ended: its row is left as it is, and the caller starts a new session instead.
        /// </summary>
        /// <param name="sid">The session identifier.</param>
        /// <param name="userId">The signed-in user.</param>
        /// <param name="userAgent">The browser's user-agent, truncated for display.</param>
        /// <param name="ipAddress">The observed client IP.</param>
        /// <param name="cancellationToken">Aborts the operation.</param>
        /// <returns>True when the session is active; false when it has ended, and nothing was stored.</returns>
        Task<bool> UpsertSessionAsync(string sid, string userId, string? userAgent, string? ipAddress, CancellationToken cancellationToken);

        /// <summary>
        ///     Records that a client obtained tokens under a session (fan-out target list), and the
        ///     authorization backing them. A client keeps one registration per session and every
        ///     authorization its grants used there, none replacing another, so a logout can revoke
        ///     them all. Grants of one session may register the same client at once, as two tabs
        ///     signing in do: each succeeds, and both authorizations are kept. A session that has
        ///     ended registers nothing, so a grant that loses to a logout is refused rather than
        ///     left with an authorization no logout will revoke.
        /// </summary>
        /// <param name="sid">The session identifier.</param>
        /// <param name="clientId">The client that obtained tokens.</param>
        /// <param name="authorizationId">The OpenIddict authorization backing the grant.</param>
        /// <param name="cancellationToken">Aborts the operation.</param>
        /// <returns>
        ///     True when the registration is stored; false when the session has ended or is gone,
        ///     and nothing was recorded.
        /// </returns>
        Task<bool> RegisterClientAsync(string sid, string clientId, string? authorizationId, CancellationToken cancellationToken);

        /// <summary>
        ///     Marks a session terminated and returns its registered clients for fan-out. The
        ///     registrations are read after the session is marked, so none committed meanwhile is
        ///     missed.
        /// </summary>
        /// <param name="sid">The session identifier.</param>
        /// <param name="cancellationToken">Aborts the operation.</param>
        /// <returns>
        ///     The clients registered under the session, each with every authorization its grants
        ///     used there (empty when none, unknown or already terminated).
        /// </returns>
        Task<IReadOnlyList<IdentitySessionClient>> TerminateAsync(string sid, CancellationToken cancellationToken);

        /// <summary>
        ///     Terminates every active session of a user ("sign out everywhere"). The registrations
        ///     are read after the sessions are marked, so none committed meanwhile is missed.
        /// </summary>
        /// <param name="userId">The user.</param>
        /// <param name="cancellationToken">Aborts the operation.</param>
        /// <returns>
        ///     All client registrations across the terminated sessions, with their sids and every
        ///     authorization their grants used.
        /// </returns>
        Task<IReadOnlyList<IdentitySessionClient>> TerminateAllAsync(string userId, CancellationToken cancellationToken);

        /// <summary>Lists a user's active (non-terminated) sessions for the self-service page.</summary>
        /// <param name="userId">The user.</param>
        /// <param name="cancellationToken">Aborts the operation.</param>
        /// <returns>The active sessions, most recent first.</returns>
        Task<IReadOnlyList<IdentitySession>> GetActiveSessionsAsync(string userId, CancellationToken cancellationToken);

        /// <summary>Records a successful back-channel logout delivery.</summary>
        /// <param name="sid">The session identifier.</param>
        /// <param name="clientId">The notified client.</param>
        /// <param name="cancellationToken">Aborts the operation.</param>
        /// <returns>A task that completes when the acknowledgment is stored.</returns>
        Task MarkNotifiedAsync(string sid, string clientId, CancellationToken cancellationToken);

        /// <summary>
        ///     Whether a session is in the store and has not ended: the check every use of a session
        ///     cookie makes, so a cookie kept past a sign-out, a "sign out everywhere" or the prune of
        ///     its session no longer signs anyone in.
        /// </summary>
        /// <param name="sid">The session identifier.</param>
        /// <param name="cancellationToken">Aborts the operation.</param>
        /// <returns>True when the session is active; false when it has ended or its row is gone.</returns>
        Task<bool> IsActiveAsync(string sid, CancellationToken cancellationToken);

        /// <summary>
        ///     Records that an active session was just observed at the authority, by its cookie or
        ///     by a client renewing its tokens, so its idle clock tracks its use rather than
        ///     lagging it. A terminated session is not revived: a request still carrying a
        ///     signed-out cookie must not undo the sign-out. A session already seen within the last
        ///     minute is left as it is, so several clients renewing at once write its row once.
        /// </summary>
        /// <param name="sid">The session identifier.</param>
        /// <param name="cancellationToken">Aborts the operation.</param>
        /// <returns>A task that completes when the timestamp is stored.</returns>
        Task TouchAsync(string sid, CancellationToken cancellationToken);

        /// <summary>
        ///     Sweeps the store, in two passes: active sessions last seen before
        ///     <paramref name="idleSince" /> are terminated, and sessions terminated before
        ///     <paramref name="terminatedSince" /> are deleted outright.
        /// </summary>
        /// <param name="idleSince">Sessions last seen before this are treated as lapsed.</param>
        /// <param name="terminatedSince">Sessions terminated before this are past retention.</param>
        /// <param name="cancellationToken">Aborts the operation.</param>
        /// <returns>How many rows each pass affected.</returns>
        Task<SessionPruneResult> PruneAsync(
            DateTimeOffset idleSince, DateTimeOffset terminatedSince, CancellationToken cancellationToken);
    }
}
