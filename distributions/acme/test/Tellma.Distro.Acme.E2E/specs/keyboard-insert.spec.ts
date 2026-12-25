// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import {
  ENTITY_TEXT,
  columnKeys,
  expressionEditor,
  holdUserWrites,
  releaseUserWrites,
  settleSearch,
  treeItem,
} from '../support/entity';
import { REPORT_TEXT, chooseMenuItem, focusField, openStudio } from '../support/reports';

// The non-drag paths of the search page's column editor (spec 0029 §10.5,
// §11.3, §18 WCAG AA), with no pointer: the grid's header navigation
// reaches the Columns button, whose Enter opens the editor; the tree takes
// the arrow keys, and Space and Enter check a field; Add expression opens
// the expression form, whose editor takes a typed expression and commits
// it with Mod+Enter; the grid shows each column as it comes, and Done
// closes the editor. The column writes are held from the user's stored
// preferences. The insertion of a field into an expression at its caret
// from the tree (insertAtCaret) is the report studio's (spec 0034 §12.5):
// Enter on a field opens its "Add to" menu, whose Filter inserts it at the
// filter's last caret, selected, as one native undo step, and leaves the
// focus in the filter.

/**
 * Moves the keyboard's focus with Tab until an element has it, or holds it
 * inside: a grid's focus rests on one of its cells.
 *
 * @param page - The page.
 * @param target - The element.
 */
async function tabTo(page: Page, target: Locator): Promise<void> {
  const holds = (): Promise<boolean> =>
    target.evaluate((element) => element.contains(document.activeElement));
  for (let presses = 0; presses < 40 && !(await holds()); presses++) {
    await page.keyboard.press('Tab');
  }
  expect(await holds(), 'the focus reached it').toBe(true);
}

/**
 * Moves the tree's active item to its first item with Home, then down with
 * the arrow key until a field's item is active. Each press waits for the
 * active item to move, which it does in the frame after the key.
 *
 * @param page - The page.
 * @param key - The field's path.
 */
async function arrowTo(page: Page, key: string): Promise<void> {
  const active = (): Promise<string | null> =>
    page.locator('tm-path-picker [role="treeitem"][data-active="true"]').getAttribute('data-key');
  // From the first item: the tree lists its fields in the language's order.
  const first = await page
    .locator('tm-path-picker [role="treeitem"]')
    .first()
    .getAttribute('data-key');
  await page.keyboard.press('Home');
  await expect.poll(active).toBe(first);
  for (let presses = 0; presses < 40; presses++) {
    const now = await active();
    if (now === key) {
      return;
    }
    await page.keyboard.press('ArrowDown');
    await expect.poll(active, 'the arrow moved the active item').not.toBe(now);
  }
  expect(await active()).toBe(key);
}

/**
 * Opens the column editor from the keyboard: Tab into the grid, up to its
 * header row (the first arrow key on the grid's own focus activates its
 * first cell), End to the row-end header that holds the Columns button,
 * then Enter.
 *
 * @param page - The page, with the search grid shown.
 * @returns The editor's body.
 */
