// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { signInAs, tmFetchRoute } from '@tellma/core-testing/e2e';

import {
  type AcmeLanguage,
  type AcmeText,
  blockServiceWorker,
  expect,
  test,
} from '../support/acme';
import {
  BIDI_CONTROLS,
  FIRST_CUSTOMER,
  gridRows,
  openReadingClient,
  queryIds,
  settleSearch,
} from '../support/entity';
import { pressUntilFocused, searchField } from '../support/search';

// Display names in both directions (spec 0029 §5, §18 RTL): a customer's
// display name is its code and its name, each in its own isolate, the code
// first in the page's direction, whichever script each part is in; and its
// text holds no bidi control, so a name copied from a grid cell, a details
// title or a picker's input pastes into a search and finds its row: a
// customer's from its invoice's cell and its own title, and a center's from
// the Parent picker of a center in edit mode, which Cancel leaves unsaved.
// The sample data holds Latin codes, so the flows that need an Arabic
// name in the English page, or an Arabic code, serve the invoices' read with
// the first customer's code and names replaced.

/** A display name's two parts. */
interface Parts {
  /** The code. */
  readonly code: string;
  /** The name. */
  readonly name: string;
}

/** A Latin code beside an Arabic name, and the reverse. */
const CASES: readonly { readonly title: string; readonly parts: Parts }[] = [
  { title: 'a Latin code beside an Arabic name', parts: { code: 'C-001', name: 'النور للتجارة' } },
  {
    title: 'an Arabic code beside a Latin name',
    parts: { code: 'ع-001', name: 'Al Noor Trading' },
  },
];

/**
 * Serves the invoices' reads with the first customer's code and its names
 * in every language replaced, wherever they appear.
 *
 * @param page - The page.
 * @param parts - The code and the name to serve.
 */
async function serveFirstCustomerAs(page: Page, parts: Parts): Promise<void> {
  const names = new Set(Object.values(FIRST_CUSTOMER).map(({ name }) => name));
  const code = FIRST_CUSTOMER.en.code;
  await page.context().route(
    (url) => url.pathname === '/1/api/web/sales-invoices/query',
    async (route) => {
      const response = await tmFetchRoute(route);
      // Every string of the answer, wherever the plan put it.
      const replace = (value: unknown): unknown =>
        typeof value === 'string'
          ? value === code
            ? parts.code
            : names.has(value)
              ? parts.name
              : value
          : Array.isArray(value)
            ? value.map(replace)
            : value !== null && typeof value === 'object'
              ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, replace(v)]))
              : value;
      await route.fulfill({ response, json: replace(await response.json()) });
    },
  );
}

/**
 * Checks a rendered display name: two isolates, the code then the name, the
 * code first in the page's direction, and no bidi control in its text.
 *
 * @param name - The `tm-display-name` element.
 * @param parts - The parts it shows.
 * @param lang - The project's language, whose direction the page takes.
 */
async function expectCodeFirst(name: Locator, parts: Parts, lang: AcmeLanguage): Promise<void> {
  const isolates = name.locator('bdi');
  await expect(isolates).toHaveText([parts.code, parts.name]);
  expect(await name.textContent()).not.toMatch(BIDI_CONTROLS);
  const [code, text] = [
    (await isolates.nth(0).boundingBox())!,
    (await isolates.nth(1).boundingBox())!,
  ];
  if (lang === 'ar') {
    expect(code.x, 'the code is right of the name').toBeGreaterThanOrEqual(text.x + text.width);
  } else {
    expect(code.x + code.width, 'the code is left of the name').toBeLessThanOrEqual(text.x);
  }
}

/**
 * Presses ArrowDown in a grid until the focused cell's row holds a text.
 *
 * @param page - The page, with a cell of the grid focused.
 * @param text - The text the row holds.
 */
async function pressUntilInRow(page: Page, text: string): Promise<void> {
  const reached = (): Promise<boolean> =>
    page.evaluate(
      (text) =>
        document.activeElement?.closest('[role="row"]')?.textContent?.includes(text) === true,
      text,
    );
  for (let press = 0; press < 40 && !(await reached()); press++) {
    await page.keyboard.press('ArrowDown');
  }
  expect(await reached(), `ArrowDown reaches the row of ${text}`).toBe(true);
}

/**
 * Presses the copy shortcut and reads what it put on the clipboard.
 *
 * @param page - The page, with what to copy focused or selected.
 * @returns The clipboard's text.
 */
async function copy(page: Page): Promise<string> {
  await page.keyboard.press('ControlOrMeta+C');
  return page.evaluate(() => navigator.clipboard.readText());
}

