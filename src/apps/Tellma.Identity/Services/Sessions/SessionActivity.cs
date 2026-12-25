// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Logging;

namespace Tellma.Identity.Services.Sessions
{
    /// <summary>
    ///     Records that a session is in use, for the requests that use one without signing in: a
    ///     visit that presents the sign-in cookie, and a client's renewal of its tokens.
    /// </summary>
    internal static class SessionActivity
    {
        /// <summary>
        ///     Marks an active session as seen now. The mark is bookkeeping, so a store that cannot
        ///     take it is logged and the request goes on: the session then looks slightly staler
        ///     than it is, until its next mark.
        /// </summary>
        /// <param name="sessionRegistry">The session store.</param>
        /// <param name="logger">Diagnostics.</param>
        /// <param name="sid">The session identifier.</param>
        /// <param name="cancellationToken">Aborts the operation.</param>
        /// <returns>A task that completes when the session has been marked, or the failure logged.</returns>
        public static async Task MarkSeenAsync(
            ISessionRegistry sessionRegistry, ILogger logger, string sid, CancellationToken cancellationToken)
        {
            try
            {
                await sessionRegistry.TouchAsync(sid, cancellationToken);
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                SessionActivityLog.TouchFailed(logger, exception, sid);
            }
        }
    }

    /// <summary>Source-generated log messages for <see cref="SessionActivity" />.</summary>
    internal static partial class SessionActivityLog
    {
        /// <summary>Recording a session as seen failed, and was swallowed.</summary>
        /// <param name="logger">The logger.</param>
        /// <param name="exception">The store failure.</param>
        /// <param name="sid">The session that could not be marked.</param>
        [LoggerMessage(Level = LogLevel.Warning, Message = "Could not record activity for session {Sid}.")]
        public static partial void TouchFailed(ILogger logger, Exception exception, string sid);
    }
}
