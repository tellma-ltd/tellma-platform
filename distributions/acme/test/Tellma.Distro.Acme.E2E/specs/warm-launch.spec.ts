// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page, type Route } from '@playwright/test';
import { goOffline, holdNetwork, signInAs, tmIsServerPath, warmUp } from '@tellma/core-testing/e2e';

import {
  ACME_PERF_MULTIPLIER,
  ACME_TIMING_SAMPLES,
  type AcmeText,
  expect,
  headingShownAt,
  issuedRequests,
  median,
  recordRequests,
  test,
} from '../support/acme';
import {
  assignmentsSummary,
  attentionCounter,
  attentionStored,
  countPattern,
  inboxSummary,
  serveSummaries,
} from '../support/attention';
import { deleteDashboards, saveSalesOverview, tilesSettled } from '../support/dashboards';
import { holdUserWrites, releaseUserWrites } from '../support/entity';
import { DETAILS, customerId, firstRow, invoiceId, landed } from '../support/details';
import {
  type AcmeShift,
  describeBoxMoves,
  describeShifts,
  recordBoxMoves,
  recordShifts,
  settledBoxMoves,
  settledShifts,
} from '../support/layout';
import { deleteReports, freshTitle, reportSettled, saveReport } from '../support/reports';
import { gridRows, settled } from '../support/search';

// The instant warm launch (spec 0024 §14): once the app is warm, every route
// family shows its chrome within a second from the device alone, with every
// server request held and with the device offline; and the app's first
// server request starts only after its first render. A search page, a list
// and a tree alike, also draws its column headers and skeleton rows within
// that second, and its rows then replace the skeleton with no layout shift
// (spec 0030 §5.3, §19). A details page, a customer's and an invoice's,
// shows its title row, its toolbar, its layout's labels and its fields
// within that second too, from the record the device remembered (spec 0031
// §3.3, §13, §18), and so do the stock admin pages built on it, a role's
// page and a settings tab, and My settings: its hub, which shows Profile,
// and its Language & region section with its fields' values, rendered from
// the stored documents alone (spec 0032 §8, §14). The app bar's bell and
// tray show their badges from the device too, with every server request
// held (spec 0028 §13): the summaries the device stores are served, so the
// counts are known. A report page, the stored pivot's and the coded credit
// exposure report's, shows its title row and its output's skeleton within that
// second, and the reports page its headers and skeleton rows; each then
// draws its output or its rows with no layout shift (spec 0034 §14). A
// dashboard's page, "Sales overview" saved by the flow, shows its title row
// within that second too, with its body's skeleton in the same frame while
// its record's read waits (spec 0035 §12.3, §17).

/** One page of each route family, and the heading its chrome shows. */
const FAMILIES = [
  { family: 'the tenant home', path: '/1', heading: 'home' },
  { family: 'a search page', path: '/1/customers', heading: 'customers' },
  { family: 'a drill-through list', path: '/1/list/customers', heading: 'customers' },
  { family: 'the tenant picker', path: '/tenants', heading: 'chooseTenant' },
] as const satisfies readonly { family: string; path: string; heading: keyof AcmeText }[];

/** The search pages whose headers and skeleton rows the warm launch checks: a list and a tree. */
const SEARCH_PAGES = ['/1/customers', '/1/centers'] as const;

/** The badges' counts the device holds: the bell's unseen notifications, the tray's open assignments and the new ones among them. */
const BADGES = { unseen: 4, open: 7, fresh: 2 } as const;

/** The Language & region section's fields that always show: language, calendar, time zone and region. */
const REGION_FIELDS = 4;

/**
 * When the Language & region section's heading, its Region field's label and
 * every field's value first showed, measured in the page from the document's
 * start: the language, the calendar, the time zone, the region, and the
 * digits when the language has native ones.
 *
 * @param page - The page, navigating to the section.
 * @returns The time, in milliseconds.
 */
function regionShownAt(page: Page): Promise<number> {
  return page
    .waitForFunction(
      (fields) => {
        const main = document.querySelector('main');
        const heading = main?.querySelector('h1');
        const label = main?.querySelector('tm-region-field label');
        // --- Every visible field's value: a box's typed value, or a list's text ---
        const boxes = [...(main?.querySelectorAll('[role="combobox"]') ?? [])].filter((box) =>
          box.checkVisibility(),
        );
        const values = boxes.map((box) =>
          (box instanceof HTMLInputElement ? box.value : (box.textContent ?? '')).trim(),
        );
        return heading?.checkVisibility() === true &&
          label?.checkVisibility() === true &&
          values.length >= fields &&
          values.every((value) => value !== '')
          ? performance.now()
          : null;
      },
      REGION_FIELDS,
      { polling: 'raf' },
    )
    .then((handle) => handle.jsonValue() as Promise<number>);
}

/** The chrome's budget on a warm launch, on a quiet machine. */
const WARM_CHROME_MS = 1_000;

/** A viewport between the sm and lg steps, where a search page shows its tabs as a menu button. */
const TABS_MENU_VIEWPORT = { width: 700, height: 800 } as const;

/**
 * Launches a family's page warm a few times and checks the median time to
 * its chrome against the budget. With `requests` set, it also checks every
 * launch's requests: every server request the document's app issued came
 * after the app's first render. The device's own files (the shell, the
 * metadata) may come first.
 *
 * @param page - The page, warm.
 * @param family - The route family.
 * @param text - The project's texts.
 * @param requests - Whether to check the requests' order.
 */
