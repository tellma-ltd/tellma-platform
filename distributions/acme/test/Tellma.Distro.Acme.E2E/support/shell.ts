// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  type APIResponse,
  type BrowserContext,
  type Locator,
  type Page,
  type Route,
  expect,
} from '@playwright/test';
import { tmFetchRoute } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, type AcmeTestOutcome, leaveHeldWrites, quietDepartures } from './acme';

// The tenant shell's facts the shell flows share: its texts in each
// project's language, its parts by their classes, the calls a flow sends to
// set the pin keeper's state through the page's own session, and the frame
// probe that tells which painted frame first showed an overlay.

/** The shell's texts the flows match, in a project's language. */
export interface ShellText {
  /** The session button's name: the user, then the tenant. */
  readonly account: RegExp;
  /** The session menu's name. */
  readonly menu: string;
  /** The session menu's My settings row. */
  readonly mySettings: string;
  /** The session menu's language row, which opens the language submenu. */
  readonly language: string;
  /** The session menu's About row, and the About dialog's title. */
  readonly about: string;
  /** The About dialog's Diagnostics tab. */
  readonly diagnostics: string;
  /** The session menu's keyboard shortcuts row, and that dialog's title. */
  readonly shortcuts: string;
  /** The session menu's Report a problem row, and the support dialog's title. */
  readonly reportProblem: string;
  /** The session menu's Sign out row. */
  readonly signOut: string;
  /** The busy overlay's label while every tab of the user signs out. */
  readonly signingOut: string;
  /** The tenant picker's notice of a typed tenant the user cannot open. */
  readonly tenantNotFound: (id: number) => string;
  /** The Dismiss button of the tenant picker's notice. */
  readonly dismiss: string;
  /** The session menu's theme row, which opens the theme submenu. */
  readonly theme: string;
  /** The theme submenu's dark theme row. */
  readonly dark: string;
  /** The About dialog's Reload. */
  readonly reload: string;
  /** The About dialog's Reload anyway. */
  readonly reloadAnyway: string;
  /** The pinned bar's landmark. */
  readonly pinnedBar: string;
  /** The pinned bar's More chip. */
  readonly more: string;
  /** The pin control's name on a page with no pin. */
  readonly pinThisPage: string;
  /** The pin control's name on a pinned page. */
  readonly editPin: string;
  /** The Manage pins button's name, and the dialog's title. */
  readonly managePins: string;
  /** The launcher's Manage pins command. */
  readonly managePinsCommand: string;
  /** The pin popover's title after a pin. */
  readonly pinned: string;
  /** The pin popover's Name field. */
  readonly name: string;
  /** The pin popover's Folder field. */
  readonly folder: string;
  /** The Folder field's New folder option. */
  readonly newFolder: string;
  /** The pin popover's Folder name field. */
  readonly folderName: string;
  /** The pin popover's Done. */
  readonly done: string;
  /** A revoked pin's message. */
  readonly noAccess: string;
  /** A revoked pin's Unpin. */
  readonly unpin: string;
  /** The Manage pins dialog's Save. */
  readonly save: string;
  /** The launcher's pinned band. */
  readonly launcherPinned: string;
  /** The Sales section's heading. */
  readonly sales: string;
  /** The Financials section's heading. */
  readonly financials: string;
  /** The credit-review page's title. */
  readonly creditReview: string;
  /** A word of the credit-review page's synonyms in the project's language, which no other page's label or title starts. */
  readonly creditSynonym: string;
  /** The sales invoices' plural label, the invoice bucket's heading. */
  readonly salesInvoices: string;
  /** The sandbox marker's name. */
  readonly sandbox: string;
  /** The installed mode's Back. */
  readonly back: string;
  /** The installed mode's Forward. */
  readonly forward: string;
  /** The word in the project's language for a customer, one of Customers' synonyms. */
  readonly clients: string;
  /**
   * The tenant picker's Connect link's name for a tenant.
   *
   * @param name - The tenant's name.
   * @returns The link's name.
   */
  readonly connectTo: (name: string) => string;
}

