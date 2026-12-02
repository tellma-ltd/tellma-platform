// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';

// The users page against the real server (spec 0032 §4.1): the
// administrator creates a person with a time-limited membership of the
// sample Sales role, chosen in the role's picker and bounded in the Period
// column's window editor, then saves. Each run creates a user of its own,
// named and addressed by the clock, so a database a previous run kept
// takes it too. The flow runs in the English project, whose cast holds the
// administrator.

test.describe('users', () => {
  test('creates a user with a time-limited membership', async ({ page, cast, text, lang }) => {
    test.skip(lang !== 'en', "The administrator's account reads English.");
    const stamp = Date.now();
    await signInAs(page, cast.user);
    await page.goto('/1/users/new');

    // --- The person: a name, the kind and the sign-in email ---
    await page.locator('[data-tm-field="Name"] input').first().fill(`E2E user ${stamp}`);
    await page.locator('[data-tm-field="Kind"]').getByRole('combobox').click();
    await page.getByRole('option', { name: 'Individual', exact: true }).click();
    await page.locator('[data-tm-field="Email"] input').fill(`e2e-${stamp}@example.com`);

    // --- The membership: the Sales role on the placeholder row ---
    const memberships = page.locator('tm-user-memberships');
    const placeholder = memberships.locator('.tm-grid__row--placeholder');
    await placeholder.locator('[role="gridcell"]').first().click();
    await page.keyboard.type('Sales');
    await page
      .getByRole('option', { name: /^Sales/u })
      .first()
      .click();
    const row = memberships.locator('[role="row"]').filter({ hasText: 'Sales' }).first();
    await expect(row).toBeVisible();

    // --- Its window: Time-limited, from now for a day, committed from the Period pane ---
    await row.locator('[role="gridcell"]').nth(1).click();
    await page.keyboard.press('Enter');
    const pane = page.locator('[data-tm-popup]');
    await expect(pane).toBeVisible();
    await pane.getByText('Time-limited', { exact: true }).click();
    await pane.getByText('1 day', { exact: true }).click();
    await page.keyboard.press('Control+Enter');
    await expect(row.locator('[role="gridcell"]').nth(1)).toContainText('Active until');

    // --- Save: the user and the membership are written ---
    const saved = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith('/users/save'),
    );
    await page.getByRole('button', { name: text.save, exact: true }).click();
    expect((await saved).status()).toBe(200);
    await expect(page.getByRole('button', { name: text.edit, exact: true })).toBeFocused();
    await expect(memberships.locator('[role="row"]').filter({ hasText: 'Sales' })).toContainText(
      'Active until',
    );
  });
});
