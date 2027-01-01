// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import {
  ENTITY_TEXT,
  expressionEditor,
  holdDiscover,
  openFilters,
  recordAborts,
  recordedFetches,
  settleSearch,
} from '../support/entity';

// The expression check never blocks typing (spec 0029 §9, §18 non-blocking):
// each key that changes the text aborts the check still in flight and sends
// its own after a pause. The checks are held unanswered, so three keys, each
// pressed once the check of the text before it has gone out, leave three
// checks in flight at once: the app aborts the first two, and the third,
// let through, is the one the status line applies.

test.describe('discover abort', () => {
  // The Filters popup's chunks load on the first visit, which the worker's install would hold.
  blockServiceWorker();

  test('three keys, each after its check went out: two checks aborted, the third applied', async ({
    page,
    cast,
    lang,
  }) => {
    await signInAs(page, cast.user);
    await recordAborts(page.context(), '/queryex/discover');
    const hold = await holdDiscover(page.context());
    try {
      await settleSearch(page, 'customers', () => page.goto('/1/customers'));
      const parts = expressionEditor(await openFilters(page));
      await parts.textarea.click();
      await page.keyboard.type('CreditLimit > ');

      // --- Each key waits for the check its text sent, then changes the text ---
      const start = hold.held().length;
      for (const [index, key] of ['1', '2', '3'].entries()) {
        await page.keyboard.press(key);
        await expect.poll(() => hold.held().length).toBe(start + index + 1);
        await expect(parts.status).toHaveText(ENTITY_TEXT[lang].checking);
      }
      expect(hold.held()[start + 2]!.body).toContain('CreditLimit > 123');

      // --- The app aborted the first two itself; the third is in flight ---
      const fetches = (await recordedFetches(page)).slice(-3);
      expect(fetches.map((fetch) => fetch.aborted)).toEqual([true, true, false]);

      // --- Let through, the third answers, and the status line applies it ---
      await hold.pass(start + 2);
      await expect(parts.status).toHaveText(ENTITY_TEXT[lang].noProblems);
    } finally {
      await hold.release();
    }
  });
});