/** The shell's texts in each language, as the app's string packs word them. */
export const SHELL_TEXT: Readonly<Record<AcmeLanguage, ShellText>> = {
  en: {
    account: /^Account: .+, .+$/,
    menu: 'Account',
    mySettings: 'My settings',
    language: 'Language',
    about: 'About',
    diagnostics: 'Diagnostics',
    shortcuts: 'Keyboard shortcuts',
    reportProblem: 'Report a problem',
    signOut: 'Sign out',
    signingOut: 'Signing out…',
    tenantNotFound: (id) => `You can no longer open tenant ${id}.`,
    dismiss: 'Dismiss',
    theme: 'Theme',
    dark: 'Dark',
    reload: 'Reload',
    reloadAnyway: 'Reload anyway',
    pinnedBar: 'Pinned pages',
    more: 'More',
    pinThisPage: 'Pin this page',
    editPin: 'Edit pin',
    managePins: 'Manage pins',
    managePinsCommand: 'Manage pins…',
    pinned: 'Pinned',
    name: 'Name',
    folder: 'Folder',
    newFolder: 'New folder…',
    folderName: 'Folder name',
    done: 'Done',
    noAccess: 'You no longer have access to this page.',
    unpin: 'Unpin',
    save: 'Save',
    launcherPinned: 'Pinned',
    sales: 'Sales',
    financials: 'Financials',
    creditReview: 'Credit review',
    creditSynonym: 'limits',
    salesInvoices: 'Sales invoices',
    sandbox: 'Sandbox',
    back: 'Back',
    forward: 'Forward',
    clients: 'clients',
    connectTo: (name) => `Connect to ${name}`,
  },
  ar: {
    account: /^الحساب: .+، .+$/,
    menu: 'الحساب',
    mySettings: 'إعداداتي',
    language: 'اللغة',
    about: 'حول',
    diagnostics: 'التشخيص',
    shortcuts: 'اختصارات لوحة المفاتيح',
    reportProblem: 'الإبلاغ عن مشكلة',
    signOut: 'تسجيل الخروج',
    signingOut: 'جارٍ تسجيل الخروج…',
    tenantNotFound: (id) => `لم يعد بإمكانك فتح الشركة ${id}.`,
    dismiss: 'إغلاق',
    theme: 'المظهر',
    dark: 'داكن',
    reload: 'إعادة التحميل',
    reloadAnyway: 'إعادة التحميل على أي حال',
    pinnedBar: 'الصفحات المثبّتة',
    more: 'المزيد',
    pinThisPage: 'تثبيت هذه الصفحة',
    editPin: 'تعديل التثبيت',
    managePins: 'إدارة الصفحات المثبّتة',
    managePinsCommand: 'إدارة الصفحات المثبّتة…',
    pinned: 'تم التثبيت',
    name: 'الاسم',
    folder: 'المجلد',
    newFolder: 'مجلد جديد…',
    folderName: 'اسم المجلد',
    done: 'تم',
    noAccess: 'لم يعد لديك وصول إلى هذه الصفحة.',
    unpin: 'إلغاء التثبيت',
    save: 'حفظ',
    launcherPinned: 'المثبّتة',
    sales: 'المبيعات',
    financials: 'المالية',
    creditReview: 'مراجعة الائتمان',
    creditSynonym: 'حدود',
    salesInvoices: 'فواتير المبيعات',
    sandbox: 'بيئة تجريبية',
    back: 'رجوع',
    forward: 'تقدّم',
    clients: 'زبائن',
    connectTo: (name) => `دخول إلى ${name}`,
  },
};

// --- The shell's parts ---

/**
 * The session button.
 *
 * @param page - The page.
 * @param lang - The project's language.
 * @returns Its locator.
 */
export function sessionButton(page: Page, lang: AcmeLanguage): Locator {
  return page.getByRole('button', { name: SHELL_TEXT[lang].account });
}

/** What the page saw of a press on the session button, for the report of a menu that did not show. */
interface AcmePressRecord {
  /** When the record began, on the page's clock. */
  readonly from: number;
  /** Each half of the press and its click: when, what took it, and whether the overlays' chunk had landed. */
  readonly events: string[];
  /** When the menu's panel joined the page, or `null` while it has not. */
  panelAt: number | null;
  /** Ends the recording. */
  readonly stop: () => void;
}

