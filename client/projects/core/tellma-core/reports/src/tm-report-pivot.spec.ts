// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, input, model, viewChild } from '@angular/core';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { TmLocalization, TmUrls, type TmJsonObject, type TmReportCube, type TmReportCubeMember, type TmReportDrill, type TmReportResult } from '@tellma/core';
import { tmReportResultFixture, tmTestEntities } from '@tellma/core-testing';
import { TmPivot } from '@tellma/core-ui/pivot';
import { TmPivotHarness } from '@tellma/core-ui-testing';

import { tmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import type { TmReportDrillEvent, TmReportExpansion } from './tm-report-context';
import { TmReportHost } from './tm-report-host';

// The Pivot renderer over a held cube: members labelled and ordered as the
// pivot shows them (a navigation by its display name, siblings and roots by
// label in their dimension's direction, the phantom first and "(None)" last,
// again on a language switch),
// a dimension named by its axis and its position on it, cells formatted by
// their measure and each measure's widest value, the initial expansion and
// the host's, which Expand all and Collapse all set axis by axis, which a
// run with other arguments drops and a refresh carries by the members'
// identities, and a value cell's drill-through by its deepest member of
// each dimension: a subtree, a phantom's node with its "(direct)" chip,
// "(None)", a text member's slots by their names, a total adding nothing,
// and only leaf cells under leavesOnly.

/** A host showing a held pivot, with its expansion bound. */
@Component({
  selector: 'tm-report-pivot-test',
  imports: [TmReportHost],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: ':host { display: flex; flex-direction: column; block-size: 600px; inline-size: 900px; }',
  template: `
    <tm-report-host [report]="{ id: 42 }" [declarations]="[]" [held]="result()" [(expansion)]="expansion" (drill)="drilled.push($event)" />
  `,
})
class TmReportPivotTest {
  /** The result; none to run the report. */
  readonly result = input<TmReportResult | undefined>(undefined);

  /** The host. */
  readonly host = viewChild.required(TmReportHost);

  /** The host's expansion. */
  readonly expansion = model<TmReportExpansion | undefined>(undefined);

  /** The drills the host emitted. */
  readonly drilled: TmReportDrillEvent[] = [];
}

/**
 * A member of a cube axis.
 *
 * @param id - Its id.
 * @param parent - Its parent's id.
 * @param depth - Its depth.
 * @param kind - What it is.
 * @param dimension - Its dimension.
 * @param more - Its key and display.
 * @returns The member.
 */
function member(id: number, parent: number | undefined, depth: number, kind: TmReportCubeMember['kind'], dimension: number, more: Partial<TmReportCubeMember> = {}): TmReportCubeMember {
  return { id, ...(parent !== undefined && { parent }), depth, kind, dimension, level: depth, ...more };
}

/**
 * Centers by parent down the rows (Beta with its phantom and Beta 2 under
 * it, Alpha, "(None)") and by type across the columns, one count measure.
 * The server numbers each axis's dimensions from 0, so both are 0 unless
 * the column's is given.
 *
 * @param drill - Drill facts over the default: no filter, the count's condition `Id > 0`, every cell drills.
 * @param columnDimension - The column dimension's number.
 * @returns The result.
 */
function centers(drill: Partial<TmReportDrill> = {}, columnDimension = 0): TmReportResult {
  return tmReportResultFixture('Pivot', {
    root: 'test.Center',
    title: 'Centers',
    columns: [
      { kind: 'Navigation', path: 'Parent', entity: 'test.Center', label1: 'Parent', dimension: 0, axis: 0 },
      { path: 'CenterType', label1: 'Type', dimension: columnDimension, axis: 1 },
      { role: 'Measure', type: 'Numeric', label1: 'Count', scale: 0 },
    ],
    cube: {
      rowLevels: [
        { dimension: 0, level: 1 },
        { dimension: 0, level: 2 },
      ],
      columnLevels: [{ dimension: columnDimension, level: 0 }],
      rowMembers: [
        member(0, undefined, 0, 'Total', 0),
        member(1, 0, 1, 'Member', 0, { key: 1, display: { id: 1, code: 'Beta' } }),
        // A phantom repeats its node's key and display row.
        member(2, 1, 2, 'Phantom', 0, { key: 1, display: { id: 1, code: 'Beta' } }),
        member(3, 1, 2, 'Member', 0, { key: 3, display: { id: 3, code: 'Beta 2' } }),
        member(4, 0, 1, 'Member', 0, { key: 4, display: { id: 4, code: 'Alpha' } }),
        member(5, 0, 1, 'None', 0),
      ],
      columnMembers: [
        member(0, undefined, 0, 'Total', columnDimension),
        member(1, 0, 1, 'Member', columnDimension, { key: 'Profit' }),
        member(2, 0, 1, 'Member', columnDimension, { key: 'Cost' }),
      ],
      cells: [
        [0, 0, '1215'],
        [1, 1, '10'],
        [2, 1, '4'],
        [3, 1, '6'],
        [4, 2, '1200'],
        [5, 1, '5'],
        [1, 0, '10'],
        [4, 0, '1200'],
        [5, 0, '5'],
        [0, 1, '15'],
        [0, 2, '1200'],
      ],
    },
    drill: { segment: 'centers', terms: [null, null, 'Id > 0'], columns: [], leavesOnly: false, ...drill },
  });
}

/**
 * A run's centers by parent: the same members as {@link centers}, under
 * other ids, and with `more` members after them.
 *
 * @param args - The arguments the run had.
 * @param ids - The ids of Beta, its phantom, Beta 2, Alpha and "(None)".
 * @param more - Further row members.
 * @returns The result.
 */
function ran(args: TmJsonObject, ids: readonly [number, number, number, number, number], more: readonly TmReportCubeMember[] = []): TmReportResult {
  const base = centers();
  const [beta, phantom, beta2, alpha, none] = ids;
  const cube: TmReportCube = {
    ...base.cube!,
    rowMembers: [
      member(0, undefined, 0, 'Total', 0),
      member(beta, 0, 1, 'Member', 0, { key: 1, display: { id: 1, code: 'Beta' } }),
      member(phantom, beta, 2, 'Phantom', 0, { key: 1, display: { id: 1, code: 'Beta' } }),
      member(beta2, beta, 2, 'Member', 0, { key: 3, display: { id: 3, code: 'Beta 2' } }),
      member(alpha, 0, 1, 'Member', 0, { key: 4, display: { id: 4, code: 'Alpha' } }),
      member(none, 0, 1, 'None', 0),
      ...more,
    ],
    cells: [[0, 0, '1215']],
  };
  return { ...base, cube, arguments: Object.entries(args).map(([key, value]) => ({ key, value, source: 'Supplied' as const })) };
}

/**
 * Customers by name down the rows, with no total, as the server orders
 * them (Beta, Alpha, Gamma), each name in two content languages, one count
 * measure.
 *
 * @returns The result.
 */
function byName(): TmReportResult {
  const name = (id: number, english: string, arabic: string): TmReportCubeMember =>
    member(id, undefined, 1, 'Member', 0, { key: english, display: { name1: english, name2: arabic } });
  return tmReportResultFixture('Pivot', {
    root: 'acme.Customer',
    title: 'Names',
    columns: [
      { kind: 'Text', path: 'Name', label1: 'Name', dimension: 0, axis: 0 },
      { role: 'Measure', type: 'Numeric', label1: 'Count', scale: 0 },
    ],
    cube: {
      rowLevels: [{ dimension: 0, level: 0 }],
      columnLevels: [],
      rowMembers: [name(1, 'Beta', 'ب'), name(2, 'Alpha', 'ت'), name(3, 'Gamma', 'أ')],
      columnMembers: [member(0, undefined, 0, 'Total', 0)],
      cells: [
        [1, 0, '2'],
        [2, 0, '999'],
        [3, 0, '-100'],
      ],
    },
    drill: { segment: 'customers', terms: [null, 'Id > 0'], columns: [], leavesOnly: false },
  });
}

/** A rendered pivot. */
interface TmRendered {
  /** The test host. */
  readonly test: TmReportPivotTest;
  /** The pivot's harness. */
  readonly pivot: TmPivotHarness;
  /** The pivot's model, as the renderer hands it to the pivot. */
  readonly model: () => ReturnType<TmPivot['model']>;
}

/**
 * Renders a pivot in the rig and waits for its renderer: a held result, or
 * the report's run as the rig's server answers it.
 *
 * @param result - The held result; none to run the report.
 * @param options - The rig's options.
 * @param setup - Scripts the rig's server before the host mounts.
 * @returns The test host, the pivot's harness and its model.
 */
async function render(result: TmReportResult | undefined, options: TmEntityRigOptions = {}, setup: (rig: Awaited<ReturnType<typeof tmEntityRig>>) => void = () => undefined): Promise<TmRendered> {
  const rig = await tmEntityRig({ access: { isSystem: true }, ...options });
  setup(rig);
  const fixture = TestBed.createComponent(TmReportPivotTest);
  fixture.componentRef.setInput('result', result);
  await tmSettleUntil(() => (fixture.nativeElement as HTMLElement).querySelector('tm-pivot [data-c]') !== null, 'the pivot renders');
  return {
    test: fixture.componentInstance,
    pivot: await TestbedHarnessEnvironment.loader(fixture).getHarness(TmPivotHarness),
    model: () => (fixture.debugElement.query(By.directive(TmPivot)).componentInstance as TmPivot).model(),
  };
}

/**
 * Clicks a value cell and waits for the drill.
 *
 * @param pivot - The pivot's harness.
 * @param row - The row's label, or a pattern it matches.
 * @param column - The data column, from 0.
 */
async function click(pivot: TmPivotHarness, row: string | RegExp, column: number): Promise<void> {
  await (await pivot.getValueCell(row, column)).click();
  await tmSettle();
}

describe('the pivot renderer', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('labels the members and orders siblings by label, the phantom first and "(None)" last, with the cells formatted', async () => {
    const { pivot } = await render(centers());
    expect(await pivot.getLabel()).toBe('Centers');
    // The phantom's label is its parent's, which the pivot marks as the parent's own rows.
    expect(await pivot.getRowLabels()).toEqual(['Alpha', 'Beta', 'Beta (direct)', 'Beta 2', '(None)', 'Total']);
    // The corner names the rows' dimension and the column level's.
    expect(await pivot.getHeaderTexts()).toEqual([['Parent Type', 'Profit', 'Cost', 'Total']]);
    expect(await (await pivot.getValueCell('Alpha', 1)).getText()).toBe('1,200');
    expect(await (await pivot.getValueCell('Total', 2)).getText()).toBe('1,215');
  });

  it('lends the host what it shows, rows in the order drawn and the total last, which a collapse follows', async () => {
    const { test, pivot } = await render(centers());
    const visible = (): ReturnType<NonNullable<ReturnType<TmReportHost['ɵvisible']>>> => test.host().ɵvisible()!();
    expect(visible().columns).toEqual([
      { path: 'row', label: 'Parent' },
      { path: '1.0', label: 'Profit' },
      { path: '2.0', label: 'Cost' },
      { path: '0.0', label: 'Total' },
    ]);
    expect(visible().rows.map((row) => row.cells['row'])).toEqual(await pivot.getRowLabels());
    expect(visible().rows.find((row) => row.cells['row'] === 'Alpha')!.cells).toEqual({ row: 'Alpha', '1.0': null, '2.0': '1,200', '0.0': '1,200' });
    expect([visible().total, visible().truncated]).toEqual([6, false]);

    await (await pivot.getCell({ role: 'rowheader', text: /^Beta$/ })).toggle();
    await tmSettle();
    expect(visible().rows.map((row) => row.cells['row'])).toEqual(['Alpha', 'Beta', '(None)', 'Total']);
  });

  it('lends at most 200 rows by 50 columns, with the uncut total and the cut marked', async () => {
    // 205 customers down the rows and 55 types across, beside each axis's total.
    const pad = (n: number): string => String(n).padStart(3, '0');
    const result = tmReportResultFixture('Pivot', {
      root: 'acme.Customer',
      title: 'Wide',
      columns: [
        { kind: 'Text', path: 'Name', label1: 'Name', dimension: 0, axis: 0 },
        { path: 'Type', label1: 'Type', dimension: 1, axis: 1 },
        { role: 'Measure', type: 'Numeric', label1: 'Count', scale: 0 },
      ],
      cube: {
        rowLevels: [{ dimension: 0, level: 0 }],
        columnLevels: [{ dimension: 1, level: 0 }],
        rowMembers: [
          member(0, undefined, 0, 'Total', 0),
          ...Array.from({ length: 205 }, (_, index) => member(index + 1, 0, 1, 'Member', 0, { key: `C${pad(index + 1)}`, display: { name: `C${pad(index + 1)}` } })),
        ],
        columnMembers: [member(0, undefined, 0, 'Total', 1), ...Array.from({ length: 55 }, (_, index) => member(index + 1, 0, 1, 'Member', 1, { key: `T${pad(index + 1)}` }))],
        cells: [
          [0, 0, '205'],
          [1, 1, '1'],
        ],
      },
      drill: { segment: 'customers', terms: [null, null, 'Id > 0'], columns: [], leavesOnly: false },
    });
    const { test } = await render(result);
    const visible = test.host().ɵvisible()!();
    expect(visible.rows).toHaveLength(200);
    expect(visible.columns).toHaveLength(50);
    // Every row's cells are the columns kept, no more.
    const paths = visible.columns.map((column) => column.path);
    expect(visible.rows.every((row) => JSON.stringify(Object.keys(row.cells)) === JSON.stringify(paths))).toBe(true);
    expect(visible.rows[0]!.cells['row']).toBe('C001');
    // 205 members and the total row.
    expect([visible.total, visible.truncated]).toEqual([206, true]);
  });

  it("keeps its expansion in the host, which a collapse writes", async () => {
    const { test, pivot } = await render(centers());
    await (await pivot.getCell({ role: 'rowheader', text: /^Beta$/ })).toggle();
    await tmSettle();
    expect(test.expansion()).toEqual({ rows: [], columns: [] });
    expect(await pivot.getRowLabels()).toEqual(['Alpha', 'Beta', '(None)', 'Total']);
  });

  it('drills a leaf by its node, a parent by its subtree, a phantom by its parent\'s node and "(None)" by null', async () => {
    const { test, pivot } = await render(centers());
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const urls = TestBed.inject(TmUrls);

    await click(pivot, 'Beta 2', 0);
    await click(pivot, /^Beta$/, 0);
    await click(pivot, 'Beta (direct)', 0);
    await click(pivot, '(None)', 0);

    expect(navigate.mock.calls.map(([url]) => url)).toEqual([
      urls.list('centers', { filter: "ParentId = 3 and CenterType = 'Profit' and (Id > 0)" }),
      urls.list('centers', { filter: "descendantOf(Parent.Id, 1) and CenterType = 'Profit' and (Id > 0)" }),
      urls.list('centers', { filter: "ParentId = 1 and CenterType = 'Profit' and (Id > 0)" }),
      urls.list('centers', { filter: "ParentId = null and CenterType = 'Profit' and (Id > 0)" }),
    ]);
    expect(test.drilled[0]?.chips).toEqual([
      { label: 'Parent', value: 'Beta 2' },
      { label: 'Type', value: 'Profit' },
      { label: 'Measure', value: 'Count' },
    ]);
    // The phantom's chip reads as the pivot shows it, apart from its parent's subtree.
    expect(test.drilled.map((event) => event.chips[0]?.value)).toEqual(['Beta 2', 'Beta', 'Beta (direct)', '(None)']);
  });

  it('names a dimension by its axis and its position on it, whether the axes number from 0 each or across both', async () => {
    for (const columnDimension of [0, 1]) {
      const { pivot } = await render(centers({}, columnDimension));
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      // The rows read through the row dimension and the columns through the column dimension, each named in the corner.
      expect(await pivot.getRowLabels(), String(columnDimension)).toEqual(['Alpha', 'Beta', 'Beta (direct)', 'Beta 2', '(None)', 'Total']);
      expect(await pivot.getHeaderTexts()).toEqual([['Parent Type', 'Profit', 'Cost', 'Total']]);
      await click(pivot, 'Beta 2', 1);
      expect(navigate.mock.calls.map(([url]) => url)).toEqual([TestBed.inject(TmUrls).list('centers', { filter: "ParentId = 3 and CenterType = 'Cost' and (Id > 0)" })]);
      TestBed.resetTestingModule();
    }
  });

  it('sets one axis with Expand all and Collapse all, the other keeping its initial expansion', async () => {
    const { test, pivot } = await render(centers());
    // Beta opens initially; collapsing the columns leaves it open.
    test.host().collapseAll('columns');
    await tmSettle();
    expect(test.expansion()).toEqual({ rows: [1], columns: [] });
    expect(await pivot.getRowLabels()).toEqual(['Alpha', 'Beta', 'Beta (direct)', 'Beta 2', '(None)', 'Total']);
    test.host().collapseAll('rows');
    await tmSettle();
    expect(await pivot.getRowLabels()).toEqual(['Alpha', 'Beta', '(None)', 'Total']);
    test.host().expandAll('columns');
    await tmSettle();
    expect(test.expansion()).toEqual({ rows: [], columns: [0] });
    test.host().expandAll();
    await tmSettle();
    expect(test.expansion()).toEqual({ rows: [0, 1], columns: [0] });
  });

  it('drops the expansion when a run with other arguments lands, as its ids name other members', async () => {
    const answers = [ran({}, [1, 2, 3, 4, 5]), ran({ Year: 2025 }, [2, 3, 4, 1, 5])];
    const { test, pivot } = await render(undefined, {}, (rig) => rig.api.respond('reports/run', () => answers.shift()!));
    await (await pivot.getCell({ role: 'rowheader', text: /^Beta$/ })).toggle();
    await tmSettle();
    expect(test.expansion()).toEqual({ rows: [], columns: [] });

    test.host().setArgs({ Year: 2025 });
    await tmSettleUntil(() => answers.length === 0 && test.expansion() === undefined, 'the run lands');
    // The initial expansion: Beta, now id 2, opens.
    await tmSettle();
    expect(await pivot.getRowLabels()).toEqual(['Alpha', 'Beta', 'Beta (direct)', 'Beta 2', '(None)', 'Total']);
  });

  it('carries the expansion through a refresh with the same arguments by the members, a new parent opening as it would at first', async () => {
    const delta = [member(6, 0, 1, 'Member', 0, { key: 6, display: { id: 6, code: 'Delta' } }), member(7, 6, 2, 'Member', 0, { key: 7, display: { id: 7, code: 'Delta 2' } })];
    const answers = [ran({ Year: 2025 }, [1, 2, 3, 4, 5]), ran({ Year: 2025 }, [2, 3, 4, 1, 5], delta)];
    const { test, pivot } = await render(undefined, {}, (rig) => rig.api.respond('reports/run', () => answers.shift()!));
    await (await pivot.getCell({ role: 'rowheader', text: /^Beta$/ })).toggle();
    await tmSettle();
    expect(test.expansion()).toEqual({ rows: [], columns: [] });

    test.host().run();
    await tmSettleUntil(() => answers.length === 0 && test.expansion()?.rows.length === 1, 'the refresh lands');
    // Beta, now id 2, stays shut; Delta, new, opens.
    expect(test.expansion()).toEqual({ rows: [6], columns: [] });
    await tmSettle();
    expect(await pivot.getRowLabels()).toEqual(['Alpha', 'Beta', 'Delta', 'Delta 2', '(None)', 'Total']);
  });

  it('carries the expansion to the same members when a member is inserted before them and the later ids are renumbered', async () => {
    // Pre-order ids, as the server numbers them after sorting: a parent, then its children.
    const run = (members: readonly TmReportCubeMember[]): TmReportResult => {
      const base = ran({ Year: 2025 }, [1, 2, 3, 4, 5]);
      return { ...base, cube: { ...base.cube!, rowMembers: [member(0, undefined, 0, 'Total', 0), ...members] } };
    };
    const node = (id: number, parent: number, depth: number, key: number, code: string): TmReportCubeMember =>
      member(id, parent, depth, 'Member', 0, { key, display: { id: key, code } });
    const answers = [
      run([node(1, 0, 1, 4, 'Alpha'), node(2, 1, 2, 6, 'Alpha 2'), node(3, 0, 1, 8, 'Gamma'), node(4, 3, 2, 9, 'Gamma 2')]),
      // Beta arrives between them; Gamma, 3 before, is now 5.
      run([node(1, 0, 1, 4, 'Alpha'), node(2, 1, 2, 6, 'Alpha 2'), node(3, 0, 1, 1, 'Beta'), node(4, 3, 2, 3, 'Beta 2'), node(5, 0, 1, 8, 'Gamma'), node(6, 5, 2, 9, 'Gamma 2')]),
    ];
    const { test, pivot } = await render(undefined, {}, (rig) => rig.api.respond('reports/run', () => answers.shift()!));
    await (await pivot.getCell({ role: 'rowheader', text: /^Alpha$/ })).toggle();
    await tmSettle();
    expect(test.expansion()).toEqual({ rows: [3], columns: [] });

    test.host().run();
    await tmSettleUntil(() => answers.length === 0 && test.expansion()?.rows.length === 2, 'the refresh lands');
    // Alpha stays shut, Gamma (id 5 now) stays open, and Beta, new, opens as it would at first.
    expect(test.expansion()).toEqual({ rows: [3, 5], columns: [] });
    await tmSettle();
    expect(await pivot.getRowLabels()).toEqual(['Alpha', 'Beta', 'Beta 2', 'Gamma', 'Gamma 2', 'Total']);
  });

  it("reads a text member's slot that its display row leaves out as null, and labels it by a slot it has", async () => {
    const base = byName();
    const arabicOnly = member(4, undefined, 1, 'Member', 0, { key: 'ض', display: { name2: 'ض' } });
    const result: TmReportResult = { ...base, cube: { ...base.cube!, rowMembers: [...base.cube!.rowMembers, arabicOnly], cells: [...base.cube!.cells, [4, 0, '1']] } };
    const { pivot } = await render(result, { languages: 2 });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    expect(await pivot.getRowLabels()).toContain('ض');
    await click(pivot, 'ض', 0);
    expect(navigate.mock.calls.map(([url]) => url)).toEqual([TestBed.inject(TmUrls).list('customers', { filter: "Name1 = null and Name2 = 'ض' and (Id > 0)" })]);
  });

  it('sorts first-level members with no total by label, again on a language switch, and drills a text member by its slots', async () => {
    const { test, pivot } = await render(byName(), { languages: 2 });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    expect(await pivot.getRowLabels()).toEqual(['Alpha', 'Beta', 'Gamma']);

    TestBed.inject(TmLocalization).setLanguage('ar');
    await tmSettleUntil(() => document.querySelector('tm-pivot')?.textContent?.includes('أ') === true, 'the labels follow the language');
    expect(await pivot.getRowLabels()).toEqual(['أ', 'ب', 'ت']);
    // Each slot is read by its name.
    await click(pivot, 'أ', 0);
    expect(navigate.mock.calls.map(([url]) => url)).toEqual([TestBed.inject(TmUrls).list('customers', { filter: "Name1 = 'Gamma' and Name2 = 'أ' and (Id > 0)" })]);
    expect(test.drilled[0]?.chips[0]).toEqual({ label: 'Name', value: 'أ' });
  });

  it('sorts a descending text dimension by label from last to first, again on a language switch', async () => {
    const names = byName();
    const descending: TmReportResult = { ...names, columns: [{ ...names.columns[0]!, order: 'desc' }, names.columns[1]!] };
    const { pivot } = await render(descending, { languages: 2 });
    expect(await pivot.getRowLabels()).toEqual(['Gamma', 'Beta', 'Alpha']);

    TestBed.inject(TmLocalization).setLanguage('ar');
    await tmSettleUntil(() => document.querySelector('tm-pivot')?.textContent?.includes('أ') === true, 'the labels follow the language');
    expect(await pivot.getRowLabels()).toEqual(['ت', 'ب', 'أ']);
  });

  it('sorts the siblings of a descending navigation tree by label from last to first, the phantom still first and "(None)" still last', async () => {
    const tree = centers();
    const { pivot } = await render({ ...tree, columns: [{ ...tree.columns[0]!, order: 'desc' }, ...tree.columns.slice(1)] });
    expect(await pivot.getRowLabels()).toEqual(['Beta', 'Beta (direct)', 'Beta 2', 'Alpha', '(None)', 'Total']);
  });

  it("drills a text member by its slots' wire names, an acronym's leading capitals all lowercased", async () => {
    // A multilingual SKUName group: the server names its slots skuName and skuName2, not sKUName.
    const { chunk } = tmTestEntities();
    const customer = chunk.entities.find((entity) => entity.name === 'acme.Customer')!;
    const sku = (slot: 1 | 2, json: string): (typeof customer.properties)[number] => ({
      ...customer.properties.find((property) => property.name === (slot === 1 ? 'Name1' : 'Name2'))!,
      name: slot === 1 ? 'SKUName' : 'SKUName2',
      json,
      multilingual: { group: 'SKUName', slot },
    });
    const patched = { ...chunk, entities: chunk.entities.map((entity) => (entity === customer ? { ...customer, properties: [...customer.properties, sku(1, 'skuName'), sku(2, 'skuName2')] } : entity)) };
    const base = byName();
    const result: TmReportResult = {
      ...base,
      columns: [{ ...base.columns[0]!, path: 'SKUName', label1: 'SKU' }, base.columns[1]!],
      cube: { ...base.cube!, rowMembers: [member(1, undefined, 1, 'Member', 0, { key: 'A-1', display: { skuName: 'A-1', skuName2: 'أ-1' } })], cells: [[1, 0, '3']] },
    };
    const { pivot } = await render(result, { languages: 2, chunk: patched });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await click(pivot, 'A-1', 0);
    expect(navigate.mock.calls.map(([url]) => url)).toEqual([TestBed.inject(TmUrls).list('customers', { filter: "SKUName = 'A-1' and SKUName2 = 'أ-1' and (Id > 0)" })]);
  });

  it("sizes each measure's columns by its widest value: the most integer digits, a negative one on a tie", async () => {
    const { model } = await render(byName());
    // 999 and -100 both have three integer digits; the negative one is wider.
    expect(model().widest(0)).toBe('-100');
  });

  it('adds nothing for a total, and under leavesOnly drills only cells whose members are both deepest', async () => {
    const { pivot } = await render(centers({ leavesOnly: true }));
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    expect(await (await pivot.getValueCell('Alpha', 1)).isActivatable()).toBe(true);
    expect(await (await pivot.getValueCell('Alpha', 2)).isActivatable()).toBe(false);
    expect(await (await pivot.getValueCell('Beta 2', 0)).isActivatable()).toBe(true);
    expect(await (await pivot.getValueCell('Total', 0)).isActivatable()).toBe(false);
    TestBed.resetTestingModule();

    const all = await render(centers());
    const everyNavigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await click(all.pivot, 'Total', 2);
    expect(everyNavigate.mock.calls.map(([url]) => url)).toEqual([TestBed.inject(TmUrls).list('centers', { filter: '(Id > 0)' })]);
    expect(navigate).not.toHaveBeenCalled();
  });
});
