// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// TEMPORARY CI PROBE, removed before review. Each worker's browser records a
// Chromium trace into a ring buffer for as long as the worker lives. When a
// watched page loses a script of its current document to net::ERR_ABORTED
// with no answer begun, and no navigation or close explains it, the probe
// ends the trace, writes it beside the page's own log, and starts the trace
// again. Nothing is written for a run with no such loss.

import { createWriteStream, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Browser, BrowserContext, CDPSession, Page, TestInfo } from '@playwright/test';

/** Whether the probe runs: only the probe's workflow sets it. */
const ENABLED = process.env['TELLMA_PROBE'] === '1';

/**
 * The probe's arm: `trace` records the ring and writes it for a catch; `detect` only counts
 * catches; `route` counts them with a context route installed first in every context, so the
 * protocol's request interception is on for the context's whole life and no later route turns it on.
 */
export const PROBE_MODE = ENABLED ? (process.env['TELLMA_PROBE_MODE'] ?? 'trace') : 'off';

/** Where the probe writes, under the suite's artifacts (Playwright runs in the package's folder). */
const DIR = join(process.cwd(), '.artifacts', 'probe');

/** The ring buffer's size: about a minute of these categories on a busy runner. */
const RING_KB = Number(process.env['TELLMA_PROBE_RING_KB'] ?? 160 * 1024);

/** The most traces one worker process writes, and one job. */
const MAX_PER_WORKER = 4;
const MAX_PER_JOB = Number(process.env['TELLMA_PROBE_MAX_TRACES'] ?? 10);

/** How long after a loss the probe waits for a navigation or a close that explains it. */
const VERDICT_MS = 1_200;

/** How long after a loss the trace keeps recording, so it holds what followed. */
const AFTER_MS = 1_500;

/** The trace categories: the worker's loaders, Blink's loads, navigations, tasks, Mojo messages and closed pipes, protocol commands, and the network log. */
const CATEGORIES = [
  'ServiceWorker',
  'loading',
  'navigation',
  'blink',
  'blink.resource',
  'blink.user_timing',
  'content',
  'devtools',
  'devtools.timeline',
  'toplevel',
  'toplevel.flow',
  'mojom',
  'mojom.flow',
  'ipc',
  'netlog',
  'disabled-by-default-network',
];

/** A script of the page's current document that failed with no answer begun. */
const LOST =
  /^devtools: failed \(net::ERR_ABORTED\): (\S+\.js)(?:\?\S*)?; sent by document loader [0-9A-F]+, still the page's document; no answer had begun/;

/** A new document of the page. */
const COMMIT = /^devtools: the page's document is now loader /;

/** One line of a page's log. */
interface Line {
  /** When, by `Date.now()`. */
  readonly at: number;
  /** What. */
  readonly text: string;
}

/** What the probe keeps of one watched page. */
interface PageLog {
  /** The test's title, project and repeat. */
  readonly title: string;
  /** The test's title alone: a test whose catch this worker already traced is not traced again. */
  readonly test: string;
  /** Every line the page watch and the probe recorded. */
  readonly lines: Line[];
  /** Where in `lines` each new document committed. */
  readonly commits: number[];
  /** When the page closed. */
  closedAt: number | null;
  /** The losses waiting for their verdict. */
  burst: { readonly at: number; readonly url: string }[] | null;
}

const LOGS = new WeakMap<Page, PageLog>();

/** The worker's browser session, while it records. */
let session: CDPSession | null = null;
let workerIndex = -1;
let written = 0;
let caught = 0;

/** The tests whose catch this worker already traced. */
const traced = new Set<string>();

/** Since when the ring records, by `Date.now()`: it holds nothing older. */
let recordingSince = Number.POSITIVE_INFINITY;

/** The trace writes, one at a time: a second catch waits for the first one's trace to be written. */
let writes: Promise<void> = Promise.resolve();

/** Everything the probe still has to finish: verdicts and trace writes. */
const busy = new Set<Promise<void>>();

/**
 * Waits.
 *
 * @param ms - How long.
 * @returns A promise that settles then.
 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Starts the trace in the worker's browser.
 *
 * @returns A promise that settles once it records, or failed to.
 */
async function startTrace(): Promise<void> {
  if (session === null) {
    return;
  }
  try {
    await session.send('Tracing.start', {
      transferMode: 'ReturnAsStream',
      streamFormat: 'json',
      streamCompression: 'gzip',
      traceConfig: {
        recordMode: 'recordContinuously',
        traceBufferSizeInKb: RING_KB,
        includedCategories: CATEGORIES,
      },
    });
    recordingSince = Date.now();
    await session.send('Tracing.recordClockSyncMarker', {
      syncId: `probe-start-w${workerIndex}-${recordingSince}`,
    });
  } catch (error) {
    console.log(`PROBE trace start failed [worker ${workerIndex}]: ${String(error)}`);
  }
}

