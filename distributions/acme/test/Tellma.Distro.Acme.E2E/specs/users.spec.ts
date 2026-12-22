// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page } from '@playwright/test';
import { expectNoAxeViolations, signInAs } from '@tellma/core-testing/e2e';

import {
  ADMIN_TEXT,
  droppedTo,
  saveSteppingUp,
  shortenWindow,
  withPasskey,
} from '../support/admin';
import { type AcmeLanguage, blockServiceWorkerOffChromium, expect, test } from '../support/acme';
import { DETAILS, customerId, firstRow, landed, openTenant } from '../support/details';
import { animationsFinished } from '../support/entity';

// The users page against the real server (spec 0032 §4, §14). The steward,
// which steps up with a passkey of its own when its first Save asks, creates a person with a one-hour
// membership of the sample Auditors role and saves it, invites the person,
// whose invitation reaches the e2e host's mail drop, and checks its
// delivery; and it creates a service account whose credentials it issues
// and copies: a user's save, its invitation and its credentials are a
// sensitive securable's (spec 0014 §4.3). The administrator reads the
// sample data's New user, with a scheduled and an ended membership, checks
// the sample's Invited user's delivery, which no email backs, and changes
// that user's notification settings through Preferences, none of which
// needs a step-up; on its own record, Deactivate and Delete are disabled with the
// server's reasons. The auditor, who may only read users, meets a user with
// no Access tab, and Edit disabled. Nightly, the steward grants the expiring
// auditor, a reader of users whose record no other flow edits, the Auditors
// role for a minute and a half, and that user's Edit on a customer disables
// at the end. Each run's own users are named by the clock. Both projects run
// every flow, each with principals whose accounts read its language, so the
// grid, its window editor and the dialogs run right to left too. Firefox and
// WebKit run the New user's read and the Preferences change, in English; the
// steward's flows step up with Chromium's virtual authenticator, so they run
// in Chromium alone. The service account's flow runs again nightly in the
// dark theme, so its dialogs' scans read both themes.

/** How long a flow waits for an email to reach the mail drop. */
const DROP_TIMEOUT_MS = 30_000;

/** A membership's window as a save sends it. */
interface SentWindow {
  /** When it starts, or null from now. */
  readonly startsAt: string | null;
  /** When it ends, or null for good. */
  readonly endsAt: string | null;
}

/**
 * The membership windows a save's body sends: every object with an end
 * member, at any depth.
 *
 * @param value - The body, or a part of it.
 * @returns The windows, in the body's order.
 */
function sentWindows(value: unknown): SentWindow[] {
  if (Array.isArray(value)) {
    return value.flatMap(sentWindows);
  }
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  const record = value as Record<string, unknown>;
  const member = (name: string): string | null => {
    const key = Object.keys(record).find((candidate) => candidate.toLowerCase() === name);
    return key === undefined ? null : ((record[key] as string | null | undefined) ?? null);
  };
  const own = Object.keys(record).some((key) => key.toLowerCase() === 'endsat')
    ? [{ startsAt: member('startsat'), endsAt: member('endsat') }]
    : [];
  return [...own, ...Object.values(record).flatMap(sentWindows)];
}

/** The sample data's New user, never invited. */
const NEW_USER = 'new-user@example.com';

/** The sample data's Invited user. */
const INVITED_USER = 'invited-user@example.com';

/** The user page's words the flows match beyond the admin strings, in a project's language. */
interface UsersText {
  /** The Individual option of the Kind field. */
  readonly individual: string;
  /** The Service account option of the Kind field. */
  readonly service: string;
  /** The Issue credentials action. */
  readonly issueCredentials: string;
  /** The start of a scheduled window's Period words. */
  readonly scheduledFrom: string;
  /** The Deactivate action. */
  readonly deactivate: string;
  /** The server's reason a user may not deactivate themselves. */
  readonly cannotDeactivateSelf: string;
  /** The Delete action. */
  readonly delete: string;
  /** The server's reason a user may not delete themselves. */
  readonly cannotDeleteSelf: string;
}

