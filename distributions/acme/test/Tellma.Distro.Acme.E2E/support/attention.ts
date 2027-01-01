// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { BrowserContext, Locator, Page, Route, WebSocketRoute } from '@playwright/test';
import { tmBootFacts, tmFetchRoute } from '@tellma/core-testing/e2e';

import { ACME_PRINCIPALS, type AcmeLanguage, expect } from './acme';
import { callWeb } from './tabs';

// The facts the attention flows share (spec 0028 §5-§9, §12): the app bar's
// bell and tray with their counters, their panels, the toast stack and the
// banner row; the principals and invoices the assignment flows hand around;
// the texts the flows match in each language; and the summaries a flow
// serves in place of the server's, so the badges, the rows and the ring
// show exactly what the flow asks for. A served summary is the user's own
// device's copy from then on: the leader stores it like any other. Served
// verbs and hub events of the flow's own complete the picture, so a flow
// that reads a user's attention never changes that user's real inbox.

// --- The surfaces ---

/** An attention button's slot in the app bar: the bell's or the tray's. */
export type AttentionSlot = 'bell' | 'tray';

/** The widths the attention flows run at: a phone, a tablet, a small and a large desktop. */
export const ATTENTION_WIDTHS = [390, 768, 992, 1440] as const;

/** The width from which a panel is a popover rather than the end drawer: the shell's lg breakpoint. */
export const POPOVER_FROM = 992;

/**
 * An attention button in the app bar.
 *
 * @param page - The page.
 * @param slot - The bell or the tray.
 * @returns The button.
 */
export function attentionButton(page: Page, slot: AttentionSlot): Locator {
  return page.locator(`tm-app-bar [data-tm-slot="${slot}"] > button`);
}

/**
 * An attention button's overlay counter, whose `data-tone` is its badge's
 * tone; not the open panel's own counts beside it.
 *
 * @param page - The page.
 * @param slot - The bell or the tray.
 * @returns The counter.
 */
export function attentionCounter(page: Page, slot: AttentionSlot): Locator {
  return page.locator(`tm-app-bar [data-tm-slot="${slot}"] > button tm-counter`);
}

/**
 * An attention panel, by its id, in its popover or its drawer.
 *
 * @param page - The page.
 * @param slot - The bell's panel or the tray's.
 * @returns The panel.
 */
export function attentionPanel(page: Page, slot: AttentionSlot): Locator {
  return page.locator(`#tm-attention-${slot}-panel`);
}

/**
 * The toasts the page shows now, in the stack's region.
 *
 * @param page - The page.
 * @returns The toasts.
 */
export function toasts(page: Page): Locator {
  return page.locator('.tm-toasts .tm-toast');
}

/**
 * The banner bar the shell's banner row shows, if any.
 *
 * @param page - The page.
 * @returns The bar.
 */
export function bannerBar(page: Page): Locator {
  return page.locator('tm-banner-host tm-banner-bar');
}

/**
 * The banner row's live region, which announces a banner the moment it is
 * queued, before the row opens.
 *
 * @param page - The page.
 * @returns The region.
 */
export function bannerAnnouncer(page: Page): Locator {
  return page.locator('tm-banner-host .tm-banner-host__live');
}

/** How long the server stays unreachable before the offline banner is queued, in milliseconds. */
export const OFFLINE_BANNER_MS = 5_000;

/** How long the banner row waits without input before it opens or closes, in milliseconds. */
export const IDLE_MS = 2_000;

/**
 * How much earlier than the idle gate a move may be measured, in
 * milliseconds: the gate's timer and the frame that paints the row are the
 * page's, so a bound read in the page still needs a frame or two of slack.
 */
export const GATE_TOLERANCE_MS = 200;

/** The page's record of the last key pressed, kept by {@link recordKeys}. */
interface KeyRecordWindow {
  /** When the last key went down, on the page's performance clock. */
  __tmLastKey?: number;
}

/**
 * Records, in each document the page loads from now on, when each key goes
 * down, so a flow can measure the banner row's idle gate on the page's own
 * clock rather than across the test's round trips.
 *
 * @param page - The page, before it loads the document the flow types in.
 */
export async function recordKeys(page: Page): Promise<void> {
  await page.addInitScript(() => {
    // The event's own time stamp: the moment the key went down, whichever listener reads it.
    document.addEventListener(
      'keydown',
      (event) => {
        (window as KeyRecordWindow).__tmLastKey = event.timeStamp;
      },
      { capture: true },
    );
  });
}

