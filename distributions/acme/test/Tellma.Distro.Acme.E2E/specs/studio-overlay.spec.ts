// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';

// The studio's preview over the real server (spec 0034 §12.7): with
// Auto-preview on, a query edit runs the preview once the typing pauses,
// while a presentation edit (a column's label) re-renders the held result
// with no request at all; with it off, a query edit leaves the strip that
// says the preview is out of date.

/**
 * Adds a field of the studio's fields column to the columns, through its
 * "Add to" menu.
 *
 * @param page - The studio's page.
 * @param path - The field's path, such as `CreditLimit`.
 */
async function addColumn(page: Page, path: string): Promise<void> {
  await page
    .locator(`tm-path-picker li[role="treeitem"][data-key="${path}"] > .tm-tree__row`)
    .dblclick();
  await page.getByRole('menuitem', { name: 'Columns', exact: true }).click();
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
    await page.goto('/1/reports/new?root=acme.Customer');
    await expect(page.locator('tm-studio-checks')).toBeAttached();

    // --- With Auto-preview on, a query edit runs the preview once the typing pauses ---
    await page.locator('tm-switch.tm-studio-preview__auto').click();
    await addColumn(page, 'Name');
    await addColumn(page, 'CreditLimit');
    await expect.poll(() => runs.length).toBe(1);
    await expect(headers(page)).toHaveCount(2);

    // --- A label is laid over the held result: no request ---
    await page
      .locator('tm-studio-terms[data-list="columns"] .tm-studio-terms__open')
      .nth(1)
      .click();
    await page.locator('tm-studio-item-editor input[tminput]').first().fill('Credit');
    await expect(headers(page).nth(1)).toHaveText('Credit');
    // Twice the auto-preview's pause passes with no run.
    await page.waitForTimeout(1_200);
    expect(runs).toHaveLength(1);

    // --- With it off, a query edit leaves the preview out of date ---
    await page.locator('tm-switch.tm-studio-preview__auto').click();
    await addColumn(page, 'Code');
    await expect(page.locator('.tm-studio-preview__stale')).toHaveText('Preview is out of date');
    expect(runs).toHaveLength(1);
  });
});
