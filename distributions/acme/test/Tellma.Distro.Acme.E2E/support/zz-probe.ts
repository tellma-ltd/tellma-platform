// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// TEMPORARY CI PROBE, removed before review: Chromium's trace of each test's
// page, sliced and printed when a document loses one of its own scripts to
// net::ERR_ABORTED with no newer document after it (the Linux boot stall).

import type { Browser, Page, Request } from '@playwright/test';

/** The trace categories that cover the worker's loaders, Blink's resource loads and navigations. */
export const CATEGORIES = [
  'ServiceWorker',
  'disabled-by-default-ServiceWorker',
  'blink.resource',
  'blink',
  'loading',
  'devtools.timeline',
  'navigation',
  'disabled-by-default-network',
  'CacheStorage',
];

/** One trace event. */
interface TraceEvent {
  readonly name: string;
  readonly cat: string;
  readonly ph: string;
  readonly ts: number;
  readonly dur?: number;
  readonly pid: number;
  readonly tid: number;
  readonly id?: string;
  readonly bind_id?: string;
  readonly id2?: unknown;
  readonly args?: Record<string, unknown>;
}

/**
 * The page's own account of its document and script loads.
 *
 * @param page - The page.
 * @returns One line of JSON, or why it could not be read.
 */
export async function pageFacts(page: Page): Promise<string> {
  return page
    .evaluate(() => {
      const pick = (entry: PerformanceResourceTiming) => ({
        name: entry.name.replace(location.origin, ''),
        type: entry.initiatorType,
        start: Math.round(entry.startTime),
        workerStart: Math.round(entry.workerStart),
        fetchStart: Math.round(entry.fetchStart),
        responseStart: Math.round(entry.responseStart),
        responseEnd: Math.round(entry.responseEnd),
        transfer: entry.transferSize,
        body: entry.encodedBodySize,
        status: (entry as { responseStatus?: number }).responseStatus,
        delivery: (entry as { deliveryType?: string }).deliveryType,
      });
      const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      return JSON.stringify({
        ready: document.readyState,
        boot: (window as { __tmBoot?: { state?: string } }).__tmBoot?.state ?? null,
        scripts: [...document.scripts].map((script) => `${script.type || 'classic'} ${script.src.replace(location.origin, '')}`),
        modulepreloads: document.querySelectorAll('link[rel=modulepreload]').length,
        htmlLength: document.documentElement.outerHTML.length,
        navigation: navigation
          ? {
              ...pick(navigation),
              domInteractive: Math.round(navigation.domInteractive),
              dcl: Math.round(navigation.domContentLoadedEventStart),
              load: Math.round(navigation.loadEventStart),
            }
          : null,
        resources: (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
          .filter((entry) => /\.(js|css|json)(\?|$)/.test(entry.name))
          .map(pick),
      });
    })
    .catch((error: unknown) => `unreadable: ${String(error)}`);
}

/**
 * The trace's events about the failed files, and every loading event around the first failure.
 *
 * @param buffer - The trace.
 * @param urls - The failed files.
 * @returns The lines to print.
 */
export function traceSlices(buffer: Buffer, urls: readonly string[]): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(buffer.toString('utf8'));
  } catch (error) {
    return [`unparsable trace: ${String(error)}`];
  }
  const events = (Array.isArray(parsed) ? parsed : (parsed as { traceEvents: TraceEvent[] }).traceEvents) as TraceEvent[];
  const names = new Map<string, string>();
  for (const event of events) {
    if (event.ph === 'M' && (event.name === 'process_name' || event.name === 'thread_name')) {
      const key = event.name === 'process_name' ? `${event.pid}` : `${event.pid}/${event.tid}`;
      names.set(key, String((event.args as { name?: string } | undefined)?.name ?? ''));
    }
  }
  const where = (event: TraceEvent): string =>
    `${names.get(`${event.pid}`) ?? event.pid}/${names.get(`${event.pid}/${event.tid}`) ?? event.tid}`;
  const files = urls.map((url) => new URL(url).pathname);
  const mentions = (event: TraceEvent): boolean => {
    const text = JSON.stringify(event.args ?? {});
    return files.some((file) => text.includes(file));
  };
  const timed = events.filter((event) => event.ph !== 'M' && typeof event.ts === 'number').sort((a, b) => a.ts - b.ts);

  // Blink's request ids for the failed files, from their send events, so that the events that carry
  // only an id (the finish, the priority and render-blocking changes) count as naming the file too.
  const requestIdOf = (event: TraceEvent): string | undefined =>
    (event.args?.['data'] as { requestId?: string } | undefined)?.requestId;
  const requestIds = new Set(
    timed.filter((event) => event.name === 'ResourceSendRequest' && mentions(event)).map(requestIdOf).filter((id) => id !== undefined),
  );
  const named = timed.filter((event) => mentions(event) || (requestIdOf(event) !== undefined && requestIds.has(requestIdOf(event)!)));

  // The failure's time: the failed load's finish, else the memory cache's eviction of it. ResourceLoad's
  // "outcome: Fail" is no failure: it marks a request served by an earlier resource, such as a preload.
  const fail =
    named.find(
      (event) =>
        event.name === 'ResourceFinish' && (event.args?.['data'] as { didFail?: boolean } | undefined)?.didFail === true,
    ) ?? named.find((event) => event.name === 'MemoryCache::evict');
  const anchor = fail?.ts ?? named.at(-1)?.ts ?? timed.at(-1)?.ts ?? 0;
  const show = (event: TraceEvent): string => {
    const args = JSON.stringify(event.args ?? {});
    return `${((event.ts - anchor) / 1000).toFixed(3)}ms ${event.ph} ${event.cat} ${event.name}${event.dur !== undefined ? ` dur=${(event.dur / 1000).toFixed(3)}ms` : ''} [${where(event)}]${event.id !== undefined ? ` id=${event.id}` : ''}${event.bind_id !== undefined ? ` bind=${event.bind_id}` : ''} ${args.length > 700 ? `${args.slice(0, 700)}…` : args}`;
  };
  const between = (event: TraceEvent, from: number, to: number): boolean =>
    event.ts >= anchor + from * 1000 && event.ts <= anchor + to * 1000;

  const lines = [`${timed.length} events; anchor ${fail ? fail.name : 'last mention'}`];
  lines.push(`-- events naming a failed file (${named.length}) --`);
  lines.push(...named.slice(0, 400).map(show));

  // The scopes open on the failing event's thread at the failure: a stack of trace scopes.
  if (fail) {
    const open = timed.filter(
      (event) =>
        event.pid === fail.pid &&
        event.tid === fail.tid &&
        event.ph === 'X' &&
        event.ts <= fail.ts &&
        event.ts + (event.dur ?? 0) >= fail.ts,
    );
    lines.push(`-- scopes open on the failing thread at the failure (${open.length}) --`);
    lines.push(...open.map(show));
  }

  // The flows and async ids the failed files' events carry, and every event that shares one.
  const ids = new Set(named.flatMap((event) => [event.id, event.bind_id].filter((id) => id !== undefined)));
  const flows = timed.filter((event) => (event.id !== undefined && ids.has(event.id)) || (event.bind_id !== undefined && ids.has(event.bind_id)));
  lines.push(`-- events sharing a flow or async id with them (${flows.length}) --`);
  lines.push(...flows.slice(0, 300).map(show));

  // The failing thread from 12 ms before to 2 ms after, everything but timers.
  const thread = fail
    ? timed.filter(
        (event) =>
          event.pid === fail.pid && event.tid === fail.tid && between(event, -25, 3) && !/^Timer(Remove|Install)$/.test(event.name),
      )
    : [];
  lines.push(`-- the failing thread from -25 ms to +3 ms (${thread.length}) --`);
  lines.push(...thread.slice(0, 900).map(show));

  // The service worker's own thread, from 60 ms before to 2 ms after: what its script ran and answered.
  const workerThread = timed.filter(
    (event) =>
      between(event, -90, 5) &&
      where(event).includes('ServiceWorker thread') &&
      !/^(Timer(Remove|Install)|ThrottlingURLLoader::(ThrottlingURLLoader|Start|StartNow))$/.test(event.name),
  );
  lines.push(`-- the service worker thread from -90 ms to +5 ms (${workerThread.length}) --`);
  lines.push(...workerThread.slice(0, 1500).map(show));

  // The worker's subresource loaders and the cache storage, elsewhere, from 60 ms before to 2 ms after.
  const loaders = timed.filter(
    (event) =>
      between(event, -90, 5) &&
      !where(event).includes('ServiceWorker thread') &&
      (event.cat.includes('ServiceWorker') || /CacheStorage|cache_storage|Cache::|BlobDataHandle|SideData/i.test(`${event.cat} ${event.name}`)),
  );
  lines.push(`-- worker loaders and cache storage elsewhere from -90 ms to +5 ms (${loaders.length}) --`);
  lines.push(...loaders.slice(0, 1200).map(show));
  return lines;
}

