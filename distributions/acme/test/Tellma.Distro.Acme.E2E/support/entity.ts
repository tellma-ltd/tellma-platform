// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type BrowserContext, type Locator, type Page, type Route, expect } from '@playwright/test';
import { tmIsServerPath } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, type AcmeTestOutcome, leaveHeldWrites, quietDepartures } from './acme';

// The entity model's facts the entity flows share: the search page's parts
// that host the expression editor, the path tree picker and the column
// filters, their texts in each project's language, the hold on the
// expression checks, the record of the requests the app aborts, the
// tenant's API as the app calls it, and the hold on the user's preference
// and locale writes, which keeps a flow that changes the shown columns or
// the language from changing the shared principal's stored state.

// --- Texts ---

/** The entity parts' texts the flows match, in a project's language. */
export interface EntityText {
  /** The status line once a check found no problem. */
  readonly noProblems: string;
  /** The status line while a check runs. */
  readonly checking: string;
}

/** The texts in each language, as the app's string packs word them. */
export const ENTITY_TEXT: Readonly<Record<AcmeLanguage, EntityText>> = {
  en: {
    noProblems: 'No problems',
    checking: 'Checking…',
  },
  ar: {
    noProblems: 'لا توجد مشكلات',
    checking: 'جارٍ التحقق…',
  },
};

/** The bidirectional control characters no text may hold: ALM, LRM, RLM, the embeddings, overrides and isolates. */
export const BIDI_CONTROLS = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;

/** The first customer by code, as each language's display name and Name column read it. */
export const FIRST_CUSTOMER: Readonly<
  Record<AcmeLanguage, { readonly code: string; readonly name: string }>
> = {
  en: { code: 'C-001', name: 'Al Noor Trading' },
  ar: { code: 'C-001', name: 'النور للتجارة' },
};

// --- The search page ---

/**
 * The rendered data rows of the page's search grid, a flat list's or a tree's.
 *
 * @param page - The page.
 * @returns The rows.
 */
export function gridRows(page: Page): Locator {
  return page.locator('tm-search-host [role="row"]:has([role="gridcell"])');
}

/**
 * The search grid's column headers.
 *
 * @param page - The page.
 * @returns The headers.
 */
export function columnHeaders(page: Page): Locator {
  return page.locator('tm-search-host [role="columnheader"][data-key]');
}

/**
 * The keys of the search grid's columns, in their order.
 *
 * @param page - The page.
 * @returns The keys.
 */
export function columnKeys(page: Page): Promise<string[]> {
  return columnHeaders(page).evaluateAll((headers) =>
    headers.map((header) => header.getAttribute('data-key')!),
  );
}

/**
 * Runs an action that starts the search page's read of an entity in tenant 1, then
 * waits for that read to settle: the server's answer has arrived and the
 * results region is no longer busy.
 *
 * @param page - The page.
 * @param segment - The entity's segment, such as `customers`.
 * @param action - The action that starts the read.
 * @returns The read's response status.
 */
export async function settleSearch(
  page: Page,
  segment: string,
  action: () => Promise<unknown>,
): Promise<number> {
  // Listening starts before the action, so an answer that comes at once is not missed. A list
  // reads with `query`; a tree reads its level with a read of its own.
  const answered = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.startsWith(`/1/api/web/${segment}/`),
  );
  await action();
  const status = (await answered).status();
  // The rows render once the answer is parsed; a starved machine may take a while.
  await expect(page.locator('tm-search-host .tm-search-host__region')).not.toHaveAttribute(
    'aria-busy',
    'true',
    { timeout: 15_000 },
  );
  return status;
}

/**
 * Opens the search page's column editor from its Columns button.
 *
 * @param page - The page, with the search grid shown.
 * @returns The editor's body.
 */
export async function openColumnEditor(page: Page): Promise<Locator> {
  const editor = page.locator('tm-search-columns-form');
  const button = page.locator('tm-search-host [data-tm-columns]');
  // The button is active exactly while the editor is open.
  await openPanel(
    button,
    () => button.evaluate((element) => element.classList.contains('tm-grid-header-action--active')),
    editor.locator('tm-path-picker [role="tree"]'),
  );
  return editor;
}

