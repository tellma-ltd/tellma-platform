// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using System.Collections.Frozen;
using System.Globalization;
using System.Text.RegularExpressions;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Tenancy;

namespace Tellma.Core.Data.Batches
{
    /// <summary>How the executor treats a failed round trip.</summary>
    internal enum FailureKind
    {
        /// <summary>The server reported an error that re-running cannot fix: it surfaces, translated.</summary>
        Final,

        /// <summary>
        ///     The server reported a transient error, and under <c>XACT_ABORT</c> rolled the batch back:
        ///     re-running the whole round trip is safe whatever its statements do.
        /// </summary>
        Reported,

        /// <summary>The connection was lost after the command was sent: whether the batch committed is unknown.</summary>
        Ambiguous,

        /// <summary>
        ///     A defect that would fail again, while the server may have run the batch to its commit:
        ///     the client failed while reading on an open connection, or the server raised a number
        ///     outside the platform and distribution bands in a batch that commits its own transaction.
        /// </summary>
        Defect,
    }

    /// <summary>The fields of one server error the executor classifies and translates by.</summary>
    /// <param name="Number">The error number; negative for a client-side condition such as a timeout.</param>
    /// <param name="Class">The severity; 20 and above end the connection.</param>
    /// <param name="Message">The message: the stable code of a platform or distribution <c>THROW</c>.</param>
    /// <param name="Procedure">The trigger or procedure the error was raised in; empty for the batch text itself.</param>
    /// <param name="LineNumber">The line the error was raised on, in the batch text or in <paramref name="Procedure" />.</param>
    internal readonly record struct SqlErrorInfo(int Number, byte Class, string Message, string? Procedure, int LineNumber)
    {
        /// <summary>The informational "statement has been terminated" that follows many errors, never the cause.</summary>
        private const int StatementTerminated = 3621;

        /// <summary>
        ///     The generic "login failed" a refused login carries beside the error that says why, such as
        ///     4060 for a database the login cannot open; the server sends the two in either order.
        /// </summary>
        private const int LoginFailed = 18456;

        /// <summary>The fields of every error an exception carries, in the order the server raised them.</summary>
        /// <param name="exception">The provider's exception.</param>
        /// <returns>The errors; one built from the exception itself when it carries none.</returns>
        public static IReadOnlyList<SqlErrorInfo> Of(SqlException exception)
        {
            ArgumentNullException.ThrowIfNull(exception);
            List<SqlErrorInfo> errors = [.. exception.Errors.Cast<SqlError>().Select(static error => new SqlErrorInfo(
                error.Number, error.Class, error.Message, error.Procedure, error.LineNumber))];
            return errors.Count > 0
                ? errors
                : [new SqlErrorInfo(exception.Number, exception.Class, exception.Message, exception.Procedure, exception.LineNumber)];
        }

        /// <summary>
        ///     The error that caused a failure: the first error above informational severity other than
        ///     "the statement has been terminated" and a refused login's generic "login failed"; else
        ///     that "login failed"; else the first error.
        /// </summary>
        /// <param name="errors">The errors, in order; at least one.</param>
        /// <returns>The primary error.</returns>
        public static SqlErrorInfo Primary(IReadOnlyList<SqlErrorInfo> errors)
        {
            ArgumentNullException.ThrowIfNull(errors);
            ArgumentOutOfRangeException.ThrowIfZero(errors.Count);
            SqlErrorInfo? loginFailed = null;
            foreach (SqlErrorInfo error in errors)
            {
                if (error.Class <= 10 || error.Number == StatementTerminated)
                {
                    continue;
                }

                // A refused login's account is the specific error beside the generic one, wherever the
                // server put it: [18456, 4060] is a database the login cannot open, as [4060, 18456] is.
                if (error.Number == LoginFailed)
                {
                    loginFailed ??= error;
                    continue;
                }

                return error;
            }

            return loginFailed ?? errors[0];
        }
    }

    // The classification and translation tables are spec 0012 §6.3 and §6.4.
    /// <summary>
    ///     Classifies a failed round trip's server errors for the retry rules, and translates a final
    ///     error into the data layer's exception for it.
    /// </summary>
    internal static partial class DataErrors
    {
        /// <summary>The client's command timeout: the server may still have run the batch.</summary>
        public const int CommandTimeout = -2;

