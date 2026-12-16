// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { ACME_PRINCIPALS, expect, test } from '../support/acme';
import {
  columnKeys,
  holdUserWrites,
  openColumnEditor,
  releaseUserWrites,
  settleSearch,
  treeItem,
} from '../support/entity';
import { SEARCH_TEXT } from '../support/search';

// What a restricted role reaches (spec 0029 §7, §6.4): the center reader
// holds a filtered Read on centers, so a center's parent, a center it may
// not read, shows only the columns of the centers' related select (its
// code and names): the column tree offers no other path through it, though
// an administrator's offers them, and a URL that names one drops it before
// the read, which loads the readable columns without a 403. The reader
// reads no root of the centers' tree, so the flows show the centers as a
// flat list. The reader's account reads Arabic in both projects, so the
// flows match the columns by their keys. The column writes are held from
// the user's stored preferences.

/** The paths through a center's parent that the centers' related select holds. */
const RELATED_SELECT = ['Parent.Id', 'Parent.Code', 'Parent.Name', 'Parent.Name2', 'Parent.Name3'];

/** Paths through a center's parent, outside the centers' related select. */
const UNREACHABLE = [
  'Parent.CenterType',
  'Parent.CreatedAt',
  'Parent.CreatedBy',
  'Parent.IsActive',
];

/**
 * Opens the centers as a flat list, then the column editor, with the
 * parent's branch expanded.
 *
 * @param page - The signed-in page.
 * @returns The column editor's body.
 */
async function parentBranch(page: Page): Promise<Locator> {
  await settleSearch(page, 'centers', () => page.goto('/1/centers?list=1'));
  const editor = await openColumnEditor(page);
  const parent = treeItem(editor, 'Parent');
  await parent.locator('> .tm-tree__row .tm-tree__twisty').click();
  await expect(parent).toHaveAttribute('aria-expanded', 'true');
  return editor;
}

test.describe('entity access', () => {
  // On a localhost scope the Angular worker prefetches its whole shell group before it answers
  // any fetch, so a worker that claims the page as it boots would hold the centers page's lazy
  // chunks (the tree's model and grid, the page's return) behind that prefetch, for seconds,
  // which a production scope runs at idle instead. These tests are not about the worker.
  test.use({ serviceWorkers: 'block' });

  // The page closes while the column writes are held, so none reaches the user's stored preferences.
  test.afterEach(async ({ page }) => {
    await releaseUserWrites(page);
  });

  test.describe('a restricted role', () => {
    test.beforeEach(async ({ page }) => {
      await signInAs(page, ACME_PRINCIPALS.centers);
      await holdUserWrites(page.context());
    });

    test("is offered no path through a center's parent outside its related select", async ({
      page,
    }) => {
      const editor = await parentBranch(page);
      await expect(treeItem(editor, 'Parent.Code')).toBeVisible();
      await expect(treeItem(editor, 'Parent.Name')).toBeVisible();
      // Every path the branch offers, whatever its name, is one of the related select's.
      const offered = await editor
        .locator('[role="treeitem"][data-key^="Parent."]')
        .evaluateAll((items) => items.map((item) => item.getAttribute('data-key')!));
      for (const path of offered) {
        expect(RELATED_SELECT, path).toContain(path);
      }
    });

    test('settles the centers tree promptly when it reads no root', async ({ page }) => {
      // The tree's read answers with no row, and the region stops being busy as soon as the
      // tree's code has landed, so a screen reader never hears a page still loading; the tree
      // then says it has nothing to show, in the reader's Arabic.
      const answered = page.waitForResponse((response) =>
        new URL(response.url()).pathname.endsWith('/centers/get-by-parent-ids'),
      );
      await page.goto('/1/centers');
      expect((await answered).status()).toBe(200);
      await expect(page.locator('tm-search-host .tm-search-host__region')).not.toHaveAttribute(
        'aria-busy',
        'true',
        { timeout: 3_000 },
      );
      await expect(page.locator('tm-search-host tm-search-tree-grid')).toBeVisible();
      await expect(page.locator('tm-search-host tm-search-state')).toContainText(
        SEARCH_TEXT.ar.noData,
      );
    });

    test('loads a URL naming an unreachable column with the readable ones, without a 403', async ({
      page,
    }) => {
      const status = await settleSearch(page, 'centers', () =>
        page.goto('/1/centers?list=1&cols=Code,Name,Parent.CreatedAt,Parent.Code'),
      );
      expect(status).toBe(200);
      await expect.poll(() => columnKeys(page)).toEqual(['Code', 'Name', 'Parent.Code']);
    });
  });

  test('an administrator is offered those paths', async ({ page, cast }) => {
    await signInAs(page, cast.admin);
    await holdUserWrites(page.context());
    const editor = await parentBranch(page);
    for (const path of UNREACHABLE) {
      await expect(treeItem(editor, path), path).toHaveCount(1);
    }
  });
});
