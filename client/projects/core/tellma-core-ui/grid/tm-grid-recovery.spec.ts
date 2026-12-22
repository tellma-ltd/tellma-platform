// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Component, ErrorHandler, signal, viewChild } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { form } from '@angular/forms/signals';

import { provideTellmaUi } from '@tellma/core-ui';

import { ɵTM_GRID_EDITING_LOADER, type ɵTmGridEditingCode } from './internal/grid-core';
import { ɵtmReloadEditingCode } from './internal/grid-recovery';
import { TmGrid } from './tm-grid';
import { TmGridColumn } from './tm-grid-column';

// Entity text typed before the grid's editing code arrived waits for that
// code. When its load fails, the grid loads it again by itself, a bounded
// number of times, then offers Retry and Discard; the text stays in its cell
// throughout.

/** One grid row. */
interface Line {
  /** The row's identity. */
  readonly id: number;
  /** The agent, whose text is looked up by the column's search. */
  readonly agentId: number | null;
  /** An amount. */
  readonly amount: number | null;
}

/** An agent the column searches. */
interface Agent {
  /** The agent's id. */
  readonly id: number;
  /** The agent's label. */
  readonly label: string;
}

/** The agents. */
const AGENTS: readonly Agent[] = [
  { id: 11, label: 'Alice' },
  { id: 12, label: 'Bob' },
];

/** A grid with an entity column and a number column. */
@Component({
  imports: [TmGrid, TmGridColumn],
  template: `
    <tm-grid gridId="recovery" [field]="f" [rowId]="rowId" style="block-size: 240px">
      <tm-grid-column
        key="agentId"
        type="entity"
        header="Agent"
        [width]="140"
        [search]="search"
        [itemId]="agentId"
        [itemLabel]="agentLabel"
        [format]="formatAgent"
      />
      <tm-grid-column key="amount" type="number" header="Amount" [width]="120" />
    </tm-grid>
  `,
})
class RecoveryHost {
  /** The grid. */
  readonly grid = viewChild.required<TmGrid<Line>>(TmGrid);
  /** The rows. */
  readonly model = signal<Line[]>([
    { id: 1, agentId: 11, amount: 5 },
    { id: 2, agentId: null, amount: null },
  ]);
  /** The field tree the grid edits. */
  readonly f = form(this.model);
  /** Reads a row's identity. */
  readonly rowId = (row: Line): number => row.id;
  /** Finds the agents whose label contains the query. */
  readonly search = (query: string): Promise<{ items: readonly Agent[]; hasMore: boolean }> =>
    Promise.resolve({
      items: AGENTS.filter((agent) => agent.label.toLowerCase().includes(query.toLowerCase())),
      hasMore: false,
    });
  /** An agent's id. */
  readonly agentId = (agent: Agent): number => agent.id;
  /** An agent's label. */
  readonly agentLabel = (agent: Agent): string => agent.label;
  /** Displays an agent id as its label. */
  readonly formatAgent = (id: unknown): string =>
    AGENTS.find((agent) => agent.id === id)?.label ?? '';
}

/** A loader that fails until it is told to load, counting its calls and those still running. */
class FlakyLoader {
  /** How many times the grid asked. */
  calls = 0;
  /** Whether the next call loads. */
  works = false;
  /** Ends the running call when `held`. */
  finish: () => void = () => undefined;
  /** Whether a call stays open until `finish()`. */
  held = false;
  /** The most calls open at once. */
  most = 0;
  /** The calls open now. */
  private open = 0;

  /** Loads the code, or fails. */
  readonly load = async (): Promise<ɵTmGridEditingCode> => {
    this.calls += 1;
    this.open += 1;
    this.most = Math.max(this.most, this.open);
    if (this.held) {
      await new Promise<void>((resolve) => (this.finish = resolve));
    }
    this.open -= 1;
    if (!this.works) {
      throw new Error('The file did not arrive.');
    }
    return import('@tellma/core-ui/grid-editing');
  };
}