/**
 * When the last key went down, as {@link recordKeys} recorded it.
 *
 * @param page - The page.
 * @returns The time on the page's performance clock, or `NaN` before any key.
 */
export function lastKeyAt(page: Page): Promise<number> {
  return page.evaluate(() => (window as KeyRecordWindow).__tmLastKey ?? Number.NaN);
}

/**
 * Waits for the banner row to open, checking every frame.
 *
 * @param page - The page.
 * @param timeout - How long to wait, in milliseconds.
 * @returns When the row's bar was first found, on the page's performance clock.
 */
export async function bannerOpenedAt(page: Page, timeout: number): Promise<number> {
  const opened = await page.waitForFunction(
    () => (document.querySelector('tm-banner-host tm-banner-bar') === null ? 0 : performance.now()),
    undefined,
    { polling: 'raf', timeout },
  );
  return (await opened.jsonValue()) as number;
}

/** The keys that toggle each panel from anywhere. */
export const ATTENTION_SHORTCUTS: Readonly<Record<AttentionSlot, string>> = {
  bell: 'Alt+Shift+U',
  tray: 'Alt+Shift+Q',
};

// --- The assignment flows' cast ---

/** The principals and the invoice one project's assignment flows hand around. */
export interface AssignmentCast {
  /** Who hands the invoice on: Sara. */
  readonly assigner: string;
  /** Whom it is handed to: Farah. */
  readonly assignee: string;
  /** The invoice's serial number: open, never closed, and in no other flow's hands. */
  readonly invoice: number;
}

/**
 * Each project's assignment cast. The approvers are the assignment flows'
 * own, so no other flow's badges or toasts move with their hand-offs; each
 * project hands an invoice of its own around, so the projects run in
 * parallel and again on a database a previous run kept.
 */
export const ASSIGNMENT_CASTS: Readonly<Record<AcmeLanguage, AssignmentCast>> = {
  en: { assigner: ACME_PRINCIPALS.sara, assignee: ACME_PRINCIPALS.farah, invoice: 16 },
  ar: { assigner: ACME_PRINCIPALS.saraAr, assignee: ACME_PRINCIPALS.farahAr, invoice: 17 },
};

// --- Texts ---

/** The attention texts the flows match, in a project's language. */
export interface AttentionText {
  /** The bell button's name before its counts. */
  readonly bell: string;
  /** The tray button's name before its counts. */
  readonly tray: string;
  /** The start of a returned assignment's second line in the tray, which names Farah. */
  readonly returnedByFarah: string;
  /** The offline banner's message. */
  readonly offline: string;
  /** The update banner's message. */
  readonly update: string;
  /** The update banner's action. */
  readonly reload: string;
  /** The notification settings' status once every change is saved. */
  readonly saved: string;
  /** A test message's inline result once it went out. */
  readonly sent: string;
  /** The user page's action that opens another user's Preferences dialog. */
  readonly preferences: string;
  /** What the bell's panel announces when a notification is cleared. */
  readonly cleared: string;
}

/** The attention texts in each language, as the app's string packs word them. */
export const ATTENTION_TEXT: Readonly<Record<AcmeLanguage, AttentionText>> = {
  en: {
    bell: 'Notifications',
    tray: 'My assignments',
    returnedByFarah: 'Returned by Farah Nasser: ',
    offline: 'Connection lost. Reconnecting…',
    update: 'A new version is available.',
    reload: 'Reload',
    saved: 'All changes saved',
    sent: 'Sent',
    preferences: 'Change notification settings',
    cleared: 'Notification cleared',
  },
  ar: {
    bell: 'الإشعارات',
    tray: 'مهامي',
    returnedByFarah: 'أعاده فرح ناصر: ',
    offline: 'انقطع الاتصال. جارٍ إعادة الاتصال…',
    update: 'يتوفر إصدار جديد.',
    reload: 'إعادة التحميل',
    saved: 'تم حفظ كل التغييرات',
    sent: 'تم الإرسال',
    preferences: 'تغيير إعدادات الإشعارات',
    cleared: 'مُسح الإشعار',
  },
};

/**
 * A pattern of a count as the tenant's region writes it, in Latin or
 * Arabic-Indic digits.
 *
 * @param count - The count.
 * @returns A pattern that matches the count alone.
 */
