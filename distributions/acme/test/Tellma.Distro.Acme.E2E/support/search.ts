// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { BrowserContext, Locator, Page } from '@playwright/test';
import { tmIsServerPath } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect } from './acme';

// The search page's parts, texts and probes, which the search flows share:
// the results and the controls of rows 1 and 2, a read's settling, the
// reads a flow sets off and the ones the page aborts, and the boxes the
// geometry flows compare. Acme's declarations give the pages their shape:
// the customers' columns, tiles, credit filter and created-by-me switch,
// the sales invoices' tabs, and the GL module's tree of centers.

/** The search pages' texts the flows match, in a project's language. */
export interface SearchText {
  /** The sales invoices' heading. */
  readonly invoices: string;
  /** The centers' heading. */
  readonly centers: string;
  /** The invoices' first tab, the default. */
  readonly tabAll: string;
  /** The invoices' tab of the open ones. */
  readonly tabOpen: string;
  /** The customers' credit filter, a radio group. */
  readonly credit: string;
  /** The credit filter's option of a high limit. */
  readonly creditHigh: string;
  /** The customers' switch of the rows the user created. */
  readonly createdByMe: string;
  /** The region's state when a filter or a search matches nothing. */
  readonly noMatches: string;
  /** The selection bar's Actions menu. */
  readonly actions: string;
  /** The Actions menu's Activate. */
  readonly activate: string;
  /** The Actions menu's Deactivate. */
  readonly deactivate: string;
  /** A tile's badge of an active row. */
  readonly active: string;
  /** The legend under a search tree. */
  readonly contextLegend: string;
}

/** The texts in each language, as the app's string packs and Acme's strings word them. */
export const SEARCH_TEXT: Readonly<Record<AcmeLanguage, SearchText>> = {
  en: {
    invoices: 'Sales invoices',
    centers: 'Centers',
    tabAll: 'All',
    tabOpen: 'Open',
    credit: 'Credit',
    creditHigh: 'High',
    createdByMe: 'Created by me',
    noMatches: 'No matches',
    actions: 'Actions',
    activate: 'Activate',
    deactivate: 'Deactivate',
    active: 'Active',
    contextLegend: 'Grey rows are ancestors of matches.',
  },
  ar: {
    invoices: 'فواتير المبيعات',
    centers: 'المراكز',
    tabAll: 'الكل',
    tabOpen: 'المفتوحة',
    credit: 'الائتمان',
    creditHigh: 'مرتفع',
    createdByMe: 'من إنشائي',
    noMatches: 'لا توجد نتائج مطابقة',
    actions: 'الإجراءات',
    activate: 'تنشيط',
    deactivate: 'إلغاء التنشيط',
    active: 'نشط',
    contextLegend: 'الصفوف الرمادية أصول للنتائج المطابقة.',
  },
};

/** The widths the search flows run at: a phone's, a tablet's (md), a laptop's (lg) and a desktop's (xl). */
export const SEARCH_WIDTHS = [390, 768, 992, 1440] as const;

/** A width the search flows run at. */
export type SearchWidth = (typeof SEARCH_WIDTHS)[number];

// --- The page's parts ---

/**
 * The search page's host.
 *
 * @param page - The page.
 * @returns Its locator.
 */
export function searchHost(page: Page): Locator {
  return page.locator('tm-search-host');
}

/**
 * The grid view's rendered data rows, in a flat grid or a tree grid.
 *
 * @param page - The page.
 * @returns Their locator.
 */
export function gridRows(page: Page): Locator {
  return page.locator('tm-search-host .tm-grid [role="rowgroup"] [role="row"]');
}

/**
 * The grid view's header of a column, in a flat grid or a tree grid.
 *
 * @param page - The page.
 * @param key - The column's key, such as `Code`.
 * @returns Its locator.
 */
export function columnHeader(page: Page, key: string): Locator {
  return page.locator(`tm-search-host .tm-grid [role="columnheader"][data-key="${key}"]`);
}

/**
 * The tiles view's rendered tiles.
 *
 * @param page - The page.
 * @returns Their locator.
 */
