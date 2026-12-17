// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type AcmeLanguage, blockServiceWorkerOffChromium, expect, test } from '../support/acme';
import { openTenant } from '../support/details';

// The access page against the real server (spec 0032 §4.9, §14): the
// administrator opens By permission on Acme's sales invoices' Save, whose
// holders the sample roles grant, then follows a holder's name to By user,
// which the URL carries. Both projects run it, each with an administrator
// whose account reads its language, and Firefox and WebKit run it in English.

/** The access page's tab labels, by language. */
const TABS: Readonly<Record<AcmeLanguage, { readonly byUser: string }>> = {
  en: { byUser: 'By user' },
  ar: { byUser: 'حسب المستخدم' },
};

test.describe('access', () => {
  // Chromium warms the app up and keeps the worker; Firefox and WebKit boot it cold without one.
  blockServiceWorkerOffChromium();

  test("lists who may save sales invoices, then shows a holder's access by user @cross-engine", async ({
    page,
    cast,
    lang,
  }) => {
    await openTenant(page, cast.admin);
    await page.goto('/1/access?resource=acme.SalesInvoice&action=Save');

    // --- By permission: the pair from the URL, and its holders ---
    const holders = page.locator('a.tm-access-page-body__name');
    await expect(holders.first()).toBeVisible();
    const name = (await holders.first().textContent())!.trim();

    // --- A holder's name opens By user on them, in the URL too ---
    await holders.first().click();
    await expect(page).toHaveURL(/[?&]tab=user&user=\d+/u);
    await expect(page.getByRole('tab', { name: TABS[lang].byUser, exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.locator('tm-entity-field input').first()).toHaveValue(name);
  });
});