/**
 * How long a press waits for its panel's content before the panel's state is
 * read again: long enough for a cold boot, where the panel's chunks queue
 * behind the service worker's prefetch.
 */
const PANEL_CONTENT_TIMEOUT = 15_000;

/**
 * Opens a search page panel that loads from a chunk of its own, and waits
 * for its content. Each button toggles its panel, so a press on a panel that
 * is open, or opening while its content renders, would close it: the button
 * is pressed only while the page says the panel is closed, and a press then
 * waits for the panel's content, not for a timer, before the state is read
 * again. A press while the chunk loads replaces the one before, so pressing
 * a panel the page still reads as closed never closes it; a press the page
 * took before it was ready leaves the panel closed, and is pressed again.
 * The panel counts as open once it has settled: two frames after its
 * content shows, the page still holds it open and its content still shows.
 *
 * @param button - The button.
 * @param open - Whether the page holds the panel open: read before every press.
 * @param shown - A part of the open panel's content.
 */
async function openPanel(
  button: Locator,
  open: () => Promise<boolean>,
  shown: Locator,
): Promise<void> {
  await expect(async () => {
    if (!(await open())) {
      await button.click();
    }
    await expect(shown).toBeVisible({ timeout: PANEL_CONTENT_TIMEOUT });
    // --- Settled: two frames on, a later press or render has not closed it ---
    await button.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    expect(await open(), 'the panel is still open').toBe(true);
    // One check, no wait: a panel gone by now throws at once, so toPass presses again.
    expect(await shown.isVisible(), "the panel's content still shows").toBe(true);
  }).toPass({ timeout: 2 * PANEL_CONTENT_TIMEOUT });
}

/**
 * Opens the column editor's form for a typed expression.
 *
 * @param editor - The column editor's body.
 * @returns The expression editor's parts.
 */
export async function openExpressionForm(editor: Locator): Promise<ExpressionEditorParts> {
  await editor.locator('[data-tm-columns-add-expression]').click();
  const parts = expressionEditor(editor.locator('[data-tm-columns-form]'));
  await expect(parts.textarea).toBeVisible();
  return parts;
}

/**
 * A field's item in the column editor's tree, by its path.
 *
 * @param editor - The column editor's body.
 * @param key - The path, such as `CreditLimit`.
 * @returns The tree item.
 */
export function treeItem(editor: Locator, key: string): Locator {
  return editor.locator(`tm-path-picker li[role="treeitem"][data-key="${key}"]`);
}

/**
 * Opens the search page's Filters popup, with Advanced unfolded on its filter expression.
 *
 * @param page - The page, with the search header shown.
 * @returns The popup's body.
 */
export async function openFilters(page: Page): Promise<Locator> {
  const filters = page.locator('tm-search-filters-form');
  const button = page.locator('tm-search-host [data-tm-filters]');
  const advanced = filters.locator('[data-tm-filters-advanced]');
  await openPanel(
    button,
    async () => (await button.getAttribute('aria-expanded')) === 'true',
    advanced,
  );
  // Advanced, which holds the filter expression, is folded unless an expression applies.
  if ((await advanced.getAttribute('aria-expanded')) !== 'true') {
    await advanced.click();
  }
  await expect(filters.locator('tm-expression-editor textarea')).toBeVisible({
    timeout: PANEL_CONTENT_TIMEOUT,
  });
  return filters;
}

/**
 * Opens a column's filter from its header's filter button.
 *
 * @param page - The page, with the column shown.
 * @param key - The column's key, such as `CreditLimit`.
 * @returns The filter's popover panel.
 */
export async function openColumnFilter(page: Page, key: string): Promise<Locator> {
  const panel = page.locator('.tm-popover__panel:has(tm-column-filter)');
  // The button's active state also means a filter applies, so the panel's own presence says it is
  // open: its body is created as it opens.
  await openPanel(
    page.locator(`tm-search-host [data-tm-filter][data-key="${key}"]`),
    async () => (await panel.count()) > 0,
    panel.locator('tm-column-filter'),
  );
  return panel;
}

// --- The expression editor ---

