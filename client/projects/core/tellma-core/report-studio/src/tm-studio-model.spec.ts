// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmReportDocument, TmReportResult } from '@tellma/core';
import type { TmPathNode } from '@tellma/core/path-picker';
import { tmReportResultFixture } from '@tellma/core-testing';

import { ɵTmReportStudioHandoff, type ɵTmStudioHandoffEntry } from './tm-report-studio-handoff';
import {
  ɵtmStudioAccepts,
  ɵtmStudioAggregates,
  ɵtmStudioColumn,
  ɵtmStudioDefaultDisplay,
  ɵtmStudioExprType,
  ɵtmStudioFill,
  ɵtmStudioFit,
  ɵtmStudioParse,
  ɵtmStudioRerooted,
  ɵtmStudioTermOf,
  ɵtmStudioTerms,
  ɵtmStudioValues,
  ɵtmStudioWithTerms,
  ɵtmStudioWithText,
  ɵtmStudioWritten,
} from './tm-studio-model';

// The studio's pure rules: which list takes which field and as what term,
// the default displays, the text a term edits as, the save's pruned
// document of the active kind alone, the order items that follow their
// columns, the attributes a second row drops, the totals a summary drops
// with its last measure, the display and format members a changed term no
// longer takes, a new root's document, a term's preview column by the field
// it names, and the Labels table's fill from a preview's distinct values up
// to its cap; and the create's handoff, keyed by tenant and id.

/**
 * A field of the picker.
 *
 * @param key - Its path.
 * @param type - Its value type.
 * @param more - Its kind or date-part expression.
 * @returns The node.
 */
function field(key: string, type: TmPathNode['type'], more: Partial<TmPathNode> = {}): TmPathNode {
  return { key, kind: 'value', type, label: key, pathLabel: key, ...more } as TmPathNode;
}

