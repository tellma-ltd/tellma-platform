// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TM_LAUNCHER_PROVIDERS, tmEntity, tmFeature, tmPage } from '@tellma/core';

import { AcmeInvoiceSearch } from './invoices/acme-invoice-search';
import { creditExposureReport } from './reports/credit-exposure.report';

/**
 * Acme's own feature, the client side of the server's `acme` feature: the
 * Sales section of the launcher with the customers and the sales invoices;
 * the customers' search page, with its columns, its tiles, its credit
 * filter, its created-by-me switch and its credit limit's own cell, and
 * their details page, which also asks a corporate customer for a credit
 * limit; the sales invoices' search page, with its All and Open tabs, and
 * their details page, with Close on its toolbar; the credit-review page
 * under the GL module's Financials section; the GL module's centers with
 * Acme's manager among their columns and in their layout; the Invoicing
 * settings tab's own body, with the next invoice number; and the launcher's
 * bucket of matching sales invoices; and the credit exposure report, a
 * coded report the server declares, placed in the Sales section.
 */
export const acmeFeature = tmFeature({
  key: 'acme',
  // --- The launcher's Sales section; Financials is the GL module's ---
  sections: [{ id: 'sales', labelKey: 'Acme_Nav_Sales', icon: 'users', order: 20 }],
  // Each launcher entry with synonyms names their key, though it is the default the label
  // key gives: the resource audit finds a key by its spelling in the source.
  entities: [
    tmEntity('acme.Customer', {
      section: 'sales',
      order: 10,
      synonymsKey: 'Acme_Customer_Plural_Synonyms',
      // --- The search page: an enum, a cacheable navigation and a decimal drawn by its own cell, which loads with the page ---
      columns: [
        'Code',
        'Name',
        'CustomerType',
        'Currency',
        { path: 'CreditLimit', display: () => import('./customers/credit-cell') },
        'IsActive',
      ],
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
      // --- The layout and the form's own rules load with the first customer's page, each in a chunk of its own ---
      details: () => import('./customers/customer-details'),
      validate: () => import('./customers/customer-rules'),
    }),
    // The search page's tabs: every invoice, the default, which the URL omits; then the open ones (tab=open).
    tmEntity('acme.SalesInvoice', {
      section: 'sales',
      order: 20,
      tabs: [
        { key: 'all', labelKey: 'Acme_SalesInvoice_TabAll' },
        { key: 'open', labelKey: 'Acme_SalesInvoice_TabOpen', queryex: 'IsClosed = false' },
      ],
      // --- The layout loads with the first invoice's page; Close shows on its toolbar ---
      details: () => import('./invoices/sales-invoice-details'),
      actions: [{ name: 'close', button: true, icon: 'circle-check' }],
    }),
  ],
  pages: [
    tmPage('credit-review', {
      component: () => import('./credit/credit-review-page'),
      titleKey: 'Acme_CreditReview',
      synonymsKey: 'Acme_CreditReview_Synonyms',
      section: 'financials',
    }),
  ],
  // --- The GL module's centers, patched: Acme's manager among the columns, and its own layout, which loads with the page ---
  overrides: [
    tmEntity('gl.Center', {
      columns: ['Code', 'Name', 'CenterType', 'Manager', 'IsActive'],
      details: () => import('./centers/my-center-details'),
    }),
  ],
  // --- The coded reports' launcher placements: the credit exposure report under Sales ---
  reports: [creditExposureReport],
  // --- The Invoicing settings tab's own body, with the next invoice number; it loads with the tab ---
  settingsTabs: [{ category: 'invoicing', component: () => import('./settings/invoicing-tab') }],
  // --- The launcher's sales-invoice bucket: its search loads on the first query that reaches it ---
  providers: [{ provide: TM_LAUNCHER_PROVIDERS, multi: true, useClass: AcmeInvoiceSearch }],
});
