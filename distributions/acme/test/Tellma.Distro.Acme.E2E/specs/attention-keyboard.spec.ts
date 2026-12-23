// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import {
  ATTENTION_SHORTCUTS,
  ATTENTION_TEXT,
  type AttentionSlot,
  attentionButton,
  attentionPanel,
  attentionStored,
  assignmentsSummary,
  hubEvents,
  inboxSummary,
  panelsLanded,
  serveSummaries,
  serveVerbs,
  servedAssignment,
  servedNotice,
  type ServedSummaries,
} from '../support/attention';

// The attention panels by keyboard alone (spec 0028 §6.3, §7.2, §13 WCAG
// AA): each panel opens from its shortcut, from a field too, with focus on
// its first row; each list is one tab stop whose rows rove with Up, Down,
// Home and End, and whose row controls follow the reading direction with
// Left and Right; Delete on a bell row clears it, the clear is announced,
// and focus moves to the row in its place; a tray row keeps focus while
// newer copies arrive, and Enter opens it; and Escape closes the panel with
// focus back on its button. At a desktop's width the panels are popovers,
// at a phone's the end drawer. The summaries and the verbs are served, so
// the user's real inbox never changes.

/** The widths: a desktop's popover and a phone's drawer. */
const WIDTHS = [1440, 390] as const;

/** The rows each panel lists. */
const ROWS = 3;

/**
 * A row control of a panel's list.
 *
 * @param panel - The panel.
 * @param row - The row's place, from 0.
 * @param control - The control's place in the row, from 0; the row's own link is 0.
 * @returns The control.
 */
function control(panel: Locator, row: number, control = 0): Locator {
  return panel.locator('[data-tm-row]').nth(row).locator('[data-tm-row-control]').nth(control);
}

/**
 * Opens a panel by its shortcut, which focuses its first row: no Tab moves
 * focus there.
 *
 * @param page - The page.
 * @param slot - The panel.
 * @returns The panel.
 */
async function openByShortcut(page: Page, slot: AttentionSlot): Promise<Locator> {
  await page.keyboard.press(ATTENTION_SHORTCUTS[slot]);
  const panel = attentionPanel(page, slot);
  await expect(panel.locator('[data-tm-row]')).toHaveCount(ROWS);
  await expect(control(panel, 0)).toBeFocused();
  return panel;
}

