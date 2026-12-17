// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';

// The layout-shift record the stable-layout flows share: every shift the
// browser reports that no input caused, with the elements that moved and
// their boxes before and after, for the failure message. A progress bar's
// sweep is left out where its box keeps its place: the bar is an absolute
// overlay that moves by transform alone, and the browser can count its
// clipped box growing as it comes into view (seen in Arabic on Linux: 1px
// tall in one frame, 4px the next) as a shift of a few millionths. So is a
// source whose box was empty in the frame before: it was not on screen, so
// nothing the user saw moved (seen on Linux for a grid header's rule, clipped
// to nothing until the scroller grew, then drawn under the header).

/** One layout shift the page reported, as the failure message shows it. */
export interface AcmeShift {
  /** The shift's score. */
  readonly value: number;
  /** When it happened, in milliseconds from the document's start. */
  readonly startTime: number;
  /** The elements that moved, up to the five the browser names. */
  readonly sources: readonly {
    /** A short selector path: the node, then up to three of its ancestors. */
    readonly node: string;
    /** Whether the source is in the session button or the adjacent bell and tray controls. */
    readonly inSessionCluster: boolean;
    /** Its box before the shift, as `x,y widthxheight`. */
    readonly previousRect: string;
    /** Its box after the shift, as `x,y widthxheight`. */
    readonly currentRect: string;
  }[];
}

/**
 * Lists the shifts, one line per source, so a failure can be read from the
 * log alone.
 *
 * @param shifts - The shifts the page reported.
 * @returns The failure message.
 */
export function describeShifts(shifts: readonly AcmeShift[]): string {
  const lines = shifts.flatMap((shift) => [
    `shift ${shift.value} at ${shift.startTime.toFixed(1)} ms`,
    ...shift.sources.map(
      (source) => `  ${source.node}: ${source.previousRect} -> ${source.currentRect}`,
    ),
  ]);
  return ['the page shifted:', ...lines].join('\n');
}

/**
 * Records every layout shift of the page's next documents, from the first
 * frame on, with the elements that moved and their boxes before and after.
 *
 * @param page - The page.
 * @returns A promise that settles once the recording is installed.
 */
export async function recordShifts(page: Page): Promise<void> {
  // Only an engine that reports layout shifts can record none: elsewhere `observe` merely warns,
  // and a test would pass whatever the layout did.
  const reported = await page.evaluate(() =>
    PerformanceObserver.supportedEntryTypes.includes('layout-shift'),
  );
  if (!reported) {
    throw new Error(
      'This engine does not report layout shifts, so none can be recorded; hold the boxes still with recordBoxMoves instead.',
    );
  }
  await page.context().addInitScript(() => {
    // The node's tag, id and first two classes, then its ancestors', up to four in all.
    const path = (node: Node | null): string => {
      const names: string[] = node !== null && !(node instanceof Element) ? [node.nodeName] : [];
      let element = node instanceof Element ? node : (node?.parentElement ?? null);
      while (element !== null && names.length < 4) {
        const id = element.id === '' ? '' : `#${element.id}`;
        const classes = Array.from(element.classList)
          .slice(0, 2)
          .map((name) => `.${name}`)
          .join('');
        names.push(`${element.localName}${id}${classes}`);
        element = element.parentElement;
      }
      return names.length === 0 ? '(removed node)' : names.join(' < ');
    };
    const rect = (box: DOMRectReadOnly): string => `${box.x},${box.y} ${box.width}x${box.height}`;
    const shifts: AcmeShift[] = ((window as { __acmeShifts?: AcmeShift[] }).__acmeShifts = []);
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & {
        value: number;
        hadRecentInput: boolean;
        sources?: readonly {
          node: Node | null;
          previousRect: DOMRectReadOnly;
          currentRect: DOMRectReadOnly;
        }[];
      })[]) {
        // A source that moved nothing the user saw: a progress bar's sweep whose box
        // kept its origin, or a box that was empty in the frame before.
        const unseenMove = (source: {
          node: Node | null;
          previousRect: DOMRectReadOnly;
          currentRect: DOMRectReadOnly;
        }): boolean =>
          source.previousRect.width === 0 ||
          source.previousRect.height === 0 ||
          (source.node instanceof Element &&
            source.node.matches('.tm-progress-bar__fill--sweep') &&
            source.previousRect.x === source.currentRect.x &&
            source.previousRect.y === source.currentRect.y);
        const sources = entry.sources ?? [];
        if (!entry.hadRecentInput && (sources.length === 0 || !sources.every(unseenMove))) {
          shifts.push({
            value: entry.value,
            startTime: entry.startTime,
            sources: sources.map((source) => {
              // Pseudo-elements report their owning element as their parent, just as in the path.
              const element =
                source.node instanceof Element ? source.node : (source.node?.parentElement ?? null);
              return {
                node: path(source.node),
                inSessionCluster:
                  element?.closest('tm-app-bar') != null &&
                  element.closest('.tm-app-bar__session, tm-bell-button, tm-tray-button') != null,
                previousRect: rect(source.previousRect),
                currentRect: rect(source.currentRect),
              };
            }),
          });
        }
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
}

/**
 * The shifts the page's current document reported, read two frames on: a
 * shift is reported in the frame after it happens.
 *
 * @param page - The page.
 * @returns The shifts.
 */
export function settledShifts(page: Page): Promise<AcmeShift[]> {
  return page.evaluate(
    () =>
      new Promise<AcmeShift[]>((settle) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            settle((window as { __acmeShifts?: AcmeShift[] }).__acmeShifts ?? []),
          ),
        ),
      ),
  );
}