/** An expression editor's parts. */
export interface ExpressionEditorParts {
  /** The editor's host. */
  readonly host: Locator;
  /** The textarea the user edits. */
  readonly textarea: Locator;
  /** The mirror that draws the tokens. */
  readonly mirror: Locator;
  /** The status line's text. */
  readonly status: Locator;
  /** The status line's count of further problems, which opens their list. */
  readonly more: Locator;
}

/**
 * An expression editor's parts.
 *
 * @param scope - What holds the editor.
 * @returns The parts.
 */
export function expressionEditor(scope: Locator): ExpressionEditorParts {
  const host = scope.locator('tm-expression-editor');
  return {
    host,
    textarea: host.locator('textarea.tm-expression-editor__input'),
    mirror: host.locator('pre.tm-expression-editor__mirror'),
    status: host.locator('.tm-expression-editor__status-text'),
    more: host.locator('.tm-expression-editor__more'),
  };
}

/**
 * Replaces an editor's text, then waits until the check of the new text has
 * answered and the status line shows its outcome.
 *
 * @param page - The page.
 * @param parts - The editor's parts.
 * @param text - The new text.
 * @param lang - The project's language.
 */
export async function fillChecked(
  page: Page,
  parts: ExpressionEditorParts,
  text: string,
  lang: AcmeLanguage,
): Promise<void> {
  // The check starts after a pause, so the status line reads the old outcome until its answer lands.
  const answered = page.waitForResponse((response) => isDiscover(new URL(response.url())));
  await parts.textarea.fill(text);
  await answered;
  await expect(parts.status).not.toHaveText(ENTITY_TEXT[lang].checking);
}

/** Whether a URL calls the expression check. */
export function isDiscover(url: URL): boolean {
  return url.pathname.endsWith('/queryex/discover');
}

/** A hold on the expression checks a context's pages send. */
export interface DiscoverHold {
  /** The checks held so far, each with the text its body carried, in the order they were sent. */
  held(): readonly { readonly body: string }[];
  /** Lets one held check go on to the server. */
  pass(index: number): Promise<void>;
  /** Lets every held check go on, and every later one pass. */
  release(): Promise<void>;
}

/**
 * Holds every expression check (`queryex/discover`) the context's pages
 * send, unanswered, until the flow lets it go. The route is the context's,
 * so it sees the checks the service worker passes on.
 *
 * @param context - The context.
 * @returns The hold.
 */
export async function holdDiscover(context: BrowserContext): Promise<DiscoverHold> {
  const held: { readonly route: Route; readonly body: string }[] = [];
  let holding = true;
  await context.route(isDiscover, async (route) => {
    if (!holding) {
      await route.fallback();
      return;
    }
    held.push({ route, body: route.request().postData() ?? '' });
  });
  return {
    held: () => held.map(({ body }) => ({ body })),
    // A check the page aborted has no request left to continue; that is not the flow's failure.
    pass: (index) => held[index]!.route.fallback().catch(() => undefined),
    release: async () => {
      holding = false;
      await Promise.all(held.map(({ route }) => route.fallback().catch(() => undefined)));
    },
  };
}

/** A request the app sent with an abort signal, as {@link recordAborts} saw it. */
export interface RecordedFetch {
  /** The request's path. */
  readonly path: string;
  /** Whether the app aborted it. */
  readonly aborted: boolean;
}

/**
 * Records, in every document of the context, each `fetch` the app sends
 * whose path ends with a suffix, and whether the app aborted it through its
 * signal: what the app itself did, whatever the network did after.
 *
 * @param context - The context.
 * @param suffix - The path suffix, such as `/queryex/discover`.
 * @returns A promise that settles once the recording is installed.
 */
export async function recordAborts(context: BrowserContext, suffix: string): Promise<void> {
  await context.addInitScript((suffix) => {
    const seen: { path: string; aborted: boolean }[] = [];
    (window as { __acmeFetches?: typeof seen }).__acmeFetches = seen;
    const fetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const request = input instanceof Request ? input : null;
      const path = new URL(request?.url ?? String(input), location.href).pathname;
      if (path.endsWith(suffix)) {
        const entry = { path, aborted: false };
        seen.push(entry);
        const signal = init?.signal ?? request?.signal;
        signal?.addEventListener('abort', () => (entry.aborted = true), { once: true });
      }
      return fetch(input, init);
    };
  }, suffix);
}