test.describe('the attention panels by keyboard', () => {
  /** What the summaries' reads answer with, which a flow changes for the next read. */
  let summaries: ServedSummaries;

  test.beforeEach(async ({ page, cast }) => {
    const context = page.context();
    summaries = {
      inbox: inboxSummary(
        ROWS,
        [],
        Array.from({ length: ROWS }, (_, index) => servedNotice(9_501 + index)),
      ),
      assignments: assignmentsSummary(
        ROWS,
        0,
        Array.from({ length: ROWS }, (_, index) => servedAssignment(9_501 + index)),
      ),
    };
    await serveSummaries(context, summaries);
    await serveVerbs(context);
    await signInAs(page, cast.user);
    await warmUp(page, '/1');
    await attentionStored(page, { unseen: ROWS, open: ROWS });
  });

  test('the shortcuts open the panels, the rows rove, Delete clears a notification and Escape gives focus back', async ({
    page,
    lang,
  }) => {
    // Forward among a row's controls is Right in English and Left in Arabic.
    const [forward, back] =
      lang === 'ar' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft'];
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/1');
      await panelsLanded(page);

      // --- The bell: Up, Down, Home and End move between rows ---
      const bell = await openByShortcut(page, 'bell');
      await page.keyboard.press('ArrowDown');
      await expect(control(bell, 1)).toBeFocused();
      await page.keyboard.press('End');
      await expect(control(bell, ROWS - 1)).toBeFocused();
      await page.keyboard.press('ArrowUp');
      await expect(control(bell, ROWS - 2)).toBeFocused();
      await page.keyboard.press('Home');
      await expect(control(bell, 0)).toBeFocused();

      // --- Across a row's controls, in the reading direction: the link, then Clear ---
      await page.keyboard.press(forward);
      await expect(control(bell, 0, 1)).toBeFocused();
      await page.keyboard.press(back);
      await expect(control(bell, 0)).toBeFocused();

      // --- The list is one tab stop: Tab leaves it, and Shift+Tab comes back to the same row ---
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Tab');
      await expect(control(bell, 1)).not.toBeFocused();
      await expect(bell.locator('[data-tm-row] [data-tm-row-control]:focus')).toHaveCount(0);
      await page.keyboard.press('Shift+Tab');
      await expect(control(bell, 1)).toBeFocused();

      // --- Delete clears the row, says so, and focus moves to the row in its place ---
      await page.keyboard.press('Home');
      await page.keyboard.press('Delete');
      await expect(bell.locator('[data-tm-row]')).toHaveCount(ROWS - 1);
      await expect(bell.locator('[data-tm-row]').first()).toHaveAttribute('data-tm-id', '9502');
      await expect(control(bell, 0)).toBeFocused();
      await expect(page.locator('.cdk-live-announcer-element')).toHaveText(
        ATTENTION_TEXT[lang].cleared,
      );

      // --- Escape closes it, with focus back on the bell ---
      await page.keyboard.press('Escape');
      await expect(bell).toHaveCount(0);
      await expect(attentionButton(page, 'bell')).toBeFocused();

      // --- The tray: its rows rove, and Escape gives focus back ---
      const tray = await openByShortcut(page, 'tray');
      await page.keyboard.press('ArrowDown');
      await expect(control(tray, 1)).toBeFocused();
      await page.keyboard.press('End');
      await expect(control(tray, ROWS - 1)).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(tray).toHaveCount(0);
      await expect(attentionButton(page, 'tray')).toBeFocused();
    }
  });

  test('a tray row keeps focus while newer copies insert above it, move it and withdraw another, and Enter opens it', async ({
    page,
  }) => {
    const hub = await hubEvents(page);
    await page.goto('/1');
    await panelsLanded(page);
    const tray = await openByShortcut(page, 'tray');
    await page.keyboard.press('ArrowDown');
    const row = tray.locator('[data-tm-row][data-tm-id="9502"] [data-tm-row-control]');
    await expect(row).toBeFocused();

    // --- Live copies: two new rows on top, then the row first with one of them gone ---
    for (const ids of [
      [9_505, 9_504, 9_501, 9_502, 9_503],
      [9_502, 9_505, 9_501, 9_503],
    ]) {
      summaries.assignments = assignmentsSummary(
        ids.length,
        0,
        ids.map((id) => servedAssignment(id)),
      );
      await hub.send('assignments.changed');
      await expect
        .poll(() =>
          tray
            .locator('[data-tm-row]')
            .evaluateAll((rows) =>
              rows.map((element) => Number(element.getAttribute('data-tm-id'))),
            ),
        )
        .toEqual(ids);
      await expect(row).toBeFocused();
    }

    await page.keyboard.press('Enter');
    await expect(tray).toHaveCount(0);
    await expect(page).toHaveURL(/\/1\/customers\/99502$/);
  });

  test('a shortcut opens its panel from a field', async ({ page }) => {
    await page.goto('/1/customers/new');
    const field = page.locator('[data-tm-field="Code"] input');
    await field.focus();
    await panelsLanded(page);
    await page.keyboard.press(ATTENTION_SHORTCUTS.bell);
    await expect(attentionPanel(page, 'bell').locator('[data-tm-row]')).toHaveCount(ROWS);
    await page.keyboard.press(ATTENTION_SHORTCUTS.bell);
    await expect(attentionPanel(page, 'bell')).toHaveCount(0);
    await page.keyboard.press(ATTENTION_SHORTCUTS.tray);
    await expect(attentionPanel(page, 'tray').locator('[data-tm-row]')).toHaveCount(ROWS);
    await page.keyboard.press('Escape');
    await expect(attentionPanel(page, 'tray')).toHaveCount(0);
  });
});
