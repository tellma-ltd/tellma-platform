// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// TEMPORARY CI PROBE, removed before review. It repeats the shape of the Linux
// boot stall (a warm-up, then the first document the worker answers) and, when
// that document loses a script to net::ERR_ABORTED, prints what Chromium's own
// trace and the page's timing say about it.

import type { Page, Request } from '@playwright/test';
import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { readPageReport, test } from '../support/acme';

/** The trace categories that cover the worker's loaders, Blink's resource loads and navigations. */
const CATEGORIES = [
  'ServiceWorker',
  'disabled-by-default-ServiceWorker',
  'blink.resource',
  'loading',
  'devtools.timeline',
  'navigation',
  'blink',
  'content',
  'disabled-by-default-network',
  'netlog',
  'disabled-by-default-netlog',
  'toplevel',
  'toplevel.flow',
  'v8.execute',
  'CacheStorage',
  'disabled-by-default-CacheStorage',
  'storage',
  'Blob',
];

/** The routes a flow goes to after its warm-up, as the stalled tests did. */
const TARGETS = ['/1/customers', '/1/centers', '/1'];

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

const tracing = process.env['PROBE_TRACE'] === '1';

test.describe('stall probe @stallprobe', () => {
  test.describe.configure({ retries: 0 });

  for (let index = 0; index < TARGETS.length; index++) {
    const target = TARGETS[index]!;
    test(`warm-up then the first worker-answered document at ${target}`, async ({
      page,
      cast,
      browser,
    }, testInfo) => {
      test.setTimeout(90_000);
      const iteration = `${testInfo.project.name} #${testInfo.repeatEachIndex} ${target}`;
      await signInAs(page, cast.user);
      await warmUp(page, '/1');

      // --- Arm: the failures of the next document's own requests, after its commit ---
      let committed = false;
      const failures: { url: string; error: string; at: number; timing: unknown }[] = [];
      const started = Date.now();
      page.on('framenavigated', (frame) => {
        if (frame === page.mainFrame()) {
          committed = true;
        }
      });
      page.on('requestfailed', (request: Request) => {
        if (committed && request.serviceWorker() === null && /\.js(\?|$)/.test(request.url())) {
          failures.push({
            url: request.url(),
            error: request.failure()?.errorText ?? '?',
            at: Date.now() - started,
            timing: request.timing(),
          });
        }
      });

      if (tracing) {
        await browser.startTracing(page, { categories: CATEGORIES });
      }
      try {
        await page.goto(target).catch(() => undefined);
        // The family's burst comes within 60 ms of the commit; a second covers a starved runner.
        await page.waitForTimeout(1_500);
      } finally {
        const trace = tracing ? await browser.stopTracing().catch(() => null) : null;
        if (failures.length === 0) {
          // The worker's slowest answer to a script of this document: the stall's enabling condition.
          const slowest = await page
            .evaluate(() =>
              (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
                .filter((entry) => entry.name.endsWith('.js') && entry.startTime < 400 && entry.responseStart > 0)
                .map((entry) => [Math.round(entry.responseStart - entry.startTime), entry.name.replace(location.origin, '')] as const)
                .sort((a, b) => b[0] - a[0])
                .slice(0, 3),
            )
            .catch(() => []);
          console.log(`PROBE ok ${iteration} slowest=${JSON.stringify(slowest)}`);
        } else {
          console.log(`PROBE CATCH ${iteration}: ${JSON.stringify(failures)}`);
          console.log(`PROBE page facts ${iteration}: ${await pageFacts(page)}`);
          if (trace !== null) {
            for (const line of traceSlices(trace, failures.map((failure) => failure.url))) {
              console.log(`PROBE trace ${iteration}: ${line}`);
            }
          }
          console.log(`PROBE page watch ${iteration}:\n${await readPageReport(page)}`);
        }
      }
    });
  }
});

/**
 * The page's own account of its document and script loads.
 *
 * @param page - The page.
 * @returns One line of JSON, or why it could not be read.
 */
async function pageFacts(page: Page): Promise<string> {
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
function traceSlices(buffer: Buffer, urls: readonly string[]): string[] {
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

  // The failure's time: the first event that names a failed file with a failed outcome.
  const named = timed.filter(mentions);
  const failedOutcome = (event: TraceEvent): boolean =>
    event.args?.['outcome'] === 'Fail' ||
    (event.name === 'ResourceFinish' && (event.args?.['data'] as { didFail?: boolean } | undefined)?.didFail === true);
  const fail = named.find(failedOutcome);
  const anchor = fail?.ts ?? named.at(-1)?.ts ?? timed.at(-1)?.ts ?? 0;
  const show = (event: TraceEvent): string => {
    const args = JSON.stringify(event.args ?? {});
    return `${((event.ts - anchor) / 1000).toFixed(3)}ms ${event.ph} ${event.cat} ${event.name}${event.dur !== undefined ? ` dur=${(event.dur / 1000).toFixed(3)}ms` : ''} [${where(event)}]${event.id !== undefined ? ` id=${event.id}` : ''}${event.bind_id !== undefined ? ` bind=${event.bind_id}` : ''} ${args.length > 700 ? `${args.slice(0, 700)}…` : args}`;
  };
  const between = (event: TraceEvent, from: number, to: number): boolean =>
    event.ts >= anchor + from * 1000 && event.ts <= anchor + to * 1000;

  const lines = [`${timed.length} events; anchor ${fail ? `${fail.name} failed` : 'last mention'}`];
  lines.push(`-- events naming a failed file (${named.length}) --`);
  lines.push(...named.slice(0, 250).map(show));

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
          event.pid === fail.pid && event.tid === fail.tid && between(event, -12, 2) && !/^Timer(Remove|Install)$/.test(event.name),
      )
    : [];
  lines.push(`-- the failing thread from -12 ms to +2 ms (${thread.length}) --`);
  lines.push(...thread.slice(0, 900).map(show));

  // The service worker's own thread, from 60 ms before to 2 ms after: what its script ran and answered.
  const workerThread = timed.filter(
    (event) =>
      between(event, -60, 2) &&
      where(event).includes('ServiceWorker thread') &&
      !/^(Timer(Remove|Install)|ThrottlingURLLoader::(ThrottlingURLLoader|Start|StartNow))$/.test(event.name),
  );
  lines.push(`-- the service worker thread from -60 ms to +2 ms (${workerThread.length}) --`);
  lines.push(...workerThread.slice(0, 1500).map(show));

  // The worker's subresource loaders and the cache storage, elsewhere, from 60 ms before to 2 ms after.
  const loaders = timed.filter(
    (event) =>
      between(event, -60, 2) &&
      !where(event).includes('ServiceWorker thread') &&
      (event.cat.includes('ServiceWorker') || /CacheStorage|cache_storage|Cache::|BlobDataHandle|SideData/i.test(`${event.cat} ${event.name}`)),
  );
  lines.push(`-- worker loaders and cache storage elsewhere from -60 ms to +2 ms (${loaders.length}) --`);
  lines.push(...loaders.slice(0, 1200).map(show));
  return lines;
}