/** The words in each language, as the server's labels and the admin strings word them. */
const USERS_TEXT: Readonly<Record<AcmeLanguage, UsersText>> = {
  en: {
    individual: 'Individual',
    service: 'Service account',
    issueCredentials: 'Issue credentials',
    scheduledFrom: 'Scheduled from',
    deactivate: 'Deactivate',
    cannotDeactivateSelf: 'You can’t deactivate yourself.',
    delete: 'Delete',
    cannotDeleteSelf: 'You can’t delete yourself.',
  },
  ar: {
    individual: 'فرد',
    service: 'حساب خدمة',
    issueCredentials: 'إصدار بيانات الاعتماد',
    scheduledFrom: 'مجدولة من',
    deactivate: 'إلغاء التفعيل',
    cannotDeactivateSelf: 'لا يمكنك إلغاء تنشيط حسابك.',
    delete: 'حذف',
    cannotDeleteSelf: 'لا يمكنك حذف حسابك.',
  },
};

/**
 * Whether a request is a user's save.
 *
 * @param url - The request's address.
 * @returns Whether its path ends with the save's.
 */
function isUserSave(url: URL): boolean {
  return url.pathname.endsWith('/users/save');
}

/**
 * Opens a user's page by its email, read through the tenant's API.
 *
 * @param page - The page, signed in.
 * @param user - The principal.
 * @param email - The user's email.
 */
async function openUser(page: Page, user: string, email: string): Promise<void> {
  const client = await openTenant(page, user);
  const [id] = await firstRow(page, client, 'users', 'Id', `Email = '${email}'`);
  await page.goto(`/1/users/${String(id)}`);
  await landed(page);
}

/**
 * Chooses a Kind on a new user's page.
 *
 * @param page - The page, creating a user.
 * @param kind - The option's label.
 */
async function chooseKind(page: Page, kind: string): Promise<void> {
  await page.locator('[data-tm-field="Kind"]').getByRole('combobox').click();
  await page.getByRole('option', { name: kind, exact: true }).click();
}

