// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmOneLine, tmPageReport, tmTelemetryItems } from './tm-page-report';

describe('the page watch report', () => {
  // --- One line of bounded length ---
  it('folds line breaks and runs of spaces into one line and cuts a long one with an ellipsis', () => {
    expect(tmOneLine('a\n  b\tc ')).toBe('a b c');
    expect(tmOneLine('abcdef', 4)).toBe('abc…');
    expect(tmOneLine('abcd', 4)).toBe('abcd');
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
      pending: [
        { at: 2_500, method: 'GET', url: 'https://localhost/tm-boot.js', worker: true },
        { at: 1_000, method: 'GET', url: 'https://localhost/1', worker: false },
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
      pending: [],
      events: Array.from({ length: 125 }, (_, index) => ({ at: index, text: `event ${index}` })),
    });
    const lines = report.split('\n');
    expect(lines).toContain('Events (the latest 120; 5 earlier left out):');
    expect(lines).not.toContain('    0.004s event 4');
    expect(lines).toContain('    0.005s event 5');
    expect(lines.at(-1)).toBe('    0.124s event 124');
    expect(lines.find((line) => line.startsWith('  xxx'))).toBe(`  ${'x'.repeat(3_000)}…`);
  });
});
