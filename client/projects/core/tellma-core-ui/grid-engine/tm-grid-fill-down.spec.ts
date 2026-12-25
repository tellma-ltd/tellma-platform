// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { makeEngine, makeRows } from './tm-grid-testing.util';

describe('TmGridClipboard fillDown', () => {
  it('copies the top row of a multi-row range into the rows below, per column, as one undo entry', () => {
    const h = makeEngine(makeRows(3));
    h.engine.clickCell({ row: 0, col: 0 });
    h.engine.selection.extendActiveTo({ row: 2, col: 1 });
    h.engine.clipboard.fillDown();
    expect(h.rows()[1]).toMatchObject({ a: 'a1', b: 'b1', c: 'c2' });
    expect(h.rows()[2]).toMatchObject({ a: 'a1', b: 'b1', c: 'c3' });
    expect(h.rows()[0]).toMatchObject({ a: 'a1', b: 'b1' });
    expect(h.engine.history.undo()).toBe(true);
    expect(h.rows()[1]).toMatchObject({ a: 'a2', b: 'b2' });
    expect(h.rows()[2]).toMatchObject({ a: 'a3', b: 'b3' });
    expect(h.engine.history.canUndo()).toBe(false);
  });

  it('undo restores the WHOLE filled range, not one row short', () => {
    const h = makeEngine(makeRows(4));
    h.engine.clickCell({ row: 0, col: 0 });
    h.engine.selection.extendActiveTo({ row: 2, col: 0 }); // rows 0..2, col 0
    h.engine.clipboard.fillDown();
    expect(h.engine.history.undo()).toBe(true);
    // Fill-down never writes its source row, so the old written-cells heuristic
    // dropped the top cell on undo (restoring 1..2); the captured snapshot keeps
    // the original 0..2 range.
    expect(h.engine.selection.activeRect()).toEqual({ top: 0, bottom: 2, left: 0, right: 0 });
  });

  it('copies the cell above into a single-cell selection', () => {
    const h = makeEngine(makeRows(2));
    h.engine.clickCell({ row: 1, col: 0 });
    h.engine.clipboard.fillDown();
    expect(h.rows()[1]['a']).toBe('a1');
    expect(h.rows()[1]['b']).toBe('b2');
  });

  it('is a no-op for a single cell on the first row', () => {
    const h = makeEngine(makeRows(2));
    h.engine.clickCell({ row: 0, col: 0 });
    h.engine.clipboard.fillDown();
    expect(h.rows()[0]['a']).toBe('a1');
    expect(h.rows()[1]['a']).toBe('a2');
    expect(h.engine.history.canUndo()).toBe(false);
  });

  it('skips readonly cells', () => {
    const h = makeEngine(makeRows(3), {
      columns: [{ key: 'a' }, { key: 'b', cellReadonly: (row) => row.id === 2 }, { key: 'c' }],
    });
    h.engine.clickCell({ row: 0, col: 0 });
    h.engine.selection.extendActiveTo({ row: 2, col: 1 });
    h.engine.clipboard.fillDown();
    expect(h.rows()[1]['a']).toBe('a1');
    expect(h.rows()[1]['b']).toBe('b2'); // readonly cell untouched, in place
    expect(h.rows()[2]['a']).toBe('a1');
    expect(h.rows()[2]['b']).toBe('b1');
  });

  it('skips the placeholder row without materializing it', () => {
    const h = makeEngine(makeRows(2));
    h.engine.clickCell({ row: 0, col: 0 });
    h.engine.selection.extendActiveTo({ row: 2, col: 0 }); // row 2 is the placeholder
    h.engine.clipboard.fillDown();
    expect(h.rows()).toHaveLength(2);
    expect(h.rows()[1]['a']).toBe('a1');
  });

  describe('from a cell whose text was refused', () => {
    /** A grid of four rows whose cell (0, b) holds a refused text, over an undo stack with that one edit. */
    function refused(opts?: Parameters<typeof makeEngine>[1]): ReturnType<typeof makeEngine> {
      const h = makeEngine(makeRows(4), opts);
      h.engine.clickCell({ row: 0, col: 1 });
      h.engine.edit.openEdit({ row: 0, col: 1 }, 'edit');
      h.engine.edit.commitText('BAD');
      expect(h.engine.annotations.invalidInput(1, 'b')).toBeDefined();
      return h;
    }

    it('fills nothing, in any column, and answers with that cell', () => {
      const h = refused();
      const before = structuredClone(h.rows());
      h.engine.clickCell({ row: 0, col: 0 });
      h.engine.selection.extendActiveTo({ row: 2, col: 2 });

      expect(h.engine.clipboard.fillDown()).toEqual({ row: 0, col: 1 });
      expect(h.rows()).toEqual(before);
      expect(h.engine.annotations.invalidInput(1, 'b')).toMatchObject({ rawText: 'BAD' });

      // The only undo step is the refused edit's own.
      expect(h.engine.history.undo()).toBe(true);
      expect(h.engine.history.canUndo()).toBe(false);
    });

    it('is refused for a single cell below it too', () => {
      const h = refused();
      h.engine.clickCell({ row: 1, col: 1 });

      expect(h.engine.clipboard.fillDown()).toEqual({ row: 0, col: 1 });
      expect(h.rows()[1]['b']).toBe('b2');
    });

    it('still fills the other columns when every cell below it is readonly', () => {
      const h = refused({
        columns: [{ key: 'a' }, { key: 'b', cellReadonly: (row) => row.id !== 1 }, { key: 'c' }],
      });
      h.engine.clickCell({ row: 0, col: 0 });
      h.engine.selection.extendActiveTo({ row: 1, col: 1 });

      expect(h.engine.clipboard.fillDown()).toBeNull();
      expect(h.rows()[1]).toMatchObject({ a: 'a1', b: 'b2' });
    });
  });

  it('copies a cell that is truly blank', () => {
    const h = makeEngine(makeRows(2));
    h.engine.clickCell({ row: 0, col: 0 });
    h.engine.clearSelection();
    h.engine.selection.extendActiveTo({ row: 1, col: 0 });
    expect(h.engine.clipboard.fillDown()).toBeNull();
    expect(h.rows()[1]['a']).toBeNull();
  });

  it('is a no-op on a readonly grid', () => {
    const h = makeEngine(makeRows(2), { editable: false });
    h.engine.clickCell({ row: 0, col: 0 });
    h.engine.selection.extendActiveTo({ row: 1, col: 1 });
    h.engine.clipboard.fillDown();
    expect(h.rows()[1]).toMatchObject({ a: 'a2', b: 'b2' });
    expect(h.engine.history.canUndo()).toBe(false);
  });
});
