// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Tenancy;

namespace Tellma.Core.Abstractions.Reports
{
    /// <summary>
    ///     Runs a report under the caller's permissions: checks that the caller may see it and read
    ///     its data, sorts and converts its arguments, evaluates its defaults, then runs its statement
    ///     and shapes the answer. Scoped: one per request.
    /// </summary>
    /// <remarks>
    ///     Every row, group, total and chart point counts only rows the caller may read, and
    ///     <c>me()</c> is always the caller. A run writes nothing; cancelling it cancels its
    ///     statement on the server.
    /// </remarks>
    public interface IReportEngine
    {
        /// <summary>Runs a report.</summary>
        /// <param name="source">The report: stored, inline or built in code.</param>
        /// <param name="arguments">Each parameter's value by key, as <see cref="ReportRunRequest.Arguments" /> holds them; null for none.</param>
        /// <param name="page">
        ///     The page of a list or a summary; null for the default page without a count. A report
        ///     built in code always runs as one page that must hold every row.
        /// </param>
        /// <param name="cancellationToken">Cancels the run, and its statement on the server.</param>
        /// <returns>The self-describing result.</returns>
        /// <exception cref="ArgumentNullException"><paramref name="source" /> is null.</exception>
        /// <exception cref="NotFoundException">The stored report does not exist, or the caller may not see it.</exception>
        /// <exception cref="ForbiddenException">The caller may not read the report's root, or one of its paths.</exception>
        /// <exception cref="ValidationException">
        ///     An inline document is invalid; an argument is missing or does not convert; or a measure
        ///     of a document its user can fix divided by zero or overflowed.
        /// </exception>
        /// <exception cref="InvalidQueryException">A stored report's document no longer compiles.</exception>
        /// <exception cref="LimitExceededException">The page, or a chart's points, exceed their limit.</exception>
        /// <exception cref="StepUpRequiredException">A path reads a sensitive entity below the step-up bar.</exception>
        Task<ReportResult> RunAsync(
            ReportSource source,
            IReadOnlyDictionary<string, JsonElement>? arguments,
            ReportPage? page,
            CancellationToken cancellationToken = default);

        /// <summary>
        ///     Runs a report for an export: a list or a summary as every page of the most rows a page
        ///     holds, in order; a pivot, a chart or a report built in code as its one page.
        /// </summary>
        /// <remarks>
        ///     The report is loaded, checked and its arguments sorted before the first page is read.
        ///     The first page of a list or a summary carries the count of every row, up to the report's
        ///     top or <paramref name="countCap" />, whichever is lower; it is capped when the rows exceed
        ///     <paramref name="countCap" />, and the pages then stop at it. A summary with totals carries
        ///     its totals on the last page only, over every page's rows. Every page reads under the
        ///     caller's permissions, exactly as a run does.
        /// </remarks>
        /// <param name="source">The report: stored, inline or built in code.</param>
        /// <param name="arguments">Each parameter's value by key, as <see cref="ReportRunRequest.Arguments" /> holds them; null for none.</param>
        /// <param name="countCap">The most rows of a list or a summary the export writes; one or more.</param>
        /// <param name="cancellationToken">Cancels the run between and during pages, and its statements on the server.</param>
        /// <returns>The pages, in order.</returns>
        /// <exception cref="ArgumentNullException"><paramref name="source" /> is null.</exception>
        /// <exception cref="ArgumentOutOfRangeException"><paramref name="countCap" /> is less than one.</exception>
        /// <exception cref="NotFoundException">The stored report does not exist, or the caller may not see it.</exception>
        /// <exception cref="ForbiddenException">The caller may not read the report's root, or one of its paths.</exception>
        /// <exception cref="ValidationException">
        ///     An inline document is invalid; an argument is missing or does not convert; or a measure
        ///     of a document its user can fix divided by zero or overflowed.
        /// </exception>
        /// <exception cref="InvalidQueryException">A stored report's document no longer compiles.</exception>
        /// <exception cref="LimitExceededException">A chart's points or a pivot's rows, members or cells exceed their limit.</exception>
        /// <exception cref="StepUpRequiredException">A path reads a sensitive entity below the step-up bar.</exception>
        IAsyncEnumerable<ReportResult> PagesAsync(
            ReportSource source,
            IReadOnlyDictionary<string, JsonElement>? arguments,
            int countCap,
            CancellationToken cancellationToken = default);
    }

    /// <summary>The report a run executes: a stored one, an inline one, or one built in code.</summary>
    public abstract record ReportSource
    {
        /// <summary>Only the nested sources derive.</summary>
        private ReportSource()
        {
        }

        /// <summary>A stored report, seen by the caller directly or through a dashboard.</summary>
        /// <param name="Id">The report's id.</param>
        /// <param name="DashboardId">The dashboard it is shown on, through which the caller may see it; null for none.</param>
        public sealed record Stored(int Id, int? DashboardId) : ReportSource;

        /// <summary>An inline report: validated in full on every run.</summary>
        /// <param name="Root">The entity the report reads.</param>
        /// <param name="Kind">What the report shows.</param>
        /// <param name="Document">The bound definition document.</param>
        /// <param name="Name">The name of a report a page declares in code; null for the studio's and the assistant's.</param>
        /// <param name="Title">The title; null for the default title.</param>
        public sealed record Inline(string Root, ReportKind Kind, ReportDocument Document, string? Name, string? Title) : ReportSource;

        /// <summary>
        ///     A document built in code by a coded report: validated as an inline one, and run as one
        ///     page that must hold every row. A problem in it is a defect only a developer can fix.
        /// </summary>
        /// <param name="Root">The entity the report reads.</param>
        /// <param name="Kind">What the report shows.</param>
        /// <param name="Document">The definition document.</param>
        public sealed record Code(string Root, ReportKind Kind, ReportDocument Document) : ReportSource;
    }

    /// <summary>The page of a list or a summary a run returns.</summary>
    /// <param name="Skip">The rows to skip; zero or more.</param>
    /// <param name="Take">The rows to return; one or more.</param>
    /// <param name="IncludeCount">Whether the run also counts the rows, up to the report's top.</param>
    public sealed record ReportPage(int Skip, int Take, bool IncludeCount);
}
