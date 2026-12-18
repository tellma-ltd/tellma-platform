// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type BrowserContext, type Locator, type Page } from '@playwright/test';
import { signInAs, tmPolledBootFacts, warmUp } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect } from './acme';

// The details page flows' shared parts: the page's texts in both languages
// beyond the suite's own, its parts, the calls that find a record's id
// through the tenant's API as the app calls it, the records each flow edits
// so no two parallel runs edit one, the record of the details reads the app
// sends and aborts, and the wait for a customer page's sales card's first run.

// --- Texts ---

/** The details page's texts a flow matches, in a project's language. */
export interface DetailsText {
  /** The toolbar's New. */
  readonly create: string;
  /** The toolbar's Refresh, an icon button named by its label. */
  readonly refresh: string;
  /** The Actions menu's trigger. */
  readonly actions: string;
  /** The Actions menu's Delete. */
  readonly delete: string;
  /** The delete confirmation's title. */
  readonly deleteTitle: string;
  /** The heading of a failed Save's error summary with one problem. */
  readonly fixOne: string;
  /** The summary's items' state once fixed. */
  readonly fixed: string;
  /** The restored draft's notice when its save may have finished. */
  readonly savingNotice: string;
  /** The end of the restored draft's notice when a changed save contract reconciled it. */
  readonly updatedNotice: string;
  /** What the live region says on a child-row deep link to line `id`, in the page's digits. */
  readonly showingLine: (id: number | string) => string;
  /** The leave guard's title. */
  readonly leaveTitle: string;
  /** The leave guard's button that stays on the page. */
  readonly stay: string;
  /** The step-up dialog's title; an Arabic imperative takes either gender's form. */
  readonly stepUpTitle: string | RegExp;
  /** The step-up dialog's Continue. */
  readonly stepUpContinue: string;
  /** The invoice layout's Lines tab. */
  readonly lines: string;
  /** The invoice layout's Attachments tab. */
  readonly attachments: string;
  /** The invoice layout's aside heading. */
  readonly related: string;
  /** The promoted Close action on an invoice's toolbar. */
  readonly close: string;
}

/** The details page's texts in each language, as the app's string packs word them. */
export const DETAILS_TEXT: Readonly<Record<AcmeLanguage, DetailsText>> = {
  en: {
    create: 'New',
    refresh: 'Refresh',
    actions: 'Actions',
    delete: 'Delete',
    deleteTitle: 'Delete this record?',
    fixOne: 'Fix 1 problem to save',
    fixed: 'Fixed',
    savingNotice: 'Your last save may have finished. Check the record before saving again.',
    updatedNotice: 'Your changes were restored; check them before saving.',
    showingLine: (id) => `Showing line ${id}`,
    leaveTitle: 'Leave without saving?',
    stay: 'Stay',
    stepUpTitle: "Confirm it's you",
    stepUpContinue: 'Continue',
    lines: 'Lines',
    attachments: 'Attachments',
    related: 'Related documents',
    close: 'Close',
  },
  ar: {
    create: 'جديد',
    refresh: 'تحديث',
    actions: 'الإجراءات',
    delete: 'حذف',
    deleteTitle: 'حذف هذا السجل؟',
    fixOne: 'أصلح مشكلة واحدة للحفظ',
    fixed: 'تم الإصلاح',
    savingNotice: 'ربما اكتمل حفظك الأخير. تحقّق من السجل قبل الحفظ مرة أخرى.',
    updatedNotice: 'استُعيدت تغييراتك؛ راجعها قبل الحفظ.',
    showingLine: (id) => `عرض السطر ${id}`,
    leaveTitle: 'المغادرة دون حفظ؟',
    stay: 'البقاء',
    stepUpTitle: /^(?:أكّد|أكّدي) هويتك$/,
    stepUpContinue: 'متابعة',
    lines: 'البنود',
    attachments: 'المرفقات',
    related: 'مستندات ذات صلة',
    close: 'إغلاق',
  },
};

// --- Records ---

/** The customers a project's flows edit, by flow, so no two parallel runs edit one customer. */
export interface DetailsCustomers {
  /** The reload-during-save flow's. */
  readonly reloadSave: string;
  /** The changed-contract flow's. */
  readonly contract: string;
  /** The Back-during-save flow's. */
  readonly backSave: string;
  /** The keyboard flow's, which has a contact, as every third customer from C-001 does. */
  readonly keyboard: string;
  /** The picture flow's. */
  readonly picture: string;
  /** The geometry flow's, which never saves. */
  readonly geometry: string;
  /** The sign-out flows', which the session tester saves one at a time. */
  readonly signOut: string;
}