describe("the studio's rules", () => {
  describe('which list takes a field, and as what', () => {
    it('adds a number as its sum and anything else as its count to a measure list, and a path or a date part elsewhere', () => {
      expect(ɵtmStudioTermOf('measures', field('CreditLimit', 'decimal'), 'CreditLimit')).toEqual({ expr: 'sum(CreditLimit)' });
      expect(ɵtmStudioTermOf('sum', field('CreditLimit', 'decimal'), 'CreditLimit')).toEqual({ expr: 'sum(CreditLimit)' });
      expect(ɵtmStudioTermOf('measure', field('Name', 'string'), 'Name')).toEqual({ expr: 'count(Name)' });
      expect(ɵtmStudioTermOf('measures', field('Currency', null, { kind: 'navigation' }), 'CurrencyId')).toEqual({ expr: 'count(CurrencyId)' });
      expect(ɵtmStudioTermOf('columns', field('Name', 'string'), 'Name')).toEqual({ path: 'Name' });
      const month = field('CreatedAt.month', 'date', { expr: 'startOfMonth(CreatedAt)' });
      expect(ɵtmStudioTermOf('rows', month, 'startOfMonth(CreatedAt)')).toEqual({ expr: 'startOfMonth(CreatedAt)' });
    });

    it('refuses a date part in a measure list, and takes only the row dimension\'s own paths as attributes', () => {
      const month = field('CreatedAt.month', 'date', { expr: 'startOfMonth(CreatedAt)' });
      expect(ɵtmStudioAccepts('measures', month)).toBe(false);
      expect(ɵtmStudioAccepts('measure', month)).toBe(false);
      expect(ɵtmStudioAccepts('sum', month)).toBe(false);
      expect(ɵtmStudioAccepts('rows', month)).toBe(true);
      expect(ɵtmStudioAccepts('dimensions', month)).toBe(true);
      expect(ɵtmStudioAccepts('attributes', field('Currency.Name', 'string'), { path: 'Currency' })).toBe(true);
      expect(ɵtmStudioAccepts('attributes', field('Name', 'string'), { path: 'Currency' })).toBe(false);
      expect(ɵtmStudioAccepts('attributes', field('Currency.Name', 'string'), { expr: 'startOfMonth(CreatedAt)' })).toBe(false);
    });
  });

  describe('displays', () => {
    it("takes a date part's own display, an enum's labels, else the type's first", () => {
      expect(ɵtmStudioDefaultDisplay({ expr: 'startOfMonth(CreatedAt)' }, 'Date', false)).toBe('month');
      expect(ɵtmStudioDefaultDisplay({ expr: 'startOfQuarter(CreatedAt)' }, 'Date', false)).toBe('quarter');
      expect(ɵtmStudioDefaultDisplay({ expr: 'month(CreatedAt)' }, 'Numeric', false)).toBe('monthName');
      expect(ɵtmStudioDefaultDisplay({ expr: 'weekday(CreatedAt)' }, 'Numeric', false)).toBe('weekdayName');
      expect(ɵtmStudioDefaultDisplay({ expr: 'year(CreatedAt)' }, 'Numeric', false)).toBe('integer');
      expect(ɵtmStudioDefaultDisplay({ path: 'CustomerType' }, 'String', true)).toBe('enum');
      expect(ɵtmStudioDefaultDisplay({ path: 'CreditLimit' }, 'Numeric', false)).toBe('number');
      expect(ɵtmStudioDefaultDisplay({ path: 'CreatedAt' }, 'DateTimeOffset', false)).toBe('instant');
      expect(ɵtmStudioDefaultDisplay({ path: 'Id' }, null, false)).toBeNull();
    });

    it('reads only the call that wraps the whole expression', () => {
      expect(ɵtmStudioDefaultDisplay({ expr: 'month(CreatedAt) + 1' }, 'Numeric', false)).toBe('number');
      expect(ɵtmStudioDefaultDisplay({ expr: 'month(CreatedAt) + max(Id)' }, 'Numeric', false)).toBe('number');
      expect(ɵtmStudioDefaultDisplay({ expr: 'month(day(CreatedAt))' }, 'Numeric', false)).toBe('monthName');
      expect(ɵtmStudioExprType('month(CreatedAt) + max(Id)')).toBeNull();
    });

    it('types an expression by the call that wraps it whole', () => {
      expect(ɵtmStudioExprType('startOfMonth(CreatedAt)')).toBe('Date');
      expect(ɵtmStudioExprType('count(Id)')).toBe('Numeric');
      expect(ɵtmStudioExprType('sum(CreditLimit) * 2')).toBeNull();
      expect(ɵtmStudioExprType('Name')).toBeNull();
    });

    it('drops the display and the format members a changed term no longer takes', () => {
      const labelled = { path: 'CustomerType', display: 'enum', format: { choices: [{ value: 'R', label: 'Retail' }], enum: 'CustomerTypes' } } as const;
      // Text takes no labels and no named enum.
      expect(ɵtmStudioFit({ ...labelled, display: 'text' }, ['text', 'enum'], 'text', 'CustomerTypes')).toEqual({ path: 'CustomerType', display: 'text' });
      // Under enum, labels stay, and a named enum only when the property still names it.
      expect(ɵtmStudioFit(labelled, ['text', 'enum'], 'text', 'CustomerTypes')).toEqual(labelled);
      expect(ɵtmStudioFit(labelled, ['text', 'enum'], 'text', null)).toEqual({ ...labelled, format: { choices: labelled.format.choices } });
      // A calendar goes with a display that takes none, a date style comes with one that takes it.
      const month = { expr: 'startOfMonth(CreatedAt)', format: { calendar: 'uq', dateStyle: 'long', decimals: 2 } } as const;
      expect(ɵtmStudioFit({ ...month, display: 'date' }, ['date', 'month', 'quarter', 'year'], 'month', null)).toEqual({ ...month, display: 'date', format: { dateStyle: 'long' } });
      expect(ɵtmStudioFit(month, ['date', 'month', 'quarter', 'year'], 'month', null)).toEqual({ ...month, format: { calendar: 'uq' } });
      // A display the new type does not offer goes too, and so does the format its default does not take.
      expect(ɵtmStudioFit({ expr: 'upper(Name)', display: 'month', format: { calendar: 'uq' } }, ['text', 'enum'], 'text', null)).toEqual({ expr: 'upper(Name)' });
      // A type the editor cannot tell keeps no format.
      expect(ɵtmStudioFit({ expr: 'CreditLimit * 2', format: { decimals: 2, grouping: true } }, [], null, null)).toEqual({ expr: 'CreditLimit * 2' });
      // Nothing to drop leaves the term as it is.
      const kept = { path: 'CreditLimit', format: { decimals: 2, grouping: false } };
      expect(ɵtmStudioFit(kept, ['number', 'integer'], 'number', null)).toBe(kept);
    });
  });

  describe('terms', () => {
    it('stores a bare path as a path and anything else as an expression, keeping the other members', () => {
      expect(ɵtmStudioWithText({ expr: 'x', label1: 'L' }, 'Currency.Name')).toEqual({ path: 'Currency.Name', label1: 'L' });
      expect(ɵtmStudioWithText({ path: 'Name', label1: 'L' }, 'upper(Name)')).toEqual({ expr: 'upper(Name)', label1: 'L' });
    });

    it('finds an aggregation anywhere in an expression', () => {
      expect(ɵtmStudioAggregates('sum(CreditLimit) / 2')).toBe(true);
      expect(ɵtmStudioAggregates('1 + Count(Id)')).toBe(true);
      expect(ɵtmStudioAggregates('CreditLimit')).toBe(false);
      expect(ɵtmStudioAggregates(undefined)).toBe(false);
    });

    it('keeps an order item on its column as the columns move, and drops it when its column goes', () => {
      const a = { path: 'Name' };
      const b = { path: 'Code' };
      const c = { path: 'CreditLimit' };
      const start: TmReportDocument = { formatVersion: 2, list: { columns: [a, b, c], orderBy: [{ term: 2, desc: true }, { term: 0 }, { expr: 'Id' }] } };
      const moved = ɵtmStudioWithTerms(start, 'List', 'columns', [c, a, b]);
      expect(moved.list?.orderBy).toEqual([{ term: 0, desc: true }, { term: 1 }, { expr: 'Id' }]);
      const removed = ɵtmStudioWithTerms(start, 'List', 'columns', [b, c]);
      expect(removed.list?.orderBy).toEqual([{ term: 1, desc: true }, { expr: 'Id' }]);
    });

    it('drops the attributes once a second row joins', () => {
      const start: TmReportDocument = { formatVersion: 2, pivot: { rows: [{ path: 'Currency', attributes: [{ path: 'Currency.Name' }] }], columns: [], measures: [] } };
      expect(ɵtmStudioTerms(start, 'Pivot', 'attributes')).toEqual([{ path: 'Currency.Name' }]);
      const two = ɵtmStudioWithTerms(start, 'Pivot', 'rows', [...start.pivot!.rows, { path: 'CustomerType' }]);
      expect(two.pivot?.rows).toEqual([{ path: 'Currency' }, { path: 'CustomerType' }]);
    });

    it('turns totals off when a summary loses its last aggregating column', () => {
      const name = { path: 'Name' };
      const sum = { expr: 'sum(CreditLimit)' };
      const start: TmReportDocument = { formatVersion: 2, summary: { columns: [name, sum], totals: true } };
      expect(ɵtmStudioWithTerms(start, 'Summary', 'columns', [sum, name]).summary?.totals).toBe(true);
      expect(ɵtmStudioWithTerms(start, 'Summary', 'columns', [name]).summary).toEqual({ columns: [name] });
      expect(ɵtmStudioWithTerms(start, 'Summary', 'columns', [name, { path: 'CreditLimit' }]).summary).toEqual({ columns: [name, { path: 'CreditLimit' }] });
    });

    it("holds a chart's single measure as a list of at most one", () => {
      const start = ɵtmStudioParse(undefined, 'Chart');
      expect(ɵtmStudioTerms(start, 'Chart', 'measure')).toEqual([]);
      const set = ɵtmStudioWithTerms(start, 'Chart', 'measure', [{ expr: 'count(Id)' }]);
      expect(set.chart).toEqual({ type: 'column', dimensions: [], measure: { expr: 'count(Id)' } });
      expect(ɵtmStudioWithTerms(set, 'Chart', 'measure', []).chart).toEqual({ type: 'column', dimensions: [] });
    });
  });

  describe('the saved document', () => {
    it("parses an unreadable definition as an empty one of the kind", () => {
      expect(ɵtmStudioParse('{nope', 'Pivot')).toEqual({ formatVersion: 2, pivot: { rows: [], columns: [], measures: [] } });
      expect(ɵtmStudioParse('{"formatVersion":2,"list":{"columns":[{"path":"Name"}]}}', 'List').list?.columns).toEqual([{ path: 'Name' }]);
    });

    it("writes the active kind's block alone, pruned, with drill-through columns for every kind but a list", () => {
      const document: TmReportDocument = {
        formatVersion: 2,
        parameters: [],
        filter: '  ',
        list: { columns: [{ path: 'Name' }], orderBy: [] },
        summary: { columns: [{ path: 'Code' }], having: ' ' },
        drillColumns: ['Name'],
      };
      expect(ɵtmStudioWritten(document, 'List')).toEqual({ formatVersion: 2, list: { columns: [{ path: 'Name' }] } });
      expect(ɵtmStudioWritten(document, 'Summary')).toEqual({ formatVersion: 2, summary: { columns: [{ path: 'Code' }] }, drillColumns: ['Name'] });
    });
  });

  describe('a new root', () => {
    it('clears paths and expressions, keeping the parameters and every other setting of each type', () => {
      const document = {
        formatVersion: 2,
        parameters: [{ key: 'from', type: 'Date' }],
        filter: 'CreditLimit > 0',
        drillColumns: ['Name'],
        list: { columns: [{ path: 'Name' }], orderBy: [{ term: 0 }], top: 50 },
        summary: { columns: [{ expr: 'sum(CreditLimit)' }], having: 'sum(CreditLimit) > 0', totals: true, top: 10 },
        pivot: { rows: [{ path: 'Code' }], columns: [], measures: [{ expr: 'count(Id)' }], rowTotals: false, columnTotals: true },
        chart: { type: 'line', dimensions: [{ path: 'Code' }], measure: { expr: 'count(Id)' }, order: 'desc', orderBy: 'measure', top: 5, options: { markers: true } },
      } as unknown as TmReportDocument;
      expect(ɵtmStudioRerooted(document, 'Chart')).toEqual({
        formatVersion: 2,
        parameters: [{ key: 'from', type: 'Date' }],
        list: { columns: [], top: 50 },
        summary: { columns: [], top: 10 },
        pivot: { rows: [], columns: [], measures: [], rowTotals: false, columnTotals: true },
        chart: { type: 'line', dimensions: [], top: 5, orderBy: 'measure', order: 'desc', options: { markers: true } },
      });
      // The active type's block is there even when the session never opened it.
      expect(ɵtmStudioRerooted({ formatVersion: 2 } as TmReportDocument, 'Pivot')).toEqual({ formatVersion: 2, pivot: { rows: [], columns: [], measures: [] } });
    });
  });

  describe("the preview's values", () => {
    /** A summary's run of customer types, one of them twice in other cases. */
    const result = tmReportResultFixture('Summary', {
      root: 'acme.Customer',
      columns: [{ path: 'CustomerType' }, { role: 'Measure', type: 'Numeric', path: 'Count', scale: 0 }],
      rows: [
        ['Retail', '3'],
        ['RETAIL', '1'],
        ['Wholesale', '2'],
      ],
    }) as TmReportResult;

    it("reads a term's column and its distinct values, folding case", () => {
      const column = ɵtmStudioColumn(result, 'columns', 0, { path: 'CustomerType' });
      expect(column?.path).toBe('CustomerType');
      expect(ɵtmStudioValues(result, column)).toEqual(['Retail', 'Wholesale']);
      expect(ɵtmStudioValues(undefined, column)).toEqual([]);
    });

    it("finds a term's column by the path or expression it names, not by its position", () => {
      // The first column went since the run: the second term now stands first.
      expect(ɵtmStudioColumn(result, 'columns', 0, { path: 'Count' })?.path).toBe('Count');
      // An expression edited since the run, or a term the run never saw, has no column.
      expect(ɵtmStudioColumn(result, 'columns', 0, { expr: 'upper(CustomerType)' })).toBeUndefined();
      expect(ɵtmStudioColumn(result, 'columns', 2, { path: 'Name' })).toBeUndefined();
      expect(ɵtmStudioColumn(result, 'measures', 0, { path: 'Count' })?.role).toBe('Measure');
      expect(ɵtmStudioColumn(result, 'columns', 0, undefined)).toBeUndefined();
    });

    it('fills a row per new value, up to the 100 a report keeps', () => {
      const filled = ɵtmStudioFill([{ value: 'retail', label1: 'R' }], ['Retail', 'Wholesale']);
      expect(filled).toEqual({ choices: [{ value: 'retail', label1: 'R' }, { value: 'Wholesale' }], capped: false, added: 1 });
      const many = Array.from({ length: 120 }, (_, index) => index);
      const capped = ɵtmStudioFill([{ value: 1000 }], many);
      expect(capped.choices.length).toBe(100);
      expect(capped.capped).toBe(true);
      expect(capped.added).toBe(99);
    });
  });

  describe("a create's handoff", () => {
    /** A workspace with an open item. */
    const entry: ɵTmStudioHandoffEntry = {
      splitter: 600,
      rails: { fields: true, definition: false },
      autoPreview: false,
      document: { formatVersion: 2 },
      parameterCards: new Map(),
      openItem: { list: 'columns', index: 1 },
      preview: undefined,
    };

    it("hands the workspace to the same tenant's report once, and to no other", () => {
      const handoff = new ɵTmReportStudioHandoff();
      handoff.put(17, 42, entry);
      expect(handoff.take(17, 42)).toBe(entry);
      expect(handoff.take(17, 42)).toBeNull();

      // Another tenant's report of the same id takes nothing, and the entry goes with that mount.
      handoff.put(17, 42, entry);
      expect(handoff.take(18, 42)).toBeNull();
      expect(handoff.take(17, 42)).toBeNull();
    });
  });
});
