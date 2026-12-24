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
  /** Whether a new document of the page committed then; the report keeps the events around it. */
  readonly commit?: boolean;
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
  /** The page's document it was sent under: 0 for the one the watch started on, then one more for each document that replaced it. */
  readonly document: number;
}

/** What the report says about the page at its end. */
export interface TmPageReportInput {
  /** How long the watch ran, in milliseconds. */
  readonly elapsed: number;
  /** The page's state now, one `name: value` line each; a probe that failed says why. */
  readonly state: readonly string[];
  /** The text of the worker's `/ngsw/state` page, or why it could not be read. */
  readonly worker: string;
  /** The page's document now, counted as {@link TmPendingRequest.document} counts it. */
  readonly document: number;
  /** The requests still unanswered. */
  readonly pending: readonly TmPendingRequest[];
  /** Everything the watch recorded, oldest first. */
  readonly events: readonly TmPageEvent[];
  /** The names of the context's cookies when the report was written, or `null` when it could not read them. */
  readonly cookies: readonly string[] | null;
}

/** The most of the latest events a report lists. */
const MAX_EVENTS = 120;

/** How long before a new document committed a report keeps the events, in milliseconds. */
const COMMIT_BEFORE_MS = 250;

/** How long after a new document committed a report keeps the events, in milliseconds. */
const COMMIT_AFTER_MS = 2_000;

/** The most events a report lists around the new documents, besides the latest ones: the oldest documents' first. */
const MAX_COMMIT_EVENTS = 200;

/** The most unanswered requests a report lists: the oldest ones. */
const MAX_PENDING = 40;

/** The most characters of the worker's state a report keeps. */
const MAX_WORKER_CHARS = 3_000;

/** The most characters of the worker's state before its debug log that a report keeps. */
const MAX_WORKER_HEAD_CHARS = 1_500;

/** The most characters one line keeps. */
const MAX_LINE_CHARS = 300;

/** The most characters of the text a report keeps of a document that did not answer the watch's script. */
const MAX_SILENT_TEXT_CHARS = 120;

/** The start of an entry of the worker's debug log: its age in brackets, such as `[2s752u]`. */
const DEBUG_ENTRY = /^\[[0-9a-z]+\] /;

/**
 * The names of a context's cookies, each once and sorted, never their values,
 * which may be credentials: a report shows by them whether the session's
 * cookies were still there.
 *
 * @param cookies - The context's cookies.
 * @returns The names, comma-separated, or `none`.
 */
export function tmCookieNames(cookies: readonly { readonly name: string }[]): string {
  return [...new Set(cookies.map((cookie) => cookie.name))].sort().join(', ') || 'none';
}

/** A recorded load that WebKit failed with its own internal error, as the watch words a failed request. */
const WEBKIT_INTERNAL_ERROR = /^failed \(WebKit encountered an internal error\): /;

/** The BFF's session cookie: a context without it holds no session. */
const SESSION_COOKIE = '__Host-tellma.session';

/**
 * What a report says of the browser itself, from what the watch recorded
 * and the context's cookies.
 *
 * WebKit fails a load with its internal error when its web process loses its
 * network process, which then fails every load in flight, but also for
 * faults that lose nothing, such as a load it cannot hand to that process. A
 * Playwright context's cookies, storage and service worker registrations
 * live in the network process alone, so losing it loses them, and the app
 * then finds no session and signs in again or shows its session-ended
 * dialog: its answer to the loss, not the loss's cause. So the note claims
 * the loss only when the cookies show it too, with no session cookie left;
 * with the session cookie present, or the cookies unread, it records the
 * error and what the cookies held, and draws no conclusion.
 *
 * @param events - Everything the watch recorded, oldest first.
 * @param cookies - The names of the context's cookies, or `null` when they could not be read.
 * @returns The notes, one line each; none when nothing the browser did calls for one.
 */
