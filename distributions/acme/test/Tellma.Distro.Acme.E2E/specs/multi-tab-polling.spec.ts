// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { BrowserContext, Page } from '@playwright/test';
import { signInAs, tmE2eHost, warmUp } from '@tellma/core-testing/e2e';

import { ACME_PRINCIPALS, expect, test } from '../support/acme';
import {
  type SentSync,
  expectVisibility,
  hubLock,
  launchRealTabs,
  openTab,
  recordSyncTriggers,
  recordSyncs,
  syncTriggers,
  tabsShape,
  watchHub,
} from '../support/tabs';

// Degraded polling with realtime off (spec 0025 §8.7, §14): the leader
// syncs the tenant every 60 s while one of the tenant's tabs is visible, its
// own or a follower's, and not at all while none is. The tabs are real tabs
// of one window, which a hidden tab's timers throttle in, and the flow waits
// out whole minutes, so it runs nightly, in the English project alone, on
// Linux and on Windows.

/** The tenant the tabs show. */
const TENANT = 1;

/** How often the leader polls while a tab is visible. */
const POLL_MS = 60_000;

/** How long the flow watches a phase that has no poll in it. */
const QUIET_MS = 2 * POLL_MS + 10_000;

/**
 * Turns realtime off for the context's tabs: every sync's answer reports a
 * tenant without realtime, as a deployment without the hub does. The answer
 * is rewritten in the page, since the browser's own request context does not
 * ignore the host's certificate.
 *
 * @param context - The context.
 * @returns A promise that settles once the rewrite is installed.
 */
async function realtimeOff(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const response = await fetch(input, init);
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      if (!url.pathname.endsWith('/api/web/client/sync') || !response.ok) {
        return response;
      }
      const body = (await response.clone().json()) as { tenant?: Record<string, unknown> };
      if (body.tenant !== undefined) {
        body.tenant = { ...body.tenant, realtime: false };
      }
      return new Response(JSON.stringify(body), {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    };
  });
}

/**
 * Whether two of some syncs are one poll apart: the leader's polls keep
 * their minute whatever other sync comes between them.
 *
 * @param syncs - The syncs.
 * @param least - The shortest gap that counts, in milliseconds.
 * @param most - The longest gap that counts, in milliseconds.
 * @returns The gaps between every two of them, for the report, and whether one counts.
 */
function onePollApart(
  syncs: readonly SentSync[],
  least: number,
  most: number,
): { readonly gaps: readonly number[]; readonly found: boolean } {
  const gaps = syncs.flatMap((first, index) =>
    syncs.slice(index + 1).map((second) => second.at - first.at),
  );
  return { gaps, found: gaps.some((gap) => gap >= least && gap <= most) };
}

