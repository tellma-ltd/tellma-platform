// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type BrowserContext, type Locator, type Page, type Request } from '@playwright/test';

import { type AcmeCast, type AcmeLanguage, expect } from './acme';
import { gridRows } from './entity';
import { openSessionMenu, SHELL_TEXT } from './shell';

// The support flows' shared facts (spec 0026 §8, §11, §12): the support
// dialog's and the credit-review page's texts in each project's language,
// the fake screen capture a flow installs before the app loads, the ways
// into the dialog (the session menu, and a server error's Report this
// problem on the credit-review page), and the telemetry relay's calls as a
// flow records them.

/** The support tools' texts the flows match, in a project's language. */
export interface SupportText {
  /** The credit-review page's Run review. */
  readonly run: string;
  /** The error dialog's Details disclosure, which holds Report this problem. */
  readonly details: string;
  /** The error dialog's Report this problem. */
  readonly reportThisProblem: string;
  /** The support dialog's message field. */
  readonly message: string;
  /** The screenshot slot's Take screenshot. */
  readonly take: string;
  /** The screenshot slot's Remove. */
  readonly remove: string;
  /** The diagnostic information's View. */
  readonly view: string;
  /** The dialog's Send. */
  readonly send: string;
  /** A failed send's Try again. */
  readonly retry: string;
  /** The dialog's Cancel. */
  readonly cancel: string;
  /** Sent's Close. */
  readonly close: string;
  /** The Diagnostics panel's Copy diagnostics. */
  readonly copy: string;
  /** The details page's summary card's title. */
  readonly summary: string;
  /** The word before a request's number in the administrators' notification, as in "(request 12)". */
  readonly request: string;
}

/** The support tools' texts in each language, as the app's string packs word them. */
export const SUPPORT_TEXT: Readonly<Record<AcmeLanguage, SupportText>> = {
  en: {
    run: 'Run review',
    details: 'Details',
    reportThisProblem: 'Report this problem',
    message: 'What happened?',
    take: 'Take screenshot',
    remove: 'Remove',
    view: 'View',
    send: 'Send',
    retry: 'Try again',
    cancel: 'Cancel',
    close: 'Close',
    copy: 'Copy diagnostics',
    summary: 'Diagnostic summary',
    request: 'request',
  },
  ar: {
    run: 'تشغيل المراجعة',
    details: 'التفاصيل',
    reportThisProblem: 'الإبلاغ عن هذه المشكلة',
    message: 'ماذا حدث؟',
    take: 'التقاط لقطة شاشة',
    remove: 'إزالة',
    view: 'عرض',
    send: 'إرسال',
    retry: 'إعادة المحاولة',
    cancel: 'إلغاء',
    close: 'إغلاق',
    copy: 'نسخ بيانات التشخيص',
    summary: 'ملخص التشخيص',
    request: 'البلاغ',
  },
};

/**
 * The sender of each project's support request and the tenant it is sent
 * in: a member of the Sales role who reads the project's language, in the
 * sandbox tenant (2), where the project's administrator is not the sender
 * and so is notified. The English project's is the sandbox tester, the one
 * member of the role who keeps English; the Arabic project's is its user.
 */
export const SUPPORT_SENDER: Readonly<Record<AcmeLanguage, keyof AcmeCast>> = {
  en: 'sandbox',
  ar: 'user',
};

/** The tenant the support requests are sent in. */
export const SUPPORT_TENANT = 2;

/** How long a flow waits for a first load: the first reads of a fresh database, and the first load of an entry point, are slow. */
const READ_TIMEOUT_MS = 15_000;

/** The relay's route. */
export const TELEMETRY_ROUTE = '/api/client-telemetry';

/**
 * Whether a request is a call of the telemetry relay.
 *
 * @param request - The request.
 * @returns True for the relay's POST.
 */
export function isTelemetry(request: Request): boolean {
  return new URL(request.url()).pathname === TELEMETRY_ROUTE && request.method() === 'POST';
}

/**
 * Whether a response answers the support dialog's submit.
 *
 * @param url - The response's URL.
 * @returns True for `support-requests/submit` under a tenant.
 */