async function launchWarm(
  page: Page,
  family: (typeof FAMILIES)[number],
  text: AcmeText,
  requests: boolean,
): Promise<void> {
  const shown: number[] = [];
  for (let sample = 0; sample < ACME_TIMING_SAMPLES; sample++) {
    await page.goto(family.path, { waitUntil: 'commit' });
    shown.push(await headingShownAt(page, text[family.heading]));

    if (requests) {
      const issued = (await issuedRequests(page)).filter((request) =>
        tmIsServerPath(new URL(request.url).pathname),
      );
      for (const request of issued) {
        expect(request.afterShell, `${family.family}: ${request.url}`).toBe(true);
      }
    }
  }
  expect(median(shown), `${family.family}: ${shown.map(Math.round).join(', ')} ms`).toBeLessThan(
    WARM_CHROME_MS * ACME_PERF_MULTIPLIER,
  );
}

/** A details layout's first field label. */
const FIELD_LABEL = '[data-tm-field] .tm-field__label';

/**
 * When the details page's title, its Edit and its first field's label first
 * showed, measured in the page from the document's start.
 *
 * @param page - The page, navigating to a details page.
 * @param label - The first label's selector: a layout field's, or a settings tab's key.
 * @returns The time, in milliseconds.
 */
function detailsShownAt(page: Page, label = FIELD_LABEL): Promise<number> {
  return page
    .waitForFunction(
      ({ title, edit, label }) => {
        const visible = (selector: string): boolean =>
          document.querySelector(selector)?.checkVisibility() ?? false;
        return visible(title) && visible(edit) && visible(label) ? performance.now() : null;
      },
      { title: DETAILS.title, edit: DETAILS.edit, label },
      { polling: 'raf' },
    )
    .then((handle) => handle.jsonValue() as Promise<number>);
}

/**
 * When the search page's Code header and its skeleton rows first showed,
 * measured in the page from the document's start.
 *
 * @param page - The page, navigating to a search page.
 * @returns The time, in milliseconds.
 */
function headersShownAt(page: Page): Promise<number> {
  return page
    .waitForFunction(
      () => {
        const visible = (selector: string): boolean =>
          document.querySelector(selector)?.checkVisibility() ?? false;
        return visible('tm-search-host [role="columnheader"][data-key="Code"]') &&
          visible('tm-search-host [data-tm-skeleton]')
          ? performance.now()
          : null;
      },
      null,
      { polling: 'raf' },
    )
    .then((handle) => handle.jsonValue() as Promise<number>);
}

/** When a report page first showed its title row and its output's place, and what held the place. */
interface ReportShown {
  /** The time, in milliseconds from the document's start. */
  readonly at: number;
  /** Whether the output's skeleton held the place, rather than its drawn output or state. */
  readonly skeleton: boolean;
}

/**
 * When a report page's title row and its output's place first showed,
 * measured in the page from the document's start. A stored report's title
 * is its record's, which the page reads: until then the row holds its
 * placeholder. The place is the output's skeleton, or its drawn output or
 * state, which the caller accepts only where the run was answered.
 *
 * @param page - The page, navigating to a report page.
 * @returns The time, and whether the skeleton held the place.
 */
function reportShownAt(page: Page): Promise<ReportShown> {
  return page
    .waitForFunction(
      () => {
        const visible = (selector: string): boolean =>
          document.querySelector(selector)?.checkVisibility() ?? false;
        if (!visible('main h1')) {
          return null;
        }
        // The output's place: its skeleton, or its drawn output or state, which the host marks with
        // its settled status.
        if (visible('main tm-report-host .tm-report-host__skeleton')) {
          return { at: performance.now(), skeleton: true };
        }
        return visible(
          'main tm-report-host:is([data-status="ready"], [data-status="waiting"], [data-status="error"])',
        )
          ? { at: performance.now(), skeleton: false }
          : null;
      },
      null,
      { polling: 'raf' },
    )
    .then((handle) => handle.jsonValue() as Promise<ReportShown>);
}

/**
 * The server requests the page has had answered, by its resource timing:
 * under a hold, the ones the hold missed.
 *
 * @param page - The page.
 * @returns Their URLs.
 */
async function answeredServerRequests(page: Page): Promise<string[]> {
  const answered = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter((entry) => (entry as PerformanceResourceTiming).responseEnd > 0)
      .map((entry) => entry.name),
  );
  return answered.filter((url) => tmIsServerPath(new URL(url).pathname));
}

/**
 * When a search page's column headers and its skeleton rows first showed,
 * measured in the page from the document's start.
 *
 * @param page - The page, navigating to a search page.
 * @returns The time, in milliseconds.
 */
function anyHeadersShownAt(page: Page): Promise<number> {
  return page
    .waitForFunction(
      () => {
        const visible = (selector: string): boolean =>
          document.querySelector(selector)?.checkVisibility() ?? false;
        return visible('tm-search-host [role="columnheader"]') &&
          visible('tm-search-host [data-tm-skeleton]')
          ? performance.now()
          : null;
      },
      null,
      { polling: 'raf' },
    )
    .then((handle) => handle.jsonValue() as Promise<number>);
}

