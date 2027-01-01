// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { goOffline, signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import {
  ATTENTION_WIDTHS,
  attentionButton,
  attentionCounter,
  attentionPanel,
  attentionStored,
  assignmentsSummary,
  countPattern,
  inboxSummary,
  serveSummaries,
  serveVerbs,
  servedAssignment,
  servedNotice,
} from '../support/attention';
import { storeScriptsAfresh } from '../support/worker-scripts';

// The attention surfaces' warm launch (spec 0028 §5, §6, §7, §13 Instant
// warm launch): once the device holds the inbox and the assignments, an
// offline launch shows both badges, both panels open with their rows, and
// the home lists show the user's assignments, all from the device alone.
// The summaries are served, so the rows are known; the verbs are served too,
// so the user's real inbox never changes.

/** The notifications and the assignments the device holds. */
const ROWS = 3;

test.describe('the attention surfaces, warm', () => {
  test.beforeEach(async ({ page, cast }) => {
    const context = page.context();
    await serveSummaries(context, {
      inbox: inboxSummary(
        ROWS,
        [],
        Array.from({ length: ROWS }, (_, index) => servedNotice(9_101 + index)),
      ),
      assignments: assignmentsSummary(
        ROWS,
        0,
        Array.from({ length: ROWS }, (_, index) => servedAssignment(9_101 + index)),
      ),
    });
    await serveVerbs(context);
    await signInAs(page, cast.user);
    await warmUp(page, '/1');
    await attentionStored(page, { unseen: ROWS, open: ROWS });
  });

  test('offline, the badges, both panels and the home lists show from the device', async ({
    page,
    text,
  }) => {
    const online = await goOffline(page);
    for (const width of ATTENTION_WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      // A Chromium bug can lose a script the worker answers, and the app's recovery reload runs only
      // online: the scripts are stored in a form the bug cannot touch before each launch.
      expect(await storeScriptsAfresh(page)).toBeGreaterThan(0);
      await page.goto('/1');

      // --- Both badges, from the stored copies ---
      await expect(attentionCounter(page, 'bell')).toHaveText(countPattern(ROWS));
      await expect(attentionCounter(page, 'tray')).toHaveText(countPattern(ROWS));

      // --- Each panel, with the stored rows, and nothing asked of the server ---
      for (const slot of ['bell', 'tray'] as const) {
        await attentionButton(page, slot).click();
        const panel = attentionPanel(page, slot);
        await expect(panel).toBeVisible();
        await expect(panel.locator('[data-tm-row]')).toHaveCount(ROWS);
        await page.keyboard.press('Escape');
        await expect(panel).toHaveCount(0);
      }

      // --- The home list of the user's assignments ---
      await expect(
        page
          .getByRole('region', { name: text.yourWork })
          .getByRole('region', { name: text.toMe })
          .locator('[data-tm-row]'),
      ).toHaveCount(ROWS);
    }
    await online();
  });
});
