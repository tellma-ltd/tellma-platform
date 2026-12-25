// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import {
  gridRows,
  isRead,
  recordReadSignals,
  recordedReads,
  searchField,
  settleRead,
  settled,
} from '../support/search';

// Typing never blocks (spec 0030 §6.1, §19): the first key after a pause
// reads at once, and the keys that follow within the pause supersede it, so
// five keys 30 ms apart send two reads: the first key's, which the page
// aborts, and the burst's, which settles. The server answers each read
// after a delay, so the first is still on its way when the burst ends. The
// keys are typed in the page as the browser's text input, on the page's own
// clock, so their spacing is the flow's and not the test runner's.

/** How long the server takes to answer each read, so the first is in flight when the next keys arrive. */
const READ_DELAY_MS = 600;

test.describe('typing aborts', () => {
  test('five keys 30 ms apart send two reads: the first aborted, the burst settled', async ({
    page,
    cast,
  }) => {
    await recordReadSignals(page.context(), 'customers');
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAs(page, cast.user);
    // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
    await warmUp(page, '/1');
    await settleRead(page, 'customers', () => page.goto('/1/customers?view=grid'));
    await expect(gridRows(page).first()).toBeVisible();
    const before = (await recordedReads(page)).length;

    // --- Every read from now on answers late ---
    await page.context().route(
      (url) => isRead(url, 'customers'),
      async (route) => {
        await new Promise((resolve) => setTimeout(resolve, READ_DELAY_MS));
        // The page may have aborted the read meanwhile; there is nothing left to continue then.
        await route.fallback().catch(() => undefined);
      },
    );

    // --- Five keys, 30 ms apart, typed in the page: a key sent from the test takes a round trip of its own ---
    await searchField(page).evaluate(async (field: HTMLInputElement, text) => {
      field.focus();
      for (const key of text) {
        document.execCommand('insertText', false, key);
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
    }, 'Acme1');
    await expect(searchField(page)).toHaveValue('Acme1');
    await settled(page);

    // --- Two reads: the first key's, aborted, and the burst's, answered ---
    await expect.poll(async () => (await recordedReads(page)).slice(before).length).toBe(2);
    const [first, burst] = (await recordedReads(page)).slice(before);
    expect(JSON.parse(first!.body)).toEqual(expect.objectContaining({ search: 'A' }));
    expect(first!.aborted, 'the first key read is aborted').toBe(true);
    expect(JSON.parse(burst!.body)).toEqual(expect.objectContaining({ search: 'Acme1' }));
    expect(burst!.aborted, 'the burst read is not aborted').toBe(false);
    await expect.poll(async () => (await recordedReads(page)).at(-1)!.answered).toBe(true);
  });
});
