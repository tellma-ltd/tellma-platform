// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, blockServiceWorker, expect, test } from '../support/acme';
import {
  columnHeaders,
  expressionEditor,
  gridRows,
  holdUserWrites,
  openColumnEditor,
  openFilters,
  releaseUserWrites,
  settleSearch,
  treeItem,
} from '../support/entity';

// The entity parts in each direction (spec 0029 §10.3, §11.4, §18 RTL):
// the column tree follows the page's direction, a nested field indented
// toward the inline end; a slash label's segments read in the page's
// direction, the first at the inline start; and an expression stays left to
// right in a right-to-left page, while its status line follows the page.
// The content beside them keeps its own direction (§18 RTL), save a name's
// input in each language slot, which takes the page's direction whatever its
// language, as the product owner decided on 2026-12-19; a number is
// set against the cell's physical right, and a filter's argument is
// isolated in a <bdi>. Both projects run it, so each direction is checked
// against its own.

/** The Parent center / Code column's label, as each language words its segments. */
const PARENT_CODE: Readonly<Record<AcmeLanguage, readonly [string, string]>> = {
  en: ['Parent center', 'Code'],
  ar: ['المركز الأعلى', 'الرمز'],
};

/**
 * An element's box, from its bounding rectangle.
 *
 * @param locator - The element.
 * @returns Its inline start and end, left to right.
 */
async function span(locator: Locator): Promise<{ left: number; right: number }> {
  const box = (await locator.boundingBox())!;
  return { left: box.x, right: box.x + box.width };
}

test.describe('path picker rtl', () => {
  // The editors' chunks load on the first visit, which the worker's install would hold.
  blockServiceWorker();

  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.user);
    await holdUserWrites(page.context());
  });

  // The page closes while the column writes are held, so none reaches the user's stored preferences.
  test.afterEach(async ({ page }) => {
    await releaseUserWrites(page);
  });

  test("the column tree follows the page's direction, a nested field indented toward the inline end", async ({
    page,
    lang,
  }) => {
    await settleSearch(page, 'sales-invoices', () => page.goto('/1/sales-invoices'));
    const editor = await openColumnEditor(page);
    const tree = editor.locator('[role="tree"]');
    const direction = lang === 'ar' ? 'rtl' : 'ltr';
    expect(await tree.evaluate((element) => getComputedStyle(element).direction)).toBe(direction);

    await editor.locator('tm-path-picker input[type="search"]').fill('Name');
    const label = (key: string): Locator =>
      treeItem(editor, key).locator('> .tm-tree__row .tm-path-picker__label');
    await expect(label('Customer.Currency.Name')).toBeVisible();
    const [top, deep] = [
      await span(label('Customer')),
      await span(label('Customer.Currency.Name')),
    ];
    if (lang === 'ar') {
      expect(deep.right, 'the nested field starts left of its ancestor').toBeLessThan(top.right);
    } else {
      expect(deep.left, 'the nested field starts right of its ancestor').toBeGreaterThan(top.left);
    }
  });

  test("a slash label reads its segments in the page's direction", async ({ page, lang }) => {
    await settleSearch(page, 'centers', () => page.goto('/1/centers?list=1&cols=Code,Parent.Code'));
    const header = columnHeaders(page).and(page.locator('[data-key="Parent.Code"]'));
    const [first, last] = PARENT_CODE[lang];
    await expect(header).toContainText(`${first} / ${last}`);

    // Where each segment's text is drawn: the first at the inline start.
    const [start, end] = await header.evaluate(
      (element, segments) => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        const joined = segments.join(' / ');
        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
          const at = node.textContent!.indexOf(joined);
          if (at < 0) {
            continue;
          }
          const rect = (from: number, to: number): DOMRect => {
            const range = document.createRange();
            range.setStart(node, from);
            range.setEnd(node, to);
            return range.getBoundingClientRect();
          };
          const one = rect(at, at + segments[0]!.length);
          const two = rect(at + joined.length - segments[1]!.length, at + joined.length);
          return [
            { left: one.left, right: one.right },
            { left: two.left, right: two.right },
          ];
        }
        throw new Error('The label is not one text.');
      },
      [first, last],
    );
    if (lang === 'ar') {
      expect(start.left, 'the first segment is right of the last').toBeGreaterThanOrEqual(
        end.right,
      );
    } else {
      expect(start.right, 'the first segment is left of the last').toBeLessThanOrEqual(end.left);
    }
  });

  test('an expression stays left to right, and its status line follows the page', async ({
    page,
    lang,
  }) => {
    await settleSearch(page, 'customers', () => page.goto('/1/customers'));
    const parts = expressionEditor(await openFilters(page));
    await parts.textarea.fill("Name1 = 'النور'");

    expect(await parts.textarea.evaluate((element) => getComputedStyle(element).direction)).toBe(
      'ltr',
    );
    expect(await parts.mirror.evaluate((element) => getComputedStyle(element).direction)).toBe(
      'ltr',
    );
    const status = parts.host.locator('.tm-expression-editor__status');
    expect(await status.evaluate((element) => getComputedStyle(element).direction)).toBe(
      lang === 'ar' ? 'rtl' : 'ltr',
    );

    // The identifier is drawn left of the string in either direction.
    const identifier = parts.mirror.locator('.tm-expression-editor__identifier').first();
    const text = parts.mirror.locator('.tm-expression-editor__string').first();
    await expect(text).toBeVisible();
    expect((await span(identifier)).right).toBeLessThanOrEqual((await span(text)).left);
  });
});

