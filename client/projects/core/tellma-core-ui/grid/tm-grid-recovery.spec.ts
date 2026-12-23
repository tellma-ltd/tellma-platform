// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Component, ErrorHandler, input, signal, type Type, viewChild } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { form } from '@angular/forms/signals';

import { provideTellmaUi } from '@tellma/core-ui';

import {
  ɵTM_GRID_EDITING_LOADER,
  type ɵTmGridEditingCode,
  type ɵTmGridRecoverySource,
} from './internal/grid-core';
import { ɵtmGridDeferredParts, ɵTmGridRecoveryBand } from './internal/grid-deferred';
import { ɵtmReloading } from './internal/grid-reload';
import { ɵTM_GRID_DEFERRED, type ɵTmGridDeferredParts } from './internal/grid-view';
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
    <tm-grid
      gridId="recovery"
      [field]="f"
      [rowId]="rowId"
      [readonly]="readonly()"
      style="block-size: 240px"
    >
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
  /** Whether the grid is read-only. */
  readonly readonly = signal(false);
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
    // Loaded here first, so that the waits below never time a cold load on a busy machine.
    await Promise.all([
      import('@tellma/core-ui/grid-editing'),
      import('./internal/grid-deferred'),
      import('./internal/grid-recovery'),
    ]);
    fixture = TestBed.createComponent(RecoveryHost);
    await fixture.whenStable();
    // The band asks for the recovery's own chunk as it renders.
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(root().querySelector('tm-grid-recovery')).not.toBeNull();
    });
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

  it('Discard puts back a value that an edit set between two waiting texts, not the one before it', async () => {
    await draft('Bob');
    // An edit in between, as a fill or a resolved paste makes: the cell holds Bob's id, so "Dana" replaces it.
    fixture.componentInstance.grid().applyTransaction([{ rowId: 1, key: 'agentId', value: 12 }]);
    press('ArrowUp');
    await pass();
    await draft('Dana');
    expect(fixture.componentInstance.model()[0]!.agentId).toBeNull();
    await pass(1000);
    await pass(2000);
    await pass(4000);
    button('Discard').click();
    await pass();
    expect(fixture.componentInstance.model()[0]!.agentId).toBe(12);
  });

  it('undoing a Discard brings back the text typed first, not a blank cell', async () => {
    await draft('Bob');
    press('ArrowUp');
    await pass();
    await draft('Dana');
    await pass(1000);
    await pass(2000);
    await pass(4000);
    button('Discard').click();
    await pass();
    const grid = fixture.componentInstance.grid();
    expect(fixture.componentInstance.model()[0]!.agentId).toBe(11);
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true }),
    );
    await pass();
    expect([fixture.componentInstance.model()[0]!.agentId, cell(0, 0)]).toEqual([null, 'Bob']);
    expect(grid.heldCells()).toMatchObject([{ rowId: 1, column: 'agentId' }]);
  });

  it('an undone commit is not redone: its lookup is withdrawn, so nothing would hold the cleared value', async () => {
    const chord = (key: string): void => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', {
          key,
          code: `Key${key.toUpperCase()}`,
          ctrlKey: true,
          bubbles: true,
        }),
      );
    };
    await draft('Bob');
    chord('z');
    await pass();
    chord('y');
    await pass();
    expect([fixture.componentInstance.model()[0]!.agentId, cell(0, 0)]).toEqual([11, 'Alice']);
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

