// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  type APIResponse,
  type Browser,
  type BrowserContext,
  type Page,
  type Request,
  chromium,
  expect,
} from '@playwright/test';
import { tmCspWatch, type TmCspWatch, tmPolledBootFacts } from '@tellma/core-testing/e2e';

// The facts the flows over several tabs share (spec 0025 §7, §8): the hub
// connections each tab opens, the hub lock that decides which tab leads,
// the syncs a context sends, controls that hide a tab or stop it answering
// the others, the calls a flow makes through a context's session, and a
// browser whose tabs are real tabs of one window, which hide, show and
// throttle as a user's do, with the record of each one's window and
// visibility that a failed wait on a tab's visibility reports.

// --- The hub connections of a tab ---

/** One hub connection a tab opened. */
interface HubSocket {
  /** When the server answered its handshake, by `Date.now()`; `null` before. */
  connectedAt: number | null;
  /** When it closed, by `Date.now()`; `null` while it is open. */
  closedAt: number | null;
}

/** What {@link watchHub} saw of a tab's hub connections. */
export interface HubWatch {
  /** The tab. */
  readonly page: Page;
  /** How many hub connections the tab opened. */
  opened(): number;
  /** Whether one of the tab's hub connections is open and past its handshake now. */
  connected(): boolean;
  /** When each connection's handshake was answered, by `Date.now()`, in order. */
  connectedAt(): readonly number[];
  /** How many of the tab's hub connections closed. */
  closed(): number;
}

/**
 * Watches the hub connections a tab opens to a tenant's hub from now on:
 * each WebSocket to `/{tenant}/hub`, when the server answered its handshake
 * (an empty JSON object, as SignalR's JSON protocol frames it) and when it
 * closed. Call it before the navigation whose connections it counts.
 *
 * @param page - The tab.
 * @param tenantId - The tenant, 1 when omitted.
 * @returns The watch.
 */
export function watchHub(page: Page, tenantId = 1): HubWatch {
  const sockets: HubSocket[] = [];
  page.on('websocket', (socket) => {
    if (new URL(socket.url()).pathname !== `/${tenantId}/hub`) {
      return;
    }
    const entry: HubSocket = { connectedAt: null, closedAt: null };
    sockets.push(entry);
    socket.on('framereceived', ({ payload }) => {
      if (entry.connectedAt === null && typeof payload === 'string' && payload.startsWith('{}')) {
        entry.connectedAt = Date.now();
      }
    });
    socket.on('close', () => {
      entry.closedAt ??= Date.now();
    });
  });
  return {
    page,
    opened: () => sockets.length,
    connected: () =>
      sockets.some((socket) => socket.connectedAt !== null && socket.closedAt === null),
    connectedAt: () =>
      sockets.flatMap((socket) => (socket.connectedAt === null ? [] : [socket.connectedAt])),
    closed: () => sockets.filter((socket) => socket.closedAt !== null).length,
  };
}

/** A tab a flow opened, with the watch of its hub connections. */
export interface WatchedTab {
  /** The tab. */
  readonly page: Page;
  /** Its hub connections. */
  readonly hub: HubWatch;
}

/**
 * Opens a tab of a context at a URL, watching its hub connections from its
 * first document on, and waits until the app runs in it. In a browser of
 * real tabs, the tab opens in the first tab's window ({@link RealTabs.newTab}).
 *
 * @param context - The context, signed in, or the browser of real tabs whose context it is.
 * @param url - Where the tab opens: a path, or a whole URL in a context with no base URL.
 * @param tenantId - The tenant whose hub the watch counts, 1 when omitted.
 * @returns The tab.
 */
export async function openTab(
  context: BrowserContext | RealTabs,
  url: string,
  tenantId = 1,
): Promise<WatchedTab> {
  const page = await ('newTab' in context ? context.newTab() : context.newPage());
  const hub = watchHub(page, tenantId);
  await page.goto(url);
  await expect.poll(async () => (await tmPolledBootFacts(page)).state).toBe('run');
  return { page, hub };
}

