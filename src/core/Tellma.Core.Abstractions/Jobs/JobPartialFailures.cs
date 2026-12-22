// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Errors;

namespace Tellma.Core.Abstractions.Jobs
{
    /// <summary>
    ///     The error a job records for an action that committed only part of its work: the action's own
    ///     code, with its results and the rows it did not finish as the arguments, as far as they fit the
    ///     job table. One rule for a failure a handler lets escape and for one it marks an item with.
    /// </summary>
    internal static class JobPartialFailures
    {
        /// <summary>The problem code of the platform's own partial failures, which names no message; the job records <see cref="JobErrorCodes.PartialFailure" /> for it.</summary>
        public const string ProblemCode = "partial-failure";

        /// <summary>The argument that counts the rows that failed or were not attempted; always recorded.</summary>
        public const string CountArgument = "count";

        /// <summary>The argument that holds the results of the rows that succeeded.</summary>
        public const string ResultsArgument = "results";

        /// <summary>The argument that lists the ids of the rows that failed or were not attempted.</summary>
        public const string FailedArgument = "failed";

        // The job must end whatever the action answered, since running it again would repeat what
        // committed: a part that does not fit the column, or cannot be written as JSON, is left out
        // rather than refused. The results go last but for the count, since nothing else keeps them.
        /// <summary>The error a partial failure records, and its arguments as the job table stores them; never throws for what the action answered.</summary>
        /// <param name="failure">The partial failure.</param>
        /// <returns>The error and its arguments as JSON.</returns>
        public static (JobError Error, string? ArgumentsJson) Of(PartialFailureException failure)
        {
            ArgumentNullException.ThrowIfNull(failure);

            // --- A job's code names its message: the platform's problem code, or one wider than the column, gives way to the job's own ---
            string code = failure.Code.Length > JobLimits.MaxKeyLength || string.Equals(failure.Code, ProblemCode, StringComparison.Ordinal)
                ? JobErrorCodes.PartialFailure
                : failure.Code;

            // --- The fullest arguments that fit ---
            KeyValuePair<string, object?> count = new(CountArgument, failure.Failed.Count);
            KeyValuePair<string, object?> results = new(ResultsArgument, failure.Results);
            KeyValuePair<string, object?> failed = new(FailedArgument, failure.Failed);
            KeyValuePair<string, object?>[][] candidates = [[count, failed, results], [count, results], [count, failed]];
            foreach (KeyValuePair<string, object?>[] candidate in candidates)
            {
                JobError error = new(code, new Dictionary<string, object?>(candidate, StringComparer.Ordinal));
                try
                {
                    return (error, JobJson.SerializeArguments(error, nameof(failure)));
                }
                catch (Exception refused) when (refused is not OutOfMemoryException)
                {
                    // Too long, or a result that cannot be written: the next candidate leaves it out.
                }
            }

            JobError bare = new(code, new Dictionary<string, object?>([count], StringComparer.Ordinal));
            return (bare, JobJson.SerializeArguments(bare, nameof(failure)));
        }
    }
}
