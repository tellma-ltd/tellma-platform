// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Sharing;
using Tellma.Distro.Acme.Development;

namespace Tellma.Distro.Acme.Reports
{
    // Spec 0033 §13: Acme seeds acme.sales-by-center, §3.5's pivot, at View to the role Sales. The
    // document is an embedded resource under a fixed logical name, so a move of the file never
    // changes the name the seed reads it by. The role exists in the development tenants, whose
    // sample data creates it; a tenant without it gets the report unpublished, with a warning.
    /// <summary>The standard reports Acme ships, each kept in every tenant with no owner.</summary>
    public static class AcmeReportSeeds
    {
        /// <summary>The code of the sales-by-center report.</summary>
        public const string SalesByCenterCode = "acme.sales-by-center";

        /// <summary>The logical name of the embedded resource that holds the sales-by-center document.</summary>
        public const string SalesByCenterDocument = "Tellma.Distro.Acme.Reports.sales-by-center.json";

        /// <summary>The string resource key of the sales-by-center report's title.</summary>
        public const string SalesByCenterTitleKey = "Acme_Report_SalesByCenter";

        /// <summary>The string resource key of the sales-by-center report's description.</summary>
        public const string SalesByCenterDescriptionKey = "Acme_Report_SalesByCenter_Description";

        /// <summary>
        ///     The string resource keys the sales-by-center document's labels name: the year
        ///     parameter's, the quarter column's, and the sales and line-count measures'.
        /// </summary>
        public static IReadOnlyList<string> SalesByCenterLabelKeys { get; } =
            ["Acme_Report_Year", "Acme_Report_Quarter", "Acme_Report_Sales", "Acme_Report_Lines"];

        /// <summary>
        ///     Sales by center and quarter for a year: the centers as a collapsed tree with their codes,
        ///     the quarters as columns, the sales amount and the line count as measures, with row and
        ///     column totals; over the invoice lines, published to the role <c>Sales</c> at view.
        /// </summary>
        public static ReportSeed SalesByCenter { get; } = new(
            SalesByCenterCode,
            "acme.SalesInvoiceLine",
            ReportKind.Pivot,
            SalesByCenterDocument,
            SalesByCenterTitleKey,
            SalesByCenterDescriptionKey,
            [(AcmeSampleData.SalesRoleCode, ShareAccess.View)],
            Version: 1);
    }
}
