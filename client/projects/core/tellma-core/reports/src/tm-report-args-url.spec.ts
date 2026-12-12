// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmReportParameter } from '@tellma/core';

import { tmReportArgsFromUrl, tmReportArgsToUrl, ɵtmReportArgsRead, ɵtmReportEchoArgs, ɵtmReportSameArgs } from './tm-report-args-url';

// The URL codec of a report's arguments: the typed codec's vectors per type,
// the raw text a stored report sends, keys ignoring case, what drops and
// why, and the writer's spelling, order, omissions and defaults.

/** One parameter of each type, and the shapes the codec tells apart. */
const PARAMETERS: readonly TmReportParameter[] = [
  { key: 'Customer', type: 'Numeric', entity: 'acme.Customer' },
  { key: 'Year', type: 'Numeric', display: 'integer', integer: true },
  { key: 'Amount', type: 'Numeric' },
  { key: 'Region', type: 'String' },
  { key: 'Posted', type: 'Bool' },
  { key: 'AsOf', type: 'Date', default: 'today()' },
  { key: 'Since', type: 'DateTime' },
  { key: 'At', type: 'DateTimeOffset' },
  { key: 'Ref', type: 'Guid' },
  { key: 'Note' },
];

/**
 * A URL's query.
 *
 * @param query - The query text.
 * @returns The parameters.
 */
function q(query: string): URLSearchParams {
  return new URLSearchParams(query);
}

