// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';
import { holdNetwork, signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import {
  ATTENTION_SHORTCUTS,
  type AttentionSlot,
  attentionButton,
  attentionCounter,
  attentionPanel,
  attentionStored,
  assignmentsSummary,
  countPattern,
  inboxSummary,
  panelsLanded,
  serveSummaries,
  serveVerbs,
  servedAssignment,
  servedNotice,
} from '../support/attention';
import { shownFrame, watchFrame } from '../support/shell';

// The attention panels' instant feedback (spec 0028 §6.1, §7.1, §13
// Instant feedback): each panel opens from a press of its button and from
// its shortcut with every server request held, and its badge clears at
// once: the bell's count goes, and the tray's accent turns neutral. The
// frame probe that pins the frame (the first painted after the input) is a
// timing gate parallel workers on one machine cannot hold, so it runs in
// the performance gates, as the shell's own does; the report records each
// frame. The summaries and the verbs are served, so the user's real inbox
// never changes.

/** The latest frame a panel may first show in: the first painted after the input. */
const FEEDBACK_FRAME = 1;

/** The unseen notifications, and the open and new assignments, the device holds. */
const COUNTS = { unseen: 4, open: 3, fresh: 2 } as const;

/**
 * Whether a badge reads as cleared: the bell's count gone, the tray's tone
 * neutral with its open count kept.
 *
 * @param page - The page.
 * @param slot - The badge's button.
 */
async function expectCleared(page: Page, slot: AttentionSlot): Promise<void> {
  const counter = attentionCounter(page, slot);
  if (slot === 'bell') {
    await expect(counter).toHaveText('');
  } else {
    await expect(counter).toHaveText(countPattern(COUNTS.open));
    await expect(counter).toHaveAttribute('data-tone', 'neutral');
  }
}

test.describe('attention feedback', () => {
  test.beforeEach(async ({ page, cast }) => {
    const context = page.context();
    await serveSummaries(context, {
      inbox: inboxSummary(COUNTS.unseen, [], [servedNotice(9_201), servedNotice(9_202)]),
      assignments: assignmentsSummary(COUNTS.open, COUNTS.fresh, [
        servedAssignment(9_201),
        servedAssignment(9_202),
      ]),
    });
    await serveVerbs(context);
    await signInAs(page, cast.user);
    await warmUp(page, '/1');
    await attentionStored(page, { unseen: COUNTS.unseen, open: COUNTS.open });
    await page.goto('/1');
    await expect(attentionCounter(page, 'bell')).toHaveText(countPattern(COUNTS.unseen));
    await expect(attentionCounter(page, 'tray')).toHaveAttribute('data-tone', 'accent');
    await panelsLanded(page);
  });

  test('each panel opens from its button and from its shortcut with every server request held, and its badge clears', async ({
    page,
  }) => {
    const hold = await holdNetwork(page);

    // --- The bell, from a press: its rows from the device, its count gone ---
    await attentionButton(page, 'bell').click();
    await expect(attentionPanel(page, 'bell').locator('[data-tm-row]')).toHaveCount(2);
    await expectCleared(page, 'bell');
    await page.keyboard.press('Escape');
    await expect(attentionPanel(page, 'bell')).toHaveCount(0);

    // --- The tray, from its shortcut: its rows, its accent gone ---
    await page.keyboard.press(ATTENTION_SHORTCUTS.tray);
    await expect(attentionPanel(page, 'tray').locator('[data-tm-row]')).toHaveCount(2);
    await expectCleared(page, 'tray');

    // --- The bell's shortcut over the open tray: the tray gives way to the bell ---
    await page.keyboard.press(ATTENTION_SHORTCUTS.bell);
    await expect(attentionPanel(page, 'bell')).toBeVisible();
    await expect(attentionPanel(page, 'tray')).toHaveCount(0);
    await page.keyboard.press(ATTENTION_SHORTCUTS.bell);
    await expect(attentionPanel(page, 'bell')).toHaveCount(0);

    // Nothing the panels showed waited on the server: the verbs it marked seen with are still held.
    expect(hold.held().length).toBeGreaterThan(0);
    await hold.release();
  });

  test('each panel shows in the frame after its press and after its shortcut @perf', async ({
    page,
  }) => {
    const frames: Record<string, number> = {};
    const hold = await holdNetwork(page);

    // --- A press of each button ---
    for (const slot of ['bell', 'tray'] as const) {
      await watchFrame(page, 'click', `#tm-attention-${slot}-panel`);
      await attentionButton(page, slot).click();
      frames[`${slot}, press`] = await shownFrame(page, `the ${slot}'s panel`);
      await expectCleared(page, slot);
      await page.keyboard.press('Escape');
      await expect(attentionPanel(page, slot)).toHaveCount(0);
    }

    // --- Each shortcut; the count starts at its letter, never at the modifiers ---
    for (const slot of ['bell', 'tray'] as const) {
      const keys = ATTENTION_SHORTCUTS[slot];
      await watchFrame(page, 'keydown', `#tm-attention-${slot}-panel`, { key: keys.at(-1) });
      await page.keyboard.press(keys);
      frames[`${slot}, shortcut`] = await shownFrame(page, `the ${slot}'s panel`);
      await page.keyboard.press('Escape');
      await expect(attentionPanel(page, slot)).toHaveCount(0);
    }
    await hold.release();

    test.info().annotations.push({ type: 'feedback frames', description: JSON.stringify(frames) });
    for (const [what, frame] of Object.entries(frames)) {
      expect(frame, what).toBeLessThanOrEqual(FEEDBACK_FRAME);
    }
  });
});
