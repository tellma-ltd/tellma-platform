// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmInlineReport } from '@tellma/core';

/**
 * A customer's sales by month, the customer card's report: a summary over
 * the sales invoice lines of one customer's invoices, the twelve latest
 * months first. The document ships with the app, so the card needs no
 * stored report, grant or share: the server checks it on every run, and it
 * shows to exactly the readers of the invoice lines. The layout binds
 * `Customer` to the record it shows.
 */
export const customerSales = tmInlineReport('acme.customer-sales', {
  root: 'acme.SalesInvoiceLine',
  kind: 'Summary',
  titleKey: 'Acme_Customer_SalesByMonth',
  document: {
    formatVersion: 1,
    filter: 'Invoice.CustomerId = @Customer',
    parameters: [{ key: 'Customer', type: 'Numeric', entity: 'acme.Customer' }],
    summary: {
      columns: [{ expr: 'startOfMonth(Invoice.PostingDate)' }, { expr: 'sum(Amount)', labelKey: 'Acme_Report_Sales' }],
      orderBy: [{ term: 0, desc: true }],
      top: 12,
    },
  },
});
