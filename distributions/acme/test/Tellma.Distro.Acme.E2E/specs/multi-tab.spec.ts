// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { BrowserContext, Page } from '@playwright/test';
import { signInAs, tmBootFacts, tmStoredDocs, warmUp } from '@tellma/core-testing/e2e';

import {
  ACME_PERF_MULTIPLIER,
  ACME_PRINCIPALS,
  ACME_TIMING_SAMPLES,
  expect,
  median,
  test,
} from '../support/acme';
import { holdUserWrites, releaseUserWrites } from '../support/entity';
import { SHELL_TEXT, pinChips, pinnedBar } from '../support/shell';
import {
  type HubWatch,
  callWeb,
  comeIntoView,
  hubLock,
  myUserId,
  openTab,
  recordPaths,
  recordSyncs,
  refresherSettled,
  watchHub,
} from '../support/tabs';

// The scenarios of several tabs of one browser against the real server
// (spec 0025 §14): the hub moves to a follower when its leader closes or
// stops answering; an administrator's edit of a user's pins reaches every
// tab of that user through one sync; a preference set in one tab shows in
// another before its write is answered; tree expansion is shared by the
// tabs of a sign-in, and a draft belongs to its own tab. The election, the
// bus and the store work the same in every language, so these flows run in
// the English project alone. The scenarios whose surfaces later specs ship
// are pending, each naming that spec.

/** The tenant every scenario runs in. */
const TENANT = 1;

/** How long a follower waits for its leader's answer before it counts the leader hung. */
const HUNG_MS = 5_000;

/** The thresholds the credit-review page offers, as its segments name them. */
const THRESHOLDS = ['75%', '90%', '100%'] as const;

/** The customer the draft flow edits, which no other flow edits. */
const DRAFT_CUSTOMER = 'C-017';

/** The pin the administrator gives the tabs tester. */
const PIN = { id: 'customer', url: 'customers', title: 'Customers' } as const;

/** The two pin preferences the administrator's edit writes and the flow's end clears. */
const PIN_KEYS = ['nav.pinned', 'nav.pinnedBarVisible'] as const;

/**
 * Waits until a tab has the hub of the tenant connected, which only the
 * leader does.
 *
 * @param hub - The tab's hub watch.
 */
async function hubUp(hub: HubWatch): Promise<void> {
  // The leader connects once its realtime chunk loads at idle, after the launch.
  await expect.poll(() => hub.connected(), { timeout: 30_000 }).toBe(true);
}

/**
 * The credit-review page's threshold segment that is not checked in a tab:
 * the one a click changes.
 *
 * @param page - The tab, on the credit-review page.
 * @returns The segment's name.
 */
async function uncheckedThreshold(page: Page): Promise<string> {
  for (const name of THRESHOLDS) {
    if (!(await page.getByRole('radio', { name, exact: true }).isChecked())) {
      return name;
    }
  }
  throw new Error('Every threshold reads checked.');
}

/**
 * Opens the credit-review page in a tab and waits for its threshold.
 *
 * @param page - The tab.
 */
async function openCreditReview(page: Page): Promise<void> {
  await page.goto('/1/credit-review');
  await expect(
    page.getByRole('heading', { level: 1, name: SHELL_TEXT.en.creditReview }),
  ).toBeVisible();
  await expect(page.getByRole('radiogroup')).toBeVisible();
}

/**
 * Whether a tab's session storage holds a draft with a value.
 *
 * @param page - The tab.
 * @param value - The value the draft holds.
 * @returns Whether it does.
 */
function drafted(page: Page, value: string): Promise<boolean> {
  return page.evaluate(
    (value) =>
      Object.keys(sessionStorage).some(
        (key) => key.startsWith('tm.draft:') && (sessionStorage.getItem(key) ?? '').includes(value),
      ),
    value,
  );
}

/**
 * Reads a customer's id by its code through tenant 1's API.
 *
 * @param page - A tab of a signed-in context.
 * @param code - The customer's code.
 * @returns The id.
 */
async function customerId(page: Page, code: string): Promise<number> {
  const response = await callWeb(page.context(), 'customers/query', {
    select: 'Id',
    filters: [`Code = '${code}'`],
    take: 1,
    includeInactive: true,
  });
  const body = (await response.json()) as { readonly rows?: { readonly rows: [number][] } };
  const row = body.rows?.rows[0];
  expect(row, `customer ${code} exists`).toBeDefined();
  return row![0];
}

