// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;

namespace Tellma.Core.Abstractions.Reports
{
    /// <summary>The body of <c>reports/run</c>: a stored or an inline report, its arguments and the page of a list or a summary.</summary>
    /// <remarks>
    ///     Exactly one of <see cref="Id" /> and <see cref="Inline" /> is set. An argument's key matches
    ///     a parameter's ignoring case; a key no parameter declares is ignored. An error in an argument
    ///     is reported at <c>arguments.&lt;key&gt;</c>, and one in an inline document at
    ///     <c>inline.document</c> with the member's pointer.
    /// </remarks>
    /// <param name="Id">A stored report's id; null for an inline report.</param>
    /// <param name="Inline">An inline report; null for a stored one.</param>
    /// <param name="Arguments">
    ///     Each parameter's value by key, in the platform's scalar encoding of its type (a boolean also
    ///     as the text <c>true</c> or <c>false</c>, a number also as a JSON number); a JSON null
    ///     leaves an optional parameter omitted. Null for none.
    /// </param>
    /// <param name="DashboardId">The dashboard the stored report is shown on, through which a viewer may see it; null for none.</param>
    /// <param name="Skip">The rows of a list or a summary to skip; zero or more.</param>
    /// <param name="Take">The rows of a list or a summary to return; null for the default page.</param>
    /// <param name="IncludeCount">Whether a list or a summary also counts its rows, up to its top.</param>
    public sealed record ReportRunRequest(
        int? Id,
        ReportInline? Inline,
        IReadOnlyDictionary<string, JsonElement>? Arguments,
        int? DashboardId = null,
        int Skip = 0,
        int? Take = null,
        bool IncludeCount = false);

    /// <summary>A report that is run from its document rather than stored: the studio's, the assistant's, or one a page declares.</summary>
    /// <param name="Root">The entity the report reads, such as <c>acme.SalesInvoiceLine</c>.</param>
    /// <param name="Kind">What the report shows.</param>
    /// <param name="Document">The definition document, as a stored report holds it.</param>
    /// <param name="Name">
    ///     The name of a report a page declares in code, which only a developer can fix, cut to 255
    ///     characters where it names the run in telemetry and logs; null for the studio's and the
    ///     assistant's, which their user can.
    /// </param>
    /// <param name="Title">The title in the request's content slot, cut to 255 characters; null for the default title.</param>
    public sealed record ReportInline(string Root, ReportKind Kind, JsonElement Document, string? Name, string? Title);
}
