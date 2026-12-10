// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Excel;

namespace Tellma.Core.Abstractions.Reports
{
    /// <summary>
    ///     Builds the results of coded reports: a table of rows the report's method read itself, or a
    ///     document built in code that the report engine runs. A coded result is always one page that
    ///     holds every row, so it carries its row count and no pager. Scoped: one per request.
    /// </summary>
    public interface IReportResults
    {
        /// <summary>
        ///     Wraps rows the report's method read itself as a list's or a summary's result. A pivot
        ///     or a chart is built from a document with <see cref="RunAsync" /> instead, so the engine
        ///     builds its cube or its points under its caps.
        /// </summary>
        /// <param name="kind">What the result shows: <see cref="ReportKind.List" /> or <see cref="ReportKind.Summary" />.</param>
        /// <param name="rows">The rows, at most the reports' most rows a page holds; a method that may read more reads one row beyond it.</param>
        /// <param name="columns">The result's columns, each over the row set's columns it reads.</param>
        /// <param name="arguments">The arguments the method ran with, each echoed with its source.</param>
        /// <param name="titleKey">The string resource key of the result's title; null to leave the title to the report's own.</param>
        /// <returns>The result, its title rendered in the request's content language.</returns>
        /// <exception cref="ArgumentNullException"><paramref name="rows" />, <paramref name="columns" /> or <paramref name="arguments" /> is null.</exception>
        /// <exception cref="InvalidOperationException">
        ///     The kind is a pivot or a chart; a column reads no row-set column or one the row set
        ///     does not have; an image or file column has no registered blob kind or does not read
        ///     exactly its id and its variants; or a column's entity, blob kind or display does not
        ///     suit it.
        /// </exception>
        /// <exception cref="LimitExceededException">The rows exceed the most a page holds.</exception>
        ReportResult Table(
            ReportKind kind,
            QueryRowSet rows,
            IReadOnlyList<ReportColumnSpec> columns,
            IReadOnlyList<ReportArgumentValue> arguments,
            string? titleKey = null);

        /// <summary>
        ///     Runs a document built in code under the caller's permissions, validated as an inline
        ///     one, as one page of at most the most rows a page holds.
        /// </summary>
        /// <param name="root">The entity the document reads.</param>
        /// <param name="kind">What the report shows.</param>
        /// <param name="document">The definition document.</param>
        /// <param name="arguments">Each of the document's parameters' values by key; null for none.</param>
        /// <param name="titleKey">The string resource key of the result's title; null to leave the title to the report's own.</param>
        /// <param name="cancellationToken">Cancels the run, and its statement on the server.</param>
        /// <returns>The result, its title rendered in the request's content language.</returns>
        /// <exception cref="ArgumentNullException"><paramref name="root" /> or <paramref name="document" /> is null.</exception>
        /// <exception cref="InvalidOperationException">The document is invalid, a defect only a developer can fix.</exception>
        /// <exception cref="ForbiddenException">The caller may not read the root, or one of the document's paths.</exception>
        /// <exception cref="ValidationException">An argument is missing or does not convert.</exception>
        /// <exception cref="LimitExceededException">The rows exceed the most a page holds, or a chart's points exceed theirs.</exception>
        Task<ReportResult> RunAsync(
            string root,
            ReportKind kind,
            ReportDocument document,
            IReadOnlyDictionary<string, JsonElement>? arguments,
            string? titleKey = null,
            CancellationToken cancellationToken = default);

        /// <summary>
        ///     Writes the platform's workbook of a result: one sheet laid out as the report export lays
        ///     out every result, titled and named by the result's title. A coded report's export action
        ///     answers it, so it writes no workbook of its own.
        /// </summary>
        /// <remarks>
        ///     A result without a title takes the title of the coded report whose export is running,
        ///     in the request's content language. The caller owns the outcome and disposes it once the
        ///     workbook is sent.
        /// </remarks>
        /// <param name="result">The result, one page that holds every row.</param>
        /// <param name="cancellationToken">Cancels the write.</param>
        /// <returns>The workbook, rewound, with its file name and the rows written.</returns>
        /// <exception cref="ArgumentNullException"><paramref name="result" /> is null.</exception>
        /// <exception cref="LimitExceededException">The result's rows or columns do not fit one worksheet.</exception>
        Task<ExportOutcome> ExportAsync(ReportResult result, CancellationToken cancellationToken = default);
    }

    /// <summary>One column of a coded table: what it shows, over which of the row set's columns, and how it displays.</summary>
    /// <param name="LabelKey">The string resource key of its header; null for none.</param>
    /// <param name="Role">What the column is in the result: a list's column, a summary's grouping key or a measure.</param>
    /// <param name="Kind">What the column reads: a value, a text, a navigation, an image, a file or an expression.</param>
    /// <param name="Ordinals">
    ///     The row set's columns it reads, as a result's column ordinals: one for a value, the slots
    ///     of a text, the key and display-name columns of a navigation, and an image's or a file's id
    ///     then its variants.
    /// </param>
    /// <param name="Entity">A navigation's target entity, such as <c>acme.Customer</c>; null otherwise.</param>
    /// <param name="Display">How the values display; null for the type's default display.</param>
    /// <param name="Format">The display's parameters; null for none.</param>
    /// <param name="BlobKind">An image's or a file's blob kind, which its ids belong to; null otherwise.</param>
    public sealed record ReportColumnSpec(
        string? LabelKey,
        ReportColumnRole Role,
        ReportColumnKind Kind,
        IReadOnlyList<int> Ordinals,
        string? Entity = null,
        ReportDisplay? Display = null,
        ReportFormat? Format = null,
        string? BlobKind = null);
}