/** The character that ends each message of the realtime connection's JSON protocol. */
const RECORD_SEPARATOR = String.fromCharCode(0x1e);

/** The events {@link dropHubEvents} kept from a tab, by name. */
export interface DroppedEvents {
  /**
   * How many events of a name the tab never received.
   *
   * @param name - The event, such as `job.changed`.
   * @returns The count so far.
   */
  count(name: string): number;
}

/**
 * Passes a tab's realtime connections to a tenant's hub through to the
 * server, except the events of the names given, which the tab never
 * receives: as a hub whose frames are lost on the way. Every other message,
 * the handshake and the keep-alives included, passes in both directions.
 * Install it before the navigation that connects.
 *
 * @param page - The tab.
 * @param names - The events to drop, such as `job.changed`.
 * @param tenantId - The tenant, 1 when omitted.
 * @returns The events dropped so far.
 */
export async function dropHubEvents(
  page: Page,
  names: readonly string[],
  tenantId = 1,
): Promise<DroppedEvents> {
  const dropped = new Map<string, number>();
  await page.routeWebSocket(
    (url) => url.pathname.startsWith(`/${tenantId}/hub`),
    (socket) => {
      const server = socket.connectToServer();
      server.onMessage((message) => {
        if (typeof message !== 'string') {
          socket.send(message);
          return;
        }
        // --- One frame may carry several messages: each event of a dropped name is cut out ---
        const kept = message
          .split(RECORD_SEPARATOR)
          .filter((record) => record !== '')
          .filter((record) => {
            const parsed = JSON.parse(record) as {
              readonly type?: number;
              readonly target?: string;
              readonly arguments?: readonly { readonly name?: string }[];
            };
            const name = parsed.type === 1 ? parsed.arguments?.[0]?.name : undefined;
            if (name !== undefined && parsed.target === 'event' && names.includes(name)) {
              dropped.set(name, (dropped.get(name) ?? 0) + 1);
              return false;
            }
            return true;
          });
        if (kept.length > 0) {
          socket.send(kept.map((record) => `${record}${RECORD_SEPARATOR}`).join(''));
        }
      });
      // A close on either side reaches the other, which a close handler must pass on itself.
      socket.onClose((code, reason) => server.close({ code, reason }));
      server.onClose((code, reason) => socket.close({ code, reason }));
    },
  );
  return { count: (name) => dropped.get(name) ?? 0 };
}

// --- The hub lock ---

/** The hub lock of a tenant, as the origin's lock manager reports it. */
export interface HubLock {
  /** The client that holds it, or `null` when no tab does. */
  readonly holder: string | null;
  /** How many tabs wait for it: every follower queues on it. */
  readonly waiting: number;
}

/**
 * The hub lock of a tenant, read through a tab of the origin: the tab that
 * holds it leads the tenant, and every other tab of the tenant waits for it.
 * The lock's name ends with `:<tenant>:hub`.
 *
 * @param page - A tab of the context.
 * @param tenantId - The tenant, 1 when omitted.
 * @returns The lock's holder and how many wait.
 */
export function hubLock(page: Page, tenantId = 1): Promise<HubLock> {
  return page.evaluate(async (suffix) => {
    const { held = [], pending = [] } = await navigator.locks.query();
    return {
      holder: held.find((lock) => lock.name?.endsWith(suffix) === true)?.clientId ?? null,
      waiting: pending.filter((lock) => lock.name?.endsWith(suffix) === true).length,
    };
  }, `:${tenantId}:hub`);
}

// --- What a tab sends, in order ---

/** One request a tab's script sent. */
export interface SentRequest {
  /** Its path. */
  readonly path: string;
  /** Its body, when it is text. */
  readonly body: string | null;
}

/**
 * Records the requests a tab's document sends from now on, in the order its
 * script sends them. Playwright's own request events do not tell that order:
 * while a flow holds any route, each waits for the browser's answer to its
 * interception, and two requests sent a millisecond apart can come swapped.
 *
 * @param page - The tab, on a document of the app.
 * @returns The requests, filled in as they are sent; they outlive the document.
 */
