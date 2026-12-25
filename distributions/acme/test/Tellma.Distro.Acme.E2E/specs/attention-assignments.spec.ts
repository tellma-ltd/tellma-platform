// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { BrowserContext, Page } from '@playwright/test';
import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { type AcmeText, expect, test } from '../support/acme';
import {
  ASSIGNMENT_CASTS,
  ATTENTION_SHORTCUTS,
  ATTENTION_TEXT,
  ATTENTION_WIDTHS,
  attentionButton,
  attentionCounter,
  attentionPanel,
  attentionStored,
  countPattern,
  toasts,
} from '../support/attention';
import { callWeb, installTabControls, myUserId, openTab, setTabFocused } from '../support/tabs';

// The assignments across people and tabs (spec 0028 §5, §7, §8, §12) on the
// real server: Sara assigns an invoice to Farah, whose tray turns accent in
// each of her three tabs while one toast shows, in the tab she is in; Farah
// returns it, and Sara's toast and tray say "Returned by Farah Nasser", her
// tray opened by its shortcut on the invoice's row, a link to the invoice's
// details page and the list's one tab stop (spec 0028 §6.3); posting completes
// it, and both home lists drop it. The hand-offs are the
// invoices' own assign and post actions, called through each party's
// session as the invoice pages would call them, so the flow pins the
// attention surfaces rather than a page that hands an invoice on. Every
// width runs the whole flow, one after another in one worker, with the same
// two approvers and invoice; each run starts by posting the invoice, which
// completes whatever a failed earlier run left open. The launcher finds the
// Assignments page by search.

/** Farah's tabs: the one she is in, and two beside it. */
const FARAH_TABS = 3;

/** How long a hand-off may take to reach the other party's tabs: the hub event, the leader's read and the copy's broadcast. */
const ARRIVAL_MS = 20_000;

/** The comments each hand-off carries. */
const COMMENTS = { assign: 'Please check the totals', back: 'The totals are right' } as const;

/**
 * Reads an invoice's id by its serial number through a tenant's API.
 *
 * @param context - A signed-in context.
 * @param serial - The invoice's serial number.
 * @returns The id.
 */
async function invoiceId(context: BrowserContext, serial: number): Promise<number> {
  const response = await callWeb(context, 'sales-invoices/query', {
    select: 'Id',
    filters: [`SerialNumber = ${serial}`],
    take: 1,
  });
  const body = (await response.json()) as { readonly rows?: { readonly rows: [number][] } };
  const row = body.rows?.rows[0];
  expect(row, `invoice ${serial} exists`).toBeDefined();
  return row![0];
}

/**
 * Hands invoices to a user through the invoices' assign action, as the caller.
 *
 * @param context - The caller's signed-in context.
 * @param id - The invoice.
 * @param assigneeId - The user it is handed to.
 * @param comment - The hand-off's comment.
 */
async function assign(
  context: BrowserContext,
  id: number,
  assigneeId: number,
  comment: string,
): Promise<void> {
  await callWeb(context, 'sales-invoices/assign', {
    ids: [id],
    returnEntities: false,
    arguments: { assigneeId, comment },
  });
}

/**
 * Posts an invoice through its post action, which completes its open assignments.
 *
 * @param context - The caller's signed-in context.
 * @param id - The invoice.
 */
async function post(context: BrowserContext, id: number): Promise<void> {
  await callWeb(context, 'sales-invoices/post', { ids: [id], returnEntities: false });
}

/**
 * A home list's rows of an invoice, by the serial number in their titles.
 *
 * @param page - A page on the tenant home.
 * @param text - The project's texts.
 * @param list - The list: the user's assignments, or those the user handed on.
 * @param serial - The invoice's serial number.
 * @returns The rows.
 */
function homeRows(page: Page, text: AcmeText, list: 'toMe' | 'byMe', serial: number) {
  return page
    .getByRole('region', { name: text.yourWork })
    .getByRole('region', { name: text[list] })
    .locator('[data-tm-row]')
    .filter({
      has: page.locator('.tm-attention-row__title', { hasText: new RegExp(`\\b${serial}\\b`) }),
    });
}

