// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;
using System.Text.Json.Serialization;

namespace Tellma.Core.Abstractions.Dashboards
{
    /// <summary>The settings of a report widget: how each of its report's parameters is bound.</summary>
    /// <param name="Bindings">Each bound report parameter's binding, by the report parameter's key; null for none, which binds every parameter by key.</param>
    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    public sealed record ReportWidgetSettings(IReadOnlyDictionary<string, WidgetBinding>? Bindings);

    /// <summary>
    ///     How one report parameter of a report widget takes its value: from a dashboard parameter, as
    ///     a fixed value, or from nothing.
    /// </summary>
    /// <remarks>
    ///     The JSON object holds exactly one of the three members. A <c>value</c> of JSON
    ///     <c>null</c> is a fixed null, which the report reads as omitted; the record reads it as
    ///     absent, so the save judges the members on the JSON itself.
    /// </remarks>
    /// <param name="Parameter">The key of the dashboard parameter whose value the report parameter takes.</param>
    /// <param name="Value">The fixed value the report parameter takes.</param>
    /// <param name="Unbound">True when the report parameter takes nothing, not even a dashboard parameter of the same key.</param>
    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    public sealed record WidgetBinding(string? Parameter, JsonElement? Value, bool? Unbound);
}
