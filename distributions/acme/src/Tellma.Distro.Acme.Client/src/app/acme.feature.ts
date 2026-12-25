// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TM_LAUNCHER_PROVIDERS, tmEntity, tmFeature, tmPage, tmWithStrings } from '@tellma/core';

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
 * under the GL module's Financials section, for whoever may read the credit
 * exposure report it lists; the GL module's centers with
 * Acme's manager among their columns and in their layout; the Invoicing
 * settings tab's own body, with the next invoice number; and the launcher's
 * bucket of matching sales invoices; and the credit exposure report, a
 * coded report the server declares, placed in the Sales section. What no
 * first frame reads (the search pages' columns, tiles, filters and tabs,
 * the actions and the form's rules) is each entity's lazy part, in
 * acme.parts.ts, which loads with the entity metadata.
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
      // --- The layout loads with the first customer's page, in a chunk of its own, and the reports' strings with it, which its sales card shows ---
      details: () => tmWithStrings(() => import('./customers/customer-details'), 'reports'),
      // --- The search page's columns, tiles and filters, and the form's own rules, load with the entity metadata ---
      lazy: () => import('./acme.parts').then((parts) => parts.acmeCustomersPart),
    }),
    tmEntity('acme.SalesInvoice', {
      section: 'sales',
      order: 20,
      // --- The layout loads with the first invoice's page ---
      details: () => import('./invoices/sales-invoice-details'),
      // --- The search page's tabs and the Close action load with the entity metadata ---
      lazy: () => import('./acme.parts').then((parts) => parts.acmeSalesInvoicesPart),
    }),
  ],
  pages: [
    tmPage('credit-review', {
      component: () => import('./credit/credit-review-page'),
      titleKey: 'Acme_CreditReview',
      synonymsKey: 'Acme_CreditReview_Synonyms',
      section: 'financials',
      // --- The queue is the credit exposure report's rows, so the page needs the report's own grant ---
      securable: ['acme.CreditExposureReport', 'Read'],
    }),
  ],
  // --- The GL module's centers, patched: its own layout, which loads with the page, and Acme's manager among the columns ---
  overrides: [
    tmEntity('gl.Center', {
      details: () => import('./centers/my-center-details'),
      lazy: () => import('./acme.parts').then((parts) => parts.acmeCentersPart),
    }),
  ],
  // --- The coded reports' launcher placements: the credit exposure report under Sales ---
  reports: [creditExposureReport],
  // --- The Invoicing settings tab's own body, with the next invoice number; it loads with the tab ---
  settingsTabs: [{ category: 'invoicing', component: () => import('./settings/invoicing-tab') }],
  // --- The launcher's sales-invoice bucket: its search loads on the first query that reaches it ---
  providers: [{ provide: TM_LAUNCHER_PROVIDERS, multi: true, useClass: AcmeInvoiceSearch }],
});