test.describe('warm launch', () => {
  test.beforeEach(async ({ page, cast }) => {
    await recordRequests(page.context());
    await signInAs(page, cast.user);
    await warmUp(page, '/tenants');
    await warmUp(page, '/1');
  });

  test('every route family shows its chrome within a second with every server request held, its first server request after its first render', async ({
    page,
    text,
  }) => {
    const hold = await holdNetwork(page);
    for (const family of FAMILIES) {
      await launchWarm(page, family, text, true);
    }
    await hold.release();
  });

  test('both attention badges show from the device with every server request held', async ({
    page,
  }) => {
    // --- The device stores the summaries the server answers ---
    await serveSummaries(page.context(), {
      inbox: inboxSummary(BADGES.unseen),
      assignments: assignmentsSummary(BADGES.open, BADGES.fresh),
    });
    await page.goto('/1');
    await attentionStored(page, { unseen: BADGES.unseen, open: BADGES.open });

    // --- Each tenant family's launch, held: the bell's count and the tray's, each in its accent ---
    const hold = await holdNetwork(page);
    for (const path of ['/1', '/1/customers', '/1/list/customers']) {
      await page.goto(path, { waitUntil: 'commit' });
      const bell = attentionCounter(page, 'bell');
      const tray = attentionCounter(page, 'tray');
      await expect(bell, path).toHaveText(countPattern(BADGES.unseen));
      await expect(bell, path).toHaveAttribute('data-tone', 'accent');
      await expect(tray, path).toHaveText(countPattern(BADGES.open));
      await expect(tray, path).toHaveAttribute('data-tone', 'accent');
    }
    await hold.release();
  });

  test('every route family shows its chrome within a second offline', async ({ page, text }) => {
    const online = await goOffline(page);
    for (const family of FAMILIES) {
      await launchWarm(page, family, text, false);
    }
    await online();
  });

  // Spec 0026 §14: nothing of the telemetry awaits the network, and its switches come from the
  // cached distribution document, so a relay that never answers leaves the warm launch as fast.
  test('every route family shows its chrome within a second with the telemetry relay held open', async ({
    page,
    text,
  }) => {
    const held: Route[] = [];
    await page.context().route('**/api/client-telemetry', (route) => void held.push(route));
    for (const family of FAMILIES) {
      await launchWarm(page, family, text, false);
    }
    // The hold was in play: a settled launch's pagehide calls the relay, and the call stays open.
    await page.waitForLoadState('networkidle');
    await page.goto('about:blank');
    await expect.poll(() => held.length).toBeGreaterThan(0);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await Promise.all(held.map((route) => route.abort().catch(() => undefined)));
  });

  test('a search page shows its headers and skeleton rows within a second with every server request held, then its rows with no shift', async ({
    page,
  }) => {
    await recordShifts(page);
    for (const path of SEARCH_PAGES) {
      // --- The headers and the skeleton rows, from the device alone, a few times ---
      const hold = await holdNetwork(page);
      const shown: number[] = [];
      for (let sample = 0; sample < ACME_TIMING_SAMPLES; sample++) {
        await page.goto(path, { waitUntil: 'commit' });
        shown.push(await headersShownAt(page));
      }
      expect(
        median(shown),
        `${path}: the headers and the skeleton rows, ${shown.map(Math.round).join(', ')} ms`,
      ).toBeLessThan(WARM_CHROME_MS * ACME_PERF_MULTIPLIER);

      // --- The rows replace the last sample's skeleton, and nothing moves ---
      await hold.release();
      await expect(gridRows(page).first()).toBeVisible();
      await settled(page);
      const shifts = await settledShifts(page);
      expect(
        shifts.map((shift) => shift.value),
        `${path}: ${describeShifts(shifts)}`,
      ).toEqual([]);
    }
  });

  test("a customer's and an invoice's details pages show their title row, toolbar and labels within a second with every server request held", async ({
    page,
  }) => {
    // --- The records' ids, then each page once, so the device remembers it ---
    const call = page.waitForRequest((request) => request.url().includes('/1/api/web/'));
    await page.goto('/1');
    const client = (await call).headers()['tellma-client']!;
    const paths = [
      `/1/customers/${await customerId(page, client, 'C-005')}`,
      `/1/sales-invoices/${await invoiceId(page, client, 9)}`,
    ];
    for (const path of paths) {
      await page.goto(path);
      await landed(page);
    }

    // --- Each page, warm, with every server request held ---
    const hold = await holdNetwork(page);
    for (const path of paths) {
      const shown: number[] = [];
      for (let sample = 0; sample < ACME_TIMING_SAMPLES; sample++) {
        await page.goto(path, { waitUntil: 'commit' });
        shown.push(await detailsShownAt(page));
      }
      expect(median(shown), `${path}: ${shown.map(Math.round).join(', ')} ms`).toBeLessThan(
        WARM_CHROME_MS * ACME_PERF_MULTIPLIER,
      );
    }
    await hold.release();
  });

  // Quarantined as the reports page's no-shift test is: on the Linux runner, a route's chunk fetched
  // through the fresh service worker sometimes fails to load (net::ERR_ABORTED) as a held launch
  // opens, so the page shows the offline view and its title row never shows.
  test("a role's page and the Invoicing settings tab show their title row, toolbar and labels within a second with every server request held @quarantine", async ({
    page,
    cast,
  }) => {
    // --- An administrator, who reads both; then each page once, so the device remembers it ---
    // The user's app leaves first (signInAs): left running, it would find the administrator's
    // session at its next check and restart at the root, its changed-user path, cutting short
    // the navigation below.
    await page.goto('about:blank');
    await signInAs(page, cast.admin);
    const call = page.waitForRequest((request) => request.url().includes('/1/api/web/'));
    await page.goto('/1');
    const client = (await call).headers()['tellma-client']!;
    const [role] = await firstRow(page, client, 'roles', 'Id', "Code = 'Sales'");
    // A settings tab labels its keys in its own fields, which the page marks by key.
    const pages = [
      { path: `/1/roles/${String(role)}`, label: FIELD_LABEL },
      { path: '/1/settings/invoicing', label: '[data-tm-setting] .tm-setting-field__label' },
    ];
    for (const { path } of pages) {
      await page.goto(path);
      await expect(page.locator(DETAILS.edit)).toBeVisible();
    }

    // --- Each page, warm, with every server request held ---
    const hold = await holdNetwork(page);
    for (const { path, label } of pages) {
      const shown: number[] = [];
      for (let sample = 0; sample < ACME_TIMING_SAMPLES; sample++) {
        await page.goto(path, { waitUntil: 'commit' });
        shown.push(await detailsShownAt(page, label));
      }
      expect(median(shown), `${path}: ${shown.map(Math.round).join(', ')} ms`).toBeLessThan(
        WARM_CHROME_MS * ACME_PERF_MULTIPLIER,
      );
    }
    await hold.release();
  });

  // Quarantined: a section's chunk, fetched through the service worker, failed to load (a ChunkLoadError) during the held launches, in chromium-ar.
  test('My settings, showing Profile, and its Language & region section with its values show within a second with every server request held @quarantine', async ({
    page,
    cast,
  }) => {
    // --- An administrator; then each page once, so the device remembers it ---
    // The user's app leaves first, as above.
    await page.goto('about:blank');
    await signInAs(page, cast.admin);
    await page.goto('/1');
    await expect(page.locator('tm-app-bar .tm-app-bar__tenant')).toBeVisible();
    await page.goto('/1/me');
    await expect(page.locator(DETAILS.edit)).toBeVisible();
    await page.goto('/1/me/region');
    await expect(page.locator('tm-region-field [role="combobox"]')).not.toHaveText('');

    // --- Each page, warm, with every server request held ---
    const hold = await holdNetwork(page);
    const pages = [
      { path: '/1/me', shownAt: () => detailsShownAt(page) },
      { path: '/1/me/region', shownAt: () => regionShownAt(page) },
    ];
    for (const { path, shownAt } of pages) {
      const shown: number[] = [];
      for (let sample = 0; sample < ACME_TIMING_SAMPLES; sample++) {
        await page.goto(path, { waitUntil: 'commit' });
        shown.push(await shownAt());
      }
      expect(median(shown), `${path}: ${shown.map(Math.round).join(', ')} ms`).toBeLessThan(
        WARM_CHROME_MS * ACME_PERF_MULTIPLIER,
      );
    }
    await hold.release();
  });
});

