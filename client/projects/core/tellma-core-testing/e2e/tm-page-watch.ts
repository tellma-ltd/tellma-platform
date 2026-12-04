// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type {
  CDPSession,
  ConsoleMessage,
  Frame,
  Page,
  Request,
  Response,
  Worker,
} from '@playwright/test';

import { tmStoredDocs } from './tm-app';
import {
  type TmDevtoolsFailure,
  type TmFailedDocument,
  type TmPageEvent,
  type TmPendingRequest,
  tmDevtoolsFailureLine,
  tmPageGone,
  tmPageReport,
  tmTelemetryItems,
} from './tm-page-report';

// The page watch: a recorder a suite installs on a test's page before the
// test runs, whose report the suite prints when the test fails. A rare
// failure on a CI runner leaves only its log behind, so the report says
// what the page and its context's service worker did (navigations, loads,
// errors, failed and unanswered requests, the app's own telemetry) and what
// the page, the store and the worker held at the end.

/** A watch over a page and its context's service worker. */
export interface TmPageWatch {
  /**
   * Reads the page, the store (timing the read) and the worker, then
   * dispatches a `pagehide` in the page so the app sends the telemetry it
   * holds, waits for it a short while, and writes the report with what the
   * watch recorded. Each read gives up after a few seconds, so a stuck page
   * still gets its report, in about 22 s at most. The `pagehide` makes the
   * app act as if the page were going away, so a report is meant for a page
   * whose test has ended. A page already closed, or gone from the app to a
   * page of no origin such as `about:blank`, is not read: the report says
   * so, and holds what the watch recorded. Report before a hook leaves the
   * page.
   *
   * @returns The report, in plain text lines.
   */
  report(): Promise<string>;
  /** Stops recording; a later report keeps what was recorded until then. */
  stop(): void;
}

/** How long one read of the page may take before the report says it did not answer. */
const PROBE_TIMEOUT_MS = 5_000;

/** How long the report waits for the telemetry the app sends on the watch's pagehide. */
const TELEMETRY_WAIT_MS = 2_000;

/** The path the app posts its telemetry batches to, under a tenant or not. */
const TELEMETRY_PATH = /\/api\/client-telemetry$/;

/** What the page's document says about itself, as the report reads it. */
interface TmDocumentFacts {
  /** The document's ready state. */
  readonly ready: DocumentReadyState;
  /** The boot script's decision, or `null` before the script ran. */
  readonly boot: string | null;
  /** Whether the boot script found the launch cold. */
  readonly cold: boolean | null;
  /** The controlling worker's script URL, or `null`. */
  readonly controller: string | null;
  /** How many elements the app's root holds: none before the app rendered. */
  readonly rendered: number | null;
  /** The start of the page's visible text. */
  readonly text: string;
  /** The boot record as local storage holds it. */
  readonly record: string | null;
}

/**
 * Starts watching a page: from now on, the watch records the page's
 * navigations, loads, console errors and warnings, page errors and crash,
 * and every request of the page's context, its service worker's included,
 * with the failed ones, the ones answered 400 or above, and the telemetry
 * the app posts. In Chromium it also records what the DevTools protocol
 * says of each failed request (its document's loader, whether that loader
 * cancelled it, and who had begun to answer), each document request's
 * loader, and each change in the service worker's running state. Install it
 * before the test's first navigation.
 *
 * @param page - The page.
 * @returns The watch.
 */
