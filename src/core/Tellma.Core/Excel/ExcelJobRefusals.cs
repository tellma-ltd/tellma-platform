// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Blobs;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Jobs;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Localization;
using Tellma.Core.Queryex;

namespace Tellma.Core.Excel
{
    // Spec 0019 §12.3-§12.6: a background export or import that a refusal stops records it once,
    // where the requester reads it: the export's job error, the import's errors on its Import row.
    // Both are rendered from the string packs by their code alone (spec 0020's JobError contract:
    // a dotted resource key), so a refusal whose own code is a problem code (forbidden,
    // bad-request, not-found), a query diagnostic's or a limit's name without a message of its own
    // is recorded under one of the codec's codes, whose message the packs hold. The refused
    // resource and action are rendered as labels in the requester's language, which the job runs in.
    /// <summary>
    ///     The errors a background export's job or a background import's row records for a refusal
    ///     no attempt gets past: each under a code whose message the string packs hold.
    /// </summary>
    internal static class ExcelJobRefusals
    {
        /// <summary>The prefix of a query diagnostic's code from the query engine.</summary>
        private const string QueryexCodePrefix = "QX";

        /// <summary>The prefix of the message key of a query engine's diagnostic.</summary>
        private const string QueryexKeyPrefix = "Queryex_";

        /// <summary>No arguments.</summary>
        private static readonly IReadOnlyDictionary<string, object?> None = new Dictionary<string, object?>(StringComparer.Ordinal);

        /// <summary>
        ///     The one error a background import records for a refusal of its request or of the
        ///     caller's access, placed nowhere in the workbook; null for any other failure.
        /// </summary>
        /// <param name="failure">The failure.</param>
        /// <param name="texts">Renders the refused resource's and action's labels.</param>
        /// <returns>The error, or null.</returns>
        public static ImportError? Import(Exception failure, ResourceTexts texts)
        {
            ArgumentNullException.ThrowIfNull(failure);
            ArgumentNullException.ThrowIfNull(texts);
            (string Code, IReadOnlyDictionary<string, object?> Arguments)? refused = failure switch
            {
                ForbiddenException forbidden => (ExcelErrorCodes.ImportForbidden, Securable(forbidden, texts)),
                StepUpRequiredException => (ExcelErrorCodes.ImportStepUpRequired, None),
                IndividualRequiredException => (ExcelErrorCodes.ImportIndividualRequired, None),

                // The start's own refusal, raised here for a read that only the file could tell of.
                ValidationException { Errors: [{ Code: JobStartCodes.InteractiveRequired } interactive] } => (interactive.Code, interactive.Arguments),
                BadRequestException bad => (ExcelErrorCodes.ImportRefused, bad.Arguments),
                _ => null,
            };

            return refused is (string code, IReadOnlyDictionary<string, object?> arguments)
                ? new ImportError(Sheet: null, Row: null, Column: null, Header: null, Property: null, code, arguments)
                : null;
        }

        /// <summary>
        ///     The error a background export's job fails with for a refusal no attempt gets past: a
        ///     denied read, a ceiling exceeded, a file the store refuses, a query its rows cannot
        ///     compute, or a request its plan or its clauses refuse; null for any other failure,
        ///     which the worker records or retries.
        /// </summary>
        /// <param name="failure">The failure.</param>
        /// <param name="report">Whether the job exports a report, whose report may be gone or no longer valid.</param>
        /// <param name="texts">Renders the refused resource's and action's labels and a query diagnostic's message.</param>
        /// <returns>The error, or null.</returns>
        public static JobError? Export(Exception failure, bool report, ResourceTexts texts)
        {
            ArgumentNullException.ThrowIfNull(failure);
            ArgumentNullException.ThrowIfNull(texts);

            // The start plans the request's columns, paths and named filters and checks its ceilings,
            // but its filters, ordering and search compile only here, and only the rows reveal a
            // cell above its length or a sheet above its cap. These arms are what refuses those,
            // and a request its stack stopped admitting while the job waited.
            return failure switch
            {
                // --- The caller's access: denied, or asking what a job's scope can never give ---
                ForbiddenException forbidden => new JobError(ExcelErrorCodes.ExportForbidden, Securable(forbidden, texts)),
                StepUpRequiredException => new JobError(ExcelErrorCodes.ExportStepUpRequired),
                IndividualRequiredException => new JobError(ExcelErrorCodes.ExportIndividualRequired),

                // --- The request: malformed, a query that no longer compiles, a ceiling crossed ---
                BadRequestException bad => new JobError(ExcelErrorCodes.ExportRefused, bad.Arguments),
                InvalidQueryException { Diagnostics: [QueryexDiagnostic first, ..] } => new JobError(ExcelErrorCodes.ExportInvalidQuery, Query(first, texts)),
                LimitExceededException exceeded => new JobError(Limit(exceeded.Limit, texts), exceeded.Arguments),
                BlobRejectedException rejected => new JobError(rejected.Code, rejected.Arguments),
                ValidationException { Errors: [ValidationError { Code: ValidationCodes.QueryArithmeticFailed } arithmetic] } => new JobError(arithmetic.Code, arithmetic.Arguments),

                // --- A report deleted or unshared while the job waited, its document or arguments no longer valid ---
                NotFoundException when report => new JobError(ExcelErrorCodes.ExportReportNotFound),
                ValidationException { Errors: [ValidationError first, ..] } when report => new JobError(first.Code, first.Arguments),
                _ => null,
            };
        }

