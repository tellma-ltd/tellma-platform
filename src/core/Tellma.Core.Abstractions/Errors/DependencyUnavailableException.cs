// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Errors
{
    /// <summary>
    ///     A dependency the operation needs is unavailable: the database after exhausted retries, the
    ///     identity server, the email transport. The operation committed nothing, so the caller may
    ///     retry. Maps to 503 with the problem code <c>dependency-unavailable</c> and a
    ///     <c>Retry-After</c> header.
    /// </summary>
    /// <remarks>
    ///     <para><see cref="TellmaException.Arguments" /> carries <c>dependency</c>.</para>
    ///     <para>
    ///         A write whose commit can be neither proven nor ruled out is the same exception under a
    ///         code of its own, <c>commit-unknown</c>, which <see cref="CommitUnknown" /> creates. It
    ///         maps to 503 without a <c>Retry-After</c> header: a retry could repeat a write that went
    ///         through, so nothing retries it, and the caller checks the records first. A commit that is
    ///         proven and only lost its result is a <see cref="CommittedResultLostException" /> instead.
    ///     </para>
    /// </remarks>
    public sealed class DependencyUnavailableException : TellmaException
    {
        /// <summary>The problem code of a dependency that is unavailable, with nothing committed.</summary>
        private const string ProblemCode = "dependency-unavailable";

        /// <summary>The problem code of a write whose commit can be neither proven nor ruled out.</summary>
        private const string CommitUnknownCode = "commit-unknown";

        /// <summary>Creates the outcome of an operation that committed nothing.</summary>
        /// <param name="dependency">The dependency: <c>database</c>, <c>identity</c> or <c>email</c>.</param>
        /// <param name="retryAfter">How long the caller should wait before retrying; null for the edge's default of one second.</param>
        /// <param name="inner">The failure that made the dependency unavailable, for logs; null when there is none.</param>
        /// <exception cref="ArgumentException"><paramref name="dependency" /> is null, empty or white space.</exception>
        /// <exception cref="ArgumentOutOfRangeException"><paramref name="retryAfter" /> is negative.</exception>
        public DependencyUnavailableException(string dependency, TimeSpan? retryAfter, Exception? inner)
            : this(ProblemCode, $"The {dependency} dependency is unavailable.", dependency, inner)
        {
            RetryAfter = ValidateRetryAfter(retryAfter);
        }

        /// <summary>Creates the outcome under one of its two codes.</summary>
        /// <param name="code">The problem code.</param>
        /// <param name="message">English text describing the outcome, for logs.</param>
        /// <param name="dependency">The dependency.</param>
        /// <param name="inner">The cause, for logs; null when there is none.</param>
        private DependencyUnavailableException(string code, string message, string dependency, Exception? inner)
            : base(code, message, new Dictionary<string, object?>(StringComparer.Ordinal) { ["dependency"] = dependency }, inner)
        {
            Dependency = ValidateDependency(dependency);
        }

        /// <summary>The dependency: <c>database</c>, <c>identity</c> or <c>email</c>.</summary>
        public string Dependency { get; }

        /// <summary>
        ///     How long the caller should wait before retrying; null for the edge's default, and always
        ///     null when <see cref="IsCommitUnknown" />, since nothing retries that outcome.
        /// </summary>
        public TimeSpan? RetryAfter { get; }

        /// <summary>Whether the operation's write may have committed, so nothing may send it again before the caller has checked the records.</summary>
        public bool IsCommitUnknown => Code == CommitUnknownCode;

        /// <summary>Creates the outcome of a write whose commit can be neither proven nor ruled out.</summary>
        /// <param name="dependency">The dependency that never confirmed the commit, such as <c>database</c>.</param>
        /// <param name="inner">The failure that left the outcome unknown, for logs; null when there is none.</param>
        /// <returns>The exception to throw, under the code <c>commit-unknown</c>, naming no wait.</returns>
        /// <exception cref="ArgumentException"><paramref name="dependency" /> is null, empty or white space.</exception>
        public static DependencyUnavailableException CommitUnknown(string dependency, Exception? inner)
        {
            return new DependencyUnavailableException(CommitUnknownCode, $"The {dependency} dependency never confirmed whether the write committed.", dependency, inner);
        }

        /// <summary>Refuses an empty dependency name.</summary>
        /// <param name="dependency">The name.</param>
        /// <returns>The name.</returns>
        private static string ValidateDependency(string dependency)
        {
            ArgumentException.ThrowIfNullOrWhiteSpace(dependency);
            return dependency;
        }

        /// <summary>Refuses a negative wait.</summary>
        /// <param name="retryAfter">The wait.</param>
        /// <returns>The wait.</returns>
        private static TimeSpan? ValidateRetryAfter(TimeSpan? retryAfter)
        {
            return retryAfter is not { } value || value >= TimeSpan.Zero
                ? retryAfter
                : throw new ArgumentOutOfRangeException(nameof(retryAfter), retryAfter, "A retry-after wait is zero or positive.");
        }
    }
}