export function tmWatchPage(page: Page): TmPageWatch {
  const context = page.context();
  const started = Date.now();
  const since = (): number => Date.now() - started;
  const events: TmPageEvent[] = [];
  const pending = new Map<Request, TmPendingRequest>();
  // Who waits for the app's next telemetry post: the report, after it asked the app to send.
  const telemetryWaiters: (() => void)[] = [];
  const record = (text: string, commit = false): void => {
    events.push(commit ? { at: since(), text, commit } : { at: since(), text });
  };
  // The page's document: 0 for the one the watch started on, one more each
  // time a navigation request of the main frame commits. A request is counted
  // under the document current when it was sent, so the report can tell the
  // requests an earlier document left behind, which may never end.
  let documentNumber = 0;
  // Whether a navigation request of the main frame is on its way to commit.
  let navigating = false;
  const mainFrameNavigation = (request: Request): boolean => {
    if (!request.isNavigationRequest()) {
      return false;
    }
    try {
      return request.frame() === page.mainFrame();
    } catch {
      // A request with no frame of its own, such as the worker's.
      return false;
    }
  };

  // Who sent a request: the worker, the watched page, or another page of the context.
  const sender = (request: Request): string => {
    if (request.serviceWorker() !== null) {
      return ' (by the worker)';
    }
    try {
      return request.frame().page() === page ? '' : ' (by another page)';
    } catch {
      // A request with no frame of its own.
      return '';
    }
  };

  // --- The page's own life: navigations of its main frame, loads, errors, a crash ---
  const navigated = (frame: Frame): void => {
    if (frame === page.mainFrame()) {
      // A navigation request that commits brings a new document; a same-document navigation has none.
      const commit = navigating;
      if (navigating) {
        navigating = false;
        documentNumber++;
      }
      record(`navigated to ${frame.url()}`, commit);
    }
  };
  const loaded = (): void => record('load');
  const parsed = (): void => record('DOMContentLoaded');
  const logged = (message: ConsoleMessage): void => {
    if (message.type() === 'error' || message.type() === 'warning') {
      record(`console.${message.type()}: ${message.text()}`);
    }
  };
  const threw = (error: Error): void => record(`page error: ${error.message}`);
  const crashed = (): void => record('the page crashed');
  const closed = (): void => record('the page closed');

  // --- The context's requests: every one is pending until it finishes or fails ---
  const workerStarted = (worker: Worker): void => record(`service worker started: ${worker.url()}`);
  const sent = (request: Request): void => {
    pending.set(request, {
      at: since(),
      method: request.method(),
      url: request.url(),
      worker: request.serviceWorker() !== null,
      document: documentNumber,
    });
    if (mainFrameNavigation(request)) {
      navigating = true;
    }
    if (request.isNavigationRequest()) {
      record(`navigation request: ${request.method()} ${request.url()}${sender(request)}`);
    }
    // The app's telemetry tells what it saw: a store in memory, a broken worker cache, a chunk that did not load.
    if (TELEMETRY_PATH.test(new URL(request.url()).pathname)) {
      for (const item of tmTelemetryItems(request.postData())) {
        record(`telemetry: ${item}`);
      }
      for (const resolve of telemetryWaiters.splice(0)) {
        resolve();
      }
    }
  };
  const answered = (response: Response): void => {
    const request = response.request();
    if (response.status() >= 400 || request.isNavigationRequest()) {
      const source = response.fromServiceWorker() ? ' (answered by the worker)' : '';
      record(
        `answered ${response.status()}: ${request.method()} ${request.url()}${sender(request)}${source}`,
      );
    }
  };
  const finished = (request: Request): void => {
    pending.delete(request);
  };
  const failed = (request: Request): void => {
    pending.delete(request);
    // A navigation that failed commits nothing: the document stays.
    if (mainFrameNavigation(request)) {
      navigating = false;
    }
    record(
      `failed (${request.failure()?.errorText ?? 'no reason given'}): ${request.method()} ${request.url()}${sender(request)}`,
    );
  };

  page.on('framenavigated', navigated);
  page.on('load', loaded);
  page.on('domcontentloaded', parsed);
  page.on('console', logged);
  page.on('pageerror', threw);
  page.on('crash', crashed);
  page.on('close', closed);
  context.on('serviceworker', workerStarted);
  context.on('request', sent);
  context.on('response', answered);
  context.on('requestfinished', finished);
  context.on('requestfailed', failed);
  const devtools = watchDevtools(page, record);

  const stop = (): void => {
    page.off('framenavigated', navigated);
    page.off('load', loaded);
    page.off('domcontentloaded', parsed);
    page.off('console', logged);
    page.off('pageerror', threw);
    page.off('crash', crashed);
    page.off('close', closed);
    context.off('serviceworker', workerStarted);
    context.off('request', sent);
    context.off('response', answered);
    context.off('requestfinished', finished);
    context.off('requestfailed', failed);
    void devtools.then((session) => session?.detach()).catch(() => undefined);
  };

  return {
    stop,
    report: async () => {
      // The requests unanswered so far: the report's own reads below are not the test's.
      const elapsed = since();
      const waiting = [...pending.values()];
      const current = documentNumber;
      const state: string[] = [`url: ${page.url()}`];

      // --- A page that is closed or has left the app: nothing of its own is left to read ---
      // The suite reports before a hook leaves the page; a report that comes too late says why it
      // read nothing, and keeps what the watch recorded.
      const gone = tmPageGone(page.isClosed(), page.url());
      if (gone !== null) {
        state.push(
          `${gone}, so its document, the store and the worker were not read`,
          `service workers: ${
            context
              .serviceWorkers()
              .map((worker) => worker.url())
              .join(', ') || 'none'
          }`,
        );
        return tmPageReport({
          elapsed,
          state,
          worker: 'not asked: the page had gone',
          document: current,
          pending: waiting,
          events: [...events],
        });
      }

      // --- The document: the boot's decision, the worker in control, what rendered ---
      const facts = await within(() =>
        page.evaluate((): TmDocumentFacts => {
          const boot = (window as { __tmBoot?: { state?: string; cold?: boolean } }).__tmBoot;
          let stored: string | null = null;
          try {
            stored = localStorage.getItem('tm.boot');
          } catch {
            // Storage refused: the record reads as missing.
          }
          return {
            ready: document.readyState,
            boot: boot?.state ?? null,
            cold: boot?.cold ?? null,
            controller: navigator.serviceWorker?.controller?.scriptURL ?? null,
            rendered: document.querySelector('tm-app')?.childElementCount ?? null,
            text: (document.body?.innerText ?? '').slice(0, 400),
            record: stored,
          };
        }),
      );
      if (typeof facts === 'string') {
        state.push(`document: ${facts}`);
      } else {
        state.push(
          `document: ${facts.ready}; boot ${facts.boot ?? 'not run'}${facts.cold === null ? '' : facts.cold ? ' (cold)' : ' (warm)'}; app root children ${facts.rendered ?? 'none'}`,
          `controller: ${facts.controller ?? 'none'}`,
          `boot record: ${facts.record ?? 'none'}`,
          `visible text: ${facts.text || '(none)'}`,
        );
      }
      // The context's running workers need no page: they tell "a worker that does not control the page" from "no worker".
      const workers = context.serviceWorkers().map((worker) => worker.url());
      state.push(`service workers: ${workers.length > 0 ? workers.join(', ') : 'none'}`);

      // --- The store: each partition and its documents, and how long the read took ---
      // The app gives up on an open that takes 3 s and runs in memory, so a slow open is evidence in itself.
      const reading = Date.now();
      const docs = await within(() => tmStoredDocs(page));
      const took = `read in ${Date.now() - reading} ms`;
      if (typeof docs === 'string') {
        state.push(`store (${took}): ${docs}`);
      } else {
        const partitions = new Map<string, string[]>();
        for (const [partition, name] of docs) {
          partitions.set(partition, [...(partitions.get(partition) ?? []), name]);
        }
        state.push(
          partitions.size === 0
            ? `store (${took}): no documents`
            : `store (${took}): ${[...partitions].map(([partition, names]) => `${partition} [${names.join(', ')}]`).join('; ')}`,
        );
      }

      // --- The worker's own account, asked through the page ---
      // A document that did not answer is asked anyway: a stuck page is when the worker's account matters most.
      const worker =
        typeof facts !== 'string' && facts.controller === null
          ? 'not asked: no worker controls the page'
          : `${typeof facts === 'string' ? 'the document did not answer; asked anyway: ' : ''}${await within(
              () =>
                page.evaluate(async (timeout) => {
                  const response = await fetch('/ngsw/state', {
                    signal: AbortSignal.timeout(timeout),
                  });
                  return response.text();
                }, PROBE_TIMEOUT_MS),
            )}`;

      // --- The app's queued telemetry: a synthetic pagehide sends it, and the watch waits a while ---
      // An event such as the store's fall to memory waits up to 30 s in the app's
      // queue; a pagehide sends it at once. Recording goes on until it shows.
      const sentTelemetry = new Promise<void>((resolve) => telemetryWaiters.push(resolve));
      const hidden = await within(() =>
        page.evaluate(() => {
          window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
          return true;
        }),
      );
      if (hidden === true) {
        record('the watch dispatched a pagehide, so the app sends its queued telemetry');
        await Promise.race([sentTelemetry, delay(TELEMETRY_WAIT_MS)]);
      } else {
        record(`the watch could not dispatch a pagehide: ${hidden}`);
      }

      return tmPageReport({
        elapsed,
        state,
        worker,
        document: current,
        pending: waiting,
        events: [...events],
      });
    },
  };
}

