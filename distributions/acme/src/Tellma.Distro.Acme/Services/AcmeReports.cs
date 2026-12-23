// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;

namespace Tellma.Distro.Acme.Services
{
    // Spec 0018 §1.4 and spec 0033 §11.1: the credit exposure report is a coded report on its own
    // route under its own securable, so a role grants it apart from the invoices and customers it
    // reads. It reads under the viewer's own grants: its document runs through the report engine as
    // a document built in code, which checks the viewer's Read on the invoice lines and on every
    // path, and counts only the rows the viewer may read. The date's default is the document's
    // today(), in the tenant's time zone, which the engine echoes as a default.
    /// <summary>
    ///     Acme's coded reports, routed under <c>acme-reports</c>: the credit exposure of each
    ///     customer with open posted invoices.
    /// </summary>
    /// <param name="results">Runs the reports' documents under the viewer's permissions.</param>
    [ApiRoute("acme-reports")]
    public sealed class AcmeReports(IReportResults results)
    {
        /// <summary>The credit exposure report's key, which the client's launcher patch names.</summary>
        public const string CreditExposureKey = "acme-credit-exposure";

        /// <summary>The credit exposure report's securable resource, which a role grants with <c>Read</c>.</summary>
        public const string CreditExposureResource = "acme.CreditExposureReport";

        /// <summary>The string key of the credit exposure report's title, and the prefix of its parameters' and columns' label keys.</summary>
        public const string CreditExposureTitleKey = "Acme_Report_CreditExposure";

        /// <summary>The entity whose key the report's customer parameter holds.</summary>
        public const string CustomerEntity = "acme.Customer";

        /// <summary>The entity the report reads: the invoice lines, whose amounts make up each open invoice.</summary>
        private const string Root = "acme.SalesInvoiceLine";

        /// <summary>
        ///     The report's document: the lines of the open invoices posted on or before the date (a
        ///     draft invoice, not yet posted, is no exposure), of the one
        ///     customer when one is given, summed per customer beside the customer's credit limit, the
        ///     headroom left and whether the customer is over the limit, least headroom first.
        /// </summary>
        private static readonly ReportDocument CreditExposure = new(
            FormatVersion: 2,
            Parameters:
            [
                Parameter(nameof(CreditExposureArguments.AsOf), "Date", required: true, @default: "today()", entity: null),
                Parameter(nameof(CreditExposureArguments.Customer), "Numeric", required: false, @default: null, entity: CustomerEntity),
            ],
            Filter: "Invoice.IsClosed = false and Invoice.IsPosted = true and Invoice.PostingDate <= @AsOf and Invoice.CustomerId = @Customer",
            List: null,
            Summary: new ReportSummary(
                Columns:
                [
                    Term("Acme_Report_CreditExposure_Customer", path: "Invoice.Customer"),
                    Term("Acme_Report_CreditExposure_CreditLimit", expr: "max(Invoice.Customer.CreditLimit)"),
                    Term("Acme_Report_CreditExposure_Open", expr: "sum(Amount)"),
                    Term("Acme_Report_CreditExposure_Headroom", expr: "max(Invoice.Customer.CreditLimit) - sum(Amount)"),
                    Term("Acme_Report_CreditExposure_OverLimit", expr: "sum(Amount) > max(Invoice.Customer.CreditLimit)"),
                ],
                OrderBy: [new ReportOrder(Term: 3, Expr: null, Desc: null)],
                Having: null,
                Top: null,
                Totals: null),
            Pivot: null,
            Chart: null,
            DrillColumns: null);