export function tmBrowserNotes(
  events: readonly TmPageEvent[],
  cookies: readonly string[] | null,
): string[] {
  const internal = events.find((event) => WEBKIT_INTERNAL_ERROR.test(event.text));
  if (internal === undefined) {
    return [];
  }
  const seen =
    `at ${(internal.at / 1_000).toFixed(3)}s WebKit failed a load with its internal error, ` +
    'which it raises when it loses its network process, and for other faults too.';

  // --- The cookies show the loss as well: no session is left in the context ---
  if (cookies !== null && !cookies.includes(SESSION_COOKIE)) {
    return [
      `${seen} The context's cookies hold no session, as when that process is lost, ` +
        "since the context's cookies, storage and service worker registrations live there alone. " +
        'If the test had signed in, a sign-in page or a session-ended dialog after it is the app ' +
        'answering the loss of its session, not the cause.',
    ];
  }

  // --- Nothing else shows a loss: the error is recorded, with no conclusion drawn ---
  return [
    `${seen} ${
      cookies === null
        ? "The report could not read the context's cookies."
        : "The context's cookies still hold the session cookie."
    }`,
  ];
}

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
 * Why the page's own state can no longer be read: it was closed, or it left
 * the app for a page of no origin, such as `about:blank`, where the app's
 * document is gone and the store and the worker cannot be reached. A report
 * written then says so once, rather than reading three probes as failed.
 *
 * @param closed - Whether the page is closed.
 * @param url - The page's URL now.
 * @returns The reason, or `null` when the page can be read.
 */
export function tmPageGone(closed: boolean, url: string): string | null {
  if (closed) {
    return 'the page was closed before the report';
  }
  return /^https?:/.test(url) ? null : `the page had left the app for ${url} before the report`;
}

/**
 * The report's line for a document that did not answer the watch's script.
 * The watch asks the page twice at once: in the page's own script world,
 * where a test evaluates its scripts, and for its visible text, which
 * Playwright reads in a world it keeps apart. One whose text is read runs, so
 * what is lost is Playwright's hold on the page's own world, not the app. One
 * that answers neither stands still, or Playwright has lost the whole page:
 * the report cannot tell which.
 *
 * @param facts - Why the page's own world gave no answer.
 * @param read - The text Playwright read in its own world, or why it read none.
 * @returns The line.
 */
export function tmSilentDocument(facts: string, read: { readonly text: string } | string): string {
  const apart =
    typeof read === 'string'
      ? `did not read the page's text either: ${read}`
      : `read the page's text, so the page runs: ${tmOneLine(read.text, MAX_SILENT_TEXT_CHARS) || '(none)'}`;
  return `document: ${facts}; Playwright's own script world ${apart}`;
}

/**
 * What had become of the document that sent a failed request when the
 * request failed, as far as the watch had seen the page's main frame.
 */
export type TmFailedDocument =
  | {
      /** It was still the page's document. */
      readonly state: 'current';
    }
  | {
      /** A newer document of the page had committed in its place. */
      readonly state: 'replaced';
      /** The loader of the document that replaced it. */
      readonly by: string;
      /** How many milliseconds before the failure that one committed. */
      readonly before: number;
    }
  | {
      /** The page's main frame had detached. */
      readonly state: 'detached';
      /** How many milliseconds before the failure it detached. */
      readonly before: number;
    }
  | {
      /** The watch never saw it as the page's document: a subframe's, or a navigation's that had not committed. */
      readonly state: 'unseen';
    };

/** A request that failed, as Chromium's DevTools protocol saw it. */
export interface TmDevtoolsFailure {
  /** Its URL. */
  readonly url: string;
  /** The network error, such as `net::ERR_ABORTED`. */
  readonly errorText: string;
  /** Why the browser blocked it, if it did. */
  readonly blockedReason: string | null;
  /** The loader of the document that sent it, or `null` when the request was not seen sent. */
  readonly loader: string | null;
  /** What had become of that document, or `null` when the request was not seen sent. */
  readonly document: TmFailedDocument | null;
  /** How many bytes of its body it had received before it failed. */
  readonly bytes: number;
  /** Its response before it failed, if one began: the status and who answered. */
  readonly response: {
    /** The HTTP status. */
    readonly status: number;
    /** Where the service worker took the answer from (`cache-storage`, `network`, ...), or `null` when the network answered the page itself. */
    readonly workerSource: string | null;
  } | null;
}

