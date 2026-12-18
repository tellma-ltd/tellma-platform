// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import {
  SHELL_TEXT,
  closeHeld,
  launcherLanded,
  pinnedBar,
  servePins,
  sessionButton,
  shellOverlaysLanded,
  shownFrame,
  watchFrame,
} from '../support/shell';

// The shell's instant feedback (spec 0027 §11, §14): the session menu, the
// About and the keyboard shortcuts dialogs, the launcher, Manage pins, the
// sandbox marker's popover, a new pin with its popover and a theme change
// each show in the first frame painted after the click or the key that asked
// for them, with nothing awaited from the server; a dialog whose chunk is
// still on its way shows its placeholder in that frame. A frame probe per input
// records the frame, which is a timing gate parallel workers on one machine
// cannot hold, so the flow runs in the nightly tier's performance gates;
// the report records each frame. The sync serves no pins, and the pin's and
// the theme's writes are held, so the user's stored preferences never change.

/** The latest frame an overlay, a pin or a theme may first show in: the first painted after the input. */
const FEEDBACK_FRAME = 1;

test.describe('shell feedback', () => {
  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.user);
    // No pins, on the device and from the server, so the customers' page has none and the control pins it.
    await servePins(page, []);
    await warmUp(page, '/2');
    await warmUp(page, '/1');
  });

  // The page closes while its writes are still held, so the writes it flushes
  // as it goes never reach the user's stored preferences.
  test.afterEach(async ({ page }) => {
    await closeHeld(page);
  });

  test('the overlays, the dialogs, a new pin and a theme change show in the frame after their input @perf', async ({
    page,
    lang,
  }) => {
    const text = SHELL_TEXT[lang];
    const frames: Record<string, number> = {};
    await page.goto('/1/customers');
    await expect(sessionButton(page, lang)).toBeVisible();

    // --- The session menu, from a click on the session button, once the overlays' chunk has landed ---
    await shellOverlaysLanded(page);
    await watchFrame(page, 'click', '[role="menu"]');
    await sessionButton(page, lang).click();
    frames['session menu'] = await shownFrame(page, 'the session menu');

    // --- A theme change, from a click on the Theme submenu's Dark row, which closes the menu ---
    // The submenu opens first, so the frame watched is the one after the click on Dark itself.
    await page
      .getByRole('menu', { name: text.menu })
      .getByRole('menuitem', { name: new RegExp(`^${text.theme}`) })
      .click();
    const dark = page.getByRole('menuitemradio', { name: text.dark });
    await expect(dark).toBeVisible();
    await watchFrame(page, 'click', 'html[data-theme="dark"]');
    await dark.click();
    frames['theme'] = await shownFrame(page, 'the dark theme');
    await expect(page.getByRole('menu')).toBeHidden();

    // --- About, from a click on the session menu's row ---
    await sessionButton(page, lang).click();
    const about = page.getByRole('menuitem', { name: new RegExp(`^${text.about}`) });
    await expect(about).toBeVisible();
    await watchFrame(page, 'click', '[role="dialog"]');
    await about.click();
    frames['about'] = await shownFrame(page, 'the About dialog');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    // --- The keyboard shortcuts, from Mod+/ ---
    await watchFrame(page, 'keydown', '[role="dialog"]', { key: '/' });
    await page.keyboard.press('ControlOrMeta+/');
    frames['shortcuts'] = await shownFrame(page, 'the keyboard shortcuts dialog');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    // --- The launcher, from Mod+K, once its prefetched panel has landed ---
    await launcherLanded(page);
    await watchFrame(page, 'keydown', '[role="listbox"]', { key: 'k' });
    await page.keyboard.press('ControlOrMeta+K');
    frames['launcher'] = await shownFrame(page, 'the launcher');
    await page.keyboard.press('Escape');

    // --- A new pin and the popover it opens, from a click on the pin control ---
    await watchFrame(page, 'click', [
      'nav.tm-pinned-bar .tm-pinned-bar__chip--current',
      '.tm-pin-overlays__popover',
    ]);
    await pinnedBar(page).getByRole('button', { name: text.pinThisPage }).click();
    frames['pin'] = await shownFrame(page, 'the new pin and its popover');
    await page.keyboard.press('Escape');
    await expect(page.locator('.tm-pin-overlays__popover')).toBeHidden();

    // --- Manage pins, from a click on the pinned bar's control ---
    await watchFrame(page, 'click', '[role="dialog"]');
    await pinnedBar(page).getByRole('button', { name: text.managePins }).click();
    frames['manage pins'] = await shownFrame(page, 'the Manage pins dialog');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    // --- The sandbox marker's popover, from a click on the marker ---
    await page.goto('/2');
    const marker = page.locator('tm-app-bar .tm-app-bar__marker[data-tm-marker="sandbox"]');
    await expect(marker).toBeVisible();
    await shellOverlaysLanded(page);
    await watchFrame(page, 'click', '.tm-popover__panel');
    await marker.click();
    frames['marker popover'] = await shownFrame(page, "the marker's popover");

    test.info().annotations.push({ type: 'feedback frames', description: JSON.stringify(frames) });
    for (const [what, frame] of Object.entries(frames)) {
      expect(frame, what).toBeLessThanOrEqual(FEEDBACK_FRAME);
    }
  });
});
