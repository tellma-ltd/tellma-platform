// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page } from '@playwright/test';
import { type AcmeLanguage, expect } from './acme';
import { DETAILS, DETAILS_TEXT, openTenant } from './details';

// The admin flows' shared parts (spec 0032 §14): the steward's stronger
// sign-in, which a user's, a role's and the General settings' saves need
// (spec 0014 §4.3), and the stock admin pages' words the flows match. The
// suite's sign-in is an email code, which never reaches the step-up bar, so a
// flow that saves a sensitive record first gives the steward a passkey on its
// context's own virtual authenticator; its first Save then asks for the
// stronger sign-in, which the passkey answers, as a user meets it.

/** The stock admin pages' words the flows match, in a project's language. */
export interface AdminText {
  /** The users' Sign-in tab. */
  readonly signInTab: string;
  /** The users' Access tab. */
  readonly accessTab: string;
  /** The title row's badge of a person never invited. */
  readonly notInvited: string;
  /** The title row's badge of an invited person. */
  readonly invited: string;
  /** The Sign-in tab's Check delivery button. */
  readonly checkDelivery: string;
  /** The memberships' window editor's Time-limited choice. */
  readonly timeLimited: string;
  /** The window editor's one-hour duration. */
  readonly hour: string;
  /** The start of an active window's Period words. */
  readonly activeUntil: string;
  /** An ended window's Period words. */
  readonly expired: string;
  /** The credentials dialog's Copy both button. */
  readonly copyBoth: string;
  /** The credentials dialog's Done button. */
  readonly done: string;
  /** A secret setting's Replace button. */
  readonly replace: string;
  /** A secret setting's Clear button. */
  readonly clear: string;
  /** A secret setting's state once it holds a value. */
  readonly set: string;
  /** A secret setting's state with no value. */
  readonly notSet: string;
  /** A setting's Default chip. */
  readonly default: string;
  /** The Auditors sample role's name. */
  readonly auditors: string;
}

/** The words in each language, as the admin strings and the sample data word them. */
export const ADMIN_TEXT: Readonly<Record<AcmeLanguage, AdminText>> = {
  en: {
    signInTab: 'Sign-in',
    accessTab: 'Access',
    notInvited: 'Not invited',
    invited: 'Invited',
    checkDelivery: 'Check delivery',
    timeLimited: 'Time-limited',
    hour: '1 hour',
    activeUntil: 'Active until',
    expired: 'Expired',
    copyBoth: 'Copy both',
    done: 'Done',
    replace: 'Replace',
    clear: 'Clear',
    set: 'Set',
    notSet: 'Not set',
    default: 'Default',
    auditors: 'Auditors',
  },
  ar: {
    signInTab: 'تسجيل الدخول',
    accessTab: 'الصلاحيات',
    notInvited: 'لم تتم دعوته',
    invited: 'مدعو',
    checkDelivery: 'تحقق من التسليم',
    timeLimited: 'محددة المدة',
    hour: 'ساعة',
    activeUntil: 'سارية حتى',
    expired: 'منتهية',
    copyBoth: 'نسخ الاثنين',
    done: 'تم',
    replace: 'استبدال',
    clear: 'مسح',
    set: 'محدَّد',
    notSet: 'غير محدَّد',
    default: 'افتراضي',
    auditors: 'المدققون',
  },
};

/**
 * Signs a context in as a steward, warms the app up, gives the steward a
 * passkey on the context's own virtual authenticator, enrolled on the
 * identity server's profile, and opens the path given. The authenticator
 * lives with the context, so each flow enrolls a passkey of its own.
 *
 * @param page - The flow's page.
 * @param steward - The steward's email address.
 * @param path - The app path to open, such as `/1/users/new`.
 * @returns A promise that settles once the page shows the path.
 */
export async function withPasskey(page: Page, steward: string, path: string): Promise<void> {
  await openTenant(page, steward);

  // --- A passkey, on an authenticator that answers at once ---
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await page.goto('/id/Identity/Account/RegisterPasskey');
  await page.locator('#enroll-button').click();
  await expect(page).not.toHaveURL(/\/RegisterPasskey/);
  await page.goto(path);
  await expect(page.locator(DETAILS.save)).toBeVisible();
}

/**
 * Saves a sensitive record as a user does: the first Save is refused until
 * the session steps up, the page asks the user to confirm it's them, the
 * passkey answers the stronger sign-in, and the page comes back with the
 * edit, whose next Save lands.
 *
 * @param page - The page, editing the record, its context holding a passkey.
 * @param segment - The page's API segment, such as `users` or `roles`.
 * @param lang - The project's language.
 * @returns The second save's status.
 */
export async function saveSteppingUp(
  page: Page,
  segment: string,
  lang: AcmeLanguage,
): Promise<number> {
  const words = DETAILS_TEXT[lang];
  const path = new URL(page.url()).pathname;

  // --- The first Save: refused, and the page asks for the stronger sign-in ---
  const refused = nextSave(page, segment);
  await page.locator(DETAILS.save).click();
  expect(await refused).toBe(401);
  const dialog = page.getByRole('alertdialog', { name: words.stepUpTitle });
  await expect(dialog).toBeVisible();

  // --- Continue: the passkey answers, and the edit comes back ---
  await dialog.getByRole('button', { name: words.stepUpContinue }).click();
  await page.waitForURL(/\/id\/Identity\/Account\/Login/);
  // The login page may run the ceremony on load, and the authenticator answers at once.
  await page
    .locator('#passkey-button')
    .click({ timeout: 5_000 })
    .catch(() => undefined);
  await page.waitForURL((url) => url.pathname === path, { timeout: 30_000 });
  await expect(page.locator(DETAILS.save)).toBeVisible();

  // --- The second Save, under the stepped-up session ---
  const saved = nextSave(page, segment);
  await page.locator(DETAILS.save).click();
  return saved;
}

/**
 * Waits for the next answer to a save of an admin page.
 *
 * @param page - The page.
 * @param segment - The page's API segment, such as `users` or `settings`.
 * @returns The answer's status.
 */
export async function nextSave(page: Page, segment: string): Promise<number> {
  const response = await page.waitForResponse((answer) =>
    new URL(answer.url()).pathname.endsWith(`/${segment}/save`),
  );
  return response.status();
}