describe('the report arguments URL codec', () => {
  describe('reading typed', () => {
    it('reads each type from its URL text', () => {
      expect(
        tmReportArgsFromUrl(
          q(
            'p.Customer=1012&p.Year=2026&p.Amount=12.50&p.Region=East&p.Posted=true&p.AsOf=2026-10-01&p.Since=2026-10-01T00:00:00' +
              '&p.At=2026-09-30T21:00:00%2B00:00&p.Ref=0F8FAD5B-D9CB-469F-A165-70867728950E&p.Note=12',
          ),
          PARAMETERS,
        ),
      ).toEqual({
        Customer: 1012,
        Year: 2026,
        Amount: 12.5,
        Region: 'East',
        Posted: true,
        AsOf: '2026-10-01',
        Since: '2026-10-01T00:00:00',
        At: '2026-09-30T21:00:00+00:00',
        Ref: '0f8fad5b-d9cb-469f-a165-70867728950e',
        Note: '12',
      });
    });

    it('holds a number as a number up to 15 significant digits, and as decimal text past them', () => {
      expect(tmReportArgsFromUrl(q('p.Amount=123456789012345'), PARAMETERS)).toEqual({ Amount: 123456789012345 });
      expect(tmReportArgsFromUrl(q('p.Amount=0.000123456789012345'), PARAMETERS)).toEqual({ Amount: 0.000123456789012345 });
      expect(tmReportArgsFromUrl(q('p.Amount=1234567890123456'), PARAMETERS)).toEqual({ Amount: '1234567890123456' });
      expect(tmReportArgsFromUrl(q('p.Amount=-12345678901234.56'), PARAMETERS)).toEqual({ Amount: '-12345678901234.56' });
    });

    it('reads p.Key= as null, matches keys ignoring case in the declared spelling, and keeps the other query parameters out', () => {
      expect(tmReportArgsFromUrl(q('tab=all&p.asof=&p.YEAR=2026'), PARAMETERS)).toEqual({ AsOf: null, Year: 2026 });
    });

    it('drops a key no parameter has and text its type refuses, naming each reason', () => {
      const read = ɵtmReportArgsRead(
        q(
          'p.Other=1&p.Year=2026.5&p.Amount=1e3&p.Posted=yes&p.AsOf=2026-02-30&p.Since=2026-10-01T00:00:00%2B03:00' +
            '&p.At=2026-10-01T00:00:00&p.Ref=nope&p.Region=East',
        ),
        PARAMETERS,
      );
      expect(read.args).toEqual({ Region: 'East' });
      expect(read.dropped).toEqual([
        { key: 'Other', reason: 'unknown' },
        { key: 'Year', reason: 'invalid' },
        { key: 'Amount', reason: 'invalid' },
        { key: 'Posted', reason: 'invalid' },
        { key: 'AsOf', reason: 'invalid' },
        { key: 'Since', reason: 'invalid' },
        { key: 'At', reason: 'invalid' },
        { key: 'Ref', reason: 'invalid' },
      ]);
    });

    it('takes 0 to 7 fractional digits of seconds', () => {
      expect(tmReportArgsFromUrl(q('p.Since=2026-10-01T10:42:00.1234567'), PARAMETERS)).toEqual({ Since: '2026-10-01T10:42:00.1234567' });
      expect(ɵtmReportArgsRead(q('p.Since=2026-10-01T10:42:00.12345678'), PARAMETERS).dropped).toEqual([{ key: 'Since', reason: 'invalid' }]);
    });

    it('answers null for a URL with no p.* key, and arguments for one whose every key dropped', () => {
      expect(tmReportArgsFromUrl(q('tab=all'), PARAMETERS)).toBeNull();
      expect(tmReportArgsFromUrl(q('p.Other=1'), PARAMETERS)).toEqual({});
    });
  });

  describe('reading raw', () => {
    it('reads each value as its text, p.Key= as null, in the URL spelling, for the server to convert', () => {
      expect(tmReportArgsFromUrl(q('p.Posted=true&p.year=2026&p.To=&p.At=2026-09-30T21:00:00%2B00:00'))).toEqual({
        Posted: 'true',
        year: '2026',
        To: null,
        At: '2026-09-30T21:00:00+00:00',
      });
    });

    it('drops a key that is not a parameter key', () => {
      expect(ɵtmReportArgsRead(q('p.1x=3&p.Ok=1')).dropped).toEqual([{ key: '1x', reason: 'unknown' }]);
    });
  });

  describe('writing', () => {
    it("writes each type's text in the declared spelling and order", () => {
      expect(
        tmReportArgsToUrl(
          {
            ref: '0F8FAD5B-D9CB-469F-A165-70867728950E',
            at: '2026-09-30T21:00:00.0000000+00:00',
            since: '2026-10-01T10:42:00.1200000',
            posted: false,
            region: 'East 12.50',
            amount: '12.50',
            year: 2026,
            customer: '1012',
          },
          PARAMETERS,
        ),
      ).toEqual([
        ['p.Customer', '1012'],
        ['p.Year', '2026'],
        ['p.Amount', '12.5'],
        ['p.Region', 'East 12.50'],
        ['p.Posted', 'false'],
        ['p.Since', '2026-10-01T10:42:00.12'],
        ['p.At', '2026-09-30T21:00:00+00:00'],
        ['p.Ref', '0f8fad5b-d9cb-469f-a165-70867728950e'],
      ]);
    });

    it('writes an omission only against a default, nothing for a parameter at its default, and leaves out keys no parameter has', () => {
      expect(tmReportArgsToUrl({ AsOf: null, Region: null, Other: 3 }, PARAMETERS)).toEqual([['p.AsOf', '']]);
      expect(tmReportArgsToUrl({}, PARAMETERS)).toEqual([]);
    });

    it('writes a decimal past 15 digits digit for digit, and every argument as spelled while no parameter is known', () => {
      expect(tmReportArgsToUrl({ Amount: '1234567890123456.70' }, PARAMETERS)).toEqual([['p.Amount', '1234567890123456.7']]);
      expect(tmReportArgsToUrl({ posted: 'true', To: null }, [])).toEqual([
        ['p.posted', 'true'],
        ['p.To', ''],
      ]);
    });

    it('round-trips each type through the typed codec', () => {
      const args = { Customer: 1012, Year: 2026, Amount: '1234567890123456.7', Posted: true, AsOf: null, At: '2026-09-30T21:00:00+00:00' };
      const query = new URLSearchParams(tmReportArgsToUrl(args, PARAMETERS).map(([name, text]) => [name, text]));
      expect(tmReportArgsFromUrl(query, PARAMETERS)).toEqual(args);
    });
  });

  describe('echoes and comparison', () => {
    it("turns a run's echo into the arguments that ask for it: a supplied value, an omission as null, a default left out", () => {
      expect(
        ɵtmReportEchoArgs([
          { key: 'From', value: '2026-01-01', source: 'Default' },
          { key: 'To', source: 'Omitted' },
          { key: 'Year', value: '2026', source: 'Supplied' },
        ]),
      ).toEqual({ To: null, Year: '2026' });
    });

    it("matches a link's text to a field's typed value, keys ignoring case", () => {
      expect(ɵtmReportSameArgs({ posted: 'true', Year: '2026' }, { Posted: true, year: 2026 })).toBe(true);
      expect(ɵtmReportSameArgs({ Year: 2026 }, { Year: 2025 })).toBe(false);
      expect(ɵtmReportSameArgs({ Year: null }, {})).toBe(false);
    });
  });
});