/** The window with the record of the last press on the session button. */
interface AcmePressWindow extends Window {
  /** The record, there from the first press on. */
  __acmeSessionPress?: AcmePressRecord;
}

/**
 * Records, in the page, what takes the next press on the session button and
 * when the menu's panel shows. The button's avatar arrives with the
 * overlays' chunk, so its presence says whether the chunk had landed.
 *
 * @param page - The page.
 */
async function recordSessionPress(page: Page): Promise<void> {
  await page.evaluate(() => {
    const host = window as AcmePressWindow;
    host.__acmeSessionPress?.stop();
    const listening = new AbortController();
    const observer = new MutationObserver(() => {
      if (record.panelAt === null && document.querySelector('.tm-session-menu') !== null) {
        record.panelAt = performance.now() - record.from;
      }
    });
    const record: AcmePressRecord = {
      from: performance.now(),
      events: [],
      panelAt: null,
      stop: () => {
        listening.abort();
        observer.disconnect();
      },
    };
    host.__acmeSessionPress = record;
    for (const type of ['pointerdown', 'pointerup', 'click']) {
      document.addEventListener(
        type,
        (event) => {
          const target = event.target instanceof Element ? event.target : null;
          const landed = document.querySelector('.tm-app-bar__session tm-session-avatar') !== null;
          record.events.push(
            `${type} at ${Math.round(performance.now() - record.from)} ms on <${target?.localName} class="${target?.getAttribute('class')}">, the chunk ${landed ? 'in' : 'not in'}`,
          );
        },
        { capture: true, signal: listening.signal },
      );
    }
    observer.observe(document.body, { childList: true, subtree: true });
  });
}

/**
 * What the page says of the recorded press, once the menu did not show.
 *
 * @param page - The page.
 * @returns The report's lines.
 */
async function sessionPressReport(page: Page): Promise<string> {
  return page.evaluate(() => {
    const record = (window as AcmePressWindow).__acmeSessionPress;
    if (record === undefined) {
      return 'The page is not the one that was pressed: it loaded again.';
    }
    const button = document.querySelector('.tm-app-bar__session');
    const list = document.querySelector('.tm-session-menu [role="menu"]');
    return [
      `The press, read after ${Math.round(performance.now() - record.from)} ms:`,
      ...(record.events.length > 0 ? record.events : ['no part of it reached the page']),
      `the panel ${record.panelAt === null ? 'never joined the page' : `joined the page at ${Math.round(record.panelAt)} ms`}; now ${list === null ? 'there is no menu' : `the menu is named "${list.getAttribute('aria-label')}"`}`,
      `the button says expanded ${button?.getAttribute('aria-expanded')}, the chunk ${button?.querySelector('tm-session-avatar') ? 'in' : 'not in'}; focus on <${document.activeElement?.localName}>`,
    ].join('\n  ');
  });
}

/**
 * Opens the session menu from the session button, with one press. When the
 * menu does not show, the failure says what took the press, whether the
 * overlays' chunk had landed, and whether the menu came late.
 *
 * @param page - The page.
 * @param lang - The project's language.
 * @returns The open menu.
 */
export async function openSessionMenu(page: Page, lang: AcmeLanguage): Promise<Locator> {
  const button = sessionButton(page, lang);
  await button.waitFor();
  await recordSessionPress(page);
  await button.click();
  const menu = page.getByRole('menu', { name: SHELL_TEXT[lang].menu });
  try {
    await expect(menu).toBeVisible();
  } catch (error) {
    if (error instanceof Error) {
      // A page that stands still never answers, and the failure must not wait for it.
      const silence = 'The page did not answer.';
      const report = await Promise.race([
        sessionPressReport(page).catch(() => silence),
        new Promise<string>((resolve) => setTimeout(resolve, 3_000, silence)),
      ]);
      error.message += `\n\n${report}`;
    }
    throw error;
  }
  await page.evaluate(() => (window as AcmePressWindow).__acmeSessionPress?.stop());
  return menu;
}