test.describe('realtime off', () => {
  test('the leader polls every 60 s while one of its tabs is visible, and never while none is @nightly', async () => {
    test.setTimeout(12 * 60_000);
    // A failed wait on a tab's visibility reports each tab's window and visibility record first,
    // and a run notes each visible phase's gaps between syncs, and the tabs' shape as it ends.
    const origin = tmE2eHost().origin;
    const tabs = await launchRealTabs();
    // The flow's tabs, by name, as they open.
    const named: Record<string, Page> = {};
    try {
      const { context } = tabs;
      await realtimeOff(context);
      await recordSyncTriggers(context);
      const syncs = recordSyncs(context, TENANT);
      const since = (at: number): SentSync[] => syncs.filter((sync) => sync.at > at);
      // Notes a phase's gaps between syncs in the report, passed or failed.
      const note = (type: string, gaps: readonly number[]): void => {
        test.info().annotations.push({ type, description: `${gaps.join(', ')} ms` });
      };

      // --- The leader: the first tab; a follower opens in front of it ---
      const leader = context.pages()[0] ?? (await context.newPage());
      named['leader'] = leader;
      const leaderHub = watchHub(leader);
      // The tabs tester, whose preferences no long flow writes, so no other flow's write moves the
      // tags a hidden tab's answer reports.
      await signInAs(leader, ACME_PRINCIPALS.tabs);
      await warmUp(leader, `${origin}/1`);
      const follower = await openTab(tabs, `${origin}/1`);
      named['follower'] = follower.page;
      await expect.poll(async () => (await hubLock(follower.page, TENANT)).waiting).toBe(1);

      // --- The leader in front: it polls once a minute ---
      // Each phase's clock starts before its tab comes to the front: the tab acts on the change at
      // once, so a sync it sends then may land before the flow has read the visibility it waits for.
      const shown = Date.now();
      await leader.bringToFront();
      await expectVisibility(tabs, leader, 'visible', named);
      await expectVisibility(tabs, follower.page, 'hidden', named);
      await expect
        .poll(() => since(shown).length, { timeout: 2 * POLL_MS + 30_000, intervals: [1_000] })
        .toBeGreaterThanOrEqual(2);
      const visible = onePollApart(since(shown), POLL_MS - 2_000, POLL_MS + 6_000);
      note('leader gaps', visible.gaps);
      expect(visible.found, `the gaps: ${visible.gaps.join(', ')} ms`).toBe(true);
      expect(since(shown).every((sync) => sync.page === leader)).toBe(true);
      // The election added no sync of its own: the leader's revalidation finds the cold entry's
      // sync, even one still in flight as the tab is elected (spec 0025 §7.2 step 2). Such a sync
      // would come 2 s after the election, at the throttle's end, before or after the phase's
      // clock starts, and the first poll, timed from the election, under a minute after it. Its
      // telemetry names it whichever way it falls, while a sync a reported tag starts, which a
      // parallel flow may cause, names another trigger. Every batch holding the launch's syncs
      // has been sent by now: a tab sends its queue within 30 s of an item.
      const triggers = [...(await syncTriggers(leader)), ...(await syncTriggers(follower.page))];
      expect(triggers, 'the triggers of the syncs the tabs completed').toContain('cold');
      expect(triggers, 'the triggers of the syncs the tabs completed').not.toContain('leader');

      // --- Another tab in front: no tab of the tenant is visible, and nothing polls ---
      const blank = await tabs.newTab();
      named['blank'] = blank;
      await expectVisibility(tabs, leader, 'hidden', named);
      await expectVisibility(tabs, follower.page, 'hidden', named);
      const hidden = Date.now();
      await blank.waitForTimeout(QUIET_MS);
      expect(since(hidden), 'no sync while every tab of the tenant is hidden').toEqual([]);

      // --- The follower in front: its probe gets the overdue poll at once, then one a minute ---
      const returned = Date.now();
      await follower.page.bringToFront();
      await expectVisibility(tabs, follower.page, 'visible', named);
      await expect
        .poll(() => since(returned).length, { timeout: POLL_MS + 30_000, intervals: [1_000] })
        .toBeGreaterThanOrEqual(2);
      expect(since(returned)[0]!.at - returned).toBeLessThanOrEqual(5_000);
      const followed = onePollApart(since(returned), POLL_MS - 5_000, POLL_MS + 10_000);
      note('follower gaps', followed.gaps);
      expect(followed.found, `the gaps: ${followed.gaps.join(', ')} ms`).toBe(true);
      // The hidden leader polls; the follower only asks it to.
      expect(since(returned).every((sync) => sync.page === leader)).toBe(true);

      // --- Realtime was off throughout: no tab opened the hub ---
      expect(leaderHub.opened()).toBe(0);
      expect(follower.hub.opened()).toBe(0);
    } finally {
      test.info().annotations.push({ type: 'tabs', description: await tabsShape(tabs, named) });
      await tabs.close();
    }
    expect(tabs.csp.violations(), 'no page violated the content security policy').toEqual([]);
  });
});
