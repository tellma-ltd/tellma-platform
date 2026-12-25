// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { type Locator, type Page, type Response } from '@playwright/test';
import { tmE2eHost, tmMailIsFor, type TmDroppedMail } from '@tellma/core-testing/e2e';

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
  /** The users' Signature tab. */
  readonly signatureTab: string;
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
  /** The users' Invite action, and its dialog's button. */
  readonly invite: string;
  /** The users' Preferences action, which opens another user's settings. */
  readonly preferences: string;
  /** What the Exports page says while it has no rows. */
  readonly exportsEmpty: string;
  /** What the Imports page says while it has no rows. */
  readonly importsEmpty: string;
}

/** The words in each language, as the admin strings and the sample data word them. */
export const ADMIN_TEXT: Readonly<Record<AcmeLanguage, AdminText>> = {
  en: {
    signInTab: 'Sign-in',
    signatureTab: 'Signature',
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
    invite: 'Invite',
    preferences: 'Change notification settings',
    exportsEmpty: 'Exports you run in the background appear here for 7 days.',
    importsEmpty: 'Imports you start from a list appear here.',
  },
  ar: {
    signInTab: 'تسجيل الدخول',
    signatureTab: 'التوقيع',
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
    invite: 'دعوة',
    preferences: 'تغيير إعدادات الإشعارات',
    exportsEmpty: 'تظهر هنا عمليات التصدير التي تُشغّلها في الخلفية لمدة 7 أيام.',
    importsEmpty: 'تظهر هنا عمليات الاستيراد التي تبدؤها من القوائم.',
  },
};

/**
 * Gives a signed-in page's context a virtual authenticator that answers at
 * once, and enrolls a passkey on it, on the user's profile at the identity
 * server. The authenticator lives with the page.
 *
 * @param page - The page, signed in, which the enrollment leaves on the identity server.
 * @returns A promise that settles once the passkey is enrolled.
 */
export async function enrollPasskey(page: Page): Promise<void> {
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
}

/**
 * Signs a context in as a steward, warms the app up in the path's tenant,
 * gives the steward a passkey on the context's own virtual authenticator,
 * enrolled on the identity server's profile, and opens the path given. The
 * authenticator lives with the context, so each flow enrolls a passkey of
 * its own.
 *
 * @param page - The flow's page.
 * @param steward - The steward's email address, a member of the path's tenant.
 * @param path - The app path to open, such as `/1/users/new` or a stored record's.
 * @returns A promise that settles once the page shows the path: Save on a new record, Edit on a stored one.
 */
