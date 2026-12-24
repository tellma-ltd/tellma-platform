// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type {} from '@vitest/browser-playwright';
import { cdp } from 'vitest/browser';

// A press through the browser's own input, for the specs of what happens
// between its two halves: a page that changes under a held button decides in
// the browser, not in the app, whether the release still makes a click.

/**
 * Presses an element with a mouse or a finger, through the browser's own
 * input.
 *
 * @param element - The element.
 * @param input - What presses it.
 * @param down - How far down the element the press lands, from 0 at its top to 1; its middle unless given.
 * @returns Releases the press at the same place.
 */
export async function tmPressAt(element: Element, input: 'mouse' | 'touch', down = 0.5): Promise<() => Promise<void>> {
  // The browser takes the outer page's coordinates, where the runner draws the test's frame, scaled to fit.
  const box = element.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) {
    throw new Error('The element to press shows no box, so the press would land elsewhere.');
  }
  const frame = window.frameElement!.getBoundingClientRect();
  const scale = frame.width / window.innerWidth;
  const x = frame.x + (box.x + box.width / 2) * scale;
  const y = frame.y + (box.y + box.height * down) * scale;
  const mouse = (type: 'mouseMoved' | 'mousePressed' | 'mouseReleased'): Promise<unknown> =>
    cdp().send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
  const touch = (type: 'touchStart' | 'touchEnd'): Promise<unknown> => cdp().send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchStart' ? [{ x, y }] : [] });
  if (input === 'mouse') {
    await mouse('mouseMoved');
    await mouse('mousePressed');
  } else {
    await touch('touchStart');
  }
  return async () => {
    await (input === 'mouse' ? mouse('mouseReleased') : touch('touchEnd'));
  };
}
