// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmDashboardParameter } from '@tellma/core';

import { tmBindWidgetArguments, ɵtmWidgetSources } from './tm-bind-widget-arguments';

// A report widget's arguments over a "Sales overview" dashboard that
// declares an optional Customer and a required Year: each widget's report
// parameters take the explicit binding, else the same key, else nothing,
// and only the report's own keys are sent, in its spelling.

/** The dashboard's parameters. */
const DECLARED: readonly TmDashboardParameter[] = [
  { key: 'Customer', type: 'Numeric', entity: 'acme.Customer', required: false },
  { key: 'Year', type: 'Numeric', required: true },
] as unknown as readonly TmDashboardParameter[];

describe('tmBindWidgetArguments', () => {
  describe('over a URL that supplies the year alone', () => {
    const args = { Year: 2026 };

    it('sends nothing to a coded report whose customer is unset and whose as-of date the report applies', () => {
      const bound = tmBindWidgetArguments(
        [
          { key: 'AsOf', required: true },
          { key: 'Customer', required: false },
        ],
        null,
        DECLARED,
        args,
      );
      expect(bound).toEqual({ args: {}, waitingFor: null });
    });

    it('sends the year to a report whose parameter has the same key', () => {
      expect(tmBindWidgetArguments([{ key: 'Year', required: true }], null, DECLARED, args)).toEqual({ args: { Year: 2026 }, waitingFor: null });
    });

    it('sends a fixed value over the same-key dashboard parameter', () => {
      const bound = tmBindWidgetArguments([{ key: 'Year', required: true }], { bindings: { Year: { value: 2025 } } }, DECLARED, args);
      expect(bound).toEqual({ args: { Year: 2025 }, waitingFor: null });
    });

    it('sends nothing to a report whose parameters no dashboard parameter feeds', () => {
      const bound = tmBindWidgetArguments(
        [
          { key: 'From', required: true },
          { key: 'To', required: false },
        ],
        null,
        DECLARED,
        args,
      );
      expect(bound).toEqual({ args: {}, waitingFor: null });
    });
  });

  it('sends the customer to the coded report once the URL supplies it', () => {
    const bound = tmBindWidgetArguments([{ key: 'AsOf', required: true }, { key: 'Customer' }], null, DECLARED, { Year: 2026, Customer: 1012 });
    expect(bound.args).toEqual({ Customer: 1012 });
  });

  it('waits for the unset required year on a tile it feeds, while a tile with a fixed year runs', () => {
    expect(tmBindWidgetArguments([{ key: 'Year', required: true }], null, DECLARED, {})).toEqual({ args: {}, waitingFor: 'Year' });
    expect(tmBindWidgetArguments([{ key: 'Year', required: true }], { bindings: { Year: { value: 2025 } } }, DECLARED, {})).toEqual({
      args: { Year: 2025 },
      waitingFor: null,
    });
  });

  it('reads an empty value as unset, so a required parameter still waits', () => {
    expect(tmBindWidgetArguments([{ key: 'Year' }], null, DECLARED, { Year: '' }).waitingFor).toBe('Year');
    expect(tmBindWidgetArguments([{ key: 'Year' }], null, DECLARED, { Year: null }).waitingFor).toBe('Year');
  });

  it('sends a fixed null, which the report reads as omitted', () => {
    const bound = tmBindWidgetArguments([{ key: 'Customer' }], { bindings: { Customer: { value: null } } }, DECLARED, { Customer: 1012 });
    expect(bound).toEqual({ args: { Customer: null }, waitingFor: null });
  });

  it('sends nothing for an unbound parameter, even beside a same-key dashboard parameter, and never waits for it', () => {
    const bound = tmBindWidgetArguments([{ key: 'Year', required: true }], { bindings: { Year: { unbound: true } } }, DECLARED, { Year: 2026 });
    expect(bound).toEqual({ args: {}, waitingFor: null });
    expect(tmBindWidgetArguments([{ key: 'Year' }], { bindings: { Year: { unbound: true } } }, DECLARED, {}).waitingFor).toBeNull();
  });

  it("takes a named dashboard parameter, sending its value under the report's own key", () => {
    const bound = tmBindWidgetArguments([{ key: 'FiscalYear' }], { bindings: { FiscalYear: { parameter: 'Year' } } }, DECLARED, { Year: 2026 });
    expect(bound).toEqual({ args: { FiscalYear: 2026 }, waitingFor: null });
  });

  it("matches bindings, dashboard parameters and arguments ignoring case, sending the report's spelling", () => {
    expect(tmBindWidgetArguments([{ key: 'year' }], null, DECLARED, { YEAR: 2026 }).args).toEqual({ year: 2026 });
    expect(tmBindWidgetArguments([{ key: 'Year' }], { bindings: { YEAR: { value: 2024 } } }, DECLARED, {}).args).toEqual({ Year: 2024 });
    expect(tmBindWidgetArguments([{ key: 'Total' }], { bindings: { total: { parameter: 'YEAR' } } }, DECLARED, { Year: 2026 }).args).toEqual({
      Total: 2026,
    });
  });

  it("waits for the first unset required dashboard parameter in the report's order", () => {
    const declared = [...DECLARED, { key: 'Center', type: 'Numeric', required: true }] as unknown as readonly TmDashboardParameter[];
    expect(tmBindWidgetArguments([{ key: 'Center' }, { key: 'Year' }], null, declared, {}).waitingFor).toBe('Center');
  });

  it('ignores settings that hold no bindings object', () => {
    expect(tmBindWidgetArguments([{ key: 'Year' }], { bindings: 'none' }, DECLARED, { Year: 2026 }).args).toEqual({ Year: 2026 });
    expect(tmBindWidgetArguments([{ key: 'Year' }], 7, DECLARED, { Year: 2026 }).args).toEqual({ Year: 2026 });
  });
});

describe("the sources of a widget's parameters", () => {
  it("name each report parameter's fixed value, dashboard parameter, or none", () => {
    const sources = ɵtmWidgetSources(
      [{ key: 'Year' }, { key: 'Fixed' }, { key: 'Off' }, { key: 'Other' }],
      { bindings: { Fixed: { value: 1 }, Off: { unbound: true } } },
      DECLARED,
    );
    expect(sources.map(([key, source]) => [key, source === undefined ? null : 'value' in source ? source.value : source.key])).toEqual([
      ['Year', 'Year'],
      ['Fixed', 1],
      ['Off', null],
      ['Other', null],
    ]);
  });
});
