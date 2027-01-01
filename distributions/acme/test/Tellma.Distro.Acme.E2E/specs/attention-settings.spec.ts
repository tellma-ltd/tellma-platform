// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, blockServiceWorker, expect, test } from '../support/acme';
import { ASSIGNMENT_CASTS, ATTENTION_TEXT, openPreferences, userIdOf } from '../support/attention';

// The Notifications section against the real server (spec 0028 §10.3,
// §12): a switch saves itself as it changes, with no Save button, and the
// change is the server's on the next opening. Both places the section shows
// run: the user's own, on My settings' Notifications page (spec 0032 §8),
// which saves through the user's own action, and another user's, in that
// user's Preferences dialog (spec 0032 §4.8), which saves through the
// users' action. The section's test delivery is my-settings.spec's. Both
// flows edit the assignment flows' assignee, whose notification settings no
// other flow reads, on a notice those flows never raise, one after the
// other, and turn the switch back before they end.

/** The settings row the flow switches: the email of the notice a user gets when added to a tenant. */
const SWITCH = 'tr[data-type="core.user.added"] td[data-channel="email"] input[role="switch"]';

/** Where the user's own section says how its save went: the page's header, which the hub draws. */
const OWN_STATUS = '.tm-me-hub__status';

/** Where another user's section, in a dialog, says it: over its cards. */
const USERS_STATUS = '.tm-notification-settings__status';

/** The path of the user's own save, which no other user's save shares. */
const OWN_SAVE = '/1/api/web/notification-preferences/save';

/** The path of the save of another user's settings. */
const USERS_SAVE = '/1/api/web/users/notification-preferences/save';

/**
 * Changes a switch, and waits for its save to come back accepted and the
 * section's status to say the change is saved.
 *
 * @param section - The element that holds the section.
 * @param lang - The project's language.
 * @param path - The path of the save the change sends.
 * @param status - The selector of the page's element that says how the save went.
 * @returns The switch's state after the change.
 */
async function flip(
  section: Locator,
  lang: AcmeLanguage,
  path: string,
  status: string,
): Promise<boolean> {
  const toggle = section.locator(SWITCH);
  await expect(toggle).toBeEnabled();
  const before = await toggle.isChecked();
  const written = section
    .page()
    .waitForResponse(
      (response) =>
        response.request().method() === 'POST' && new URL(response.url()).pathname === path,
    );
  await toggle.click();
  await expect(toggle).toBeChecked({ checked: !before });
  expect((await written).status()).toBe(200);
  await expect(section.page().locator(status)).toHaveText(ATTENTION_TEXT[lang].saved);
  return !before;
}

/**
 * Opens My settings' Notifications page, freshly read from the server.
 *
 * @param page - The page, signed in.
 * @returns The page's section.
 */
async function openOwn(page: Page): Promise<Locator> {
  await page.goto('/1/me/notifications');
  const section = page.locator('tm-notification-settings-body');
  // A cold page loads the section's chunk, then its settings, before the rows show.
  await expect(section.locator(SWITCH)).toBeVisible({ timeout: 20_000 });
  return section;
}

test.describe('the Notifications section', () => {
  // The section's chunks load on its first visit, which the worker's install would hold.
  blockServiceWorker();

  // One after the other: both flows switch the same user's setting.
  test.describe.configure({ mode: 'default' });

  test("My settings' own section saves each change itself, and the next opening reads it from the server", async ({
    page,
    lang,
  }) => {
    await signInAs(page, ASSIGNMENT_CASTS[lang].assignee);

    // --- A change saves itself, with no Save button, through the user's own action ---
    let section = await openOwn(page);
    const original = await section.locator(SWITCH).isChecked();
    const changed = await flip(section, lang, OWN_SAVE, OWN_STATUS);

    // --- A reload reads the change from the server ---
    section = await openOwn(page);
    await expect(section.locator(SWITCH)).toBeChecked({ checked: changed });

    // --- Back as it was, which saves itself too ---
    await flip(section, lang, OWN_SAVE, OWN_STATUS);
    section = await openOwn(page);
    await expect(section.locator(SWITCH)).toBeChecked({ checked: original });
  });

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
    const changed = await flip(dialog, lang, USERS_SAVE, USERS_STATUS);

    // --- The next opening reads the change from the server ---
    dialog = await openPreferences(page, userId, lang);
    await expect(dialog.locator(SWITCH)).toBeChecked({ checked: changed });

    // --- Back as it was, which saves itself too ---
    await flip(dialog, lang, USERS_SAVE, USERS_STATUS);
    dialog = await openPreferences(page, userId, lang);
    await expect(dialog.locator(SWITCH)).toBeChecked({ checked: original });
  });
});