/**
 * Pastes the clipboard into an entity's search, and checks that it finds
 * one row, the one holding a code.
 *
 * @param page - The page.
 * @param segment - The entity's segment.
 * @param code - The code of the row it finds.
 */
async function pasteFinds(page: Page, segment: string, code: string): Promise<void> {
  await settleSearch(page, segment, () => page.goto(`/1/${segment}`));
  await page.locator('tm-search-page-field input[data-tm-search]').click();
  await settleSearch(page, segment, () => page.keyboard.press('ControlOrMeta+V'));
  const found = gridRows(page).filter({ hasText: code });
  await expect(found).toHaveCount(1);
  await expect(gridRows(page)).toHaveCount(1);
}

/**
 * The first customer's display name, as the project's language shows it.
 *
 * @param lang - The project's language.
 * @returns The text.
 */
function firstName(lang: AcmeLanguage): string {
  return `${FIRST_CUSTOMER[lang].code} - ${FIRST_CUSTOMER[lang].name}`;
}

test.describe('display name bidi', () => {
  // Each page's chunks load on its first visit, which the worker's install would hold.
  blockServiceWorker();

  for (const { title, parts } of CASES) {
    test(`${title} keeps its code first in the page's direction, each part isolated`, async ({
      page,
      cast,
      lang,
    }) => {
      await signInAs(page, cast.user);
      await serveFirstCustomerAs(page, parts);
      await settleSearch(page, 'sales-invoices', () =>
        page.goto('/1/sales-invoices?cols=SerialNumber,Customer'),
      );
      const row = gridRows(page).filter({ hasText: parts.code }).first();
      await expectCodeFirst(row.locator('tm-display-name'), parts, lang);
    });
  }

  test('a name copied from a grid cell, a details title and a picker input holds no bidi control and finds its row', async ({
    page,
    cast,
    lang,
    text,
  }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await signInAs(page, cast.admin);
    const expected = firstName(lang);

    // --- A grid cell: the Customer cell of one of its invoices ---
    await settleSearch(page, 'sales-invoices', () =>
      page.goto('/1/sales-invoices?cols=SerialNumber,Customer'),
    );
    // A click on an invoice's row opens its details page, so the keyboard reaches the cell: Tab
    // from the search field into the results, down to the customer's first invoice, then to
    // its Customer cell.
    await searchField(page).focus();
    await pressUntilFocused(page, 'Tab', 'tm-search-host .tm-grid');
    await pressUntilInRow(page, FIRST_CUSTOMER[lang].code);
    await pressUntilFocused(
      page,
      lang === 'ar' ? 'ArrowLeft' : 'ArrowRight',
      'tm-search-host [role="gridcell"][data-col="1"]',
    );
    const cell = await copy(page);
    expect(cell).not.toMatch(BIDI_CONTROLS);
    expect(cell.trim()).toBe(expected);
    await pasteFinds(page, 'customers', FIRST_CUSTOMER[lang].code);

    // --- The customer's details title ---
    await gridRows(page).first().locator('a').first().click();
    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toHaveText(expected);
    await heading.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
    });
    const title = await copy(page);
    expect(title).not.toMatch(BIDI_CONTROLS);
    expect(title.trim()).toBe(expected);
    await pasteFinds(page, 'customers', FIRST_CUSTOMER[lang].code);

    // --- The Parent picker's input of the Retail center, in edit mode: the group's name ---
    await copyFromParentPicker(page, text);
    await pasteFinds(page, 'centers', 'ACME');
  });
});

/**
 * Opens the Retail center in edit mode, copies its Parent picker's text,
 * which names the group, then cancels the edit.
 *
 * @param page - The signed-in page.
 * @param text - The project's texts.
 */
async function copyFromParentPicker(page: Page, text: AcmeText): Promise<void> {
  const client = await openReadingClient(page, '/1');
  const [id] = await queryIds(page, client, 'centers', "Code = 'BU-RTL'");
  await page.goto(`/1/centers/${id}`);
  await page.getByRole('button', { name: text.edit, exact: true }).click();
  const input = page.locator('[data-tm-field="ParentId"] input[role="combobox"]');
  await expect(input).not.toHaveValue('');
  const shown = await input.inputValue();
  await input.focus();
  await page.keyboard.press('ControlOrMeta+A');
  const picked = await copy(page);
  expect(picked).not.toMatch(BIDI_CONTROLS);
  expect(picked).toBe(shown);
  await page.getByRole('button', { name: text.cancel, exact: true }).click();
  await expect(page.getByRole('button', { name: text.edit, exact: true })).toBeVisible();
}