describe('tm-grid recovery when its own chunk fails, or is not wanted', () => {
  /** Renders a grid over the deferred parts whose band is `band`, and waits until they arrived. */
  async function mount(
    readonly: boolean,
    band: Type<unknown>,
  ): Promise<ComponentFixture<RecoveryHost>> {
    const parts = await TestBed.inject(ɵTM_GRID_DEFERRED)();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideTellmaUi(),
        {
          provide: ɵTM_GRID_DEFERRED,
          useValue: () => Promise.resolve({ ...parts, recovery: band }),
        },
        { provide: ɵTM_GRID_EDITING_LOADER, useValue: new FlakyLoader().load },
        { provide: ErrorHandler, useValue: { handleError: () => undefined } },
      ],
      rethrowApplicationErrors: false,
    });
    const fixture = TestBed.createComponent(RecoveryHost);
    fixture.componentInstance.readonly.set(readonly);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await fixture.whenStable();
    return fixture;
  }

  /** A band that counts its renders, and holds nothing. */
  @Component({ selector: 'tm-test-band', template: '' })
  class Band {
    /** The bands rendered. */
    static made = 0;
    /** The grid. */
    readonly core = input<unknown>();
    constructor() {
      Band.made += 1;
    }
  }

  beforeEach(() => (Band.made = 0));

  it('a read-only grid renders no band, so it never asks for the chunk; an editable one does', async () => {
    await mount(true, Band);
    expect(Band.made).toBe(0);
    TestBed.resetTestingModule();
    await mount(false, Band);
    expect(Band.made).toBe(1);
  });

  it('a band whose chunk fails renders nothing and breaks nothing, and asks again as the editing code fails again', async () => {
    let online = false;
    @Component({ selector: 'tm-test-recovered', template: 'Recovered' })
    class Recovered {
      /** The grid. */
      readonly core = input<unknown>();
    }
    const load = vi.fn(() =>
      online
        ? Promise.resolve({ ɵTmGridRecovery: Recovered })
        : Promise.reject(new Error('The file did not arrive.')),
    );
    const failure = signal<unknown>(new Error('The editing code failed.'));
    const pendingCount = signal(0);
    @Component({
      imports: [ɵTmGridRecoveryBand],
      template: `<tm-grid-recovery-band [core]="core" />`,
    })
    class BandHost {
      /** The grid, as far as the band reads it. */
      readonly core = { editingFailure: failure, pendingCount } as unknown as ɵTmGridRecoverySource;
    }
    // The parts take the grid's loader of lazy files; this one loads what the test says.
    const { recovery } = ɵtmGridDeferredParts((() => load) as unknown as typeof ɵtmReloading);
    expect(recovery).toBe(ɵTmGridRecoveryBand);
    TestBed.configureTestingModule({ providers: [provideTellmaUi()] });
    const fixture = TestBed.createComponent(BandHost);
    await fixture.whenStable();
    expect([load.mock.calls.length, fixture.nativeElement.textContent]).toEqual([1, '']);
    online = true;
    failure.set(new Error('It failed again.'));
    await fixture.whenStable();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toBe('Recovered');
    });
  });
});

describe('tm-grid recovery when its chunk and the editing code both fail as the grid opens for editing', () => {
  afterEach(() => vi.useRealTimers());

  it('tries again by itself while entity text waits, one attempt at a time, until the text is looked up', async () => {
    let online = false;
    const recovery = vi.fn(() =>
      online ? import('./internal/grid-recovery') : Promise.reject(new Error('The file did not arrive.')),
    );
    await import('./internal/grid-recovery');
    const loader = new FlakyLoader();
    TestBed.configureTestingModule({
      providers: [
        provideTellmaUi(),
        {
          provide: ɵTM_GRID_DEFERRED,
          useValue: () =>
            Promise.resolve(ɵtmGridDeferredParts((() => recovery) as unknown as typeof ɵtmReloading)),
        },
        { provide: ɵTM_GRID_EDITING_LOADER, useValue: loader.load },
        { provide: ErrorHandler, useValue: { handleError: () => undefined } },
      ],
      rethrowApplicationErrors: false,
    });
    // --- A read-only grid with its deferred parts here, then opened for editing with the network down ---
    const fixture = TestBed.createComponent(RecoveryHost);
    fixture.componentInstance.readonly.set(true);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await fixture.whenStable();
    expect([recovery.mock.calls.length, loader.calls]).toEqual([0, 0]);
    fixture.componentInstance.readonly.set(false);
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(recovery).toHaveBeenCalled();
      expect(loader.calls).toBe(1);
    });
    await fixture.whenStable();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const pass = async (ms = 0): Promise<void> => {
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(ms);
      fixture.detectChanges();
    };
    const root = fixture.nativeElement as HTMLElement;
    const model = (): readonly Line[] => fixture.componentInstance.model();

    // --- Both failed, and nothing waits: nothing more is asked for ---
    await pass(60_000);
    expect(loader.calls).toBe(1);

    // --- Entity text waits: one attempt a round ---
    root.querySelector<HTMLElement>('.tm-grid__scroller')!.focus();
    const press = (key: string): void => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
    };
    press('ArrowDown');
    await pass();
    press('F2');
    await pass(); // the draft's own attempt fails before its text is committed
    const input = root.querySelector<HTMLInputElement>('input[data-tm-draft]')!;
    input.value = 'Bob';
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    // As Save or a click elsewhere commits it, which asks for nothing itself.
    const typed = loader.calls;
    fixture.componentInstance.grid().commitEdit();
    await pass();
    expect([model()[0]!.agentId, loader.calls]).toEqual([null, typed]);
    for (let round = 0; round < 3; round++) {
      await pass(4000);
      await pass();
    }
    expect([loader.calls, loader.most]).toEqual([typed + 3, 1]);

    // --- Both files load again: the text is looked up with no further gesture ---
    online = true;
    loader.works = true;
    await pass(4000);
    await vi.waitFor(async () => {
      await pass(100);
      expect(model()[0]!.agentId).toBe(12);
    });
  });
});