/**
 * The line a report gives a failed request that Chromium's DevTools protocol
 * saw: which document's loader sent it and whether that document was still
 * the page's, had been replaced, or had lost its frame; whether an answer had
 * begun and where it came from; and how many bytes of its body had arrived.
 * Playwright's own failure event says only `net::ERR_ABORTED`, which a
 * document going away and a worker's answer breaking off mid-body both give,
 * and so does the protocol's own `canceled` flag, which only restates that
 * error.
 *
 * @param failure - The failure.
 * @returns The line.
 */
export function tmDevtoolsFailureLine(failure: TmDevtoolsFailure): string {
  const how =
    failure.blockedReason === null
      ? failure.errorText
      : `${failure.errorText}, blocked: ${failure.blockedReason}`;

  // --- The sending document, and what had become of it by the failure ---
  const document = failure.document;
  const sender =
    failure.loader === null || document === null
      ? 'a document loader not seen'
      : document.state === 'current'
        ? `document loader ${failure.loader}, still the page's document`
        : document.state === 'replaced'
          ? `document loader ${failure.loader}, replaced by loader ${document.by} ${document.before} ms before`
          : document.state === 'detached'
            ? `document loader ${failure.loader}, whose frame had detached ${document.before} ms before`
            : `document loader ${failure.loader}, never seen as the page's document`;

  // --- The answer, if one had begun, and how much of its body had arrived ---
  const answer =
    failure.response === null
      ? 'no answer had begun'
      : failure.response.workerSource === null
        ? `the network had answered ${failure.response.status}`
        : `the worker had answered ${failure.response.status} from ${failure.response.workerSource}`;
  return `devtools: failed (${how}): ${failure.url}; sent by ${sender}; ${answer}, ${failure.bytes} bytes received`;
}

/** A request the DevTools watch saw sent and has not seen end. */
interface TmDevtoolsRequest {
  /** Its URL. */
  readonly url: string;
  /** The loader of the document that sent it. */
  readonly loader: string;
  /** Its response, once one began. */
  readonly response: TmDevtoolsFailure['response'];
  /** The bytes of its body received so far. */
  readonly bytes: number;
}

/**
 * What the DevTools watch knows of the page's documents and their requests,
 * built only from the protocol's events, in the order it sent them.
 */
export interface TmDevtoolsState {
  /** The page's main frame, once a commit or the frame tree named it. */
  readonly mainFrame: string | null;
  /** The loader of the page's document now, once known. */
  readonly current: string | null;
  /** Each loader a newer document replaced: that one's loader, and when it committed. */
  readonly replaced: ReadonlyMap<string, { readonly by: string; readonly at: number }>;
  /** Each loader whose frame was removed while it was the page's document, and when. */
  readonly detached: ReadonlyMap<string, number>;
  /** The requests sent and not yet ended, by request ID. */
  readonly requests: ReadonlyMap<string, TmDevtoolsRequest>;
}

/** The DevTools watch's state before any event. */
export const TM_DEVTOOLS_START: TmDevtoolsState = {
  mainFrame: null,
  current: null,
  replaced: new Map(),
  detached: new Map(),
  requests: new Map(),
};

/**
 * One event of Chromium's DevTools protocol that the watch reads, with only
 * the fields it needs; `at` is when the watch heard of it, in milliseconds.
 */