export async function withPasskey(page: Page, steward: string, path: string): Promise<void> {
  // The path's first segment is its tenant.
  await openTenant(page, steward, Number(path.split('/')[1]));

  await enrollPasskey(page);
  await page.goto(path);
  await expect(page.locator(DETAILS.save).or(page.locator(DETAILS.edit))).toBeVisible();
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
 * @returns The second save's answer, whose request carries what the page sent.
 */
export async function saveSteppingUp(
  page: Page,
  segment: string,
  lang: AcmeLanguage,
): Promise<Response> {
  const refused = nextSave(page, segment, 'the first Save, which the step-up refuses');
  await page.locator(DETAILS.save).click();
  expect((await refused).status()).toBe(401);
  return stepUpAndSave(page, segment, lang);
}

/**
 * Saves a sensitive record whether or not the session has stepped up yet: a
 * refused first Save steps up as {@link saveSteppingUp} does, and one the
 * session's recent stronger sign-in already covers lands at once.
 *
 * @param page - The page, editing the record, its context holding a passkey.
 * @param segment - The page's API segment, such as `users` or `roles`.
 * @param lang - The project's language.
 * @returns The answer of the save that was not refused.
 */
export async function saveStepped(
  page: Page,
  segment: string,
  lang: AcmeLanguage,
): Promise<Response> {
  const first = nextSave(page, segment, 'the first Save');
  await page.locator(DETAILS.save).click();
  const answer = await first;
  return answer.status() === 401 ? stepUpAndSave(page, segment, lang) : answer;
}

/**
 * Answers a refused write's step-up: Continue, then the passkey, until the
 * page is back where it was.
 *
 * @param page - The page, whose write was just refused for want of a stronger sign-in, its context holding a passkey.
 * @param lang - The project's language.
 */
export async function stepUp(page: Page, lang: AcmeLanguage): Promise<void> {
  const words = DETAILS_TEXT[lang];
  const path = new URL(page.url()).pathname;
  const dialog = page.getByRole('alertdialog', { name: words.stepUpTitle });
  await expect(dialog).toBeVisible();

  // --- Continue: the passkey answers, and the page comes back ---
  await dialog.getByRole('button', { name: words.stepUpContinue }).click();
  await page.waitForURL(/\/id\/Identity\/Account\/Login/);
  // The login page may run the ceremony on load, and the authenticator answers at once.
  await page
    .locator('#passkey-button')
    .click({ timeout: 5_000 })
    .catch(() => undefined);
  await page.waitForURL((url) => url.pathname === path, { timeout: 30_000 });
}

/**
 * Answers a refused save's step-up: Continue, the passkey, the edit coming
 * back, then the next Save.
 *
 * @param page - The page, whose Save was just refused for want of a stronger sign-in.
 * @param segment - The page's API segment.
 * @param lang - The project's language.
 * @returns The next save's answer.
 */
async function stepUpAndSave(page: Page, segment: string, lang: AcmeLanguage): Promise<Response> {
  await stepUp(page, lang);
  await expect(page.locator(DETAILS.save)).toBeVisible();

  // --- The second Save, under the stepped-up session ---
  const saved = nextSave(page, segment, 'the Save after the step-up');
  await page.locator(DETAILS.save).click();
  return saved;
}

/**
 * Moves the end of a membership's window that a user's save sends, the one
 * that ends more than half an hour from now, as a window the flow just gave
 * an hour does, to an earlier instant: no window editor offers so short a
 * window, and the server takes any window that has not ended.
 *
 * @param value - The save's body, or a part of it, changed in place.
 * @param endsAt - The new end, in milliseconds since the epoch.
 */
export function shortenWindow(value: unknown, endsAt: number): void {
  if (typeof value !== 'object' || value === null) {
    return;
  }
  const record = value as Record<string, unknown>;
  for (const [key, member] of Object.entries(record)) {
    if (
      key.toLowerCase() === 'endsat' &&
      typeof member === 'string' &&
      Date.parse(member) > Date.now() + 1_800_000
    ) {
      record[key] = new Date(endsAt).toISOString();
    } else {
      shortenWindow(member, endsAt);
    }
  }
}

/** How long a flow waits for a save's answer before it fails, naming the save. */
export const SAVE_TIMEOUT_MS = 30_000;

/**
 * Waits for the next answer to a save of an admin page. A save that never
 * comes back fails within {@link SAVE_TIMEOUT_MS}, naming the segment and the
 * step, so a hung Save shows where it stalled.
 *
 * @param page - The page.
 * @param segment - The page's API segment, such as `users` or `settings`.
 * @param step - The step that saves, named in the failure.
 * @returns The answer.
 */
export function nextSave(page: Page, segment: string, step: string): Promise<Response> {
  return page
    .waitForResponse((answer) => new URL(answer.url()).pathname.endsWith(`/${segment}/save`), {
      timeout: SAVE_TIMEOUT_MS,
    })
    .catch((error: unknown) => {
      throw new Error(`No ${segment}/save came back within ${SAVE_TIMEOUT_MS} ms of ${step}.`, {
        cause: error,
      });
    });
}

/**
 * The e2e host's mail drop's messages to an address that were dropped at or
 * after an instant.
 *
 * @param email - The address.
 * @param since - The instant, in milliseconds since the epoch.
 * @returns The messages.
 */
export async function droppedTo(email: string, since: number): Promise<readonly TmDroppedMail[]> {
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

/** A column of a role's permissions grid, by its key. */
export type PermissionColumn = 'resource' | 'action' | 'filter' | 'notes';

/**
 * A permissions row's cell in a column, found through the column's header.
 * The status column before Resource is drawn only while some row is marked,
 * so a column's place moves as the first mark comes and the last one goes:
 * look the cell up again after either.
 *
 * @param row - The row, a `[role="row"]` of the permissions grid.
 * @param key - The column's key.
 * @returns The cell's locator.
 */
export async function permissionCell(row: Locator, key: PermissionColumn): Promise<Locator> {
  const header = row
    .locator('xpath=ancestor::tm-grid[1]')
    .locator(`[role="columnheader"][data-key="${key}"]`);
  const column = await header.getAttribute('data-col');
  return row.locator(`[role="gridcell"][data-col="${column ?? ''}"]`);
}