export function countPattern(count: number): RegExp {
  const arabic = String(count).replace(/\d/g, (digit) =>
    String.fromCharCode(0x0660 + Number(digit)),
  );
  return new RegExp(`^(?:${count}|${arabic})$`);
}

// --- A newer version of the app ---

/** The switch {@link serveNewerVersion} returns: whether the worker's manifest reads newer from now on. */
export interface NewerVersion {
  /** Makes every later read of the manifest the newer one. */
  publish(): void;
}

/**
 * Answers the service worker's reads of the app's manifest with a newer
 * version of it, as a deployment would: the same files under the same
 * hashes, so the worker downloads nothing it lacks, with application data of
 * its own, which changes the manifest's hash and so its version. The UI
 * version it names stays the page's, so a page that runs the newer version
 * finds nothing newer still. Until {@link NewerVersion.publish} the reads
 * pass to the server, unless `published` is set.
 *
 * @param context - The context, whose worker the reads come from.
 * @param published - Whether the newer manifest is served from the start.
 * @returns The switch that publishes it later.
 */
export async function serveNewerVersion(
  context: BrowserContext,
  published = true,
): Promise<NewerVersion> {
  let newer = published;
  await context.route(
    (url) => url.pathname === '/ngsw.json',
    async (route) => {
      if (!newer) {
        await route.continue();
        return;
      }
      const response = await tmFetchRoute(route);
      const manifest = (await response.json()) as { appData?: Record<string, unknown> };
      await route.fulfill({
        response,
        json: { ...manifest, appData: { ...manifest.appData, e2eDeployment: 'next' } },
      });
    },
  );
  return {
    publish: () => {
      newer = true;
    },
  };
}

/** Which version of the app the service worker serves, from its debug state. */
export interface WorkerVersions {
  /** The hash of the newest manifest the worker holds, or `null` before it holds one. */
  readonly latest: string | null;
  /** Whether a page of the context runs that newest version. */
  readonly onLatest: boolean;
}

/**
 * Reads which version the service worker serves the context's pages: the
 * newest manifest it holds, and whether any page runs it, as its
 * `/ngsw/state` page reports them.
 *
 * @param page - A page the worker controls.
 * @returns The worker's versions.
 */
export async function workerVersions(page: Page): Promise<WorkerVersions> {
  const state = await page.evaluate(async () =>
    (await fetch('/ngsw/state', { cache: 'no-store' })).text(),
  );
  const hash = /^Latest manifest hash: (\S+)$/mu.exec(state)?.[1];
  const latest = hash === undefined || hash === 'none' ? null : hash;
  // Each version's block names its hash, then its clients, comma separated.
  const versions = [...state.matchAll(/^=== Version (\S+) ===\s+Clients: ?(.*)$/gmu)].map(
    ([, version, clients]) => ({
      version,
      clients: (clients ?? '').split(',').filter((client) => client.trim() !== ''),
    }),
  );
  return {
    latest,
    onLatest:
      latest !== null &&
      versions.some(({ version, clients }) => version === latest && clients.length > 0),
  };
}

// --- Served summaries ---

/** A running job as the inbox summary lists it, with the members a flow sets. */
export interface ServedJob {
  /** The job's id. */
  readonly id: number;
  /** Where it stands. */
  readonly status: 'Pending' | 'Running';
  /** Its progress, from 0 to 100. */
  readonly progressPercent?: number;
}

/**
 * A notification row as the inbox summary lists it: by default a problem
 * report Sara sent, a type that toasts, unread, created now.
 *
 * @param id - The notification's id.
 * @param members - The members that differ from the default.
 * @returns The row.
 */
export function servedNotice(id: number, members: Readonly<Record<string, unknown>> = {}): unknown {
  return {
    id,
    type: 'core.support.requested',
    severity: 'Warning',
    argumentsJson: JSON.stringify({ actorName: 'Sara Ahmed', id }),
    createdAt: new Date().toISOString(),
    ...members,
  };
}

/**
 * An open assignment row as the assignments summary lists it: by default a
 * customer no flow reads, whose details page the row links to, handed on
 * now by a user who is not the reader.
 *
 * @param id - The assignment's id.
 * @param members - The members that differ from the default.
 * @returns The row.
 */
