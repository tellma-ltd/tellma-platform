// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';

import { appStable } from './settle';

/** The window the long-task recorder writes to. */
interface LongTaskWindow {
  /** The durations (ms) of the long tasks observed since recording began. */
  tmLongTasks: number[];
}

/**
 * Wheels a scroller down a screen at a time and back, `steps` screens each
 * way with an animation frame between steps, and returns the duration of
 * every long task (over 50 ms, the browser's own threshold) observed from
 * the first step until the page settles. The scroll probes of the windowed
 * components assert this list holds no task over their budget.
 *
 * Long-task timing is a Chromium API: callers skip other engines.
 *
 * @param page The page under test, already settled.
 * @param scroller The element that scrolls, under the pointer for the wheel.
 * @param steps The screens to wheel in each direction.
 * @returns The observed long tasks' durations, in milliseconds.
 */
export async function wheelScreensForLongTasks(
  page: Page,
  scroller: Locator,
  steps: number,
): Promise<number[]> {
  // Section: record long tasks from here on.
  await page.evaluate(() => {
    const record = window as unknown as LongTaskWindow;
    record.tmLongTasks = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        record.tmLongTasks.push(entry.duration);
      }
    }).observe({ type: 'longtask' });
  });

  // Section: wheel down a screen at a time, then back.
  const box = (await scroller.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (const direction of [1, -1]) {
    for (let step = 0; step < steps; step++) {
      await page.mouse.wheel(0, direction * box.height);
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    }
  }
  await appStable(page);

  return page.evaluate(() => (window as unknown as LongTaskWindow).tmLongTasks);
}

/** What a scroll under {@link measureScroll} measured, each apart from the others, in milliseconds. */
export interface ScrollMeasures {
  /** The time between each two consecutive frames, from the first wheel to the frame that showed the last one. */
  readonly frameIntervals: readonly number[];
  /**
   * For each wheel step, the time from the browser's receipt of the wheel to
   * the end of the first frame that shows the rows it scrolled to, its paint
   * included.
   */
  readonly responses: readonly number[];
  /** The duration of each long task (over 50 ms, the browser's own threshold) that started while it scrolled. */
  readonly longTasks: readonly number[];
}

/** The scroll {@link measureScroll} runs. */
export interface MeasuredScroll {
  /** The CSS selector of the scroller's cells or tiles: what must show for the scroller not to be blank. */
  readonly content: string;
  /** The wheel steps: one screen each, in this many screens across and down. */
  readonly steps: readonly { readonly across: number; readonly down: number }[];
  /**
   * How long a step may take to show, in milliseconds: a bound on a scroll
   * that never answers, not a budget. 30 s when omitted.
   */
  readonly timeout?: number;
}

/** The page-side state of a measured scroll. */
interface ScrollProbeWindow {
  /** The scroll probe's state, while it measures. */
  tmScrollProbe: {
    /** When the scroll began, on the page's clock. */
    startedAt: number;
    /** Each frame's time, on the page's clock. */
    readonly frames: number[];
    /** Each answered step's response, in ms. */
    readonly responses: number[];
    /** The long tasks observed, buffered. */
    readonly longTasks: { readonly start: number; readonly duration: number }[];
    /** Expects the next wheel, from where the scroller stands now. */
    arm(): void;
    /** Resolves once the armed wheel's rows were painted. */
    answered(): Promise<void>;
    /** What the armed wheel has come to, for the error of a step that never showed. */
    progress(): string;
    /** Stops the probe and returns the long tasks since the scroll began. */
    stop(): number[];
  };
}

/**
 * Wheels a scroller a screen at a time, each step once the one before it has
 * shown, and measures three things apart: the frames' intervals, each step's
 * response, and the long tasks. It measures and never judges a time.
 *
 * A step has shown when the scroller has moved and the places that held a
 * cell before the scroll hold one again: the browser scrolls ahead of the
 * page, and a windowed component leaves the scrolled-to place blank until it
 * has rendered its rows.
 *
 * Long-task timing is a Chromium API: callers skip other engines.
 *
 * @param page - The page under test, already settled.
 * @param scroller - The element that scrolls, under the pointer for the wheel.
 * @param scroll - What shows in it, and the steps.
 * @returns What was measured.
 * @throws When a step never showed, or the scroller held nothing to begin with, since the probe then measured nothing.
 */