/**
 * Signs in, opens a leader and two followers of tenant 1, and closes the
 * leader: one follower connects the hub and the other keeps waiting.
 *
 * @param page - The test's tab, which leads.
 * @param context - Its context.
 * @param user - The principal to sign in as.
 * @returns How long after the close the first follower's handshake was answered, in milliseconds.
 */
async function closeLeader(page: Page, context: BrowserContext, user: string): Promise<number> {
  await signInAs(page, user);
  const leader = watchHub(page);
  await warmUp(page, '/1');
  await hubUp(leader);
  const followers = [await openTab(context, '/1'), await openTab(context, '/1')];
  // Both followers wait for the hub lock, and neither connects while they do.
  await expect.poll(async () => (await hubLock(page, TENANT)).waiting).toBe(2);
  expect(followers.map((follower) => follower.hub.opened())).toEqual([0, 0]);

  // --- The leader closes; a follower is granted the lock and connects ---
  const closedAt = Date.now();
  await page.close();
  await expect
    .poll(() => followers.filter((follower) => follower.hub.connected()).length, {
      timeout: 15_000,
    })
    .toBe(1);
  const connectedAt = Math.min(...followers.flatMap((follower) => follower.hub.connectedAt()));

  // --- The other follower stays one ---
  const lock = await hubLock(followers[0]!.page, TENANT);
  expect(lock.waiting).toBe(1);
  expect(followers.reduce((sum, follower) => sum + follower.hub.opened(), 0)).toBe(1);
  return connectedAt - closedAt;
}