/** The customers each project's flows edit; C-011 to C-016 are the save and draft flows', and C-024 is inactive. */
export const DETAILS_CUSTOMERS: Readonly<Record<AcmeLanguage, DetailsCustomers>> = {
  en: {
    reloadSave: 'C-017',
    contract: 'C-019',
    backSave: 'C-021',
    keyboard: 'C-025',
    picture: 'C-027',
    geometry: 'C-029',
    signOut: 'C-031',
  },
  ar: {
    reloadSave: 'C-018',
    contract: 'C-020',
    backSave: 'C-022',
    keyboard: 'C-034',
    picture: 'C-028',
    geometry: 'C-030',
    signOut: 'C-032',
  },
};

/** The open invoice each project's attachments flow adds a file to, by serial number; 1 to 6 are closed. */
export const DETAILS_INVOICES: Readonly<Record<AcmeLanguage, number>> = { en: 7, ar: 8 };

// --- Parts ---

/** The details page's parts, by the frame's classes. */
export const DETAILS = {
  /** The title. */
  title: 'h1.tm-details__title',
  /** Edit, in view mode. */
  edit: '.tm-details__edit',
  /** Save, in edit and create mode. */
  save: '.tm-details__save',
  /** Cancel, in edit and create mode. */
  cancel: '.tm-details__cancel',
  /** Refresh, in view mode. */
  refresh: '.tm-details__refresh',
  /** The pager's Next. */
  next: '.tm-details__pager .tm-pager__next',
  /** The pager's Previous. */
  previous: '.tm-details__pager .tm-pager__previous',
  /** The pager's "52 / 293". */
  fraction: '.tm-details__pager .tm-pager__fraction',
  /** The toolbar's trailing group: Refresh and the pager. */
  trailing: '.tm-details__group:last-child',
  /** The progress bar, while it shows. */
  bar: '.tm-details__bar[role="progressbar"]',
  /** The band, which is busy while a read is loud. */
  band: 'section.tm-details__band',
  /** The aside column, or card below lg. */
  aside: 'aside.tm-details__aside',
  /** The page's one polite region. */
  live: '.tm-details__live',
  /** The status strip's notice. */
  notice: 'tm-details-notice',
} as const;

/**
 * A field of the layout, by its path's member name as the page marks it.
 *
 * @param page - The page.
 * @param path - The member, such as `Code` or `CurrencyId`.
 * @returns Its locator.
 */
export function field(page: Page, path: string): Locator {
  return page.locator(`[data-tm-field="${path}"]`);
}

/**
 * Writes a text's Arabic-Indic digits as Latin ones, so a number the page
 * writes in either language reads the same.
 *
 * @param text - The text.
 * @returns The text with Latin digits.
 */
export function latinDigits(text: string): string {
  return text.replace(/[٠-٩]/gu, (digit) => String(digit.charCodeAt(0) - 0x660));
}

/**
 * Writes a number in Arabic-Indic digits, as the Arabic page writes it.
 *
 * @param value - The number.
 * @returns Its digits.
 */
export function arabicDigits(value: number): string {
  return String(value).replace(/\d/gu, (digit) => String.fromCharCode(0x660 + Number(digit)));
}

/**
 * The pager's status in Latin digits, such as "52 / 293".
 *
 * @param page - The page.
 * @returns The status.
 */
export async function pagerStatus(page: Page): Promise<string> {
  return latinDigits((await page.locator(DETAILS.fraction).textContent()) ?? '');
}

/**
 * The record's position the pager shows, the "52" of "52 / 293".
 *
 * @param page - The page.
 * @returns The position.
 */
export async function pagerPosition(page: Page): Promise<number> {
  return Number(/^(\d+)/u.exec(await pagerStatus(page))?.[1]);
}

/**
 * Waits until the page shows a record at rest: the title named, no bar and
 * no busy band.
 *
 * @param page - The page.
 */
export async function landed(page: Page): Promise<void> {
  // The title first, so a page still booting fails here rather than passing the checks below vacuously.
  await expect(page.locator(DETAILS.title)).toBeVisible();
  await expect(page.locator(`${DETAILS.title} tm-skeleton`)).toHaveCount(0);
  await expect(page.locator(DETAILS.band)).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.locator(DETAILS.bar)).toHaveCount(0);
}

