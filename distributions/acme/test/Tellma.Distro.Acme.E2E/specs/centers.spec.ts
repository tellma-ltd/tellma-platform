// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, blockServiceWorkerOffChromium, expect, test } from '../support/acme';
import { field, firstRow, landed, openTenant } from '../support/details';

// The GL pack's Centers page over the sample centers (spec 0032 §6): Acme
// composes the pack's feature, so /1/centers opens as a tree of the sample
// group's root, which expands into its business units. Acme's override
// (spec 0032 §13) adds the manager to the pack's columns and opens a center
// in a layout of Acme's own, the pack's center fields with the manager.
// Firefox and WebKit run both flows too, in English.

/** The manager's label, by language, as Acme's server labels it. */
const MANAGER: Readonly<Record<AcmeLanguage, string>> = { en: 'Manager', ar: 'المدير' };

test.describe('centers', () => {
  // Chromium warms the app up and keeps the worker; Firefox and WebKit boot it cold without one.
  blockServiceWorkerOffChromium();

  test('opens as a tree of the sample centers, which expands into the children @cross-engine', async ({
    page,
    cast,
  }) => {
    await signInAs(page, cast.user);
    await page.goto('/1/centers');

    // --- The browse tree: the group alone at the root, collapsed ---
    const grid = page.locator('tm-search-host').getByRole('treegrid');
    await expect(grid).toBeVisible();
    const root = grid.locator('[role="row"][aria-level="1"]');
    await expect(root).toHaveCount(1);
    await expect(root).toContainText('ACME');
    await expect(root).toHaveAttribute('aria-expanded', 'false');

    // --- Expanding the root reads its children: Retail and Wholesale among them ---
    await root.locator('[data-tm-expander]').click();
    await expect(root).toHaveAttribute('aria-expanded', 'true');
    const children = grid.locator('[role="row"][aria-level="2"]');
    await expect(children.filter({ hasText: 'BU-RTL' })).toHaveCount(1);
    await expect(children.filter({ hasText: 'BU-WHL' })).toHaveCount(1);
  });

  test("Acme's override adds the manager to the columns and opens a center in Acme's own layout @cross-engine", async ({
    page,
    cast,
    lang,
  }) => {
    const client = await openTenant(page, cast.user);
    await page.goto('/1/centers');
    const grid = page.locator('tm-search-host').getByRole('treegrid');
    await expect(
      grid.getByRole('columnheader', { name: new RegExp(`^${MANAGER[lang]}`, 'u') }),
    ).toHaveCount(1);

    // --- The group's own page: the pack's fields, then the manager ---
    const [id] = await firstRow(page, client, 'centers', 'Id', "Code = 'ACME'");
    await page.goto(`/1/centers/${String(id)}`);
    await landed(page);
    for (const path of ['Name', 'Code', 'ManagerId']) {
      await expect(field(page, path).first()).toBeVisible();
    }
  });
});