export async function recordSends(page: Page): Promise<readonly SentRequest[]> {
  const sent: SentRequest[] = [];
  await page.exposeBinding('__acmeSent', (_, path: string, body: string | null) => {
    sent.push({ path, body });
  });
  await page.evaluate(() => {
    const { __acmeSent: report } = window as unknown as {
      __acmeSent: (path: string, body: string | null) => Promise<void>;
    };
    const send = window.fetch;
    window.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      void report(
        new URL(url, location.href).pathname,
        typeof init?.body === 'string' ? init.body : null,
      );
      return send.call(window, input, init);
    };
  });
  return sent;
}

// --- Syncs and settling ---

/**
 * The tab that sent a request, when the browser names one.
 *
 * @param request - A tab's request.
 * @returns The tab, or `null` when the request has no frame.
 */
function pageOf(request: Request): Page | null {
  try {
    return request.frame().page();
  } catch {
    // A request the browser reports without its frame, such as one sent as its page unloads.
    return null;
  }
}

/** One `client/sync` a context's tab sent. */
export interface SentSync {
  /** When it was sent, by `Date.now()`. */
  readonly at: number;
  /** The tab that sent it. */
  readonly page: Page | null;
}

/**
 * Records every `client/sync` of a tenant the context's tabs send from now
 * on. The service worker's own fetch of a tab's request is that request
 * again, so only the tabs' count.
 *
 * @param context - The context.
 * @param tenantId - The tenant, 1 when omitted.
 * @returns The syncs, as they are sent.
 */
export function recordSyncs(context: BrowserContext, tenantId = 1): SentSync[] {
  const syncs: SentSync[] = [];
  context.on('request', (request) => {
    if (
      request.serviceWorker() === null &&
      new URL(request.url()).pathname === `/${tenantId}/api/web/client/sync`
    ) {
      syncs.push({ at: Date.now(), page: pageOf(request) });
    }
  });
  return syncs;
}

/**
 * Records the path of every request the context's tabs send from now on;
 * the service worker's own fetch of a tab's request is not counted again.
 *
 * @param context - The context.
 * @returns The paths, as they are sent.
 */
export function recordPaths(context: BrowserContext): string[] {
  const paths: string[] = [];
  context.on('request', (request) => {
    if (request.serviceWorker() === null) {
      paths.push(new URL(request.url()).pathname);
    }
  });
  return paths;
}

/**
 * Waits until a tenant's cache refresher has nothing left to send: no sync
 * lock for the tenant is held or queued, and then 2.5 s pass with no new
 * request, longer than the refresher waits before a sync goes.
 *
 * @param page - A tab of the context.
 * @param tenantId - The tenant.
 * @param paths - The paths of the requests the context's tabs sent, as they are sent.
 */
export async function refresherSettled(
  page: Page,
  tenantId: number,
  paths: readonly string[],
): Promise<void> {
  // The refresher syncs a tenant under a Web Lock whose name ends `:<tenant>:sync`.
  const suffix = `:${tenantId}:sync`;
  const syncing = async (): Promise<boolean> => {
    const { held = [], pending = [] } = await page.evaluate(() => navigator.locks.query());
    return [...held, ...pending].some((lock) => lock.name?.endsWith(suffix) === true);
  };
  await expect.poll(syncing, { timeout: 10_000 }).toBe(false);
  // A quiet window: a sync deferred past the lock check shows up in it.
  let seen = -1;
  while (seen !== paths.length) {
    seen = paths.length;
    await page.waitForTimeout(2_500);
  }
}

// --- Calls through a context's session ---

/** The client name and version the flows' own calls carry, as the web surface's forgery control asks. */
const CLIENT_HEADER = 'web/e2e';

/**
 * Posts one call of the web surface in a tenant as the context's signed-in
 * user, through the context's cookies, and checks that it was accepted.
 *
 * @param context - A signed-in context whose requests ignore the host's certificate.
 * @param route - The route under `/{tenant}/api/web/`.
 * @param body - The call's body.
 * @param tenantId - The tenant, 1 when omitted.
 * @returns The response.
 */