        /// <summary>The numbers the server reports for a failure that re-running the round trip may cure.</summary>
        public static readonly FrozenSet<int> ReportedTransientNumbers =
            new[] { 1205, 1222, 4060, 10928, 10929, 40197, 40501, 40613, 49918, 49919, 49920, TellmaSqlErrors.Transient }.ToFrozenSet();

        /// <summary>The numbers of a lost connection: a broken link, a dropped session, a timeout.</summary>
        public static readonly FrozenSet<int> AmbiguousNumbers = new[] { 233, 64, CommandTimeout, 10053, 10054 }.ToFrozenSet();

        /// <summary>How long a caller refused for a database behind the running schema waits before retrying: an upgrade's length.</summary>
        public static readonly TimeSpan SchemaBehindRetryAfter = TimeSpan.FromSeconds(30);

        /// <summary>The severity from which an error ends the connection.</summary>
        private const byte FatalClass = 20;

        /// <summary>A primary key violation.</summary>
        private const int PrimaryKeyViolation = 2627;

        /// <summary>A unique index violation.</summary>
        private const int UniqueIndexViolation = 2601;

        /// <summary>A foreign key or check constraint violation.</summary>
        private const int ConstraintViolation = 547;

        /// <summary>A recursive query exhausted its <c>MAXRECURSION</c>.</summary>
        private const int RecursionExhausted = 530;

        /// <summary>A division by zero.</summary>
        private const int DivideByZero = 8134;

        /// <summary>An arithmetic overflow.</summary>
        private const int ArithmeticOverflow = 8115;

        /// <summary>The lowest number a <c>THROW</c> may raise.</summary>
        private const int ThrowMin = 50000;

        /// <summary>
        ///     The platform-band numbers that surface as an assertion with their code; any other number
        ///     of the band has an exception of its own or is a defect.
        /// </summary>
        private static readonly FrozenSet<int> PlatformNumbers = new[]
        {
            TellmaSqlErrors.CallerInvalid, TellmaSqlErrors.RowSecurity, TellmaSqlErrors.NotFound, TellmaSqlErrors.Concurrency,
            TellmaSqlErrors.StaleVersionTag, TellmaSqlErrors.LimitExceeded, TellmaSqlErrors.Invariant, TellmaSqlErrors.CountMismatch,
            TellmaSqlErrors.Transient,
        }.ToFrozenSet();

        /// <summary>Classifies a failure the server reported after the command was sent.</summary>
        /// <param name="errors">The errors, in order; at least one.</param>
        /// <returns>
        ///     <see cref="FailureKind.Reported" /> when the primary error is transient, at any severity;
        ///     <see cref="FailureKind.Ambiguous" /> when any error is a lost connection;
        ///     <see cref="FailureKind.Final" /> otherwise.
        /// </returns>
        public static FailureKind Classify(IReadOnlyList<SqlErrorInfo> errors)
        {
            ArgumentNullException.ThrowIfNull(errors);

            // A transient number is the server's own account of the failure, even when it ends the
            // session: Azure SQL raises throttling (40501, 10928, 10929) at severity 20, and the
            // server rolled the batch back, so it is re-run as reported rather than probed. Spec 0012
            // §6.4 lists the numbers with no order: a refused login's generic 18456 is never the
            // primary error beside one of them, so 4060 or 40613 counts on either side of it. A
            // transient number after another cause still does not, since that cause would recur.
            if (ReportedTransientNumbers.Contains(SqlErrorInfo.Primary(errors).Number))
            {
                return FailureKind.Reported;
            }

            // A connection-level error anywhere in the list means the session is gone, whatever else the
            // server said before it went.
            foreach (SqlErrorInfo error in errors)
            {
                if (AmbiguousNumbers.Contains(error.Number) || error.Class >= FatalClass)
                {
                    return FailureKind.Ambiguous;
                }
            }

            return FailureKind.Final;
        }