test.describe('content direction', () => {
  // Each page's chunks load on its first visit, which the worker's install would hold.
  blockServiceWorker();

  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.admin);
    await holdUserWrites(page.context());
  });

  // The page closes while the column writes are held, so none reaches the user's stored preferences.
  test.afterEach(async ({ page }) => {
    await releaseUserWrites(page);
  });

  test("a name's input in each language slot takes the page's direction", async ({
    page,
    text,
    lang,
  }) => {
    await settleSearch(page, 'customers', () => page.goto('/1/customers?order=Code'));
    const record = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith('/customers/get'),
    );
    await gridRows(page).first().locator('a').first().click();
    expect((await record).status()).toBe(200);
    await page.getByRole('button', { name: text.edit, exact: true }).click();

    // Name marks the English slot, Name1, and Name2 the Arabic one: both read in the page's direction.
    const pageDirection = lang === 'ar' ? 'rtl' : 'ltr';
    const direction = (field: string): Promise<string> =>
      page
        .locator(`[data-tm-field="${field}"] input`)
        .evaluate((element) => getComputedStyle(element).direction);
    await expect(page.locator('[data-tm-field="Name2"] input')).toBeVisible();
    expect(await direction('Name')).toBe(pageDirection);
    expect(await direction('Name2')).toBe(pageDirection);
    await page.getByRole('button', { name: text.cancel, exact: true }).click();
    await expect(page.getByRole('button', { name: text.edit, exact: true })).toBeVisible();
  });

  test("a number is set against its cell's physical right", async ({ page }) => {
    await settleSearch(page, 'customers', () =>
      page.goto('/1/customers?order=Code&cols=Code,Name,CreditLimit'),
    );
    const index = await columnHeaders(page)
      .and(page.locator('[data-key="CreditLimit"]'))
      .getAttribute('aria-colindex');
    const cell = gridRows(page).first().locator(`[role="gridcell"][aria-colindex="${index}"]`);
    // The credit limit is drawn by Acme's own cell, whose number is its text span.
    const text = cell.locator('.tm-grid__text, .acme-credit-cell__text');
    await expect(text).toBeVisible();
    const [box, value] = [await span(cell), await span(text)];
    expect(box.right - value.right, 'nearer the right edge than the left').toBeLessThan(
      value.left - box.left,
    );
  });

  test("a filter's argument is isolated in a <bdi>", async ({ page }) => {
    await settleSearch(page, 'customers', () => page.goto('/1/customers?f.Code=contains:C-00'));
    await openFilters(page);
    const chip = page.locator(
      'tm-search-filters-form [data-tm-filters-applied] tm-filter-description',
    );
    await expect(chip.locator('bdi').filter({ hasText: /^C-00$/ })).toHaveCount(1);
  });
});