// The report pages, as an administrator, who reads the credit exposure report.
test.describe('warm launch, report pages', () => {
  test.beforeEach(async ({ page, cast, browserName }) => {
    // The service worker fetches the shell's files one by one (271 of them). Measured on Windows,
    // that takes about 4 s in Chromium, 7 s in Firefox and 45 s in WebKit, and over a minute in
    // WebKit on a busy machine. The Linux runners' engines were not measured: the same mechanism,
    // on slower machines, is assumed. So Firefox and WebKit get the slow test's time, and WebKit's
    // warm-up steps their own longer limit.
    test.slow(browserName !== 'chromium', "the engine's worker caches the shell slowly");
    const timeout = browserName === 'webkit' ? 150_000 : undefined;
    await signInAs(page, cast.admin);
    await warmUp(page, '/tenants', timeout);
    await warmUp(page, '/1', timeout);
  });

  // The stored pivot's page, the coded credit exposure report's and the reports page: each
  // shows its chrome and skeleton warm, and then, the requests released, draws with no shift.
  for (const report of [
    { name: "the stored pivot's page", kind: 'stored' },
    { name: "the credit exposure report's page", kind: 'coded' },
    { name: 'the reports page', kind: 'list' },
  ] as const) {
    for (const step of ['skeleton', 'shift'] as const) {
      // The reports page's tests, its skeleton and its no-shift alike, are quarantined: on the Linux
      // runner, a chunk the fresh service worker answers sometimes fails with net::ERR_ABORTED before
      // any answer begins (a Chromium service-worker bug), and the page then stalls until the test
      // times out.
      const quarantine = report.kind === 'list' ? ' @quarantine' : '';
      // The coded page's no-shift test also runs in Firefox and WebKit: its action bar's swap from
      // stand-in to buttons rests on each engine's own style invalidation. Only Chromium reports
      // layout shifts, so the title row, the action bar's slot and its first button are also
      // sampled in every frame, in every engine, and must not move once drawn. The skeleton's one-second budget is
      // Chromium's alone.
      const engines = report.kind === 'coded' && step === 'shift' ? ' @cross-engine' : '';
      const title =
        step === 'skeleton'
          ? `${report.name} shows its chrome and skeleton within a second with every server request held${quarantine}`
          : `${report.name} draws its output in place of its skeleton with no shift${quarantine}${engines}`;
      test(title, async ({ page, browserName }) => {
        const shiftsReported = browserName === 'chromium';
        await warmReportPage(page, report.kind, step, shiftsReported);
        if (step === 'skeleton') {
          return;
        }

        // The coded page's title row, action bar slot and first button, held still in every engine:
        // the view's buttons land exactly where the stand-in's were drawn, so any move fails. An
        // engine may draw the view before the stand-in is ever drawn (WebKit often does, its chunk
        // already in hand), and then no move can be seen: so the view's More must also end flush
        // with the slot's end, as the stand-in's does, with no item after it adding a gap. Both
        // checks first wait for the deferred view to have drawn and dropped the stand-in: the live
        // fallback a failed chunk draws has the stand-in's geometry, and would pass them both.
        if (report.kind === 'coded') {
          await expect(
            page.locator('main tm-page-action-bar-view.tm-page-action-bar-view--drawn'),
          ).toBeAttached();
          await expect(page.locator('main .tm-page-action-bar__standin')).toHaveCount(0);
          const moves = await settledBoxMoves(page);
          expect(moves, `${page.url()}: ${describeBoxMoves(moves)}`).toEqual([]);
          expect(
            await moreInset(page),
            `${page.url()}: More's inset from the slot's end`,
          ).toBeCloseTo(0, 1);
        }
        if (!shiftsReported) {
          return;
        }

        // A stored report's band appears when its record lands, as its height depends on the
        // report's parameters (spec 0034 §3.2), and moves the body down: that appearance alone is
        // allowed. Its title row is held still with the rest: the title replaces a placeholder of
        // another width, and the row's end slot keeps its place at the row's end.
        const shifts = await settledShifts(page);
        const departures = report.kind === 'stored' ? withoutBandAppearance(shifts) : shifts;
        expect(
          departures.map((shift) => shift.value),
          `${page.url()}: ${describeShifts(departures)}`,
        ).toEqual([]);
      });
    }
  }

  // The reports page where its tabs take their menu-button form, from sm to md: the button's code
  // lands after the first render over a stand-in of its geometry, so nothing on the title row moves.
  // Quarantined as the no-shift test above is: on the Linux runner, a chunk fetched through the
  // fresh service worker sometimes fails to load (a ChunkLoadError), and every request of the page
  // then stalls unanswered until the test times out.
  test('the reports page, its tabs a menu button, draws its rows in place of its skeleton with no shift @quarantine', async ({
    page,
  }) => {
    await page.setViewportSize(TABS_MENU_VIEWPORT);
    await warmReportPage(page, 'list', 'shift', true);
    await expect(page.locator('main tm-search-tabs-menu [data-tm-tabs]')).toBeVisible();
    const shifts = await settledShifts(page);
    expect(
      shifts.map((shift) => shift.value),
      `${page.url()}: ${describeShifts(shifts)}`,
    ).toEqual([]);
  });
});