export function tiles(page: Page): Locator {
  return page.locator('tm-search-host tm-search-tiles [role="gridcell"]');
}

/**
 * The search field.
 *
 * @param page - The page.
 * @returns Its locator.
 */
export function searchField(page: Page): Locator {
  return page.locator('tm-search-page-field input[data-tm-search]');
}

/**
 * The results region, which is busy while a read runs.
 *
 * @param page - The page.
 * @returns Its locator.
 */
export function region(page: Page): Locator {
  return page.locator('tm-search-host .tm-search-host__region');
}

/**
 * The progress bar over the results, while it shows.
 *
 * @param page - The page.
 * @returns Its locator.
 */
export function progressBar(page: Page): Locator {
  return page.locator('tm-search-host .tm-search-host__progress[role="progressbar"]');
}

/**
 * How long a flow waits for the view toggle, whose code loads in a chunk of
 * its own once the first read answers: longer than a check's default, since
 * parallel workers on one machine slow that load.
 */
export const VIEW_TOGGLE_MS = 15_000;

/**
 * The view toggle, once its code has landed.
 *
 * @param page - The page.
 * @returns Its locator.
 */
export function viewToggle(page: Page): Locator {
  return page.locator('tm-search-host tm-segmented[data-tm-view]');
}

/**
 * A grid row's cell in a column.
 *
 * @param page - The page.
 * @param row - The row.
 * @param key - The column's key, such as `Code`.
 * @returns Its locator.
 */
export async function cellOf(page: Page, row: Locator, key: string): Promise<Locator> {
  const column = await columnHeader(page, key).getAttribute('data-col');
  return row.locator(`[role="gridcell"][data-col="${column}"]`);
}

/**
 * A grid row's code: the text of its cell in the Code column.
 *
 * @param page - The page.
 * @param row - The row.
 * @returns The code.
 */
export async function codeOf(page: Page, row: Locator): Promise<string> {
  return (await (await cellOf(page, row, 'Code')).innerText()).trim();
}

/**
 * The column keys the grid shows, in order.
 *
 * @param page - The page.
 * @returns The keys.
 */
export function columnKeys(page: Page): Promise<string[]> {
  return page
    .locator('tm-search-host .tm-grid [role="columnheader"][data-key]')
    .evaluateAll((headers) => headers.map((header) => header.getAttribute('data-key') ?? ''));
}

// --- Reads ---

/**
 * Whether a response answers a search page's read of an entity: its query,
 * or a browse tree's call by parent ids.
 *
 * @param url - The request's URL.
 * @param segment - The entity's segment, such as `customers`.
 * @returns True for such a read.
 */
export function isRead(url: URL, segment: string): boolean {
  return (
    url.pathname.endsWith(`/${segment}/query`) ||
    url.pathname.endsWith(`/${segment}/get-by-parent-ids`)
  );
}

/**
 * Runs an action that starts the page's read of an entity, then waits for
 * that read to settle: the server has answered and the results region is no
 * longer busy. A check of the rows that follows then sees the new rows,
 * however long the server took, and its own wait times only the render.
 *
 * @param page - The page.
 * @param segment - The entity's segment, such as `customers`.
 * @param action - The action that starts the read: a navigation, a click or a key.
 * @returns A promise that settles once the read has.
 */
export async function settleRead(
  page: Page,
  segment: string,
  action: () => Promise<unknown>,
): Promise<void> {
  // Listening starts before the action, so an answer that comes at once is not missed.
  const answered = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && isRead(new URL(response.url()), segment),
  );
  await action();
  await answered;
  await settled(page);
}

/**
 * Waits until the results region rests: no read runs and the progress bar's
 * hold is over, so a box or a scan measures the page at rest.
 *
 * @param page - The page.
 */
export async function settled(page: Page): Promise<void> {
  await expect(region(page)).not.toHaveAttribute('aria-busy', 'true');
  await expect(progressBar(page)).toHaveCount(0);
}

/** A read of an entity the app sent, as {@link recordReadSignals} saw it. */
export interface RecordedRead {
  /** The read's path. */
  readonly path: string;
  /** The read's body, as the app sent it. */
  readonly body: string;
  /** Whether the app aborted it through its signal. */
  readonly aborted: boolean;
  /** Whether its answer arrived. */
  readonly answered: boolean;
}