export function isSubmit(url: string): boolean {
  return new URL(url).pathname.endsWith('/support-requests/submit');
}

/**
 * Whether a request uploads the support dialog's screenshot.
 *
 * @param url - The request's URL.
 * @returns True for the upload of a `support-screenshot` blob.
 */
export function isScreenshotUpload(url: string): boolean {
  return /\/blobs\/support-screenshot(?:[/?]|$)/.test(new URL(url).pathname);
}

/**
 * Replaces the browser's screen capture in every page of a context with a
 * fake one: a 1280 × 720 canvas whose stream changes each animation frame,
 * reported as the current tab, as Chromium's picker shares it. The real
 * capture needs a person to pick a surface, which the manual checklist
 * covers per release.
 *
 * @param context - The context, before its pages load the app.
 */
export async function fakeCapture(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const devices = navigator.mediaDevices as MediaDevices | undefined;
    if (devices === undefined) {
      return;
    }
    devices.getDisplayMedia = () => {
      // --- A canvas that changes every frame, so the player shows a second frame ---
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      const pen = canvas.getContext('2d')!;
      const stream = canvas.captureStream(30);
      let tick = 0;
      const paint = (): void => {
        pen.fillStyle = '#1f4e79';
        pen.fillRect(0, 0, canvas.width, canvas.height);
        pen.fillStyle = '#ffffff';
        pen.fillRect(40 + (tick++ % 400), 40, 320, 180);
        if (stream.active) {
          requestAnimationFrame(paint);
        }
      };
      paint();
      // --- The current tab, as the picker reports it ---
      const [track] = stream.getVideoTracks();
      const settings = track!.getSettings.bind(track);
      track!.getSettings = () => ({ ...settings(), displaySurface: 'browser' });
      return Promise.resolve(stream);
    };
  });
}

/**
 * The support dialog.
 *
 * @param page - The page.
 * @param lang - The language the user reads.
 * @returns Its locator.
 */
export function supportDialog(page: Page, lang: AcmeLanguage): Locator {
  return page.getByRole('dialog', { name: SHELL_TEXT[lang].reportProblem });
}

/**
 * Waits until the support dialog has loaded its compose state: the message
 * field, which takes the focus.
 *
 * @param page - The page.
 * @param lang - The language the user reads.
 * @returns The dialog.
 */
export async function composeReady(page: Page, lang: AcmeLanguage): Promise<Locator> {
  const dialog = supportDialog(page, lang);
  // The support entry point's first load comes first.
  await expect(dialog.getByRole('textbox', { name: SUPPORT_TEXT[lang].message })).toBeFocused({
    timeout: READ_TIMEOUT_MS,
  });
  return dialog;
}

/**
 * Opens the support dialog from the session menu's Report a problem and
 * waits for its compose state.
 *
 * @param page - The page, on a tenant's page.
 * @param lang - The language the user reads.
 * @returns The dialog.
 */
export async function openSupport(page: Page, lang: AcmeLanguage): Promise<Locator> {
  const menu = await openSessionMenu(page, lang);
  await menu.getByRole('menuitem', { name: SHELL_TEXT[lang].reportProblem }).click();
  return composeReady(page, lang);
}

/**
 * Opens the About dialog from the session menu and selects its Diagnostics
 * tab, waiting for the panel through the first loads of the dialog's and the
 * panel's chunks.
 *
 * @param page - The page, on a tenant's page.
 * @param lang - The language the user reads.
 * @returns The About dialog, showing the Diagnostics panel.
 */
export async function openDiagnostics(page: Page, lang: AcmeLanguage): Promise<Locator> {
  const menu = await openSessionMenu(page, lang);
  await menu.getByRole('menuitem', { name: new RegExp(`^${SHELL_TEXT[lang].about}`) }).click();
  const about = page.getByRole('dialog', { name: SHELL_TEXT[lang].about });
  const tab = about.getByRole('tab', { name: SHELL_TEXT[lang].diagnostics });
  await expect(tab).toBeVisible({ timeout: READ_TIMEOUT_MS });
  await tab.click();
  await expect(about.locator('tm-diagnostics')).toBeVisible({ timeout: READ_TIMEOUT_MS });
  return about;
}

