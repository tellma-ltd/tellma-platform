// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TM_NOW, TmApi, TmTelemetry, type TmSecurableRef } from '@tellma/core';

import { ɵtmScheduleTiles, type ɵTmScheduledTile } from './tm-dashboard-scheduler';
import type { TmTileModel } from './tm-dashboard-tile';
import type { TmTileList } from './tm-list-tiles';
import type { TmWidgetRun } from './tm-widget-context';

// The grid's scheduler on a fake clock: TM_NOW and the timers move only
// when the spec moves them. Each fake tile records its ticks and runs until
// the spec ends the run, as a report tile's host does; the scheduler times
// each tile's next run from its last run's end, holds every run while the
// document is hidden, the API is offline or the dashboard is edited, and
// catches up every overdue tile at once when they hold again.

/** A minute, in milliseconds. */
const MINUTE = 60_000;

/** A tile the spec drives. */
interface TmFakeTile extends ɵTmScheduledTile {
  /** The tick flags the scheduler sent, in order. */
  readonly ticks: { readonly clear: boolean; readonly background: boolean }[];
  /** Ends the running run at the clock's time. */
  end(): void;
}

/** The clock's time, in epoch milliseconds. */
let now = 0;

/**
 * A fake tile that has shown a result, its last run having ended at the clock's time.
 *
 * @param key - Its key.
 * @param refreshMinutes - Its interval; `null` for none.
 * @param extra - A list, a denial or a body that never reported.
 * @returns The tile.
 */
function tile(
  key: string,
  refreshMinutes: number | null,
  extra: { readonly list?: TmTileList; readonly denied?: TmSecurableRef; readonly live?: boolean } = {},
): TmFakeTile {
  const running = signal(false);
  const endedAt = signal<number | null>(extra.live ? null : now);
  const model = { key, refreshMinutes, list: extra.list ?? null, denied: extra.denied ?? null } as unknown as TmTileModel;
  const ticks: { clear: boolean; background: boolean }[] = [];
  return {
    tile: signal(model).asReadonly(),
    run: signal<TmWidgetRun | null>(extra.live ? null : { status: 'ready' }).asReadonly(),
    ɵendedAt: endedAt.asReadonly(),
    ɵrunning: running.asReadonly(),
    ticks,
    ɵtick: (clear, background) => {
      ticks.push({ clear, background });
      running.set(true);
    },
    end: () => {
      running.set(false);
      endedAt.set(now);
    },
  };
}

