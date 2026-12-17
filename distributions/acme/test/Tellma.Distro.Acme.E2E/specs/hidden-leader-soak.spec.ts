// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';
import { signInAs, tmE2eHost, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import {
  expectVisibility,
  hubLock,
  launchRealTabs,
  openTab,
  tabsShape,
  visibility,
  watchHub,
} from '../support/tabs';

// The hidden-leader soak (spec 0025 §14): a leader tab that stays hidden for
// 15 minutes keeps its one hub connection, and no follower takes the lead.
// Chromium throttles a hidden tab's timers, and intensively once it has
// been hidden for five minutes, so the connection's own heartbeats slow to
// about one a minute: the server's client timeout and the followers' rules
// must ride that out. The tabs are real tabs of one window, so the leader is
// hidden and throttled as a user's background tab is. It runs nightly, in
// the English project alone, on Linux and on Windows.

/** The tenant the tabs show. */
const TENANT = 1;

/** How long the leader stays hidden. */
const SOAK_MS = 15 * 60_000;

/** How often the flow checks on the leader while it waits. */
const CHECK_MS = 60_000;

/** The window members the timer probe records in. */
interface ThrottleWindow {
  /** The gaps between the probe's ticks, in milliseconds. */
  __acmeTimerGaps?: number[];
}

test.describe('the hidden-leader soak', () => {
  test('a hidden leader keeps one hub connection for 15 minutes, with no change of leader @nightly', async ({
    cast,
  }, testInfo) => {
    test.setTimeout(SOAK_MS + 10 * 60_000);
    // On the Windows runner a real tab brought to the front has sometimes left the other tab
    // visible too, as if each had a window of its own: a failed wait on a tab's visibility reports
    // each tab's window and visibility record first, and a run notes the tabs' shape as it ends.
    const origin = tmE2eHost().origin;
    const tabs = await launchRealTabs();
    // The flow's tabs, by name, as they open.
    const named: Record<string, Page> = {};
    try {
      const { context } = tabs;

      // --- The leader: the first tab, with its hub up ---
      const leader = context.pages()[0] ?? (await context.newPage());
      named['leader'] = leader;
      const leaderHub = watchHub(leader);
      await signInAs(leader, cast.user);
      await warmUp(leader, `${origin}/1`);
      await expect.poll(() => leaderHub.connected(), { timeout: 30_000 }).toBe(true);
      const holder = (await hubLock(leader, TENANT)).holder;
      expect(holder).not.toBeNull();

      // A chained one-second timer in the leader, whose gaps show how hard the browser throttles
      // its timers while it is hidden: the report's evidence of intensive throttling.
      await leader.evaluate(() => {
        const gaps: number[] = [];
        (window as ThrottleWindow).__acmeTimerGaps = gaps;
        let last = performance.now();
        const tick = (): void => {
          const now = performance.now();
          gaps.push(now - last);
          last = now;
          setTimeout(tick, 1_000);
        };
        setTimeout(tick, 1_000);
      });

      // --- A follower opens in front, which hides the leader ---
      const follower = await openTab(context, `${origin}/1`);
      named['follower'] = follower.page;
      await expectVisibility(tabs, leader, 'hidden', named);
      await expect.poll(async () => (await hubLock(follower.page, TENANT)).waiting).toBe(1);

      // --- Fifteen minutes: every minute the leader still holds the lock and its connection ---
      const end = Date.now() + SOAK_MS;
      while (Date.now() < end) {
        await follower.page.waitForTimeout(Math.min(CHECK_MS, end - Date.now()));
        expect((await hubLock(follower.page, TENANT)).holder, 'the leader is unchanged').toBe(
          holder,
        );
        expect(leaderHub.connected(), "the leader's connection is up").toBe(true);
      }

      // --- One connection throughout, never closed; the follower never connected ---
      expect(leaderHub.opened()).toBe(1);
      expect(leaderHub.closed()).toBe(0);
      expect(follower.hub.opened()).toBe(0);
      expect(await visibility(leader)).toBe('hidden');

      // --- The throttling the leader ran under, for the report ---
      const gaps = await leader.evaluate(() => (window as ThrottleWindow).__acmeTimerGaps ?? []);
      testInfo.annotations.push({
        type: 'throttling',
        description: `the longest gap of the hidden leader's chained 1 s timer: ${Math.round(Math.max(0, ...gaps))} ms over ${gaps.length} ticks`,
      });
    } finally {
      testInfo.annotations.push({ type: 'tabs', description: await tabsShape(tabs, named) });
      await tabs.close();
    }
    expect(tabs.csp.violations(), 'no page violated the content security policy').toEqual([]);
  });
});