export function servedAssignment(
  id: number,
  members: Readonly<Record<string, unknown>> = {},
): unknown {
  return {
    id,
    resource: 'acme.Customer',
    targetId: String(90_000 + id),
    state: 'Open',
    // No user has id 0, so the reader is never the assigner, whose own hand-offs never toast.
    assigneeId: 0,
    assignedById: 0,
    assignedAt: new Date().toISOString(),
    isReturn: false,
    ...members,
  };
}

/**
 * An inbox summary as the server answers `inbox/summary`: a count of unseen
 * and unread notifications, the newest of them, and the running jobs.
 *
 * @param unseen - The unseen notifications' count.
 * @param running - The running jobs.
 * @param latest - The newest notifications, newest first, such as {@link servedNotice} makes.
 * @returns The summary.
 */
export function inboxSummary(
  unseen: number,
  running: readonly ServedJob[] = [],
  latest: readonly unknown[] = [],
): unknown {
  const createdAt = new Date().toISOString();
  return {
    unseen,
    unread: unseen,
    latest,
    running: running.map((job) => ({
      handlerKey: 'core.export',
      createdAt,
      startedAt: createdAt,
      ...job,
    })),
    related: {},
    // Each summary a flow makes is newer than the one before, as the server's would be.
    version: String(Date.now()),
  };
}

/**
 * An assignments summary as the server answers `assignments/summary`:
 * counts of open and new assignments, and the newest of them.
 *
 * @param open - The open assignments to the user.
 * @param fresh - How many of them are new.
 * @param latest - The newest open assignments, newest first, such as {@link servedAssignment} makes.
 * @returns The summary.
 */
export function assignmentsSummary(
  open: number,
  fresh = 0,
  latest: readonly unknown[] = [],
): unknown {
  return { open, new: fresh, openByMe: 0, latest, latestByMe: [], related: {} };
}

/** The summaries {@link serveSummaries} answers with, which a flow may change between reads. */
export interface ServedSummaries {
  /** The inbox summary, or `'hang'` to leave every read unanswered. */
  inbox: unknown;
  /** The assignments summary, or `'hang'` to leave every read unanswered. */
  assignments: unknown;
}

/** A summary that is never answered: its reads hang until the page goes. */
export const HANG = 'hang';

/** How many reads of each summary {@link serveSummaries} has answered, or held, so far. */
export interface SummaryReads {
  /** The inbox summary's reads. */
  inbox: number;
  /** The assignments summary's reads. */
  assignments: number;
}

/**
 * Answers a context's reads of a tenant's inbox and assignments summaries
 * with the given documents, read afresh for every call and stamped with the
 * time it is answered, so a flow changes what the next read gets by changing
 * the object. Install it before the navigation whose reads it answers.
 *
 * @param context - The context.
 * @param summaries - What each read answers with.
 * @param tenantId - The tenant, 1 when omitted.
 * @returns The reads so far, which grow as the pages read the summaries again.
 */
export async function serveSummaries(
  context: BrowserContext,
  summaries: ServedSummaries,
  tenantId = 1,
): Promise<SummaryReads> {
  const reads: SummaryReads = { inbox: 0, assignments: 0 };
  const answer = (kind: keyof SummaryReads, pick: () => unknown) => async (route: Route) => {
    reads[kind]++;
    const body = pick();
    if (body === HANG) {
      // Left unanswered: the read hangs as a server that never answers would.
      return;
    }
    // As the server stamps each read, whenever the flow made the summary.
    await route.fulfill({ json: { ...(body as object), asOf: new Date().toISOString() } });
  };
  await context.route(
    (url) => url.pathname === `/${tenantId}/api/web/inbox/summary`,
    answer('inbox', () => summaries.inbox),
  );
  await context.route(
    (url) => url.pathname === `/${tenantId}/api/web/assignments/summary`,
    answer('assignments', () => summaries.assignments),
  );
  return reads;
}

/** The inbox's verbs, by their routes under `inbox/`. */
const INBOX_VERBS: ReadonlySet<string> = new Set([
  'seen',
  'read',
  'read-all',
  'clear',
  'clear-read',
]);

/**
 * A version no served summary reaches: an overlay a verb's answer releases at
 * this version holds for the rest of the flow.
 */
const HELD_VERSION = String(Number.MAX_SAFE_INTEGER);