export async function callWeb(
  context: BrowserContext,
  route: string,
  body: unknown,
  tenantId = 1,
): Promise<APIResponse> {
  const response = await context.request.post(`/${tenantId}/api/web/${route}`, {
    headers: { 'Content-Type': 'application/json', 'Tellma-Client': CLIENT_HEADER },
    data: JSON.stringify(body),
  });
  expect(response.ok(), `${route} is accepted: ${response.status()} ${await response.text()}`).toBe(
    true,
  );
  return response;
}

/**
 * The signed-in user's id in a tenant, as `users/me` reads it.
 *
 * @param context - A signed-in context whose requests ignore the host's certificate.
 * @param tenantId - The tenant, 1 when omitted.
 * @returns The id.
 */
export async function myUserId(context: BrowserContext, tenantId = 1): Promise<number> {
  const response = await callWeb(context, 'users/me', {}, tenantId);
  return ((await response.json()) as { readonly user: { readonly id: number } }).user.id;
}

// --- A tab's visibility and its messages to the other tabs, under the flow's control ---

/** The controls {@link installTabControls} puts in every document. */
interface TabControlsWindow {
  /** Hides or shows the tab, takes its focus away or gives it back, and mutes or unmutes its messages. */
  __acmeTabControls?: {
    /** Reports the tab hidden, or visible, and fires `visibilitychange`. */
    hidden(hidden: boolean): void;
    /** Reports whether the tab's document has the focus, and fires `blur` or `focus` on the window. */
    focused(focused: boolean): void;
    /** Drops every message the tab's broadcast channels send or receive, or stops dropping them. */
    muted(muted: boolean): void;
  };
}

/**
 * Puts the flow in charge of each tab of a context: whether the tab reports
 * itself hidden, whether its document reports the focus, and whether it
 * still hears and answers the other tabs. A Playwright page reports itself
 * visible and focused in every engine whatever is in front, so a flow that
 * needs a hidden tab, or a visible one the user is not in, sets it here. A
 * hidden tab never reports the focus. A muted tab's
 * broadcast channels deliver nothing and send nothing, as a tab the browser
 * suspended neither hears nor answers; its scripts and its network still
 * run. Install it before the context's first navigation.
 *
 * @param context - The context.
 * @returns A promise that settles once the controls are installed.
 */
export async function installTabControls(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const state = { hidden: false, focused: true, muted: false };

    // --- Visibility: the document reports what the flow set ---
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => (state.hidden ? 'hidden' : 'visible'),
    });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => state.hidden });

    // --- Focus: the document has it while the flow says so and the tab is visible ---
    Object.defineProperty(document, 'hasFocus', {
      configurable: true,
      value: () => state.focused && !state.hidden,
    });

    // --- Messages: a muted tab's channels neither deliver nor send ---
    // The listener goes on each channel before the app's own handler, so
    // stopping the event there keeps it from every later listener.
    const Native = window.BroadcastChannel;
    /** A `BroadcastChannel` that drops the messages it would deliver or send while the tab is muted. */
    class MutableChannel extends Native {
      /**
       * Opens the channel and puts the muting listener ahead of every other.
       *
       * @param name - The channel's name.
       */
      constructor(name: string) {
        super(name);
        this.addEventListener('message', (event) => {
          if (state.muted) {
            event.stopImmediatePropagation();
          }
        });
      }

      /**
       * Sends a message to the channel's other ends, unless the tab is muted.
       *
       * @param message - The message.
       */
      override postMessage(message: unknown): void {
        if (!state.muted) {
          super.postMessage(message);
        }
      }
    }
    window.BroadcastChannel = MutableChannel;

    (window as TabControlsWindow).__acmeTabControls = {
      hidden: (hidden) => {
        state.hidden = hidden;
        document.dispatchEvent(new Event('visibilitychange'));
      },
      focused: (focused) => {
        state.focused = focused;
        window.dispatchEvent(new Event(focused ? 'focus' : 'blur'));
      },
      muted: (muted) => {
        state.muted = muted;
      },
    };
  });
}

