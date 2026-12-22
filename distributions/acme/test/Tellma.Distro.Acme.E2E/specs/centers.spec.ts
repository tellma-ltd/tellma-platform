// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, blockServiceWorkerOffChromium, expect, test } from '../support/acme';
import { field, firstRow, landed, openTenant } from '../support/details';
import { queryIds, settleSearch } from '../support/entity';
import { call } from '../support/reports';

// The GL pack's Centers page over the sample centers (spec 0032 §6): Acme
// composes the pack's feature, so /1/centers opens as a tree of the sample
// group's root, which expands into its business units. Acme's override
// (spec 0032 §13) adds the manager to the pack's columns and opens a center
// in a layout of Acme's own, the pack's center fields with the manager.
// Firefox and WebKit run both flows too, in English. A grouping center
// deactivated while its children stay active still shows in the tree, muted
// and named as inactive, with its children under it (spec 0030 §16.2): the
// flow makes a grouping center of its own under the group, so the sample
// centers stay as they were, and deletes it with its child at the end.

/** The manager's label, by language, as Acme's server labels it. */
const MANAGER: Readonly<Record<AcmeLanguage, string>> = { en: 'Manager', ar: 'المدير' };

/** The words a browse tree's inactive row carries for assistive technology, by language. */
const INACTIVE: Readonly<Record<AcmeLanguage, string>> = { en: '(inactive)', ar: '(غير نشط)' };

test.describe('centers', () => {
  // Chromium warms the app up and keeps the worker; Firefox and WebKit boot it cold without one.
  blockServiceWorkerOffChromium();

  test('opens as a tree of the sample centers, which expands into the children @cross-engine', async ({
    page,
    cast,
  }) => {
    await signInAs(page, cast.user);
    // A cold load: the route's chunks can wait for the service worker's install, a while on a busy machine.
    await settleSearch(page, 'centers', () => page.goto('/1/centers'));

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
    await settleSearch(page, 'centers', () => page.goto('/1/centers'));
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

  test('a deactivated grouping center still shows, muted and named as inactive, with its active children under it', async ({
    page,
    cast,
    lang,
  }) => {
    const client = await openTenant(page, cast.admin);
    const [group] = await firstRow(page, client, 'centers', 'Id', "Code = 'ACME'");
    // Codes no other run takes.
    const stamp =
      `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
    const codes = { parent: `E2E-G-${stamp}`, child: `E2E-C-${stamp}` };
    try {
      // --- A grouping center under the group with one operating center under it; the grouping one deactivated ---
      const save = async (code: string, type: string, parentId: unknown): Promise<number> => {
        const entity = { Code: code, Name1: `E2E ${code}`, CenterType: type, ParentId: parentId };
        const answer = await call(page, client, 'centers/save', {
          entities: [entity],
          returnEntities: false,
        });
        expect(answer.status, answer.text).toBe(200);
        const [id] = await queryIds(page, client, 'centers', `Code = '${code}'`);
        return id!;
      };
      const parent = await save(codes.parent, 'Abstract', group);
      await save(codes.child, 'Operation', parent);
      const deactivated = await call(page, client, 'centers/deactivate', {
        ids: [parent],
        returnEntities: false,
      });
      expect(deactivated.status, deactivated.text).toBe(200);

      // --- The tree: the group expanded shows the inactive center muted, named as inactive ---
      await page.goto('/1/centers');
      const grid = page.locator('tm-search-host').getByRole('treegrid');
      const root = grid.locator('[role="row"][aria-level="1"]');
      await root.locator('[data-tm-expander]').click();
      const inactive = grid
        .locator('[role="row"][aria-level="2"]')
        .filter({ hasText: codes.parent });
      await expect(inactive).toHaveClass(/tm-grid__row--muted/u);
      await expect(inactive).toContainText(INACTIVE[lang]);
      await expect(page.locator('[data-tm-tree-legend]')).toBeVisible();

      // --- Expanding it shows its active child, which is not muted ---
      await inactive.locator('[data-tm-expander]').click();
      const child = grid.locator('[role="row"][aria-level="3"]').filter({ hasText: codes.child });
      await expect(child).toHaveCount(1);
      await expect(child).not.toHaveClass(/tm-grid__row--muted/u);
    } finally {
      const created = await queryIds(page, client, 'centers', `Code = '${codes.parent}'`);
      if (created.length > 0) {
        const deleted = await call(page, client, 'centers/delete-with-descendants', {
          ids: created,
        });
        expect(deleted.status, deleted.text).toBe(200);
      }
    }
  });
});