// The box record the cross-engine geometry flows share: only Chromium reports
// layout shifts, so where a flow must hold a few boxes still in every engine,
// it samples them in every frame the page draws instead. A sample is taken
// after the frame's layout and before its paint, so a box drawn in one frame
// only is seen.

/** One move of a box the page holds still, as the failure message shows it. */
export interface AcmeBoxMove {
  /** The selector of the box that moved. */
  readonly selector: string;
  /** Its box in the frame before, as `x,y widthxheight`. */
  readonly from: string;
  /** Its box in the frame it moved in, as `x,y widthxheight`, or `(gone)` when it left the page or was drawn empty. */
  readonly to: string;
  /** When that frame was drawn, in milliseconds from the document's start. */
  readonly at: number;
}

/**
 * Records every move of the given boxes in the page's next documents: in
 * every frame, each selector's first match that is drawn with a size is
 * sampled, and once there is one, any later frame that draws it elsewhere,
 * at another size, or draws no match at all counts as a move. Works in every
 * engine.
 *
 * @param page - The page, before the documents load.
 * @param selectors - The boxes to hold still, each by the selector of its element.
 * @returns A promise that settles once the recording is installed.
 */
export async function recordBoxMoves(page: Page, selectors: readonly string[]): Promise<void> {
  await page.context().addInitScript((selectors: readonly string[]) => {
    const rect = (box: DOMRect): string =>
      `${box.x.toFixed(1)},${box.y.toFixed(1)} ${box.width.toFixed(1)}x${box.height.toFixed(1)}`;
    const moves: AcmeBoxMove[] = ((window as { __acmeBoxMoves?: AcmeBoxMove[] }).__acmeBoxMoves =
      []);
    // Each box as the last sampled frame drew it: null until it is first drawn with a size.
    const last: (string | null)[] = selectors.map(() => null);
    const sample = (): void => {
      selectors.forEach((selector, index) => {
        // The first match with a size: a hidden one (`display: none`) has none.
        const box = Array.from(document.querySelectorAll(selector), (element) =>
          element.getBoundingClientRect(),
        ).find((candidate) => candidate.width > 0 && candidate.height > 0);
        const drawn = box === undefined ? null : rect(box);
        const before = last[index];
        if (before === null || before === undefined) {
          last[index] = drawn;
          return;
        }
        const now = drawn ?? '(gone)';
        if (now !== before) {
          moves.push({ selector, from: before, to: now, at: performance.now() });
          last[index] = now;
        }
      });
    };

    // --- The frame clock: a hidden sentinel whose width flips in every animation frame ---
    // Its resize observer is called after the frame's layout, past every animation-frame callback
    // the page queued, and before the paint: each sample is the frame as it is drawn.
    const sentinel = document.createElement('div');
    sentinel.setAttribute('aria-hidden', 'true');
    sentinel.style.cssText =
      'position: fixed; inset-block-start: 0; inset-inline-start: 0; block-size: 1px; inline-size: 1px; opacity: 0; pointer-events: none; contain: strict';
    new ResizeObserver(sample).observe(sentinel);
    let wide = false;
    const flip = (): void => {
      if (!sentinel.isConnected && document.documentElement !== null) {
        document.documentElement.append(sentinel);
      }
      wide = !wide;
      sentinel.style.inlineSize = wide ? '2px' : '1px';
      requestAnimationFrame(flip);
    };
    requestAnimationFrame(flip);
  }, selectors);
}

/**
 * The box moves the page's current document recorded, read two frames on, so
 * the frame drawn last is sampled.
 *
 * @param page - The page.
 * @returns The moves.
 */
export async function settledBoxMoves(page: Page): Promise<AcmeBoxMove[]> {
  const moves = await page.evaluate(
    () =>
      new Promise<AcmeBoxMove[] | null>((settle) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            settle((window as { __acmeBoxMoves?: AcmeBoxMove[] }).__acmeBoxMoves ?? null),
          ),
        ),
      ),
  );
  if (moves === null) {
    throw new Error('The document records no boxes: call recordBoxMoves before it loads.');
  }
  return moves;
}

/**
 * Lists the box moves, one line each, so a failure can be read from the log
 * alone.
 *
 * @param moves - The moves the page recorded.
 * @returns The failure message.
 */
export function describeBoxMoves(moves: readonly AcmeBoxMove[]): string {
  return [
    'boxes moved:',
    ...moves.map(
      (move) => `  ${move.selector}: ${move.from} -> ${move.to} at ${move.at.toFixed(1)} ms`,
    ),
  ].join('\n');
}