        // An omitted parameter folds only the comparisons that name it, so the positive limit beside
        // the share would still drop customers from a run without one; and a group-level predicate,
        // folded or not, narrows which rows drill. The share therefore has a document of its own.
        /// <summary>
        ///     The same document with the customers' groups kept by the share of their limit in use:
        ///     those with a positive credit limit whose open amount is at least the percentage of it.
        ///     The amounts are multiplied rather than divided, so a customer exactly at the share is
        ///     kept.
        /// </summary>
        private static readonly ReportDocument CreditExposureFromShare = CreditExposure with
        {
            Parameters = [.. CreditExposure.Parameters!, Parameter(nameof(CreditExposureArguments.MinimumUtilizationPercent), "Numeric", required: false, @default: null, entity: null)],
            Summary = CreditExposure.Summary! with
            {
                Having = "max(Invoice.Customer.CreditLimit) > 0 and sum(Amount) * 100 >= max(Invoice.Customer.CreditLimit) * @MinimumUtilizationPercent",
            },
        };

        /// <summary>
        ///     Runs the credit exposure report: per customer with open invoices posted on or before
        ///     the date, the credit limit, the open amount, the headroom and an over-limit flag.
        /// </summary>
        /// <param name="arguments">
        ///     The date, today when omitted, and optionally the one customer, and the least share of
        ///     their credit limit the listed customers use.
        /// </param>
        /// <param name="cancellationToken">Cancels the run, and its statement on the server.</param>
        /// <returns>The summary, its date echoed as a default when omitted.</returns>
        /// <exception cref="ForbiddenException">The viewer may not read the invoice lines, or a path the report reads.</exception>
        [ApiAction("credit-exposure", Resource = CreditExposureResource, Action = AccessActions.Read, Mutation = false, Idempotent = true, Long = true)]
        [CodedReport(CreditExposureKey, CreditExposureTitleKey, ReportKind.Summary)]
        public Task<ReportResult> CreditExposureAsync(CreditExposureArguments arguments, CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(arguments);

            // --- Only what the request gives: an omitted date takes the document's default, an omitted customer folds away,
            // and without a least share every customer is listed ---
            Dictionary<string, JsonElement> values = new(StringComparer.Ordinal);
            if (arguments.AsOf is DateOnly asOf)
            {
                values[nameof(CreditExposureArguments.AsOf)] = JsonSerializer.SerializeToElement(asOf, TellmaJson.Options);
            }

            if (arguments.Customer is int customer)
            {
                values[nameof(CreditExposureArguments.Customer)] = JsonSerializer.SerializeToElement(customer, TellmaJson.Options);
            }

            ReportDocument document = CreditExposure;
            if (arguments.MinimumUtilizationPercent is decimal share)
            {
                values[nameof(CreditExposureArguments.MinimumUtilizationPercent)] = JsonSerializer.SerializeToElement(share, TellmaJson.Options);
                document = CreditExposureFromShare;
            }

            return results.RunAsync(Root, ReportKind.Summary, document, values, CreditExposureTitleKey, cancellationToken);
        }

        /// <summary>One of the document's parameters, labelled as its arguments record's member is by default.</summary>
        /// <param name="key">The parameter's key, its arguments record member's name.</param>
        /// <param name="type">Its type.</param>
        /// <param name="required">Whether a run needs a value.</param>
        /// <param name="default">The expression an omitted value takes; null for none.</param>
        /// <param name="entity">The entity whose key it holds; null for none.</param>
        /// <returns>The parameter.</returns>
        private static ReportParameter Parameter(string key, string type, bool required, string? @default, string? entity)
        {
            return new ReportParameter(key, null, null, null, $"{CreditExposureTitleKey}_{key}", required, @default, type, entity, Display: null, Format: null);
        }

        /// <summary>One of the summary's columns.</summary>
        /// <param name="labelKey">The column's label key.</param>
        /// <param name="path">The column key it reads; null for an expression.</param>
        /// <param name="expr">The expression it computes; null for a path.</param>
        /// <returns>The term.</returns>
        private static ReportTerm Term(string labelKey, string? path = null, string? expr = null)
        {
            return new ReportTerm(path, expr, null, null, null, labelKey, Display: null, Format: null);
        }
    }
}
