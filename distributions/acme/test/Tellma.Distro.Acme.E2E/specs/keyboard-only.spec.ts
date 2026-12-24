// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect, test } from '../support/acme';
import { columnKeys } from '../support/entity';
import {
  SEARCH_TEXT,
  chooseMenuItem,
  codeOf,
  gridRows,
  highlighted,
  pressUntilFocused,
  rendered,
  searchField,
  settleRead,
  settled,
} from '../support/search';
import { closeHeld, holdPreferenceWrites } from '../support/shell';
import {
  IMPORT_CODES,
  TRANSFER_TEXT,
  importButton,
  importDialog,
  isPost,
} from '../support/transfer';

// The search page by keyboard alone (spec 0030 §6, §19): a printable key
// typed on the page searches, the arrows move the highlight from the field,
// Enter opens the highlighted row and Back returns to it, scrolled into
// view; from the header row, Alt+ArrowDown opens a column's filter and
// Escape returns to its header; the row-end header opens the column editor,
// whose handles reorder a column; and Space selects a row, whose Actions
// menu deactivates it and then activates it again. The column editor's
// preference writes are held, so the user's stored columns never change;
// the bulk write runs in the sandbox tenant, on a customer of the project's
// own, which the flow activates again however it ends.

/**
 * A text the sample customers hold, typed key by key: a name's word in
 * English; in Arabic a code's start, as the test runner types a letter off
 * the US layout as text input alone, with no key for the page to catch.
 */
const NAME_TERM: Readonly<Record<AcmeLanguage, string>> = {
  en: 'Trading',
  ar: 'C-02',
};

/** The sandbox customer each project deactivates and activates again, by its place in code order, so no two parallel runs touch one. */
const BULK_ROW: Readonly<Record<AcmeLanguage, number>> = { en: 30, ar: 32 };

