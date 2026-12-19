// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;

namespace Tellma.Core.Abstractions.Reports
{
    /// <summary>
    ///     The body of <c>reports/export</c> and <c>reports/export/start</c>: a stored, an inline or a
    ///     coded report, and its arguments. The export runs the report exactly as a run would, under the
    ///     caller's permissions, and writes every row of a list or a summary rather than one page.
    /// </summary>
    /// <remarks>
    ///     Exactly one of <see cref="Id" />, <see cref="Inline" /> and <see cref="Key" /> is set. An
    ///     argument's key matches a parameter's ignoring case; a key no parameter declares is ignored.
    ///     An error in an argument is reported at <c>arguments.&lt;key&gt;</c>, and one in an inline
    ///     document at <c>inline.document</c> with the member's pointer.
    /// </remarks>
    /// <param name="Id">A stored report's id; null for an inline or a coded report.</param>
    /// <param name="Inline">An inline report; null for a stored or a coded one.</param>
    /// <param name="Key">A coded report's key, such as <c>acme-credit-exposure</c>; null for a stored or an inline report.</param>
    /// <param name="Arguments">
    ///     Each parameter's value by key, in the platform's scalar encoding of its type; a JSON null
    ///     leaves an optional parameter omitted. Null for none.
    /// </param>
    /// <param name="DashboardId">The dashboard the stored report is shown on, through which a viewer may see it; null for none.</param>
    public sealed record ReportExportRequest(
        int? Id,
        ReportInline? Inline,
        string? Key,
        IReadOnlyDictionary<string, JsonElement>? Arguments,
        int? DashboardId = null);
}