/**
 * The fetches {@link recordAborts} saw the page's current document send.
 *
 * @param page - The page.
 * @returns Each one, in the order the app sent them.
 */
export function recordedFetches(page: Page): Promise<readonly RecordedFetch[]> {
  return page.evaluate(
    () =>
      (window as { __acmeFetches?: RecordedFetch[] }).__acmeFetches?.map((f) => ({ ...f })) ?? [],
  );
}

// --- Requests ---

/**
 * The paths of the shell's own traffic, which runs whatever page shows:
 * syncs, the inbox's and the assignments' summaries that feed the bell, the
 * hub, the user's own writes, telemetry, and the session and distribution
 * reads, and the files the rows name (a tile's picture is a file, not a
 * read). The shell's specs pin it.
 */
const SHELL_TRAFFIC =
  /\/(?:client\/sync|inbox\/summary|assignments\/summary|users\/me\/|client-telemetry|distribution-info)|^\/(?:\d+\/hub|\d+\/blobs|bff)\//;

/** The barrier request's URL, less its token: a read of the distribution's facts, marked as the flow's. */
const BARRIER = '/api/distribution-info?e2e-barrier=';

/**
 * Records the paths of the requests the context's pages send from now on
 * for entity data or metadata: every server request but the shell's own
 * traffic and the rows' files, and every read of the Entities chunk. The service worker's own
 * fetch of a page's request is that request again, so only the pages'
 * count.
 *
 * @param page - The page.
 * @returns The paths, as they are sent.
 */
export function recordEntityReads(page: Page): string[] {
  const paths: string[] = [];
  page.context().on('request', (request) => {
    const url = new URL(request.url());
    if (request.serviceWorker() !== null) {
      return;
    }
    if (url.searchParams.has('e2e-barrier')) {
      // The barrier, by its token.
      paths.push(`${BARRIER}${url.searchParams.get('e2e-barrier')}`);
    } else if (
      url.pathname.startsWith('/tm-metadata/entities-') ||
      (tmIsServerPath(url.pathname) && !SHELL_TRAFFIC.test(url.pathname))
    ) {
      paths.push(url.pathname);
    }
  });
  return paths;
}

/**
 * The entity reads {@link recordEntityReads} recorded before a barrier: a
 * request the page sends now, which the browser reports after every
 * request the page sent before it. So a read that an earlier action set off
 * is among them, however late its report.
 *
 * @param page - The page.
 * @param paths - The recorded paths.
 * @returns The paths recorded before the barrier.
 */
export async function readsBeforeBarrier(page: Page, paths: string[]): Promise<string[]> {
  const barrier = `${BARRIER}${Math.random().toString(36).slice(2)}`;
  await page.evaluate((url) => fetch(url).then((response) => response.text()), barrier);
  await expect.poll(() => paths.includes(barrier)).toBe(true);
  return paths.slice(0, paths.indexOf(barrier)).filter((path) => !path.startsWith(BARRIER));
}

/**
 * Opens a page of tenant 1 and reads the `Tellma-Client` header its API calls carry.
 *
 * @param page - A signed-in page.
 * @param url - The page to open.
 * @returns The header's value.
 */
export async function openReadingClient(page: Page, url: string): Promise<string> {
  const call = page.waitForRequest((request) => request.url().includes('/1/api/web/'));
  await page.goto(url);
  return (await call).headers()['tellma-client']!;
}

/**
 * Reads the ids of an entity's rows that a filter matches, through a
 * tenant's API as the app calls it.
 *
 * @param page - A page of the app, signed in.
 * @param client - The `Tellma-Client` header the app sends.
 * @param segment - The entity's segment, such as `centers`.
 * @param filter - The Queryex filter.
 * @param tenant - The tenant; 1 when omitted.
 * @returns The ids, in the server's order.
 */
