// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';
import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { ACME_TENANTS, type AcmeLanguage, expect, test } from '../support/acme';
import { DASHBOARD_TEXT } from '../support/dashboards';
import { deleteIds, holdUserWrites, queryIds, releaseUserWrites } from '../support/entity';
import { call, clientHeader, queryRows, readNumber } from '../support/reports';
import { launcherField, SHELL_TEXT } from '../support/shell';
import { expectReviewed, openCreditReview } from '../support/support';

// Acme's credit-review page over the real server: Run review runs the credit
// exposure report at the chosen share of the limit, so a customer exactly at
// their limit is listed at 100% and one at four fifths of it only at 75%; a
// row opens its customer; and a user without the report's grant meets the
// refusal in the page's place, and finds no such page in the launcher. The
// flow invoices its customers in the sandbox, whose invoices and exposure no
// other flow reads: in tenant 1, one that counts the customers with open
// invoices would see its own come and go. The customers and invoices are the
// flow's own by language, and the invoices are deleted when the flow ends.

/** The tenant the flow invoices in. */
const TENANT = ACME_TENANTS.sandbox;

/** The two customers each project's flow invoices, by code: the first up to its limit, the second to four fifths of it. */
const CUSTOMERS: Readonly<Record<AcmeLanguage, readonly [string, string]>> = {
  en: ['C-039', 'C-040'],
  ar: ['C-045', 'C-046'],
};

/** The serial numbers of each project's two invoices. */
const SERIALS: Readonly<Record<AcmeLanguage, readonly [number, number]>> = {
  en: [990_001, 990_002],
  ar: [990_003, 990_004],
};

/** The queue's rows. */
const ROWS = '.acme-credit-review__queue .tm-grid__row';

/** A row's numbers: the limit, what is outstanding, the share used and what is left, each isolated left to right. */
const NUMBERS = 'bdi[dir="ltr"]';

/** One of the flow's customers, with its credit limit. */
interface InvoicedCustomer {
  /** The customer's id. */
  readonly id: number;
  /** The credit limit. */
  readonly limit: number;
}

/**
 * The flow's own customers, in the order of {@link CUSTOMERS}.
 *
 * @param page - A page of the app, signed in.
 * @param client - The `Tellma-Client` header.
 * @param lang - The project's language.
 * @returns The customers.
 */
async function customersOf(
  page: Page,
  client: string,
  lang: AcmeLanguage,
): Promise<InvoicedCustomer[]> {
  const customers: InvoicedCustomer[] = [];
  for (const code of CUSTOMERS[lang]) {
    const [row] = await queryRows(
      page,
      client,
      'customers',
      'Id, CreditLimit',
      [`Code = '${code}'`],
      TENANT,
    );
    customers.push({ id: Number(row![0]), limit: Number(row![1]) });
  }
  return customers;
}

/**
 * Deletes the flow's invoices, those a run that never ended left included.
 *
 * @param page - A page of the app, signed in.
 * @param client - The `Tellma-Client` header.
 * @param lang - The project's language.
 */
async function deleteInvoices(page: Page, client: string, lang: AcmeLanguage): Promise<void> {
  const [first, last] = SERIALS[lang];
  const ids = await queryIds(
    page,
    client,
    'sales-invoices',
    `SerialNumber >= ${first} and SerialNumber <= ${last}`,
    TENANT,
  );
  if (ids.length > 0) {
    expect(await deleteIds(page, client, 'sales-invoices', ids, TENANT)).toBe(200);
  }
}