/** The probe over one test's page. */
export interface StallProbe {
  /** Stops the trace if it still runs, and prints it when the page lost a script of its own. */
  finish(label: string): Promise<void>;
}

/**
 * Starts the probe over a test's page, when PROBE_TRACE is set. The trace stops 3 s after the
 * first document the service worker answers, and the page facts are read then, while the page is open.
 *
 * @param browser - The test's browser.
 * @param page - The test's page.
 * @returns The probe, or null.
 */
export async function startStallProbe(browser: Browser, page: Page): Promise<StallProbe | null> {
  if (process.env['PROBE_TRACE'] !== '1') {
    return null;
  }
  const commits: number[] = [];
  const failures: { url: string; at: number }[] = [];
  const notes: string[] = [];
  let workerCommitAt: number | null = null;
  let trace: Buffer | null = null;
  let facts: string | null = null;
  let tracing = false;
  let stopping: Promise<void> | null = null;
  const stalled = () =>
    // A departing document's loads fail just before the next commit; the stall's have no commit after them.
    failures.filter((failure) => !commits.some((commit) => commit >= failure.at && commit - failure.at < 2_000));
  const stop = (why: string): Promise<void> => {
    stopping ??= (async () => {
      if (tracing) {
        tracing = false;
        const started = Date.now();
        trace = await browser.stopTracing().catch((error: unknown) => {
          notes.push(`stopTracing failed (${why}): ${String(error)}`);
          console.log(`PROBE stopTracing failed (${why}): ${String(error)}`);
          return null;
        });
        notes.push(`trace stopped (${why}) in ${Date.now() - started} ms: ${trace?.length ?? 0} bytes`);
      }
      if (stalled().length > 0 && !page.isClosed()) {
        facts = await pageFacts(page);
      }
    })();
    return stopping;
  };
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) {
      commits.push(Date.now());
    }
  });
  // The trace stops 3 s after the client's first script load routed through the worker: a script the
  // worker answered, a document it answered, or a script lost to net::ERR_ABORTED.
  const trigger = (what: string) => {
    if (workerCommitAt === null) {
      workerCommitAt = Date.now();
      notes.push(`first worker-routed load: ${what}`);
      setTimeout(() => void stop('3 s after the first worker-routed load'), 3_000);
    }
  };
  page.on('response', (response) => {
    const request = response.request();
    if (response.fromServiceWorker() && (request.isNavigationRequest() || request.resourceType() === 'script')) {
      trigger(`${request.resourceType()} ${response.url()}`);
    }
  });
  page.on('requestfailed', (request: Request) => {
    if (
      request.serviceWorker() === null &&
      /\.js(\?|$)/.test(request.url()) &&
      request.failure()?.errorText === 'net::ERR_ABORTED'
    ) {
      failures.push({ url: request.url(), at: Date.now() });
      trigger(`lost ${request.url()}`);
    }
  });
  try {
    // Bound to the browser, not the page, so that a test that closes its page cannot leave it recording.
    await browser.startTracing(undefined, { categories: CATEGORIES });
    tracing = true;
    // A test with no worker-routed load stops at 20 s, which keeps the trace small.
    setTimeout(() => void stop('20 s with no worker-routed load'), 20_000);
  } catch (error) {
    notes.push(`startTracing failed: ${String(error)}`);
    console.log(`PROBE startTracing failed: ${String(error)}`);
  }
  return {
    finish: async (label) => {
      await stop('the test ended');
      const lost = stalled();
      if (lost.length === 0) {
        return;
      }
      console.log(`PROBE CATCH ${label}: ${JSON.stringify(lost)}`);
      const relative = lost.map((failure) => (workerCommitAt === null ? 'n/a' : `${failure.at - workerCommitAt} ms`));
      console.log(`PROBE status ${label}: failures after the first worker-routed load: ${relative.join(', ')}; ${notes.join('; ')}`);
      console.log(`PROBE page facts ${label}: ${facts ?? 'not read (page closed or no stall when the trace stopped)'}`);
      if (trace !== null) {
        let lines: string[];
        try {
          lines = traceSlices(trace, lost.map((failure) => failure.url));
        } catch (error) {
          lines = [`slicing failed: ${String(error)}`];
        }
        for (const line of lines) {
          console.log(`PROBE trace ${label}: ${line}`);
        }
      }
    },
  };
}