        /// <summary>
        ///     Whether a number is one neither platform nor distribution SQL may raise: a user-defined
        ///     number outside both bands, such as the 50000 of a <c>RAISERROR</c> with a message text.
        /// </summary>
        /// <param name="number">The error number.</param>
        /// <returns>True when it is outside both bands.</returns>
        public static bool IsOutOfBand(int number)
        {
            return number >= ThrowMin && !TellmaSqlErrors.IsPlatform(number) && !TellmaSqlErrors.IsDistribution(number);
        }

        /// <summary>
        ///     The batch statement an error came from: the statement whose lines hold the error's line,
        ///     unless the error was raised inside a trigger or procedure, whose line numbers are its own.
        /// </summary>
        /// <param name="error">The error.</param>
        /// <param name="assembly">The batch's assembly.</param>
        /// <returns>The statement's ordinal, or null.</returns>
        public static int? StatementOrdinal(SqlErrorInfo error, BatchAssembly assembly)
        {
            ArgumentNullException.ThrowIfNull(assembly);
            return string.IsNullOrEmpty(error.Procedure) ? assembly.StatementOrdinalAt(error.LineNumber) : null;
        }

        /// <summary>Translates a final server error into the exception the data layer surfaces for it.</summary>
        /// <param name="errors">The errors, in order; at least one.</param>
        /// <param name="exception">The provider's exception, which the translation carries as its inner exception.</param>
        /// <param name="assembly">The batch's assembly, which resolves the error's line to a statement.</param>
        /// <param name="cursor">The round trip's cursor, holding the rows a statement reported before it threw; null before the send.</param>
        /// <param name="tenantId">The tenant whose database the round trip ran against, which a schema refusal names.</param>
        /// <returns>The exception to throw.</returns>
        public static Exception Translate(IReadOnlyList<SqlErrorInfo> errors, Exception exception, BatchAssembly assembly, ResultSetCursor? cursor, int tenantId)
        {
            ArgumentNullException.ThrowIfNull(exception);
            var primary = SqlErrorInfo.Primary(errors);
            int? ordinal = StatementOrdinal(primary, assembly);
            Type? entityType = ordinal is int known ? assembly.Statements.FirstOrDefault(statement => statement.Ordinal == known)?.EntityType : null;
            string code = primary.Message;
            int number = primary.Number;

            // --- The platform band: each number its own exception; an unknown one is a defect ---
            if (TellmaSqlErrors.IsPlatform(number))
            {
                return number switch
                {
                    // The schema guard's refusal is a verdict on the tenant, not on the batch: the
                    // database does not list the running model's fingerprint, so the tenant is
                    // unavailable until the migrator reaches it (spec 0011 §3.3, spec 0012 §4.3).
                    TellmaSqlErrors.SchemaBehind => new TenantUnavailableException(
                        tenantId, state: null, TenantProblemCodes.SchemaBehind, SchemaBehindRetryAfter, exception),
                    TellmaSqlErrors.RowSecurity => new RowSecurityException(ordinal, exception),
                    TellmaSqlErrors.Concurrency => cursor?.Conflicts is IReadOnlyList<ConflictRow> conflicts
                        ? new ConcurrencyConflictException(conflicts, ordinal, exception)
                        : Unreported(number, "conflict rows", ordinal, exception),
                    TellmaSqlErrors.NotFound => cursor?.MissingIds is IReadOnlyList<long> missing
                        ? new BatchAssertionFailedException(number, code, ordinal, exception, missing)
                        : Unreported(number, "missing ids", ordinal, exception),
                    TellmaSqlErrors.Invariant when code == TellmaSqlErrors.TreeCycleCode => new TreeCycleException(entityType, ordinal, exception),
                    TellmaSqlErrors.Invariant when code == TellmaSqlErrors.VersionTagMissingCode => new InvalidOperationException(
                        "A version-tag bump found no row for a tag the batch bumps, so the tenant database lacks a registered tag. Run the migrator, which seeds every registered tag.",
                        exception),
                    _ when PlatformNumbers.Contains(number) => new BatchAssertionFailedException(number, code, ordinal, exception),
                    _ => OutOfBand(number, ordinal, exception),
                };
            }

            // --- The distribution band: always an assertion with its code ---
            if (TellmaSqlErrors.IsDistribution(number))
            {
                return new BatchAssertionFailedException(number, code, ordinal, exception);
            }

            // --- The provider's own errors ---
            return number switch
            {
                PrimaryKeyViolation or UniqueIndexViolation => IndexName(number, code) is string index
                    ? new UniqueConstraintViolationException(index, ordinal, exception)
                    : new DataAccessException(primary.Message, ordinal, exception),
                ConstraintViolation => ForeignKeyName(code) is string constraint
                    ? new ForeignKeyViolationException(constraint, ordinal, exception) { Conflict = ForeignKeyConflictOf(code, constraint) }
                    : new DataAccessException(primary.Message, ordinal, exception),
                RecursionExhausted => new TreeDepthExceededException(entityType, ordinal, exception),
                DivideByZero => new ArithmeticFailureException(ArithmeticFailureException.DivideByZero, ordinal, exception),
                ArithmeticOverflow => new ArithmeticFailureException(ArithmeticFailureException.Overflow, ordinal, exception),
                >= ThrowMin => OutOfBand(number, ordinal, exception),
                _ => new DataAccessException(primary.Message, ordinal, exception),
            };
        }