async function openFromKeyboard(page: Page): Promise<Locator> {
  await tabTo(page, page.locator('tm-search-host [role="grid"]'));
  const onHeader = (): Promise<boolean> =>
    page.evaluate(() => document.activeElement?.closest('[role="columnheader"]') != null);
  for (let presses = 0; presses < 3 && !(await onHeader()); presses++) {
    await page.keyboard.press('ArrowUp');
  }
  expect(await onHeader(), 'the focus reached the header row').toBe(true);
  await page.keyboard.press('End');
  await expect(
    page.locator('tm-search-host [role="columnheader"]:has([data-tm-columns])'),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  const editor = page.locator('tm-search-columns-form');
  // The first press loads the editor's chunk.
  await expect(editor.locator('tm-path-picker [role="tree"]')).toBeVisible({ timeout: 15_000 });
  return editor;
}

test.describe('keyboard insert', () => {
  // The studio's chunks load on the first visit, which the worker's install would hold.
  blockServiceWorker();

  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.user);
    await holdUserWrites(page.context());
  });

  // The page closes while the column writes are held, so none reaches the user's stored preferences.
  test.afterEach(async ({ page }) => {
    await releaseUserWrites(page);
  });

  test('the tree checks fields with Space and Enter, and the grid shows them', async ({ page }) => {
    // An explicit column list, so the flow holds whatever the declared default columns are.
    await settleSearch(page, 'customers', () => page.goto('/1/customers?cols=Code,Name'));
    const before = await columnKeys(page);
    const editor = await openFromKeyboard(page);

    // --- Into the tree, then down to Credit limit: Space checks it ---
    await tabTo(page, editor.locator('[role="tree"] [role="treeitem"][tabindex="0"]'));
    const limit = treeItem(editor, 'CreditLimit');
    await arrowTo(page, 'CreditLimit');
    await page.keyboard.press('Space');
    await expect(limit).toHaveAttribute('aria-selected', 'true');

    // --- Down to Type: Enter checks it too ---
    const type = treeItem(editor, 'CustomerType');
    await arrowTo(page, 'CustomerType');
    await page.keyboard.press('Enter');
    await expect(type).toHaveAttribute('aria-selected', 'true');

    // --- Tab to Done, and Enter shows both in the grid ---
    // --- The grid reads them at once; Done, from the keyboard, closes the editor ---
    await tabTo(page, editor.locator('[data-tm-columns-done]'));
    await page.keyboard.press('Enter');
    await expect(editor).toBeHidden();
    await expect
      .poll(() => columnKeys(page))
      .toEqual(expect.arrayContaining([...before, 'CreditLimit', 'CustomerType']));
  });

  test('a typed expression commits with Mod+Enter and shows as a column', async ({
    page,
    lang,
  }) => {
    await settleSearch(page, 'customers', () => page.goto('/1/customers'));
    const before = await columnKeys(page);
    const editor = await openFromKeyboard(page);

    // --- Add expression, from the keyboard: the form opens and its editor takes the focus ---
    const add = editor.locator('[data-tm-columns-add-expression]');
    await tabTo(page, add);
    await page.keyboard.press('Enter');
    const parts = expressionEditor(editor.locator('[data-tm-columns-form]'));
    await expect(parts.textarea).toBeFocused();
    await page.keyboard.type('CreditLimit * 2');
    await expect(parts.status).toHaveText(ENTITY_TEXT[lang].noProblems);
    await expect(editor.locator('[data-tm-columns-commit]')).toBeEnabled();

    // --- Mod+Enter commits it to the shown columns; the focus returns to Add expression ---
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(editor.locator('[data-tm-columns-form]')).toBeHidden();
    await expect(editor.locator('[data-tm-columns-shown]')).toContainText('CreditLimit * 2');
    await expect(add).toBeFocused();

    await tabTo(page, editor.locator('[data-tm-columns-done]'));
    await page.keyboard.press('Enter');
    await expect(editor).toBeHidden();
    await expect.poll(() => columnKeys(page)).toEqual([...before, 'CreditLimit * 2']);
  });

  test('a field inserts into an expression at its caret from the tree with Enter, as one undo step @cross-engine', async ({
    page,
    cast,
    lang,
  }) => {
    // --- The studio, as a report's author; the filter takes a typed comparison, its caret at the start ---
    await signInAs(page, cast.admin);
    await openStudio(page, 'acme.SalesInvoiceLine');
    const filter = expressionEditor(page.locator('tm-studio-definition [data-section="filter"]'));
    await filter.textarea.focus();
    await page.keyboard.type('> 0');
    await page.keyboard.press('Home');

    // --- Enter on Amount in the tree, then Filter in its "Add to" menu: the field lands at the caret ---
    await focusField(page, 'Amount');
    await page.keyboard.press('Enter');
    await chooseMenuItem(page, REPORT_TEXT[lang].addTo.filter);
    // No space before an operator: only a name, a digit or a closing bracket beside it takes one.
    await expect(filter.textarea).toHaveValue('Amount> 0');
    // The menu closes with the focus left in the filter, so the author goes on typing there.
    await expect(filter.textarea).toBeFocused();
    expect(
      await filter.textarea.evaluate((element: HTMLTextAreaElement) => [
        element.selectionStart,
        element.selectionEnd,
      ]),
      'the inserted field is selected',
    ).toEqual([0, 'Amount'.length]);

    // --- Still in the filter, one undo takes the whole insertion back ---
    await page.keyboard.press('ControlOrMeta+z');
    await expect(filter.textarea).toHaveValue('> 0');
  });
});
