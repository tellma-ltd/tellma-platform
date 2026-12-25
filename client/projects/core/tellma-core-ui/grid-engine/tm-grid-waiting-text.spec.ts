// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TM_PARSE_ERROR } from '@tellma/core-ui/contracts';

import type { TmGridResolutionRequest } from './tm-grid-clipboard';
import type { TmRowCol } from './tm-grid-types';
import { makeEngine, type TestHarness } from './tm-grid-testing.util';

// A cell whose text is still being looked up holds the column's cleared value
// in the model and the text beside it. Whatever is done over it and undone, the
// cell must never be left with the cleared value and nothing to say so: a save
// would then write a blank the user never entered.

describe('a text still being looked up', () => {
  /** Two rows whose first column looks its text up, and a second that does not. */
  function setup(): TestHarness {
    return makeEngine(
      [
        { id: 1, r: 'A', b: 'b1' },
        { id: 2, r: 'B', b: 'b2' },
      ],
      { columns: [{ key: 'r', hasResolver: true, parse: () => TM_PARSE_ERROR }, { key: 'b' }] },
    );
  }

  /** Types a text into the first row's looked-up cell and commits it. */
  function type(h: TestHarness, text: string): TmGridResolutionRequest {
    h.engine.edit.openEdit({ row: 0, col: 0 }, 'edit');
    const request = h.engine.commitEditorLabel(text)!;
    h.engine.clickCell({ row: 0, col: 0 });
    return request;
  }

  /** Answers a lookup: with a value, or with nothing found. */
  function answer(h: TestHarness, request: TmGridResolutionRequest, value?: string): void {
    const label = request.labels[0]!;
    h.engine.clipboard.applyResolution(
      request.id,
      new Map([[label, value === undefined ? { error: 'notFound' as const } : { value }]]),
    );
  }

  /** The first row's value, the text held beside it, and whether it waits. */
  function cell(h: TestHarness): readonly [unknown, string | undefined, boolean] {
    const { annotations } = h.engine;
    return [
      h.rows().find((row) => row.id === 1)?.['r'],
      annotations.invalidInput(1, 'r')?.rawText,
      annotations.isPending(1, 'r'),
    ];
  }

  /** What an undo shows of a text whose lookup it cannot bring back. */
  const HELD = [null, 'Zed', false];

  describe('copied', () => {
    it('travels as text, so the paste looks it up again instead of writing the cleared value', () => {
      const h = setup();
      const request = type(h, 'Zed');
      const payload = h.engine.clipboard.copy()!;
      expect(payload.matrix).toEqual([['Zed']]);
      expect(payload.rawValues).toEqual([[undefined]]);

      h.engine.clickCell({ row: 1, col: 0 });
      const pasted = h.engine.clipboard.paste(payload);
      answer(h, request, 'Z-ID');
      // The source has its value; the copy still waits for its own.
      expect(h.engine.annotations.pendingLabel(2, 'r')).toBe('Zed');
      answer(h, pasted.resolutions[0]!, 'Z-ID');
      expect(h.rows().map((row) => row['r'])).toEqual(['Z-ID', 'Z-ID']);
    });
  });

  describe('filled down', () => {
    it('fills nothing until the text has its value, then fills that', () => {
      const h = setup();
      const request = type(h, 'Zed');
      const fill = (): TmRowCol | null => {
        h.engine.clickCell({ row: 0, col: 0 });
        h.engine.selection.extendActiveTo({ row: 1, col: 0 });
        return h.engine.clipboard.fillDown();
      };
      expect(fill()).toEqual({ row: 0, col: 0 });
      expect(h.rows()[1]!['r']).toBe('B');
      expect(h.engine.annotations.pendingLabel(1, 'r')).toBe('Zed');

      answer(h, request, 'Z-ID');
      expect(fill()).toBeNull();
      expect(h.rows().map((row) => row['r'])).toEqual(['Z-ID', 'Z-ID']);
    });
  });

  describe('written over, and undone', () => {
    it('comes back after another text was typed over it, whether that one still waits or not', () => {
      for (const settled of [false, true]) {
        const h = setup();
        type(h, 'Zed');
        const second = type(h, 'Zoe');
        if (settled) {
          answer(h, second);
        }
        h.engine.history.undo();
        expect(cell(h)).toEqual(HELD);
        h.engine.history.undo();
        expect(cell(h)).toEqual(['A', undefined, false]);
      }
    });

    it('comes back after the same text was typed over it', () => {
      const h = setup();
      type(h, 'Zed');
      type(h, 'Zed');
      h.engine.history.undo();
      expect(cell(h)).toEqual(HELD);
    });

    it('comes back after a Delete, on its own or over a range', () => {
      for (const to of [0, 1]) {
        const h = setup();
        type(h, 'Zed');
        h.engine.selection.extendActiveTo({ row: to, col: 0 });
        h.engine.clearSelection();
        expect(cell(h)).toEqual([null, undefined, false]);
        h.engine.history.undo();
        expect(cell(h)).toEqual(HELD);
        expect(h.rows()[1]!['r']).toBe('B');
        h.engine.history.undo();
        expect(cell(h)).toEqual(['A', undefined, false]);
      }
    });

    it('comes back after a fill down', () => {
      const h = setup();
      h.engine.edit.openEdit({ row: 1, col: 0 }, 'edit');
      h.engine.commitEditorLabel('Zed');
      h.engine.clickCell({ row: 0, col: 0 });
      h.engine.selection.extendActiveTo({ row: 1, col: 0 });
      h.engine.clipboard.fillDown();
      expect(h.rows()[1]!['r']).toBe('A');
      h.engine.history.undo();
      expect(h.rows()[1]!['r']).toBeNull();
      expect(h.engine.annotations.invalidInput(2, 'r')?.rawText).toBe('Zed');
    });

    it('comes back after a value was pasted over it', () => {
      const h = setup();
      h.engine.clickCell({ row: 1, col: 0 });
      const payload = h.engine.clipboard.copy()!;
      type(h, 'Zed');
      h.engine.clipboard.paste(payload);
      expect(cell(h)).toEqual(['B', undefined, false]);
      h.engine.history.undo();
      expect(cell(h)).toEqual(HELD);
    });

    it('comes back with its deleted row', () => {
      const h = setup();
      const request = type(h, 'Zed');
      h.engine.history.runRowDelete([1]);
      expect(h.engine.annotations.pendingCount()).toBe(0);
      answer(h, request, 'Z-ID');
      h.engine.history.undo();
      expect(cell(h)).toEqual(HELD);
      h.engine.history.redo();
      expect([h.rows().length, h.engine.annotations.invalidCount()]).toEqual([1, 0]);
    });
  });

  describe('redone', () => {
    it('is held, not blank, by a redo that stops before what followed it', () => {
      const h = setup();
      h.engine.clickCell({ row: 1, col: 0 });
      const payload = h.engine.clipboard.copy()!;
      const request = type(h, 'Zed');
      h.engine.clipboard.paste(payload);
      answer(h, request, 'Z-ID'); // too late to write: the paste superseded it
      h.engine.history.undo();
      h.engine.history.undo();
      expect(cell(h)).toEqual(['A', undefined, false]);
      h.engine.history.redo();
      expect(cell(h)).toEqual(HELD);
      h.engine.history.redo();
      expect(cell(h)).toEqual(['B', undefined, false]);
    });

    it('is not redone while it waited as it was undone, and neither is what was written over it', () => {
      const h = setup();
      h.engine.clickCell({ row: 1, col: 0 });
      const payload = h.engine.clipboard.copy()!;
      type(h, 'Zed');
      h.engine.clipboard.paste(payload);
      h.engine.history.undo();
      h.engine.history.undo();
      expect(cell(h)).toEqual(['A', undefined, false]);
      expect([h.engine.history.canRedo(), h.engine.history.redo()]).toEqual([false, false]);
      expect(cell(h)).toEqual(['A', undefined, false]);
    });

    it('goes back and forth with its value once its lookup has answered', () => {
      const h = setup();
      answer(h, type(h, 'Zed'), 'Z-ID');
      h.engine.history.undo();
      expect(cell(h)).toEqual(['A', undefined, false]);
      h.engine.history.redo();
      expect(cell(h)).toEqual(['Z-ID', undefined, false]);
    });
  });

  it('is held as one text, never also as an invalid one, while it waits', () => {
    const h = setup();
    type(h, 'Zed');
    expect(cell(h)).toEqual([null, undefined, true]);
    expect([h.engine.annotations.pendingCount(), h.engine.annotations.invalidCount()]).toEqual([1, 0]);
  });
});
