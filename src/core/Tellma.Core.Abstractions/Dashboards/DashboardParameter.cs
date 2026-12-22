// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json.Serialization;
using Tellma.Core.Abstractions.Reports;

namespace Tellma.Core.Abstractions.Dashboards
{
    /// <summary>
    ///     One parameter of a dashboard, an item of its parameters document: a value the dashboard's
    ///     bar asks for, which its report widgets take by key unless a widget binds it otherwise.
    /// </summary>
    /// <remarks>
    ///     A dashboard parameter has no default: it is supplied or unset, and an unset one sends
    ///     nothing, so each report it feeds applies its own default.
    /// </remarks>
    /// <param name="Key">The parameter's name: a letter, then up to 63 letters, digits and underscores; unique ignoring case.</param>
    /// <param name="Label1">The label in content slot 1; null for the key.</param>
    /// <param name="Label2">The label in content slot 2.</param>
    /// <param name="Label3">The label in content slot 3.</param>
    /// <param name="LabelKey">A string resource key instead of the three labels.</param>
    /// <param name="Required">Whether the widgets it feeds wait until it has a value.</param>
    /// <param name="Type">The parameter's query language type, as a report parameter spells it, such as <c>Date</c>.</param>
    /// <param name="Entity">The entity whose key a numeric parameter holds, which its picker chooses from; null for none.</param>
    /// <param name="Display">How the parameter's editor displays its value; null for its type's default.</param>
    /// <param name="Format">The display's parameters.</param>
    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    public sealed record DashboardParameter(
        [property: JsonRequired] string Key,
        string? Label1,
        string? Label2,
        string? Label3,
        string? LabelKey,
        bool Required,
        [property: JsonRequired] string Type,
        string? Entity,
        ReportDisplay? Display,
        ReportFormat? Format);
}
