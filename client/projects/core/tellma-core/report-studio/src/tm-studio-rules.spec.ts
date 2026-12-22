// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signal } from '@angular/core';
import type { TmPathResolution, TmReportDocument } from '@tellma/core';
import { tmReportResultFixture } from '@tellma/core-testing';

import {
  ɵtmStudioJoin,
  ɵtmStudioLocate,
  ɵtmStudioNames,
  ɵtmStudioOverlay,
  ɵtmStudioQuery,
  ɵtmStudioRules,
  ɵtmStudioTermPointer,
  ɵtmStudioUnjoin,
  type ɵTmStudioSchema,
} from './tm-studio-rules';

// The studio's validation rules: the structural rules as the save's
// validator words and points them, the clauses the shared draft checks with
// each term's span in them and the terms they leave out, a span mapped back
// to its term, a pointer's place in the studio, the parameters' order of
// appearance, and the line between an edit an overlay re-renders and one
// the preview must run again for.

/** The fields the schema stub knows: a number, a date, a text, an enum, a navigation to a tree and one to a flat entity, and an image. */
const FIELDS: Readonly<Record<string, TmPathResolution['end']>> = {
  Amount: { kind: 'value', property: { type: 'decimal' } } as TmPathResolution['end'],
  PostingDate: { kind: 'value', property: { type: 'date' } } as TmPathResolution['end'],
  Name: { kind: 'text' } as TmPathResolution['end'],
  Status: { kind: 'value', property: { type: 'enum', enum: 'acme.Status' } } as TmPathResolution['end'],
  Center: { kind: 'navigation', navigation: { target: 'acme.Center' } } as TmPathResolution['end'],
  Customer: { kind: 'navigation', navigation: { target: 'acme.Customer' } } as TmPathResolution['end'],
  Photo: { kind: 'image' } as TmPathResolution['end'],
};

/** A schema over {@link FIELDS}, where centers form a tree. */
const SCHEMA: ɵTmStudioSchema = {
  resolve: (path) => {
    const end = FIELDS[path];
    return end === undefined
      ? null
      : ({ root: 'acme.Line', key: path, steps: [], entity: 'acme.Line', end, label: signal(path), ...(end.kind === 'navigation' && { fkPath: `${path}Id` }) } as TmPathResolution);
  },
  tree: (entity) => entity === 'acme.Center',
};

/**
 * A document.
 *
 * @param members - Its members beside the format version.
 * @returns The document.
 */
function doc(members: Readonly<Record<string, unknown>>): TmReportDocument {
  return { formatVersion: 2, ...members } as unknown as TmReportDocument;
}