/**
 * Opens the About dialog from the session menu.
 *
 * @param page - The page.
 * @param lang - The project's language.
 * @returns The open dialog.
 */
export async function openAbout(page: Page, lang: AcmeLanguage): Promise<Locator> {
  const menu = await openSessionMenu(page, lang);
  await menu.getByRole('menuitem', { name: new RegExp(`^${SHELL_TEXT[lang].about}`) }).click();
  const about = page.getByRole('dialog', { name: SHELL_TEXT[lang].about });
  await expect(about.locator('tm-about-dialog dl')).toBeVisible();
  return about;
}

/**
 * The app bar's search field, the launcher's combobox from `lg` up.
 *
 * @param page - The page.
 * @returns Its locator.
 */
export function launcherField(page: Page): Locator {
  return page.locator('tm-app-bar .tm-app-bar__field input');
}

/**
 * The launcher's active option.
 *
 * @param page - The page.
 * @returns Its locator.
 */
export function activeOption(page: Page): Locator {
  return page.getByRole('listbox').locator('[role="option"][aria-selected="true"]');
}

/**
 * The pinned bar.
 *
 * @param page - The page.
 * @returns Its locator.
 */
export function pinnedBar(page: Page): Locator {
  return page.locator('nav.tm-pinned-bar');
}

/**
 * The pinned bar's shown chips, More included, in the bar's order; the
 * measuring row's copies are not among them.
 *
 * @param page - The page.
 * @returns Their locator.
 */
export function pinChips(page: Page): Locator {
  return pinnedBar(page).locator('.tm-pinned-bar__list .tm-pinned-bar__chip');
}

// --- The pin keeper's state, set through the page's own session ---

/** A pin as `nav.pinned` stores it. */
export interface StoredPin {
  /** The pin's id: 8 lower-case base32 characters. */
  readonly id: string;
  /** The tenant-relative URL, without a leading slash. */
  readonly url: string;
  /** The page's title when it was pinned. */
  readonly title: string;
  /** The user's own name for the pin. */
  readonly label?: string;
}

/** A folder of pins as `nav.pinned` stores it. */
export interface StoredPinFolder {
  /** The folder's id. */
  readonly id: string;
  /** The folder's name. */
  readonly folder: string;
  /** Its pins, in order. */
  readonly items: readonly StoredPin[];
}

/** The client name and version the flows' own calls carry, as the web surface's forgery control asks. */
const CLIENT_HEADER = 'web/e2e';

/**
 * Posts one call of the web surface in a tenant as the context's signed-in
 * user, through the context's cookies.
 *
 * @param page - A page of the signed-in context, or the context itself.
 * @param route - The route under the tenant's `api/web/`.
 * @param body - The call's body.
 * @param tenant - The tenant's id; 1 by default.
 * @returns The response.
 */
async function post(
  page: Page | BrowserContext,
  route: string,
  body: unknown,
  tenant = 1,
): Promise<APIResponse> {
  const response = await page.request.post(`/${tenant}/api/web/${route}`, {
    headers: {
      'Content-Type': 'application/json',
      'Tellma-Client': CLIENT_HEADER,
    },
    data: JSON.stringify(body),
  });
  expect(response.ok(), `${route} is accepted: ${response.status()} ${await response.text()}`).toBe(
    true,
  );
  return response;
}

/**
 * Deletes a preference the user has stored in tenant 1, so a flow whose
 * page depends on its default starts from it, whatever an earlier flow left
 * with the user.
 *
 * @param page - A page of the signed-in context.
 * @param key - The preference's key.
 */
export async function clearStoredPreference(page: Page, key: string): Promise<void> {
  await post(page, 'users/me/preferences/delete', { keys: [key] });
}

/**
 * Clears the user's two pin preferences in tenant 1, so the pinned bar is
 * empty and shown, as a user who never pinned finds it.
 *
 * @param page - A page of the signed-in context.
 */
export async function resetPins(page: Page): Promise<void> {
  await post(page, 'users/me/preferences/delete', { keys: PIN_KEYS });
}