describe('tm-grid recovery of its editing code', () => {
  let loader: FlakyLoader;
  let fixture: ComponentFixture<RecoveryHost>;

  /** Advances the fake clock, rendering before and after. */
  async function pass(ms = 0): Promise<void> {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(ms);
    fixture.detectChanges();
  }

  /** The grid's root. */
  function root(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  /** What the status band says. */
  function band(): string {
    return root().querySelector('.tm-grid__status')!.textContent!.trim();
  }

  /** The band's button with a label. */
  function button(label: string): HTMLButtonElement {
    return [...root().querySelectorAll<HTMLButtonElement>('.tm-grid__status button')].find(
      (candidate) => candidate.textContent!.trim() === label,
    )!;
  }

  /** The text a cell shows. */
  function cell(row: number, col: number): string {
    return root()
      .querySelector(`[data-tm-cell][data-row="${row}"][data-col="${col}"]`)!
      .textContent!.trim();
  }

  /** Presses a key where focus is. */
  function press(key: string): void {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );
  }

  /** Types text into the active cell's draft and commits it, which moves down. */
  async function draft(text: string): Promise<void> {
    press('F2');
    const input = root().querySelector<HTMLInputElement>('input[data-tm-draft]')!;
    input.value = text;
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    press('Enter');
    await pass();
  }

  /** Renders the grid, its preload failed and its deferred chunk loaded, with the first cell active. */
  beforeEach(async () => {
    loader = new FlakyLoader();
    TestBed.configureTestingModule({
      providers: [
        provideTellmaUi(),
        { provide: ɵTM_GRID_EDITING_LOADER, useValue: loader.load },
        { provide: ErrorHandler, useValue: { handleError: () => undefined } },
      ],
      rethrowApplicationErrors: false,
    });
    // The chunks load over the real clock; everything after it runs on the fake one.
    await import('@tellma/core-ui/grid-editing');
    fixture = TestBed.createComponent(RecoveryHost);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await fixture.whenStable();
    expect(root().querySelector('tm-grid-recovery')).not.toBeNull();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    root().querySelector<HTMLElement>('.tm-grid__scroller')!.focus();
    press('ArrowDown');
    await pass();
    loader.calls = 0;
  });

  afterEach(() => vi.useRealTimers());

  it('asks for nothing by itself while no entity text waits', async () => {
    await pass(60_000);
    expect([loader.calls, band()]).toEqual([0, '']);
  });

  it('loads again by itself after longer and longer waits, and looks the text up once the code arrives', async () => {
    await draft('Bob');
    // The commit's own gesture asked once.
    expect([loader.calls, cell(0, 0), band()]).toEqual([1, 'Bob', '1 cell resolving']);
    await pass(999);
    expect(loader.calls).toBe(1);
    await pass(1);
    expect(loader.calls).toBe(2);
    await pass(1999);
    expect(loader.calls).toBe(2);
    loader.works = true;
    await pass(1);
    await vi.waitFor(async () => {
      await pass(1);
      expect(fixture.componentInstance.model()[0]!.agentId).toBe(12);
    });
    expect([loader.calls, cell(0, 0), loader.most]).toEqual([3, 'Bob', 1]);
    expect(root().querySelector('tm-grid-recovery')).toBeNull();
    expect(fixture.componentInstance.grid().pendingCount()).toBe(0);
  });

  it('makes one attempt at a time: the next wait starts only once an attempt has ended', async () => {
    await draft('Bob');
    loader.held = true;
    await pass(1000);
    expect(loader.calls).toBe(2);
    await pass(5000);
    expect(loader.calls).toBe(2);
    loader.finish();
    await pass(2000);
    expect([loader.calls, loader.most]).toEqual([3, 1]);
  });

  it('stops after three attempts with the text kept, and Retry starts over', async () => {
    await draft('Bob');
    await pass(1000);
    await pass(2000);
    await pass(4000);
    await pass(600_000);
    expect(loader.calls).toBe(4);
    expect(root().querySelector('.tm-grid__status [role=alert]')!.textContent).toBe(
      'The editor didn’t load, so the text you typed isn’t looked up yet.',
    );
    expect(cell(0, 0)).toBe('Bob');
    expect(fixture.componentInstance.grid().heldCells()).toEqual([
      { rowId: 1, column: 'agentId', message: null },
    ]);

    // --- Retry: at once, then by itself again ---
    button('Retry').click();
    await pass();
    expect([loader.calls, band()]).toEqual([5, '1 cell resolving']);
    expect(root().querySelector('.tm-grid__scroller')!.contains(document.activeElement)).toBe(true);
    loader.works = true;
    await pass(2000);
    await vi.waitFor(async () => {
      await pass(1);
      expect(fixture.componentInstance.model()[0]!.agentId).toBe(12);
    });
  });

  it('Discard puts back the values the text replaced, each cell its first', async () => {
    await draft('Bob');
    await draft('Alice');
    press('ArrowUp');
    await pass();
    press('ArrowUp');
    await pass();
    await draft('Dana');
    expect(fixture.componentInstance.model().map((line) => line.agentId)).toEqual([null, null]);
    await pass(1000);
    await pass(2000);
    await pass(4000);
    button('Discard').click();
    await pass();
    expect(fixture.componentInstance.model().map((line) => line.agentId)).toEqual([11, null]);
    expect([cell(0, 0), cell(1, 0), band()]).toEqual(['Alice', '', '']);
    expect(fixture.componentInstance.grid().heldCells()).toEqual([]);
    const calls = loader.calls;
    await pass(60_000);
    expect(loader.calls).toBe(calls);
  });

  it('an undone commit no longer waits', async () => {
    await draft('Bob');
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true }),
    );
    await pass();
    expect([fixture.componentInstance.model()[0]!.agentId, band()]).toEqual([11, '']);
    const calls = loader.calls;
    await pass(60_000);
    expect(loader.calls).toBe(calls);
  });

  it('a number needs no editing code: its draft commits, and nothing waits or loads by itself', async () => {
    press('ArrowRight');
    await pass();
    await draft('7');
    expect([fixture.componentInstance.model()[0]!.amount, band()]).toEqual([7, '']);
  });
});

describe('ɵtmReloadEditingCode', () => {
  it("uses the grid's own loader for an error that names no file", async () => {
    const code = {} as ɵTmGridEditingCode;
    const load = vi.fn(() => Promise.resolve(code));
    expect(await ɵtmReloadEditingCode(new Error('No editing code after 50 ms.'), load)).toBe(code);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('asks for the file the browser named, under a new address each time', async () => {
    const load = vi.fn();
    const url = `${location.origin}/no-such-file.js`;
    let error: unknown = new TypeError(`Failed to fetch dynamically imported module: ${url}`);
    const asked: string[] = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      // Each failure names the address that attempt asked for.
      error = await ɵtmReloadEditingCode(error, load).catch((failure: unknown) => failure);
      asked.push(String(error).slice(String(error).indexOf(url)));
    }
    expect(asked[0]).toMatch(/no-such-file\.js\?retry=\d+$/);
    expect(asked[1]).toMatch(/no-such-file\.js\?retry=\d+$/);
    expect(asked[1]).not.toBe(asked[0]);
    expect(load).not.toHaveBeenCalled();
  });
});
