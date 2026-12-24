// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Reports;

namespace Tellma.Distro.Acme.Services
{
    /// <summary>
    ///     The arguments of the credit exposure report, its parameters in this order: the date the
    ///     exposure is measured on, and optionally the one customer to show and the least share of
    ///     their credit limit the listed customers use.
    /// </summary>
    /// <param name="AsOf">The date: open invoices posted on or before it count; today in the tenant's time zone when omitted.</param>
    /// <param name="Customer">The id of the one customer to show; every customer with open posted invoices when omitted.</param>
    /// <param name="MinimumUtilizationPercent">
    ///     The least share of the credit limit in use, in percent: only customers with a positive
    ///     credit limit whose open amount is at least that share of it are listed, one exactly at it
    ///     included; every customer with open posted invoices when omitted.
    /// </param>
    public sealed record CreditExposureArguments(
        [property: ReportParameter(required: true, hasDefault: true)] DateOnly? AsOf,
        [property: ReportParameter(required: false, hasDefault: false, Entity = AcmeReports.CustomerEntity)] int? Customer,
        [property: ReportParameter(required: false, hasDefault: false)] decimal? MinimumUtilizationPercent);
}