test.describe('keyboard only', () => {
  test.beforeEach(async ({ page }) => {
    // A short window, so a highlight far down the page is scrolled into view.
    await page.setViewportSize({ width: 1440, height: 640 });
  });

  test('a key on the page searches, the arrows move the highlight, Enter opens it and Back returns to it', async ({
    page,
    lang,
    cast,
  }) => {
    await signInAs(page, cast.user);
    // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
    await warmUp(page, '/1');
    await settleRead(page, 'customers', () => page.goto('/1/customers?view=grid'));
    await expect(gridRows(page).first()).toBeVisible();

    // --- A key typed with focus on the page lands in the field and searches ---
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    const term = NAME_TERM[lang];
    await settleRead(page, 'customers', () => page.keyboard.type(term));
    await expect(searchField(page)).toBeFocused();
    await expect(searchField(page)).toHaveValue(term);
    await expect(gridRows(page).first()).toContainText(term);

    // --- Escape clears the text, and every customer shows again (from the page's memory or a read) ---
    await page.keyboard.press('Escape');
    await expect(searchField(page)).toHaveValue('');
    await expect.poll(() => codeOf(page, gridRows(page).first())).toBe('C-001');
    await settled(page);

    // --- ArrowDown from the field moves the highlight down the rows, far enough to scroll ---
    for (let press = 0; press < 25; press++) {
      await page.keyboard.press('ArrowDown');
    }
    // The row is read once the last key's move has rendered, never the row before it.
    await rendered(page);
    await expect(highlighted(page)).toHaveCount(1);
    await expect(highlighted(page)).toBeInViewport();
    const code = await codeOf(page, highlighted(page));
    const list = page.url();

    // --- Enter opens the highlighted row's details ---
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/1\/customers\/\d+/);
    await expect(page.locator('tm-details-host')).toBeVisible();

    // --- Back returns to the list, its highlight restored and in view ---
    await page.goBack();
    await expect(page).toHaveURL(list);
    await expect(highlighted(page)).toHaveCount(1);
    await expect.poll(() => codeOf(page, highlighted(page))).toBe(code);
    await expect(highlighted(page)).toBeInViewport();
  });

  test.describe('the header row and the column editor', () => {
    test.beforeEach(async ({ page, cast }) => {
      await signInAs(page, cast.user);
      // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
      await warmUp(page, '/1');
      await holdPreferenceWrites(page);
    });

    // The page closes while its writes are still held, so none reaches the user's stored preferences.
    test.afterEach(async ({ page }) => {
      await closeHeld(page);
    });

    // Quarantined: main and chunk-*.js ERR_ABORTED boot stall on the Linux runner, seen in chromium;
    // the app never boots, so the flow waits a minute for its read and fails with its page closed.
    test("Alt+ArrowDown opens a header's filter, and the editor's handles move a column @quarantine", async ({
      page,
      lang,
    }) => {
      await settleRead(page, 'customers', () => page.goto('/1/customers?view=grid'));
      await expect(gridRows(page).first()).toBeVisible();

      // --- Tab from the field reaches the results, one stop; ArrowUp reaches the first row, then the header row ---
      await searchField(page).focus();
      await pressUntilFocused(page, 'Tab', 'tm-search-host .tm-grid');
      await pressUntilFocused(page, 'ArrowUp', 'tm-search-host [role="columnheader"]');
      // The arrow toward the inline end: ArrowLeft right to left.
      await pressUntilFocused(
        page,
        lang === 'ar' ? 'ArrowLeft' : 'ArrowRight',
        'tm-search-host [role="columnheader"][data-key="Name"]',
      );

      // --- Alt+ArrowDown opens the column's filter; Escape closes it and returns to the header, on its filter button ---
      await page.keyboard.press('Alt+ArrowDown');
      await expect(page.locator('tm-column-filter')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('tm-column-filter')).toHaveCount(0);
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              document.activeElement?.closest<HTMLElement>('[role="columnheader"]')?.dataset['key'],
          ),
        )
        .toBe('Name');

      // --- End reaches the row-end header, whose Enter opens the column editor ---
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      const shown = page.locator('[data-tm-columns-shown]');
      await expect(shown).toBeVisible();

      // --- The first handle, Code's: Space picks it up, ArrowDown moves it after Name, Space drops it ---
      await pressUntilFocused(page, 'Tab', '[data-tm-columns-shown] .tm-reorder-list__handle');
      await page.keyboard.press('Space');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Space');
      await expect
        .poll(() => columnKeys(page))
        .toEqual(['Name', 'Code', 'CustomerType', 'Currency', 'CreditLimit', 'IsActive']);

      // --- Escape closes the editor ---
      await page.keyboard.press('Escape');
      await expect(shown).toHaveCount(0);
    });
  });

  test.describe('the selection', () => {
    /** The customers the flow deactivates, by their ids, once known: the ones its write carried. */
    let bulkIds: readonly number[] | null = null;
    /** The `Tellma-Client` header the app sends, which a direct call to the API needs. */
    let client: string | null = null;

    test.beforeEach(async ({ page, cast }) => {
      bulkIds = null;
      client = null;
      page.on('request', (request) => {
        client ??= request.headers()['tellma-client'] ?? null;
      });
      await signInAs(page, cast.admin);
      // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
      await warmUp(page, '/2');
    });

    // However the flow ends, its customer is active again.
    test.afterEach(async ({ page }) => {
      if (bulkIds !== null && client !== null) {
        const response = await page.context().request.post('/2/api/web/customers/activate', {
          headers: {
            'Content-Type': 'application/json',
            'Tellma-Client': client,
          },
          data: JSON.stringify({
            ids: bulkIds,
            returnEntities: false,
          }),
        });
        expect(response.ok(), `the customer is active again: ${response.status()}`).toBe(true);
      }
    });

    test('Space selects the highlighted row, and its Actions menu deactivates it, then activates it again', async ({
      page,
      lang,
    }) => {
      const text = SEARCH_TEXT[lang];
      // Inactive rows included, so the row stays in the results once deactivated.
      await settleRead(page, 'customers', () => page.goto('/2/customers?view=grid&inactive=1'));
      await expect(gridRows(page).first()).toBeVisible();

      // --- The project's own customer, highlighted from the field ---
      await searchField(page).focus();
      for (let press = 0; press <= BULK_ROW[lang]; press++) {
        await page.keyboard.press('ArrowDown');
      }
      // The row is read once the highlight shows on the flow's row, never the row before it. Its
      // aria-rowindex counts from 1 and the header row first.
      await expect(highlighted(page)).toHaveAttribute('aria-rowindex', String(BULK_ROW[lang] + 2));
      await expect(highlighted(page)).toHaveCount(1);
      // The row's key in the grid, and its id from its link to its details page.
      const bulkKey = await highlighted(page).getAttribute('data-tm-key');
      expect(bulkKey, "the highlighted row's key").not.toBeNull();
      const href = await highlighted(page).locator('a.tm-search-host__link').getAttribute('href');
      const id = Number(/\/customers\/(\d+)$/.exec(href ?? '')?.[1]);
      expect(id, "the highlighted row's id").toBeGreaterThan(0);

      for (const [action, verb] of [
        [text.deactivate, 'deactivate'],
        [text.activate, 'activate'],
      ] as const) {
        // --- Tab reaches the results, on the highlighted row (never the header's select-all); Space selects it ---
        await pressUntilFocused(page, 'Tab', 'tm-search-host .tm-grid');
        expect(
          await page.evaluate(
            () =>
              document.activeElement
                ?.closest('[role="row"]')
                ?.classList.contains('tm-grid__row--active') ?? false,
          ),
          'focus is on the highlighted row',
        ).toBe(true);
        await page.keyboard.press('Space');
        // One row selected: the count in English, the word for one in Arabic.
        await expect(page.locator('tm-search-host [data-tm-selection-count]')).toHaveText(
          text.oneSelected,
        );

        // --- Shift+Tab reaches the selection bar's Actions; Enter opens it, and the action runs ---
        await pressUntilFocused(page, 'Shift+Tab', 'tm-search-host [data-tm-selection-actions]');
        await page.keyboard.press('Enter');
        const written = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            new URL(response.url()).pathname === `/2/api/web/customers/${verb}`,
        );
        // From here on the clean-up reactivates the customer, however the flow ends: the one the
        // write carried, once it is known, so a wrong row never stays inactive.
        bulkIds = [id];
        await chooseMenuItem(page, action);
        const response = await written;
        bulkIds = (response.request().postDataJSON() as { ids?: number[] }).ids ?? bulkIds;
        expect(response.ok(), `the ${verb} write`).toBe(true);
        // The write carries the highlighted row alone.
        expect(response.request().postDataJSON()).toEqual(expect.objectContaining({ ids: [id] }));

        // --- The selection clears, and the page reads again, the row still highlighted ---
        await expect(page.locator('tm-search-host [data-tm-selection-count]')).toHaveCount(0);
        await settled(page);
        await expect(highlighted(page)).toHaveAttribute('data-tm-key', bulkKey!);
      }
      bulkIds = null;
    });
  });

  test.describe('an import', () => {
    // The page closes while its writes are held: a stored mode would start the next run's import on
    // Update, and its arrow would move past it.
    test.afterEach(async ({ page }) => {
      await closeHeld(page);
    });

    test('an import runs by keyboard alone, from the Export menu to Done', async ({
      page,
      lang,
      cast,
    }, testInfo) => {
      const text = TRANSFER_TEXT[lang];
      const code = IMPORT_CODES.keyboard[lang];
      // Export for import and Import need the customers' create-and-edit permission, which the
      // editor holds and the Arabic project's user, a sales representative, lacks.
      await signInAs(page, cast.editor);
      // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
      await warmUp(page, '/1');
      await holdPreferenceWrites(page);
      await settleRead(page, 'customers', () =>
        page.goto(`/2/customers?view=grid&q=${encodeURIComponent(code)}`),
      );
      await expect(gridRows(page)).toHaveCount(1);

      // --- Tab reaches Export; Enter opens its menu, and Export for import downloads the file ---
      await pressUntilFocused(page, 'Tab', 'tm-search-host [data-tm-export]');
      await page.keyboard.press('Enter');
      const download = page.waitForEvent('download');
      await chooseMenuItem(page, text.exportForImport);
      const file = testInfo.outputPath(`${code}.xlsx`);
      await (await download).saveAs(file);

      // --- Tab reaches Import; Enter opens the dialog ---
      await pressUntilFocused(page, 'Tab', 'tm-search-host [data-tm-import]');
      await page.keyboard.press('Enter');
      const dialog = importDialog(page);
      await expect(dialog).toHaveAttribute('data-step', 'file');

      // --- Tab reaches the drop zone, and Enter opens the file picker ---
      // The chooser is awaited before the Tabs, which open none: the browser intercepts the picker
      // only once that interception is on, and Enter's click on the file input follows at once.
      const chooser = page.waitForEvent('filechooser');
      await pressUntilFocused(page, 'Tab', 'tm-import-dialog tm-dropzone');
      await page.keyboard.press('Enter');
      await (await chooser).setFiles(file);
      await expect(dialog).toHaveAttribute('data-step', 'check');

      // --- Tab reaches the mode, and the arrows choose Update existing rows ---
      await pressUntilFocused(page, 'Tab', 'tm-import-dialog [data-tm-import-mode]');
      const update = dialog.getByRole('radio', { name: text.update });
      // Insert is checked first and Update comes next, so one ArrowDown checks it; the arrows
      // move by Up and Down alike in either direction. One press, never a loop that presses until
      // Update reads checked: the check renders a frame after the key, so an early read would
      // press again and move past it.
      await page.keyboard.press('ArrowDown');
      await expect(update).toBeChecked();

      // --- Tab reaches Import, and Enter imports: the customer's own values go back unchanged ---
      await pressUntilFocused(page, 'Tab', 'tm-import-dialog [data-tm-import-run]');
      const imported = page.waitForResponse((response) => isPost(response, 2, 'customers/import'));
      await page.keyboard.press('Enter');
      const response = await imported;
      expect(response.ok(), `the import: ${response.status()}`).toBe(true);

      // --- The result step; Tab reaches Done, and Enter closes the dialog, focus back on Import ---
      await expect(dialog).toHaveAttribute('data-step', 'result');
      await pressUntilFocused(page, 'Tab', 'tm-import-dialog [data-tm-import-done]');
      await page.keyboard.press('Enter');
      await expect(dialog).toHaveCount(0);
      await expect(importButton(page)).toBeFocused();
    });
  });
});