/**
 * Answers a context's attention verbs in a tenant (the inbox's seen, read and
 * clear, and the tray's seen) as the server would, without the server: each
 * verb's overlay then holds for the rest of the flow, and the user's real
 * inbox and assignments never change. Install it with {@link serveSummaries}.
 *
 * @param context - The context.
 * @param tenantId - The tenant, 1 when omitted.
 * @returns A promise that settles once the routes are installed.
 */
export async function serveVerbs(context: BrowserContext, tenantId = 1): Promise<void> {
  const inbox = `/${tenantId}/api/web/inbox/`;
  await context.route(
    (url) => url.pathname.startsWith(inbox) && INBOX_VERBS.has(url.pathname.slice(inbox.length)),
    (route) => route.fulfill({ json: { count: 1, version: HELD_VERSION } }),
  );
  await context.route(
    (url) => url.pathname === `/${tenantId}/api/web/assignments/seen`,
    (route) => route.fulfill({ json: { seenAt: new Date().toISOString() } }),
  );
}

// --- The realtime hub ---

/** Pushes events down a page's realtime connection, as the server's hub does. */
export interface HubEvents {
  /**
   * Sends an event once the connection is up.
   *
   * @param name - The event, such as `inbox.changed`.
   * @param payload - The event's payload, such as a `cache.changed` event's tag; none when omitted.
   */
  send(name: string, payload?: unknown): Promise<void>;
  /** Waits until the page's latest connection has finished its handshake and takes events. */
  connected(): Promise<void>;
}

/** The character that ends each message of the realtime connection's JSON protocol. */
const RECORD_SEPARATOR = String.fromCharCode(0x1e);

/**
 * Passes a page's realtime connection to a tenant through to the server, and
 * lets the flow push events of its own down it, so a served summary arrives
 * live, as the server's change would. Install it before the navigation that
 * connects.
 *
 * @param page - The page.
 * @param tenantId - The tenant, 1 when omitted.
 * @returns The pusher.
 */
export async function hubEvents(page: Page, tenantId = 1): Promise<HubEvents> {
  let latest: WebSocketRoute | null = null;
  await page.routeWebSocket(
    (url) => url.pathname.startsWith(`/${tenantId}/hub`),
    (socket) => {
      const server = socket.connectToServer();
      server.onMessage((message) => {
        // The server's handshake answer: the connection is up, and takes the flow's events.
        if (typeof message === 'string' && message.startsWith('{}')) {
          latest = socket;
        }
        socket.send(message);
      });
      // A connection that closes, as a navigation closes it, takes no more events; its
      // close still reaches the other side, which a close handler must pass on itself.
      socket.onClose((code, reason) => {
        latest = latest === socket ? null : latest;
        server.close({ code, reason });
      });
      server.onClose((code, reason) => {
        latest = latest === socket ? null : latest;
        socket.close({ code, reason });
      });
    },
  );
  const connected = async (): Promise<void> => {
    await expect.poll(() => latest !== null, { message: 'the hub connected' }).toBe(true);
  };
  return {
    connected,
    send: async (name, payload = null) => {
      await connected();
      const event = { name, tenantId, payload };
      latest!.send(
        `${JSON.stringify({ type: 1, target: 'event', arguments: [event] })}${RECORD_SEPARATOR}`,
      );
    },
  };
}

// --- The device's copies ---

/** The counts of the attention documents a device holds. */
export interface StoredAttention {
  /** The stored inbox's unseen count, if the device holds the inbox. */
  readonly unseen?: number;
  /** The stored assignments' open count, if the device holds the assignments. */
  readonly open?: number;
}

/**
 * The counts of the attention documents the page's device holds for a tenant.
 *
 * @param page - A page of the app, signed in.
 * @param tenantId - The tenant.
 * @returns The counts.
 */
async function storedAttention(page: Page, tenantId: number): Promise<StoredAttention> {
  const { sub } = await tmBootFacts(page);
  return page.evaluate(
    (partition) =>
      new Promise<StoredAttention>((resolve) => {
        const request = indexedDB.open('tm-app');
        request.onupgradeneeded = () => request.transaction?.abort();
        request.onerror = () => resolve({});
        request.onsuccess = () => {
          const db = request.result;
          const found: { unseen?: number; open?: number } = {};
          try {
            const all = db.transaction('docs', 'readonly').objectStore('docs').openCursor();
            all.onsuccess = () => {
              const cursor = all.result;
              if (cursor === null) {
                db.close();
                resolve(found);
                return;
              }
              // A document's name carries its format version after an `@`, such as `inbox@1`.
              const [key, name] = cursor.key as [string, string];
              const data = (cursor.value as { readonly data?: Record<string, unknown> }).data;
              if (key === partition && name.startsWith('inbox@')) {
                found.unseen = data?.['unseen'] as number;
              } else if (key === partition && name.startsWith('assignments@')) {
                found.open = data?.['open'] as number;
              }
              cursor.continue();
            };
            all.onerror = () => {
              db.close();
              resolve({});
            };
          } catch {
            db.close();
            resolve({});
          }
        };
      }),
    `u:${sub}/t${tenantId}`,
  );
}

