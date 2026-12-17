// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Reports
{
    // Spec 0033 §11.1: attribute arguments cannot be nullable value types or records, so Decimals −1
    // and ReportGrouping.Unset stand for unset, and the choices are two parallel arrays; the registry
    // reads them as one ReportFormat. required and hasDefault are positional, so a required parameter
    // always states whether its method supplies a default.
    /// <summary>
    ///     Describes one parameter of a coded report: a member of its arguments record. A member
    ///     without this attribute is an optional parameter without a default, labelled by convention.
    /// </summary>
    /// <param name="required">Whether a run needs a value: the client asks for one, and an omitted one is refused unless the method supplies a default.</param>
    /// <param name="hasDefault">Whether the report's method applies a default when the value is omitted, and echoes it as one.</param>
    [AttributeUsage(AttributeTargets.Property, AllowMultiple = false, Inherited = true)]
    public sealed class ReportParameterAttribute(bool required, bool hasDefault) : Attribute
    {
        /// <summary>Whether a run needs a value.</summary>
        public bool Required { get; } = required;

        /// <summary>Whether the report's method applies a default when the value is omitted.</summary>
        public bool HasDefault { get; } = hasDefault;

        /// <summary>The string resource key of the parameter's label; null for the report's title key, an underscore and the member's name.</summary>
        public string? LabelKey { get; init; }

        /// <summary>The entity whose key the value holds, such as <c>acme.Customer</c>, which the client picks it from; numeric members only.</summary>
        public string? Entity { get; init; }

        /// <summary>How the parameter's editor displays its value, spelled as a report document spells a display, such as <c>integer</c>; null for its type's default.</summary>
        public string? Display { get; init; }

        /// <summary>The fraction digits of a numeric display; -1 for unset.</summary>
        public int Decimals { get; init; } = -1;

        /// <summary>Whether a numeric display groups its digits; <see cref="ReportGrouping.Unset" /> for the display's default.</summary>
        public ReportGrouping Grouping { get; init; }

        /// <summary>The style of a date display, spelled as a report document spells it, such as <c>medium</c>; null for unset.</summary>
        public string? DateStyle { get; init; }

        /// <summary>The calendar of a month-name or date display: <c>gc</c>, <c>uq</c> or <c>et</c>; null for unset.</summary>
        public string? Calendar { get; init; }

        /// <summary>The named enum whose labels an <c>enum</c> display shows; null for unset.</summary>
        public string? Enum { get; init; }

        /// <summary>The values of the inline choices an <c>enum</c> display shows, parallel to <see cref="ChoiceLabelKeys" />; null for none.</summary>
        public string[]? ChoiceValues { get; init; }

        /// <summary>The string resource keys of the inline choices' labels, parallel to <see cref="ChoiceValues" />; null for none.</summary>
        public string[]? ChoiceLabelKeys { get; init; }
    }

    /// <summary>Whether a coded report parameter's numeric display groups its digits.</summary>
    public enum ReportGrouping
    {
        /// <summary>The display's default.</summary>
        Unset,

        /// <summary>The digits are grouped.</summary>
        On,

        /// <summary>The digits are not grouped.</summary>
        Off,
    }
}
