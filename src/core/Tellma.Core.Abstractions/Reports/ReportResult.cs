// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;

namespace Tellma.Core.Abstractions.Reports
{
    /// <summary>
    ///     The answer of every run, stored, inline or coded: the effective arguments, labelled
    ///     columns, and a table or a cube. A renderer and an export read nothing else.
    /// </summary>
    /// <remarks>
    ///     Labels stay content in every slot rather than rendered text, so a language switch relabels
    ///     without a new run. Decimal and long values travel as JSON strings at full scale, in row
    ///     sets, totals, cube cells and argument echoes alike.
    /// </remarks>
    /// <param name="Id">The stored report's id; null for an inline or a coded report.</param>
    /// <param name="Kind">What the report shows.</param>
    /// <param name="Root">The entity the report reads; null for a coded report without one.</param>
    /// <param name="Title">The title in the request's content slot; never empty for a stored or an inline report.</param>
    /// <param name="Arguments">Every declared parameter, effective, in document order.</param>
    /// <param name="Columns">One per term in document order: a pivot's dimensions, attributes, then measures.</param>
    /// <param name="Table">The rows of a list, a summary or a chart; null for a pivot.</param>
    /// <param name="Cube">The members and cells of a pivot; null otherwise.</param>
    /// <param name="Chart">A chart's type and options; null otherwise.</param>
    /// <param name="Drill">How a summary row, a pivot cell or a chart point opens the rows behind it; null for a list.</param>
    /// <param name="Localized">
    ///     Whether the result depends on the reader's language, so a language switch runs the report
    ///     again: an expression read a multilingual field in it, such as <c>Name</c>, or the rows of
    ///     a list, a summary or a chart are ordered by a name of several languages. A path such as
    ///     <c>Name</c> that orders nothing never sets it: its slots all travel in the result.
    /// </param>
    /// <param name="ExecutedAt">When the run executed: the request's now, which <c>now()</c> and <c>today()</c> read.</param>
    public sealed record ReportResult(
        int? Id,
        ReportKind Kind,
        string? Root,
        string? Title,
        IReadOnlyList<ReportArgumentValue> Arguments,
        IReadOnlyList<ReportColumn> Columns,
        ReportTable? Table,
        ReportCube? Cube,
        ReportChartLayout? Chart,
        ReportDrill? Drill,
        bool Localized,
        DateTimeOffset ExecutedAt);

    /// <summary>One parameter's effective value in a run, and where it came from.</summary>
    /// <param name="Key">The parameter's key, as the document declares it.</param>
    /// <param name="Value">The value in the platform's scalar encoding of its type; null for an omitted parameter.</param>
    /// <param name="Source">Whether the request supplied the value, the default gave it, or the parameter is omitted.</param>
    public sealed record ReportArgumentValue(string Key, JsonElement? Value, ReportArgumentSource Source);

    /// <summary>Where a parameter's effective value came from.</summary>
    public enum ReportArgumentSource
    {
        /// <summary>The request supplied it.</summary>
        Supplied,

        /// <summary>The parameter's default gave it, the request supplying nothing.</summary>
        Default,

        /// <summary>The parameter is omitted: every expression that reads it imposes no restriction.</summary>
        Omitted,
    }

    /// <summary>How a chart draws: the document's type and options.</summary>
    /// <param name="Type">The chart's type as the document spells it, such as <c>column</c> or <c>line</c>.</param>
    /// <param name="Options">How it draws; null for the defaults.</param>
    public sealed record ReportChartLayout(string Type, ReportChartOptions? Options);
}
