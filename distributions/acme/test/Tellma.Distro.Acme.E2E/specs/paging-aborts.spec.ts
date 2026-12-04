// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import {
  DETAILS,
  detailsReads,
  landed,
  pagerPosition,
  recordDetailsReads,
} from '../support/details';
import { gridRows, settleRead } from '../support/search';

// Paging is non-blocking (spec 0031 §3.3, §12.2, §18): each step supersedes
// the read before it, so three fast steps abort the first two reads and
// apply only the third, and the page lands on the record three steps on
// with the pager there too. The customers' reads are held at the network
// until all three have left, so the first two are still in flight when the
// steps supersede them, however fast the server answers.

test.describe('paging aborts', () => {
  test.beforeEach(async ({ page, cast }) => {
    await recordDetailsReads(page.context(), 'customers');
    await signInAs(page, cast.user);
    await warmUp(page, '/1');
  });

  test('three fast nexts abort two reads and apply one', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await settleRead(page, 'customers', () => page.goto('/1/customers?view=grid'));
    await gridRows(page).first().click();
    await expect(page.locator(DETAILS.next)).toBeVisible();
    await landed(page);
    const before = (await detailsReads(page)).length;
    const first = await pagerPosition(page);

    // --- The reads wait at the network on one gate, which opens once the third has left ---
    // A handler Playwright invokes only after the gate opened passes at once.
    let open!: () => void;
    const gate = new Promise<void>((resolve) => (open = resolve));
    await page.context().route('**/1/api/web/customers/get', async (route) => {
      await gate;
      await route.continue().catch(() => undefined);
    });

    // --- Three nexts, each in its own click; the pager moves on each ---
    const next = page.locator(DETAILS.next);
    for (let step = 1; step <= 3; step++) {
      await next.click();
      await expect.poll(() => pagerPosition(page)).toBe(first + step);
    }
    await expect.poll(async () => (await detailsReads(page)).length - before).toBe(3);
    open();
    await page.context().unroute('**/1/api/web/customers/get');
    await landed(page);

    // --- Two aborted, the third answered and applied ---
    const reads = (await detailsReads(page)).slice(before);
    expect(reads.map((read) => read.aborted)).toEqual([true, true, false]);
    expect(reads[2]!.answered).toBe(true);
    expect(new URL(page.url()).pathname).toBe(`/1/customers/${String(reads[2]!.id)}`);
    await expect.poll(() => pagerPosition(page)).toBe(first + 3);
  });
});
