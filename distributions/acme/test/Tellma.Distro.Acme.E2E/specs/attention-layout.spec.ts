// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { goOffline, signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import {
  ATTENTION_TEXT,
  GATE_TOLERANCE_MS,
  IDLE_MS,
  OFFLINE_BANNER_MS,
  assignmentsSummary,
  attentionCounter,
  bannerAnnouncer,
  bannerBar,
  countPattern,
  editContact,
  hubEvents,
  inboxSummary,
  lastKeyAt,
  recordKeys,
  serveSummaries,
  servedAssignment,
} from '../support/attention';
import { describeShifts, recordShifts, settledShifts } from '../support/layout';
import { boxes } from '../support/shell';

// The attention surfaces' stable layout (spec 0028 §6.1, §9.3, §13 Stable
// layout): the app bar's boxes are the same with the bell's count at 9 and
// at 10, with the job ring and with the tray's count at 10 in its accent,
// each arriving live with the server's event, and nothing shifts; and a
// banner queued while the user types in a grid editor moves nothing under
// the typing: the row opens only once the typing stops, the editor and the
// app bar keep their boxes, and no shift comes before the row's idle gate.
// The summaries are served, and the events pushed down the real hub.

/** The app bar's parts whose boxes the flows compare. */
const APP_BAR_PARTS =
  'tm-app-bar .tm-app-bar__wordmark, tm-app-bar .tm-app-bar__group, tm-app-bar [data-tm-slot], tm-app-bar .tm-app-bar__marker, tm-app-bar .tm-app-bar__session';

/** The grid editor the banner flow types in. */
const EDITOR = 'tm-child-grid[collection="Contacts"] [data-tm-editor]';

/** How long the flow types, one key at a time, after going offline: past the 5 s that queue the banner. */
const TYPING_MS = OFFLINE_BANNER_MS + 3_000;

/** The pause between two typed keys: well inside the idle gate. */
const KEY_GAP_MS = 250;

/**
 * Whether a shifted node is a counter or a part of one, by the path the
 * shift recorder writes, the node first.
 *
 * @param node - The node's path, such as `span.tm-counter__digits < tm-counter.tm-counter`.
 * @returns Whether it is.
 */
function withinCounter(node: string): boolean {
  return node
    .split(' < ')
    .slice(0, 2)
    .some((part) => part === 'tm-counter' || part.startsWith('tm-counter.'));
}

test.describe('the attention layout', () => {
  test("the app bar's boxes hold across 9 → 10, the job ring and the tray's accent, with no shift", async ({
    page,
    cast,
  }) => {
    const summaries = { inbox: inboxSummary(9), assignments: assignmentsSummary(9) };
    await serveSummaries(page.context(), summaries);
    const hub = await hubEvents(page);
    await signInAs(page, cast.user);
    await warmUp(page, '/1');
    await recordShifts(page);
    await page.goto('/1');
    const bell = attentionCounter(page, 'bell');
    const tray = attentionCounter(page, 'tray');
    await expect(bell).toHaveText(countPattern(9));
    await expect(tray).toHaveText(countPattern(9));
    const before = await boxes(page, APP_BAR_PARTS);

    // --- The bell at 10, live ---
    summaries.inbox = inboxSummary(10);
    await hub.send('inbox.changed');
    await expect(bell).toHaveText(countPattern(10));
    expect(await boxes(page, APP_BAR_PARTS)).toEqual(before);

    // --- A job starts: the ring shows over the bell ---
    summaries.inbox = inboxSummary(10, [{ id: 9_401, status: 'Running', progressPercent: 40 }]);
    await hub.send('job.changed');
    await expect(page.locator('tm-app-bar [data-tm-slot="bell"] tm-progress-ring')).toBeVisible();
    expect(await boxes(page, APP_BAR_PARTS)).toEqual(before);

    // --- An assignment arrives: the tray at 10, in its accent ---
    summaries.assignments = assignmentsSummary(10, 1, [servedAssignment(9_401)]);
    await hub.send('assignments.changed');
    await expect(tray).toHaveText(countPattern(10));
    await expect(tray).toHaveAttribute('data-tone', 'accent');
    expect(await boxes(page, APP_BAR_PARTS)).toEqual(before);

    // A counter's own digits are the change itself: its pill grows over the button from the
    // inline end, and its digits recentre, but nothing beside it moves, as the boxes show.
    const shifts = (await settledShifts(page)).filter(
      (shift) => !shift.sources.every((source) => withinCounter(source.node)),
    );
    expect(shifts, describeShifts(shifts)).toEqual([]);
  });

  test('a banner queued while typing in a grid editor moves nothing under the typing', async ({
    page,
    cast,
    lang,
  }) => {
    await signInAs(page, cast.editor);
    await warmUp(page, '/1');
    await recordShifts(page);
    await recordKeys(page);
    await editContact(page);
    const editor = page.locator(EDITOR).first();
    const before = { editor: await editor.boundingBox(), bar: await boxes(page, APP_BAR_PARTS) };

    // --- Offline, typing on past the 5 s that queue the banner ---
    const online = await goOffline(page);
    const started = Date.now();
    let queuedWhileTyping = false;
    while (Date.now() - started < TYPING_MS) {
      await page.keyboard.type('b');
      await page.waitForTimeout(KEY_GAP_MS);
      // A second past the 5 s, still typing: queued and announced, and the row held.
      if (!queuedWhileTyping && Date.now() - started > OFFLINE_BANNER_MS + 1_000) {
        await expect(bannerAnnouncer(page)).toHaveText(ATTENTION_TEXT[lang].offline, {
          timeout: KEY_GAP_MS,
        });
        await expect(bannerBar(page)).toHaveCount(0, { timeout: KEY_GAP_MS });
        queuedWhileTyping = true;
      }
    }
    expect(queuedWhileTyping, 'the banner was queued while the keys kept coming').toBe(true);
    const lastKey = await lastKeyAt(page);

    // --- Nothing moved under the keys ---
    await expect(bannerBar(page)).toHaveCount(0);
    expect(await editor.boundingBox()).toEqual(before.editor);
    expect(await boxes(page, APP_BAR_PARTS)).toEqual(before.bar);

    // --- The row opens once the typing stops: the app bar above it holds ---
    await expect(bannerBar(page)).toBeVisible({ timeout: IDLE_MS + 5_000 });
    expect(await boxes(page, APP_BAR_PARTS)).toEqual(before.bar);
    // The row's opening is the one move, and it comes only after the idle gate, measured from
    // the last key on the page's own clock.
    const shifts = (await settledShifts(page)).filter(
      (shift) => shift.startTime < lastKey + IDLE_MS - GATE_TOLERANCE_MS,
    );
    expect(shifts, describeShifts(shifts)).toEqual([]);
    await online();
  });
});