        /// <summary>
        ///     The code a ceiling's refusal is recorded under: a feature's own dotted limit code when
        ///     the packs hold its message, such as a sheet's row cap or a cell's length, else the
        ///     codec's general one, whose message renders the counts.
        /// </summary>
        /// <param name="limit">The ceiling's name.</param>
        /// <param name="texts">Says which keys the packs hold.</param>
        /// <returns>The code.</returns>
        private static string Limit(string limit, ResourceTexts texts)
        {
            // The platform's own limit names (MaxIds, body) are not resource keys, so only a dotted one is looked up.
            return limit.Contains('.', StringComparison.Ordinal) && texts.Declares(MessageKey(limit)) ? limit : ExcelErrorCodes.ExportLimitExceeded;
        }

        /// <summary>
        ///     A denial's arguments: its own (<c>resource</c>, <c>action</c>, <c>reason</c>,
        ///     <c>path</c>), the sentence its message selects (<c>refusal</c>: the general one when it
        ///     names no action), and the resource and the action as their labels.
        /// </summary>
        /// <param name="forbidden">The denial.</param>
        /// <param name="texts">Renders the labels.</param>
        /// <returns>The arguments.</returns>
        private static Dictionary<string, object?> Securable(ForbiddenException forbidden, ResourceTexts texts)
        {
            Dictionary<string, object?> arguments = new(forbidden.Arguments, StringComparer.Ordinal)
            {
                // A grant-shaped sentence names the action; a denial without one reads as the general
                // sentence. The select's keys are plain words: the browser's message format reads no
                // hyphen in a key, so the wire's kebab-case reason cannot be selected on.
                ["refusal"] = forbidden.Reason == ForbiddenReason.RestrictedPath
                    ? "restrictedPath"
                    : forbidden.Action is null
                        ? "other"
                        : forbidden.Reason == ForbiddenReason.OutsideFilter ? "outsideFilter" : "noGrant",
                ["resourceLabel"] = texts.ResourceLabel(forbidden.Resource),
                ["actionLabel"] = forbidden.Action is string action ? texts.ActionLabel(forbidden.Resource, action) : null,
            };
            return arguments;
        }

        /// <summary>
        ///     A query diagnostic's arguments: its own, the clause it is in, its code, and its message
        ///     rendered in the requester's language, which the export's message quotes.
        /// </summary>
        /// <param name="diagnostic">The diagnostic.</param>
        /// <param name="texts">Renders the diagnostic's message.</param>
        /// <returns>The arguments.</returns>
        private static Dictionary<string, object?> Query(QueryexDiagnostic diagnostic, ResourceTexts texts)
        {
            Dictionary<string, object?> arguments = new(StringComparer.Ordinal);
            foreach ((string key, string value) in diagnostic.Arguments)
            {
                _ = arguments.TryAdd(key, value);
            }

            arguments["location"] = diagnostic.Location;

            // The engine's diagnostics are keyed Queryex_<code>, the platform's by their dotted code.
            string message = diagnostic.Code.StartsWith(QueryexCodePrefix, StringComparison.Ordinal)
                ? QueryexKeyPrefix + diagnostic.Code
                : MessageKey(diagnostic.Code);
            arguments["detail"] = texts.Render(message, arguments) ?? diagnostic.Code;
            arguments["code"] = diagnostic.Code;
            return arguments;
        }

        /// <summary>The resource key of a dotted code's message: each <c>.</c> written <c>_</c>.</summary>
        /// <param name="code">The code.</param>
        /// <returns>The key.</returns>
        private static string MessageKey(string code)
        {
            return code.Replace('.', '_');
        }
    }
}
