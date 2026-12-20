// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  goOffline,
  holdNetwork,
  signInAs,
  tmIsServerPath,
  tmProblemResponse,
  warmUp,
} from '@tellma/core-testing/e2e';

import type { Locator, Page, Route } from '@playwright/test';

import { type AcmeLanguage, expect, test } from '../support/acme';
import {
  ATTENTION_TEXT,
  OFFLINE_BANNER_MS,
  bannerBar,
  hubEvents,
  serveNewerVersion,
  workerVersions,
} from '../support/attention';
import { recordTelemetry, sentTelemetry } from '../support/reports';
import { gridRows, isRead, region } from '../support/search';

// The updates and network flows (spec 0024 §13). The hung request is the
// foundation's own. A page's own read refused with 412 is judged from the
// server's build at once (spec 0024 §5.6): by a newer server, the page
// offers Reload, which gets the new version and reloads into it, and says
// when the download fails, offering Reload anyway from the second failure;
// by an older one, the read is tried once more 30 s later, then the page
// offers Try again. The update banner shows when the worker finds a newer
// version, also in an old tab whose only calls are background syncs, once
// a sync is refused as outdated by a newer server; the offline banner
// shows while the device is offline (spec 0028 §9).

/** The build a newer server reports: above every released version. */
const NEWER_BUILD = '999.0.0+0000000';

/** The build an older server reports, as during a slot swap: below every released version. */
const OLDER_BUILD = '0.0.1+0000000';

/**
 * The most page time, in ms, from an older build's refusal reaching the page
 * to its retry being scheduled. A verdict that comes at once takes tens of ms
 * on a developer machine, loading its code included; the bound leaves a slow
 * runner seconds for that load. It is a functional check, not a timing
 * budget: it fails a verdict held up for seconds, and a short wait passes it.
 */
const VERDICT_BOUND_MS = 2_500;

/** The page's words for a read refused as outdated, in a project's language. */
interface OutdatedText {
  /** The state's title when the server is newer, in a paragraph of its own. */
  readonly updated: RegExp;
  /** The state's title when the server is older. */
  readonly beingUpdated: RegExp;
  /** The newer server's action. */
  readonly reload: string;
  /** The action a second failed download adds. */
  readonly reloadAnyway: string;
  /** What a failed download says. */
  readonly updateFailed: RegExp;
  /** The older server's action. */
  readonly tryAgain: RegExp;
}

/** The words in each language, as the platform's strings word them; an Arabic imperative takes either gender's form. */
const OUTDATED_TEXT: Readonly<Record<AcmeLanguage, OutdatedText>> = {
  en: {
    updated: /^\S.* was updated$/,
    beingUpdated: /^\S.* is being updated$/,
    reload: 'Reload',
    reloadAnyway: 'Reload anyway',
    updateFailed: /Couldn't download the update\./,
    tryAgain: /^Try again$/,
  },
  ar: {
    updated: /^تم تحديث \S/,
    beingUpdated: /^جارٍ تحديث \S/,
    reload: 'إعادة التحميل',
    reloadAnyway: 'إعادة التحميل على أي حال',
    updateFailed: /تعذّر تنزيل التحديث\./,
    tryAgain: /^(?:حاول|حاولي) مرة أخرى$/,
  },
};

/**
 * The search page's inline error state.
 *
 * @param page - The page.
 * @returns Its locator.
 */
function errorState(page: Page): Locator {
  return page.locator('tm-search-host tm-error-state');
}

/**
 * Waits in real time, on the runner's own clock, which the page's installed
 * clock does not move: the time a read the page's timers set off takes to
 * reach the flow's route.
 *
 * @param ms - How long, in milliseconds.
 */
async function realWait(ms: number): Promise<void> {
  await new Promise((settle) => setTimeout(settle, ms));
}

/** The refusals {@link refuseReads} serves, and their release. */
interface RefusedReads {
  /** How many reads were refused so far. */
  readonly count: number;
  /** Lets every later read through to the server. */
  release(): Promise<void>;
}

/**
 * Refuses the customers' search reads of the live tenant with `412
 * client-outdated`, as a server of another build refuses an old contract,
 * until released.
 *
 * @param page - The page, whose context's reads are refused.
 * @param build - The build the refusal reports in `Tellma-Build`.
 * @param onRefuse - Runs at each refusal, before it is answered.
 * @returns The refusals so far, and their release.
 */
async function refuseReads(
  page: Page,
  build: string,
  onRefuse: () => void = () => undefined,
): Promise<RefusedReads> {
  let count = 0;
  const matches = (url: URL): boolean => url.pathname === '/1/api/web/customers/query';
  const handler = async (route: Route): Promise<void> => {
    if (route.request().method() !== 'POST') {
      await route.fallback();
      return;
    }
    onRefuse();
    count += 1;
    await route.fulfill(
      tmProblemResponse({
        status: 412,
        code: 'client-outdated',
        headers: { 'Tellma-Build': build },
      }),
    );
  };
  await page.context().route(matches, handler);
  return {
    get count() {
      return count;
    },
    release: () => page.context().unroute(matches, handler),
  };
}

