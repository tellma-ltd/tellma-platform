// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import {
  hubLock,
  installTabControls,
  leaveAndReport,
  openTab,
  recordLeaderAcquired,
  setTabHidden,
  setTabMuted,
} from '../support/tabs';

// The hung-leader rule in each engine (spec 0025 §7.3, §14): a hidden
// leader that stops answering the other tabs, as a browser that suspends a
// hidden tab leaves it, is replaced when a follower comes into view. The
// follower probes, hears nothing for 5 s and steals the hub lock, each step
// over the engine's own Web Locks and broadcast channels. Playwright's pages
// report themselves visible in every engine, and no engine's suspension can
// be asked for, so the flow hides the tabs and stops the leader answering
// through the tab controls; the leader's scripts still run, so it sees the
// steal and gives the lead up. The rule is the same in every language, so
// the flow runs in English alone.

/** The tenant the tabs show. */
const TENANT = 1;

/** How long a follower waits for its leader's answer before it counts the leader hung. */
const HUNG_MS = 5_000;

/** The longest wait before a steal, after the hung wait. */
const STEAL_JITTER_MS = 2_000;

test.describe('a hung leader', () => {
  test('a hidden leader that stops answering is replaced when a follower comes into view @cross-engine', async ({
    page,
    context,
    cast,
    browserName,
  }) => {
    await installTabControls(context);
    const acquired = recordLeaderAcquired(context);
    await signInAs(page, cast.user);
    // Only Chromium registers the service worker over the host's development certificate, with
    // the switch its project launches with; the other engines launch cold, as they would warm.
    if (browserName === 'chromium') {
      await warmUp(page, '/1');
    } else {
      await page.goto('/1');
    }

    // --- The first tab leads; a second waits for the lock, and goes out of view ---
    await expect.poll(async () => (await hubLock(page, TENANT)).holder).not.toBeNull();
    const hung = (await hubLock(page, TENANT)).holder;
    const follower = await openTab(context, '/1');
    await expect.poll(async () => (await hubLock(follower.page, TENANT)).waiting).toBe(1);
    await setTabHidden(follower.page, true);

    // --- The leader goes out of view, then stops hearing and answering the other tabs ---
    await setTabHidden(page, true);
    await setTabMuted(page, true);

    // --- The follower comes into view, probes, waits out the hung wait and steals ---
    const shownAt = Date.now();
    await setTabHidden(follower.page, false);
    await expect
      .poll(async () => (await hubLock(follower.page, TENANT)).holder, { timeout: 20_000 })
      .not.toBe(hung);
    const tookMs = Date.now() - shownAt;
    expect(tookMs).toBeGreaterThanOrEqual(HUNG_MS - 500);
    // A slow engine on a shared runner takes its share past the jitter.
    expect(tookMs).toBeLessThanOrEqual(HUNG_MS + STEAL_JITTER_MS + 8_000);

    // --- The old leader saw the steal and waits for the lock as a follower ---
    await expect.poll(async () => (await hubLock(page, TENANT)).waiting).toBe(1);
    await setTabMuted(page, false);

    // --- The new leader reports how it took the lead: through the hung-leader rule ---
    await leaveAndReport(follower.page);
    expect(acquired.get(follower.page) ?? []).toContain('stolen-hung');
  });
});