/**
 * Opens the credit-review page of a tenant and waits for Run review.
 *
 * @param page - The page.
 * @param lang - The language the user reads.
 * @param tenant - The tenant.
 * @returns Run review's button.
 */
export async function openCreditReview(
  page: Page,
  lang: AcmeLanguage,
  tenant: number,
): Promise<Locator> {
  await page.goto(`/${tenant}/credit-review`);
  await expect(
    page.getByRole('heading', { level: 1, name: SHELL_TEXT[lang].creditReview }),
  ).toBeVisible();
  const run = page.getByRole('button', { name: SUPPORT_TEXT[lang].run });
  await expect(run).toBeEnabled();
  return run;
}

/**
 * Opens the Customers page of tenant 1 and waits for its first rows.
 *
 * @param page - The page, signed in.
 */
export async function openCustomers(page: Page): Promise<void> {
  await page.goto('/1/customers');
  await expect(gridRows(page).first()).toBeVisible({ timeout: READ_TIMEOUT_MS });
}

/**
 * Waits for the credit-review page's count, which a run shows once its read
 * answers.
 *
 * @param page - The page, on the credit-review page, after a run.
 */
export async function expectReviewed(page: Page): Promise<void> {
  await expect(page.locator('.acme-credit-review__summary')).not.toBeEmpty({
    timeout: READ_TIMEOUT_MS,
  });
}

/**
 * Opens the Details disclosure of a server error's dialog, where its Report
 * this problem sits.
 *
 * @param page - The page, showing or about to show the error's dialog.
 * @param lang - The language the user reads.
 * @returns Report this problem's button.
 */
export async function reportFromError(page: Page, lang: AcmeLanguage): Promise<Locator> {
  const error = page.getByRole('alertdialog');
  await error.getByRole('button', { name: SUPPORT_TEXT[lang].details, exact: true }).click();
  const report = error.getByRole('button', { name: SUPPORT_TEXT[lang].reportThisProblem });
  await expect(report).toBeVisible();
  return report;
}

/**
 * Takes the fake screenshot in the support dialog and waits for its preview.
 *
 * @param dialog - The support dialog, composing.
 * @param lang - The language the user reads.
 * @returns The preview.
 */
export async function takeScreenshot(dialog: Locator, lang: AcmeLanguage): Promise<Locator> {
  await dialog.getByRole('button', { name: SUPPORT_TEXT[lang].take }).click();
  const preview = dialog.locator('img.tm-support-dialog__preview');
  await expect(preview).toBeVisible();
  await expect
    .poll(() => preview.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth))
    .toBe(1280);
  return preview;
}

/** What the support dialog's submit answered. */
export interface SupportReceipt {
  /** The request's number. */
  readonly id: number;
  /** Whether the tenant's administrators were notified. */
  readonly administratorsNotified: boolean;
}

/**
 * Sends the support dialog's request and waits for its receipt and the
 * dialog's Sent state.
 *
 * @param page - The page.
 * @param dialog - The support dialog, composing.
 * @param lang - The language the user reads.
 * @returns The receipt.
 */
export async function sendRequest(
  page: Page,
  dialog: Locator,
  lang: AcmeLanguage,
): Promise<SupportReceipt> {
  const answered = page.waitForResponse((response) => isSubmit(response.url()));
  await dialog.getByRole('button', { name: SUPPORT_TEXT[lang].send, exact: true }).click();
  const response = await answered;
  expect(response.status(), await response.text()).toBe(200);
  const receipt = (await response.json()) as SupportReceipt;
  await expect(
    dialog.getByRole('button', { name: SUPPORT_TEXT[lang].close, exact: true }).last(),
  ).toBeFocused();
  return receipt;
}

/**
 * A text no other flow sends, for a message the flow looks for again.
 *
 * @param what - What the flow sends it for.
 * @returns The text.
 */
export function uniqueMessage(what: string): string {
  return `${what} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
