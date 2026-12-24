// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  TM_DEVTOOLS_START,
  type TmDevtoolsEvent,
  type TmDevtoolsState,
  tmBrowserNotes,
  tmCookieNames,
  tmDevtoolsFailureLine,
  tmDevtoolsStep,
  tmOneLine,
  tmPageGone,
  tmPageReport,
  tmSilentDocument,
  tmTelemetryItems,
  tmWorkerState,
} from './tm-page-report';

describe('the page watch report', () => {
  // --- One line of bounded length ---
  it('folds line breaks and runs of spaces into one line and cuts a long one with an ellipsis', () => {
    expect(tmOneLine('a\n  b\tc ')).toBe('a b c');
    expect(tmOneLine('abcdef', 4)).toBe('abc…');
    expect(tmOneLine('abcd', 4)).toBe('abcd');
  });

  // --- A page whose own state is gone ---
  it('says why a closed page, or one that left the app, is not read, and reads a page of the app', () => {
    expect(tmPageGone(true, 'https://localhost:5001/1')).toBe(
      'the page was closed before the report',
    );
    expect(tmPageGone(false, 'about:blank')).toBe(
      'the page had left the app for about:blank before the report',
    );
    expect(tmPageGone(false, 'https://localhost:5001/1')).toBeNull();
    expect(tmPageGone(false, 'http://localhost:5000/')).toBeNull();
  });

  // --- A document that does not answer ---
  it('tells a page that runs, though no script in its own world is answered, from one that stands still', () => {
    expect(tmSilentDocument('no answer in 5 s', { text: 'Good\n  afternoon' })).toBe(
      'document: no answer in 5 s; ' +
        "Playwright's own script world read the page's text, so the page runs: Good afternoon",
    );
    const long = tmSilentDocument('no answer in 5 s', { text: 'x'.repeat(500) });
    expect(long).toMatch(/x…$/);
    expect(long.length).toBeLessThan(300);
    const empty = tmSilentDocument('no answer in 5 s', { text: '' });
    expect(empty).toMatch(/so the page runs: \(none\)$/);
    expect(tmSilentDocument('no answer in 5 s', 'no answer in 5 s')).toBe(
      'document: no answer in 5 s; ' +
        "Playwright's own script world did not read the page's text either: no answer in 5 s",
    );
  });

  // --- A failed request as Chromium's DevTools protocol saw it ---
  it("names a failed request's document and what had become of it, who had begun to answer, and the bytes received", () => {
    const base = {
      url: 'https://localhost:5001/tm-boot.js',
      errorText: 'net::ERR_ABORTED',
      blockedReason: null,
    };
    // A body cut off mid-stream while its document was still the page's.
    expect(
      tmDevtoolsFailureLine({
        ...base,
        loader: 'A1B2',
        document: { state: 'current' },
        response: { status: 200, workerSource: 'cache-storage' },
        bytes: 65_536,
      }),
    ).toBe(
      'devtools: failed (net::ERR_ABORTED): https://localhost:5001/tm-boot.js; ' +
        "sent by document loader A1B2, still the page's document; " +
        'the worker had answered 200 from cache-storage, 65536 bytes received',
    );
    // A request of a document a newer one had replaced, cancelled before any answer.
    expect(
      tmDevtoolsFailureLine({
        ...base,
        loader: 'A1B2',
        document: { state: 'replaced', by: 'C3D4', before: 12 },
        response: null,
        bytes: 0,
      }),
    ).toBe(
      'devtools: failed (net::ERR_ABORTED): https://localhost:5001/tm-boot.js; ' +
        'sent by document loader A1B2, replaced by loader C3D4 12 ms before; ' +
        'no answer had begun, 0 bytes received',
    );
    expect(
      tmDevtoolsFailureLine({
        ...base,
        loader: 'A1B2',
        document: { state: 'detached', before: 3 },
        response: null,
        bytes: 0,
      }),
    ).toContain('sent by document loader A1B2, whose frame had detached 3 ms before; ');
    expect(
      tmDevtoolsFailureLine({
        ...base,
        loader: 'E5',
        document: { state: 'unseen' },
        response: null,
        bytes: 0,
      }),
    ).toContain("sent by document loader E5, never seen as the page's document; ");
    // A request not seen sent, and one the browser blocked, answered by the network.
    expect(
      tmDevtoolsFailureLine({
        ...base,
        errorText: 'net::ERR_BLOCKED_BY_CLIENT',
        blockedReason: 'csp',
        loader: null,
        document: null,
        response: { status: 304, workerSource: null },
        bytes: 0,
      }),
    ).toBe(
      'devtools: failed (net::ERR_BLOCKED_BY_CLIENT, blocked: csp): https://localhost:5001/tm-boot.js; ' +
        'sent by a document loader not seen; the network had answered 304, 0 bytes received',
    );
  });

  // --- The DevTools events, in the protocol's order, into the watch's state and lines ---
  /**
   * Takes a run of events from the start, as the watch does.
   *
   * @param events - The events, in order.
   * @returns The state after them, and the lines they recorded.
   */
  const replay = (
    events: readonly TmDevtoolsEvent[],
  ): { state: TmDevtoolsState; lines: string[] } => {
    let state = TM_DEVTOOLS_START;
    const lines: string[] = [];
    for (const event of events) {
      const next = tmDevtoolsStep(state, event);
      state = next.state;
      if (next.line !== null) {
        lines.push(next.line);
      }
    }
    return { state, lines };
  };
  const commit = (at: number, loader: string): TmDevtoolsEvent => ({
    type: 'frameNavigated',
    at,
    frame: 'F',
    child: false,
    loader,
    navigation: 'Navigation',
  });
  const sent = (id: string, loader: string): TmDevtoolsEvent => ({
    type: 'requestWillBeSent',
    id,
    url: `https://localhost/${id}.js`,
    loader,
    document: false,
  });
  const failed = (at: number, id: string): TmDevtoolsEvent => ({
    type: 'loadingFailed',
    at,
    id,
    errorText: 'net::ERR_ABORTED',
    blockedReason: null,
  });

  it("names the newer document that had replaced a failed request's, and when it committed", () => {
    const { lines } = replay([commit(0, 'A'), sent('r', 'A'), commit(100, 'B'), failed(112, 'r')]);
    expect(lines).toEqual([
      "devtools: the page's document is now loader A (Navigation)",
      "devtools: the page's document is now loader B (Navigation)",
      'devtools: failed (net::ERR_ABORTED): https://localhost/r.js; ' +
        'sent by document loader A, replaced by loader B 12 ms before; no answer had begun, 0 bytes received',
    ]);
  });

  it('reads a request cancelled just before the commit that replaces its document as still current', () => {
    const { lines } = replay([commit(0, 'A'), sent('r', 'A'), failed(50, 'r'), commit(51, 'B')]);
    expect(lines.slice(1)).toEqual([
      'devtools: failed (net::ERR_ABORTED): https://localhost/r.js; ' +
        "sent by document loader A, still the page's document; no answer had begun, 0 bytes received",
      "devtools: the page's document is now loader B (Navigation)",
    ]);
  });

  it("marks a removed frame's document alone as detached, and a swapped one not at all", () => {
    const removed = replay([
      commit(0, 'A'),
      sent('r', 'A'),
      { type: 'frameDetached', at: 50, frame: 'F', reason: 'remove' },
      failed(53, 'r'),
      commit(60, 'C'),
      sent('s', 'C'),
      failed(70, 's'),
    ]).lines;
    expect(removed).toContain("devtools: the page's frame detached (remove)");
    expect(removed).toContain(
      'devtools: failed (net::ERR_ABORTED): https://localhost/r.js; ' +
        'sent by document loader A, whose frame had detached 3 ms before; no answer had begun, 0 bytes received',
    );
    // The detach marked loader A, not the document that came after it.
    expect(removed.at(-1)).toContain("sent by document loader C, still the page's document;");

    const swapped = replay([
      commit(0, 'A'),
      sent('r', 'A'),
      { type: 'frameDetached', at: 50, frame: 'F', reason: 'swap' },
      failed(53, 'r'),
    ]).lines;
    expect(swapped.at(-1)).toContain("sent by document loader A, still the page's document;");
  });

  it('sums the bytes of each part of a body, after the answer that began it', () => {
    const { lines, state } = replay([
      commit(0, 'A'),
      sent('r', 'A'),
      { type: 'responseReceived', id: 'r', status: 200, workerSource: 'network' },
      { type: 'dataReceived', id: 'r', bytes: 100 },
      { type: 'dataReceived', id: 'r', bytes: 200 },
      failed(9, 'r'),
    ]);
    expect(lines.at(-1)).toBe(
      'devtools: failed (net::ERR_ABORTED): https://localhost/r.js; ' +
        "sent by document loader A, still the page's document; the worker had answered 200 from network, 300 bytes received",
    );
    expect(state.requests.size).toBe(0);
  });

  it('seeds the document from the frame tree only before a commit, and passes over a subframe', () => {
    const tree: TmDevtoolsEvent = { type: 'frameTree', frame: 'F', loader: 'T' };
    expect(replay([tree]).state.current).toBe('T');
    expect(replay([commit(0, 'A'), tree]).state.current).toBe('A');
    const child = replay([
      commit(0, 'A'),
      {
        type: 'frameNavigated',
        at: 5,
        frame: 'G',
        child: true,
        loader: 'K',
        navigation: 'Navigation',
      },
      sent('r', 'K'),
      failed(9, 'r'),
      failed(10, 'unknown'),
    ]);
    expect(child.state.current).toBe('A');
    expect(child.lines.at(-2)).toContain(
      "sent by document loader K, never seen as the page's document;",
    );
    expect(child.lines.at(-1)).toBe(
      'devtools: failed (net::ERR_ABORTED): request unknown; sent by a document loader not seen; ' +
        'no answer had begun, 0 bytes received',
    );
  });

  // --- What the app's telemetry said ---
  it("lists a telemetry batch's items by name, with their properties when they have any", () => {
    const body = JSON.stringify({
      version: '1',
      tabId: 't',
      tenantId: 1,
      sentAt: '2026-01-01T00:00:00Z',
      items: [
        { kind: 'event', name: 'tm.store.unavailable', at: '…', properties: { reason: 'timeout' } },
        { kind: 'event', name: 'tm.sw.unrecoverable', at: '…', properties: {} },
      ],
    });
    expect(tmTelemetryItems(body)).toEqual([
      'tm.store.unavailable {"reason":"timeout"}',
      'tm.sw.unrecoverable',
    ]);
  });

  it('keeps a body that is not a batch as it is, cut short, and reads no body as no items', () => {
    expect(tmTelemetryItems('not json')).toEqual(['not json']);
    expect(tmTelemetryItems('{"other":1}')).toEqual(['{"other":1}']);
    expect(tmTelemetryItems(null)).toEqual([]);
    expect(tmTelemetryItems('')).toEqual([]);
  });

  // --- The report ---
  it('writes the state, the worker, the unanswered requests by age and the events, with times in seconds', () => {
    const report = tmPageReport({
      elapsed: 60_000,
      state: ['url: https://localhost/1', 'document: complete; boot not run'],
      worker: 'Driver state: NORMAL ((nominal))\n\n\nDebug log:\n',
      document: 1,
      pending: [
        { at: 2_500, method: 'GET', url: 'https://localhost/tm-boot.js', worker: true, document: 1 },
        { at: 1_000, method: 'GET', url: 'https://localhost/1', worker: false, document: 1 },
      ],
      events: [
        { at: 900, text: 'navigation request: GET https://localhost/1' },
        { at: 1_200, text: 'load' },
      ],
      cookies: null,
    });
    expect(report.split('\n')).toEqual([
      'The page, 60.000s after the watch started:',
      '  url: https://localhost/1',
      '  document: complete; boot not run',
      'The service worker (/ngsw/state):',
      '  Driver state: NORMAL ((nominal))',
      '  Debug log:',
      'Unanswered requests: 2',
      '  sent 1.000s, waited 59.000s: GET https://localhost/1',
      '  sent 2.500s, waited 57.500s: GET https://localhost/tm-boot.js (by the worker)',
      'Events:',
      '    0.900s navigation request: GET https://localhost/1',
      '    1.200s load',
    ]);
  });

  // --- What the browser itself lost ---
  it('names each cookie once, sorted and without its value, and says none for no cookies', () => {
    // Cookies as the context gives them, values and all.
    const cookies: readonly { readonly name: string; readonly value: string }[] = [
      { name: 'tellma.profile', value: 'secret-profile' },
      { name: '__Host-tellma.session', value: 'secret-session' },
      { name: 'tellma.profile', value: 'secret-profile-2' },
    ];
    const names = tmCookieNames(cookies);
    expect(names).toBe('__Host-tellma.session, tellma.profile');
    expect(names).not.toContain('secret-');
    expect(names).not.toContain('=');
    expect(tmCookieNames([])).toBe('none');
  });

  // A departing document's keepalive and the next one's loads, failed with WebKit's internal error.
  const internalErrors = [
    { at: 47_569, text: 'navigation request: GET https://localhost/1/reports/a' },
    {
      at: 47_730,
      text: 'failed (WebKit encountered an internal error): POST https://localhost/api/client-telemetry',
    },
    {
      at: 47_731,
      text: 'failed (WebKit encountered an internal error): GET https://localhost/manifest.webmanifest',
    },
  ];

  it("notes WebKit's internal error as the loss of the context's session when the cookies hold none", () => {
    const notes = tmBrowserNotes(internalErrors, ['tm.theme']);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/^at 47\.730s WebKit failed a load with its internal error/);
    expect(notes[0]).toContain("The context's cookies hold no session");
    expect(notes[0]).toContain('the app answering the loss of its session, not the cause');
    expect(tmBrowserNotes(internalErrors, [])).toEqual(notes);

    // The report gives the note its own section after the page's state, uncut.
    const report = tmPageReport({
      elapsed: 60_000,
      state: ['url: https://localhost/1/reports/a'],
      worker: 'Driver state: NORMAL ((nominal))',
      document: 0,
      pending: [],
      events: internalErrors,
      cookies: [],
    }).split('\n');
    expect(report.slice(0, 4)).toEqual([
      'The page, 60.000s after the watch started:',
      '  url: https://localhost/1/reports/a',
      'The browser:',
      `  ${notes[0]}`,
    ]);
  });

  it("records WebKit's internal error without a verdict when the session's cookie is still there or the cookies were not read", () => {
    const kept = tmBrowserNotes(internalErrors, ['__Host-tellma.session', 'tellma.profile']);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatch(/^at 47\.730s WebKit failed a load with its internal error/);
    expect(kept[0]).toMatch(/The context's cookies still hold the session cookie\.$/);
    expect(kept[0]).not.toMatch(/loss of its session|not the cause/);

    const unread = tmBrowserNotes(internalErrors, null);
    expect(unread).toHaveLength(1);
    expect(unread[0]).toMatch(/The report could not read the context's cookies\.$/);
    expect(unread[0]).not.toMatch(/loss of its session|not the cause/);
  });

  it('notes nothing of the browser for other failures, nor for a load cancelled by its page', () => {
    expect(
      tmBrowserNotes(
        [
          {
            at: 1,
            text: 'failed (Load request cancelled): POST https://localhost/1/api/web/inbox/summary',
          },
          { at: 2, text: 'failed (net::ERR_ABORTED): GET https://localhost/chunk.js' },
          {
            at: 3,
            text: 'console.error: Failed to load resource: WebKit encountered an internal error',
          },
        ],
        [],
      ),
    ).toEqual([]);
  });

  it('keeps the latest events and the start of a long worker state, and says what it left out', () => {
    const report = tmPageReport({
      elapsed: 1_000,
      state: [],
      worker: 'x'.repeat(5_000),
      document: 0,
      pending: [],
      events: Array.from({ length: 125 }, (_, index) => ({ at: index, text: `event ${index}` })),
      cookies: null,
    });
    const lines = report.split('\n');
    expect(lines).toContain('Events (120 of 125: around each new document, and the latest 120):');
    expect(lines).toContain('  … 5 left out');
    expect(lines).not.toContain('    0.004s event 4');
    expect(lines).toContain('    0.005s event 5');
    expect(lines.at(-1)).toBe('    0.124s event 124');
    expect(lines.find((line) => line.startsWith('  xxx'))).toBe(`  ${'x'.repeat(2_999)}…`);
  });

  it('keeps the events just before and after each new document, however many came later', () => {
    // A document commits at 1s, among an event every 100 ms for 60 s.
    const events = Array.from({ length: 600 }, (_, index) => ({
      at: index * 100,
      text: `event ${index}`,
      ...(index === 10 ? { commit: true } : {}),
    }));
    const lines = tmPageReport({
      elapsed: 60_000,
      state: [],
      worker: '',
      document: 1,
      pending: [],
      events,
      cookies: null,
    }).split('\n');
    expect(lines).toContain('Events (143 of 600: around each new document, and the latest 120):');
    // 250 ms before the commit, through 2 s after it.
    expect(lines).toContain('  … 8 left out');
    expect(lines).toContain('    0.800s event 8');
    expect(lines).toContain('    1.000s event 10');
    expect(lines).toContain('    3.000s event 30');
    expect(lines).not.toContain('    3.100s event 31');
    expect(lines).toContain('  … 449 left out');
    expect(lines.at(-1)).toBe('   59.900s event 599');
  });

  it('lists the oldest 40 unanswered requests and counts the rest', () => {
    const report = tmPageReport({
      elapsed: 10_000,
      state: [],
      worker: '',
      document: 0,
      pending: Array.from({ length: 45 }, (_, index) => ({
        at: 1_000 - index,
        method: 'GET',
        url: `https://localhost/chunk-${index}.js`,
        worker: true,
        document: 0,
      })),
      events: [],
      cookies: null,
    });
    const lines = report.split('\n');
    expect(lines).toContain('Unanswered requests: 45');
    // The oldest is the last one sent in the list above.
    expect(lines).toContain(
      '  sent 0.956s, waited 9.044s: GET https://localhost/chunk-44.js (by the worker)',
    );
    expect(lines.some((line) => line.includes('chunk-0.js'))).toBe(false);
    expect(lines).toContain('  … 5 more');
  });

  // --- The current document's requests, apart from the ones an earlier document left behind ---
  it("lists the current document's unanswered requests apart from the ones an earlier document left", () => {
    const report = tmPageReport({
      elapsed: 5_000,
      state: [],
      worker: '',
      document: 2,
      pending: [
        { at: 1_012, method: 'GET', url: 'https://localhost/chunk-A.js', worker: false, document: 1 },
        { at: 1_500, method: 'POST', url: 'https://localhost/1/api/web/client/sync', worker: true, document: 2 },
        { at: 400, method: 'GET', url: 'https://localhost/chunk-B.js', worker: false, document: 0 },
      ],
      events: [],
      cookies: null,
    });
    const lines = report.split('\n');
    const current = lines.indexOf('Unanswered requests: 1');
    const earlier = lines.indexOf('Left with an earlier document, no end event: 2');
    expect(current).toBeGreaterThan(-1);
    expect(lines.slice(current, earlier)).toEqual([
      'Unanswered requests: 1',
      '  sent 1.500s, waited 3.500s: POST https://localhost/1/api/web/client/sync (by the worker)',
    ]);
    expect(lines.slice(earlier, earlier + 4)).toEqual([
      'Left with an earlier document, no end event: 2',
      '  sent 0.400s, waited 4.600s: GET https://localhost/chunk-B.js',
      '  sent 1.012s, waited 3.988s: GET https://localhost/chunk-A.js',
      'Events:',
    ]);
  });

  it("writes no left-behind list when every unanswered request is the current document's", () => {
    const report = tmPageReport({
      elapsed: 1_000,
      state: [],
      worker: '',
      document: 3,
      pending: [{ at: 10, method: 'GET', url: 'https://localhost/x.js', worker: false, document: 3 }],
      events: [],
      cookies: null,
    });
    expect(report).toContain('Unanswered requests: 1');
    expect(report).not.toContain('Left with an earlier document');
  });

  // --- The worker's state ---
  it("keeps the worker's state whole when it fits, without blank lines", () => {
    expect(
      tmWorkerState(
        'NGSW Debug Info:\n\nDriver state: NORMAL ((nominal))\n\nDebug log:\n[1s2u] Error: a  \nat x',
      ),
    ).toEqual([
      'NGSW Debug Info:',
      'Driver state: NORMAL ((nominal))',
      'Debug log:',
      '[1s2u] Error: a',
      'at x',
    ]);
  });

  it("keeps the head, the debug log's first entry and its last when the log does not fit", () => {
    const entry = (age: string): string => `[${age}] Error: ${age}\n${'  at frame\n'.repeat(150)}`;
    const text = `Driver state: NORMAL ((nominal))\nDebug log:\n${entry('9s1u')}${entry('5s2u')}${entry('1s3u')}`;
    const lines = tmWorkerState(text);
    expect(lines.slice(0, 2)).toEqual(['Driver state: NORMAL ((nominal))', 'Debug log:']);
    expect(lines[2]).toBe('[9s1u] Error: 9s1u');
    expect(lines.some((line) => line.includes('5s2u'))).toBe(false);
    const gap = lines.findIndex((line) =>
      /^… \d+ characters of the debug log left out …$/.test(line),
    );
    expect(gap).toBeGreaterThan(2);
    expect(lines[gap + 1]).toBe('[1s3u] Error: 1s3u');
    expect(lines.join('\n').length).toBeLessThanOrEqual(3_100);
  });

  it('keeps the start of a long head before the debug log', () => {
    const lines = tmWorkerState(`${'h'.repeat(2_000)}\nDebug log:\n[1u] Error: e`);
    expect(lines).toEqual([`${'h'.repeat(1_499)}…`, '[1u] Error: e']);
  });
});