/** The user's two pin preferences: the pins, and whether the pinned bar shows. */
const PIN_KEYS: readonly string[] = ['nav.pinned', 'nav.pinnedBarVisible'];

/**
 * Stores the user's pins in tenant 1.
 *
 * @param page - A page of the signed-in context.
 * @param items - The top-level items, in the bar's order.
 */
export async function storePins(
  page: Page,
  items: readonly (StoredPin | StoredPinFolder)[],
): Promise<void> {
  await post(page, 'users/me/preferences/set', {
    items: [{ key: 'nav.pinned', value: JSON.stringify({ v: 1, items }) }],
  });
}

/**
 * Stores whether the user's pinned bar shows in tenant 1.
 *
 * @param page - A page of the signed-in context.
 * @param visible - Whether it shows.
 */
export async function storePinnedBarVisible(page: Page, visible: boolean): Promise<void> {
  await post(page, 'users/me/preferences/set', {
    items: [{ key: 'nav.pinnedBarVisible', value: JSON.stringify(visible) }],
  });
}

/**
 * Stores the user's language in a tenant.
 *
 * @param page - A page of the signed-in context.
 * @param lang - The language.
 * @param tenant - The tenant's id; 1 by default.
 */
export async function storeLanguage(page: Page, lang: AcmeLanguage, tenant = 1): Promise<void> {
  await post(page, 'users/me/locale', { language: lang }, tenant);
}

/**
 * Reads the user's stored language in tenant 1 from the user's own
 * envelope, through the context's own requests, which no route of the
 * context's pages holds.
 *
 * @param context - The signed-in context.
 * @returns The language, or `null` when the user keeps the tenant's default.
 */
export async function storedLanguage(context: BrowserContext): Promise<string | null> {
  const response = await post(context, 'users/me', {});
  // The envelope leaves out a member with no value.
  const envelope = (await response.json()) as { user: { preferredLanguage?: string } };
  return envelope.user.preferredLanguage ?? null;
}

/** How long the restored language must hold before a flow that restored it ends. */
const RESTORE_SETTLE_MS = 1_000;

/**
 * Puts the user's stored language in tenant 1 back as a flow found it, with
 * the write a language switch makes, sent through the context's own
 * requests, which no route of the context's pages holds; waits until it
 * reads back so, and checks that it still does a second later. A flow that
 * switches a shared principal's language ends with it, after its pages are
 * gone, so a write of theirs that got out cannot outlive the flow. A write
 * of the language already stored writes nothing.
 *
 * A write of a departed page that lands after the restore's own, before
 * the restore reads back or within the second after, fails the flow, once
 * the language has been put back again: the flows after it start from the
 * language this one found.
 *
 * @param context - The signed-in context.
 * @param language - The language {@link storedLanguage} read before the flow, `null` for the tenant's default.
 */
export async function restoreLanguage(
  context: BrowserContext,
  language: string | null,
): Promise<void> {
  const write = (): Promise<unknown> =>
    post(context, 'users/me/locale', language === null ? { reset: ['Language'] } : { language });
  const read = (): Promise<string | null> => storedLanguage(context);

  // --- The restore, read back, and read again a second later ---
  await write();
  let late: string | null | undefined;
  try {
    await expect.poll(read, { message: 'the stored language, restored' }).toBe(language);
    await new Promise((resolve) => setTimeout(resolve, RESTORE_SETTLE_MS));
    const settled = await read();
    late = settled === language ? undefined : settled;
  } catch (error) {
    // The read-back never matched: a late write landed between the restore's write and its read.
    // A read that matches only now is no such write, and the read-back's own failure stands.
    late = await read();
    if (late === language) {
      throw error;
    }
  }

  // --- A late write of the flow's pages: put back again, then fail the flow that let it out ---
  if (late !== undefined) {
    await write();
    await expect.poll(read, { message: 'the stored language, restored again' }).toBe(language);
  }
  expect(
    late,
    "the stored language a write of this flow's pages left after the restore, now put back",
  ).toBeUndefined();
}