describe("the dashboard grid's scheduler", () => {
  let visible: WritableSignal<boolean>;
  let online: WritableSignal<boolean>;
  let paused: WritableSignal<boolean>;
  let presenting: WritableSignal<boolean>;
  let tiles: WritableSignal<readonly ɵTmScheduledTile[]>;
  let events: { readonly name: string; readonly props: unknown }[];

  /**
   * Moves the clock and the timers forward, and lets the effects run.
   *
   * @param ms - How far, in milliseconds.
   */
  async function advance(ms: number): Promise<void> {
    now += ms;
    await vi.advanceTimersByTimeAsync(ms);
    TestBed.tick();
  }

  /**
   * Starts the scheduler over tiles.
   *
   * @param list - The tiles, in reading order.
   */
  function start(...list: TmFakeTile[]): void {
    tiles.set(list);
    TestBed.runInInjectionContext(() => ɵtmScheduleTiles({ tiles, paused, presenting, visible }));
    TestBed.tick();
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    now = Date.UTC(2026, 11, 10, 10, 0);
    visible = signal(true);
    online = signal(true);
    paused = signal(false);
    presenting = signal(false);
    tiles = signal([]);
    events = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: TM_NOW, useValue: () => now },
        { provide: TmApi, useValue: { online } },
        { provide: TmTelemetry, useValue: { event: (name: string, props: unknown) => events.push({ name, props }) } },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("runs a tile its interval after its last run ended, silently, and times the next run from that run's end", async () => {
    const sales = tile('w1', 5);
    start(sales);

    await advance(5 * MINUTE - 1);
    expect(sales.ticks).toEqual([]);
    await advance(1);
    expect(sales.ticks).toEqual([{ clear: false, background: true }]);
    expect(events).toEqual([{ name: 'tm.dashboard.refreshed', props: { trigger: 'auto', tiles: '1' } }]);

    // The run takes two minutes; the next is due five minutes after it ends, never overlapping it.
    await advance(2 * MINUTE);
    expect(sales.ticks).toHaveLength(1);
    sales.end();
    TestBed.tick();
    await advance(5 * MINUTE - 1);
    expect(sales.ticks).toHaveLength(1);
    await advance(1);
    expect(sales.ticks).toHaveLength(2);
  });

  it("refreshes each tile on its own interval, and never a tile with none", async () => {
    const fast = tile('w1', 1);
    const slow = tile('w2', 5);
    const never = tile('w3', null);
    start(fast, slow, never);

    for (let minute = 1; minute <= 5; minute++) {
      await advance(MINUTE);
      fast.end();
      TestBed.tick();
    }
    expect(fast.ticks).toHaveLength(5);
    expect(slow.ticks).toHaveLength(1);
    expect(never.ticks).toEqual([]);
  });

  it('never ticks a built-in list, a denied tile, or a body that never reported a run', async () => {
    const list = tile('home.to-me', 1, { list: {} as TmTileList });
    const denied = tile('w2', 1, { denied: ['core.Report', 'Read'] });
    const live = tile('w3', 1, { live: true });
    start(list, denied, live);

    await advance(10 * MINUTE);
    expect([list.ticks, denied.ticks, live.ticks]).toEqual([[], [], []]);
  });

  it('holds every run while the document is hidden, then runs every overdue tile at once, in reading order', async () => {
    const first = tile('w1', 5);
    const second = tile('w2', 1);
    const third = tile('w3', 30);
    start(first, second, third);

    visible.set(false);
    TestBed.tick();
    await advance(20 * MINUTE);
    expect([first.ticks, second.ticks, third.ticks]).toEqual([[], [], []]);

    const order: string[] = [];
    for (const each of [first, second, third]) {
      const tick = each.ɵtick;
      each.ɵtick = (clear, background) => {
        order.push(each.tile().key);
        tick(clear, background);
      };
    }
    visible.set(true);
    TestBed.tick();
    expect(order).toEqual(['w1', 'w2']);
    expect(events.at(-1)).toEqual({ name: 'tm.dashboard.refreshed', props: { trigger: 'auto', tiles: '2-5' } });
  });

  it('holds every run while the API is offline, and while the dashboard is edited', async () => {
    const sales = tile('w1', 1);
    start(sales);

    online.set(false);
    TestBed.tick();
    await advance(3 * MINUTE);
    expect(sales.ticks).toEqual([]);
    online.set(true);
    TestBed.tick();
    expect(sales.ticks).toHaveLength(1);

    sales.end();
    paused.set(true);
    TestBed.tick();
    await advance(3 * MINUTE);
    expect(sales.ticks).toHaveLength(1);
    paused.set(false);
    TestBed.tick();
    expect(sales.ticks).toHaveLength(2);
  });

  it('sends foreground runs in present mode, which keep the session alive', async () => {
    const sales = tile('w1', 1);
    start(sales);
    presenting.set(true);
    TestBed.tick();

    await advance(MINUTE);
    expect(sales.ticks).toEqual([{ clear: false, background: false }]);
  });

  it('keeps one timer, armed again for a tile added later', async () => {
    const first = tile('w1', 10);
    start(first);
    await advance(2 * MINUTE);

    const added = tile('w2', 1);
    tiles.set([first, added]);
    TestBed.tick();
    await advance(MINUTE);
    expect(added.ticks).toHaveLength(1);
    expect(first.ticks).toEqual([]);
    expect(vi.getTimerCount()).toBe(1);
  });

  it('runs nothing after its injection context ends', async () => {
    const sales = tile('w1', 1);
    start(sales);
    TestBed.resetTestingModule();

    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(sales.ticks).toEqual([]);
  });
});