/**
 * Reports a tab hidden, or visible, through {@link installTabControls}.
 *
 * @param page - The tab.
 * @param hidden - Whether it is hidden.
 */
export async function setTabHidden(page: Page, hidden: boolean): Promise<void> {
  await page.evaluate((hidden) => {
    (window as TabControlsWindow).__acmeTabControls!.hidden(hidden);
  }, hidden);
}

/**
 * Reports a tab's document focused, as the tab the user is in, or not, as a
 * tab beside it, through {@link installTabControls}.
 *
 * @param page - The tab.
 * @param focused - Whether its document has the focus.
 */
export async function setTabFocused(page: Page, focused: boolean): Promise<void> {
  await page.evaluate((focused) => {
    (window as TabControlsWindow).__acmeTabControls!.focused(focused);
  }, focused);
}

/**
 * Stops a tab hearing and answering the other tabs, or lets it again,
 * through {@link installTabControls}.
 *
 * @param page - The tab.
 * @param muted - Whether it is muted.
 */
export async function setTabMuted(page: Page, muted: boolean): Promise<void> {
  await page.evaluate((muted) => {
    (window as TabControlsWindow).__acmeTabControls!.muted(muted);
  }, muted);
}

/**
 * Tells a tab it came into view again: the `visibilitychange` a tab gets
 * when the user returns to it, on which a follower checks on its leader.
 *
 * @param page - The tab, visible.
 */
export async function comeIntoView(page: Page): Promise<void> {
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
}

// --- The leader's telemetry ---

/** How long {@link leaderAcquired} waits for the tab's batch after its pagehide. */
const TELEMETRY_WAIT_MS = 2_000;

/** The window member the recording keeps each `leader-acquired` event's `how` in. */
interface LeaderWindow {
  /** The ways the tab became the leader, in the order its telemetry reported them. */
  __acmeLeaderAcquired?: string[];
}

/**
 * Records, in every tab of a context, how the tab became the leader: each
 * `tm.realtime.leader-acquired` event's `how`, read from the telemetry
 * batches the app hands to `fetch`. The batches are read in the page, not
 * on the network, so a batch the tab sends as it unloads, which may never
 * leave, is counted too.
 * Install it before the context's first navigation, and read it with
 * {@link leaderAcquired}.
 *
 * @param context - The context.
 * @returns A promise that settles once the recording is installed.
 */
export async function recordLeaderAcquired(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const acquired: string[] = [];
    (window as LeaderWindow).__acmeLeaderAcquired = acquired;
    const fetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      // The app sends each batch as a JSON string.
      if (url.pathname.endsWith('/api/client-telemetry') && typeof init?.body === 'string') {
        for (const match of init.body.matchAll(
          /"tm\.realtime\.leader-acquired"[^}]*"how":"([a-z-]+)"/g,
        )) {
          acquired.push(match[1]!);
        }
      }
      return fetch(input, init);
    };
  });
}

/**
 * Makes a tab send the telemetry it holds, as it does when it is left, and
 * returns how it became the leader, as {@link recordLeaderAcquired} read it.
 * A synthetic pagehide sends the queue with the tab still open.
 *
 * @param page - The tab.
 * @returns The ways the tab became the leader, in order.
 */