/**
 * Shifts with only the sources a test keeps, without those left with none.
 *
 * @param shifts - The shifts.
 * @param keep - Whether to keep a source, given it and its shift's index.
 * @returns The shifts, each with the sources kept.
 */
function sourcesWhere(
  shifts: readonly AcmeShift[],
  keep: (source: AcmeShift['sources'][number], index: number) => boolean,
): AcmeShift[] {
  return shifts
    .map((shift, index) => ({
      ...shift,
      sources: shift.sources.filter((source) => keep(source, index)),
    }))
    .filter((shift) => shift.sources.length > 0);
}

/**
 * A stored report page's shifts without its band's appearance: in the first
 * shift that moves the details body down, the body's move, and every part
 * of it that had no box before and so appears rather than moves.
 *
 * @param shifts - The shifts the page reported.
 * @returns The shifts, each with the sources left, without those left with none.
 */
function withoutBandAppearance(shifts: readonly AcmeShift[]): AcmeShift[] {
  /** Whether a source is the details body moving down. */
  const bodyDown = (source: AcmeShift['sources'][number]): boolean =>
    source.node.startsWith('div.tm-details__body') &&
    rectOf(source.currentRect).y > rectOf(source.previousRect).y;
  const appearance = shifts.findIndex((shift) => shift.sources.some(bodyDown));
  return sourcesWhere(
    shifts,
    (source, index) =>
      index !== appearance ||
      !(
        bodyDown(source) ||
        rectOf(source.previousRect).width * rectOf(source.previousRect).height === 0
      ),
  );
}

/**
 * The coded report page's header boxes held still through its warm launch in
 * every engine: the title row, the end slot the action bar draws in, and the
 * first button drawn there, its stand-in's and then its view's. The buttons
 * are packed against the slot's end, so a set of another width, or both sets
 * drawn at once, moves the first.
 */
const CODED_HEADER_BOXES = [
  'main tm-page-header .tm-page-header__title-row',
  'main tm-page-header .tm-page-header__title-row > .tm-page-header__end',
  'main tm-page-header .tm-page-header__title-row > .tm-page-header__end button',
] as const;

/**
 * How far the More actions trigger of the coded report page's action bar
 * view ends from its header slot's end, along the row and in the page's
 * direction: none when the trigger is the slot's last item. Only the view's
 * own trigger counts, never the stand-in's or a failed load's fallback.
 *
 * @param page - The page, its action bar's view drawn.
 * @returns The inset, in CSS pixels.
 */
function moreInset(page: Page): Promise<number> {
  return page.evaluate((selector) => {
    const slot = document.querySelector(selector)!;
    const box = slot.getBoundingClientRect();
    const more = Array.from(
      slot.querySelectorAll('tm-page-action-bar-view .tm-page-action-bar__more'),
      (element) => element.getBoundingClientRect(),
    ).find((candidate) => candidate.width > 0);
    if (more === undefined) {
      throw new Error("The action bar's view draws no More actions trigger.");
    }
    // The row's direction is the page's: the slot itself runs against it, so that its start is
    // the edge pinned to the row's end.
    return getComputedStyle(slot.parentElement!).direction === 'rtl'
      ? more.left - box.left
      : box.right - more.right;
  }, CODED_HEADER_BOXES[1]);
}