describe('tm-grid recovery when its deferred chunk fails too', () => {
  afterEach(() => vi.useRealTimers());

  it('loads the code again by itself while entity text waits, and only then, asking for that chunk after each failure', async () => {
    const parts = await TestBed.inject(ɵTM_GRID_DEFERRED)();
    await parts.recoveryStrings();
    TestBed.resetTestingModule();
    let online = false;
    const deferred = vi.fn((): Promise<ɵTmGridDeferredParts> =>
      online ? Promise.resolve(parts) : Promise.reject(new Error('The file did not arrive.')),
    );
    const loader = new FlakyLoader();
    TestBed.configureTestingModule({
      providers: [
        provideTellmaUi(),
        { provide: ɵTM_GRID_DEFERRED, useValue: deferred },
        { provide: ɵTM_GRID_EDITING_LOADER, useValue: loader.load },
        { provide: ErrorHandler, useValue: { handleError: () => undefined } },
      ],
      rethrowApplicationErrors: false,
    });
    const fixture = TestBed.createComponent(RecoveryHost);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await fixture.whenStable();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const pass = async (ms = 0): Promise<void> => {
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(ms);
      fixture.detectChanges();
    };
    const root = fixture.nativeElement as HTMLElement;

    // --- Both files failed, and nothing waits: nothing is asked for ---
    await pass(60_000);
    const before = deferred.mock.calls.length;
    await pass(60_000);
    expect([deferred.mock.calls.length, loader.calls]).toEqual([before, 1]);

    // --- Entity text waits: both are asked for again, one round at a time, until they arrive ---
    root.querySelector<HTMLElement>('.tm-grid__scroller')!.focus();
    const press = (key: string): void => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
    };
    press('ArrowDown');
    await pass();
    press('F2');
    const input = root.querySelector<HTMLInputElement>('input[data-tm-draft]')!;
    input.value = 'Bob';
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    press('Enter');
    await pass();
    await pass();
    const typed = [loader.calls, deferred.mock.calls.length];
    for (let round = 0; round < 2; round++) {
      await pass(4000);
      await pass();
    }
    expect([loader.calls, deferred.mock.calls.length]).toEqual(typed.map((calls) => calls + 2));
    expect(root.querySelector('tm-grid-recovery')).toBeNull();

    // --- The network is back: the next round loads the code, which looks the text up ---
    online = true;
    loader.works = true;
    await pass(4000);
    await vi.waitFor(async () => {
      await pass(100);
      expect(fixture.componentInstance.model()[0]!.agentId).toBe(12);
    });
    const arrived = deferred.mock.calls.length;
    await pass(60_000);
    expect(deferred.mock.calls.length).toBe(arrived);
  });
});

describe('ɵtmReloading', () => {
  it('shares one load among its callers, and keeps the one that succeeded', async () => {
    const file = { part: 1 };
    const load = vi.fn(() => Promise.resolve(file));
    const reload = ɵtmReloading(load, 'part');
    expect(await Promise.all([reload(), reload()])).toEqual([file, file]);
    expect(await reload()).toBe(file);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('loads as before after an error that names no file, or a module that is not the file', async () => {
    const load = vi
      .fn<() => Promise<{ readonly part?: number }>>()
      .mockRejectedValueOnce(new Error('The network dropped.'))
      .mockResolvedValueOnce({})
      .mockResolvedValue({ part: 1 });
    const reload = ɵtmReloading(load, 'part');
    await expect(reload()).rejects.toThrow('The network dropped.');
    await expect(reload()).rejects.toThrow('no part');
    expect(await reload()).toEqual({ part: 1 });
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('asks for the file the browser named, under a new address each time', async () => {
    const url = `${location.origin}/no-such-file.js`;
    const load = vi.fn((): Promise<{ readonly part: number }> =>
      Promise.reject(new TypeError(`Failed to fetch dynamically imported module: ${url}`)),
    );
    const reload = ɵtmReloading(load, 'part');
    await reload().catch(() => undefined);
    const asked: string[] = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      // Each failure names the address that attempt asked for.
      const error = String(await reload().catch((failure: unknown) => failure));
      asked.push(error.slice(error.indexOf(url)));
    }
    expect(asked[0]).toMatch(/no-such-file\.js\?retry=\d+$/);
    expect(asked[1]).toMatch(/no-such-file\.js\?retry=\d+$/);
    expect(asked[1]).not.toBe(asked[0]);
    expect(load).toHaveBeenCalledTimes(1);
  });
});
