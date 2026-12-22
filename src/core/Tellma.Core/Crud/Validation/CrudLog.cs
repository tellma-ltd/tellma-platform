// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Logging;

namespace Tellma.Core.Crud.Validation
{
    /// <summary>Source-generated log messages of the pipeline's validation stage.</summary>
    internal static partial class CrudLog
    {
        /// <summary>
        ///     A caller confirmed a warning an operation raised: the record of the consent. Logged once
        ///     per warning raised under a confirmed key, never for the system scope, which has nobody
        ///     to ask.
        /// </summary>
        /// <param name="logger">The logger.</param>
        /// <param name="userId">The confirming user; null for a caller with no user row.</param>
        /// <param name="resource">The resource the operation ran on.</param>
        /// <param name="operation">The operation, such as <c>gl.Invoice:post</c>.</param>
        /// <param name="key">The warning's key.</param>
        /// <param name="ids">The ids of the rows the warning concerns, which the message lists; empty for none.</param>
        [LoggerMessage(
            EventName = "ConfirmationAccepted",
            Level = LogLevel.Information,
            Message = "User {UserId} confirmed the warning {Key} raised by {Operation} on {Resource} for the rows {Ids}.")]
        public static partial void ConfirmationAccepted(ILogger logger, int? userId, string resource, string operation, string key, IReadOnlyList<long> ids);

        /// <summary>
        ///     A caller confirmed a warning raised outside every write frame: the record of the consent,
        ///     with no operation to name. Logged once per such warning, never for the system scope.
        /// </summary>
        /// <param name="logger">The logger.</param>
        /// <param name="userId">The confirming user; null for a caller with no user row.</param>
        /// <param name="key">The warning's key.</param>
        /// <param name="ids">The ids of the rows the warning concerns, which the message lists; empty for none.</param>
        [LoggerMessage(
            EventName = "ConfirmationAcceptedOutsideFrame",
            Level = LogLevel.Information,
            Message = "User {UserId} confirmed the warning {Key}, raised outside every write frame, for the rows [{Ids}].")]
        public static partial void ConfirmationAcceptedOutsideFrame(ILogger logger, int? userId, string key, IReadOnlyList<long> ids);

        /// <summary>
        ///     A post-commit participant failed after its operation committed: the response stands, and
        ///     nothing retries it.
        /// </summary>
        /// <param name="logger">The logger.</param>
        /// <param name="component">The failing component's type name.</param>
        /// <param name="resource">The operation's resource.</param>
        /// <param name="operation">The operation, such as <c>save</c>.</param>
        /// <param name="traceId">The operation's trace id; null outside any trace.</param>
        /// <param name="exception">The failure.</param>
        [LoggerMessage(
            EventName = "PostCommitFailed",
            Level = LogLevel.Error,
            Message = "The post-commit step of {Component} failed after {Operation} on {Resource} committed, in trace {TraceId}.")]
        public static partial void EffectFailed(ILogger logger, string component, string resource, string operation, string? traceId, Exception exception);

        /// <summary>
        ///     The read after a commit the probe proved, whose response the connection lost, failed: the
        ///     operation answers its ids alone, never an error a caller might retry, and its post-commit
        ///     phase runs on an unknown stamp.
        /// </summary>
        /// <param name="logger">The logger.</param>
        /// <param name="resource">The operation's resource.</param>
        /// <param name="operation">The operation, such as <c>save</c>.</param>
        /// <param name="traceId">The operation's trace id; null outside any trace.</param>
        /// <param name="exception">The read's failure.</param>
        [LoggerMessage(
            EventName = "ProvenCommitReadFailed",
            Level = LogLevel.Warning,
            Message = "The read after {Operation} on {Resource} committed with its response lost failed, in trace {TraceId}; it answers its ids alone.")]
        public static partial void ProvenCommitReadFailed(ILogger logger, string resource, string operation, string? traceId, Exception exception);

        /// <summary>
        ///     An action's method answering no value of its own failed after its action committed: the
        ///     committed action answers its ids, never an error a caller might retry into a second commit.
        /// </summary>
        /// <param name="logger">The logger.</param>
        /// <param name="method">The method's name.</param>
        /// <param name="resource">The stack's resource.</param>
        /// <param name="operation">The operation, such as <c>action:close</c>.</param>
        /// <param name="traceId">The operation's trace id; null outside a trace.</param>
        /// <param name="exception">The method's failure.</param>
        [LoggerMessage(
            EventName = "ActionMethodFailedAfterCommit",
            Level = LogLevel.Error,
            Message = "The method {Method} of {Operation} on {Resource} failed after the action committed, in trace {TraceId}; it answers its ids.")]
        public static partial void ActionMethodFailedAfterCommit(ILogger logger, string method, string resource, string operation, string? traceId, Exception exception);

        /// <summary>
        ///     An action with no other answer to give, an entity action answering a value of its own or an
        ///     API action, failed after its write committed: the caller learns that it committed and that
        ///     its result was lost. A cancellation is no fault, so it warns; anything else is an error.
        /// </summary>
        /// <param name="logger">The logger.</param>
        /// <param name="method">The method's name.</param>
        /// <param name="resource">The resource the action is declared under.</param>
        /// <param name="operation">The operation, such as <c>action:close</c>.</param>
        /// <param name="traceId">The operation's trace id; null outside a trace.</param>
        /// <param name="exception">What failed after the commit.</param>
        public static void CommittedResultLost(ILogger logger, string method, string resource, string operation, string? traceId, Exception exception)
        {
            CommittedResultLost(logger, exception is OperationCanceledException ? LogLevel.Warning : LogLevel.Error, method, resource, operation, traceId, exception);
        }

