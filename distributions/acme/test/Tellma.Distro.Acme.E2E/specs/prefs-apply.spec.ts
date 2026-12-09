// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';
import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { holdUserWrites, releaseUserWrites } from '../support/entity';
import { SHELL_TEXT, shownFrame, watchFrame } from '../support/shell';

// A preference applies at once (spec 0025 §9.3, §15): the credit-review
// page's threshold, a write-behind preference, shows the user's choice the
// moment it is made, from the tab's own copy, and its write leaves about two
// seconds later, behind the choice, never before it. The writes are held and
// aborted at the flow's end, so the user's stored threshold never changes.
// Whether the choice shows in the very frame after the click is a timing
// gate parallel workers cannot hold, so that check runs in the nightly
// tier's performance gates.

/** The thresholds the page offers, as its segments name them. */
const THRESHOLDS = ['75%', '90%', '100%'] as const;

/** How long a write-behind preference settles before its write leaves, less a margin for the clocks. */
const SETTLE_MS = 2_000 - 250;

/** The latest frame a choice may first show in: the first painted after the click. */
const FEEDBACK_FRAME = 1;

/**
 * Opens the credit-review page and waits for its threshold.
 *
 * @param page - The page, signed in.
 * @param lang - The project's language.
 */
async function openCreditReview(page: Page, lang: 'en' | 'ar'): Promise<void> {
  await page.goto('/1/credit-review');
  await expect(
    page.getByRole('heading', { level: 1, name: SHELL_TEXT[lang].creditReview }),
  ).toBeVisible();
  await expect(page.getByRole('radiogroup')).toBeVisible();
}

/**
 * The threshold segment that is not checked: the one a click changes.
 *
 * @param page - The page, on the credit-review page.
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

test.describe('preferences apply', () => {
  test.beforeEach(async ({ page, cast, lang }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/1');
    await holdUserWrites(page.context());
    await openCreditReview(page, lang);
  });

  test.afterEach(async ({ page }) => {
    await releaseUserWrites(page);
  });

  test("a threshold applies at once, and its write leaves behind it, after the preference's settle", async ({
    page,
  }) => {
    const written: number[] = [];
    // The service worker sends the write and the route holds it there; the page's own request is
    // reported only once the worker answers, which a held write never is. So the write is the
    // first request carrying the key, from either side.
    page.context().on('request', (request) => {
      if (
        request.url().includes('/users/me/preferences/') &&
        (request.postData() ?? '').includes('acme.creditReview.threshold')
      ) {
        written.push(Date.now());
      }
    });
    const value = await uncheckedThreshold(page);

    // --- The choice shows before any write left ---
    const chosenAt = Date.now();
    await page.getByRole('radio', { name: value, exact: true }).click();
    await expect(page.getByRole('radio', { name: value, exact: true })).toBeChecked();
    expect(written, 'no write left with the choice').toEqual([]);

    // --- The write leaves once the preference settled, carrying the choice ---
    await expect.poll(() => written.length, { timeout: 15_000 }).toBeGreaterThan(0);
    expect(written[0]! - chosenAt).toBeGreaterThanOrEqual(SETTLE_MS);
    await expect(page.getByRole('radio', { name: value, exact: true })).toBeChecked();
  });

  test('a threshold shows in the frame after its click @perf', async ({ page }) => {
    const value = await uncheckedThreshold(page);
    await watchFrame(page, 'click', '.tm-segmented__segment--checked', { text: value });
    await page.getByRole('radio', { name: value, exact: true }).click();
    expect(await shownFrame(page, 'the chosen threshold')).toBeLessThanOrEqual(FEEDBACK_FRAME);
  });
});
