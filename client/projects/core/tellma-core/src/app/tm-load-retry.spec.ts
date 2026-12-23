// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTellmaTesting, TmFakeApi, TmFakeTelemetry } from '@tellma/core-testing';

import { tmLoadRetry, type TmLoadRetry } from './tm-load-retry';

// A load tried again until it succeeds: the waits that double up to a cap,
// their jitter, what cuts a wait short, that two attempts never overlap, that
// none runs with no server in reach, what is reported, and what ends the
// attempts.

/** What a browser throws for a module that failed to load. */
const LOST = new TypeError('Failed to fetch dynamically imported module');

describe('tmLoadRetry', () => {
  /** The scripted load: it fails until a test says otherwise. */
  const load = vi.fn<() => Promise<string>>();
  /** What a load that succeeded hands its result to. */
  const use = vi.fn<(loaded: string) => unknown>();
  let retry: TmLoadRetry;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    // Half way between the jitter's bounds, so a wait is its nominal length.
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    load.mockReset().mockRejectedValue(LOST);
    use.mockReset();
    TestBed.configureTestingModule({ providers: [provideTellmaTesting()] });
  });

  afterEach(() => {
    retry.stop();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** Starts the load. */
  const start = async (): Promise<void> => {
    retry = tmLoadRetry(TestBed.inject(Injector), 'tm-test', load, use);
    await vi.advanceTimersByTimeAsync(0);
    TestBed.tick();
  };

  /** Sets whether the server is reachable, and runs what follows from it. */
  const online = async (value: boolean): Promise<void> => {
    TestBed.inject(TmFakeApi).setOnline(value);
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(0);
  };

  /** How long until the next attempt, which it runs. */
  const nextWait = async (): Promise<number> => {
    const loads = load.mock.calls.length;
    const from = Date.now();
    await vi.advanceTimersToNextTimerAsync();
    expect(load).toHaveBeenCalledTimes(loads + 1);
    return Date.now() - from;
  };

  it('loads at once, and hands over what loaded once, with nothing left to run', async () => {
    load.mockResolvedValue('module');
    await start();
    expect(use.mock.calls).toEqual([['module']]);
    expect(vi.getTimerCount()).toBe(0);
    retry.nudge();
    await online(false);
    await online(true);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('waits twice as long after each failure, up to 5 minutes, and reports the repeated failure once', async () => {
    await start();
    const waits: number[] = [];
    for (let index = 0; index < 10; index++) {
      waits.push(await nextWait());
    }
    expect(waits).toEqual([2, 4, 8, 16, 32, 64, 128, 256, 300, 300].map((seconds) => seconds * 1_000));
    expect(load).toHaveBeenCalledTimes(11);
    expect(TestBed.inject(TmFakeTelemetry).errors().length).toBe(1);
    load.mockResolvedValue('module');
    await nextWait();
    expect(use).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    [0, 1_600],
    [1, 2_400],
  ])('moves a wait by up to a fifth either way: a random %d waits %d ms', async (random, expected) => {
    vi.mocked(Math.random).mockReturnValue(random);
    await start();
    await vi.advanceTimersByTimeAsync(expected - 1);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('tries at once when the server becomes reachable, and starts the waits over; becoming unreachable tries nothing', async () => {
    await start();
    for (let index = 0; index < 5; index++) {
      await nextWait();
    }
    const before = load.mock.calls.length;
    await online(false);
    expect(load).toHaveBeenCalledTimes(before);
    await online(true);
    expect(load).toHaveBeenCalledTimes(before + 1);
    expect(await nextWait()).toBe(2_000);
  });

  it('starts while the server is unreachable, and tries at once when it becomes reachable', async () => {
    TestBed.inject(TmFakeApi).setOnline(false);
    await start();
    expect(load).toHaveBeenCalledTimes(1);
    await online(true);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('tries nothing while the server is unreachable, however long, and once when it becomes reachable', async () => {
    await start();
    await online(false);
    retry.nudge();
    await vi.advanceTimersByTimeAsync(600_000);
    retry.nudge();
    expect(load).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    await online(true);
    expect(load).toHaveBeenCalledTimes(2);
    expect(await nextWait()).toBe(2_000);
  });

  it('tries when the server is back even if it went between two looks, as no look at it sees every change', async () => {
    await start();
    // The wait ends while the server is unreachable, which is over before the app looks again.
    TestBed.inject(TmFakeApi).setOnline(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(load).toHaveBeenCalledTimes(1);
    await online(true);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('reports a failure again only when its kind changes, whatever address the file was asked for at', async () => {
    const errors = (): number => TestBed.inject(TmFakeTelemetry).errors().length;
    const lost = (address: string): TypeError => new TypeError(`Failed to fetch dynamically imported module: https://acme.example/chunk-A.js${address}`);
    load.mockRejectedValue(lost(''));
    await start();
    for (const address of ['#1', '#2', '#13']) {
      load.mockRejectedValue(lost(address));
      await nextWait();
    }
    expect(errors()).toBe(1);
    // The server's return is no news of the file.
    await online(false);
    await online(true);
    expect(errors()).toBe(1);

    // The file loads and its own code fails; then it is lost again.
    load.mockRejectedValue(new SyntaxError('The module does not export that name.'));
    await nextWait();
    await nextWait();
    expect(errors()).toBe(2);
    load.mockRejectedValue(lost('#17'));
    await nextWait();
    expect(errors()).toBe(3);
  });

  it('never runs two attempts at once: nothing cuts in while one is in flight', async () => {
    await start();
    let fail!: () => void;
    load.mockImplementation(() => new Promise((_, reject) => (fail = () => reject(LOST))));
    retry.nudge();
    expect(load).toHaveBeenCalledTimes(2);
    // Every trigger while the attempt hangs.
    retry.nudge();
    await online(false);
    await online(true);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(load).toHaveBeenCalledTimes(2);
    // It fails: one wait follows, whose cut leaves no second timer behind.
    fail();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(1);
    retry.nudge();
    expect(vi.getTimerCount()).toBe(0);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('ends on stop, whether it waits or an attempt is in flight', async () => {
    await start();
    retry.stop();
    retry.nudge();
    await online(false);
    await online(true);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(load).toHaveBeenCalledTimes(1);

    // Stopped with an attempt in flight, which then fails.
    let fail!: () => void;
    load.mockImplementation(() => new Promise((_, reject) => (fail = () => reject(LOST))));
    await start();
    retry.stop();
    fail();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(load).toHaveBeenCalledTimes(2);
    // The first load of each start is all that was reported.
    expect(TestBed.inject(TmFakeTelemetry).errors().length).toBe(1);
  });

  it.each<[string, (settle: { resolve: (loaded: string) => void; reject: (error: unknown) => void }) => void]>([
    ['fails', ({ reject }) => reject(LOST)],
    ['succeeds, and whose use throws', ({ resolve }) => resolve('module')],
  ])('ends with the app: an attempt in flight that then %s leaves no report, no rejection and no timer', async (_, settle) => {
    const rejected = vi.fn((event: PromiseRejectionEvent) => event.preventDefault());
    window.addEventListener('unhandledrejection', rejected);
    try {
      let attempt!: Parameters<typeof settle>[0];
      load.mockImplementation(() => new Promise((resolve, reject) => (attempt = { resolve, reject })));
      use.mockImplementation(() => {
        throw new Error('The service failed to start.');
      });
      await start();
      const telemetry = TestBed.inject(TmFakeTelemetry);

      TestBed.resetTestingModule();
      settle(attempt);
      await vi.advanceTimersByTimeAsync(600_000);
      // The browser tells of a rejection nobody caught in a task of its own.
      vi.useRealTimers();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(rejected).not.toHaveBeenCalled();
      expect(telemetry.errors()).toEqual([]);
      expect(load).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('unhandledrejection', rejected);
    }
  });

  it('ends with the app while it waits', async () => {
    await start();
    TestBed.resetTestingModule();
    expect(vi.getTimerCount()).toBe(0);
    retry.nudge();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('reports a use that throws, and does not load again for it', async () => {
    load.mockResolvedValue('module');
    use.mockImplementation(() => {
      throw new Error('The service failed to start.');
    });
    await start();
    expect(TestBed.inject(TmFakeTelemetry).errors().length).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
