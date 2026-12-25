// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// A setup file of the Vitest preset: after each test it takes focus out of
// the field the test left it in, while the test's app is still alive.
//
// A field may act as focus leaves it, as an entity picker does, which looks
// up the text typed in it. The TestBed's reset after the test removes the
// app's elements, and Chromium fires `focusout` on a focused element being
// removed; by then the app's injector is gone, so the field's handler throws
// NG0205 outside any test and fails the whole run. Vitest runs the hooks
// after a test in the reverse of the order they were registered in, and the
// Angular builder registers its reset before this file runs, so the hook
// below comes before that reset. A spec's own hooks come before both: a spec
// that resets the TestBed itself gets there first, and has no need to.

import { afterEach } from 'vitest';

/** The page's own timer, taken before a spec fakes the timers, so the wait below ends under faked ones too. */
const realSetTimeout = globalThis.setTimeout.bind(globalThis);

/** The tasks what a field starts on `focusout` is given to land in: a lookup and its answer through a fake API take two or three. */
const TURNS = 5;

afterEach(async () => {
  // A project that runs without a DOM has no focus; most tests leave none, and wait for nothing.
  const focused = typeof document === 'undefined' ? null : document.activeElement;
  if (!(focused instanceof HTMLElement) || focused === document.body) {
    return;
  }
  focused.blur();
  for (let turn = 0; turn < TURNS; turn++) {
    await new Promise<void>((resolve) => realSetTimeout(resolve, 0));
  }
});