test.describe('users', () => {
  // Chromium warms the app up and keeps the worker; Firefox and WebKit boot it cold without one.
  blockServiceWorkerOffChromium();

  test('the sample New user shows its badge and its scheduled and ended memberships @cross-engine', async ({
    page,
    cast,
    lang,
  }) => {
    const words = ADMIN_TEXT[lang];
    await openUser(page, cast.admin, NEW_USER);
    await expect(page.getByText(words.notInvited, { exact: true })).toBeVisible();

    // --- The memberships: Sales from a month on, and Customer editors, which ended a minute and a half after the seed ---
    const rows = page.locator('tm-user-memberships [role="row"]');
    await expect(rows.filter({ hasText: USERS_TEXT[lang].scheduledFrom })).toHaveCount(1);
    // A run that starts right after the seed may come before that end. The page shows it once it
    // passes, with no reload: the Period re-renders at the next boundary among the rows.
    test.slow();
    await expect(rows.filter({ hasText: words.expired })).toHaveCount(1, { timeout: 120_000 });
  });

  test('the sample Invited user’s Sign-in tab checks its invitation’s delivery', async ({
    page,
    cast,
    lang,
  }) => {
    const words = ADMIN_TEXT[lang];
    await openUser(page, cast.admin, INVITED_USER);
    await expect(page.getByText(words.invited, { exact: true }).first()).toBeVisible();

    // --- Check delivery: no email backs the sample's invitation, and the answer replaces the button ---
    await page.getByRole('tab', { name: words.signInTab, exact: true }).click();
    const line = page.locator('.tm-user-sign-in__line');
    const answered = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith('/users/invitation-status'),
    );
    await line.getByRole('button', { name: words.checkDelivery, exact: true }).click();
    expect((await answered).status()).toBe(200);
    await expect(line.getByRole('button')).toHaveCount(0);
    await expect(line).not.toHaveText('');
    await expect(page.locator('.tm-user-sign-in__error')).toHaveCount(0);
  });

  test("changes another user's notification settings through Preferences @cross-engine", async ({
    page,
    cast,
    lang,
  }) => {
    const words = ADMIN_TEXT[lang];
    // The sample's Invited user never signs in, so its settings move no other flow.
    await openUser(page, cast.admin, INVITED_USER);
    const id = Number(new URL(page.url()).pathname.split('/').pop());
    await page.getByRole('button', { name: words.preferences, exact: true }).click();
    const dialog = page.getByRole('dialog');
    const toggle = dialog
      .locator('td.tm-notification-settings__cell')
      .getByRole('switch', { disabled: false })
      .first();
    await expect(toggle).toBeVisible();

    // --- A switch of the grid: written at once, for the user the dialog is about, then put back ---
    for (let flip = 0; flip < 2; flip++) {
      const written = page.waitForResponse((response) =>
        new URL(response.url()).pathname.endsWith('/users/notification-preferences/save'),
      );
      await toggle.click();
      const response = await written;
      expect(response.status()).toBe(200);
      expect((response.request().postDataJSON() as { id: number }).id).toBe(id);
    }
    await dialog.getByRole('button').last().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test("the administrator's own record disables Deactivate and Delete with the server's reasons", async ({
    page,
    cast,
    lang,
  }) => {
    const words = USERS_TEXT[lang];
    await openUser(page, cast.admin, cast.admin);
    await page.locator('.tm-details__actions').click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    const deactivate = menu.locator('.tm-menu__item').filter({ hasText: words.deactivate });
    await expect(deactivate).toHaveAttribute('aria-disabled', 'true');
    await expect(deactivate.locator('.tm-menu__description')).toHaveText(
      words.cannotDeactivateSelf,
    );
    const remove = menu.locator('.tm-menu__item').filter({ hasText: words.delete });
    await expect(remove).toHaveAttribute('aria-disabled', 'true');
    await expect(remove.locator('.tm-menu__description')).toHaveText(words.cannotDeleteSelf);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
  });

  test('a reader of users meets a user with no Access tab and Edit disabled', async ({
    page,
    cast,
    lang,
  }) => {
    const words = ADMIN_TEXT[lang];
    await openUser(page, cast.auditor, NEW_USER);
    await expect(page.getByRole('tab', { name: words.signInTab, exact: true })).toBeVisible();
    await expect(page.getByRole('tab', { name: words.accessTab, exact: true })).toHaveCount(0);
    await expect(page.locator(DETAILS.edit)).toBeDisabled();
  });

  test.describe('the steward', () => {
    // One steward per project, stepping up once per flow.
    test.describe.configure({ mode: 'serial' });

    test('creates a person with a one-hour Auditors membership after stepping up, then invites it and checks the delivery', async ({
      page,
      cast,
      lang,
    }) => {
      const words = ADMIN_TEXT[lang];
      const stamp = Date.now();
      // The warm-up, the passkey and the second sign-in come before the flow itself.
      test.slow();
      await withPasskey(page, cast.steward, '/1/users/new');

      // --- The person: a name, the kind and the sign-in email ---
      await page.locator('[data-tm-field="Name"] input').first().fill(`E2E user ${stamp}`);
      await chooseKind(page, USERS_TEXT[lang].individual);
      const email = `e2e-${stamp}@example.com`;
      await page.locator('[data-tm-field="Email"] input').fill(email);

      // --- The membership: the Auditors role on the placeholder row ---
      const memberships = page.locator('tm-user-memberships');
      const placeholder = memberships.locator('.tm-grid__row--placeholder');
      // Enter opens the cell's picker first: a letter off the US keyboard, such
      // as Arabic's, is typed as text with no key event, so it cannot open it.
      await placeholder.locator('[role="gridcell"]').first().click();
      await page.keyboard.press('Enter');
      await page.keyboard.type(words.auditors);
      await page
        .getByRole('option', { name: new RegExp(`^${words.auditors}`, 'u') })
        .first()
        .click();
      const row = memberships.locator('[role="row"]').filter({ hasText: words.auditors }).first();
      await expect(row).toBeVisible();

      // --- Its window: Time-limited, from now for an hour, committed from the Period pane ---
      await row.locator('[role="gridcell"]').nth(1).click();
      await page.keyboard.press('Enter');
      const pane = page.locator('[data-tm-popup]');
      await expect(pane).toBeVisible();
      // A segmented control's native radio lies over its label, so each choice is checked through the radio itself.
      await pane.getByRole('radio', { name: words.timeLimited, exact: true }).check();
      await pane.getByRole('radio', { name: words.hour, exact: true }).check();
      await page.keyboard.press('Control+Enter');
      await expect(pane).toBeHidden();

      // --- Save: refused until the session steps up, then saved, and the page lands in view mode ---
      const sentAt = Date.now();
      const saved = await saveSteppingUp(page, 'users', lang);
      expect(saved.status()).toBe(200);
      // The Period pane's commit reached the save: the window the page sent spans one hour.
      const [window] = sentWindows(saved.request().postDataJSON()).filter(
        (sent) => sent.endsAt !== null,
      );
      expect(window).toBeDefined();
      const start = window!.startsAt === null ? sentAt : Date.parse(window!.startsAt);
      expect(Math.abs(Date.parse(window!.endsAt!) - start - 3_600_000)).toBeLessThan(120_000);
      await expect(page.locator(DETAILS.edit)).toBeFocused();
      await expect(page).not.toHaveURL(/\/users\/new/);
      await expect(page.getByText(words.notInvited, { exact: true })).toBeVisible();
      await expect(
        memberships.locator('[role="row"]').filter({ hasText: words.auditors }),
      ).toHaveCount(1);

      // --- Invite: under the stepped-up session, the invitation reaches the mail drop ---
      // The drop stamps the instant it writes; a second's slack covers the clocks' rounding.
      const since = Date.now() - 1_000;
      await page.getByRole('button', { name: words.invite, exact: true }).click();
      const invited = page.waitForResponse((response) =>
        new URL(response.url()).pathname.endsWith('/users/invite'),
      );
      await page
        .getByRole('dialog')
        .getByRole('button', { name: words.invite, exact: true })
        .click();
      expect((await invited).status()).toBe(200);
      // One user invited closes the dialog, and the page reads the user again.
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByText(words.invited, { exact: true }).first()).toBeVisible();
      await expect
        .poll(async () => (await droppedTo(email, since)).length, { timeout: DROP_TIMEOUT_MS })
        .toBeGreaterThan(0);

      // --- Check delivery: the invitation's email, as the provider reports it ---
      await page.getByRole('tab', { name: words.signInTab, exact: true }).click();
      const line = page.locator('.tm-user-sign-in__line');
      const answered = page.waitForResponse((response) =>
        new URL(response.url()).pathname.endsWith('/users/invitation-status'),
      );
      await line.getByRole('button', { name: words.checkDelivery, exact: true }).click();
      const statuses = (await (await answered).json()) as unknown;
      expect(JSON.stringify(statuses)).not.toContain('NotFound');
      await expect(line.getByRole('button')).toHaveCount(0);
      await expect(line).not.toHaveText('');
      await expect(page.locator('.tm-user-sign-in__error')).toHaveCount(0);
    });

    test('gives the expiring auditor an Auditors membership ending in a minute and a half, whose end disables its Edit @nightly', async ({
      page,
      newContext,
      cast,
      lang,
    }) => {
      const words = ADMIN_TEXT[lang];
      // A minute and a half of membership, then the client's own timer at its end.
      test.setTimeout(360_000);

      // --- The expiring auditor signs in first, in a context of its own, and opens a customer it may not read yet ---
      // Its sign-in and its page load come before the save, so the window is spent on the check.
      const auditorPage = await (await newContext()).newPage();
      await openTenant(auditorPage, cast.expiring);
      const client = await openTenant(page, cast.steward);
      const customer = `/1/customers/${await customerId(page, client, 'C-001')}`;
      await auditorPage.goto(customer, { waitUntil: 'load' });

      // --- The steward opens the expiring auditor's record, which no other flow edits ---
      const [auditor] = await firstRow(page, client, 'users', 'Id', `Email = '${cast.expiring}'`);
      await withPasskey(page, cast.steward, `/1/users/${String(auditor)}`);
      await page.locator(DETAILS.edit).click();
      await expect(page.locator(DETAILS.save)).toBeVisible();

      // --- An earlier run's ended Auditors membership goes first, so the role is the auditor's once ---
      const memberships = page.locator('tm-user-memberships');
      const held = memberships.locator('[role="row"]').filter({ hasText: words.auditors });
      // The count reads the editable grid, so it waits for that grid's placeholder row first.
      await expect(memberships.locator('.tm-grid__row--placeholder')).toBeVisible();
      while ((await held.count()) > 0) {
        const before = await held.count();
        await held.first().locator('[role="gridcell"]').first().click();
        await page.keyboard.press('ControlOrMeta+Alt+Minus');
        await expect(held).toHaveCount(before - 1);
      }

      // --- The Auditors role, time-limited for an hour from the Period pane ---
      await memberships.locator('.tm-grid__row--placeholder [role="gridcell"]').first().click();
      await page.keyboard.press('Enter');
      await page.keyboard.type(words.auditors);
      await page
        .getByRole('option', { name: new RegExp(`^${words.auditors}`, 'u') })
        .first()
        .click();
      const row = held.first();
      await expect(row).toBeVisible();
      await row.locator('[role="gridcell"]').nth(1).click();
      await page.keyboard.press('Enter');
      const pane = page.locator('[data-tm-popup]');
      await pane.getByRole('radio', { name: words.timeLimited, exact: true }).check();
      await pane.getByRole('radio', { name: words.hour, exact: true }).check();
      await page.keyboard.press('Control+Enter');
      await expect(pane).toBeHidden();

      // --- The save, its window shortened on the way to end a minute and a half after it is sent ---
      // No editor offers so short a window; the server takes any window that has not ended. The end
      // counts from the save that lands, after the step-up, so the step-up spends none of it.
      let endsAt = Number.POSITIVE_INFINITY;
      await page.context().route(isUserSave, async (route) => {
        const body = route.request().postDataJSON() as unknown;
        endsAt = Date.now() + 90_000;
        shortenWindow(body, endsAt);
        await route.continue({ postData: JSON.stringify(body) });
      });
      expect((await saveSteppingUp(page, 'users', lang)).status()).toBe(200);
      await page.context().unroute(isUserSave);

      // --- The expiring auditor's customer, reloaded once the save lands, may be edited until the end ---
      await auditorPage.reload();
      await landed(auditorPage);
      expect(Date.now()).toBeLessThan(endsAt);
      await expect(auditorPage.locator(DETAILS.edit)).toBeEnabled();

      // --- At the end, Edit disables with no reload ---
      await expect(auditorPage.locator(DETAILS.edit)).toBeDisabled({
        timeout: endsAt - Date.now() + 60_000,
      });
    });

    // The flow runs in the light theme on PR, and nightly again in the dark one, so its dialogs'
    // axe scans read both themes.
    for (const { theme, title } of [
      { theme: 'light', title: '' },
      { theme: 'dark', title: ', in the dark theme @nightly' },
    ] as const) {
      test(`creates a service account, issues its credentials and copies both${title}`, async ({
        page,
        cast,
        lang,
      }) => {
        await page.emulateMedia({ colorScheme: theme });
        const words = ADMIN_TEXT[lang];
        const name = `E2E service ${Date.now()}`;
        await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
        // The warm-up, the passkey and the second sign-in come before the flow itself.
        test.slow();
        await withPasskey(page, cast.steward, '/1/users/new');
        await page.locator('[data-tm-field="Name"] input').first().fill(name);
        await chooseKind(page, USERS_TEXT[lang].service);
        expect((await saveSteppingUp(page, 'users', lang)).status()).toBe(200);
        await expect(page.locator(DETAILS.edit)).toBeFocused();

        // --- Issue credentials: confirmed, then shown once ---
        await page
          .getByRole('button', { name: USERS_TEXT[lang].issueCredentials, exact: true })
          .click();
        const confirm = page.getByRole('dialog');
        // The confirmation and the dialog that shows the secret once are under axe here, where one is made.
        await expect(confirm).toBeVisible();
        await animationsFinished(page);
        await expectNoAxeViolations(page);
        await confirm
          .getByRole('button', { name: USERS_TEXT[lang].issueCredentials, exact: true })
          .click();
        const shown = page
          .getByRole('dialog')
          .filter({ has: page.getByRole('button', { name: words.copyBoth }) });
        await expect(shown).toBeVisible();
        await animationsFinished(page);
        await expectNoAxeViolations(page);
        await shown.getByRole('button', { name: words.copyBoth }).click();

        // --- Copy both: the clipboard holds the client id and the secret, and Done closes without asking ---
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        expect(copied.split('\n')).toHaveLength(2);
        await shown.getByRole('button', { name: words.done, exact: true }).click();
        await expect(page.getByRole('dialog')).toHaveCount(0);

        // --- The Sign-in tab shows the client id, never the secret ---
        await page.getByRole('tab', { name: words.signInTab, exact: true }).click();
        const clientId = copied.split('\n')[0]!.split(/:\s*/u).pop()!;
        await expect(page.locator('.tm-user-sign-in__client')).toHaveText(clientId);
        const secret = copied.split('\n')[1]!.split(/:\s*/u).pop()!;
        await expect(page.locator('body')).not.toContainText(secret);
      });
    }
  });
});