/**
 * A box as a shift's source gives it, `x,y widthxheight`, parsed.
 *
 * @param rect - The box's text.
 * @returns Its offsets and size.
 */
function rectOf(rect: string): { x: number; y: number; width: number; height: number } {
  const [x, y, width, height] = rect.split(/[, x]/).map(Number) as [number, number, number, number];
  return { x, y, width, height };
}

/**
 * Opens a report page once, so the device remembers it, then opens it warm
 * with every server request held: a few times, asserting the median time to
 * its chrome and skeleton, for the skeleton's step; once, for the shift's
 * step, which then releases the requests and waits for the output or the
 * rows, its shifts recorded from the warm open on (and, on the coded
 * report's page, its header's boxes).
 *
 * @param page - The page, signed in.
 * @param kind - Which page: the stored pivot's, the coded report's or the reports page.
 * @param step - Which step.
 * @param shiftsReported - Whether the engine reports layout shifts, which are then recorded.
 */
async function warmReportPage(
  page: Page,
  kind: 'stored' | 'coded' | 'list',
  step: 'skeleton' | 'shift',
  shiftsReported: boolean,
): Promise<void> {
  // --- The page once, so the device remembers it ---
  const call = page.waitForRequest((request) => request.url().includes('/1/api/web/'));
  await page.goto('/1');
  const client = (await call).headers()['tellma-client']!;
  const [pivot] = await firstRow(page, client, 'reports', 'Id', "Code = 'acme.sales-by-center'");
  const path =
    kind === 'stored'
      ? `/1/reports/${String(pivot)}`
      : kind === 'coded'
        ? '/1/reports/acme-credit-exposure'
        : '/1/reports';
  // The page lands whole, so every chunk it loads is in the service worker's cache.
  await page.goto(path);
  if (kind === 'list') {
    await expect(gridRows(page).first()).toBeVisible({ timeout: 15_000 });
    await settled(page);
  } else {
    await reportSettled(page);
  }
  if (shiftsReported) {
    await recordShifts(page);
  }
  if (kind === 'coded') {
    await recordBoxMoves(page, CODED_HEADER_BOXES);
  }

  // --- Warm, with every server request held: timed a few times, or once to watch it land ---
  const hold = await holdNetwork(page);
  const shown: number[] = [];
  const samples = step === 'skeleton' ? ACME_TIMING_SAMPLES : 1;
  for (let sample = 0; sample < samples; sample++) {
    await page.goto(path, { waitUntil: 'commit' });
    if (kind === 'list') {
      shown.push(await anyHeadersShownAt(page));
      continue;
    }
    // With every server request held, the run cannot be answered, so the skeleton must show
    // first. But in WebKit the hold sometimes intercepts none of a warm page's requests: its session
    // check, the summaries, the hub and the run are all answered under it, and the output draws
    // first. So a drawn output first is accepted only where the hold demonstrably missed the
    // page's requests: the page had a server request answered that the hold never held.
    const first = await reportShownAt(page);
    if (!first.skeleton) {
      const held = new Set(hold.held().map((request) => request.url));
      const missed = (await answeredServerRequests(page)).filter((url) => !held.has(url));
      // The requests the hold missed go in the test's annotations, for the run's report.
      test.info().annotations.push({
        type: 'warm launch: output before skeleton',
        description: `${path}: the hold missed ${missed.map((url) => new URL(url).pathname).join(', ') || 'nothing'}`,
      });
      expect(
        missed,
        `${path}: the output drew before its skeleton, yet the hold missed no server request`,
      ).not.toEqual([]);
    }
    shown.push(first.at);
  }
  // Every sample goes in the test's annotations, passed or failed, so each run's report holds them.
  test.info().annotations.push({
    type: 'warm launch',
    description: `${path}: ${shown.map(Math.round).join(', ')} ms`,
  });
  // The time is the skeleton step's to assert, so a shift's pin holds the shift alone.
  if (step === 'skeleton') {
    expect(median(shown), `${path}: ${shown.map(Math.round).join(', ')} ms`).toBeLessThan(
      WARM_CHROME_MS * ACME_PERF_MULTIPLIER,
    );
  }
  await hold.release();
  if (step === 'skeleton') {
    return;
  }

  // --- The output or the rows replace the skeleton ---
  if (kind === 'list') {
    await expect(gridRows(page).first()).toBeVisible();
    await settled(page);
  } else {
    await reportSettled(page);
  }
}

/**
 * Waits until the report studio has drawn and settled: its fields, its
 * definition's General section and its preview's toolbar, each bound, and
 * its preview idle, its report run or its first hint shown. Both views are
 * deferred blocks whose elements enter the page a task before their first
 * update binds them.
 *
 * @param page - The page, on the studio.
 */