/**
 * Serves the context's pages a set of pins in a tenant in every sync's
 * answer, as though the user had stored them, without writing the user's
 * stored preferences, and holds every write of them unanswered: a flow that
 * signs in as a principal other flows share sees the pins. It first checks
 * that the signed-in user has no pins stored in the tenant, so a write an
 * earlier flow leaked fails the next flow that serves pins to that user.
 * Such a flow ends with {@link closeHeld}.
 *
 * @param page - A page of the context.
 * @param items - The top-level items, in the bar's order.
 * @param tenant - The tenant, 1 when omitted.
 */
export async function servePins(
  page: Page,
  items: readonly (StoredPin | StoredPinFolder)[],
  tenant = 1,
): Promise<void> {
  // --- The flow starts from no stored pins ---
  const response = await page.context().request.post(`/${tenant}/api/web/users/me`, {
    headers: {
      'Content-Type': 'application/json',
      'Tellma-Client': CLIENT_HEADER,
    },
    data: '{}',
  });
  expect(response.ok(), `the user is read: ${response.status()}`).toBe(true);
  const { preferences } = (await response.json()) as {
    readonly preferences?: Readonly<Record<string, string>>;
  };
  expect(
    Object.keys(preferences ?? {}).filter((key) => PIN_KEYS.includes(key)),
    'the user holds no stored pins; a pin here was left by an earlier flow',
  ).toEqual([]);

  // --- Every sync's answer carries the pins, and the writes are held ---
  const value = JSON.stringify({ v: 1, items });
  await page.context().route(
    (url) => url.pathname === `/${tenant}/api/web/client/sync`,
    async (route) => {
      const response = await tmFetchRoute(route);
      const body = (await response.json()) as {
        me?: { preferences: Readonly<Record<string, string>> };
      };
      const json =
        body.me === undefined
          ? body
          : {
              ...body,
              me: {
                ...body.me,
                preferences: { ...body.me.preferences, 'nav.pinned': value },
              },
            };
      await route.fulfill({ response, json });
    },
  );
  await holdPreferenceWrites(page);
}

/**
 * Holds every write of the user's preferences the context's pages send, in
 * any tenant, unanswered, so a flow that pins or hides the bar changes the
 * device alone. Of the pages the app loads after this, none sends what it
 * still had queued as {@link closeHeld} leaves it.
 *
 * @param page - A page of the context.
 * @returns The held writes so far, which the flow may read.
 */
export async function holdPreferenceWrites(page: Page): Promise<readonly Route[]> {
  const context = page.context();
  const held = HELD_WRITES.get(context) ?? [];
  HELD_WRITES.set(context, held);
  await quietDepartures(context);
  await context.route(preferenceWrites, (route) => {
    held.push(route);
  });
  return held;
}

/**
 * The preference writes each context holds, unanswered, until its flow's
 * end aborts them: a request left paused when its page closes goes on to the
 * server.
 */
const HELD_WRITES = new WeakMap<BrowserContext, Route[]>();

/**
 * Matches the writes of the user's preferences, in every tenant: a hold on
 * one tenant alone lets a flow that works in another store what it changes.
 *
 * @param url - The request's URL.
 * @returns True for such a write.
 */
function preferenceWrites(url: URL): boolean {
  return /^\/\d+\/api\/web\/users\/me\/preferences\//.test(url.pathname);
}

/**
 * Ends a flow whose preference writes were held: leaves the page as
 * {@link leaveHeldWrites} does, a failed test's page read first, so that no
 * held write, nor any the app still had queued, reaches the server; then
 * deletes the user's two pin preferences in the tenant through the server,
 * checking that the delete's answer holds neither, then closes the page and
 * drops the routes still running, such as a sync's answer rewritten in
 * flight. A pin an earlier flow's write left with the user is undone by the
 * delete, and one that reaches the server after it is caught by
 * {@link servePins} at the start of the user's next flow that serves pins.
 *
 * @param page - The flow's page.
 * @param tenant - The tenant whose pins the flow served, 1 when omitted.
 * @param outcome - How the test has ended so far, the running test's when omitted.
 */