export type TmDevtoolsEvent =
  | {
      /** `Page.frameNavigated`: a frame committed a document. */
      readonly type: 'frameNavigated';
      /** When the watch heard of it. */
      readonly at: number;
      /** The frame. */
      readonly frame: string;
      /** Whether the frame has a parent, so is not the page's main frame. */
      readonly child: boolean;
      /** The document's loader. */
      readonly loader: string;
      /** The kind of navigation, such as `Navigation`. */
      readonly navigation: string;
    }
  | {
      /** `Page.getFrameTree`'s answer: the main frame's document when the watch attached. */
      readonly type: 'frameTree';
      /** The main frame. */
      readonly frame: string;
      /** Its document's loader. */
      readonly loader: string;
    }
  | {
      /** `Page.frameDetached`: a frame was removed or swapped to another process. */
      readonly type: 'frameDetached';
      /** When the watch heard of it. */
      readonly at: number;
      /** The frame. */
      readonly frame: string;
      /** `remove` or `swap`. */
      readonly reason: string;
    }
  | {
      /** `Page.frameRequestedNavigation`: a frame asked to navigate. */
      readonly type: 'frameRequestedNavigation';
      /** The frame. */
      readonly frame: string;
      /** Where to. */
      readonly url: string;
      /** Why, such as `scriptInitiated`. */
      readonly reason: string;
      /** Where the navigation goes, such as `currentTab`. */
      readonly disposition: string;
    }
  | {
      /** `Network.requestWillBeSent`. */
      readonly type: 'requestWillBeSent';
      /** The request. */
      readonly id: string;
      /** Its URL. */
      readonly url: string;
      /** The loader of the document that sent it, or of the navigation it is. */
      readonly loader: string;
      /** Whether it is a document request, a navigation's. */
      readonly document: boolean;
    }
  | {
      /** `Network.responseReceived`. */
      readonly type: 'responseReceived';
      /** The request. */
      readonly id: string;
      /** The HTTP status. */
      readonly status: number;
      /** Where the service worker took the answer from, or `null` when the network answered the page itself. */
      readonly workerSource: string | null;
    }
  | {
      /** `Network.dataReceived`: a part of a body arrived. */
      readonly type: 'dataReceived';
      /** The request. */
      readonly id: string;
      /** The part's bytes. */
      readonly bytes: number;
    }
  | {
      /** `Network.loadingFinished`. */
      readonly type: 'loadingFinished';
      /** The request. */
      readonly id: string;
    }
  | {
      /** `Network.loadingFailed`. */
      readonly type: 'loadingFailed';
      /** When the watch heard of it. */
      readonly at: number;
      /** The request. */
      readonly id: string;
      /** The network error. */
      readonly errorText: string;
      /** Why the browser blocked it, if it did. */
      readonly blockedReason: string | null;
    };

/** The DevTools watch's state after one event, and the line it records, if any. */
export interface TmDevtoolsStep {
  /** The state after the event. */
  readonly state: TmDevtoolsState;
  /** The line for the watch's events, or `null` when the event adds none. */
  readonly line: string | null;
}

/**
 * A map with one key set or, for `undefined`, removed; the map given is left as it was.
 *
 * @param map - The map.
 * @param key - The key.
 * @param value - Its new value, or `undefined` to remove it.
 * @returns The new map.
 */
function withKey<V>(
  map: ReadonlyMap<string, V>,
  key: string,
  value: V | undefined,
): ReadonlyMap<string, V> {
  const next = new Map(map);
  if (value === undefined) {
    next.delete(key);
  } else {
    next.set(key, value);
  }
  return next;
}

/**
 * What had become of a document by a moment: replaced by a newer one,
 * removed with its frame, still the page's, or never seen as the page's.
 *
 * @param state - The watch's state at that moment.
 * @param loader - The document's loader.
 * @param at - The moment, in milliseconds.
 * @returns The document's fate.
 */
function documentFate(state: TmDevtoolsState, loader: string, at: number): TmFailedDocument {
  const replacement = state.replaced.get(loader);
  if (replacement !== undefined) {
    return { state: 'replaced', by: replacement.by, before: at - replacement.at };
  }
  const detached = state.detached.get(loader);
  if (detached !== undefined) {
    return { state: 'detached', before: at - detached };
  }
  return loader === state.current ? { state: 'current' } : { state: 'unseen' };
}

/**
 * Takes one DevTools event into the watch's state, without changing the
 * state given, and says what line, if any, the watch records for it. The
 * main frame's commits move the page's document on, and each replaced
 * document keeps the loader that replaced it. A main frame removed with its
 * document marks that document alone; a swap to another process is followed
 * by the commit that replaces the document, so it marks none. Each request
 * keeps its sending document, its response and the bytes of its body until
 * it ends; a failed one gets its line, with its document's fate then.
 *
 * @param state - The state before the event.
 * @param event - The event.
 * @returns The state after it, and its line.
 */