test.describe('assignments across people and tabs', () => {
  // The widths run in order in one worker: they share the two approvers and the invoice.
  test.describe.configure({ mode: 'default' });

  for (const width of ATTENTION_WIDTHS) {
    test(`at ${width} px, Sara assigns an invoice to Farah, Farah returns it, and posting completes it`, async ({
      page,
      newContext,
      text,
      lang,
    }) => {
      // Two sign-ins, four tabs and three hand-offs, each waiting on the hub and a leader's read.
      test.setTimeout(180_000);
      const cast = ASSIGNMENT_CASTS[lang];
      const words = ATTENTION_TEXT[lang];
      const serial = new RegExp(`\\b${cast.invoice}\\b`);

      // --- Sara, on the tenant home, the tab she is in ---
      const sara = page.context();
      await installTabControls(sara);
      await page.setViewportSize({ width, height: 900 });
      await signInAs(page, cast.assigner);

      // --- Farah, in a context of her own ---
      const farah = await newContext();
      await installTabControls(farah);
      const signIn = await farah.newPage();
      await signInAs(signIn, cast.assignee);
      await signIn.close();

      // --- The parties and the invoice, and a clean start: posting completes what an earlier run left ---
      const [saraId, farahId, id] = await Promise.all([
        myUserId(sara),
        myUserId(farah),
        invoiceId(sara, cast.invoice),
      ]);
      await post(sara, id);

      await warmUp(page, '/1');
      await attentionStored(page);
      const tabs: Page[] = [];
      for (let index = 0; index < FARAH_TABS; index++) {
        const { page: tab } = await openTab(farah, '/1');
        await tab.setViewportSize({ width, height: 900 });
        await attentionStored(tab);
        tabs.push(tab);
      }
      // Farah is in her first tab; the other two sit beside it, visible and unfocused.
      await setTabFocused(tabs[1]!, false);
      await setTabFocused(tabs[2]!, false);
      for (const tab of tabs) {
        await expect(attentionCounter(tab, 'tray')).not.toHaveAttribute('data-tone', 'accent');
        await expect(homeRows(tab, text, 'byMe', cast.invoice)).toHaveCount(0);
      }

      // --- Sara assigns: Farah's tray turns accent in every tab, and the tab she is in toasts ---
      await assign(sara, id, farahId, COMMENTS.assign);
      for (const tab of tabs) {
        const counter = attentionCounter(tab, 'tray');
        await expect(counter).toHaveAttribute('data-tone', 'accent', { timeout: ARRIVAL_MS });
        await expect(counter).toHaveText(countPattern(1));
        // The name: the tray's label, then its open and new counts after the separator.
        await expect(attentionButton(tab, 'tray')).toHaveAccessibleName(
          new RegExp(`^${words.tray}\\P{L}`, 'u'),
        );
      }
      const arrival = toasts(tabs[0]!).filter({ hasText: serial });
      await expect(arrival).toHaveCount(1);
      await expect(arrival).toHaveAttribute('data-tone', 'accent');
      await expect(arrival).toContainText(COMMENTS.assign);
      // The tabs beside it have the same copy, and toast nothing.
      await expect(toasts(tabs[1]!)).toHaveCount(0);
      await expect(toasts(tabs[2]!)).toHaveCount(0);
      // Farah's home lists the invoice among her assignments, and Sara's among those she handed on.
      await expect(homeRows(tabs[0]!, text, 'toMe', cast.invoice)).toHaveCount(1);
      await expect(homeRows(page, text, 'byMe', cast.invoice)).toHaveCount(1, {
        timeout: ARRIVAL_MS,
      });

      // --- Farah returns it: Sara's toast and tray say so ---
      await assign(farah, id, saraId, COMMENTS.back);
      const returned = toasts(page).filter({ hasText: serial });
      await expect(returned).toHaveCount(1, { timeout: ARRIVAL_MS });
      await expect(returned).toContainText(COMMENTS.back);
      await expect(attentionCounter(page, 'tray')).toHaveAttribute('data-tone', 'accent');
      await page.keyboard.press(ATTENTION_SHORTCUTS.tray);
      const tray = attentionPanel(page, 'tray');
      const row = tray
        .locator('[data-tm-row]')
        .filter({ has: page.locator('.tm-attention-row__title', { hasText: serial }) });
      await expect(tray.locator('[data-tm-row]')).toHaveCount(1);
      await expect(row).toHaveCount(1);
      await expect(row.locator('.tm-attention-row__line')).toHaveText(
        `${words.returnedByFarah}${COMMENTS.back}`,
        { useInnerText: true },
      );
      // The row links to the invoice's details page, and the list is one tab stop: opening
      // focuses the row, the list keys keep it, Tab leaves and Shift+Tab returns.
      const link = row.locator('[data-tm-row-control]').first();
      await expect(link).toHaveAttribute('href', new RegExp(`/sales-invoices/${id}$`));
      await expect(link).not.toHaveAttribute('aria-disabled');
      await expect(link).toBeFocused();
      await page.keyboard.press('End');
      await expect(link).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(link).not.toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(link).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(tray).toHaveCount(0);
      // The home lists swap sides: Sara's assignments hold it, and Farah's handed-on list.
      await expect(homeRows(page, text, 'toMe', cast.invoice)).toHaveCount(1);
      await expect(homeRows(page, text, 'byMe', cast.invoice)).toHaveCount(0);
      await expect(homeRows(tabs[0]!, text, 'byMe', cast.invoice)).toHaveCount(1, {
        timeout: ARRIVAL_MS,
      });
      await expect(homeRows(tabs[0]!, text, 'toMe', cast.invoice)).toHaveCount(0);

      // --- Posting completes it: both home lists drop it, and neither tray counts it ---
      await post(sara, id);
      await expect(homeRows(page, text, 'toMe', cast.invoice)).toHaveCount(0, {
        timeout: ARRIVAL_MS,
      });
      await expect(homeRows(tabs[0]!, text, 'byMe', cast.invoice)).toHaveCount(0, {
        timeout: ARRIVAL_MS,
      });
      await expect(attentionCounter(page, 'tray')).not.toHaveAttribute('data-tone', 'accent');
      for (const tab of tabs) {
        await expect(attentionCounter(tab, 'tray')).not.toHaveAttribute('data-tone', 'accent');
      }
    });
  }

  test('the launcher finds the Assignments page by search, which opens on its tabs', async ({
    page,
    lang,
  }) => {
    const cast = ASSIGNMENT_CASTS[lang];
    await signInAs(page, cast.assigner);
    // Warm first: while the service worker installs, the page's chunk may wait longer than the test does.
    await warmUp(page, '/1');
    await expect(attentionButton(page, 'tray')).toBeVisible();

    // In Arabic too, the English label's start finds the page.
    await page.keyboard.press('ControlOrMeta+K');
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.getByRole('banner').getByRole('combobox').fill('assign');
    const option = page.getByRole('listbox').locator('[role="option"][href="/1/assignments"]');
    await expect(option).toHaveCount(1);
    await option.click();
    await expect(page).toHaveURL(/\/1\/assignments(?:\?|$)/);
    // To me, by me and all: the page's three tabs, the first group of choices in its header.
    await expect(
      page.getByRole('main').getByRole('radiogroup').first().getByRole('radio'),
    ).toHaveCount(3);
  });
});
