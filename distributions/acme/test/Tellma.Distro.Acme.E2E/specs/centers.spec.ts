// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';

// The GL pack's Centers page over the sample centers (spec 0032 §6): Acme
// composes the pack's feature, so /1/centers opens as a tree of the sample
// group's root, which expands into its business units.

test.describe('centers', () => {
  test('opens as a tree of the sample centers, which expands into the children', async ({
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
});
