// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Composition;
using Tellma.Core.Crud;

namespace Tellma.Core.Reports
{
    // Spec 0033 §11.2: the registry holds both declaration forms, the report actions' first, in the
    // stack registry's order, then the registrations, in realisation order. It is built on first use
    // from the stack registry, which describes the actions, and keeps the problems it met for the
    // core.coded-reports check, so a malformed declaration fails startup rather than a constructor.
    /// <summary>
    ///     The coded reports of the composition: the API actions that declare one with
    ///     <see cref="CodedReportAttribute" />, and the reports the features register without an
    ///     action. A singleton, built once on first use; immutable.
    /// </summary>
    /// <remarks>
    ///     The registry keeps every report whose declaration it refuses out of its list and its
    ///     lookups, every declaration of a repeated key included; the startup check reports every
    ///     problem.
    /// </remarks>
    /// <param name="record">The realised composition, whose features registered reports without an action.</param>
    /// <param name="stacks">The stack registry, which describes every API action and names the method behind it.</param>
    /// <param name="reports">The reports' collaborators, whose validator judges the parameters' displays and entities.</param>
    internal sealed class CodedReportRegistry(TellmaCompositionRecord record, StackRegistry stacks, ReportServiceDependencies reports) : ICodedReportRegistry
    {
        /// <summary>The registry's contents, built on first use.</summary>
        private readonly Lazy<CodedReportDeclarations> _contents = new(
            () => CodedReportDeclarations.Build(
                record ?? throw new ArgumentNullException(nameof(record)),
                stacks ?? throw new ArgumentNullException(nameof(stacks)),
                (reports ?? throw new ArgumentNullException(nameof(reports))).Validator),
            LazyThreadSafetyMode.ExecutionAndPublication);

        /// <inheritdoc />
        public IReadOnlyList<CodedReportDescriptor> Reports => _contents.Value.Reports;

        /// <summary>The problems the declarations hold, which the startup check reports.</summary>
        public IReadOnlyList<CompositionProblem> Problems => _contents.Value.Problems;

        /// <inheritdoc />
        public CodedReportDescriptor? Find(string key)
        {
            return key is not null && _contents.Value.ByKey.TryGetValue(key, out CodedReportDescriptor? report) ? report : null;
        }

        /// <summary>The coded report an API action declares.</summary>
        /// <param name="action">The action, the stack registry's own descriptor, matched by reference.</param>
        /// <returns>The report; null when the action declares none, or its declaration was refused.</returns>
        public CodedReportDescriptor? Of(ApiActionDescriptor action)
        {
            ArgumentNullException.ThrowIfNull(action);
            return _contents.Value.ByAction.GetValueOrDefault(action);
        }

        /// <summary>A report's action, which runs it under its securable.</summary>
        /// <param name="key">The report's key.</param>
        /// <returns>The action; null for an unknown key, or a report a feature registered without an action.</returns>
        public ApiActionDescriptor? ActionOf(string key)
        {
            ArgumentNullException.ThrowIfNull(key);
            return _contents.Value.Actions.GetValueOrDefault(key);
        }

        /// <summary>A report's custom export action.</summary>
        /// <param name="key">The report's key.</param>
        /// <returns>The action; null for an unknown key, or a report whose export is the platform's or none.</returns>
        public ApiActionDescriptor? ExportActionOf(string key)
        {
            ArgumentNullException.ThrowIfNull(key);
            return _contents.Value.Exports.GetValueOrDefault(key);
        }

        /// <summary>The report a custom export action exports.</summary>
        /// <param name="action">The action, as the stack registry describes it.</param>
        /// <returns>The report; null when the action is no report's custom export.</returns>
        public CodedReportDescriptor? ExportOf(ApiActionDescriptor action)
        {
            ArgumentNullException.ThrowIfNull(action);
            return _contents.Value.ByExport.GetValueOrDefault(action);
        }
    }
}
