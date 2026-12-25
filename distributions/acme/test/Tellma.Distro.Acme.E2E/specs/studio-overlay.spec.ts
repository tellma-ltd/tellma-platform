// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import { openStudio } from '../support/reports';

// The studio's preview over the real server (spec 0034 §12.7, §12.8): with
// Auto-preview on, as it starts, a query edit runs the preview once the
// typing pauses, while a presentation edit (a column's label) re-renders the
// held result with no request; with it off, a query edit leaves the strip
// that says the preview is out of date. That no request follows a label
// over time is the unit tests' to show, on fake timers.

/**
 * Adds a field of the studio's fields column to the columns, through its
 * "Add to" menu, and waits for the column to land in the list. A field with
 * fields under it, such as a name of several languages, is added by Enter,
 * since a double-click opens it; any other by a double-click.
 *
 * @param page - The studio's page.
 * @param path - The field's path, such as `CreditLimit`.
 */
async function addColumn(page: Page, path: string): Promise<void> {
  const items = page.locator('tm-studio-terms[data-list="columns"] .tm-studio-terms__open');
  const before = await items.count();
  const node = page.locator(`tm-path-picker li[role="treeitem"][data-key="${path}"]`);
  await expect(node).toBeVisible();
  if ((await node.getAttribute('aria-expanded')) === null) {
    await node.locator('> .tm-tree__row').dblclick();
  } else {
    await node.locator('> .tm-tree__row').click();
    await page.keyboard.press('Enter');
  }
  await page.getByRole('menuitem', { name: 'Columns', exact: true }).click();
  await expect(items).toHaveCount(before + 1);
}

/**
 * The studio's preview: its column headers.
 *
 * @param page - The studio's page.
 * @returns The headers.
 */
function headers(page: Page): Locator {
  return page.locator('tm-studio-preview [role="columnheader"]');
}

test.describe('studio overlay', () => {
  // The studio's chunks load on the first visit, which the worker's install would hold.
  blockServiceWorker();

  test('a label edit re-renders the preview with no request; a query edit runs it, or says it is out of date', async ({
    page,
    cast,
    lang,
  }) => {
    test.skip(lang !== 'en', 'The studio’s labels are matched in English.');
    await signInAs(page, cast.admin);

    // --- Every run of the preview the page sends ---
    const runs: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes('/reports/run')) {
        runs.push(request.postData() ?? '');
      }
    });
    await openStudio(page, 'acme.Customer');
    await expect(page.locator('tm-studio-checks'), "the checks' code loads").toBeAttached();

    // --- Auto-preview is on: once the typing pauses, the preview runs the two columns ---
    await expect(page.locator('tm-switch.tm-studio-preview__auto [role="switch"]')).toBeChecked();
    await addColumn(page, 'Name');
    await addColumn(page, 'CreditLimit');
    // A pause between the two adds may run the first column alone; the second's run is the last.
    await expect(headers(page)).toHaveCount(2);
    // The name is one column, in the reader's language, not one of its languages' own.
    await expect(headers(page).first()).toHaveText('Name');
    await expect(page.locator('.tm-studio-preview__stale')).toHaveCount(0);
    const ran = runs.length;
    expect(ran).toBeGreaterThan(0);

    // --- A label is laid over the held result at once, which no run could be ---
    await page
      .locator('tm-studio-terms[data-list="columns"] .tm-studio-terms__open')
      .nth(1)
      .click();
    await page.locator('tm-studio-item-editor input[tminput]').first().fill('Credit');
    await expect(headers(page).nth(1)).toHaveText('Credit');
    expect(runs).toHaveLength(ran);

    // --- With it off, a query edit leaves the preview out of date, and sends nothing ---
    await page.locator('tm-switch.tm-studio-preview__auto').click();
    await expect(
      page.locator('tm-switch.tm-studio-preview__auto [role="switch"]'),
    ).not.toBeChecked();
    await addColumn(page, 'Code');
    await expect(page.locator('.tm-studio-preview__stale')).toHaveText('Preview is out of date');
    await expect(headers(page)).toHaveCount(2);
    expect(runs).toHaveLength(ran);
  });
});