export async function closeHeld(page: Page, tenant = 1, outcome?: AcmeTestOutcome): Promise<void> {
  // --- No held write, nor any the app had queued, reaches the server ---
  const context = page.context();
  await leaveHeldWrites(page, preferenceWrites, HELD_WRITES.get(context) ?? [], outcome);

  // --- Nothing the flow pinned stays with the user ---
  const response = await context.request.post(`/${tenant}/api/web/users/me/preferences/delete`, {
    headers: {
      'Content-Type': 'application/json',
      'Tellma-Client': CLIENT_HEADER,
    },
    data: JSON.stringify({ keys: PIN_KEYS }),
  });
  expect(response.ok(), `the pins are deleted: ${response.status()}`).toBe(true);
  const { preferences } = (await response.json()) as {
    readonly preferences: Readonly<Record<string, string>>;
  };
  expect(Object.keys(preferences).filter((key) => PIN_KEYS.includes(key))).toEqual([]);

  // --- The page goes, and with it the routes still running ---
  await page.close();
  await context.unrouteAll({ behavior: 'ignoreErrors' });
}

/**
 * Waits until the shell's overlays, the session menu's and the marker's
 * popovers among them, whose chunk the shell loads at idle, have landed: the
 * state in which they show in their click's frame.
 *
 * @param page - The page.
 */
export async function shellOverlaysLanded(page: Page): Promise<void> {
  await expect(page.locator('tm-app-bar tm-session-panels')).toBeAttached();
}

/**
 * Waits until the launcher's panel, whose chunk the shell prefetches at idle,
 * has landed, closed, at the end of the body: the state in which an open
 * shows in its key's frame.
 *
 * @param page - The page.
 */
export async function launcherLanded(page: Page): Promise<void> {
  await expect(page.locator('body > tm-launcher-panel')).toBeAttached();
}

// --- The frame probe ---

/** The frame an element first showed in, recorded by {@link watchFrame}. */
interface ShellFrameWindow {
  /** The frame, counted from 1 for the first frame painted after the input; unset before it showed. */
  __acmeShownFrame?: number;
}

/** The frames after the input the probe watches before it gives up. */
const WATCHED_FRAMES = 10;

/**
 * Records the first frame painted after the next input of a kind in which an
 * element matching a selector is visible, or one matching each of several
 * selectors, and, when a text is given, reads that text. Each frame's
 * animation frame callback runs before that frame paints; a message it posts
 * runs after the paint, before any later frame, so the DOM it reads is the
 * one that frame painted. A key press counts from
 * its own key, never from the modifiers pressed before it: a chord's keys
 * arrive one by one, and a frame painted between them is not the product's.
 *
 * @param page - The page.
 * @param input - The input that starts the count: a click, a key press, a field's text changing, or a drop.
 * @param selector - The element the input shows, or the elements, all of which it shows.
 * @param options - What else the count waits for.
 * @param options.text - The text the element shows, ignoring case; any when omitted.
 * @param options.key - The key whose press starts the count, ignoring case; the first key that is not a modifier when omitted.
 */
export async function watchFrame(
  page: Page,
  input: 'click' | 'keydown' | 'input' | 'drop',
  selector: string | readonly string[],
  options: { readonly text?: string; readonly key?: string } = {},
): Promise<void> {
  await page.evaluate(
    ({ input, selectors, text, key, watched }) => {
      const probe = window as ShellFrameWindow;
      delete probe.__acmeShownFrame;
      let frame = 0;
      // Every selector has a visible match, with the text when one is given.
      const matches = (element: Element): boolean =>
        element.checkVisibility() &&
        (text === null || element.textContent?.trim().toLowerCase() === text.toLowerCase());
      const shows = (): boolean =>
        selectors.every((selector) => [...document.querySelectorAll(selector)].some(matches));
      const next = (): void => {
        requestAnimationFrame(() => {
          frame++;
          const channel = new MessageChannel();
          channel.port1.onmessage = () => {
            if (shows()) {
              probe.__acmeShownFrame = frame;
            } else if (frame < watched) {
              next();
            } else {
              probe.__acmeShownFrame = Number.POSITIVE_INFINITY;
            }
          };
          channel.port2.postMessage(null);
        });
      };
      // The count starts at the input itself: a modifier's press, or another key's, waits.
      const modifiers = ['Control', 'Meta', 'Shift', 'Alt'];
      const start = (event: Event): void => {
        if (
          event instanceof KeyboardEvent &&
          (modifiers.includes(event.key) ||
            (key !== null && event.key.toLowerCase() !== key.toLowerCase()))
        ) {
          return;
        }
        document.removeEventListener(input, start, { capture: true });
        next();
      };
      document.addEventListener(input, start, { capture: true });
    },
    {
      input,
      selectors: typeof selector === 'string' ? [selector] : [...selector],
      text: options.text ?? null,
      key: options.key ?? null,
      watched: WATCHED_FRAMES,
    },
  );
}

