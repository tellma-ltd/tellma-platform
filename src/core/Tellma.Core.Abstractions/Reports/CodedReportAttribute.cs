// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Api;

namespace Tellma.Core.Abstractions.Reports
{
    // Spec 0033 §11.1: the key, the title key and the kind are positional, because ReportKind.List is
    // 0 and an omitted named kind would silently mean a list. Spec 0016 §4.3, §8.2: every coded
    // report's action runs under tellma-reports, whose batch lane a Tellma-Priority: low run takes, so
    // the attribute is that rate policy's metadata too, and no action has to restate it.
    /// <summary>
    ///     Declares an API action a coded report: a report written in code, with its own securable,
    ///     which the client metadata publishes and the launcher lists. The action takes one record of
    ///     scalars, whose members are the report's parameters, and returns a
    ///     <see cref="ReportResult" />.
    /// </summary>
    /// <remarks>
    ///     The action is declared with <c>Mutation = false</c>, <c>Idempotent = true</c> and
    ///     <c>Long = true</c>, on a routed service or on an entity's own service, never on a stack
    ///     companion, and is not member-only. The startup gate refuses any other, and every API action
    ///     that returns a report result without this attribute. The action runs under the reports'
    ///     rate policy, in the batch lane when the request asks for a low priority.
    /// </remarks>
    /// <param name="key">The report's key: lower-case words of letters and digits joined by hyphens, such as <c>acme-credit-exposure</c>.</param>
    /// <param name="titleKey">The string resource key of the report's title.</param>
    /// <param name="kind">What the report's result shows.</param>
    [AttributeUsage(AttributeTargets.Method, AllowMultiple = false, Inherited = true)]
    public sealed class CodedReportAttribute(string key, string titleKey, ReportKind kind) : Attribute, IRatePolicyMetadata
    {
        /// <summary>The report's key, such as <c>acme-credit-exposure</c>.</summary>
        public string Key { get; } = key;

        /// <summary>The string resource key of the report's title.</summary>
        public string TitleKey { get; } = titleKey;

        /// <summary>What the report's result shows.</summary>
        public ReportKind Kind { get; } = kind;

        /// <summary>The string resource key of the report's description; null for none.</summary>
        public string? DescriptionKey { get; init; }

        /// <summary>
        ///     The name of an API action on the same class that exports the report in place of the
        ///     platform's workbook, such as <c>nameof(ExportCreditExposureAsync)</c>; null to export
        ///     the result the report action answers.
        /// </summary>
        public string? ExportAction { get; init; }

        /// <inheritdoc />
        string IRatePolicyMetadata.Policy => TellmaRatePolicies.Reports;

        /// <inheritdoc />
        bool IRatePolicyMetadata.HonorsPriority => true;
    }
}
