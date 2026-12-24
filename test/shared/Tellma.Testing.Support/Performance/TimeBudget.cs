// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;

namespace Tellma.Testing.Support.Performance
{
    /// <summary>
    ///     The time a performance gate allows. A developer may state another through an environment
    ///     variable, to diagnose on a machine slower or faster than the one the budget was set on; on
    ///     CI, where the gate counts, the variable has no effect.
    /// </summary>
    /// <param name="Limit">The time allowed.</param>
    /// <param name="RefusedOverride">The override CI refused, as <c>variable=value</c>; null when none was stated or it was taken.</param>
    public sealed record TimeBudget(TimeSpan Limit, string? RefusedOverride)
    {
        /// <summary>The variables CI sets: the common one, and GitHub Actions' own.</summary>
        private static readonly string[] CiVariables = ["CI", "GITHUB_ACTIONS"];

        /// <summary>The budget in force.</summary>
        /// <param name="gate">The gate's own budget.</param>
        /// <param name="variable">The variable that may state another, in whole milliseconds.</param>
        /// <param name="environment">Reads an environment variable; the process's own when omitted.</param>
        /// <returns>The stated budget on a developer's machine; the gate's on CI, or when none, or no positive number, is stated.</returns>
        public static TimeBudget Resolve(TimeSpan gate, string variable, Func<string, string?>? environment = null)
        {
            ArgumentException.ThrowIfNullOrWhiteSpace(variable);
            environment ??= Environment.GetEnvironmentVariable;
            string? stated = environment(variable);

            // Any value in a CI variable means CI, as the browser suites read it.
            bool onCi = CiVariables.Any(name => !string.IsNullOrEmpty(environment(name)));
            return string.IsNullOrWhiteSpace(stated) ? new TimeBudget(gate, null)
                : onCi ? new TimeBudget(gate, $"{variable}={stated}")
                : new TimeBudget(Milliseconds(stated) ?? gate, null);
        }

        /// <summary>A time stated in whole milliseconds.</summary>
        /// <param name="stated">The text.</param>
        /// <returns>The time; null when the text is no positive whole number.</returns>
        private static TimeSpan? Milliseconds(string stated)
        {
            return int.TryParse(stated, NumberStyles.None, CultureInfo.InvariantCulture, out int milliseconds) && milliseconds > 0
                ? TimeSpan.FromMilliseconds(milliseconds)
                : null;
        }
    }
}
