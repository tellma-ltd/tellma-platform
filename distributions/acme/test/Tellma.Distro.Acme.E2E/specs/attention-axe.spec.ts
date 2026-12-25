// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { expectNoAxeViolations, goOffline, signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import {
  ASSIGNMENT_CASTS,
  ATTENTION_TEXT,
  OFFLINE_BANNER_MS,
  assignmentsSummary,
  attentionButton,
  attentionPanel,
  attentionStored,
  bannerBar,
  hubEvents,
  inboxSummary,
  openPreferences,
  serveNewerVersion,
  serveSummaries,
  serveVerbs,
  servedAssignment,
  servedNotice,
  toasts,
  userIdOf,
} from '../support/attention';
import { installTabControls } from '../support/tabs';

// The attention surfaces under axe (spec 0028 §12 axe, §13 WCAG AA): in the
// light and the dark theme, and in each project's direction, both panels
// with their rows, a stack of arrival toasts, the update and the offline
// banners, and the Notifications section pass. (The empty
// panels at each width have their own battery.) The summaries and the
// verbs are served, and the toasts' arrivals pushed down the real hub, so
// the user's real inbox never changes.

/** The themes. */
const THEMES = ['light', 'dark'] as const;

/** The rows each panel lists. */
const ROWS = 3;

test.describe('the attention surfaces under axe', () => {
  for (const theme of THEMES) {
    test.describe(theme, () => {
      test.use({ colorScheme: theme });

      test('both panels with their rows pass', async ({ page, cast }) => {
        await serveSummaries(page.context(), {
          inbox: inboxSummary(
            ROWS,
            [{ id: 9_601, status: 'Running', progressPercent: 40 }],
            [
              servedNotice(9_601),
              servedNotice(9_602, { severity: 'Error' }),
              servedNotice(9_603, { readAt: new Date().toISOString() }),
            ],
          ),
          assignments: assignmentsSummary(ROWS, 1, [
            servedAssignment(9_601, { comment: 'Please check the totals' }),
            servedAssignment(9_602, { isReturn: true, comment: 'The totals are right' }),
            servedAssignment(9_603),
          ]),
        });
        await serveVerbs(page.context());
        await signInAs(page, cast.user);
        await warmUp(page, '/1');
        await attentionStored(page, { unseen: ROWS, open: ROWS });
        await page.goto('/1');

        for (const slot of ['bell', 'tray'] as const) {
          await attentionButton(page, slot).click();
          const panel = attentionPanel(page, slot);
          // The bell lists the running job above its notifications.
          await expect(panel.locator('[data-tm-row]')).toHaveCount(
            slot === 'bell' ? ROWS + 1 : ROWS,
          );
          await expectNoAxeViolations(page, `#tm-attention-${slot}-panel`);
          await page.keyboard.press('Escape');
          await expect(panel).toHaveCount(0);
        }
      });

      test('a stack of arrival toasts passes', async ({ page, cast }) => {
        // The tab is visible and focused, the one whose arrivals toast.
        await installTabControls(page.context());
        const summaries = { inbox: inboxSummary(0), assignments: assignmentsSummary(0) };
        await serveSummaries(page.context(), summaries);
        const hub = await hubEvents(page);
        await signInAs(page, cast.user);
        await warmUp(page, '/1');
        await page.goto('/1');
        await attentionStored(page, { unseen: 0, open: 0 });
        // Only what is made after the tab entered the tenant toasts, and the stored copies are the
        // warm-up's, there before this document's app runs. The tab has entered once its shell shows
        // and its connection is up.
        await expect(attentionButton(page, 'bell')).toBeVisible();
        await hub.connected();

        // --- A notification and an assignment arrive, live ---
        summaries.inbox = inboxSummary(1, [], [servedNotice(9_611)]);
        await hub.send('inbox.changed');
        summaries.assignments = assignmentsSummary(1, 1, [
          servedAssignment(9_611, { comment: 'Please check the totals' }),
        ]);
        await hub.send('assignments.changed');
        await expect(toasts(page)).toHaveCount(2);
        await expectNoAxeViolations(page, '.tm-toasts');
      });

      test('the update and the offline banners pass', async ({ page, cast, lang }) => {
        const words = ATTENTION_TEXT[lang];
        await signInAs(page, cast.user);
        await warmUp(page, '/1');

        // --- The update banner, with its Reload and dismiss ---
        await serveNewerVersion(page.context());
        await page.goto('/1');
        const bar = bannerBar(page);
        await expect(bar.locator('.tm-banner-bar__message')).toContainText(words.update, {
          timeout: 30_000,
        });
        await expectNoAxeViolations(page, 'tm-banner-host');

        // --- The offline banner, which takes the row over ---
        const online = await goOffline(page);
        await expect(bar.locator('.tm-banner-bar__message')).toContainText(words.offline, {
          timeout: OFFLINE_BANNER_MS + 10_000,
        });
        await expectNoAxeViolations(page, 'tm-banner-host');
        await online();
        await page.context().unrouteAll({ behavior: 'ignoreErrors' });
      });

      // Another user's section, in that user's Preferences dialog; My settings' own section
      // is scanned with the rest of My settings, in admin-axe.spec.
      test('the Notifications section passes', async ({ page, cast, lang }) => {
        await signInAs(page, cast.admin);
        const userId = await userIdOf(page.context(), ASSIGNMENT_CASTS[lang].assignee);
        await openPreferences(page, userId, lang);
        await expectNoAxeViolations(page, '.tm-notification-settings');
      });
    });
  }
});
