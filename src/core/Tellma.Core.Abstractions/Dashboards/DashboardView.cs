// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Reports;

namespace Tellma.Core.Abstractions.Dashboards
{
    /// <summary>
    ///     The dashboards' <c>view</c> details extra: which widgets of the read dashboards the caller
    ///     may see, and what each stored report a widget shows is, before any widget runs.
    /// </summary>
    /// <param name="Widgets">One entry per widget of the read dashboards, by dashboard in request order, then by widget id.</param>
    public sealed record DashboardView(IReadOnlyList<DashboardWidgetView> Widgets)
    {
        /// <summary>The name of the extra.</summary>
        public const string ExtraName = "view";
    }

    /// <summary>What the caller may see of one widget.</summary>
    /// <param name="WidgetId">The widget's id.</param>
    /// <param name="MissingAccess">
    ///     For a stored report's widget, the securable the caller lacks to read the report's data;
    ///     null when the caller may read it, and for every other widget, whose access the client
    ///     decides.
    /// </param>
    /// <param name="Report">The stored report the widget shows; null for every other widget.</param>
    public sealed record DashboardWidgetView(int WidgetId, SecurableRef? MissingAccess, WidgetReportSummary? Report);

    /// <summary>
    ///     What a stored report a widget shows is: read without the reports' own access filter, since
    ///     reading the dashboard authorises it.
    /// </summary>
    /// <param name="Id">The report's id.</param>
    /// <param name="Title1">The title in content slot 1.</param>
    /// <param name="Title2">The title in content slot 2.</param>
    /// <param name="Title3">The title in content slot 3.</param>
    /// <param name="Description1">The description in content slot 1.</param>
    /// <param name="Description2">The description in content slot 2.</param>
    /// <param name="Description3">The description in content slot 3.</param>
    /// <param name="Kind">The report's kind.</param>
    /// <param name="Root">The entity the report reads.</param>
    /// <param name="Parameters">The parameters a run of the report binds, in its document's order.</param>
    /// <param name="IsActive">Whether the report shows on the reports page by default.</param>
    /// <param name="Readable">Whether the caller reads the report directly, without the dashboard, so it can be opened on its own.</param>
    public sealed record WidgetReportSummary(
        int Id,
        string Title1,
        string? Title2,
        string? Title3,
        string? Description1,
        string? Description2,
        string? Description3,
        ReportKind Kind,
        string Root,
        IReadOnlyList<ReportParameter> Parameters,
        bool IsActive,
        bool Readable);
}
