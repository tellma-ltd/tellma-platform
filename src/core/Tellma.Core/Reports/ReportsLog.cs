// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Logging;
using Tellma.Core.Abstractions.Reports;

namespace Tellma.Core.Reports
{
    // Spec 0033 §14's run events: a report is named by its id, its name or its root, and no event
    // carries a document's text or an argument's value; only a failure only a developer can fix
    // names the failing cell.
    /// <summary>Source-generated log messages of the report engine, written under <see cref="ReportEvents.Category" />.</summary>
    /// <remarks>The tenant's and the caller's ids reach these events through the log scope, never as parameters.</remarks>
    internal static partial class ReportsLog
    {
        /// <summary>
        ///     A report's document fails at run: a stored one no longer compiles (a warning, its user
        ///     can fix it), or one built in code is invalid (an error, a defect only a developer can fix).
        /// </summary>
        /// <param name="logger">The logger.</param>
        /// <param name="level">The level: a warning for a stored report, an error for one built in code.</param>
        /// <param name="report">The report: its id, or a coded document's root.</param>
        /// <param name="codes">The problems' codes, comma-separated.</param>
        [LoggerMessage(
            EventId = ReportEvents.DefinitionInvalidAtRun,
            EventName = nameof(ReportEvents.DefinitionInvalidAtRun),
            Message = "The document of report {Report} fails at run ({Codes}); its run was refused.")]
        public static partial void DefinitionInvalidAtRun(ILogger logger, LogLevel level, string report, string codes);

        /// <summary>A run exceeded a limit.</summary>
        /// <param name="logger">The logger.</param>
        /// <param name="report">The report: its id, its inline name, or its root.</param>
        /// <param name="limit">The limit's name.</param>
        /// <param name="actual">The count the run reached.</param>
        /// <param name="maximum">The limit's value.</param>
        [LoggerMessage(
            EventId = ReportEvents.LimitExceeded,
            EventName = nameof(ReportEvents.LimitExceeded),
            Level = LogLevel.Information,
            Message = "Report {Report} exceeded {Limit}: {Actual} over the most of {Maximum}.")]
        public static partial void LimitExceeded(ILogger logger, string report, string limit, int actual, int maximum);

        /// <summary>
        ///     A measure divided by zero or overflowed: information for a document its user can fix,
        ///     an error with the failing cell for one only a developer can.
        /// </summary>
        /// <param name="logger">The logger.</param>
        /// <param name="level">The level: information or error.</param>
        /// <param name="report">The report: its id, its inline name, or its root.</param>
        /// <param name="pointer">The failing measure's pointer; empty when the database raised it.</param>
        /// <param name="reason">The reason: <c>divide-by-zero</c> or <c>overflow</c>.</param>
        /// <param name="cell">The failing cell's captions at an error, its row's then its column's; empty otherwise.</param>
        /// <param name="exception">The failure.</param>
        [LoggerMessage(
            EventId = ReportEvents.MeasureFailed,
            EventName = nameof(ReportEvents.MeasureFailed),
            Message = "A measure of report {Report} at '{Pointer}' failed: {Reason}{Cell}.")]
        public static partial void MeasureFailed(ILogger logger, LogLevel level, string report, string pointer, string reason, string cell, Exception exception);

        /// <summary>A coded report's method echoed a default for a parameter its arguments record declares without one.</summary>
        /// <param name="logger">The logger.</param>
        /// <param name="report">The report's key.</param>
        /// <param name="parameter">The parameter's key.</param>
        [LoggerMessage(
            EventId = ReportEvents.DefaultUndeclared,
            EventName = nameof(ReportEvents.DefaultUndeclared),
            Level = LogLevel.Warning,
            Message = "Coded report {Report} applied a default to its parameter {Parameter}, which its arguments record declares without one; the client and the agents are told no default applies.")]
        public static partial void DefaultUndeclared(ILogger logger, string report, string parameter);

        /// <summary>A standard report was inserted, and its seed's grant to a role the tenant lacks was skipped.</summary>
        /// <param name="logger">The logger.</param>
        /// <param name="report">The report's code.</param>
        /// <param name="role">The role's code.</param>
        [LoggerMessage(
            EventId = ReportEvents.SeedRoleMissing,
            EventName = nameof(ReportEvents.SeedRoleMissing),
            Level = LogLevel.Warning,
            Message = "Standard report {Report} was inserted, and its grant to role {Role} was skipped because the tenant has no such role.")]
        public static partial void SeedRoleMissing(ILogger logger, string report, string role);

        /// <summary>The report that holds a standard report's code has an owner, so its seed wrote nothing.</summary>
        /// <param name="logger">The logger.</param>
        /// <param name="report">The report's code.</param>
        /// <param name="id">The id of the owned report that holds it.</param>
        [LoggerMessage(
            EventId = ReportEvents.SeedCodeTaken,
            EventName = nameof(ReportEvents.SeedCodeTaken),
            Level = LogLevel.Warning,
            Message = "Standard report {Report} was not written: report {Id}, which holds its code, has an owner and stays as it is.")]
        public static partial void SeedCodeTaken(ILogger logger, string report, int id);
    }
}
