// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';

// Chromium's CPU throttle, checked: a probe that says its figures were taken
// on a slowed CPU must know the CPU was slowed. The protocol answers the same
// whether or not the page's thread slows, so the slowdown is measured, with a
// fixed piece of work timed before and after. The Acme browser suite imports
// this file too, so it imports nothing of Playwright's but types.

/** The mid-tier phone the rendering and the launch are measured as: a CPU four times slower. */
export const MID_TIER_SLOWDOWN = 4;

/**
 * The share of the asked slowdown the page must show. Half: the work's time
 * varies with whatever else the machine runs, but an unslowed page measures
 * about one, far below half of four.
 */
const SHOWN_SHARE = 0.5;

/** How often the slowdown is measured before it is taken as missing: other work on the machine may spoil a measure. */
const ATTEMPTS = 3;

/** A page whose CPU is slowed. */
export interface SlowedCpu {
  /** The slowdown the page showed, such as 3.9 for an asked 4. */
  readonly measured: number;
  /** Gives the page its full speed back. */
  restore(): Promise<void>;
}

/**
 * Times a fixed piece of work on the page's main thread, a few times over,
 * each in a task of its own, and returns the shortest time: the one least
 * disturbed by the rest of the machine.
 *
 * @param page - The page.
 * @param rounds - The work's size, or null to size it first, to about 10 ms.
 * @returns The work's size and its shortest time, in milliseconds.
 */
function timeWork(page: Page, rounds: number | null): Promise<{ rounds: number; ms: number }> {
  return page.evaluate(async (stated) => {
    const work = (rounds: number): number => {
      const started = performance.now();
      let sum = 0;
      for (let round = 0; round < rounds; round++) {
        sum = (sum + Math.sqrt(round)) % 1024;
      }
      // The sum is used, so that the compiler cannot drop the loop; it is never negative.
      return sum < 0 ? 0 : performance.now() - started;
    };
    const inTask = (rounds: number): Promise<number> =>
      new Promise((resolve) => setTimeout(() => resolve(work(rounds))));
    let rounds = stated ?? 100_000;
    // Doubling also has the loop compiled before it is timed.
    while (stated === null && (await inTask(rounds)) < 10) {
      rounds *= 2;
    }
    let ms = Infinity;
    for (let sample = 0; sample < 5; sample++) {
      ms = Math.min(ms, await inTask(rounds));
    }
    return { rounds, ms };
  }, rounds);
}

/**
 * Slows the page's CPU, and measures that it did slow. Chromium only: the
 * throttle is its DevTools protocol's.
 *
 * @param page - The page, on a document and at rest. The slowdown stays over navigations within its site.
 * @param rate - The slowdown the browser is asked for.
 * @param expected - The slowdown the page must show about half of; the rate asked for, when omitted.
 * @returns The slowed CPU.
 * @throws When the page did not slow, since every figure taken on it would be false.
 */
export async function slowCpu(
  page: Page,
  rate: number = MID_TIER_SLOWDOWN,
  expected: number = rate,
): Promise<SlowedCpu> {
  const cdp = await page.context().newCDPSession(page);
  let measured = 0;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const quick = await timeWork(page, null);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    const slowed = await timeWork(page, quick.rounds);
    measured = slowed.ms / quick.ms;
    if (measured >= expected * SHOWN_SHARE) {
      return {
        measured,
        restore: async () => {
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
          await cdp.detach();
        },
      };
    }
  }
  await cdp.detach();
  throw new Error(
    `The CPU throttle was not applied: the page slowed ${measured.toFixed(1)} times, not ${expected}.`,
  );
}
