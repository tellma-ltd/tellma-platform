// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { BrowserContext, Locator, Page, Request } from '@playwright/test';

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
  /** The region's state when the entity has no rows at all. */
  readonly noData: string;
  /** What a tree says to a reader who may see none of its roots. */
  readonly noRoots: string;
  /** That state's button, which shows the records as a list. */
  readonly switchToList: string;
  /** The selection bar's count of one selected row, at the wider widths. */
  readonly oneSelected: string;
  /** The region's state when the address's filter expression is not valid. */
  readonly invalidFilter: string;
  /** The region's state when a column or filter fails to calculate. */
  readonly calculation: string;
  /** The heading of the error view the region shows when the read fails otherwise. */
  readonly failed: string;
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
    noData: 'Nothing here yet',
    noRoots: 'No items are visible in this tree.',
    switchToList: 'Switch to List',
    oneSelected: '1 item selected',
    invalidFilter: 'This filter expression is not valid',
    calculation: "A column or filter can't be calculated for some rows",
    failed: 'Something went wrong',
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
    noData: 'لا يوجد شيء هنا بعد',
    noRoots: 'لا توجد عناصر ظاهرة في هذه الشجرة.',
    switchToList: 'التبديل إلى القائمة',
    oneSelected: 'عنصر واحد محدد',
    invalidFilter: 'تعبير التصفية هذا غير صالح',
    calculation: 'يتعذّر حساب عمود أو عامل تصفية لبعض الصفوف',
    failed: 'حدث خطأ ما',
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

/**
 * Waits until the page has rendered what the keys before it changed. A key
 * moves the highlight at once, but the page renders the move a moment later,
 * so a read of {@link highlighted} right after the last key can find the
 * row before it, where a busy runner answers the read first. Call it after
 * a run of keys and before reading the row the run left highlighted.
 *
 * @param page - The page.
 * @returns A promise that settles once the page has rendered.
 */
export async function rendered(page: Page): Promise<void> {
  // The app schedules its render on the first of a timeout and an animation
  // frame. Both were queued before this script ran, so they run ahead of its
  // own frame and the timeout that frame queues.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => setTimeout(resolve, 0));
      }),
  );
}

/** How long no script may be on its way before {@link preloadLanded} takes a preload as landed. */
const PRELOAD_QUIET_MS = 300;

/**
 * Runs an action that preloads a route at idle, such as the highlight's move
 * onto a row, and waits until the preload has landed: the page has been idle
 * once, which starts the preload, then no script it fetched is still on its
 * way and none has started for {@link PRELOAD_QUIET_MS}, and the page has
 * been idle once more, which evaluates the last of them. A route's chunks
 * arrive in waves, each the imports of the one before, so a fixed number of
 * idle periods can end between two waves on a loaded machine.
 *
 * @param page - The page.
 * @param act - The action, such as a key press.
 * @returns A promise that settles once the preload has landed.
 */
export async function preloadLanded(page: Page, act: () => Promise<void>): Promise<void> {
  const idle = (): Promise<void> =>
    page.evaluate(() => new Promise<void>((resolve) => requestIdleCallback(() => resolve())));
  // --- The page's scripts on their way, and when the last one started or arrived ---
  const pending = new Set<Request>();
  let lastAt = Date.now();
  const started = (request: Request): void => {
    if (request.resourceType() === 'script') {
      pending.add(request);
      lastAt = Date.now();
    }
  };
  const ended = (request: Request): void => {
    if (pending.delete(request)) {
      lastAt = Date.now();
    }
  };
  page.on('request', started);
  page.on('requestfinished', ended);
  page.on('requestfailed', ended);
  try {
    await act();
    // The preload's idle callback was queued first, so it has run, and sent its first imports, once this one has.
    await idle();
    lastAt = Math.max(lastAt, Date.now());
    await expect
      .poll(() => pending.size === 0 && Date.now() - lastAt >= PRELOAD_QUIET_MS, {
        message: 'the preloaded scripts have landed',
        intervals: [50],
      })
      .toBe(true);
  } finally {
    page.off('request', started);
    page.off('requestfinished', ended);
    page.off('requestfailed', ended);
  }
  await idle();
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
 * selected. Below sm, Refresh and the view toggle fold into the leading
 * group's More, and the pager leaves while rows are selected, so their
 * boxes are `null` then.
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

/** Where the selection bar sits in the toolbar's leading slot, to a tenth of a pixel. */
export interface SelectionBarPlace {
  /** The slot's gap between its items. */
  readonly gap: number;
  /** How far the count starts after the slot's start, past its padding, in the page's direction. */
  readonly start: number;
  /** The space from the count to Actions, and from Actions to Clear selection. */
  readonly spaces: readonly number[];
}

/**
 * Where the selection bar sits in the toolbar's leading slot, while rows are
 * selected: it takes the leading group's place, so its count starts at the
 * slot's start and its controls stand one gap apart.
 *
 * @param page - The page, rows selected.
 * @returns The bar's place.
 */
export function selectionBarPlace(page: Page): Promise<SelectionBarPlace> {
  return page.evaluate(() => {
    const slot = document.querySelector('tm-search-host .tm-page-header__toolbar-start')!;
    const style = getComputedStyle(slot);
    const rtl = style.direction === 'rtl';
    const box = slot.getBoundingClientRect();
    const px = (value: string): number => Number.parseFloat(value) || 0;
    // The slot's content edge at its inline start.
    const edge = rtl
      ? box.right - px(style.borderRightWidth) - px(style.paddingRight)
      : box.left + px(style.borderLeftWidth) + px(style.paddingLeft);
    const [count, actions, clear] = ['count', 'actions', 'clear'].map((part) =>
      slot.querySelector(`[data-tm-selection-${part}]`)!.getBoundingClientRect(),
    ) as [DOMRect, DOMRect, DOMRect];
    const tenth = (value: number): number => Math.round(value * 10) / 10;
    const space = (before: DOMRect, after: DOMRect): number =>
      tenth(rtl ? before.left - after.right : after.left - before.right);
    return {
      gap: tenth(px(style.columnGap)),
      start: tenth(rtl ? edge - count.right : count.left - edge),
      spaces: [space(count, actions), space(actions, clear)],
    };
  });
}