async function studioSettled(page: Page): Promise<void> {
  // The studio's route and its root's fields come in turn on a first visit: on a busy machine, a while.
  await expect(page.locator('tm-path-picker li[role="treeitem"]').first()).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator('tm-studio-preview [role="toolbar"]')).toHaveAttribute(
    'aria-label',
    /\S/,
  );
  await expect(page.locator('tm-studio-definition [data-section="general"]')).toHaveAttribute(
    'aria-labelledby',
    /\S/,
  );
  // The preview: its report idle, or, before the definition has anything to run, what to do first.
  await expect(
    page.locator(
      'tm-studio-preview :is(tm-report-host:is([data-status="ready"], [data-status="waiting"], [data-status="error"]), .tm-studio-preview__empty)',
    ),
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    page.locator('tm-studio-preview tm-report-host .tm-report-host__output[aria-busy="true"]'),
  ).toHaveCount(0);
}

// The report studio, as an administrator (spec 0034 §12): the edit studio of a pivot the flow
// saves, and the create studio over a root. Each opens once, so the device holds its chunks, then
// opens warm with every server request held; released, it draws its panel, its fields and its
// preview with no shift (spec 0034 §15, spec 0024 §14).
test.describe('warm launch, the report studio', () => {
  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.admin);
    await warmUp(page, '/tenants');
    await warmUp(page, '/1');
  });

  // The body: the studio's panel, its splitter and its preview. The header's title row is
  // asserted apart, below. The checks' problems badge, which a new report's empty definition
  // shows once they land, draws in the title row's end slot, so nothing in the body waits on it.
  for (const studio of ['edit', 'create'] as const) {
    // The stored pivot's is quarantined as the reports page's no-shift test is: on the Linux runner,
    // a chunk fetched through the fresh service worker sometimes fails to load (a ChunkLoadError) as
    // the held launch opens, so the page shows the offline view and its title never shows.
    const title =
      studio === 'edit'
        ? "the studio of a stored pivot draws its panel and its preview in place of the page's skeleton with no shift @quarantine"
        : 'the studio of a new report draws its panel and its preview with no shift';
    test(title, async ({ page }) => {
      const shifts = sourcesWhere(await warmStudio(page, studio), (source) => !inHeader(source));
      expect(
        shifts.map((shift) => shift.value),
        `${page.url()}: ${describeShifts(shifts)}`,
      ).toEqual([]);
    });
  }

  // The title row: the title replaces a placeholder of another width, the actions register with
  // the studio before its record lands, and a new report's problems badge arrives first in the
  // row's end slot as its checks land; the slot keeps its place at the row's end throughout.
  for (const studio of ['edit', 'create'] as const) {
    const title =
      studio === 'edit'
        ? 'the studio of a stored pivot draws its title row in place of its placeholder with no shift'
        : 'the studio of a new report draws its title row and its problems badge with no shift';
    test(title, async ({ page }) => {
      const moves = sourcesWhere(await warmStudio(page, studio), inHeader);

      // --- Two known sources, pinned so their fix shows ---
      // The edit studio's crumb label is the report's title, which lands with the record: the
      // back link widens and moves the title beside it. In either studio, Preview registers with
      // the action bar after Save and Cancel are drawn, and moves them toward the row's start
      // (seen in the create studio every run, and once in the edit studio). Any other source in
      // the title row fails as usual, before the pin applies.
      const known = studio === 'edit' ? [crumbLanding, lateAction] : [lateAction];
      const unknown = sourcesWhere(moves, (source) => !known.some((isKnown) => isKnown(source)));
      expect(
        unknown.map((shift) => shift.value),
        `${page.url()}: ${describeShifts(unknown)}`,
      ).toEqual([]);
      test.fail(
        true,
        studio === 'edit'
          ? "The crumb's label is the report's title, which lands with the record and moves the title."
          : 'Preview registers after Save and Cancel are drawn, and moves them.',
      );
      expect(
        moves.map((shift) => shift.value),
        `${page.url()}: ${describeShifts(moves)}`,
      ).toEqual([]);
    });
  }
});

/**
 * Whether a shift's source is the title row's crumb or the title beside it,
 * which move as the crumb's label lands with the record.
 *
 * @param source - The source.
 * @returns Whether it is the crumb or the title.
 */
