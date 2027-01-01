// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, blockServiceWorker, expect, test } from '../support/acme';
import { deleteIds, openReadingClient, queryIds } from '../support/entity';

// The entity picker's round trips through its modal pages (spec 0029 §14,
// spec 0031 §15), on the Parent field of the Retail center in edit mode:
// New… opens the centers' details page in a modal, whose Save creates the
// center and hands it to the field; the outer edit is then cancelled, and
// the flow deletes the center it created, so the sample centers stay as
// they were. The new center sits under the group, so the tree keeps its one
// root. Advanced search opens the centers' search page in its picker mode
// (spec 0030 §17) over the field's text; activating a row closes the modal
// with that center, which the field takes; that edit is cancelled too.

/** The Wholesale business unit's name in each language, as the field shows it. */
const WHOLESALE: Readonly<Record<AcmeLanguage, string>> = { en: 'Wholesale', ar: 'الجملة' };

test.describe('entity picker', () => {
  // The edit side's and the modal pages' chunks load here, which the worker's install would hold.
  blockServiceWorker();

  test('New… creates a center in its modal page, and the field takes it', async ({
    page,
    cast,
    text,
  }) => {
    await signInAs(page, cast.admin);
    const client = await openReadingClient(page, '/1');
    const [retail] = await queryIds(page, client, 'centers', "Code = 'BU-RTL'");
    // A code and a name no other run takes.
    const stamp =
      `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
    const code = `E2E-${stamp}`;
    const name = `E2E center ${stamp}`;
    try {
      await page.goto(`/1/centers/${retail}`);
      await page.getByRole('button', { name: text.edit, exact: true }).click();
      const field = page.locator('[data-tm-field="ParentId"] input[role="combobox"]');
      await field.click();
      // The footer's rows: Advanced search…, New…, then Edit… while the field names a center.
      await page.locator('.tm-entity-picker__action').nth(1).click();

      // --- The modal's details page: a name, a code, the first type (Abstract), and the group as parent ---
      const modal = page
        .getByRole('dialog')
        .filter({ has: page.locator('tm-details-picker-page') });
      await expect(modal.locator('[data-tm-field="Code"] input')).toBeVisible();
      await modal.locator('[data-tm-field="Name"] input').fill(name);
      await modal.locator('[data-tm-field="Code"] input').fill(code);
      await modal.locator('[data-tm-field="CenterType"] [role="combobox"]').click();
      await page.getByRole('option').first().click();
      await expect(page.getByRole('listbox')).toBeHidden();
      const parent = modal.locator('[data-tm-field="ParentId"] input[role="combobox"]');
      await parent.fill('ACME');
      await page.getByRole('option').filter({ hasText: 'ACME' }).first().click();
      await expect(parent).not.toHaveValue('ACME');

      // --- Save creates it; the modal closes and the field shows it ---
      const saved = page.waitForResponse((response) =>
        new URL(response.url()).pathname.endsWith('/centers/save'),
      );
      await modal.getByRole('button', { name: text.save, exact: true }).click();
      expect((await saved).status()).toBe(200);
      await expect(modal).toBeHidden();
      await expect(field).toHaveValue(name);
      await expect(field).toBeFocused();

      // --- The outer edit is cancelled, its change discarded: the Retail center keeps its parent ---
      await page.getByRole('button', { name: text.cancel, exact: true }).click();
      await page
        .getByRole('alertdialog')
        .getByRole('button', { name: text.discard, exact: true })
        .click();
      await expect(page.getByRole('button', { name: text.edit, exact: true })).toBeVisible();
    } finally {
      const created = await queryIds(page, client, 'centers', `Code = '${code}'`);
      if (created.length > 0) {
        expect(await deleteIds(page, client, 'centers', created)).toBe(200);
      }
    }
  });

  test('Advanced search picks a center from the search page in its modal, and the field takes it', async ({
    page,
    cast,
    lang,
    text,
  }) => {
    await signInAs(page, cast.admin);
    const client = await openReadingClient(page, '/1');
    const [retail] = await queryIds(page, client, 'centers', "Code = 'BU-RTL'");
    await page.goto(`/1/centers/${retail}`);
    await page.getByRole('button', { name: text.edit, exact: true }).click();
    const field = page.locator('[data-tm-field="ParentId"] input[role="combobox"]');
    await field.fill('BU-WHL');
    // The footer's first row: Advanced search…
    await page.locator('.tm-entity-picker__action').first().click();

    // --- The modal's search page, over the field's text: Wholesale's row picks it ---
    const modal = page.getByRole('dialog').filter({ has: page.locator('tm-search-picker-page') });
    const row = modal
      .locator('[role="row"]')
      .filter({ has: page.getByRole('gridcell', { name: 'BU-WHL', exact: true }) });
    await expect(row).toBeVisible({ timeout: 15_000 });
    await row.getByRole('gridcell', { name: 'BU-WHL', exact: true }).click();
    await expect(modal).toBeHidden();
    await expect(field).toHaveValue(WHOLESALE[lang]);
    await expect(field).toBeFocused();

    // --- The edit is cancelled, its change discarded: the Retail center keeps its parent ---
    await page.getByRole('button', { name: text.cancel, exact: true }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: text.discard, exact: true })
      .click();
    await expect(page.getByRole('button', { name: text.edit, exact: true })).toBeVisible();
  });
});