/**
 * Records, in every document of the context, each read of an entity's rows
 * the app sends through `fetch`, its body, whether the app aborted it
 * through its signal and whether its answer arrived: what the app itself
 * did, whatever the network did after.
 *
 * @param context - The context.
 * @param segment - The entity's segment, such as `customers`.
 * @returns A promise that settles once the recording is installed.
 */
export async function recordReadSignals(context: BrowserContext, segment: string): Promise<void> {
  await context.addInitScript((segment) => {
    const seen: {
      path: string;
      body: string;
      aborted: boolean;
      answered: boolean;
    }[] = [];
    (window as { __acmeReads?: typeof seen }).__acmeReads = seen;
    const fetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const request = input instanceof Request ? input : null;
      const path = new URL(request?.url ?? String(input), location.href).pathname;
      if (path.endsWith(`/${segment}/query`) || path.endsWith(`/${segment}/get-by-parent-ids`)) {
        const entry = {
          path,
          body: typeof init?.body === 'string' ? init.body : '',
          aborted: false,
          answered: false,
        };
        seen.push(entry);
        const signal = init?.signal ?? request?.signal;
        signal?.addEventListener('abort', () => (entry.aborted = true), {
          once: true,
        });
        const sent = fetch(input, init);
        sent.then(
          () => (entry.answered = true),
          () => undefined,
        );
        return sent;
      }
      return fetch(input, init);
    };
  }, segment);
}

/**
 * The reads {@link recordReadSignals} saw the page's current document send.
 *
 * @param page - The page.
 * @returns Each one, in the order the app sent them.
 */
export function recordedReads(page: Page): Promise<readonly RecordedRead[]> {
  return page.evaluate(
    () =>
      (window as { __acmeReads?: RecordedRead[] }).__acmeReads?.map((read) => ({
        ...read,
      })) ?? [],
  );
}

/**
 * The paths of the shell's own traffic, which runs whatever the page shows:
 * syncs, the inbox summary, the hub, the user's own reads and writes,
 * telemetry, and the session and distribution reads.
 */
const SHELL_TRAFFIC =
  /\/(?:client\/sync|inbox\/summary|users\/me\/|client-telemetry|distribution-info)|^\/(?:\d+\/hub|\d+\/blobs|bff)\//;

/** The query parameter that marks a barrier request as the flow's own. */
const BARRIER = 'e2e-barrier';

/**
 * Records the paths of the server requests the context's pages send from
 * now on for data: every server request but the shell's own traffic and the
 * files the rows name (a tile's picture is a file, not a read). The
 * service worker's own fetch of a page's request is that request again, so
 * only the pages' count.
 *
 * @param page - The page.
 * @returns The paths, as they are sent; a barrier shows as its token.
 */
export function recordDataRequests(page: Page): string[] {
  const paths: string[] = [];
  page.context().on('request', (request) => {
    if (request.serviceWorker() !== null) {
      return;
    }
    const url = new URL(request.url());
    if (url.searchParams.has(BARRIER)) {
      paths.push(`${BARRIER}:${url.searchParams.get(BARRIER)}`);
    } else if (tmIsServerPath(url.pathname) && !SHELL_TRAFFIC.test(url.pathname)) {
      paths.push(url.pathname);
    }
  });
  return paths;
}

/**
 * The data requests {@link recordDataRequests} recorded before a barrier: a
 * request the page sends now, which the browser reports after every request
 * the page sent before it. So a read an earlier action set off is among
 * them, however late its report.
 *
 * @param page - The page.
 * @param paths - The recorded paths.
 * @returns The paths recorded before the barrier, the earlier barriers left out.
 */
export async function requestsBeforeBarrier(page: Page, paths: string[]): Promise<string[]> {
  const token = Math.random().toString(36).slice(2);
  await page.evaluate(
    (url) => fetch(url).then((response) => response.text()),
    `/api/distribution-info?${BARRIER}=${token}`,
  );
  const marker = `${BARRIER}:${token}`;
  await expect.poll(() => paths.includes(marker)).toBe(true);
  return paths.slice(0, paths.indexOf(marker)).filter((path) => !path.startsWith(`${BARRIER}:`));
}

