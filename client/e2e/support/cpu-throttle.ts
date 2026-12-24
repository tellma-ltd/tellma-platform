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

/** How many times the work is timed at each speed, in turns, before the slowdown is judged. */
const ROUNDS = 3;

/** How many more turns a slowdown that seems missing is given: other work on the machine may have spoiled the first ones. */
const EXTRA_ROUNDS = 6;

/** A page whose CPU is slowed. */
export interface SlowedCpu {
  /** The slowdown the page showed, such as 3.9 for an asked 4. */
  readonly measured: number;
  /** Gives the page its full speed back. */
  restore(): Promise<void>;
}

/**
 * Times a fixed piece of work on the page's main thread, a few times over,
 * each in a task of its own.
 *
 * @param page - The page.
 * @param rounds - The work's size, or null to size it first, to about 5 ms.
 * @returns The work's size and each time it took, in milliseconds.
 */
function timeWork(page: Page, rounds: number | null): Promise<{ rounds: number; times: number[] }> {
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
    while (stated === null && (await inTask(rounds)) < 5) {
      rounds *= 2;
    }
    const times: number[] = [];
    for (let sample = 0; sample < 8; sample++) {
      times.push(await inTask(rounds));
    }
    return { rounds, times };
  }, rounds);
}

/** The middle one of some times. */
function middle(times: readonly number[]): number {
  return [...times].sort((a, b) => a - b)[times.length >> 1]!;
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
  // The typical time at each speed, over turns taken one after the other, so that a busy spell of
  // the machine cannot fall on one speed alone and pass for a slowdown, or hide one. Not the
  // shortest time: the browser slows a page from a thread of its own, and where that thread waits
  // for a processor, a single slowed piece of work can run at full speed.
  let rounds: number | null = null;
  const quick: number[] = [];
  const slowed: number[] = [];
  let measured = 0;
  for (let round = 1; round <= ROUNDS + EXTRA_ROUNDS; round++) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const unslowed = await timeWork(page, rounds);
    rounds = unslowed.rounds;
    quick.push(...unslowed.times);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    slowed.push(...(await timeWork(page, rounds)).times);
    measured = middle(slowed) / middle(quick);
    if (round >= ROUNDS && measured >= expected * SHOWN_SHARE) {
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
