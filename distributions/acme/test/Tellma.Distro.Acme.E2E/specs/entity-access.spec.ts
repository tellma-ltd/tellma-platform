// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { ACME_PRINCIPALS, blockServiceWorker, expect, test } from '../support/acme';
import {
  columnKeys,
  holdUserWrites,
  openColumnEditor,
  releaseUserWrites,
  settleSearch,
  treeItem,
} from '../support/entity';
import { SEARCH_TEXT, gridRows, settleRead } from '../support/search';
import { clearStoredPreference } from '../support/shell';

// What a restricted role reaches (spec 0029 §7, §6.4): the center reader
// holds a filtered Read on centers, so a center's parent, a center it may
// not read, shows only the columns of the centers' related select (its
// code and names): the column tree offers no other path through it, though
// an administrator's offers them, and a URL that names one drops it before
// the read, which loads the readable columns without a 403. The reader
// reads no root of the centers' tree, which says so and offers the List
// view, so the other flows show the centers as a flat list. The reader's account reads Arabic in both projects, so the
// flows match the columns by their keys. The column writes are held from
// the user's stored preferences.

/**
 * The paths through a center's parent that the centers' related select
 * holds, with the name in the reader's language, which its three slots admit.
 */
const RELATED_SELECT = [
  'Parent.Id',
  'Parent.Code',
  'Parent.Name',
  'Parent.Name1',
  'Parent.Name2',
  'Parent.Name3',
];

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
  // The worker's install would hold the centers page's lazy chunks (the tree's model and grid,
  // the page's return) for seconds. These tests are not about the worker.
  blockServiceWorker();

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

    test('settles the centers tree promptly when it reads no root, and shows the centers as a list', async ({
      page,
    }) => {
      // The tree's read answers with no row, and the region stops being busy as soon as the
      // tree's code has landed, so a screen reader never hears a page still loading; the tree
      // then says that it shows none of its items to the reader, in the reader's Arabic. The
      // centers open as a tree only for a reader with no stored view.
      await clearStoredPreference(page, 'search.gl.Center.view');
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
      const state = page.locator('tm-search-host tm-search-state');
      await expect(state).toContainText(SEARCH_TEXT.ar.noRoots);

      // --- Its button shows, as a flat list, the centers the reader may read ---
      await settleRead(page, 'centers', () =>
        state.getByRole('button', { name: SEARCH_TEXT.ar.switchToList }).click(),
      );
      await expect(page).toHaveURL(/\/1\/centers\?list=1$/);
      await expect(gridRows(page).first()).toBeVisible();
      await expect(state).toHaveCount(0);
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
