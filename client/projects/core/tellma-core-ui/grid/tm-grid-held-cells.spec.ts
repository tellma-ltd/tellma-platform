// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { form } from '@angular/forms/signals';

import type { TmLabelResolution } from '@tellma/core-ui/contracts';
import { provideTellmaUi } from '@tellma/core-ui';
import { TmGridHarness } from '@tellma/core-ui-testing';

import { TmGrid } from './tm-grid';
import { TmGridColumn } from './tm-grid-column';
import { TmGridEditorDef } from './tm-grid-templates';

// The cells whose model value is not what they show, which a page that saves
// the rows reads before it writes them, and the commit of an editor still
// open when a shortcut saves.

/** One grid row. */
interface Line {
  /** The row's identity. */
  readonly id: number;
  /** An amount. */
  readonly amount: number | null;
  /** An agent, resolved from pasted labels. */
  readonly agentId: number | null;
}

/** A grid with a number column and an entity column whose resolver the test answers. */
@Component({
  imports: [TmGrid, TmGridColumn, TmGridEditorDef],
  template: `
    <tm-grid
      gridId="held"
      [field]="f"
      [rowId]="rowId"
      [readonly]="readonly()"
      style="block-size: 240px"
    >
      <tm-grid-column key="amount" type="number" header="Amount" [readonly]="locked()" [width]="120" />
      <tm-grid-column key="agentId" type="entity" header="Agent" [width]="120" [resolvePastedLabels]="resolve">
        <!-- An entity column without a search or an editor of its own is read-only. -->
        <input *tmGridEditor />
      </tm-grid-column>
    </tm-grid>
  `,
})
class HeldHost {
  /** The grid. */
  readonly grid = viewChild.required<TmGrid<Line>>(TmGrid);
  /** The rows. */
  readonly model = signal<Line[]>([
    { id: 1, amount: 5, agentId: null },
    { id: 2, amount: null, agentId: null },
  ]);
  /** The field tree the grid edits. */
  readonly f = form(this.model);
  /** Whether the grid is read-only. */
  readonly readonly = signal(false);
  /** Whether the amounts are read-only. */
  readonly locked = signal(false);
  /** Answers the open resolution. */
  answer: (result: ReadonlyMap<string, TmLabelResolution<number>>) => void = () => undefined;
  /** Reads a row's identity. */
  readonly rowId = (row: Line): number => row.id;
  /** Resolves pasted labels once the test answers. */
  readonly resolve = (): Promise<ReadonlyMap<string, TmLabelResolution<number>>> =>
    new Promise((resolve) => (this.answer = resolve));
}

describe('tm-grid held cells', () => {
  /** Renders the host. */
  async function start(): Promise<{ host: HeldHost; harness: TmGridHarness }> {
    TestBed.configureTestingModule({ providers: [provideTellmaUi()] });
    const fixture = TestBed.createComponent(HeldHost);
    await fixture.whenStable();
    return {
      host: fixture.componentInstance,
      harness: await TestbedHarnessEnvironment.loader(fixture).getHarness(TmGridHarness),
    };
  }

  it('lists rejected text and pending lookups by row and column, each with its reason, until they settle', async () => {
    const { host, harness } = await start();
    expect(host.grid().heldCells()).toEqual([]);
    // Row 2 first, so the list's order is not the order of entry.
    await harness.openEditor(1, 0, 'type', 'xyz');
    await harness.commitEditor();
    await harness.openEditor(0, 0, 'type', 'abc');
    await harness.commitEditor();
    // Enter left the second row's amount active: up, then across to the first row's agent.
    for (const key of ['ArrowUp', 'ArrowRight']) {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
      await harness.getRowCount();
    }
    expect(await harness.getActiveCell()).toEqual({ row: 0, col: 1 });
    const data = new DataTransfer();
    data.setData('text/plain', 'Bob');
    document.querySelector('.tm-grid__scroller')!.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
    await vi.waitFor(() => expect(host.grid().pendingCount()).toBe(1));
    expect(host.model().map((line) => line.amount)).toEqual([null, null]);
    expect(host.grid().heldCells()).toEqual([
      { rowId: 1, column: 'amount', message: '‘abc’ is not a valid Amount.' },
      { rowId: 1, column: 'agentId', message: null },
      { rowId: 2, column: 'amount', message: '‘xyz’ is not a valid Amount.' },
    ]);

    host.answer(new Map([['Bob', { error: 'notFound' as const }]]));
    await vi.waitFor(() => expect(host.grid().pendingCount()).toBe(0));
    expect(host.grid().heldCells()[1]).toEqual({
      rowId: 1,
      column: 'agentId',
      message: 'No Agent named ‘Bob’',
    });

    // A cell the user can no longer edit is not one to fix, as in the error tally.
    host.locked.set(true);
    await harness.getRowCount();
    expect(host.grid().heldCells().map(({ column }) => column)).toEqual(['agentId']);
  });

  it('clearHistory drops the rejected text and the lookups in flight, so each cell shows its value again', async () => {
    const { host, harness } = await start();
    await harness.openEditor(0, 0, 'type', 'abc');
    await harness.commitEditor();
    for (const key of ['ArrowUp', 'ArrowRight']) {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
      await harness.getRowCount();
    }
    const data = new DataTransfer();
    data.setData('text/plain', 'Bob');
    document.querySelector('.tm-grid__scroller')!.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
    await vi.waitFor(() => expect(host.grid().heldCells().length).toBe(2));

    // --- Cancel: the page puts the rows back, then clears the grid ---
    host.model.set([
      { id: 1, amount: 5, agentId: null },
      { id: 2, amount: null, agentId: null },
    ]);
    host.grid().clearHistory();
    expect(await harness.getCellText(0, 0)).toBe('5');
    expect(await harness.getCellText(0, 1)).toBe('');
    expect([host.grid().heldCells(), host.grid().pendingCount()]).toEqual([[], 0]);

    // --- The lookup that answers late writes nothing ---
    host.answer(new Map([['Bob', { value: 12 }]]));
    await harness.getRowCount();
    expect(host.model()[0]).toMatchObject({ id: 1, amount: 5, agentId: null });
  });

  it('commitEdit commits the open editor and keeps focus on its cell', async () => {
    const { host, harness } = await start();
    await harness.openEditor(1, 0, 'type', '42');
    expect(host.model()[1]!.amount).toBeNull();
    host.grid().commitEdit();
    expect(host.model()[1]!.amount).toBe(42);
    expect(await harness.isEditorOpen()).toBe(false);
    expect(await harness.getActiveCell()).toEqual({ row: 1, col: 0 });
    expect(document.activeElement!.closest('[data-tm-cell]')).not.toBeNull();
  });

  it('commitEdit without an open editor does nothing, and takes no focus', async () => {
    const { host, harness } = await start();
    await harness.clickCell(0, 0);
    (document.activeElement as HTMLElement).blur();
    const outside = document.body.appendChild(document.createElement('button'));
    outside.focus();
    host.grid().commitEdit();
    await harness.getRowCount();
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });
});