/**
 * Enters edit mode from view mode and waits for Save.
 *
 * @param page - The page, in view mode.
 */
export async function enterEdit(page: Page): Promise<void> {
  await page.locator(DETAILS.edit).click();
  await expect(page.locator(DETAILS.save)).toBeVisible();
}

// --- The customer page's sales card ---

/** The sales card's content: its report host, or the placeholder that stands in while the host's code loads. */
const SALES_CARD = 'main tm-report-host, main .acme-customer-details__sales';

/**
 * The sales card's host once its first run has settled: showing a result
 * with the time it was computed, failed, or waiting for an argument, as a
 * new customer's card does.
 */
const SALES_CARD_SETTLED =
  'main tm-report-host:is([data-status="error"], [data-status="waiting"]), ' +
  'main tm-report-host[data-status="ready"]:has(.tm-report-host__updated > time)';

/**
 * Waits until a customer's details page has rendered its layout and, when
 * the user may read the invoice lines its sales card sums, the card's first
 * run has landed, so a flow that then records the page's requests never
 * takes that run for one a later step set off. A user who may not read them
 * sees no card, and nothing more is waited for.
 *
 * @param page - The page, on a customer's details page.
 * @returns Whether the card shows.
 */
export async function salesCardSettled(page: Page): Promise<boolean> {
  // The layout renders its cards together, the audit card last: the sales card is among them
  // when the user may see it.
  await expect(page.locator('main tm-details-audit')).toBeAttached({ timeout: 15_000 });
  if ((await page.locator(SALES_CARD).count()) === 0) {
    return false;
  }
  // The card's code and its run come in turn on a first visit: on a busy machine, a while.
  await expect(page.locator(SALES_CARD_SETTLED)).toHaveCount(1, { timeout: 15_000 });
  return true;
}

// --- The tenant's API ---

/**
 * Signs in and opens a tenant, tenant 1 unless another is given, capturing
 * the `Tellma-Client` header the app sends, which a direct call to the API
 * needs, then warms the app up, so
 * the details page's lazy chunks come from the service worker's cache: a
 * cold load's chunk fetches can abort and leave the page loading. In
 * Firefox and WebKit the app boots cold and the page waits for it to run:
 * a flow that opens the tenant there calls `blockServiceWorkerOffChromium()`,
 * so no worker registers beneath it. The page opens
 * the tenant once: a second navigation that starts while the worker installs
 * gives a document the worker never claims.
 *
 * @param page - A fresh page.
 * @param user - The principal.
 * @param tenant - The tenant to open, one of the principal's; tenant 1 when omitted.
 * @returns The header's value.
 */
export async function openTenant(page: Page, user: string, tenant = 1): Promise<string> {
  await signInAs(page, user);
  const call = page.waitForRequest((request) => request.url().includes(`/${tenant}/api/web/`));
  // A failed open reports its own error; the wait's later rejection is then no one's.
  call.catch(() => undefined);
  if (page.context().browser()?.browserType().name() === 'chromium') {
    // The warm-up's own navigation is the one that sends the header.
    await warmUp(page, `/${tenant}`);
  } else {
    // Firefox and WebKit boot the app cold, their worker blocked by the flow's
    // blockServiceWorkerOffChromium(): Playwright neither reports nor routes a worker's requests
    // in those engines, so the flow's routes and request records see only the page's own.
    await page.goto(`/${tenant}`);
    await expect.poll(async () => (await tmPolledBootFacts(page)).state).toBe('run');
  }
  return (await call).headers()['tellma-client']!;
}

/**
 * Reads the first row of an entity's query through the tenant's API, as the app calls it.
 *
 * @param page - A page of the app, signed in.
 * @param client - The `Tellma-Client` header the app sends.
 * @param segment - The entity's segment, such as `customers`.
 * @param select - The columns, such as `Id,ImageId`.
 * @param filter - The row's filter.
 * @returns The row's cells, in the select's order.
 */