        /// <summary>
        ///     The index or primary key a duplicate-key error names. The English messages name it after
        ///     <c>constraint</c> (2627) or <c>index</c> (2601); in another server language the name is
        ///     the first quoted name without a schema dot, the other quoted name being the table.
        /// </summary>
        /// <param name="number">2627 or 2601.</param>
        /// <param name="message">The error's message.</param>
        /// <returns>The name, or null when the message names none.</returns>
        internal static string? IndexName(int number, string message)
        {
            Match named = (number == PrimaryKeyViolation ? ConstraintPattern() : IndexPattern()).Match(message);
            return named.Success
                ? named.Groups["name"].Value
                : SingleQuotedPattern().Matches(message).Select(static match => match.Groups["name"].Value).FirstOrDefault(static name => !name.Contains('.', StringComparison.Ordinal));
        }

        /// <summary>
        ///     The foreign key a 547 error names, or null when it names a check constraint (a defect,
        ///     not a reference) or none. The constraint is the first double-quoted name.
        /// </summary>
        /// <param name="message">The error's message.</param>
        /// <returns>The name, or null.</returns>
        internal static string? ForeignKeyName(string message)
        {
            Match quoted = DoubleQuotedPattern().Match(message);
            if (!quoted.Success)
            {
                return null;
            }

            string name = quoted.Groups["name"].Value;
            return name.StartsWith("CK_", StringComparison.Ordinal) || message.Contains(" CHECK constraint ", StringComparison.Ordinal) ? null : name;
        }

        /// <summary>
        ///     Which side of its foreign key a 547 error conflicted on. A write conflicts with the
        ///     <c>FOREIGN KEY</c> constraint and a delete with the <c>REFERENCE</c> constraint, and a
        ///     message naming exactly one of the two keywords is decided by it. Otherwise the table the
        ///     conflict occurred in decides what it can: a table other than the constraint's own is the
        ///     referenced table a write names; the constraint's own is a delete's, or a write's on a key
        ///     that references its own table, so it stays unknown.
        /// </summary>
        /// <param name="message">The error's message.</param>
        /// <param name="constraint">The foreign key the message names, <c>FK_&lt;Table&gt;_&lt;Column&gt;</c>.</param>
        /// <returns>The side; unknown when the message does not tell.</returns>
        internal static ForeignKeyConflict ForeignKeyConflictOf(string message, string constraint)
        {
            ArgumentNullException.ThrowIfNull(message);
            ArgumentNullException.ThrowIfNull(constraint);

            // --- The statement's keyword, outside the quoted names ---
            string bare = DoubleQuotedPattern().Replace(message, "\"\"");
            bool write = ForeignKeyKeywordPattern().IsMatch(bare);
            bool delete = ReferenceKeywordPattern().IsMatch(bare);
            if (write != delete)
            {
                return write ? ForeignKeyConflict.MissingTarget : ForeignKeyConflict.StillReferenced;
            }

            // --- The conflict's table, the last schema-qualified quoted name after the constraint's ---
            string? table = DoubleQuotedPattern().Matches(message)
                .Skip(1)
                .Select(static match => match.Groups["name"].Value)
                .LastOrDefault(static name => name.Contains('.', StringComparison.Ordinal));
            if (table is null)
            {
                return ForeignKeyConflict.Unknown;
            }

            string name = table[(table.LastIndexOf('.') + 1)..];
            return constraint.StartsWith($"FK_{name}_", StringComparison.OrdinalIgnoreCase) ? ForeignKeyConflict.Unknown : ForeignKeyConflict.MissingTarget;
        }

