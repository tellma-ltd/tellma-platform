// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TmUrls, type TmReportCubeMember, type TmReportDrill, type TmReportResult } from '@tellma/core';
import { tmReportResultFixture } from '@tellma/core-testing';
import { TmPivotHarness } from '@tellma/core-ui-testing';

import { tmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import type { TmReportDrillEvent, TmReportExpansion } from './tm-report-context';
import { TmReportHost } from './tm-report-host';

// The Pivot renderer over a held cube: members labelled and ordered as the
// pivot shows them (a navigation by its display name, siblings by label, the
// phantom first and "(None)" last), cells formatted by their measure, the
// initial expansion and the host's, and a value cell's drill-through by its
// deepest member of each dimension: a subtree, a phantom's node, "(None)",
// a total adding nothing, and only leaf cells under leavesOnly.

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
  /** The result. */
  readonly result = input.required<TmReportResult>();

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
 *
 * @param drill - Drill facts over the default: no filter, the count's condition `Id > 0`, every cell drills.
 * @returns The result.
 */
function centers(drill: Partial<TmReportDrill> = {}): TmReportResult {
  return tmReportResultFixture('Pivot', {
    root: 'gl.Center',
    title: 'Centers',
    columns: [
      { kind: 'Navigation', path: 'Parent', entity: 'gl.Center', label: 'Parent', dimension: 0, axis: 0 },
      { path: 'CenterType', label: 'Type', dimension: 1, axis: 1 },
      { role: 'Measure', type: 'Numeric', label: 'Count', scale: 0 },
    ],
    cube: {
      rowLevels: [
        { dimension: 0, level: 1 },
        { dimension: 0, level: 2 },
      ],
      columnLevels: [{ dimension: 1, level: 0 }],
      rowMembers: [
        member(0, undefined, 0, 'Total', 0),
        member(1, 0, 1, 'Member', 0, { key: 1, display: { id: 1, code: 'Beta' } }),
        member(2, 1, 2, 'Phantom', 0),
        member(3, 1, 2, 'Member', 0, { key: 3, display: { id: 3, code: 'Beta 2' } }),
        member(4, 0, 1, 'Member', 0, { key: 4, display: { id: 4, code: 'Alpha' } }),
        member(5, 0, 1, 'None', 0),
      ],
      columnMembers: [member(0, undefined, 0, 'Total', 1), member(1, 0, 1, 'Member', 1, { key: 'Profit' }), member(2, 0, 1, 'Member', 1, { key: 'Cost' })],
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

/** A rendered pivot. */
interface TmRendered {
  /** The test host. */
  readonly test: TmReportPivotTest;
  /** The pivot's harness. */
  readonly pivot: TmPivotHarness;
}

/**
 * Renders a pivot in the rig and waits for its renderer.
 *
 * @param result - The result.
 * @returns The test host and the pivot's harness.
 */
async function render(result: TmReportResult): Promise<TmRendered> {
  await tmEntityRig({ access: { isSystem: true } });
  const fixture = TestBed.createComponent(TmReportPivotTest);
  fixture.componentRef.setInput('result', result);
  await tmSettleUntil(() => (fixture.nativeElement as HTMLElement).querySelector('tm-pivot [data-c]') !== null, 'the pivot renders');
  return { test: fixture.componentInstance, pivot: await TestbedHarnessEnvironment.loader(fixture).getHarness(TmPivotHarness) };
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