test.describe('updates and network', () => {
  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/tenants');
    await warmUp(page, '/1');
  });

  test('a hung request does not block navigation', async ({ page, text }) => {
    await page.goto('/tenants');
    await expect(page.getByRole('heading', { level: 1, name: text.chooseTenant })).toBeVisible();
    const hold = await holdNetwork(page);

    // Every server request from here on hangs; the warm app still moves between pages.
    await page.getByRole('link', { name: 'Acme', exact: true }).click();

    await expect(page).toHaveURL('/1');
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: text.chooseTenant })).toBeVisible();
    await hold.release();
  });

  // --- A page's own read refused as outdated (spec 0024 §5.6, §11): the customers' search page's read ---
  test('a page read answered 412 by a newer server build shows Reload, which reloads into the new version', async ({
    page,
    lang,
    text,
  }) => {
    const words = OUTDATED_TEXT[lang];
    await page.goto('/1');
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
    // The deployment is published with the refusal: the worker's earlier checks find nothing newer.
    const deployment = await serveNewerVersion(page.context(), false);
    const refused = await refuseReads(page, NEWER_BUILD, () => deployment.publish());

    // --- The read is refused at once, and the page offers Reload ---
    await page.goto('/1/customers?view=grid');
    const state = errorState(page);
    await expect(state.getByText(words.updated)).toBeVisible();
    expect(refused.count, 'one refused read, never retried').toBe(1);
    const reload = state.getByRole('button', { name: words.reload, exact: true });
    await expect(reload).toBeVisible();

    // --- Reload gets the new version, then reloads into it; the new server answers the read ---
    await refused.release();
    const reloaded = page.waitForEvent('load');
    await reload.click();
    await reloaded;
    await expect(gridRows(page).first()).toBeVisible();
    await expect(errorState(page)).toHaveCount(0);
    await expect.poll(async () => (await workerVersions(page)).onLatest).toBe(true);
    await page.context().unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('a page read answered 412 by an older server build is read again once after 30 s, then shows Try again', async ({
    page,
    lang,
    text,
  }) => {
    const words = OUTDATED_TEXT[lang];
    // The page's timers run on a clock the flow moves, so the retry's 30 s pass at once.
    await page.clock.install();
    const sent = await recordTelemetry(page.context());
    await page.goto('/1');
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
    const refused = await refuseReads(page, OLDER_BUILD);

    // --- The first refusal reaches the page, which keeps loading and shows nothing ---
    const first = page.waitForResponse(
      (response) => isRead(new URL(response.url()), 'customers') && response.status() === 412,
    );
    await page.goto('/1/customers?view=grid');
    await first;
    // The page's time once the refusal has reached it.
    const refusedAt = await page.evaluate(() => Date.now());
    await expect(region(page)).toHaveAttribute('aria-busy', 'true');

    // --- The page judges the refusal at once and schedules its one retry ---
    // The answer reaching the network is not the page handling it: the page
    // judges the builds (with a chunk it loads then) and only then starts the
    // 30 s, a moment later, longer on a busy machine. The clock moves only
    // once the page has reported the retry, and from the time it did, so a
    // late start cannot fall after the first move and push the retry past it.
    const scheduled = await sentTelemetry(
      page,
      sent,
      'tm.api.retry',
      1,
      (item) => item.properties['reason'] === 'server-outdated',
    );
    expect(scheduled, 'retries scheduled').toHaveLength(1);
    const scheduledAt = Date.parse(scheduled[0]!.at);
    // The verdict on an older build comes at once (spec 0024 §5.6). The
    // bound leaves room for the verdict's chunk to load on a busy machine.
    const judged = scheduledAt - refusedAt;
    test.info().annotations.push({ type: '412 verdict gap', description: `${judged} ms` });
    // A GitHub workflow command, so the run's summary shows the gap on every
    // runner, passing or not.
    if (process.env['CI']) {
      const measure = `The older build's 412 was judged ${judged} ms after it reached the page (${test.info().project.name}).`;
      console.log(`::notice title=412 verdict gap::${measure}`);
    }
    expect(judged, 'ms from the refusal to the retry scheduled').toBeLessThan(VERDICT_BOUND_MS);
    const due = scheduledAt + 30_000;

    // --- At 29 s, still the one read, still loading, and no error shown ---
    // The clock stops at 28.5 s, so the waits below cannot move it on, and
    // runs on to 29 s: the app's renders are timers too, so a change a timer
    // made by 29 s is on screen for the checks.
    const short = due - 1_500 - (await page.evaluate(() => Date.now()));
    expect(short, 'the wait left once the retry is scheduled, less 1.5 s').toBeGreaterThan(0);
    await page.clock.pauseAt(due - 1_500);
    await page.clock.runFor(500);
    await realWait(1_000);
    expect(refused.count, 'reads before the retry is due').toBe(1);
    await expect(errorState(page)).toHaveCount(0);
    await expect(region(page)).toHaveAttribute('aria-busy', 'true');

    // --- By 31 s, the one retry, with the clock stopped there; its refusal is shown ---
    await page.clock.runFor(2_000);
    await expect.poll(() => refused.count, { message: 'the one retry, by 31 s' }).toBe(2);
    // From here the clock passes on its own again.
    await page.clock.resume();
    const state = errorState(page);
    await expect(state.getByText(words.beingUpdated)).toBeVisible();
    const retry = state.getByRole('button', { name: words.tryAgain });
    await expect(retry).toBeVisible();

    // --- Never retried on its own: a minute later, still two reads, and the state stays ---
    await page.clock.fastForward(60_000);
    await realWait(1_000);
    expect(refused.count, 'reads a minute after the state showed').toBe(2);
    await expect(state.getByText(words.beingUpdated)).toBeVisible();

    // --- The instance is updated: Try again reads the page ---
    await refused.release();
    await retry.click();
    await expect(gridRows(page).first()).toBeVisible();
    await expect(errorState(page)).toHaveCount(0);
    await page.context().unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('a 412 whose update download is blocked says so, then offers Reload anyway, which reloads', async ({
    page,
    lang,
    text,
  }) => {
    const words = OUTDATED_TEXT[lang];
    await page.goto('/1');
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
    // The update's download fails: the worker cannot read its manifest.
    await page.context().route(
      (url) => url.pathname === '/ngsw.json',
      (route) => route.abort('internetdisconnected'),
    );
    const refused = await refuseReads(page, NEWER_BUILD);

    await page.goto('/1/customers?view=grid');
    const state = errorState(page);
    await expect(state.getByText(words.updated)).toBeVisible();
    const reload = state.getByRole('button', { name: words.reload, exact: true });
    const anyway = state.getByRole('button', { name: words.reloadAnyway });
    await expect(anyway).toHaveCount(0);

    // --- The first failed download says so and keeps Reload; the second adds Reload anyway ---
    await reload.click();
    await expect(state).toContainText(words.updateFailed);
    await expect(reload).toBeEnabled();
    await expect(anyway).toHaveCount(0);
    await reload.click();
    await expect(anyway).toBeVisible();

    // --- Reload anyway is a plain reload; the server now answers the read ---
    await refused.release();
    const reloaded = page.waitForEvent('load');
    await anyway.click();
    await reloaded;
    await expect(gridRows(page).first()).toBeVisible();
    await expect(errorState(page)).toHaveCount(0);
    await page.context().unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('the update banner shows when the worker finds a new version, and its dismiss closes it', async ({
    page,
    lang,
  }) => {
    await serveNewerVersion(page.context());
    await page.goto('/1');
    const bar = bannerBar(page);
    await expect(bar).toBeVisible({ timeout: 30_000 });
    await expect(bar).toHaveAttribute('data-tone', 'info');
    await expect(bar.locator('.tm-banner-bar__message')).toContainText(ATTENTION_TEXT[lang].update);
    await bar.locator('.tm-banner-bar__dismiss').click();
    await expect(bar).toHaveCount(0);
    await page.context().unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('an old tab whose background client sync answers 412 after a deployment shows the update banner', async ({
    page,
    text,
    lang,
  }) => {
    // The tenant-wide change syncs after a jitter of up to 10 s, then the worker downloads the update.
    test.setTimeout(120_000);
    const hub = await hubEvents(page);
    // The deployment is not out yet: the worker's check at launch finds nothing newer.
    const deployment = await serveNewerVersion(page.context(), false);
    await page.goto('/1');
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
    await expect(bannerBar(page)).toHaveCount(0);

    // --- The deployment: a newer server refuses the old tab's calls, and the worker's manifest is newer ---
    let refusedSyncs = 0;
    await page.context().route(
      (url) => tmIsServerPath(url.pathname) && !url.pathname.includes('/hub'),
      async (route) => {
        deployment.publish();
        if (new URL(route.request().url()).pathname === '/1/api/web/client/sync') {
          refusedSyncs++;
        }
        await route.fulfill(
          tmProblemResponse({
            status: 412,
            code: 'client-outdated',
            headers: { 'Tellma-Build': NEWER_BUILD },
          }),
        );
      },
    );

    // --- The tenant's settings change, so the old tab syncs in the background: the banner follows ---
    await hub.send('cache.changed', { tag: 'tenant' });
    await expect
      .poll(() => refusedSyncs, { message: 'the background sync was refused', timeout: 30_000 })
      .toBeGreaterThan(0);
    const bar = bannerBar(page);
    await expect(bar).toBeVisible({ timeout: 30_000 });
    await expect(bar.locator('.tm-banner-bar__message')).toContainText(ATTENTION_TEXT[lang].update);
    await page.context().unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('the offline banner shows while the device is offline, and closes once it is back', async ({
    page,
    text,
    lang,
  }) => {
    await page.goto('/1');
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
    const online = await goOffline(page);
    const bar = bannerBar(page);
    await expect(bar).toBeVisible({ timeout: OFFLINE_BANNER_MS + 10_000 });
    await expect(bar).toHaveAttribute('data-tone', 'error');
    await expect(bar.locator('.tm-banner-bar__message')).toContainText(
      ATTENTION_TEXT[lang].offline,
    );
    await online();
    await expect(bar).toHaveCount(0, { timeout: 30_000 });
  });
});
