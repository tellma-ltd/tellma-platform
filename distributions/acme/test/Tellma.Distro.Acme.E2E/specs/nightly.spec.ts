// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { holdNetwork, signInAs, warmUp } from '@tellma/core-testing/e2e';

import {
  ACME_PERF_MULTIPLIER,
  ACME_TIMING_SAMPLES,
  expect,
  headingShownAt,
  median,
  test,
} from '../support/acme';
import {
  dashboardLaunch,
  type DashboardLaunch,
  deleteDashboards,
  saveSalesOverview,
  tilesSettled,
} from '../support/dashboards';
import { holdUserWrites, releaseUserWrites } from '../support/entity';
// The nightly's performance probes, whatever suite they belong to, check the CPU throttle and write
// their figures one way, for the summary and the artifact of the job that runs them. Both files are
// the platform's own test support, outside any package, so they are reached by path.
import {
  MID_TIER_SLOWDOWN,
  slowCpu,
  type SlowedCpu,
} from '../../../../../client/e2e/support/cpu-throttle';
import { recordFigures } from '../../../../../client/e2e/support/performance-figures';

// The nightly gates (spec 0024 §12), all through Chromium's DevTools
// protocol: the app is installable; a signed-in cold launch on Slow 4G
// with the CPU slowed four times paints its largest content within four
// seconds, a warning only; and a warm launch shows its chrome within 500 ms
// with the CPU slowed four times, the median of a few launches. The warm
// budget is a quiet machine's, times the CI multiplier; the cold budget,
// bound by the emulated network, takes none.

/** Slow 4G as Lighthouse's DevTools throttling applies it: 562.5 ms of latency, 1.6 Mbps down and 750 kbps up, less its overhead. */
const SLOW_4G = {
  offline: false,
  latency: 562.5,
  downloadThroughput: (1.6 * 1024 * 1024 * 0.9) / 8,
  uploadThroughput: (750 * 1024 * 0.9) / 8,
};

/** The built app the suite was given, or empty when it builds one from the sources. */
const WEBROOT = process.env['TELLMA_E2E_WEBROOT'] ?? '';

/** The cold launch's largest-contentful-paint budget, which only warns. */
const COLD_LCP_MS = 4_000;

// The quiet machine's target is 300 ms. 500 ms is a raised interim bound, which still catches a
// regression while the median sits above the target; it comes back down to 300 ms with
// https://github.com/tellma-ltd/tellma-platform/issues/20.
/**
 * The warm chrome's budget with the CPU slowed four times, on a quiet
 * machine: an interim bound, raised above the 300 ms target.
 */
const WARM_CHROME_MS = 500;