export async function leaderAcquired(page: Page): Promise<readonly string[]> {
  return page.evaluate(async (waitMs) => {
    const acquired = (window as LeaderWindow).__acmeLeaderAcquired ?? [];
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
    // The app hands its queue to fetch on the pagehide; a queue sent earlier is recorded already.
    const until = performance.now() + waitMs;
    while (acquired.length === 0 && performance.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return [...acquired];
  }, TELEMETRY_WAIT_MS);
}

/** The window member the recording keeps each completed sync's trigger in. */
interface SyncTriggersWindow {
  /** The triggers of the syncs the tab completed, in the order its telemetry reported them. */
  __acmeSyncTriggers?: string[];
}

/**
 * Records, in every tab of a context, why each sync the tab completed ran:
 * each `tm.sync.completed` timing's `trigger`, such as `cold`, `leader`,
 * `poll` or `header`, read from the telemetry batches the app hands to
 * `fetch`. A sync that ended at its re-check sends none. A tab hands its
 * queue over within 30 s of an item, and at once when it is hidden.
 * Install it before the context's first navigation, and read it with
 * {@link syncTriggers}.
 *
 * @param context - The context.
 * @returns A promise that settles once the recording is installed.
 */
export async function recordSyncTriggers(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const triggers: string[] = [];
    (window as SyncTriggersWindow).__acmeSyncTriggers = triggers;
    const fetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      // The app sends each batch as a JSON string.
      if (url.pathname.endsWith('/api/client-telemetry') && typeof init?.body === 'string') {
        for (const match of init.body.matchAll(/"tm\.sync\.completed"[^}]*"trigger":"([a-z]+)"/g)) {
          triggers.push(match[1]!);
        }
      }
      return fetch(input, init);
    };
  });
}

/**
 * The triggers of the syncs a tab completed so far, as
 * {@link recordSyncTriggers} read them from the batches the tab has sent.
 *
 * @param page - The tab.
 * @returns The triggers, in order.
 */
export function syncTriggers(page: Page): Promise<readonly string[]> {
  return page.evaluate(() => [...((window as SyncTriggersWindow).__acmeSyncTriggers ?? [])]);
}

// --- A browser of real tabs ---

/** A Chromium whose pages are tabs of one window, shown and hidden as a user's are. */
export interface RealTabs {
  /** The browser. */
  readonly browser: Browser;
  /** Its one context, whose first page is the window's first tab. */
  readonly context: BrowserContext;
  /** The context's policy watch. */
  readonly csp: TmCspWatch;
  /**
   * Opens a blank tab in the first tab's window, in front, as a user's new
   * tab opens: it hides the tab that was in front. The context's own
   * `newPage` is not for this browser: it may open its page in a window of
   * its own, where it hides no other tab.
   *
   * @returns The tab.
   */
  newTab(): Promise<Page>;
  /** Closes the browser and removes its profile. */
  close(): Promise<void>;
}

/** How long the launched Chromium may take to open its DevTools endpoint. */
const LAUNCH_TIMEOUT_MS = 30_000;

/**
 * Launches a Chromium whose pages behave as a user's tabs do, for the flows
 * about hidden tabs. A browser Playwright launches keeps every page visible
 * and unthrottled: it emulates focus in each page and turns off the
 * background throttling. So this one is started from Playwright's own
 * Chromium build, headless, with none of those switches, and attached over
 * the DevTools protocol without Playwright's defaults. Its one context's
 * pages are tabs of one window: only the tab in front is visible
 * (`bringToFront` brings one there), and a hidden tab's timers throttle as
 * Chromium throttles them, intensively after five minutes. A flow opens its
 * further tabs with {@link RealTabs.newTab}, never the context's `newPage`.
 * The context has no base URL and its API requests do not ignore the host's
 * certificate (the browser itself does), so a flow navigates by whole URLs
 * and makes its calls from the page. Each document records its visibility changes, which
 * {@link tabsShape} reports.
 *
 * @returns The browser, which the flow closes when it ends.
 */
