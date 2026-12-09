// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { tmE2eHost, tmMailIsFor, type TmDroppedMail } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect, test } from '../support/acme';
import { DETAILS, field, landed, latinDigits, openTenant } from '../support/details';

// My settings against the real server (spec 0032 §8, §14): the steward
// saves a field of its own profile, whose save sends the members a member
// may change; and the user's Notifications section sends a test message by
// email, which reaches the e2e host's mail drop addressed to the user (spec
// 0028 §10.3). The profile flow edits the steward's contact number, which no
// other flow reads. Both projects run both flows, each with principals whose
// accounts read its language.

/** The Notifications section's test result once the message is handed over, by language. */
const SENT: Readonly<Record<AcmeLanguage, string>> = { en: 'Sent', ar: 'تم الإرسال' };

/** How long the flow waits for the test message to reach the mail drop. */
const DROP_TIMEOUT_MS = 30_000;

/**
 * The mail drop's messages to a principal that were dropped at or after an instant.
 *
 * @param email - The principal's email address.
 * @param since - The instant, in milliseconds since the epoch.
 * @returns The messages.
 */
async function droppedTo(email: string, since: number): Promise<readonly TmDroppedMail[]> {
  const { mailDrop } = tmE2eHost();
  // A file still being written carries another extension, so only finished messages are read.
  const files = (await readdir(mailDrop).catch(() => [] as string[])).filter((file) =>
    file.endsWith('.json'),
  );
  const mails = await Promise.all(
    files.map(
      async (file) => JSON.parse(await readFile(join(mailDrop, file), 'utf8')) as TmDroppedMail,
    ),
  );
  return mails.filter((mail) => tmMailIsFor(mail, email) && Date.parse(mail.sentAt) >= since);
}

test.describe('my settings', () => {
  test('saves a field of the profile', async ({ page, cast, text }) => {
    await openTenant(page, cast.steward);
    await page.goto('/1/me/profile');
    await landed(page);

    // --- Edit: a contact number no earlier run left ---
    await page.locator(DETAILS.edit).click();
    const mobile = `+97150${String(Date.now() % 10_000_000).padStart(7, '0')}`;
    await field(page, 'ContactMobile').locator('input').first().fill(mobile);

    // --- Save: the member's own save, which needs no step-up ---
    const saved = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith('/users/me/save'),
    );
    await page.getByRole('button', { name: text.save, exact: true }).click();
    expect((await saved).status()).toBe(200);
    await expect(page.locator(DETAILS.edit)).toBeVisible();
    // The number may show in the language's digits.
    await expect
      .poll(async () => latinDigits((await field(page, 'ContactMobile').textContent()) ?? ''))
      .toContain(mobile.slice(-7));
  });

  test('the Notifications section sends a test email, which reaches the mail drop', async ({
    page,
    cast,
    lang,
  }) => {
    await openTenant(page, cast.user);
    await page.goto('/1/me/notifications');
    const row = page.locator('li.tm-notification-settings__test[data-channel="email"]');
    await expect(row).toBeVisible();

    // --- Send a test: the result shows inline beside the button ---
    // The drop stamps the instant it writes; a second's slack covers the clocks' rounding.
    const since = Date.now() - 1_000;
    await row.getByRole('button').click();
    await expect(row.locator('.tm-notification-settings__result--sent')).toHaveText(SENT[lang]);

    // --- The mail drop: one message to the user, dropped since the click ---
    await expect
      .poll(async () => (await droppedTo(cast.user, since)).length, { timeout: DROP_TIMEOUT_MS })
      .toBeGreaterThan(0);
  });
});