export function tmDevtoolsStep(state: TmDevtoolsState, event: TmDevtoolsEvent): TmDevtoolsStep {
  switch (event.type) {
    // --- The page's documents ---
    case 'frameNavigated': {
      if (event.child || event.loader === state.current) {
        return { state, line: null };
      }
      return {
        state: {
          ...state,
          mainFrame: event.frame,
          current: event.loader,
          replaced:
            state.current === null
              ? state.replaced
              : withKey(state.replaced, state.current, { by: event.loader, at: event.at }),
        },
        line: `devtools: the page's document is now loader ${event.loader} (${event.navigation})`,
      };
    }
    case 'frameTree':
      // A commit heard since the watch attached is newer than the tree read.
      return state.current === null
        ? { state: { ...state, mainFrame: event.frame, current: event.loader }, line: null }
        : { state, line: null };
    case 'frameDetached': {
      if (event.frame !== state.mainFrame) {
        return { state, line: null };
      }
      const line = `devtools: the page's frame detached (${event.reason})`;
      return event.reason === 'swap' || state.current === null
        ? { state, line }
        : { state: { ...state, detached: withKey(state.detached, state.current, event.at) }, line };
    }
    case 'frameRequestedNavigation':
      return {
        state,
        line:
          event.frame === state.mainFrame
            ? `devtools: the page asked to navigate to ${event.url} (${event.reason}, ${event.disposition})`
            : null,
      };

    // --- Requests: what each was sent by and answered with, and the bytes received, kept until it ends ---
    case 'requestWillBeSent':
      return {
        state: {
          ...state,
          requests: withKey(state.requests, event.id, {
            url: event.url,
            loader: event.loader,
            response: null,
            bytes: 0,
          }),
        },
        line: event.document
          ? `devtools: document request ${event.url} with loader ${event.loader}`
          : null,
      };
    case 'responseReceived':
    case 'dataReceived': {
      const request = state.requests.get(event.id);
      if (request === undefined) {
        return { state, line: null };
      }
      const next: TmDevtoolsRequest =
        event.type === 'responseReceived'
          ? { ...request, response: { status: event.status, workerSource: event.workerSource } }
          : { ...request, bytes: request.bytes + event.bytes };
      return { state: { ...state, requests: withKey(state.requests, event.id, next) }, line: null };
    }
    case 'loadingFinished':
      return {
        state: { ...state, requests: withKey(state.requests, event.id, undefined) },
        line: null,
      };
    case 'loadingFailed': {
      const request = state.requests.get(event.id);
      return {
        state: { ...state, requests: withKey(state.requests, event.id, undefined) },
        line: tmDevtoolsFailureLine({
          url: request?.url ?? `request ${event.id}`,
          errorText: event.errorText,
          blockedReason: event.blockedReason,
          loader: request?.loader ?? null,
          document: request === undefined ? null : documentFate(state, request.loader, event.at),
          response: request?.response ?? null,
          bytes: request?.bytes ?? 0,
        }),
      };
    }
  }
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
 * Cuts the worker's `/ngsw/state` page to a bounded size. The part before
 * its debug log (the driver's state, the versions and their clients, the
 * idle queue) is kept first. The debug log lists its entries oldest first,
 * each with its error's stack, so when the log does not fit, its first entry
 * and its last one, the closest to the end of the test, are kept, each cut
 * to half of what is left, with a line that counts what was left out.
 *
 * @param text - The page's text, or why it could not be read.
 * @returns Its lines, without blank ones.
 */
export function tmWorkerState(text: string): readonly string[] {
  const cut = (part: string, max: number): string =>
    part.length > max ? `${part.slice(0, Math.max(0, max - 1))}…` : part;
  const all = text
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== '');
  const marker = all.findIndex((line) => line.trim() === 'Debug log:');
  const head = cut(
    (marker < 0 ? all : all.slice(0, marker + 1)).join('\n'),
    marker < 0 ? MAX_WORKER_CHARS : MAX_WORKER_HEAD_CHARS,
  );
  if (marker < 0) {
    return head.split('\n');
  }

  // --- The debug log's entries: each starts with its age in brackets ---
  const entries: string[] = [];
  for (const line of all.slice(marker + 1)) {
    if (DEBUG_ENTRY.test(line) || entries.length === 0) {
      entries.push(line);
    } else {
      entries[entries.length - 1] += `\n${line}`;
    }
  }
  const room = MAX_WORKER_CHARS - head.length;
  const log = entries.join('\n');
  if (log.length <= room) {
    return [...head.split('\n'), ...(log ? log.split('\n') : [])];
  }

  // --- A log that does not fit: its first entry and its last, each in half the room ---
  const first = cut(entries[0], Math.floor(room / 2));
  const last = entries.length > 1 ? cut(entries[entries.length - 1], Math.floor(room / 2)) : '';
  const left = Math.max(0, log.length - first.length - last.length);
  return [
    ...head.split('\n'),
    ...first.split('\n'),
    `… ${left} characters of the debug log left out …`,
    ...(last ? last.split('\n') : []),
  ];
}