function crumbLanding(source: AcmeShift['sources'][number]): boolean {
  return /^(?:span\.tm-page-header__back|h1[#.][\w#.-]*?\.tm-details__title)(?![\w-]) < /.test(
    source.node,
  );
}

/**
 * Whether a shift's source is an action the title row's end slot already
 * drew, which an action registering after it moves.
 *
 * @param source - The source.
 * @returns Whether it is a drawn action in the end slot.
 */
function lateAction(source: AcmeShift['sources'][number]): boolean {
  return /^button[\w.-]*?\.tm-page-action-bar__button(?![\w-]) < .* < span\.tm-page-header__end$/.test(
    source.node,
  );
}

/**
 * Whether a shift's source is in the page header's title row: its title, its
 * crumb, its end slot or an action the end slot holds.
 *
 * @param source - The source.
 * @returns Whether it is in the title row.
 */
function inHeader(source: AcmeShift['sources'][number]): boolean {
  return /(?:^|< )[\w#.-]*?\.tm-page-header__(?:title-row|end|back)(?![\w-])/.test(source.node);
}

/**
 * Opens the report studio once, so the device holds its chunks, then opens
 * it warm with every server request held and releases them, recording its
 * shifts from the warm open until it has settled. The edit studio opens over
 * a pivot it saves first and deletes after; the create studio over a root.
 *
 * @param page - The page, signed in.
 * @param studio - Which studio: a stored pivot's, or a new report's.
 * @returns The shifts the page reported.
 */
async function warmStudio(page: Page, studio: 'edit' | 'create'): Promise<AcmeShift[]> {
  const call = page.waitForRequest((request) => request.url().includes('/1/api/web/'));
  await page.goto('/1');
  const client = (await call).headers()['tellma-client']!;
  const id =
    studio === 'edit'
      ? await saveReport(page, client, {
          title: freshTitle('Warm studio'),
          root: 'acme.SalesInvoiceLine',
          kind: 'Pivot',
          document: {
            formatVersion: 1,
            pivot: {
              rows: [{ path: 'Center', expand: false }],
              columns: [{ expr: 'quarter(Invoice.PostingDate)' }],
              measures: [{ expr: 'sum(Amount)' }],
              rowTotals: true,
              columnTotals: true,
            },
          },
        })
      : null;
  const path =
    id === null ? '/1/reports/new?root=acme.Customer' : `/1/reports/${String(id)}/studio`;
  // Released in the finally block, so a failure cannot hold the clean-up's request.
  let hold: Awaited<ReturnType<typeof holdNetwork>> | null = null;
  try {
    // --- The studio once, so the device holds its chunks ---
    await page.goto(path);
    await studioSettled(page);
    await recordShifts(page);

    // --- Warm, with every server request held, then released, until it settles ---
    hold = await holdNetwork(page);
    await page.goto(path, { waitUntil: 'commit' });
    await expect(page.locator('main h1')).toBeVisible();
    await hold.release();
    hold = null;
    await studioSettled(page);
    return await settledShifts(page);
  } finally {
    await hold?.release();
    if (id !== null) {
      await deleteReports(page, client, [id]);
    }
  }
}

/**
 * What a dashboard page's body may draw while its record and its runs wait,
 * wherever it draws it: the route's page skeleton's body, a skeleton in the
 * details host's body or the dashboard page, or each tile's frame. The title
 * row's placeholder is not the body's, so it is left out.
 */
const DASHBOARD_SKELETON = [
  'main .tm-page-skeleton__body',
  'main .tm-details__body tm-skeleton',
  'main tm-dashboard-page tm-skeleton',
  'main tm-dashboard-tile',
].join(', ');

/** When a dashboard page's title row first showed, and whether its body's skeleton showed in that frame. */
interface DashboardShown {
  /** When the title row, with its actions, first showed, in milliseconds from the document's start. */
  readonly at: number;
  /** Whether the body's skeleton showed in the same frame. */
  readonly body: boolean;
}

/**
 * When a dashboard page's title row, with its actions, first showed,
 * measured in the page from the document's start, and whether the body's
 * skeleton showed in that same frame. The title is the record's, which the
 * page reads: until then the row holds its placeholder.
 *
 * @param page - The page, navigating to a dashboard page.
 * @returns The time, and whether the body showed with it.
 */
function dashboardHeaderShownAt(page: Page): Promise<DashboardShown> {
  return page
    .waitForFunction(
      (skeleton) => {
        const visible = (selector: string): boolean =>
          document.querySelector(selector)?.checkVisibility() ?? false;
        return visible('main h1') && visible('main [data-tm-action="dashboard.refresh"]')
          ? { at: performance.now(), body: visible(skeleton) }
          : null;
      },
      DASHBOARD_SKELETON,
      { polling: 'raf' },
    )
    .then((handle) => handle.jsonValue() as Promise<DashboardShown>);
}

// A dashboard's page, as an administrator, who reads every tile's data.
test.describe('warm launch, dashboard pages', () => {
  test("a dashboard shows its title row within a second with every server request held, and its body's skeleton in the same frame", async ({
    page,
    cast,
  }) => {
    await signInAs(page, cast.admin);
    await warmUp(page, '/tenants');
    await warmUp(page, '/1');

    // --- The flow's dashboard, opened once so the device holds its chunks ---
    const call = page.waitForRequest((request) => request.url().includes('/1/api/web/'));
    await page.goto('/1');
    const client = (await call).headers()['tellma-client']!;
    // The page's preference writes, such as the recents, are held: the administrator is shared.
    await holdUserWrites(page.context());
    const saved = await saveSalesOverview(page, client);
    const path = `/1/dashboards/${saved.id}?p.Year=2024`;
    // Released in the finally block, so a failure cannot hold the clean-up's request.
    let hold: Awaited<ReturnType<typeof holdNetwork>> | null = null;
    try {
      await page.goto(path);
      await tilesSettled(page);

      // --- Warm, with every server request held, a few times: the title row ---
      hold = await holdNetwork(page);
      const shown: DashboardShown[] = [];
      for (let sample = 0; sample < ACME_TIMING_SAMPLES; sample++) {
        await page.goto(path, { waitUntil: 'commit' });
        shown.push(await dashboardHeaderShownAt(page));
      }
      const times = shown.map((sample) => Math.round(sample.at)).join(', ');
      test.info().annotations.push({ type: 'warm launch', description: `${path}: ${times} ms` });
      expect(median(shown.map((sample) => sample.at)), `${path}: ${times} ms`).toBeLessThan(
        WARM_CHROME_MS * ACME_PERF_MULTIPLIER,
      );

      // The body draws its skeleton in the frame that draws the title row, while the record's
      // read and the runs still wait, so the body is never empty under the header.
      expect(
        shown.map((sample) => sample.body),
        "the body's skeleton, in the title row's frame",
      ).toEqual(shown.map(() => true));
    } finally {
      await hold?.release();
      await deleteDashboards(page, client, [saved.id]);
      await releaseUserWrites(page);
    }
  });
});