/**
 * Ends the trace and writes it to a file, or drops it.
 *
 * @param file - The file, or `null` to drop the trace.
 * @returns A promise that settles once the trace is written or dropped.
 */
async function endTrace(file: string | null): Promise<void> {
  const current = session;
  if (current === null) {
    return;
  }
  try {
    const complete = new Promise<{ stream?: string; dataLossOccurred: boolean }>((resolve) => {
      current.once('Tracing.tracingComplete', resolve);
    });
    await current.send('Tracing.end');
    const { stream, dataLossOccurred } = await complete;
    if (stream === undefined) {
      return;
    }
    if (file !== null) {
      const out = createWriteStream(file);
      let bytes = 0;
      for (;;) {
        const chunk = await current.send('IO.read', { handle: stream, size: 4 * 1024 * 1024 });
        const data = Buffer.from(chunk.data, chunk.base64Encoded ? 'base64' : 'utf8');
        bytes += data.length;
        if (!out.write(data)) {
          await new Promise<void>((resolve) => out.once('drain', () => resolve()));
        }
        if (chunk.eof) {
          break;
        }
      }
      await new Promise<void>((resolve) => out.end(() => resolve()));
      console.log(
        `PROBE trace written [worker ${workerIndex}]: ${file} (${bytes} bytes${dataLossOccurred ? ', ring wrapped' : ''})`,
      );
    }
    await current.send('IO.close', { handle: stream });
  } catch (error) {
    console.log(`PROBE trace end failed [worker ${workerIndex}]: ${String(error)}`);
  }
}

/**
 * Starts the probe in a worker: its browser records from now on.
 *
 * @param browser - The worker's browser.
 * @param index - The worker's index.
 * @returns A promise that settles once the trace records.
 */
export async function probeStart(browser: Browser, index: number): Promise<void> {
  if (!ENABLED || browser.browserType().name() !== 'chromium') {
    return;
  }
  workerIndex = index;
  mkdirSync(DIR, { recursive: true });
  if (PROBE_MODE !== 'trace') {
    return;
  }
  try {
    session = await browser.newBrowserCDPSession();
  } catch (error) {
    console.log(`PROBE no browser session [worker ${index}]: ${String(error)}`);
    return;
  }
  await startTrace();
}

/**
 * Stops the probe in a worker: it finishes its writes and drops the trace.
 *
 * @returns A promise that settles once the trace has ended.
 */
export async function probeStop(): Promise<void> {
  await probeSettled();
  // The browser closes next and drops the ring with it: ending the trace here would only spend the conversion.
  session = null;
}

/**
 * Waits for the verdicts and trace writes the probe has in hand.
 *
 * @returns A promise that settles once none is left.
 */
export async function probeSettled(): Promise<void> {
  while (busy.size > 0) {
    await Promise.allSettled([...busy]);
  }
}

/**
 * Keeps a task until it ends, so the worker waits for it.
 *
 * @param task - The task.
 */
function keep(task: Promise<void>): void {
  const kept = task
    .catch((error: unknown) => console.log(`PROBE task failed: ${String(error)}`))
    .finally(() => busy.delete(kept));
  busy.add(kept);
}

/**
 * Records one line of a page: the page watch calls it for each of its events.
 *
 * @param page - The page.
 * @param text - The line.
 */
function note(page: Page, text: string): void {
  const log = LOGS.get(page);
  if (log === undefined) {
    return;
  }
  const at = Date.now();
  const index = log.lines.push({ at, text }) - 1;
  if (process.env['TELLMA_PROBE_DEBUG'] === '1') {
    console.log(`PROBE dbg ${at} ${text.slice(0, 300)}`);
  }
  if (COMMIT.test(text)) {
    log.commits.push(index);
    return;
  }
  const lost = LOST.exec(text);
  if (lost === null) {
    return;
  }
  if (log.burst !== null) {
    log.burst.push({ at, url: lost[1]! });
    return;
  }
  // The first loss of a burst: mark the trace now, and judge the burst once what follows is known.
  const burst = (log.burst = [{ at, url: lost[1]! }]);
  void session
    ?.send('Tracing.recordClockSyncMarker', { syncId: `probe-loss-w${workerIndex}-${at}` })
    .catch(() => undefined);
  keep(
    (async () => {
      await delay(VERDICT_MS);
      log.burst = null;
      // A navigation that commits after the loss, or a page that closes with it, cancels a document's loads by
      // design. The watch hears a departing document's losses before the commit that caused them, in one session's
      // order, so a commit recorded before the loss never explains it.
      const navigated = log.commits.some((commit) => commit > index);
      // A page that closed by now took its document's loads with it.
      const closed = log.closedAt !== null;
      if (navigated || closed) {
        return;
      }
      await capture(log, burst);
    })(),
  );
}

