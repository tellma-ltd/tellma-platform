// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import {
  ENTITY_TEXT,
  type ExpressionEditorParts,
  expressionEditor,
  fillChecked,
  holdUserWrites,
  openColumnEditor,
  openExpressionForm,
  openFilters,
  releaseUserWrites,
  settleSearch,
  treeItem,
} from '../support/entity';
import { shownFrame, watchFrame } from '../support/shell';

// The expression editor on the Customers search page (spec 0029 §10, §18
// instant feedback): its mirror draws a typed token in the frame after the
// key; its status line names the first problem and counts the rest, whose
// list selects each one's span, as F8 does; and a field dragged from the
// column editor's path tree drops into the expression at the caret, is
// re-spaced where it would run into a name, and takes two native undo steps
// to take back: the spaces, then the drop. The drop runs in Chromium,
// Firefox and WebKit, since each implements a text drop and its undo
// itself. The column editor is the page that hosts the tree beside an
// editor, the expression form's; its column changes are held from the
// user's stored preferences.

/** The token the mirror draws for a number. */
const NUMBER_TOKEN =
  'tm-search-filters-form .tm-expression-editor__mirror .tm-expression-editor__number';

/**
 * Opens the Customers page's Filters popup with its editor focused.
 *
 * @param page - The signed-in page.
 * @returns The Filters editor's parts.
 */
async function filtersEditor(page: Page): Promise<ExpressionEditorParts> {
  await settleSearch(page, 'customers', () => page.goto('/1/customers'));
  const parts = expressionEditor(await openFilters(page));
  await parts.textarea.click();
  return parts;
}

/**
 * The textarea's selected text.
 *
 * @param textarea - The textarea.
 * @returns The selection's text.
 */
function selected(textarea: Locator): Promise<string> {
  return textarea.evaluate((element: HTMLTextAreaElement) =>
    element.value.slice(element.selectionStart, element.selectionEnd),
  );
}

test.describe('expression editor', () => {
  // A frame probe's timing, which the worker's install on the first page would skew: the editor is
  // not about the worker.
  blockServiceWorker();

  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.user);
    await holdUserWrites(page.context());
  });

  // The page closes while the column writes are held, so none reaches the user's stored preferences.
  test.afterEach(async ({ page }) => {
    await releaseUserWrites(page);
  });

  test('draws a typed number in the frame after its key @perf', async ({ page }) => {
    const parts = await filtersEditor(page);
    await page.keyboard.type('CreditLimit > ');
    await expect(parts.mirror).toContainText('CreditLimit >');

    await watchFrame(page, 'keydown', NUMBER_TOKEN, { key: '7', text: '7' });
    await page.keyboard.press('7');
    expect(await shownFrame(page, 'the number token')).toBeLessThanOrEqual(1);
  });

  // Quarantined: the Filters editor's textarea, once shown, was gone for the click, in chromium-ar.
  test('names the first problem, counts the rest, and selects each from the list and with F8 @quarantine', async ({
    page,
    lang,
  }) => {
    const parts = await filtersEditor(page);
    await fillChecked(page, parts, 'Foo = 1 and Bar = 2', lang);
    await expect(parts.status).toContainText('Foo');
    await expect(parts.more).toHaveText(/\+\s*[1١]/u);
    await expect(parts.textarea).toHaveAttribute('aria-invalid', 'true');

    // --- The list of every problem; the second selects its span ---
    await parts.more.click();
    const items = page.locator('.tm-expression-editor__problem-item');
    await expect(items).toHaveCount(2);
    await items.nth(1).click();
    await expect(parts.textarea).toBeFocused();
    expect(await selected(parts.textarea)).toBe('Bar');

    // --- F8 from there wraps to the first; Shift+F8 goes back ---
    await page.keyboard.press('F8');
    expect(await selected(parts.textarea)).toBe('Foo');
    await page.keyboard.press('Shift+F8');
    expect(await selected(parts.textarea)).toBe('Bar');

    // --- A valid filter clears them ---
    await fillChecked(page, parts, "Code = 'C-001'", lang);
    await expect(parts.status).toHaveText(ENTITY_TEXT[lang].noProblems);
    await expect(parts.more).toHaveCount(0);
  });

  test('a field dragged from the path tree drops at the caret, and undo takes it back @cross-engine', async ({
    page,
    browserName,
  }) => {
    // A known gap: in WebKit (seen in its Windows build), the first undo after a re-spaced drop
    // leaves neither the text as it fell nor the text before it, but a mangled line ("Codet").
    // Skipped there rather than expected to fail, as WebKit on Linux may behave otherwise.
    test.fixme(
      browserName === 'webkit',
      'after a drop that re-spaces a name, undo in WebKit leaves mangled text',
    );
    await settleSearch(page, 'customers', () => page.goto('/1/customers'));
    const editor = await openColumnEditor(page);
    const parts = await openExpressionForm(editor);
    // A first line that ends in a name, so the dropped name needs a space before it.
    const before = 'Code\n= 1';
    await parts.textarea.fill(before);

    // --- The drop lands where the pointer leaves it: the end of the first line ---
    const box = (await parts.textarea.boundingBox())!;
    await treeItem(editor, 'CreditLimit')
      .locator('> .tm-tree__row')
      .dragTo(parts.textarea, { targetPosition: { x: box.width - 8, y: 8 } });
    // The editor re-spaces the drop as an insert from the tree would place it: a space between the names.
    await expect(parts.textarea).toHaveValue('Code CreditLimit\n= 1');
    await expect(parts.mirror.locator('.tm-expression-editor__inserted')).toHaveText('CreditLimit');

    // --- Undo takes two steps: first the spaces, back to the text as it fell, then the drop ---
    await parts.textarea.focus();
    await page.keyboard.press('ControlOrMeta+Z');
    await expect(parts.textarea).toHaveValue('CodeCreditLimit\n= 1');
    await page.keyboard.press('ControlOrMeta+Z');
    await expect(parts.textarea).toHaveValue(before);
  });
});