export async function measureScroll(
  page: Page,
  scroller: Locator,
  scroll: MeasuredScroll,
): Promise<ScrollMeasures> {
  const timeout = scroll.timeout ?? 30_000;

  // Section: the page's side of the probe.
  await scroller.evaluate((element, content) => {
    if (!PerformanceObserver.supportedEntryTypes.includes('longtask')) {
      throw new Error('This browser times no long tasks.');
    }

    // Nine places over the scroller's inner box. Tiles have gaps between them, narrower than 24 px,
    // so a place counts as filled when any corner of a square that wide from it holds a tile: at
    // least one corner lies outside every gap.
    const filled = (x: number, y: number): boolean =>
      [
        [0, 0],
        [24, 0],
        [0, 24],
        [24, 24],
      ].some(([dx, dy]) => {
        const hit = document.elementFromPoint(x + dx!, y + dy!)?.closest(content);
        return !!hit && element.contains(hit);
      });
    const box = element.getBoundingClientRect();
    const places = [0.4, 0.65, 0.9].flatMap((across) =>
      [0.3, 0.6, 0.9].map((down) => ({
        x: box.left + element.clientWidth * across - 24,
        y: box.top + element.clientHeight * down - 24,
      })),
    );
    const held = places.filter(({ x, y }) => filled(x, y));
    if (held.length === 0) {
      throw new Error(`The scroller shows no '${content}' before the scroll.`);
    }

    // The step under way: where the scroller stood before it, and when its wheel arrived.
    let step: { top: number; left: number; wheelAt: number | null } | null = null;
    let answer: () => void = () => undefined;
    let answered: Promise<void> = Promise.resolve();
    let running = true;

    const longTasks: { start: number; duration: number }[] = [];
    const keep = (entries: PerformanceEntryList): void => {
      longTasks.push(...entries.map(({ startTime, duration }) => ({ start: startTime, duration })));
    };
    const tasks = new PerformanceObserver((list) => keep(list.getEntries()));
    tasks.observe({ type: 'longtask', buffered: true });

    // The browser stamps a wheel as it receives it, before the page's thread is free to handle it.
    const wheeled = (event: WheelEvent): void => {
      if (step !== null) {
        step.wheelAt ??= event.timeStamp;
      }
    };
    window.addEventListener('wheel', wheeled, { capture: true, passive: true });

    // A frame's paint runs within the frame's own task, so a message sent before it arrives in
    // the first task after it: the paint is done.
    const painted = new MessageChannel();
    painted.port1.onmessage = () => {
      if (step?.wheelAt != null) {
        probe.responses.push(performance.now() - step.wheelAt);
        step = null;
        answer();
      }
    };

    // An off-screen sentinel changes size in every frame, so its observer reports in every frame,
    // after the components' renders and the layout, just before the paint.
    const sentinel = document.createElement('div');
    sentinel.setAttribute('aria-hidden', 'true');
    sentinel.style.cssText =
      'position:fixed;inset-block-start:-10px;inset-inline-start:-10px;' +
      'inline-size:1px;block-size:1px;pointer-events:none;';
    document.documentElement.append(sentinel);
    const frameLaidOut = new ResizeObserver(() => {
      if (
        step?.wheelAt != null &&
        (element.scrollTop !== step.top || element.scrollLeft !== step.left) &&
        held.every(({ x, y }) => filled(x, y))
      ) {
        painted.port2.postMessage(null);
      }
    });
    frameLaidOut.observe(sentinel);

    const probe: ScrollProbeWindow['tmScrollProbe'] = {
      startedAt: performance.now(),
      frames: [],
      responses: [],
      longTasks,
      arm: () => {
        step = { top: element.scrollTop, left: element.scrollLeft, wheelAt: null };
        answered = new Promise((resolve) => (answer = resolve));
      },
      answered: () => answered,
      progress: () =>
        `the wheel ${step?.wheelAt == null ? 'never arrived' : 'arrived'}, the scroller went from ` +
        `${step?.left}, ${step?.top} to ${element.scrollLeft}, ${element.scrollTop}, and ` +
        `${held.filter(({ x, y }) => filled(x, y)).length} of ${held.length} places in it are filled`,
      stop: () => {
        running = false;
        keep(tasks.takeRecords());
        tasks.disconnect();
        frameLaidOut.disconnect();
        sentinel.remove();
        window.removeEventListener('wheel', wheeled, { capture: true });
        painted.port1.close();
        return longTasks
          .filter(({ start }) => start >= probe.startedAt)
          .map(({ duration }) => duration);
      },
    };
    (window as unknown as ScrollProbeWindow).tmScrollProbe = probe;

    const frame = (at: number): void => {
      if (running) {
        probe.frames.push(at);
        sentinel.style.inlineSize = sentinel.style.inlineSize === '2px' ? '1px' : '2px';
        requestAnimationFrame(frame);
      }
    };
    requestAnimationFrame(frame);
  }, scroll.content);

  // Section: the wheel, a screen at a time, each step once the last one has shown.
  const box = (await scroller.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await appStable(page);
  await page.evaluate(() => {
    const probe = (window as unknown as ScrollProbeWindow).tmScrollProbe;
    probe.startedAt = performance.now();
    probe.frames.length = 0;
    probe.arm();
  });
  for (const [index, { across, down }] of scroll.steps.entries()) {
    await page.mouse.wheel(across * box.width, down * box.height);
    const shown = await page.evaluate(
      ({ timeout, last }) => {
        const probe = (window as unknown as ScrollProbeWindow).tmScrollProbe;
        let timer: ReturnType<typeof setTimeout>;
        const late = new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), timeout);
        });
        return Promise.race([probe.answered().then(() => true), late]).then((shown) => {
          clearTimeout(timer);
          // The next step is expected from here, one round trip before its wheel.
          if (shown && !last) {
            probe.arm();
          }
          return shown;
        });
      },
      { timeout, last: index === scroll.steps.length - 1 },
    );
    if (!shown) {
      const progress = await page.evaluate(() =>
        (window as unknown as ScrollProbeWindow).tmScrollProbe.progress(),
      );
      throw new Error(
        `No frame showed the scroll of step ${index + 1} within ${timeout} ms, so the probe measured nothing: ${progress}.`,
      );
    }
  }

  // Section: the frames up to the last step's, then the long tasks once the page has settled.
  const frames = await page.evaluate(() => [
    ...(window as unknown as ScrollProbeWindow).tmScrollProbe.frames,
  ]);
  await appStable(page);
  const { responses, longTasks } = await page.evaluate(() => {
    const probe = (window as unknown as ScrollProbeWindow).tmScrollProbe;
    return { longTasks: probe.stop(), responses: probe.responses };
  });
  const frameIntervals = frames.slice(1).map((at, index) => at - frames[index]!);
  if (frameIntervals.length === 0 || responses.length !== scroll.steps.length) {
    throw new Error(
      `The scroll drew ${frames.length} frames and answered ${responses.length} of ${scroll.steps.length} steps: the probe measured nothing.`,
    );
  }
  return { frameIntervals, responses, longTasks };
}