/**
 * Picks the events a report lists: the latest ones, and those just before
 * and after each new document committed, the oldest documents' first, since
 * a long failing test would otherwise push a document's first moments out.
 *
 * @param events - Everything the watch recorded, oldest first.
 * @returns Whether each event is listed, by its index.
 */
function listedEvents(events: readonly TmPageEvent[]): readonly boolean[] {
  const listed = events.map((_, index) => index >= events.length - MAX_EVENTS);
  let room = MAX_COMMIT_EVENTS;
  for (const commit of events) {
    if (!commit.commit) {
      continue;
    }
    for (let index = 0; index < events.length && room > 0; index++) {
      const at = events[index].at - commit.at;
      if (!listed[index] && at >= -COMMIT_BEFORE_MS && at <= COMMIT_AFTER_MS) {
        listed[index] = true;
        room--;
      }
    }
  }
  return listed;
}

/**
 * Writes the report: the page's state, what the browser itself lost when
 * the events show it ({@link tmBrowserNotes}), the worker's state, the current
 * document's requests still unanswered with how long each waited, apart from
 * the requests an earlier document left behind, and the events around each
 * new document with the latest ones.
 *
 * @param input - What the watch recorded and read.
 * @returns The report, in plain text lines.
 */
export function tmPageReport(input: TmPageReportInput): string {
  const seconds = (ms: number): string => `${(ms / 1_000).toFixed(3)}s`;
  const lines: string[] = [`The page, ${seconds(input.elapsed)} after the watch started:`];

  // --- The page and the store now ---
  lines.push(...input.state.map((line) => `  ${tmOneLine(line)}`));

  // --- The browser itself, when what the watch recorded shows it lost something the page relied on ---
  // Each note keeps its full length: it is the report's first answer to why the page went wrong.
  const notes = tmBrowserNotes(input.events, input.cookies);
  if (notes.length > 0) {
    lines.push('The browser:', ...notes.map((note) => `  ${note}`));
  }

  // --- The service worker's own account, cut to a bounded size ---
  lines.push('The service worker (/ngsw/state):');
  lines.push(...tmWorkerState(input.worker).map((line) => `  ${line}`));

  // --- The requests that never got an answer: the oldest ones, with a count of the rest ---
  // A request whose document has gone may never get an end event, so the
  // current document's requests are listed apart from the ones left behind.
  const listed = (heading: string, requests: readonly TmPendingRequest[]): void => {
    lines.push(`${heading}: ${requests.length}`);
    const sorted = [...requests].sort((a, b) => a.at - b.at);
    for (const request of sorted.slice(0, MAX_PENDING)) {
      lines.push(
        `  sent ${seconds(request.at)}, waited ${seconds(input.elapsed - request.at)}: ${request.method} ${tmOneLine(request.url)}${request.worker ? ' (by the worker)' : ''}`,
      );
    }
    if (sorted.length > MAX_PENDING) {
      lines.push(`  … ${sorted.length - MAX_PENDING} more`);
    }
  };
  listed(
    'Unanswered requests',
    input.pending.filter((request) => request.document === input.document),
  );
  const leftBehind = input.pending.filter((request) => request.document !== input.document);
  if (leftBehind.length > 0) {
    listed('Left with an earlier document, no end event', leftBehind);
  }

  // --- The events around each new document and the latest ones, each gap counted ---
  const shown = listedEvents(input.events);
  const kept = shown.filter(Boolean).length;
  lines.push(
    `Events${kept < input.events.length ? ` (${kept} of ${input.events.length}: around each new document, and the latest ${MAX_EVENTS})` : ''}:`,
  );
  let gap = 0;
  input.events.forEach((event, index) => {
    if (!shown[index]) {
      gap++;
      return;
    }
    if (gap > 0) {
      lines.push(`  … ${gap} left out`);
      gap = 0;
    }
    lines.push(`  ${seconds(event.at).padStart(8)} ${tmOneLine(event.text)}`);
  });
  return lines.join('\n');
}
