// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect, test } from '../support/acme';
import { ASSIGNMENT_CASTS, ATTENTION_TEXT, openPreferences, userIdOf } from '../support/attention';

// The Notifications section against the real server (spec 0028 §10.3,
// §12): a switch saves itself as it changes, with no Save button, and the
// change is the server's on the next opening. My settings' own section,
// whose test message by email reaches the e2e host's mail drop, waits for
// the My settings hub (spec 0032 §8), which renders it at
// /{t}/me/notifications; until then the flow runs the same section where
// an administrator reaches it, in another user's Preferences dialog (spec
// 0032 §4.8). It edits the assignment flows' assignee, whose notification
// settings no other flow reads, on a notice those flows never raise, and
// turns the switch back before it ends.

/** The settings row the flow switches: the email of the notice a user gets when added to a tenant. */
const SWITCH = 'tr[data-type="core.user.added"] td[data-channel="email"] input[role="switch"]';

/**
 * Changes a switch, and waits for the section's status to say the change is saved.
 *
 * @param dialog - The dialog that holds the section.
 * @param lang - The project's language.
 * @returns The switch's state after the change.
 */
async function flip(dialog: Locator, lang: AcmeLanguage): Promise<boolean> {
  const toggle = dialog.locator(SWITCH);
  await expect(toggle).toBeEnabled();
  const before = await toggle.isChecked();
  const written = dialog
    .page()
    .waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname.startsWith('/1/api/web/') &&
        response.ok(),
    );
  await toggle.click();
  await expect(toggle).toBeChecked({ checked: !before });
  await written;
  await expect(dialog.locator('.tm-notification-settings__status')).toHaveText(
    ATTENTION_TEXT[lang].saved,
  );
  return !before;
}

test.describe('the Notifications section', () => {
  // --- Pending: the My settings hub, which renders the user's own section (spec 0032 §8) ---
  test.fixme(
    "My settings' Notifications section saves each change itself, and a test email reaches the mail drop",
    {
      annotation: {
        type: 'fixme',
        description:
          "Waits for the My settings hub's Notifications page, the only one with test delivery.",
      },
    },
    async () => {},
  );

  test("another user's section saves each change itself, and the next opening reads it from the server", async ({
    page,
    cast,
    lang,
  }) => {
    await signInAs(page, cast.admin);
    const userId = await userIdOf(page.context(), ASSIGNMENT_CASTS[lang].assignee);

    // --- A change saves itself, with no Save button ---
    let dialog = await openPreferences(page, userId, lang);
    const original = await dialog.locator(SWITCH).isChecked();
    const changed = await flip(dialog, lang);

    // --- The next opening reads the change from the server ---
    dialog = await openPreferences(page, userId, lang);
    await expect(dialog.locator(SWITCH)).toBeChecked({ checked: changed });

    // --- Back as it was, which saves itself too ---
    await flip(dialog, lang);
    dialog = await openPreferences(page, userId, lang);
    await expect(dialog.locator(SWITCH)).toBeChecked({ checked: original });
  });
});