export function queryIds(
  page: Page,
  client: string,
  segment: string,
  filter: string,
  tenant = 1,
): Promise<number[]> {
  return page.evaluate(
    async ({ client, segment, filter, tenant }) => {
      const response = await fetch(`/${tenant}/api/web/${segment}/query`, {
        method: 'POST',
        headers: { 'Tellma-Client': client, 'Content-Type': 'application/json' },
        body: JSON.stringify({ select: 'Id', filters: [filter], take: 50, includeInactive: true }),
      });
      const text = await response.text();
      if (!response.ok) {
        throw new Error(`The ${segment} query answered ${response.status}: ${text.slice(0, 600)}`);
      }
      const page = JSON.parse(text) as { rows: { rows: [number][] } };
      return page.rows.rows.map(([id]) => id);
    },
    { client, segment, filter, tenant },
  );
}

/**
 * Deletes an entity's rows through a tenant's API as the app calls it.
 *
 * @param page - A page of the app, signed in.
 * @param client - The `Tellma-Client` header the app sends.
 * @param segment - The entity's segment, such as `centers`.
 * @param ids - The rows' ids.
 * @param tenant - The tenant; 1 when omitted.
 * @returns The answer's status.
 */
export function deleteIds(
  page: Page,
  client: string,
  segment: string,
  ids: readonly number[],
  tenant = 1,
): Promise<number> {
  return page.evaluate(
    async ({ client, segment, ids, tenant }) => {
      const response = await fetch(`/${tenant}/api/web/${segment}/delete`, {
        method: 'POST',
        headers: { 'Tellma-Client': client, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      return response.status;
    },
    { client, segment, ids: [...ids], tenant },
  );
}

// --- The user's stored state ---

/** The writes a context holds unanswered, until its flow's end aborts them, and what matches them. */
interface HeldWrites {
  /** The writes so far. */
  readonly routes: Route[];
  /** Matches a write to hold. */
  readonly matches: (url: URL) => boolean;
}

/** The held writes of each context that holds any. */
const HELD = new WeakMap<BrowserContext, HeldWrites>();

/**
 * Matches the writes of the user's state in a tenant that an entity flow
 * sets off and must not store: the preferences (the shown columns) and the
 * locale (the language).
 *
 * @param tenant - The tenant.
 * @returns A test of a request's URL, true for such a write.
 */
function userWritesOf(tenant: number): (url: URL) => boolean {
  const me = `/${tenant}/api/web/users/me`;
  return ({ pathname }) => pathname.startsWith(`${me}/preferences/`) || pathname === `${me}/locale`;
}

/**
 * Holds, unanswered, every write of the user's preferences and locale in
 * a tenant that the context's pages send, so a flow that changes the shown
 * columns or the language changes the device alone: the principals are
 * shared by flows that run in parallel. The flow holds them before it
 * loads the app, and ends with {@link releaseUserWrites}. A context holds
 * the writes of one tenant, its first call's.
 *
 * @param context - The context.
 * @param tenant - The tenant; 1 when omitted.
 * @returns The held writes so far, which the flow may read.
 */
export async function holdUserWrites(
  context: BrowserContext,
  tenant = 1,
): Promise<readonly Route[]> {
  const held = HELD.get(context) ?? { routes: [], matches: userWritesOf(tenant) };
  HELD.set(context, held);
  await quietDepartures(context);
  await context.route(held.matches, (route) => {
    held.routes.push(route);
  });
  return held.routes;
}

/**
 * Ends a flow whose user writes were held, so that none of them reaches the
 * server, nor any the app still had queued: leaves the page as
 * {@link leaveHeldWrites} does, a failed test's page read first, then
 * closes it and drops the context's routes.
 *
 * @param page - The flow's page.
 * @param outcome - How the test has ended so far, the running test's when omitted.
 */
export async function releaseUserWrites(page: Page, outcome?: AcmeTestOutcome): Promise<void> {
  const context = page.context();
  const held = HELD.get(context);
  await leaveHeldWrites(page, held?.matches ?? userWritesOf(1), held?.routes ?? [], outcome);
  await page.close();
  await context.unrouteAll({ behavior: 'ignoreErrors' });
}

/**
 * Waits until every finite animation on the page has finished, so an
 * overlay that fades in is measured or scanned as it rests. An endless one,
 * such as a skeleton's shimmer or a progress bar's sweep, never finishes,
 * so it is left running.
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