test.describe('nightly gates', () => {
  test('the app is installable @nightly', async ({ page, cast }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/1');

    const cdp = await page.context().newCDPSession(page);
    const { installabilityErrors } = (await cdp.send('Page.getInstallabilityErrors')) as {
      installabilityErrors: { errorId: string }[];
    };

    expect(installabilityErrors.map((error) => error.errorId)).toEqual([]);
  });

  test('a cold launch on Slow 4G paints its largest content within four seconds @perf', async ({
    page,
    browser,
    text,
    cast,
  }) => {
    // A signed-in user's cold launch: a fresh context that carries the app's
    // session cookies and nothing the app stored, so the launch makes no
    // sign-in round trip and finds neither the worker nor the launch documents.
    await signInAs(page, cast.user);
    const { cookies } = await page.context().storageState();
    const context = await browser.newContext({
      baseURL: test.info().project.use.baseURL,
      ignoreHTTPSErrors: true,
      locale: test.info().project.use.locale,
      storageState: { cookies, origins: [] },
    });
    try {
      await context.addInitScript(() => {
        new PerformanceObserver((list) => {
          const last = list.getEntries().at(-1);
          if (last) {
            (window as { __acmeLcp?: number }).__acmeLcp = last.startTime;
          }
        }).observe({ type: 'largest-contentful-paint', buffered: true });
      });
      const cold = await context.newPage();
      // The figure stands for production only while the scripts and styles arrive compressed.
      const uncompressed: string[] = [];
      cold.on('response', (response) => {
        const { pathname } = new URL(response.url());
        if (/\.(?:js|css)$/.test(pathname) && !response.headers()['content-encoding']) {
          uncompressed.push(pathname);
        }
      });
      const cdp = await context.newCDPSession(cold);
      await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions', SLOW_4G);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

      await cold.goto('/');
      await expect(cold.getByRole('heading', { level: 1, name: text.home })).toBeVisible({
        timeout: 60_000,
      });
      // The largest paint is final once the user acts; a click on the page's title ends it.
      await cold.getByRole('heading', { level: 1 }).click();
      const { lcp, redirects } = await cold.evaluate(() => ({
        lcp: (window as { __acmeLcp?: number }).__acmeLcp ?? null,
        redirects: (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming)
          .redirectCount,
      }));

      expect(lcp).not.toBeNull();
      // A given app comes with the published web host (host/web-host.mjs), which serves its files precompressed as
      // production does. Without that host the measure would be of files four times larger, so it is no measure.
      if (WEBROOT !== '') {
        expect(
          existsSync(join(WEBROOT, '..', 'Tellma.Distro.Acme.Web.dll')),
          `The app at ${WEBROOT} has no published web host beside it.`,
        ).toBe(true);
        expect(uncompressed).toEqual([]);
      }
      const measure = `The cold launch's largest paint took ${Math.round(lcp!)} ms after ${redirects} redirects.`;
      test.info().annotations.push({ type: 'lcp', description: measure });
      // GitHub workflow commands, so the run's summary shows the measure, and a
      // warning over the budget. Network emulation runs no slower on a slow
      // runner, so the budget takes no CI multiplier.
      if (process.env['CI']) {
        console.log(`::notice title=Cold launch LCP::${measure}`);
      }
      if (lcp! > COLD_LCP_MS) {
        const warning = `${measure} The budget is ${COLD_LCP_MS} ms.`;
        test.info().annotations.push({ type: 'warning', description: warning });
        if (process.env['CI']) {
          console.log(`::warning title=Cold launch LCP::${warning}`);
        }
      }
    } finally {
      await context.close();
    }
  });

  test('a warm launch shows its chrome within 500 ms with the CPU slowed four times @perf', async ({
    page,
    text,
    cast,
  }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/1');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

    const shown: number[] = [];
    for (let sample = 0; sample < ACME_TIMING_SAMPLES; sample++) {
      await page.goto('/1', { waitUntil: 'commit' });
      shown.push(await headingShownAt(page, text.home));
    }

    test.info().annotations.push({
      type: 'warm chrome',
      description: `${shown.map(Math.round).join(', ')} ms`,
    });
    // A GitHub workflow command, so the run's summary shows the median, its
    // samples and the bound they meet on every runner, passing or not.
    const bound = WARM_CHROME_MS * ACME_PERF_MULTIPLIER;
    if (process.env['CI']) {
      const measure = `The warm launch's median is ${median(shown).toFixed(1)} ms (samples ${shown.map((at) => at.toFixed(1)).join(', ')} ms), against a bound of ${bound} ms (${WARM_CHROME_MS} ms times ${ACME_PERF_MULTIPLIER}).`;
      console.log(`::notice title=Warm launch median::${measure}`);
    }
    expect(median(shown)).toBeLessThanOrEqual(bound);
  });

  // The launch of a landing page other than the home (spec 0024 §12, spec 0035 §17). It reports
  // and judges no time, while the runners' figures are established; it fails only when it measured
  // nothing, such as a CPU that was not slowed. Its figures compare nights, so on the Linux runner
  // that records them it runs after the other gates, alone on one worker, by its @throttled tag.
  test('a warm launch of a stored dashboard, with the CPU slowed four times, reports when its title row and its skeleton show @perf @throttled', async ({
    page,
    cast,
  }) => {
    await signInAs(page, cast.admin);
    await warmUp(page, '/1');

    // --- The flow's dashboard, opened once so the device holds its chunks ---
    const call = page.waitForRequest((request) => request.url().includes('/1/api/web/'));
    await page.goto('/1');
    const client = (await call).headers()['tellma-client']!;
    // The page's preference writes, such as the recents, are held: the administrator is shared.
    await holdUserWrites(page.context());
    const saved = await saveSalesOverview(page, client);
    const path = `/1/dashboards/${saved.id}?p.Year=2024`;
    // Both released in the finally block, so a failure cannot hold or slow the clean-up.
    let hold: Awaited<ReturnType<typeof holdNetwork>> | null = null;
    let cpu: SlowedCpu | null = null;
    try {
      await page.goto(path);
      await tilesSettled(page);

      // --- Warm and slowed, every server request held: the device's own part of the launch ---
      hold = await holdNetwork(page);
      cpu = await slowCpu(page);
      const launches: DashboardLaunch[] = [];
      for (let sample = 0; sample < ACME_TIMING_SAMPLES; sample++) {
        await page.goto(path, { waitUntil: 'commit' });
        launches.push(await dashboardLaunch(page));
      }
      const titleRow = launches.map((launch) => launch.titleRow);
      const skeleton = launches.map((launch) => launch.skeleton);
      recordFigures(test.info(), {
        probe: 'Stored dashboard, warm launch',
        conditions: {
          browser: `Chromium ${page.context().browser()!.version()}`,
          'CPU slowdown': `${MID_TIER_SLOWDOWN}x asked, ${cpu.measured.toFixed(1)}x measured`,
          server: 'every request held',
        },
        figures: [
          { name: 'Title row shown', unit: 'ms', samples: titleRow },
          { name: 'Body skeleton shown', unit: 'ms', samples: skeleton },
        ],
      });
      // The medians on the run's own page too, on every runner the flow runs on.
      if (process.env['CI']) {
        const measure = `The warm launch of a stored dashboard shows its title row at a median of ${median(titleRow).toFixed(1)} ms and its body's skeleton at ${median(skeleton).toFixed(1)} ms, with the CPU slowed four times.`;
        console.log(`::notice title=Dashboard warm launch median::${measure}`);
      }
    } finally {
      await cpu?.restore();
      await hold?.release();
      await deleteDashboards(page, client, [saved.id]);
      await releaseUserWrites(page);
    }
  });
});