export async function launchRealTabs(): Promise<RealTabs> {
  const profile = await mkdtemp(join(tmpdir(), 'acme-tabs-'));
  const args = [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    // The host serves the development certificate, which the browser's store does not hold.
    '--ignore-certificate-errors',
    // Playwright's own defaults that keep a test browser quiet and portable: a CI runner's
    // kernel may not offer the sandbox's namespaces, and no first-run UI, sync or keychain.
    '--no-sandbox',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-default-apps',
    '--disable-sync',
    '--password-store=basic',
    '--use-mock-keychain',
    'about:blank',
  ];
  const child = spawn(chromium.executablePath(), args, { stdio: ['ignore', 'ignore', 'pipe'] });
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  // Ends the browser, then removes its profile, which a renderer that outlives the browser for a
  // moment can still hold a file of.
  const end = async (): Promise<void> => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
    }
    await exited;
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }).catch(
      () => undefined,
    );
  };

  try {
    // --- The DevTools endpoint, which Chromium prints on its standard error ---
    const endpoint = await new Promise<string>((resolve, reject) => {
      let output = '';
      const timer = setTimeout(
        () => reject(new Error(`Chromium opened no DevTools endpoint: ${output}`)),
        LAUNCH_TIMEOUT_MS,
      );
      child.stderr.on('data', (chunk: Buffer) => {
        output += String(chunk);
        const match = /DevTools listening on (ws:\/\/\S+)/.exec(output);
        if (match) {
          clearTimeout(timer);
          resolve(match[1]!);
        }
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        reject(
          new Error(`Chromium exited (${code}) before it opened its DevTools endpoint: ${output}`),
        );
      });
    });

    // --- Attached without Playwright's defaults, so nothing emulates focus ---
    const browser = await chromium.connectOverCDP(endpoint, { noDefaults: true });
    const context = browser.contexts()[0]!;
    const csp = await tmCspWatch(context);
    await recordVisibility(context);
    // The window's first tab, which the browser opens at its start. On a busy machine it may not
    // be attached yet when the endpoint opens: a page opened then through the DevTools protocol
    // would race it, leaving two tabs of which either may end up in front. So the flow waits for
    // that tab, and brings it to the front, so it starts visible.
    const first =
      context.pages()[0] ?? (await context.waitForEvent('page', { timeout: LAUNCH_TIMEOUT_MS }));
    await first.bringToFront();
    return {
      browser,
      context,
      csp,
      newTab: async () => {
        // A page opened through the DevTools protocol goes to whichever window the browser takes
        // for its profile's last used: on the Windows runner that has sometimes been a new window,
        // where both tabs stay visible. A tab a page opens goes to that page's own window, so the
        // first tab opens each further one (without an opener, as a user's new tab has none).
        const [page] = await Promise.all([
          context.waitForEvent('page'),
          first.evaluate(() => void window.open('about:blank', '_blank', 'noopener')),
        ]);
        // The two windows by id, the window's state aside; a window id that cannot be read checks nothing.
        const [own, theirs] = (
          await Promise.all([windowOf(browser, first), windowOf(browser, page)])
        ).map((place) => /^window (\d+)/u.exec(place)?.[1]);
        if (own !== undefined && theirs !== undefined && own !== theirs) {
          throw new Error(
            `The new tab opened in window ${theirs}, not in the first tab's window ${own}.`,
          );
        }
        await page.bringToFront();
        return page;
      },
      close: async () => {
        await browser.close().catch(() => undefined);
        await end();
      },
    };
  } catch (error) {
    await end();
    throw error;
  }
}

/**
 * Whether a tab reports itself visible.
 *
 * @param page - The tab.
 * @returns Its `document.visibilityState`.
 */
export function visibility(page: Page): Promise<DocumentVisibilityState> {
  return page.evaluate(() => document.visibilityState);
}

// --- The tabs' shape, for a failed wait on a tab's visibility ---

/** The window member each document of a browser of real tabs records its visibility in. */
interface VisibilityWindow {
  /** One line a change, oldest first: the time, the event, the state and whether the document has focus. */
  __acmeVisibility?: string[];
}

/**
 * Has every document of a context record its visibility as it starts and at
 * each change, with whether it has focus, for {@link tabsShape}.
 *
 * @param context - The context, before its pages navigate.
 */
async function recordVisibility(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const record: string[] = [];
    (window as VisibilityWindow).__acmeVisibility = record;
    const line = (event: string): void => {
      const at = new Date().toISOString().slice(11, 23);
      record.push(`${at} ${event} ${document.visibilityState} focus=${document.hasFocus()}`);
    };
    line('start');
    addEventListener('visibilitychange', () => line('visibilitychange'), { capture: true });
    addEventListener('focus', () => line('focus'), { capture: true });
    addEventListener('blur', () => line('blur'), { capture: true });
  });
}