test.describe('the credit review', () => {
  test('lists the customers from the chosen share of their limit, and a row opens its customer', async ({
    page,
    cast,
    lang,
  }) => {
    await signInAs(page, cast.admin);
    await warmUp(page, `/${TENANT}`);
    // The threshold is the user's stored preference, which other flows read.
    await holdUserWrites(page.context(), TENANT);
    const client = await clientHeader(page, TENANT);
    await deleteInvoices(page, client, lang);
    try {
      // --- One customer invoiced up to its limit exactly, one to four fifths of it ---
      const [full, most] = (await customersOf(page, client, lang)) as [
        InvoicedCustomer,
        InvoicedCustomer,
      ];
      expect(Math.min(full.limit, most.limit), 'both customers have a limit').toBeGreaterThan(0);
      const [[center]] = (await queryRows(
        page,
        client,
        'sales-invoice-lines',
        'CenterId',
        [],
        TENANT,
      )) as [[number]];
      const [first, second] = SERIALS[lang];
      const invoice = (serialNumber: number, customer: InvoicedCustomer, amount: number) => ({
        serialNumber,
        postingDate: '2001-01-01',
        customerId: customer.id,
        lines: [{ centerId: center, amount: amount.toFixed(4) }],
      });
      const saved = await call(
        page,
        client,
        'sales-invoices/save',
        { entities: [invoice(first, full, full.limit), invoice(second, most, most.limit * 0.8)] },
        TENANT,
      );
      expect(saved.status, saved.text.slice(0, 600)).toBe(200);
      const ids = await queryIds(
        page,
        client,
        'sales-invoices',
        `SerialNumber >= ${first} and SerialNumber <= ${second}`,
        TENANT,
      );
      const posted = await call(
        page,
        client,
        'sales-invoices/post',
        { ids, returnEntities: false },
        TENANT,
      );
      expect(posted.status, posted.text.slice(0, 600)).toBe(200);

      // --- At 100%: the one exactly at its limit, with nothing left of it ---
      const run = await openCreditReview(page, lang, TENANT);
      await page.getByRole('radio', { name: /^(100|١٠٠)/u }).click();
      await run.click();
      await expectReviewed(page);
      const row = (customer: InvoicedCustomer) =>
        page.locator(ROWS, {
          has: page.locator(`a[href="/${TENANT}/customers/${customer.id}"]`),
        });
      await expect(row(full)).toHaveCount(1);
      await expect(row(most)).toHaveCount(0);
      const numbers = (await row(full).locator(NUMBERS).allTextContents()).map((text) =>
        readNumber(text.replace(/[%٪]/gu, '')),
      );
      expect(numbers).toEqual([full.limit, full.limit, 100, 0]);

      // --- At 75%: both, least left of the limit first ---
      await page.getByRole('radio', { name: /^(75|٧٥)/u }).click();
      await run.click();
      await expect(row(most)).toHaveCount(1);
      await expect(row(full)).toHaveCount(1);
      const share = (await row(most).locator(NUMBERS).allTextContents())[2]!;
      expect(readNumber(share.replace(/[%٪]/gu, ''))).toBe(80);

      // --- The row opens its customer ---
      await row(full).locator(NUMBERS).first().click();
      await expect(page).toHaveURL(new RegExp(`/${TENANT}/customers/${full.id}$`));
    } finally {
      await deleteInvoices(page, client, lang);
      await releaseUserWrites(page);
    }
  });

  test("a user without the report's grant meets the refusal, and the launcher lists no such page", async ({
    page,
    cast,
    lang,
  }) => {
    await signInAs(page, cast.auditor);
    await page.goto('/1/credit-review');
    await expect(page.locator('main')).toContainText(DASHBOARD_TEXT[lang].forbidden);
    await expect(page.getByRole('radiogroup')).toHaveCount(0);

    // --- The launcher, by the page's own synonym ---
    await page.keyboard.press('ControlOrMeta+K');
    await expect(launcherField(page)).toBeFocused();
    await launcherField(page).fill(SHELL_TEXT[lang].creditSynonym);
    await expect(page.locator('[role="option"][href="/1/customers"]')).toHaveCount(0);
    await expect(page.locator('[role="option"][href="/1/credit-review"]')).toHaveCount(0);
  });
});
