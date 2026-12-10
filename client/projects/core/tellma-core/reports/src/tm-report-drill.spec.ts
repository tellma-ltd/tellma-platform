// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmPathResolution, TmReportDrill, TmReportResult } from '@tellma/core';
import { tmReportResultFixture, type TmReportFixtureColumn } from '@tellma/core-testing';

import { ɵtmReportDrillFilter, ɵtmReportDrillRowMembers, type ɵTmReportDrillMember } from './tm-report-drill';

// The drill-through filter, as a pure function of the result, the
// coordinate and the paths' resolutions: each member's condition by its
// column's kind, the measures' `or`, and the bound filter first.

/** The resolutions the tests read: a foreign key's path for a navigation, the slots for a text term. */
const RESOLUTIONS: Readonly<Record<string, Partial<TmPathResolution>>> = {
  Currency: { fkPath: 'CurrencyId', end: { kind: 'navigation' } as TmPathResolution['end'] },
  'Customer.Currency': { fkPath: 'Customer.CurrencyId', end: { kind: 'navigation' } as TmPathResolution['end'] },
  Name: { end: { kind: 'text', slots: [{ name: 'Name' }, { name: 'Name2' }, { name: 'Name3' }] } as unknown as TmPathResolution['end'] },
  'Customer.Name': { end: { kind: 'text', slots: [{ name: 'Name' }, { name: 'Name2' }] } as unknown as TmPathResolution['end'] },
};

/**
 * Reads a path the way the entity model would, from {@link RESOLUTIONS}.
 *
 * @param path - The path.
 * @returns Its resolution; `null` for a path the table does not hold.
 */
function resolve(path: string): TmPathResolution | null {
  const resolution = RESOLUTIONS[path];
  return resolution === undefined ? null : ({ end: { kind: 'scalar' }, ...resolution } as TmPathResolution);
}

/**
 * A summary over the given dimensions and one measure, with drill facts.
 *
 * @param dimensions - The dimension columns.
 * @param drill - The drill facts over the default: segment `customers`, the measure's condition `Amount > 0`, no filter.
 * @returns The result.
 */
function summary(dimensions: readonly TmReportFixtureColumn[], drill: Partial<TmReportDrill> = {}): TmReportResult {
  return tmReportResultFixture('Summary', {
    root: 'acme.Customer',
    columns: [...dimensions, { role: 'Measure', type: 'Numeric', label: 'Amount' }],
    drill: { segment: 'customers', terms: [...dimensions.map(() => null), 'Amount > 0'], columns: [], leavesOnly: false, ...drill },
  });
}

/**
 * A member of the first column.
 *
 * @param values - Its values.
 * @param subtree - Whether it stands for its subtree.
 * @returns The member.
 */
function member(values: readonly (string | number | boolean | null)[], subtree?: boolean): ɵTmReportDrillMember {
  return { column: 0, values, text: '', ...(subtree !== undefined && { subtree }) };
}

