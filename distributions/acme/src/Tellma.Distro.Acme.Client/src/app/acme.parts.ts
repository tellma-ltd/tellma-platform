// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmEntity, type TmEntityDeclaration } from '@tellma/core';

// The lazy parts of Acme's entity declarations: what the launcher and the
// routes never read before the entity metadata loads, so it loads with the
// metadata, in one chunk of its own, instead of with the app's first frame.

/**
 * The customers' lazy part: the search page's columns, with the credit
 * limit drawn by its own cell, its tiles, its credit filter and its
 * created-by-me switch, and the form's own rules.
 */
export const acmeCustomersPart: TmEntityDeclaration = tmEntity('acme.Customer', {
  // --- The search page: an enum, a cacheable navigation and a decimal drawn by its own cell, which loads with the page ---
  columns: ['Code', 'Name', 'CustomerType', 'Currency', { path: 'CreditLimit', display: () => import('./customers/credit-cell') }, 'IsActive'],
  orderBy: 'Code',
  tile: { image: 'Image', title: 'Name', subtitle: 'Code', badge: 'IsActive' },
  // The Filters popup's credit band (x.credit=none|high) and its created-by-me switch (x.mine=1).
  filters: [
    {
      key: 'credit',
      labelKey: 'Acme_Customer_Credit',
      options: [
        { value: 'none', labelKey: 'Acme_Customer_Credit_None', queryex: 'CreditLimit = 0' },
        { value: 'high', labelKey: 'Acme_Customer_Credit_High', queryex: 'CreditLimit >= 500000' },
      ],
    },
    { key: 'mine', labelKey: 'Acme_Customer_CreatedByMe', queryex: 'CreatedById = me()' },
  ],
  // --- The form's own rules load with the first customer's page, in a chunk of their own ---
  validate: () => import('./customers/customer-rules'),
});

/**
 * The sales invoices' lazy part: the search page's tabs and Close on the
 * details page's toolbar.
 */
export const acmeSalesInvoicesPart: TmEntityDeclaration = tmEntity('acme.SalesInvoice', {
  // The search page's tabs: every invoice, the default, which the URL omits; then the open ones (tab=open).
  tabs: [
    { key: 'all', labelKey: 'Acme_SalesInvoice_TabAll' },
    { key: 'open', labelKey: 'Acme_SalesInvoice_TabOpen', queryex: 'IsClosed = false' },
  ],
  actions: [{ name: 'close', button: true, icon: 'circle-check' }],
});

/** The GL module's centers' patch: Acme's manager among the columns. */
export const acmeCentersPart: TmEntityDeclaration = tmEntity('gl.Center', {
  columns: ['Code', 'Name', 'CenterType', 'Manager', 'IsActive'],
});
