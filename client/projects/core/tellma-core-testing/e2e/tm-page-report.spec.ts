// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  tmDevtoolsFailureLine,
  tmOneLine,
  tmPageGone,
  tmPageReport,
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

  // --- A failed request as Chromium's DevTools protocol saw it ---
  it("names a failed request's document loader, whether it was cancelled, and who had begun to answer", () => {
    const base = {
      url: 'https://localhost:5001/tm-boot.js',
      errorText: 'net::ERR_ABORTED',
      blockedReason: null,
    };
    expect(
      tmDevtoolsFailureLine({
        ...base,
        canceled: true,
        loader: 'A1B2',
        response: { status: 200, workerSource: 'cache-storage' },
      }),
    ).toBe(
      'devtools: failed (net::ERR_ABORTED, cancelled): https://localhost:5001/tm-boot.js of document loader A1B2; ' +
        'the worker had answered 200 from cache-storage',
    );
    expect(tmDevtoolsFailureLine({ ...base, canceled: false, loader: null, response: null })).toBe(
      'devtools: failed (net::ERR_ABORTED, not cancelled): https://localhost:5001/tm-boot.js of document loader unseen; ' +
        'no answer had begun',
    );
    expect(
      tmDevtoolsFailureLine({
        ...base,
        canceled: false,
        blockedReason: 'csp',
        loader: 'C3',
        response: { status: 304, workerSource: null },
      }),
    ).toBe(
      'devtools: failed (net::ERR_ABORTED, not cancelled, blocked: csp): https://localhost:5001/tm-boot.js of document loader C3; ' +
        'the network had answered 304',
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

  it('keeps the latest events and the start of a long worker state, and says what it left out', () => {
    const report = tmPageReport({
      elapsed: 1_000,
      state: [],
      worker: 'x'.repeat(5_000),
      document: 0,
      pending: [],
      events: Array.from({ length: 125 }, (_, index) => ({ at: index, text: `event ${index}` })),
    });
    const lines = report.split('\n');
    expect(lines).toContain('Events (the latest 120; 5 earlier left out):');
    expect(lines).not.toContain('    0.004s event 4');
    expect(lines).toContain('    0.005s event 5');
    expect(lines.at(-1)).toBe('    0.124s event 124');
    expect(lines.find((line) => line.startsWith('  xxx'))).toBe(`  ${'x'.repeat(2_999)}…`);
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
