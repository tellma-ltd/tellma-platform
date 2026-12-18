// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';
import { signInAs, tmPolledBootFacts, warmUp } from '@tellma/core-testing/e2e';

import { blockServiceWorkerOffChromium, expect, test } from '../support/acme';
import { FIRST_CUSTOMER, readsBeforeBarrier, recordEntityReads } from '../support/entity';
import {
  codeOf,
  gridRows,
  highlighted,
  pressUntilFocused,
  rendered,
  searchField,
  settleRead,
} from '../support/search';

// Type-to-search and paste (spec 0030 §6.1, §18): a printable key typed with
// focus in the grid lands in the search field, replacing its text, and
// searches; a paste the grid or the page leaves unhandled lands in the field
// on one line; and an accidental key, undone in the field, brings back the
// page and the highlighted row it left with no request, its rows from the
// page's memory. Each engine implements text input, its keys and undo
// itself, so the flows run in Firefox and WebKit as well (`@cross-engine`);
// the paste is a synthetic paste event, so it tests the page's handling of
// one, not each engine's clipboard.

/**
 * Moves focus from the search field into the results, one Tab stop.
 *
 * @param page - The page, focus in the field.
 */
async function tabIntoGrid(page: Page): Promise<void> {
  await pressUntilFocused(page, 'Tab', 'tm-search-host .tm-grid');
}

/**
 * An address parameter of the page's URL.
 *
 * @param page - The page.
 * @param name - The parameter, such as `q`.
 * @returns Its value, or `null` when the address leaves it out.
 */
function param(page: Page, name: string): string | null {
  return new URL(page.url()).searchParams.get(name);
}

/**
 * Pastes text where focus is, as the browser fires a paste the user makes:
 * a `paste` event that carries the text, which the page handles or leaves.
 *
 * @param page - The page.
 * @param text - The pasted text.
 */
async function paste(page: Page, text: string): Promise<void> {
  await page.evaluate((text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    const event = new ClipboardEvent('paste', {
      clipboardData: data,
      bubbles: true,
      cancelable: true,
    });
    // Firefox gives a constructed paste event a clipboard of its own, empty but writable.
    if (event.clipboardData?.getData('text/plain') !== text) {
      event.clipboardData?.setData('text/plain', text);
    }
    (document.activeElement ?? document.body).dispatchEvent(event);
  }, text);
}

test.describe('type-to-search', () => {
  // Chromium warms the app up and keeps the worker; Firefox and WebKit boot it cold without one.
  blockServiceWorkerOffChromium();

  test.beforeEach(async ({ page, cast, browserName }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAs(page, cast.user);
    if (browserName === 'chromium') {
      // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
      await warmUp(page, '/1');
    } else {
      // Firefox and WebKit boot the app cold, their worker blocked above: Playwright neither
      // reports nor routes a worker's requests in those engines, and this flow reads the
      // customers reads the page sends.
      await page.goto('/1');
      await expect.poll(async () => (await tmPolledBootFacts(page)).state).toBe('run');
    }
    await settleRead(page, 'customers', () => page.goto('/1/customers?view=grid'));
    await expect(gridRows(page).first()).toBeVisible();
  });

  // Quarantined: chunk-*.js ERR_ABORTED at boot, then the offline view; Linux runner, chromium-ar.
  test('a key typed in the grid lands in the field, replacing its text, and searches @cross-engine @quarantine', async ({
    page,
  }) => {
    // --- From a highlighted row, a key goes to the field and searches ---
    await searchField(page).focus();
    await page.keyboard.press('ArrowDown');
    await expect(highlighted(page)).toHaveCount(1);
    await tabIntoGrid(page);
    await settleRead(page, 'customers', () => page.keyboard.type('C'));
    await expect(searchField(page)).toBeFocused();
    await expect(searchField(page)).toHaveValue('C');
    await expect.poll(() => param(page, 'q')).toBe('C');

    // --- Back in the grid, the next key replaces the field's text ---
    await tabIntoGrid(page);
    await settleRead(page, 'customers', () => page.keyboard.type('2'));
    await expect(searchField(page)).toHaveValue('2');
    await expect.poll(() => param(page, 'q')).toBe('2');
  });

  test('a paste on the page or in the grid lands in the field on one line, and searches @cross-engine', async ({
    page,
    lang,
  }) => {
    // The first customer's name, broken over two lines as a copy from a sheet may be.
    const name = FIRST_CUSTOMER[lang].name;
    const broken = name.replace(' ', '\n');

    // --- On the page, with nothing focused ---
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await settleRead(page, 'customers', () => paste(page, broken));
    await expect(searchField(page)).toHaveValue(name);
    await expect.poll(() => codeOf(page, gridRows(page).first())).toBe('C-001');

    // --- In the grid, on the highlighted row ---
    await searchField(page).focus();
    await page.keyboard.press('ArrowDown');
    await expect(highlighted(page)).toHaveCount(1);
    await tabIntoGrid(page);
    await settleRead(page, 'customers', () => paste(page, 'C-00\n2'));
    await expect(searchField(page)).toBeFocused();
    await expect(searchField(page)).toHaveValue('C-00 2');
  });

  test('an accidental key, undone, brings back the page and its highlighted row with no request @cross-engine', async ({
    page,
  }) => {
    await settleRead(page, 'customers', () => page.goto('/1/customers?view=grid&page=2'));
    await expect(gridRows(page).first()).toBeVisible();

    // --- The third row of page 2, highlighted from the field ---
    await searchField(page).focus();
    for (let press = 0; press < 3; press++) {
      await page.keyboard.press('ArrowDown');
    }
    // The row is read once the last key's move has rendered, never the row before it.
    await rendered(page);
    await expect(highlighted(page)).toHaveCount(1);
    const code = await codeOf(page, highlighted(page));

    // --- A key from the grid searches ---
    await tabIntoGrid(page);
    await settleRead(page, 'customers', () => page.keyboard.type('C'));
    await expect(searchField(page)).toHaveValue('C');

    // --- Undo in the field takes the key back: page 2 and its highlight return from memory ---
    const reads = recordEntityReads(page);
    await expect(searchField(page)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(searchField(page)).toHaveValue('');
    await expect.poll(() => [param(page, 'q'), param(page, 'page')]).toEqual([null, '2']);
    await expect.poll(() => codeOf(page, highlighted(page))).toBe(code);
    expect(await readsBeforeBarrier(page, reads), 'the undo').toEqual([]);
  });
});