test.describe('several tabs', () => {
  // --- The election (§7) ---

  test('closing the leader tab hands the hub to exactly one follower', async ({
    page,
    context,
    cast,
  }) => {
    await closeLeader(page, context, cast.user);
  });

  test('closing the leader tab hands the hub to one follower within 2 s @perf', async ({
    page,
    context,
    cast,
  }) => {
    const elapsed = await closeLeader(page, context, cast.user);
    // The 2 s are the grant, the realtime chunk and the handshake: a slow runner's share of them
    // takes the multiplier.
    expect(elapsed).toBeLessThanOrEqual(2_000 * ACME_PERF_MULTIPLIER);
  });

  test('a leader paused in the debugger loses the hub to a visible follower', async ({
    page,
    context,
    cast,
  }) => {
    await signInAs(page, cast.user);
    const leader = watchHub(page);
    await warmUp(page, '/1');
    await hubUp(leader);
    const paused = (await hubLock(page, TENANT)).holder;
    const follower = await openTab(context, '/1');
    await expect.poll(async () => (await hubLock(follower.page, TENANT)).waiting).toBe(1);

    // --- The leader stops at its next statement: the follower's probe, which it never answers ---
    const debug = await context.newCDPSession(page);
    try {
      await debug.send('Debugger.enable');
      await debug.send('Debugger.pause');
      const probedAt = Date.now();
      await comeIntoView(follower.page);
      await expect
        .poll(async () => (await hubLock(follower.page, TENANT)).holder, { timeout: 20_000 })
        .not.toBe(paused);
      // The follower waited out the leader's 5 s before it stole.
      expect(Date.now() - probedAt).toBeGreaterThanOrEqual(HUNG_MS - 500);
      await hubUp(follower.hub);
      const stolen = (await hubLock(follower.page, TENANT)).holder;

      // --- Resumed, the old leader finds the lock gone, closes its connection and follows ---
      await debug.send('Debugger.resume');
      await expect.poll(() => leader.connected(), { timeout: 15_000 }).toBe(false);
      await expect.poll(async () => (await hubLock(page, TENANT)).waiting).toBe(1);

      // --- Its probe is answered, so after the hung wait and the steal's jitter nothing moved ---
      await comeIntoView(page);
      await page.waitForTimeout(HUNG_MS + 3_000);
      expect((await hubLock(page, TENANT)).holder).toBe(stolen);
      expect(follower.hub.connected()).toBe(true);
      expect(follower.hub.opened()).toBe(1);
    } finally {
      await debug.send('Debugger.resume').catch(() => undefined);
      await debug.detach().catch(() => undefined);
    }
  });

  // --- Sync (§4.4, §5.3) ---

  test("an administrator's edit of a user's pins reaches the user's three tabs with one sync", async ({
    page,
    newContext,
  }) => {
    // The administrator in the test's own context; the tabs tester, whom no other flow signs in
    // as, in three tabs of another.
    await signInAs(page, ACME_PRINCIPALS.admin);
    const tabsContext = await newContext();
    const first = await tabsContext.newPage();
    await signInAs(first, ACME_PRINCIPALS.tabs);
    const userId = await myUserId(tabsContext, TENANT);
    const clearPins = (): Promise<unknown> =>
      callWeb(page.context(), 'users/preferences/delete', {
        id: userId,
        arguments: { keys: PIN_KEYS },
      });
    await clearPins();

    try {
      const leader = watchHub(first);
      await warmUp(first, '/1');
      const tabs = [
        first,
        ...[await openTab(tabsContext, '/1'), await openTab(tabsContext, '/1')].map(
          (tab) => tab.page,
        ),
      ];
      await hubUp(leader);
      for (const tab of tabs) {
        await expect(pinnedBar(tab).locator('.tm-pinned-bar__empty')).toBeVisible();
      }
      // Every launch's sync and the leader's catch-up end before the edit.
      const paths = recordPaths(tabsContext);
      await refresherSettled(first, TENANT, paths);
      const syncs = recordSyncs(tabsContext, TENANT);

      // --- The administrator pins Customers for the user, from the other context ---
      await callWeb(page.context(), 'users/preferences/set', {
        id: userId,
        arguments: {
          items: [{ key: 'nav.pinned', value: JSON.stringify({ v: 1, items: [PIN] }) }],
        },
      });

      // --- Every tab shows the pin; the leader alone read it, once ---
      for (const tab of tabs) {
        await expect(pinChips(tab)).toHaveCount(1);
        await expect(pinChips(tab).first()).toHaveAttribute('href', '/1/customers');
      }
      await refresherSettled(first, TENANT, paths);
      expect(
        syncs.map((sync) => tabs.indexOf(sync.page!)),
        'one client/sync in total, from the leader',
      ).toEqual([0]);
    } finally {
      await clearPins();
    }
  });

  // --- Preferences (§9.3) ---

  test('a preference set in one tab shows in another before its write is answered', async ({
    page,
    context,
    cast,
  }) => {
    await signInAs(page, cast.user);
    // Held, and aborted at the end, so the value goes from tab to tab and the user's stored
    // threshold never changes.
    await holdUserWrites(context);
    await warmUp(page, '/1');
    await openCreditReview(page);
    const other = await context.newPage();
    try {
      await openCreditReview(other);
      const value = await uncheckedThreshold(page);

      await page.getByRole('radio', { name: value, exact: true }).click();
      await expect(page.getByRole('radio', { name: value, exact: true })).toBeChecked();
      await expect(other.getByRole('radio', { name: value, exact: true })).toBeChecked();
    } finally {
      await other.close();
      await releaseUserWrites(page);
    }
  });

  test('a preference set in one tab shows in another within 100 ms @perf', async ({
    page,
    context,
    cast,
  }) => {
    await signInAs(page, cast.user);
    await holdUserWrites(context);
    await warmUp(page, '/1');
    await openCreditReview(page);
    const other = await context.newPage();
    try {
      await openCreditReview(other);
      const samples: number[] = [];
      for (let sample = 0; sample < ACME_TIMING_SAMPLES; sample++) {
        const value = await uncheckedThreshold(page);
        // The other tab notes, on the first animation frame that shows the value checked, when
        // that frame ran: before it paints. Both tabs read the same wall clock.
        await other.evaluate((value) => {
          const probe = window as { __acmeShownAt?: number };
          delete probe.__acmeShownAt;
          const look = (): void => {
            const radio = [
              ...document.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
            ].find((input) => input.closest('label')?.textContent?.trim() === value);
            if (radio?.checked) {
              probe.__acmeShownAt = performance.timeOrigin + performance.now();
            } else {
              requestAnimationFrame(look);
            }
          };
          requestAnimationFrame(look);
        }, value);
        // The setting tab notes when its click happened.
        await page.evaluate(() => {
          const probe = window as { __acmeClickedAt?: number };
          delete probe.__acmeClickedAt;
          document.addEventListener(
            'click',
            (event) => (probe.__acmeClickedAt = performance.timeOrigin + event.timeStamp),
            { capture: true, once: true },
          );
        });
        await page.getByRole('radio', { name: value, exact: true }).click();
        const clickedAt = await page.evaluate(
          () => (window as { __acmeClickedAt?: number }).__acmeClickedAt!,
        );
        const shownAt = await other
          .waitForFunction(() => (window as { __acmeShownAt?: number }).__acmeShownAt)
          .then((handle) => handle.jsonValue() as Promise<number>);
        samples.push(shownAt - clickedAt);
      }
      expect(median(samples), `the samples: ${samples.join(', ')} ms`).toBeLessThanOrEqual(
        100 * ACME_PERF_MULTIPLIER,
      );
    } finally {
      await other.close();
      await releaseUserWrites(page);
    }
  });

  // --- Tree expansion (§12) and drafts (§11) ---

  test('a new tab opens the tree as another tab expanded it', async ({ page, context, cast }) => {
    await signInAs(page, cast.user);
    // Warmed first, so the page's chunks come from the worker and a cold load cannot outlast a wait.
    await warmUp(page, '/1');
    await page.goto('/1/centers');
    const grid = page.locator('tm-search-host').getByRole('treegrid');
    // A cold launch reads the tree after its first sync: the grid, then its one root, then the root
    // collapsed.
    await expect(grid).toBeVisible();
    const root = grid.locator('[role="row"][aria-level="1"]');
    await expect(root).toHaveCount(1);
    await expect(root).toHaveAttribute('aria-expanded', 'false');
    await root.locator('[data-tm-expander]').click();
    await expect(root).toHaveAttribute('aria-expanded', 'true');

    // --- The expansion reaches the sign-in's partition after its debounce ---
    const { sub } = await tmBootFacts(page);
    await expect
      .poll(async () =>
        (await tmStoredDocs(page, `u:${sub}/s`)).some(([, name]) => name.startsWith('tree:')),
      )
      .toBe(true);

    // --- A new tab opens the page with the root expanded and its children shown ---
    const other = await context.newPage();
    await other.goto('/1/centers');
    const otherGrid = other.locator('tm-search-host').getByRole('treegrid');
    const otherRoot = otherGrid.locator('[role="row"][aria-level="1"]');
    await expect(otherRoot).toHaveAttribute('aria-expanded', 'true');
    await expect(
      otherGrid.locator('[role="row"][aria-level="2"]').filter({ hasText: 'BU-RTL' }),
    ).toHaveCount(1);
  });

  test('a draft survives a reload of its tab, and a new tab opens without it', async ({
    page,
    context,
    text,
    cast,
  }) => {
    await signInAs(page, cast.editor);
    // Warmed first, so the page's chunks come from the worker and a cold load cannot outlast a wait.
    await warmUp(page, '/1');
    const id = await customerId(page, DRAFT_CUSTOMER);
    // A value no earlier run left: the record is never saved, so it only marks this run's draft.
    const typed = `${DRAFT_CUSTOMER}-${Date.now() % 100_000}`;
    const input = (tab: Page) => tab.locator('[data-tm-field="Code"] input');

    // --- Edit, type, and wait for the draft past its debounce ---
    await page.goto(`/1/customers/${id}`);
    await page.getByRole('button', { name: text.edit, exact: true }).click();
    await input(page).fill(typed);
    await expect.poll(() => drafted(page, typed)).toBe(true);

    // --- The reload resumes the edit with the typed value ---
    await page.reload();
    await expect(page.getByRole('button', { name: text.save, exact: true })).toBeVisible();
    await expect(input(page)).toHaveValue(typed);
    await expect(page.locator('tm-details-notice')).toContainText(text.draftRestored);

    // --- A new tab of the same record opens it to read, with no draft ---
    const other = await context.newPage();
    await other.goto(`/1/customers/${id}`);
    await expect(other.getByRole('button', { name: text.edit, exact: true })).toBeVisible();
    await expect(input(other)).toHaveCount(0);
    await expect(other.locator('tm-details-notice', { hasText: text.draftRestored })).toHaveCount(
      0,
    );
    expect(await drafted(other, typed)).toBe(false);
    await other.close();

    // --- Cancel discards the edit and its draft ---
    await page.getByRole('button', { name: text.cancel, exact: true }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: text.discard, exact: true })
      .click();
    await expect(page.getByRole('button', { name: text.edit, exact: true })).toBeVisible();
    expect(await drafted(page, typed)).toBe(false);
  });

  // --- Pending: a role change and a membership's end need a role or user save, and both are
  // step-up saves this suite's sign-in cannot yet complete; they come with the step-up flow in
  // the browser suite (spec 0031) ---
  test.fixme('a role change reaches an idle tab', async () => {});
  test.fixme('a membership that ends while two tabs are open disables its actions in both within 3 s, with one client/sync', async () => {});
  // --- Pending: setting a tenant ReadOnly needs a test-only path on the e2e host to set a
  // tenant's state, which the control plane's own route does not offer the in-process identity,
  // and a development tenant of its own so no other flow sees it (spec 0011's tenant states) ---
  test.fixme('a tenant set ReadOnly shows the marker and disables writes in every tab within 15 s, with one client/sync', async () => {});
  // --- Pending: a job the user starts and follows, which arrives with the search page's
  // background export (spec 0030) ---
  test.fixme("a job whose job.changed events are dropped still moves the bell's ring and progress within 75 s", async () => {});
});