describe('the drill-through filter', () => {
  it('compares a flat navigation member by its foreign key, and "(None)" with null', () => {
    const result = summary([{ kind: 'Navigation', path: 'Currency', entity: 'acme.Currency' }]);
    expect(ɵtmReportDrillFilter(result, [member([7, 'Birr'])], [], resolve)).toBe('CurrencyId = 7');
    expect(ɵtmReportDrillFilter(result, [member([null, null])], [], resolve)).toBe('CurrencyId = null');
  });

  it("compares a tree member with children of its own as its subtree, and a long id as text", () => {
    const result = summary([{ kind: 'Navigation', path: 'Customer.Currency', entity: 'acme.Currency' }]);
    expect(ɵtmReportDrillFilter(result, [member([12, 'East'], true)], [], resolve)).toBe('descendantOf(Customer.Currency.Id, 12)');
    expect(ɵtmReportDrillFilter(result, [member(['9007199254740993', 'Far'])], [], resolve)).toBe('Customer.CurrencyId = 9007199254740993');
  });

  it('writes each value type as the server binds it', () => {
    const cases: readonly [TmReportFixtureColumn['type'], string | number | boolean, string][] = [
      ['Date', '2026-03-01T00:00:00', "PostingDate = cast('2026-03-01', 'date')"],
      ['DateTime', '2026-03-01T08:05:00', "PostingDate = cast('2026-03-01T08:05:00', 'datetime')"],
      ['DateTimeOffset', '2026-03-01T08:05:00+03:00', "PostingDate = cast('2026-03-01T08:05:00+03:00', 'datetimeoffset')"],
      ['Guid', '0F8FAD5B-D9CB-469F-A165-70867728950E', "PostingDate = cast('0f8fad5b-d9cb-469f-a165-70867728950e', 'guid')"],
      ['Numeric', '12.50', 'PostingDate = 12.50'],
      ['Bool', true, 'PostingDate = true'],
      ['String', "O'Neil", "PostingDate = 'O''Neil'"],
    ];
    for (const [type, value, expected] of cases) {
      const result = summary([{ path: 'PostingDate', type }]);
      expect(ɵtmReportDrillFilter(result, [member([value])], [], resolve)).toBe(expected);
    }
    expect(ɵtmReportDrillFilter(summary([{ path: 'PostingDate', type: 'Date' }]), [member([null])], [], resolve)).toBe('PostingDate = null');
  });

  it("compares a text term's every slot, an empty one with null, under the path's prefix", () => {
    const own = summary([{ kind: 'Text', path: 'Name', cells: 3 }]);
    expect(ɵtmReportDrillFilter(own, [member(['Acme', '', null])], [], resolve)).toBe("Name = 'Acme' and Name2 = null and Name3 = null");
    const related = summary([{ kind: 'Text', path: 'Customer.Name', cells: 2 }]);
    expect(ɵtmReportDrillFilter(related, [member(['Acme', 'أكمي'])], [], resolve)).toBe("Customer.Name = 'Acme' and Customer.Name2 = 'أكمي'");
  });

  it("compares an expression dimension's bound text with its value, and refuses one without its text", () => {
    const result = summary([{ kind: 'Expression', expression: 'year(PostingDate)', type: 'Numeric' }], { terms: ['year(PostingDate)', null] });
    expect(ɵtmReportDrillFilter(result, [member([2026])], [], resolve)).toBe('(year(PostingDate)) = 2026');
    const unbound = summary([{ kind: 'Expression', expression: 'year(PostingDate)', type: 'Numeric' }]);
    expect(() => ɵtmReportDrillFilter(unbound, [member([2026])], [], resolve)).toThrow(TypeError);
  });

  it("joins the bound filter first, the members in order, then the measures' conditions by or, and none when one has none", () => {
    const result = tmReportResultFixture('Summary', {
      root: 'acme.Customer',
      columns: [
        { kind: 'Navigation', path: 'Currency', entity: 'acme.Currency' },
        { path: 'Region' },
        { role: 'Measure', type: 'Numeric', label: 'Debit' },
        { role: 'Measure', type: 'Numeric', label: 'Credit' },
        { role: 'Measure', type: 'Numeric', label: 'Count' },
      ],
      drill: { segment: 'customers', filter: 'IsActive = true', terms: [null, null, 'Direction = 1', 'Direction = -1', null], columns: [], leavesOnly: false },
    });
    const members: ɵTmReportDrillMember[] = [
      { column: 0, values: [3, 'USD'], text: 'USD' },
      { column: 1, values: ['East'], text: 'East' },
    ];
    expect(ɵtmReportDrillFilter(result, members, [2, 3], resolve)).toBe(
      "(IsActive = true) and CurrencyId = 3 and Region = 'East' and ((Direction = 1) or (Direction = -1))",
    );
    expect(ɵtmReportDrillFilter(result, members, [2, 4], resolve)).toBe("(IsActive = true) and CurrencyId = 3 and Region = 'East'");
    expect(ɵtmReportDrillFilter(result, [], [], resolve)).toBe('(IsActive = true)');
  });

  it('is null when nothing restricts the rows, and refuses a result without drill facts', () => {
    const result = summary([{ path: 'Region' }], { terms: [null, null] });
    expect(ɵtmReportDrillFilter(result, [], [1], resolve)).toBeNull();
    const plain = tmReportResultFixture('Summary', { columns: [{ path: 'Region' }] });
    expect(() => ɵtmReportDrillFilter(plain, [], [], resolve)).toThrow(TypeError);
  });

  it("reads a summary row's members at their ordinals, skipping measures, images and files, and none for the totals", () => {
    const result = tmReportResultFixture('Summary', {
      columns: [
        { kind: 'Navigation', path: 'Currency', entity: 'acme.Currency' },
        { kind: 'Image', blobKind: 'image' },
        { path: 'Region' },
        { role: 'Measure', type: 'Numeric' },
      ],
      rows: [[3, 'USD', 51, 'thumb', 'East', '10']],
    });
    const row = result.table!.rows.rows[0]!;
    expect(ɵtmReportDrillRowMembers(result, row, (_, values) => values.join('|'))).toEqual([
      { column: 0, values: [3, 'USD'], text: '3|USD' },
      { column: 2, values: ['East'], text: 'East' },
    ]);
    expect(ɵtmReportDrillRowMembers(result, null, () => '')).toEqual([]);
  });
});
