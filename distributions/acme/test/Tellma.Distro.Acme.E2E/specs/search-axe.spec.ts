// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page, Route } from '@playwright/test';
import { expectNoAxeViolations, fakeProblem, signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { animationsFinished } from '../support/entity';
import {
  SEARCH_TEXT,
  cellOf,
  gridRows,
  isRead,
  progressBar,
  searchField,
  settleRead,
  settled,
  tiles,
} from '../support/search';
import { closeHeld, holdPreferenceWrites } from '../support/shell';

// The search page under axe (spec 0030 §5.3, §19 WCAG AA): in the light and
// the dark theme, and in each project's direction, the page passes in each
// of its states (the first load's skeleton, the rows, a reload over them, no
// data, no matches, an invalid filter, a calculation error and a failed
// read), with each of its popups open (the Filters popup, a column's
// filter, the column editor, the tabs' menu and a row's context menu), in
// selection mode with the Actions menu open, as a search tree and as tiles.
// The states a server cannot be asked for are answered in the browser: the
// empty page, the calculation error and the failure.

/** The themes. */
const THEMES = ['light', 'dark'] as const;

/**
 * Scans the page once every animation has finished, so a popup that fades
 * in is scanned as it rests.
 *
 * @param page - The page.
 */
async function scan(page: Page): Promise<void> {
  await animationsFinished(page);
  await expectNoAxeViolations(page);
}

/**
 * Scans the page with an overlay open, then closes it with Escape.
 *
 * @param page - The page.
 * @param overlay - The open overlay, to wait for before the scan and after Escape.
 */
async function scanThenClose(page: Page, overlay: Locator): Promise<void> {
  await expect(overlay).toBeVisible();
  await scan(page);
  await page.keyboard.press('Escape');
  await expect(overlay).toBeHidden();
}

/**
 * The fragment of a search page's address that carries an advanced filter.
 *
 * @param filter - The filter's Queryex text.
 * @returns The fragment, `#` included.
 */
function advanced(filter: string): string {
  return `#d=${Buffer.from(JSON.stringify({ filter })).toString('base64url')}`;
}

/** The state a read's failure or an empty result shows in the region. */
const STATE = 'tm-search-host tm-search-state, tm-search-host tm-error-state';

/**
 * The state the region shows: the first of {@link STATE}'s elements in view,
 * as a search state may hold an error state of its own.
 *
 * @param page - The page.
 * @returns Its locator.
 */
function shownState(page: Page): Locator {
  return page.locator(STATE).filter({ visible: true }).first();
}

test.describe('the search page under axe', () => {
  for (const theme of THEMES) {
    test.describe(theme, () => {
      test.use({ colorScheme: theme });

      test.beforeEach(async ({ page, cast }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await signInAs(page, cast.user);
        // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
        await warmUp(page, '/1');
        await holdPreferenceWrites(page);
      });

      // The page closes while its writes are still held, so none reaches the user's stored preferences.
      test.afterEach(async ({ page }) => {
        await closeHeld(page);
      });

      test('the first load, the rows, a reload, no data, no matches, an invalid filter, a calculation error and a failure pass axe', async ({
        page,
        lang,
      }) => {
        const text = SEARCH_TEXT[lang];
        // --- The first load: the skeleton under the drawn headers, the read held ---
        const reads = (url: URL): boolean => isRead(url, 'customers');
        const held: Route[] = [];
        let holding = true;
        await page
          .context()
          .route(reads, (route) => (holding ? void held.push(route) : route.fallback()));
        await page.goto('/1/customers?view=grid');
        await expect(page.locator('tm-search-host [data-tm-skeleton]')).toBeVisible();
        await scan(page);
        holding = false;
        await Promise.all(held.splice(0).map((route) => route.fallback()));

        // --- The rows ---
        await expect(gridRows(page).first()).toBeVisible();
        await settled(page);
        await scan(page);

        // --- A reload: the held rows under the progress bar, the next read held ---
        holding = true;
        await searchField(page).fill('Trading');
        await expect(progressBar(page)).toBeVisible();
        await scan(page);
        holding = false;
        await Promise.all(held.splice(0).map((route) => route.fallback().catch(() => undefined)));
        await settled(page);

        // --- No matches ---
        await settleRead(page, 'customers', () => searchField(page).fill('zzzz'));
        await expect(shownState(page)).toContainText(text.noMatches);
        await scan(page);

        // --- An invalid advanced filter ---
        await page.goto(`/1/customers?view=grid${advanced('NoSuchColumn = 1')}`);
        await expect(shownState(page)).toContainText(text.invalidFilter);
        await scan(page);

        // --- No data: the server's page, emptied in the browser ---
        const empty = async (route: Route): Promise<void> => {
          const response = await route.fetch();
          const body = (await response.json()) as {
            rows: { rows: unknown[] };
            count?: number;
          };
          body.rows.rows = [];
          body.count = 0;
          await route.fulfill({ response, json: body });
        };
        await page.context().route(reads, empty);
        await page.goto('/1/customers?view=grid');
        await expect(shownState(page)).toContainText(text.noData);
        await scan(page);
        await page.context().unroute(reads, empty);

        // --- A calculation error ---
        const arithmetic = await fakeProblem(page, 'web/customers/query', {
          status: 422,
          code: 'validation',
          extensions: {
            errors: [
              {
                code: 'Query.ArithmeticFailed',
                arguments: { reason: 'divide-by-zero' },
              },
            ],
          },
        });
        await page.goto('/1/customers?view=grid');
        await expect(shownState(page)).toContainText(text.calculation);
        await scan(page);
        await arithmetic();

        // --- A failed read ---
        const failure = await fakeProblem(page, 'web/customers/query', {
          status: 500,
          code: 'internal-error',
        });
        await page.goto('/1/customers?view=grid');
        await expect(shownState(page)).toContainText(text.failed);
        await scan(page);
        await failure();
      });

      test('the popups, the tabs menu, a row context menu and the selection pass axe', async ({
        page,
      }) => {
        await settleRead(page, 'customers', () => page.goto('/1/customers?view=grid'));
        await expect(gridRows(page).first()).toBeVisible();

        // --- The Filters popup, a column's filter and the column editor ---
        await page.locator('tm-search-host [data-tm-filters]').click();
        await scanThenClose(page, page.locator('[data-tm-filters-apply]'));
        await page.locator('tm-search-host [data-tm-filter][data-key="Name"]').click();
        await scanThenClose(page, page.locator('tm-column-filter'));
        await page.locator('tm-search-host [data-tm-columns]').click();
        await scanThenClose(page, page.locator('[data-tm-columns-shown]'));

        // --- A row's context menu, from a right-click on its code ---
        await (await cellOf(page, gridRows(page).first(), 'Code')).click({ button: 'right' });
        await scanThenClose(page, page.getByRole('menu'));

        // --- The selection bar, with its Actions menu open ---
        await gridRows(page).first().locator('[data-tm-checkcell] [role="checkbox"]').click();
        await expect(page.locator('tm-search-host [data-tm-selection-count]')).toBeVisible();
        await scan(page);
        await page.locator('tm-search-host [data-tm-selection-actions]').click();
        await scanThenClose(page, page.getByRole('menu'));

        // --- The sales invoices' tabs as a menu button at md, its menu open ---
        await page.setViewportSize({ width: 768, height: 900 });
        await settleRead(page, 'sales-invoices', () => page.goto('/1/sales-invoices'));
        await page.locator('tm-search-host tm-search-tabs-menu [data-tm-tabs]').click();
        await scanThenClose(page, page.getByRole('menu'));
      });

      // Quarantined: chunk-*.js ERR_ABORTED boot stall on the Linux runner, seen in chromium-ar.
      test('a search tree and the tiles pass axe @quarantine', async ({ page }) => {
        // --- The centers' search tree, its ancestors muted ---
        await settleRead(page, 'centers', () => page.goto('/1/centers?q=SL-RTL-JED'));
        await expect(page.locator('tm-search-host [data-tm-tree-legend]')).toBeVisible();
        await scan(page);

        // --- The customers' tiles ---
        await settleRead(page, 'customers', () => page.goto('/1/customers?view=tiles'));
        await expect(tiles(page).first()).toBeVisible();
        await expect(tiles(page).first().locator('.tm-tiles__image tm-image')).toBeVisible();
        await scan(page);
      });
    });
  }
});
