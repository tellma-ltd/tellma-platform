// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signal } from '@angular/core';

import { ɵTmGridColumnResize } from './column-resize';

// The resize controller's undo: a reset clears every width override and
// persists once, and does nothing when no column was resized.

describe('ɵTmGridColumnResize', () => {
  /** A controller over two columns, with a persist spy. */
  function setup(overrides: ReadonlyMap<string, number>) {
    const widthOverrides = signal(overrides);
    const persist = vi.fn();
    const resize = new ɵTmGridColumnResize({
      widthOverrides,
      direction: signal<'ltr' | 'rtl'>('ltr'),
      columns: () => [],
      persist,
    });
    return { resize, widthOverrides, persist };
  }

  it('clears every width override and persists the defaults', () => {
    const { resize, widthOverrides, persist } = setup(new Map([['name', 240], ['qty', 90]]));
    resize.reset();
    expect(widthOverrides().size).toBe(0);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('does nothing when no column was resized', () => {
    const { resize, persist } = setup(new Map());
    resize.reset();
    expect(persist).not.toHaveBeenCalled();
  });
});