/**
 * The browser window a tab is in, by the DevTools protocol's window id, and
 * that window's state.
 *
 * @param browser - The tab's browser.
 * @param page - The tab.
 * @returns The window, as `window 3 (normal)`, or why it could not be read.
 */
async function windowOf(browser: Browser, page: Page): Promise<string> {
  try {
    const tab = await page.context().newCDPSession(page);
    const { targetInfo } = await tab.send('Target.getTargetInfo').finally(() => tab.detach());
    const root = await browser.newBrowserCDPSession();
    const { windowId, bounds } = await root
      .send('Browser.getWindowForTarget', { targetId: targetInfo.targetId })
      .finally(() => root.detach());
    return `window ${windowId} (${bounds.windowState ?? 'unknown'})`;
  } catch (error) {
    return `window id unknown (${error instanceof Error ? error.message.split('\n')[0] : String(error)})`;
  }
}

/**
 * What a browser of real tabs looks like now, for a failed wait on a tab's
 * visibility: a verdict on the first line (a window id that could not be
 * read, the tabs in more than one window, more than one tab visible in one,
 * or one window with one visible tab),
 * then a line a tab with its window, its visibility and focus, and its
 * visibility record. The verdict says which shape a failure had.
 *
 * @param tabs - The browser of real tabs.
 * @param named - The flow's tabs, by the names the report gives them.
 * @returns The report.
 */
export async function tabsShape(
  tabs: RealTabs,
  named: Readonly<Record<string, Page>>,
): Promise<string> {
  const lines = await Promise.all(
    Object.entries(named).map(async ([name, page]) => {
      const place = await windowOf(tabs.browser, page);
      const state = await page
        .evaluate(() => ({
          visibility: document.visibilityState,
          focus: document.hasFocus(),
          record: (window as VisibilityWindow).__acmeVisibility ?? [],
        }))
        .catch((error: unknown) => ({
          visibility: `unreadable (${String(error).split('\n')[0]})`,
          focus: false,
          record: [] as string[],
        }));
      return { name, place, ...state };
    }),
  );
  // Windows are counted over the ids that could be read: a tab whose id is unknown makes no window of its own.
  const unknown = lines.filter((line) => line.place.startsWith('window id unknown'));
  const windows = new Set(
    lines
      .filter((line) => !unknown.includes(line))
      .map((line) => line.place.replace(/ \(.*\)$/u, '')),
  );
  const visible = lines.filter((line) => line.visibility === 'visible').map((line) => line.name);
  const verdict =
    unknown.length > 0
      ? `Window id unknown for ${unknown.map((line) => line.name).join(', ')} (${unknown[0]!.place.slice(19, -1)}); ` +
        `${windows.size} window(s) among the others; visible: ${visible.join(', ') || 'none'}`
      : windows.size > 1
        ? `The tabs are in ${windows.size} windows; visible: ${visible.join(', ') || 'none'}`
        : visible.length > 1
          ? `The tabs share one window, but ${visible.length} are visible: ${visible.join(', ')}`
          : `The tabs share one window, and ${visible[0] ?? 'none'} alone is visible`;
  return [
    verdict,
    ...lines.map(
      (line) =>
        `${line.name}: ${line.place}, ${line.visibility}, focus=${line.focus}; ${line.record.join(' | ') || 'no record'}`,
    ),
  ].join('\n');
}

/**
 * Waits until a real tab reports a visibility; when it does not, fails with
 * the tabs' shape from {@link tabsShape} first, then the wait's own error.
 *
 * @param tabs - The browser of real tabs.
 * @param page - The tab.
 * @param state - The visibility to wait for.
 * @param named - The flow's tabs, by the names the report gives them.
 */
export async function expectVisibility(
  tabs: RealTabs,
  page: Page,
  state: DocumentVisibilityState,
  named: Readonly<Record<string, Page>>,
): Promise<void> {
  try {
    await expect.poll(() => visibility(page)).toBe(state);
  } catch (error) {
    const shape = await tabsShape(tabs, named);
    const failure = error instanceof Error ? error.message : String(error);
    throw new Error(`${shape}\n${failure}`, { cause: error });
  }
}
