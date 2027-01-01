// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import {
  columnKeys,
  holdUserWrites,
  openColumnEditor,
  readsBeforeBarrier,
  recordEntityReads,
  releaseUserWrites,
  settleSearch,
  treeItem,
} from '../support/entity';

// The path tree in the search page's column editor (spec 0029 §11, §18
// instant feedback): a navigation expands from the entity model on the
// device, with no request; the search reaches fields three navigation steps
// deep, shown inside their ancestors, and announces its count; and a checked
// field becomes a column of the grid. The column writes are held from the
// user's stored preferences.

test.describe('path picker', () => {
  // The column editor's chunks load on the first visit, which the worker's install would hold.
  blockServiceWorker();

  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.user);
    await holdUserWrites(page.context());
  });

  // The page closes while the column writes are held, so none reaches the user's stored preferences.
  test.afterEach(async ({ page }) => {
    await releaseUserWrites(page);
  });

  test('expands a navigation from memory, with no request', async ({ page }) => {
    await settleSearch(page, 'sales-invoices', () => page.goto('/1/sales-invoices'));
    const editor = await openColumnEditor(page);
    const customer = treeItem(editor, 'Customer');
    await expect(customer).toHaveAttribute('aria-expanded', 'false');

    const reads = recordEntityReads(page);
    await customer.locator('> .tm-tree__row .tm-tree__twisty').click();
    await expect(customer).toHaveAttribute('aria-expanded', 'true');
    await expect(treeItem(editor, 'Customer.Code')).toBeVisible();
    // A second level, from memory too.
    const currency = treeItem(editor, 'Customer.Currency');
    await currency.locator('> .tm-tree__row .tm-tree__twisty').click();
    await expect(treeItem(editor, 'Customer.Currency.Name')).toBeVisible();
    expect(await readsBeforeBarrier(page, reads), 'the tree read nothing').toEqual([]);
  });

  test('finds a field three steps deep inside its ancestors, and announces the count', async ({
    page,
  }) => {
    await settleSearch(page, 'sales-invoices', () => page.goto('/1/sales-invoices'));
    const editor = await openColumnEditor(page);
    await editor.locator('tm-path-picker input[type="search"]').fill('Name');
    const deep = treeItem(editor, 'Customer.Currency.Name');
    await expect(deep).toBeVisible();
    await expect(deep).toHaveAttribute('aria-level', '3');
    // Its ancestors show it, expanded.
    await expect(treeItem(editor, 'Customer')).toHaveAttribute('aria-expanded', 'true');
    await expect(treeItem(editor, 'Customer.Currency')).toHaveAttribute('aria-expanded', 'true');
    // The count, in the page's digits.
    await expect(editor.locator('.tm-path-picker__status')).toHaveText(/^[\d٠-٩]+\s/u);
  });

  test('a checked field becomes a column of the grid', async ({ page }) => {
    // An explicit column list, so the flow holds whatever the declared default columns are.
    await settleSearch(page, 'customers', () => page.goto('/1/customers?cols=Code,Name'));
    const before = await columnKeys(page);
    expect(before).not.toContain('CreditLimit');
    const editor = await openColumnEditor(page);
    const count = editor.locator('[data-tm-columns-count]');
    const shown = await count.textContent();

    await treeItem(editor, 'CreditLimit').locator('> .tm-tree__row .tm-tree__check').click();
    await expect(treeItem(editor, 'CreditLimit')).toHaveAttribute('aria-selected', 'true');
    await expect(count).not.toHaveText(shown!);
    // --- The grid reads it at once; Done closes the editor ---
    await editor.locator('[data-tm-columns-done]').click();
    await expect(editor).toBeHidden();
    await expect.poll(() => columnKeys(page)).toEqual([...before, 'CreditLimit']);
    expect(new URL(page.url()).searchParams.get('cols')).toContain('CreditLimit');
  });
});
