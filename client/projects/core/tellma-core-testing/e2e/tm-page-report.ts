// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// The report of a watched page, written when a test fails: what the page
// and its context's service worker did while the test ran, which requests
// never got an answer, and the page's state at the end. A CI run's logs are
// often the only evidence of a rare failure, so the report is plain text,
// bounded in size, and printed with the failure. These functions are pure,
// so the unit suite checks them; the recorder that feeds them is in
// `tm-page-watch.ts`.

/** One moment the watch recorded. */
export interface TmPageEvent {
  /** When it happened, in milliseconds since the watch started. */
  readonly at: number;
  /** What happened, in one line. */
  readonly text: string;
}

/** A request of the page or its context's worker that had no answer when the report was written. */
export interface TmPendingRequest {
  /** When it was sent, in milliseconds since the watch started. */
  readonly at: number;
  /** Its HTTP method. */
  readonly method: string;
  /** Its URL. */
  readonly url: string;
  /** Whether the service worker sent it, rather than a page. */
  readonly worker: boolean;
}

/** What the report says about the page at its end. */
export interface TmPageReportInput {
  /** How long the watch ran, in milliseconds. */
  readonly elapsed: number;
  /** The page's state now, one `name: value` line each; a probe that failed says why. */
  readonly state: readonly string[];
  /** The text of the worker's `/ngsw/state` page, or why it could not be read. */
  readonly worker: string;
  /** The requests still unanswered. */
  readonly pending: readonly TmPendingRequest[];
  /** Everything the watch recorded, oldest first. */
  readonly events: readonly TmPageEvent[];
}

/** The most events a report lists: the latest ones. */
const MAX_EVENTS = 120;

/** The most characters of the worker's state a report keeps. */
const MAX_WORKER_CHARS = 3_000;

/** The most characters one line keeps. */
const MAX_LINE_CHARS = 300;

/**
 * Shortens a text to one line of at most `max` characters: line breaks and
 * runs of spaces become one space, and a cut text ends with an ellipsis.
 *
 * @param text - The text.
 * @param max - The most characters it keeps.
 * @returns The line.
 */
export function tmOneLine(text: string, max = MAX_LINE_CHARS): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/**
 * The items of a client telemetry batch, as the app posts it: each one's
 * name with its properties, so a report shows what the app said about itself
 * (a store that fell back to memory, a worker in an unrecoverable state, a
 * chunk that failed to load).
 *
 * @param body - The posted body; `null` when the request had none.
 * @returns One line per item, or the body itself when it is not a batch.
 */
export function tmTelemetryItems(body: string | null): readonly string[] {
  if (!body) {
    return [];
  }
  let batch: unknown;
  try {
    batch = JSON.parse(body);
  } catch {
    return [tmOneLine(body, 120)];
  }
  const items = (batch as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) {
    return [tmOneLine(body, 120)];
  }
  return items.map((item: unknown) => {
    const { name, properties } = (item ?? {}) as { name?: unknown; properties?: unknown };
    const props =
      properties && typeof properties === 'object' && Object.keys(properties).length > 0
        ? ` ${JSON.stringify(properties)}`
        : '';
    return tmOneLine(`${String(name)}${props}`, 200);
  });
}

/**
 * Writes the report: the page's state, the worker's state, the requests
 * still unanswered with how long each waited, and the latest events.
 *
 * @param input - What the watch recorded and read.
 * @returns The report, in plain text lines.
 */
export function tmPageReport(input: TmPageReportInput): string {
  const seconds = (ms: number): string => `${(ms / 1_000).toFixed(3)}s`;
  const lines: string[] = [`The page, ${seconds(input.elapsed)} after the watch started:`];

  // --- The page and the store now ---
  lines.push(...input.state.map((line) => `  ${tmOneLine(line)}`));

  // --- The service worker's own account, cut to a bounded size ---
  const worker = input.worker.replace(/\n\s*\n/g, '\n').trim();
  lines.push('The service worker (/ngsw/state):');
  lines.push(
    ...(worker.length > MAX_WORKER_CHARS ? `${worker.slice(0, MAX_WORKER_CHARS)}…` : worker)
      .split('\n')
      .map((line) => `  ${line}`),
  );

  // --- The requests that never got an answer, the oldest first ---
  lines.push(`Unanswered requests: ${input.pending.length}`);
  for (const request of [...input.pending].sort((a, b) => a.at - b.at)) {
    lines.push(
      `  sent ${seconds(request.at)}, waited ${seconds(input.elapsed - request.at)}: ${request.method} ${tmOneLine(request.url)}${request.worker ? ' (by the worker)' : ''}`,
    );
  }

  // --- The latest events, with a count of the ones left out ---
  const dropped = Math.max(0, input.events.length - MAX_EVENTS);
  lines.push(
    `Events${dropped > 0 ? ` (the latest ${MAX_EVENTS}; ${dropped} earlier left out)` : ''}:`,
  );
  for (const event of input.events.slice(dropped)) {
    lines.push(`  ${seconds(event.at).padStart(8)} ${tmOneLine(event.text)}`);
  }
  return lines.join('\n');
}