export async function firstRow(
  page: Page,
  client: string,
  segment: string,
  select: string,
  filter: string,
): Promise<readonly unknown[]> {
  return page.evaluate(
    async ({ client, segment, select, filter }) => {
      const response = await fetch(`/1/api/web/${segment}/query`, {
        method: 'POST',
        headers: { 'Tellma-Client': client, 'Content-Type': 'application/json' },
        body: JSON.stringify({ select, filters: [filter], take: 1, includeInactive: true }),
      });
      const text = await response.text();
      const page = JSON.parse(text) as { rows?: { rows: unknown[][] } };
      const row = page.rows?.rows[0];
      if (row === undefined) {
        throw new Error(`The ${segment} query answered ${response.status}: ${text.slice(0, 600)}`);
      }
      return row;
    },
    { client, segment, select, filter },
  );
}

/**
 * A customer's id, by its code.
 *
 * @param page - A page of the app, signed in.
 * @param client - The `Tellma-Client` header the app sends.
 * @param code - The customer's code.
 * @returns The id.
 */
export async function customerId(page: Page, client: string, code: string): Promise<number> {
  return (await firstRow(page, client, 'customers', 'Id', `Code = '${code}'`))[0] as number;
}

/**
 * A sales invoice's id, by its serial number.
 *
 * @param page - A page of the app, signed in.
 * @param client - The `Tellma-Client` header the app sends.
 * @param serial - The invoice's serial number.
 * @returns The id.
 */
export async function invoiceId(page: Page, client: string, serial: number): Promise<number> {
  return (
    await firstRow(page, client, 'sales-invoices', 'Id', `SerialNumber = ${serial}`)
  )[0] as number;
}

/**
 * A value no earlier run left: the clock's milliseconds within a day.
 *
 * @param offset - Added, so two values in one flow differ.
 * @returns The value, with two decimals.
 */
export function freshAmount(offset = 0): number {
  return ((Date.now() + offset) % 86_400_000) / 100;
}

// --- Reads ---

/** A details read the app sent, as {@link recordDetailsReads} saw it. */
export interface DetailsRead {
  /** The record's id, from the read's body. */
  readonly id: unknown;
  /** Whether the app aborted it through its signal. */
  readonly aborted: boolean;
  /** Whether its answer arrived. */
  readonly answered: boolean;
}

/**
 * Records, in every document of the context, each details read of an
 * entity (`{segment}/get`) the app sends through `fetch`, the id it asks
 * for, whether the app aborted it through its signal and whether its answer
 * arrived: what the app itself did, whatever the network did after.
 *
 * @param context - The context.
 * @param segment - The entity's segment, such as `customers`.
 * @returns A promise that settles once the recording is installed.
 */
export async function recordDetailsReads(context: BrowserContext, segment: string): Promise<void> {
  await context.addInitScript((segment) => {
    const seen: { id: unknown; aborted: boolean; answered: boolean }[] = [];
    (window as { __acmeDetailsReads?: typeof seen }).__acmeDetailsReads = seen;
    const fetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const request = input instanceof Request ? input : null;
      const path = new URL(request?.url ?? String(input), location.href).pathname;
      if (!path.endsWith(`/${segment}/get`)) {
        return fetch(input, init);
      }
      // The body names the record: `{ id, include }`.
      let id: unknown = null;
      try {
        id =
          (JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as { id?: unknown }).id ??
          null;
      } catch {
        id = null;
      }
      const entry = { id, aborted: false, answered: false };
      seen.push(entry);
      (init?.signal ?? request?.signal)?.addEventListener('abort', () => (entry.aborted = true), {
        once: true,
      });
      const sent = fetch(input, init);
      sent.then(
        () => (entry.answered = true),
        () => undefined,
      );
      return sent;
    };
  }, segment);
}

/**
 * The details reads {@link recordDetailsReads} saw the page's current document send.
 *
 * @param page - The page.
 * @returns Each one, in the order the app sent them.
 */
export function detailsReads(page: Page): Promise<readonly DetailsRead[]> {
  return page.evaluate(
    () =>
      (window as { __acmeDetailsReads?: DetailsRead[] }).__acmeDetailsReads?.map((read) => ({
        ...read,
      })) ?? [],
  );
}

/**
 * Whether the tab's session storage holds a draft with a text.
 *
 * @param page - The page.
 * @param value - The text the draft holds.
 * @returns Whether it does.
 */
export function drafted(page: Page, value: string): Promise<boolean> {
  return page.evaluate(
    (value) =>
      Object.keys(sessionStorage).some(
        (key) => key.startsWith('tm.draft:') && (sessionStorage.getItem(key) ?? '').includes(value),
      ),
    value,
  );
}
