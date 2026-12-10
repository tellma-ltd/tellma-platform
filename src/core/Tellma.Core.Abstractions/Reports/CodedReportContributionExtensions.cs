// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Composition;

namespace Tellma.Core.Abstractions.Reports
{
    /// <summary>The sugar that registers a coded report without a report action, for any feature's contribution.</summary>
    public static class CodedReportContributionExtensions
    {
        /// <summary>
        ///     Registers a coded report whose client fetches or renders its own data, so it has no
        ///     report action: its key, title and kind, the securable a role grants to run it, which
        ///     this registers as an action's is registered, and its parameters, the members of
        ///     <typeparamref name="TArguments" /> in its primary constructor's order.
        /// </summary>
        /// <remarks>
        ///     The startup gate validates the report as it validates one an action declares: its key,
        ///     its arguments record and its export action, which must be an API action with the
        ///     report's arguments and securable, returning an export outcome.
        /// </remarks>
        /// <typeparam name="TArguments">The positional record whose members are the report's parameters.</typeparam>
        /// <param name="contribution">The contribution.</param>
        /// <param name="key">The report's key, such as <c>acme-statement</c>.</param>
        /// <param name="titleKey">The string resource key of the report's title.</param>
        /// <param name="kind">What the report shows.</param>
        /// <param name="securable">The resource and the action of the securable a role grants to run it.</param>
        /// <param name="exportAction">The class and the method name of the API action that exports it; null when it has no export.</param>
        /// <param name="descriptionKey">The string resource key of the report's description; null for none.</param>
        /// <returns>The contribution, for chaining.</returns>
        /// <exception cref="ArgumentNullException"><paramref name="contribution" /> is null.</exception>
        /// <exception cref="ArgumentException">
        ///     <paramref name="key" />, <paramref name="titleKey" />, or the securable's resource or
        ///     action is null, empty or white space; or the export action names no class or method.
        /// </exception>
        public static FeatureContribution CodedReport<TArguments>(
            this FeatureContribution contribution,
            string key,
            string titleKey,
            ReportKind kind,
            (string Resource, string Action) securable,
            (Type Handler, string Method)? exportAction = null,
            string? descriptionKey = null)
            where TArguments : class
        {
            ArgumentNullException.ThrowIfNull(contribution);
            ArgumentException.ThrowIfNullOrWhiteSpace(key);
            ArgumentException.ThrowIfNullOrWhiteSpace(titleKey);
            ArgumentException.ThrowIfNullOrWhiteSpace(securable.Resource, nameof(securable));
            ArgumentException.ThrowIfNullOrWhiteSpace(securable.Action, nameof(securable));
            return exportAction is { } export && (export.Handler is null || string.IsNullOrWhiteSpace(export.Method))
                ? throw new ArgumentException("An export action names its class and its method.", nameof(exportAction))
                : contribution.Add(new CodedReportContributionItem(
                    key,
                    titleKey,
                    kind,
                    new SecurableRef(securable.Resource, securable.Action),
                    typeof(TArguments),
                    exportAction,
                    descriptionKey));
        }
    }
}