describe('the studio rules', () => {
  describe('the structural rules', () => {
    it('counts each list against its range, and a pivot against its two axes', () => {
      expect(ɵtmStudioRules(doc({ list: { columns: [] } }), 'List', SCHEMA)).toEqual([
        { code: 'Report.TermCount', pointer: '/list/columns', args: { count: 0, min: 1, max: 100, pointer: '/list/columns' } },
      ]);
      const pivot = ɵtmStudioRules(doc({ pivot: { rows: [], columns: [], measures: [{ expr: 'sum(Amount)' }] } }), 'Pivot', SCHEMA);
      expect(pivot.map(({ code, pointer, args }) => [code, pointer, args['count'], args['min'], args['max']])).toEqual([['Report.TermCount', '/pivot', 0, 1, 8]]);
    });

    it("checks a chart's dimensions by its type, its measure's type and its measure's display", () => {
      const pie = ɵtmStudioRules(doc({ chart: { type: 'pie', dimensions: [{ path: 'Center' }, { path: 'Status' }], measure: { path: 'Name' } } }), 'Chart', SCHEMA);
      expect(pie.map(({ code, pointer }) => [code, pointer])).toEqual([
        ['Report.ChartDimensions', '/chart/dimensions'],
        ['Report.ChartMeasureNotNumeric', '/chart/measure'],
      ]);
      const column = ɵtmStudioRules(doc({ chart: { type: 'column', dimensions: [{ path: 'Center' }], measure: { expr: 'sum(Amount)', display: 'date' } } }), 'Chart', SCHEMA);
      expect(column.map(({ code, pointer }) => [code, pointer])).toEqual([['Report.DisplayIncompatible', '/chart/measure/display']]);
    });

    it("finds an unknown path, a file outside a list, a tree that is none, a top out of range and an order's missing column", () => {
      const problems = ɵtmStudioRules(
        doc({
          summary: {
            columns: [{ path: 'Nope' }, { path: 'Photo' }, { path: 'Customer', tree: true }, { path: 'Center', tree: true }, { expr: 'sum(Amount)' }],
            top: 5000,
            orderBy: [{ term: 4 }, { term: 9 }],
          },
        }),
        'Summary',
        SCHEMA,
      );
      expect(problems.map(({ code, pointer }) => [code, pointer])).toEqual([
        ['Report.UnknownPath', '/summary/columns/0/path'],
        ['Report.BlobTermNotInList', '/summary/columns/1/path'],
        ['Report.NotATree', '/summary/columns/2/tree'],
        ['Report.TopOutOfRange', '/summary/top'],
        ['Report.UnknownMember', '/summary/orderBy/1/term'],
      ]);
    });

    it("checks the parameters' keys, ignoring case, and their count", () => {
      const parameters = [{ key: 'AsOf' }, { key: 'asof' }, { key: '1st' }, ...Array.from({ length: 18 }, (_, index) => ({ key: `P${index}` }))];
      const problems = ɵtmStudioRules(doc({ parameters, list: { columns: [{ path: 'Name' }] } }), 'List', SCHEMA);
      expect(problems.map(({ code, pointer }) => [code, pointer])).toEqual([
        ['Report.TermCount', '/parameters'],
        ['Report.ParameterKeyDuplicate', '/parameters/1/key'],
        ['Report.ParameterKeyInvalid', '/parameters/2/key'],
      ]);
    });

    it('counts every name the expressions use toward the limit, and checks the key of one the list lacks where it is first used', () => {
      // Twenty names in the filter, one with settings, and one more in a column: 21 stored once the save adds them.
      const filter = Array.from({ length: 20 }, (_, index) => `Amount > @P${index}`).join(' and ');
      const columns = [{ path: 'Name' }, { expr: 'Amount * @Rate' }];
      expect(
        ɵtmStudioRules(doc({ filter, parameters: [{ key: 'p0', label: 'First' }], list: { columns } }), 'List', SCHEMA).map(({ code, pointer, args }) => [code, pointer, args['count']]),
      ).toEqual([['Report.TermCount', '/parameters', 21]]);
      // Twenty in all is within it.
      expect(ɵtmStudioRules(doc({ filter, list: { columns: [{ path: 'Name' }] } }), 'List', SCHEMA)).toEqual([]);
      // A name too long for a key, used only in a column, is refused there.
      const long = `L${'x'.repeat(64)}`;
      expect(ɵtmStudioRules(doc({ list: { columns: [{ path: 'Name' }, { expr: `Amount * @${long}` }] } }), 'List', SCHEMA)).toEqual([
        { code: 'Report.ParameterKeyInvalid', pointer: '/list/columns/1/expr', args: { key: long, pointer: '/list/columns/1/expr' } },
      ]);
    });
  });

  describe('the joined clauses', () => {
    it("joins a pivot's measures as measures and its other terms as select, a path as its foreign key", () => {
      const joined = ɵtmStudioJoin(
        doc({ pivot: { rows: [{ path: 'Center' }], columns: [{ expr: 'year(PostingDate)' }], measures: [{ expr: 'sum(Amount)' }, { expr: 'max(Name)' }] } }),
        'Pivot',
        SCHEMA,
      );
      expect(joined.texts).toEqual({ select: 'CenterId, year(PostingDate)', measures: 'sum(Amount), max(Name)', orderBy: '' });
      expect(joined.pieces.map(({ clause, pointer, start }) => [clause, pointer, start])).toEqual([
        ['select', '/pivot/rows/0/path', 0],
        ['select', '/pivot/columns/0/expr', 10],
        ['measures', '/pivot/measures/0/expr', 0],
        ['measures', '/pivot/measures/1/expr', 13],
      ]);
    });

    it("joins a summary's aggregates as measures only while it shows totals, and its order expressions as orderBy", () => {
      const summary = (totals: boolean): TmReportDocument =>
        doc({ summary: { columns: [{ path: 'Status' }, { expr: 'sum(Amount)' }], totals, orderBy: [{ expr: 'sum(Amount)', desc: true }] } });
      expect(ɵtmStudioJoin(summary(true), 'Summary', SCHEMA).texts).toEqual({ select: 'Status', measures: 'sum(Amount)', orderBy: 'sum(Amount)' });
      expect(ɵtmStudioJoin(summary(false), 'Summary', SCHEMA).texts).toEqual({ select: 'Status, sum(Amount)', measures: '', orderBy: 'sum(Amount)' });
    });

    it("leaves a list's paths to the local rules, and a term the lexer refuses or whose parentheses do not balance out", () => {
      const joined = ɵtmStudioJoin(doc({ list: { columns: [{ path: 'Name' }, { expr: 'Amount * (2' }, { expr: "'open" }, { expr: 'Amount + 1' }] } }), 'List', SCHEMA);
      expect(joined.texts.select).toBe('Amount + 1');
      expect(joined.problems.map(({ code, pointer }) => [code, pointer])).toEqual([
        ['QX2002', '/list/columns/1/expr'],
        [expect.stringMatching(/^QX100\d$/), '/list/columns/2/expr'],
      ]);
    });

    it('maps a span back to the term it falls in, clamped to the term', () => {
      const joined = ɵtmStudioJoin(doc({ pivot: { rows: [{ path: 'Center' }], measures: [{ expr: 'sum(Amount)' }, { expr: 'max(Name)' }] } }), 'Pivot', SCHEMA);
      expect(ɵtmStudioUnjoin(joined, 'measures', 13, 9)).toEqual({ pointer: '/pivot/measures/1/expr', start: 0, length: 9 });
      expect(ɵtmStudioUnjoin(joined, 'measures', 11, 30)).toEqual({ pointer: '/pivot/measures/0/expr', start: 11, length: 0 });
      expect(ɵtmStudioUnjoin(joined, 'orderBy', 0, 1)).toBeNull();
    });
  });

  describe('the pointers', () => {
    it('names a term, an order item, a parameter card, a section, or General', () => {
      expect(ɵtmStudioLocate('/pivot/rows/0', 'Pivot')).toEqual({ section: 'rows', list: 'rows', index: 0 });
      expect(ɵtmStudioLocate('/pivot/columns/1/expr', 'Pivot')).toEqual({ section: 'pivotColumns', list: 'pivotColumns', index: 1, member: 'expr' });
      expect(ɵtmStudioLocate('/pivot/rows/0/attributes/2/path', 'Pivot')).toEqual({ section: 'attributes', list: 'attributes', index: 2, member: 'path' });
      expect(ɵtmStudioLocate('/pivot', 'Pivot')).toEqual({ section: 'rows' });
      // A member of the active block the panel shows nowhere, such as the totals, is General's.
      expect(ɵtmStudioLocate('/summary/totals', 'Summary')).toEqual({ section: 'general' });
      expect(ɵtmStudioLocate('/pivot/rowTotals', 'Pivot')).toEqual({ section: 'general' });
      expect(ɵtmStudioLocate('/chart/measure/display', 'Chart')).toEqual({ section: 'measure', list: 'measure', index: 0, member: 'display' });
      expect(ɵtmStudioLocate('/summary/orderBy/1/expr', 'Summary')).toEqual({ section: 'orderBy', index: 1, member: 'expr' });
      expect(ɵtmStudioLocate('/filter', 'List')).toEqual({ section: 'filter' });
      expect(ɵtmStudioLocate('/parameters/1/default', 'List')).toEqual({ section: 'parameters', index: 1, member: 'default' });
      expect(ɵtmStudioLocate('/list/top', 'List')).toEqual({ section: 'top' });
      expect(ɵtmStudioLocate('/summary/columns', 'List')).toEqual({ section: 'general' });
      expect(ɵtmStudioLocate('/formatVersion', 'List')).toEqual({ section: 'general' });
      expect(ɵtmStudioTermPointer('Chart', 'measure', 0)).toBe('/chart/measure');
    });

    it('lists the parameters in order of appearance, each first spelling once', () => {
      const document = doc({
        filter: 'PostingDate <= @AsOf and Center = @center',
        pivot: { rows: [{ expr: 'Amount * @Rate' }], measures: [{ expr: 'sum(Amount)' }], having: 'sum(Amount) > @Min + @asof' },
      });
      expect(ɵtmStudioNames(document, 'Pivot')).toEqual(['AsOf', 'center', 'Rate', 'Min']);
    });
  });

  describe('the overlay', () => {
    const ran = doc({ list: { columns: [{ path: 'Name' }, { path: 'Amount', format: { decimals: 2 } }] } });
    const result = tmReportResultFixture('List', { columns: [{ path: 'Name' }, { path: 'Amount', type: 'Numeric', format: { decimals: 2, grouping: true } }] });

    it("lays a label or a format over the run's result, the run's format completed", () => {
      const current = doc({ list: { columns: [{ path: 'Name', label1: 'Customer' }, { path: 'Amount', format: { decimals: 0 } }] } });
      expect(ɵtmStudioQuery(current, 'List')).toBe(ɵtmStudioQuery(ran, 'List'));
      expect(ɵtmStudioOverlay(current, ran, 'List', result)).toEqual({ terms: [{ label1: 'Customer' }, { format: { decimals: 0, grouping: true } }] });
    });

    it('runs again for a query edit, or for a presentation member cleared since the run', () => {
      expect(ɵtmStudioOverlay(doc({ list: { columns: [{ path: 'Name' }] } }), ran, 'List', result)).toBeNull();
      expect(ɵtmStudioOverlay(doc({ list: { columns: [{ path: 'Name' }, { path: 'Amount' }] } }), ran, 'List', result)).toBeNull();
    });

    it("re-renders a chart's type and options, unless the type takes another number of dimensions", () => {
      const chart = (type: string, options?: object): TmReportDocument =>
        doc({ chart: { type, dimensions: [{ path: 'Center' }, { path: 'Status' }], measure: { expr: 'sum(Amount)' }, ...(options && { options }) } });
      expect(ɵtmStudioOverlay(chart('bar'), chart('column', { stack: 'stacked' }), 'Chart', undefined)).toEqual({
        terms: [{}, {}, {}],
        chart: { type: 'bar', options: {} },
      });
      expect(ɵtmStudioOverlay(chart('pie'), chart('column'), 'Chart', undefined)).toBeNull();
    });
  });
});
