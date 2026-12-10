// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Reports;

namespace Tellma.Core.Reports
{
    // Spec 0033 §12.2: the layout owns every rule about what an exported sheet holds; the writers
    // only encode its cells. A sheet is planned from the first page alone, so a writer can open its
    // destination before the rows are read, and its rows stream page by page.
    /// <summary>
    ///     Lays a report's results out as one sheet of typed cells, which the workbook writer and the
    ///     Markdown writer serialize. Scoped: it renders in the flow's localization.
    /// </summary>
    public interface IReportLayout
    {
        /// <summary>Plans the sheet of a report's results: its title, header rows and columns.</summary>
        /// <param name="first">The first page of the results; a pivot's or a chart's only page.</param>
        /// <param name="shape">The shape: compact for a workbook, flat for Markdown.</param>
        /// <returns>The sheet.</returns>
        /// <exception cref="Abstractions.Errors.LimitExceededException">A pivot's sheet has more columns or rows than a worksheet holds.</exception>
        ReportSheet Plan(ReportResult first, ReportSheetShape shape);

        /// <summary>Lays out the rows of a planned sheet, page by page.</summary>
        /// <param name="sheet">The sheet, planned from the first of the pages.</param>
        /// <param name="pages">The pages, the first included, in order.</param>
        /// <returns>The rows, in order, each with one cell per column.</returns>
        IAsyncEnumerable<ReportSheetRow> Rows(ReportSheet sheet, IAsyncEnumerable<ReportResult> pages);
    }
}