/**
 * Writes a catch: the page's log, and the trace when the caps allow.
 *
 * @param log - The page's log.
 * @param burst - The losses.
 * @returns A promise that settles once both are written and the trace records again.
 */
async function capture(
  log: PageLog,
  burst: readonly { readonly at: number; readonly url: string }[],
): Promise<void> {
  const id = `w${workerIndex}-${++caught}-${burst[0]!.at}`;
  console.log(
    `PROBE CATCH ${id} ${log.title}: ${burst.map((loss) => `${loss.url}@${loss.at}`).join(', ')}`,
  );
  const first = burst[0]!.at;
  for (const line of log.lines.filter((entry) => entry.at >= first - 15_000)) {
    console.log(`PROBE log ${id} ${line.at - first}ms ${line.text}`);
  }
  // The trace keeps recording a little, so it holds what followed the loss.
  await delay(Math.max(0, first + AFTER_MS - Date.now()));
  writeFileSync(
    join(DIR, `catch-${id}.json`),
    JSON.stringify({ id, title: log.title, worker: workerIndex, burst, lines: log.lines }, null, 1),
  );
  const write = writes.then(async () => {
    const traces = readdirSync(DIR).filter((name) => name.startsWith('trace-')).length;
    if (
      session === null ||
      written >= MAX_PER_WORKER ||
      traces >= MAX_PER_JOB ||
      traced.has(log.test) ||
      recordingSince > first - 500
    ) {
      console.log(
        `PROBE CATCH ${id}: no trace (no session, a cap reached, the test traced before, or the ring began after the loss)`,
      );
      return;
    }
    written++;
    traced.add(log.test);
    recordingSince = Number.POSITIVE_INFINITY;
    await endTrace(join(DIR, `trace-${id}.json.gz`));
    await startTrace();
  });
  writes = write.catch(() => undefined);
  await write;
}

/**
 * In the `route` arm, installs a context route that matches nothing, before the context's first
 * page: Playwright then turns the protocol's interception on in every page and worker of the
 * context as each attaches, and a route a test adds later changes nothing in the browser.
 *
 * @param context - The context.
 * @returns A promise that settles once the route is installed, or at once in another arm.
 */
export async function probeRoute(context: BrowserContext): Promise<void> {
  if (PROBE_MODE === 'route') {
    await context.route('**/zz-probe-route-that-matches-nothing', (route) => route.fallback());
  }
}

/**
 * Notes a call of a page's or a context's method in the page's log, and its settling.
 *
 * @param target - The page or the context.
 * @param name - The method.
 * @param log - The page's log.
 */
function mark(target: Page | BrowserContext, name: string, log: PageLog): void {
  const owner = target as unknown as Record<string, (...args: unknown[]) => unknown>;
  const original = owner[name];
  if (typeof original !== 'function') {
    return;
  }
  owner[name] = (...args: unknown[]): unknown => {
    const first = args[0];
    const label = `probe: ${name}(${typeof first === 'string' || first instanceof RegExp ? String(first) : ''})`;
    log.lines.push({ at: Date.now(), text: `${label} called` });
    const result = original.apply(target, args);
    if (result instanceof Promise) {
      return result.finally(() => log.lines.push({ at: Date.now(), text: `${label} settled` }));
    }
    return result;
  };
}

/**
 * Watches a test's page: its page-watch lines go to the probe from now on,
 * with the calls that add routes, navigate, go offline or close.
 *
 * @param page - The test's page.
 * @param testInfo - The test.
 */
export function probeWatch(page: Page, testInfo: TestInfo): void {
  if (!ENABLED) {
    return;
  }
  const log: PageLog = {
    title: `${testInfo.titlePath.join(' › ')} [${testInfo.project.name} #${testInfo.repeatEachIndex}]`,
    test: testInfo.titlePath.join(' › '),
    lines: [],
    commits: [],
    closedAt: null,
    burst: null,
  };
  LOGS.set(page, log);
  page.on('close', () => {
    log.closedAt = Date.now();
  });
  for (const name of ['goto', 'reload', 'route', 'unroute', 'unrouteAll', 'close']) {
    mark(page, name, log);
  }
  for (const name of ['route', 'unroute', 'unrouteAll', 'setOffline', 'close']) {
    mark(page.context(), name, log);
  }
}

if (ENABLED) {
  // The page watch (tm-page-watch.ts) hands each line it records to this hook.
  (globalThis as { __tmProbeRecord?: (page: Page, text: string) => void }).__tmProbeRecord = note;
}
