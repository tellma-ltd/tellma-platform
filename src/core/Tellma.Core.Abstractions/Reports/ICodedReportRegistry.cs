// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Diagnostics.CodeAnalysis;
using Tellma.Core.Abstractions.Access;

namespace Tellma.Core.Abstractions.Reports
{
    /// <summary>
    ///     The coded reports of the composition: those the API actions declare with
    ///     <see cref="CodedReportAttribute" /> and those the features register without an action. A
    ///     singleton; immutable once built.
    /// </summary>
    public interface ICodedReportRegistry
    {
        /// <summary>Every coded report, the actions' first in the stack registry's order, then the registered ones in realisation order.</summary>
        IReadOnlyList<CodedReportDescriptor> Reports { get; }

        /// <summary>A coded report by its exact key.</summary>
        /// <param name="key">The key, such as <c>acme-credit-exposure</c>.</param>
        /// <returns>The report; null when no report has the key.</returns>
        CodedReportDescriptor? Find(string key);
    }

    /// <summary>One coded report, as the client metadata publishes it and the platform runs it.</summary>
    /// <param name="Key">The report's key, such as <c>acme-credit-exposure</c>.</param>
    /// <param name="Feature">The name of the feature that declares it.</param>
    /// <param name="Route">The report action's route, such as <c>acme-reports/credit-exposure</c>; null for a report without one.</param>
    /// <param name="Securable">The securable a role grants to run it and to see it in the launcher.</param>
    /// <param name="Kind">What the report shows.</param>
    /// <param name="TitleKey">The string resource key of its title.</param>
    /// <param name="DescriptionKey">The string resource key of its description; null for none.</param>
    /// <param name="Parameters">Its parameters, in its arguments record's primary constructor order.</param>
    /// <param name="Export">How it exports.</param>
    /// <param name="ExportRoute">The export action's route, for a custom export; null otherwise.</param>
    public sealed record CodedReportDescriptor(
        string Key,
        string Feature,
        string? Route,
        SecurableRef Securable,
        ReportKind Kind,
        string TitleKey,
        string? DescriptionKey,
        IReadOnlyList<CodedReportParameter> Parameters,
        CodedReportExport Export,
        string? ExportRoute);

    /// <summary>One parameter of a coded report: a member of its arguments record.</summary>
    /// <param name="Key">The member's name, such as <c>AsOf</c>; the wire spells it in camel case.</param>
    /// <param name="Type">The parameter's type, as a report document spells it, such as <c>Date</c>.</param>
    /// <param name="Integer">Whether a numeric value must be whole: the member is an <see cref="int" /> or a <see cref="long" />.</param>
    /// <param name="Entity">The entity whose key a numeric value holds, such as <c>acme.Customer</c>; null for none.</param>
    /// <param name="Required">Whether a run needs a value.</param>
    /// <param name="HasDefault">Whether the report's method applies a default to an omitted value.</param>
    /// <param name="LabelKey">The string resource key of its label.</param>
    /// <param name="Display">How its editor displays the value; null for its type's default.</param>
    /// <param name="Format">The display's parameters; null when none is set.</param>
    [SuppressMessage(
        "Naming",
        "CA1720:Identifier contains type name",
        Justification = "Integer is the client metadata's name of the whole-number hint, which the member is serialized as; no consumer reads it as the type.")]
    public sealed record CodedReportParameter(
        string Key,
        string Type,
        bool Integer,
        string? Entity,
        bool Required,
        bool HasDefault,
        string LabelKey,
        ReportDisplay? Display,
        ReportFormat? Format);

    /// <summary>How a coded report exports.</summary>
    public enum CodedReportExport
    {
        /// <summary>The platform writes the workbook of the result its report action answers.</summary>
        Platform,

        /// <summary>Its export action writes the workbook.</summary>
        Custom,

        /// <summary>It has no export: a report without a report action or an export action.</summary>
        None,
    }
}