// --- Keys ---

/** The most Tab or arrow presses a flow spends reaching a control before it fails. */
const MAX_PRESSES = 40;

/**
 * Presses a key until an element matching a selector holds focus, or fails
 * after {@link MAX_PRESSES} presses.
 *
 * @param page - The page.
 * @param key - The key, such as `Tab`.
 * @param selector - The element focus must reach, matched by `closest`.
 */
export async function pressUntilFocused(page: Page, key: string, selector: string): Promise<void> {
  const reached = (): Promise<boolean> =>
    page.evaluate((selector) => document.activeElement?.closest(selector) != null, selector);
  for (let press = 0; press < MAX_PRESSES && !(await reached()); press++) {
    await page.keyboard.press(key);
  }
  expect(await reached(), `${key} reaches ${selector}`).toBe(true);
}

/**
 * Presses ArrowDown in an open menu until its item of a name holds focus,
 * then presses Enter on it.
 *
 * @param page - The page.
 * @param name - The item's name.
 */
export async function chooseMenuItem(page: Page, name: string): Promise<void> {
  const focused = (): Promise<string> =>
    page.evaluate(
      () => document.activeElement?.closest('[role^="menuitem"]')?.textContent?.trim() ?? '',
    );
  await expect(page.getByRole('menu')).toBeVisible();
  for (let press = 0; press < MAX_PRESSES && (await focused()) !== name; press++) {
    await page.keyboard.press('ArrowDown');
  }
  expect(await focused(), `the menu's ${name}`).toBe(name);
  await page.keyboard.press('Enter');
}

/**
 * The grid row the highlight is on.
 *
 * @param page - The page.
 * @returns Its locator.
 */
export function highlighted(page: Page): Locator {
  return page.locator('tm-search-host .tm-grid [role="row"].tm-grid__row--active');
}

// --- Boxes ---

/** A control's box, rounded to the pixel, or `null` while the control is not in the page. */
export type ControlBox = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
} | null;

/**
 * The controls of rows 1 and 2 whose boxes never move, by name: the title,
 * the tabs, the search field and the Filters button in row 1; Refresh, the
 * pager and the view toggle in the trailing group of row 2. The leading
 * group is left out: the selection bar takes its place while rows are
 * selected.
 */
const FIXED_CONTROLS = {
  title: 'tm-search-host h1',
  tabs: 'tm-search-host [tmpagetitleextra]',
  field: 'tm-search-host tm-search-page-field',
  filters: 'tm-search-host [data-tm-filters]',
  refresh: 'tm-search-host [data-tm-refresh]',
  pager: 'tm-search-host tm-pager',
  view: 'tm-search-host tm-segmented[data-tm-view]',
} as const;

/** The name of a control {@link controlBoxes} measures. */
export type FixedControl = keyof typeof FIXED_CONTROLS;

/**
 * The boxes of the controls of rows 1 and 2 that never move, by name, each
 * the first visible element its selector matches.
 *
 * @param page - The page.
 * @returns The boxes.
 */
export function controlBoxes(page: Page): Promise<Readonly<Record<FixedControl, ControlBox>>> {
  return page.evaluate((controls) => {
    const found: Record<string, ControlBox> = {};
    for (const [name, selector] of Object.entries(controls)) {
      const element = [...document.querySelectorAll(selector)].find((match) =>
        match.checkVisibility(),
      );
      const box = element?.getBoundingClientRect();
      found[name] =
        box === undefined
          ? null
          : {
              x: Math.round(box.x),
              y: Math.round(box.y),
              width: Math.round(box.width),
              height: Math.round(box.height),
            };
    }
    return found as Record<FixedControl, ControlBox>;
  }, FIXED_CONTROLS);
}

/**
 * Waits until every finite animation on the page has finished, so a popup
 * that fades in is measured or scanned as it rests. An endless one, such as
 * the skeleton's shimmer or the progress bar's sweep, never finishes, so it
 * is left running.
 *
 * @param page - The page.
 */
export async function animationsFinished(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
}