/**
 * Waits.
 *
 * @param ms - How long.
 * @returns A promise that settles once the time has passed.
 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Runs one read of the page, and gives up after a few seconds.
 *
 * @param read - The read.
 * @returns What it read, or a line that says why it read nothing.
 */
async function within<T>(read: () => Promise<T>): Promise<T | string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<string>((resolve) => {
    timer = setTimeout(
      () => resolve(`no answer in ${PROBE_TIMEOUT_MS / 1_000} s`),
      PROBE_TIMEOUT_MS,
    );
  });
  try {
    return await Promise.race([
      read().catch((error: unknown) => `unreadable: ${String(error).split('\n')[0]}`),
      late,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * In Chromium, records what its DevTools protocol says that Playwright's
 * events do not: each failed request's document loader and whether that
 * document was still the page's, had been replaced by a newer one, or had
 * lost its frame; whether an answer had begun, where the service worker took
 * it from, and how many bytes of its body had arrived; each document request's
 * loader, each document the page commits, and each navigation the page asks
 * for; and each change in the running state of the context's service worker
 * versions, with the errors they report. In another engine it records
 * nothing.
 *
 * @param page - The watched page.
 * @param record - Records one line of the watch's events.
 * @returns The protocol session once it listens, or `null` in another engine or when it could not attach.
 */
async function watchDevtools(
  page: Page,
  record: (text: string) => void,
): Promise<CDPSession | null> {
  if (page.context().browser()?.browserType().name() !== 'chromium') {
    return null;
  }
  let session: CDPSession;
  try {
    session = await page.context().newCDPSession(page);
  } catch {
    // The page closed before the session attached: nothing is left to watch.
    return null;
  }

  // --- The page's document: its loader, and when each one was replaced or the frame detached ---
  // The times are when the watch heard of each change, in the order the
  // protocol sent them, so a failure is placed after or before each change.
  let mainFrame: string | null = null;
  let current: string | null = null;
  let detachedAt: number | null = null;
  const replaced = new Map<string, { readonly by: string; readonly at: number }>();
  const commit = (frame: string, loader: string): void => {
    mainFrame = frame;
    if (current !== null && current !== loader) {
      replaced.set(current, { by: loader, at: Date.now() });
    }
    current = loader;
    detachedAt = null;
  };
  const seed = (frame: string, loader: string): void => {
    if (current === null) {
      commit(frame, loader);
    }
  };
  const documentOf = (loader: string): TmFailedDocument => {
    const replacement = replaced.get(loader);
    if (replacement !== undefined) {
      return { state: 'replaced', by: replacement.by, before: Date.now() - replacement.at };
    }
    if (loader !== current) {
      return { state: 'unseen' };
    }
    return detachedAt === null
      ? { state: 'current' }
      : { state: 'detached', before: Date.now() - detachedAt };
  };
  session.on('Page.frameNavigated', (event) => {
    // Only the main frame's documents: a subframe has a parent.
    if (event.frame.parentId === undefined && event.frame.loaderId !== current) {
      commit(event.frame.id, event.frame.loaderId);
      record(`devtools: the page's document is now loader ${event.frame.loaderId} (${event.type})`);
    }
  });
  session.on('Page.frameDetached', (event) => {
    if (event.frameId === mainFrame) {
      detachedAt = Date.now();
      record(`devtools: the page's frame detached (${event.reason})`);
    }
  });
  session.on('Page.frameRequestedNavigation', (event) => {
    if (event.frameId === mainFrame) {
      record(
        `devtools: the page asked to navigate to ${event.url} (${event.reason}, ${event.disposition})`,
      );
    }
  });

  // --- Requests: what each was sent by and answered with, and the bytes received, kept until it ends ---
  const sent = new Map<string, { readonly url: string; readonly loader: string }>();
  const answered = new Map<string, NonNullable<TmDevtoolsFailure['response']>>();
  const received = new Map<string, number>();
  session.on('Network.requestWillBeSent', (event) => {
    sent.set(event.requestId, { url: event.request.url, loader: event.loaderId });
    if (event.type === 'Document') {
      record(`devtools: document request ${event.request.url} with loader ${event.loaderId}`);
    }
  });
  session.on('Network.responseReceived', (event) => {
    answered.set(event.requestId, {
      status: event.response.status,
      workerSource: event.response.fromServiceWorker
        ? (event.response.serviceWorkerResponseSource ?? 'an unnamed source')
        : null,
    });
  });
  session.on('Network.dataReceived', (event) => {
    received.set(event.requestId, (received.get(event.requestId) ?? 0) + event.dataLength);
  });
  const ended = (requestId: string): void => {
    sent.delete(requestId);
    answered.delete(requestId);
    received.delete(requestId);
  };
  session.on('Network.loadingFinished', (event) => ended(event.requestId));
  session.on('Network.loadingFailed', (event) => {
    // The protocol's `canceled` flag only restates `net::ERR_ABORTED`, so the
    // line gives what does tell a cancel from a cut body: the document's fate
    // and the bytes that had arrived.
    const request = sent.get(event.requestId);
    record(
      tmDevtoolsFailureLine({
        url: request?.url ?? `request ${event.requestId}`,
        errorText: event.errorText,
        blockedReason: event.blockedReason ?? null,
        loader: request?.loader ?? null,
        document: request === undefined ? null : documentOf(request.loader),
        response: answered.get(event.requestId) ?? null,
        bytes: received.get(event.requestId) ?? 0,
      }),
    );
    ended(event.requestId);
  });

  // --- The service worker: each version's state as it changes, and the errors it reports ---
  const states = new Map<string, string>();
  session.on('ServiceWorker.workerVersionUpdated', (event) => {
    for (const version of event.versions) {
      const state = `${version.status}, ${version.runningStatus}`;
      if (states.get(version.versionId) !== state) {
        states.set(version.versionId, state);
        record(`devtools: worker version ${version.versionId} (${version.scriptURL}): ${state}`);
      }
    }
  });
  session.on('ServiceWorker.workerErrorReported', (event) => {
    const error = event.errorMessage;
    record(
      `devtools: worker error: ${error.errorMessage} at ${error.sourceURL}:${error.lineNumber}`,
    );
  });

  // Each domain on its own: one an engine build lacks leaves the other's lines.
  const [, , pageDomain] = await Promise.allSettled([
    session.send('Network.enable'),
    session.send('ServiceWorker.enable'),
    session.send('Page.enable'),
  ]);
  // The document the page showed when the session attached, unless a newer one has committed since.
  if (pageDomain.status === 'fulfilled') {
    const tree = await session.send('Page.getFrameTree').catch(() => null);
    if (tree !== null) {
      seed(tree.frameTree.frame.id, tree.frameTree.frame.loaderId);
    }
  }
  return session;
}