        /// <summary>The refusal of a number outside the two bands, or of an unassigned platform number: a defect.</summary>
        /// <param name="number">The number.</param>
        /// <param name="ordinal">The statement, if known.</param>
        /// <param name="exception">The provider's exception.</param>
        /// <returns>The exception.</returns>
        private static InvalidOperationException OutOfBand(int number, int? ordinal, Exception exception)
        {
            return new InvalidOperationException(
                string.Create(
                    CultureInfo.InvariantCulture,
                    $"{Describe(ordinal)} threw {number}, which is not a number platform or distribution SQL may throw. Platform SQL throws the assigned numbers of {TellmaSqlErrors.PlatformMin}–{TellmaSqlErrors.PlatformMax}; distribution SQL throws {TellmaSqlErrors.DistroMin}–{TellmaSqlErrors.DistroMax}."),
                exception);
        }

        /// <summary>The refusal of a number whose preceding result set no statement reported: a defect of the statement's reader.</summary>
        /// <param name="number">The number.</param>
        /// <param name="what">What the set holds.</param>
        /// <param name="ordinal">The statement, if known.</param>
        /// <param name="exception">The provider's exception.</param>
        /// <returns>The exception.</returns>
        private static InvalidOperationException Unreported(int number, string what, int? ordinal, Exception exception)
        {
            return new InvalidOperationException(
                string.Create(
                    CultureInfo.InvariantCulture,
                    $"{Describe(ordinal)} threw {number}, but its reader reported no {what} from the result set before the throw. A statement that throws {number} reads that set and reports it to the cursor."),
                exception);
        }

        /// <summary>Names a statement for a message.</summary>
        /// <param name="ordinal">The statement, if known.</param>
        /// <returns>The name.</returns>
        private static string Describe(int? ordinal)
        {
            return ordinal is int known ? string.Create(CultureInfo.InvariantCulture, $"Batch statement {known}") : "The batch";
        }

        /// <summary>The name after <c>constraint</c> in the English 2627 message.</summary>
        /// <returns>The pattern.</returns>
        [GeneratedRegex("constraint '(?<name>[^']+)'", RegexOptions.CultureInvariant)]
        private static partial Regex ConstraintPattern();

        /// <summary>The name after <c>index</c> in the English 2601 message.</summary>
        /// <returns>The pattern.</returns>
        [GeneratedRegex("index '(?<name>[^']+)'", RegexOptions.CultureInvariant)]
        private static partial Regex IndexPattern();

        /// <summary>A single-quoted name.</summary>
        /// <returns>The pattern.</returns>
        [GeneratedRegex("'(?<name>[^']+)'", RegexOptions.CultureInvariant)]
        private static partial Regex SingleQuotedPattern();

        /// <summary>A double-quoted name.</summary>
        /// <returns>The pattern.</returns>
        [GeneratedRegex("\"(?<name>[^\"]+)\"", RegexOptions.CultureInvariant)]
        private static partial Regex DoubleQuotedPattern();

        /// <summary>The keyword of a 547 a write raises: its reference names no row.</summary>
        /// <returns>The pattern.</returns>
        [GeneratedRegex(@"\bFOREIGN KEY\b", RegexOptions.CultureInvariant)]
        private static partial Regex ForeignKeyKeywordPattern();

        /// <summary>The keyword of a 547 a delete raises: its row is still referenced.</summary>
        /// <returns>The pattern.</returns>
        [GeneratedRegex(@"\bREFERENCE\b", RegexOptions.CultureInvariant)]
        private static partial Regex ReferenceKeywordPattern();
    }
}