/**
 * Waits until the page's device holds both attention documents of a
 * tenant, the inbox and the assignments, which the badges, the panels and
 * the home lists render from on the next launch; with `counts`, until the
 * stored copies carry those counts.
 *
 * @param page - A page of the app, signed in.
 * @param counts - The counts the stored copies carry; any when omitted.
 * @param tenantId - The tenant, 1 when omitted.
 */
export async function attentionStored(
  page: Page,
  counts: StoredAttention = {},
  tenantId = 1,
): Promise<void> {
  await expect
    .poll(
      async () => {
        const stored = await storedAttention(page, tenantId);
        return (
          stored.unseen !== undefined &&
          stored.open !== undefined &&
          (counts.unseen === undefined || stored.unseen === counts.unseen) &&
          (counts.open === undefined || stored.open === counts.open)
        );
      },
      { message: `the device holds the inbox and the assignments ${JSON.stringify(counts)}` },
    )
    .toBe(true);
}

/**
 * Waits until both panels' hosts, from the chunk the buttons load once the
 * browser is idle, sit beside their buttons: the state in which a press
 * opens a panel in its own frame.
 *
 * @param page - The page.
 */
export async function panelsLanded(page: Page): Promise<void> {
  await expect(page.locator('tm-app-bar tm-attention-panel-host')).toHaveCount(2);
}

// --- Another user's notification settings ---

/**
 * Reads a user's id by the user's email through a tenant's API.
 *
 * @param context - A signed-in administrator's context.
 * @param email - The user's email.
 * @returns The id.
 */
export async function userIdOf(context: BrowserContext, email: string): Promise<number> {
  const response = await callWeb(context, 'users/query', {
    select: 'Id',
    filters: [`Email = '${email}'`],
    take: 1,
  });
  const body = (await response.json()) as { readonly rows?: { readonly rows: [number][] } };
  const row = body.rows?.rows[0];
  expect(row, `${email} is a user`).toBeDefined();
  return row![0];
}

/**
 * Opens another user's Preferences dialog from the user's page, as an
 * administrator does, and waits for its Notifications section's switches.
 *
 * @param page - The page, signed in as an administrator of the live tenant.
 * @param userId - The user whose preferences the dialog edits.
 * @param lang - The project's language.
 * @returns The dialog.
 */
export async function openPreferences(
  page: Page,
  userId: number,
  lang: AcmeLanguage,
): Promise<Locator> {
  await page.goto(`/1/users/${userId}`);
  await page.getByRole('button', { name: ATTENTION_TEXT[lang].preferences, exact: true }).click();
  const dialog = page.getByRole('dialog');
  // The section's chunk loads as the dialog renders: on a cold page, after the dialog's own.
  await expect(
    dialog.locator('.tm-notification-settings input[role="switch"]').first(),
  ).toBeVisible({ timeout: 15_000 });
  return dialog;
}

// --- A grid editor ---

/**
 * Starts editing a new customer and the first editable cell of its contacts
 * grid's new row, typing a first key there.
 *
 * @param page - The page, signed in as a customer editor.
 * @returns A promise that settles once the cell's editor holds the key.
 */
export async function editContact(page: Page): Promise<void> {
  await page.goto('/1/customers/new');
  await expect(page.locator('[data-tm-field="Code"] input')).toBeVisible();
  const cell = page
    .locator(
      'tm-child-grid[collection="Contacts"] .tm-grid__row--placeholder [data-tm-cell]:not(.tm-grid__cell--readonly)',
    )
    .first();
  await cell.click();
  await page.keyboard.type('A');
  await expect(
    page.locator('tm-child-grid[collection="Contacts"] [data-tm-editor]').first(),
  ).toBeVisible();
}
