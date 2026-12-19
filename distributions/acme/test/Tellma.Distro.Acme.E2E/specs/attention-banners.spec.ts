// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';
import { goOffline, signInAs, warmUp } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect, test } from '../support/acme';
import {
  ATTENTION_TEXT,
  GATE_TOLERANCE_MS,
  IDLE_MS,
  OFFLINE_BANNER_MS,
  bannerAnnouncer,
  bannerBar,
  bannerOpenedAt,
  editContact,
  lastKeyAt,
  recordKeys,
  serveNewerVersion,
  workerVersions,
} from '../support/attention';
import { callWeb } from '../support/tabs';

// The banner row against the real distribution (spec 0028 §9, §12): 5 s
// offline while the user types in a grid editor queues the offline banner,
// which the live region announces at once, but the row opens only once the
// typing stops (the 2 s idle gate), and closes once the server answers
// again; and the update banner, shown when the worker finds a newer
// version, reloads into it with Reload, and the edit the user was typing
// survives as a draft. Each project edits a customer of its own, and saves
// nothing.

/** The customer each project's update flow edits, by the project's language, so no two parallel runs edit one customer. */
const CUSTOMERS: Readonly<Record<AcmeLanguage, string>> = { en: 'C-018', ar: 'C-019' };

/** How long the flow types, one key at a time, after going offline: past the 5 s that queue the banner. */
const TYPING_MS = OFFLINE_BANNER_MS + 3_000;

/** The pause between two typed keys: well inside the idle gate. */
const KEY_GAP_MS = 250;

/**
 * Whether the tab's session storage holds a draft with a value.
 *
 * @param page - The page.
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

test.describe('the banner row', () => {
  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.editor);
    await warmUp(page, '/1');
  });

  test('5 s offline while typing in a grid editor shows the banner only once the typing stops', async ({
    page,
    lang,
  }) => {
    const words = ATTENTION_TEXT[lang];
    await recordKeys(page);
    await editContact(page);

    // --- Offline, and typing on past the 5 s that queue the banner ---
    const online = await goOffline(page);
    const started = Date.now();
    let queuedWhileTyping = false;
    while (Date.now() - started < TYPING_MS) {
      await page.keyboard.type('b');
      await page.waitForTimeout(KEY_GAP_MS);
      // The row never opens while the keys keep coming.
      await expect(bannerBar(page)).toHaveCount(0);
      // A second past the 5 s, still typing: queued, so announced at once, while the row holds.
      if (!queuedWhileTyping && Date.now() - started > OFFLINE_BANNER_MS + 1_000) {
        await expect(bannerAnnouncer(page)).toHaveText(words.offline, { timeout: KEY_GAP_MS });
        queuedWhileTyping = true;
      }
    }
    expect(queuedWhileTyping, 'the banner was queued while the keys kept coming').toBe(true);
    const lastKey = await lastKeyAt(page);

    // --- The row opens only after the idle gate, measured from the last key on the page's clock ---
    await expect(bannerBar(page)).toHaveCount(0);
    const openedAt = await bannerOpenedAt(page, IDLE_MS + 5_000);
    expect(openedAt - lastKey, 'the row opened after the idle gate').toBeGreaterThanOrEqual(
      IDLE_MS - GATE_TOLERANCE_MS,
    );
    const bar = bannerBar(page);
    await expect(bar).toHaveAttribute('data-tone', 'error');
    await expect(bar.locator('.tm-banner-bar__message')).toContainText(words.offline);
    // A level-1 banner is never dismissed by hand.
    await expect(bar.locator('.tm-banner-bar__dismiss')).toHaveCount(0);
    await expect(bar.locator('.tm-banner-bar__action')).toHaveCount(0);

    // --- Back online: the next answer closes it, once the gate opens again ---
    await online();
    await expect(bar).toHaveCount(0, { timeout: 30_000 });
  });

  test('the update banner reloads into the new version and keeps the draft being typed', async ({
    page,
    text,
    lang,
  }) => {
    const words = ATTENTION_TEXT[lang];
    const code = CUSTOMERS[lang];
    const response = await callWeb(page.context(), 'customers/query', {
      select: 'Id',
      filters: [`Code = '${code}'`],
      take: 1,
      includeInactive: true,
    });
    const id = ((await response.json()) as { rows: { rows: [number][] } }).rows.rows[0]![0];
    // A value no earlier run left: the record is never saved, so the code only marks this run's draft.
    const typed = `${code}-${Date.now() % 100_000}`;

    // --- A deployment: the worker's next check finds the newer version ---
    await serveNewerVersion(page.context());
    await page.goto(`/1/customers/${id}`);
    await page.getByRole('button', { name: text.edit, exact: true }).click();
    const input = page.locator('[data-tm-field="Code"] input');
    await input.fill(typed);
    await expect.poll(() => drafted(page, typed)).toBe(true);

    // --- The banner: dismissible, with Reload ---
    const bar = bannerBar(page);
    await expect(bar).toBeVisible({ timeout: 30_000 });
    await expect(bar).toHaveAttribute('data-tone', 'info');
    await expect(bar.locator('.tm-banner-bar__message')).toContainText(words.update);
    await expect(bar.locator('.tm-banner-bar__dismiss')).toHaveCount(1);
    const reload = bar.locator('.tm-banner-bar__action');
    await expect(reload).toHaveText(words.reload);

    // The page still runs the older version: the newer one is only held, ready.
    expect(
      (await workerVersions(page)).onLatest,
      'the page ran the older version before Reload',
    ).toBe(false);

    // --- Reload: the new version resumes the edit with the typed value, and says so ---
    const loaded = page.waitForEvent('load');
    await reload.click();
    await loaded;
    await expect
      .poll(async () => (await workerVersions(page)).onLatest, {
        message: 'the page runs the newer version',
      })
      .toBe(true);
    // The newer version finds nothing newer still, so no update banner follows it.
    await expect(bar).toHaveCount(0);
    await expect(page.getByRole('button', { name: text.save, exact: true })).toBeVisible();
    await expect(input).toHaveValue(typed);
    await expect(page.locator('tm-details-notice')).toContainText(text.draftRestored);

    // --- Cancel discards the edit and its draft ---
    await page.getByRole('button', { name: text.cancel, exact: true }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: text.discard, exact: true })
      .click();
    await expect(page.getByRole('button', { name: text.edit, exact: true })).toBeVisible();
    await page.context().unrouteAll({ behavior: 'ignoreErrors' });
  });
});