/**
 * The frame {@link watchFrame} recorded, once it did, noted in the report.
 *
 * @param page - The page.
 * @param what - What showed, for the report.
 * @returns The frame, counted from 1.
 */
export async function shownFrame(page: Page, what: string): Promise<number> {
  const frame = (): Promise<number | undefined> =>
    page.evaluate(() => (window as ShellFrameWindow).__acmeShownFrame);
  await expect.poll(frame).not.toBeUndefined();
  const shown = (await frame())!;
  expect.soft(shown, `${what} showed within the watched frames`).not.toBe(Infinity);
  return shown;
}

// --- Contrast ---

/** The least contrast WCAG AA's 1.4.3 admits for text of a normal size. */
export const AA_TEXT_CONTRAST = 4.5;

/**
 * The contrast of an element's text against the first background drawn
 * behind it, as WCAG computes it from relative luminance. The colors are
 * read through a canvas, so any CSS color space comes out as sRGB. It checks
 * texts an accessibility scan leaves unrated, such as text over a
 * translucent or layered background.
 *
 * @param locator - The element whose text is read.
 * @returns The contrast ratio, from 1 to 21.
 */
export function contrastOf(locator: Locator): Promise<number> {
  return locator.evaluate((element) => {
    // --- Any CSS color, as the sRGB pixel a canvas paints it ---
    const context = document.createElement('canvas').getContext('2d', {
      willReadFrequently: true,
    })!;
    const pixel = (color: string): readonly number[] => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data];
    };
    const luminance = (rgba: readonly number[]): number => {
      const [r, g, b] = rgba.slice(0, 3).map((channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };

    // --- The text's color, and the first opaque background at or above it ---
    const text = pixel(getComputedStyle(element).color);
    let background = pixel('white');
    for (let node: Element | null = element; node !== null; node = node.parentElement) {
      const drawn = pixel(getComputedStyle(node).backgroundColor);
      if (drawn[3]! === 255) {
        background = drawn;
        break;
      }
    }
    const [light, dark] = [luminance(text), luminance(background)].sort((a, b) => b - a);
    return (light! + 0.05) / (dark! + 0.05);
  });
}

// --- Boxes ---

/** A box as the layout flows compare it, rounded to the pixel. */
export interface Box {
  /** Its inline start. */
  readonly x: number;
  /** Its block start. */
  readonly y: number;
  /** Its width. */
  readonly width: number;
  /** Its height. */
  readonly height: number;
}

/**
 * The boxes of every element a selector matches, rounded to the pixel, keyed
 * by each element's place among the matches and its tag: a state class that
 * comes or goes leaves the key as it was.
 *
 * @param page - The page.
 * @param selector - The elements.
 * @returns Their boxes.
 */
export function boxes(page: Page, selector: string): Promise<Readonly<Record<string, Box>>> {
  return page.evaluate((selector) => {
    const found: Record<string, Box> = {};
    document.querySelectorAll(selector).forEach((element, index) => {
      const box = element.getBoundingClientRect();
      found[`${index} ${element.localName}`] = {
        x: Math.round(box.x),
        y: Math.round(box.y),
        width: Math.round(box.width),
        height: Math.round(box.height),
      };
    });
    return found;
  }, selector);
}