        /// <summary>Logs a lost result at the level its cause deserves.</summary>
        /// <param name="logger">The logger.</param>
        /// <param name="level">The level.</param>
        /// <param name="method">The method's name.</param>
        /// <param name="resource">The resource the action is declared under.</param>
        /// <param name="operation">The operation, such as <c>action:close</c>.</param>
        /// <param name="traceId">The operation's trace id; null outside a trace.</param>
        /// <param name="exception">What failed after the commit.</param>
        [LoggerMessage(
            EventName = "CommittedResultLost",
            Message = "The method {Method} of {Operation} on {Resource} failed or was cancelled after its write committed, in trace {TraceId}; its result is lost, and nothing runs it again.")]
        private static partial void CommittedResultLost(ILogger logger, LogLevel level, string method, string resource, string operation, string? traceId, Exception exception);

        /// <summary>
        ///     A task of an action waiting for its persist, the service's hook or a component, failed after
        ///     the action committed: the committed action answers as it would without the failure.
        /// </summary>
        /// <param name="logger">The logger.</param>
        /// <param name="task">The task's name.</param>
        /// <param name="resource">The stack's resource.</param>
        /// <param name="operation">The operation, such as <c>action:close</c>.</param>
        /// <param name="traceId">The operation's trace id; null outside a trace.</param>
        /// <param name="exception">The task's failure.</param>
        [LoggerMessage(
            EventName = "ActionTaskFailedAfterCommit",
            Level = LogLevel.Error,
            Message = "The task {Task} of {Operation} on {Resource} failed after the action committed, in trace {TraceId}.")]
        public static partial void ActionTaskFailedAfterCommit(ILogger logger, string task, string resource, string operation, string? traceId, Exception exception);

        /// <summary>
        ///     A task of an action composed a write after a flow of it awaited the persist, and the action
        ///     committed without it: an authoring bug, raised for every action rather than answered as
        ///     success.
        /// </summary>
        /// <param name="logger">The logger.</param>
        /// <param name="resource">The stack's resource.</param>
        /// <param name="operation">The operation, such as <c>action:close</c>.</param>
        /// <param name="traceId">The operation's trace id; null outside a trace.</param>
        /// <param name="exception">The refusal of the write.</param>
        [LoggerMessage(
            EventName = "ActionComposedAfterPersisted",
            Level = LogLevel.Error,
            Message = "A task of {Operation} on {Resource} composed a write after awaiting PersistAsync, and the action committed without it, in trace {TraceId}; the refusal is raised.")]
        public static partial void ActionComposedAfterPersisted(ILogger logger, string resource, string operation, string? traceId, Exception exception);

        /// <summary>
        ///     An action whose method called another system ran past its limit before it committed: what
        ///     the other system did is not recorded, so the action is to be run again.
        /// </summary>
        /// <param name="logger">The logger.</param>
        /// <param name="resource">The stack's resource.</param>
        /// <param name="operation">The operation, such as <c>action:invite</c>.</param>
        /// <param name="limit">How long the action could take to finish once the call answered.</param>
        /// <param name="traceId">The operation's trace id; null outside a trace.</param>
        /// <param name="exception">The cancellation.</param>
        [LoggerMessage(
            EventName = "ActionWriteBackExpired",
            Level = LogLevel.Error,
            Message = "{Operation} on {Resource} called another system and did not commit within {Limit} of its answer, in trace {TraceId}; what the call did is not recorded here.")]
        public static partial void ActionWriteBackExpired(ILogger logger, string resource, string operation, TimeSpan limit, string? traceId, Exception exception);

        /// <summary>
        ///     A validator's visible load asked for an entity no permission guards, so it finds no row
        ///     for any caller: an authoring mistake. Logged once per entity.
        /// </summary>
        /// <param name="logger">The logger.</param>
        /// <param name="entity">The entity loaded.</param>
        [LoggerMessage(
            EventName = "VisibleLoadUnguarded",
            Level = LogLevel.Warning,
            Message = "A visible load of {Entity} finds no row for any caller: no securable guards it, and the load names no reference that declares an open lookup of it. Compose a stack that reads it, or declare [OpenLookup] on the reference the rule checks and name that reference in the load.")]
        public static partial void VisibleLoadUnguarded(ILogger logger, string entity);

        /// <summary>
        ///     A validator's visible load asked for an entity whose guard has no read, so it finds no row
        ///     for any caller: an authoring mistake. Logged once per entity.
        /// </summary>
        /// <param name="logger">The logger.</param>
        /// <param name="entity">The entity loaded.</param>
        /// <param name="guarded">The resource whose securables guard the entity.</param>
        /// <param name="action">The action those securables lack.</param>
        [LoggerMessage(
            EventName = "VisibleLoadUnreadable",
            Level = LogLevel.Warning,
            Message = "A visible load of {Entity} finds no row for any caller: the securables of {Guarded} guard it without a {Action} among them. Register that securable, which a stack that queries or serves details registers.")]
        public static partial void VisibleLoadUnreadable(ILogger logger, string entity, string guarded, string action);
    }
}
