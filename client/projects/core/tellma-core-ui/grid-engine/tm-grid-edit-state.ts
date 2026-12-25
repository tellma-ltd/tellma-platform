// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signal, untracked, type Signal } from '@angular/core';

import { TM_PARSE_ERROR, type SignalLike, type TmRowId } from '@tellma/core-ui/contracts';

import type {
  TmGridCellAnnotations,
  TmGridInvalidInputReason,
} from './tm-grid-cell-annotations';
import type { TmGridDataModel } from './tm-grid-data-model';
import type { TmGridCellWrite, TmGridCompoundHandle, TmGridHistory } from './tm-grid-history';
import type { TmRowCol } from './tm-grid-types';

/** The open editing session. */
export interface TmGridEditSession {
  /** The edited cell, in view space. */
  readonly cell: TmRowCol;
  /**
   * The edited row's identity, or `null` for a virtual session on the
   * new-row placeholder (the row materializes only at commit).
   */
  readonly rowId: TmRowId | null;
  /** The edited column's identity. */
  readonly columnId: string;
  /**
   * `edit` (opened by Enter/F2/double-click: horizontal arrows move the
   * caret) or `enter` (opened by typing: horizontal arrows commit and
   * move). F2 toggles.
   */
  readonly mode: 'edit' | 'enter';
  /** The type-to-edit seed the editor content starts from (enter mode). */
  readonly seedText?: string;
}

/**
 * The synchronous outcome of a label commit that awaits a column resolver:
 * the addressed cell (already written to its cleared value) and the OPEN
 * history entry the eventual resolution writes into — one undo entry covers
 * the commit and its async outcome together.
 */
export interface TmGridPendingLabelCommit {
  /** The committed cell's row identity (materialized for a placeholder session). */
  readonly rowId: TmRowId;
  /** The committed column's id. */
  readonly columnId: string;
  /** The committed column's model key. */
  readonly columnKey: string;
  /** The open history entry; the resolution finalizes it. */
  readonly handle: TmGridCompoundHandle;
}

/** Construction inputs of {@link TmGridEditState}. */
export interface TmGridEditStateOptions<T = unknown> {
  /** The data model. */
  readonly model: TmGridDataModel<T>;
  /** The annotation store (invalid inputs). */
  readonly annotations: TmGridCellAnnotations;
  /** The history stack every commit records through. */
  readonly history: TmGridHistory<T>;
  /** The active locale (parse context). */
  readonly locale: SignalLike<string>;
  /** Called on every successful commit/toggle — any edit disarms a pending cut. */
  onEdit?(): void;
}

/**
 * The editing-session state machine: at most one session exists; opening
 * gates on cell editability; commits flow through the history stack (text
 * commits run the column's parse — unparseable text becomes an invalid
 * input with the model cleared); cancel leaves no trace. Sessions on the
 * placeholder row are virtual: the row materializes at commit, and the
 * materialization plus the first write form one undo entry.
 */
export class TmGridEditState<T = unknown> {
  private readonly options: TmGridEditStateOptions<T>;
  private readonly sessionSignal = signal<TmGridEditSession | null>(null);

  /** The open session, or `null`. */
  readonly session: Signal<TmGridEditSession | null>;

  constructor(options: TmGridEditStateOptions<T>) {
    this.options = options;
    this.session = this.sessionSignal.asReadonly();
  }

  /**
   * Opens a session on a cell. Returns `false` (no session) when the cell
   * is not editable right now or the column is `boolean` (those cells
   * toggle atomically instead of opening an editor).
   */
  openEdit(cell: TmRowCol, mode: 'edit' | 'enter', seedText?: string): boolean {
    const model = this.options.model;
    const column = model.columnAt(cell.col);
    if (!model.isCellEditable(cell) || column.type === 'boolean') {
      return false;
    }
    // The placeholder row has no view, so its session has no row id.
    const rowId = model.rowAt(cell.row)?.id ?? null;
    this.sessionSignal.set({ cell, rowId, columnId: column.id, mode, seedText });
    return true;
  }

  /** F2 while editing: toggles `edit` ↔ `enter` mode. */
  toggleMode(): void {
    const session = untracked(this.sessionSignal);
    if (session !== null) {
      this.sessionSignal.set({ ...session, mode: session.mode === 'edit' ? 'enter' : 'edit' });
    }
  }

  /**
   * Commits a typed value (editors that own a value channel), normalized
   * by the column's display-scale policy when one exists. Clears any
   * invalid input on the cell. Returns whether a commit happened.
   */
  commitValue(value: unknown): boolean {
    return this.commitInternal((rowId, cell) => {
      const column = this.options.model.columnAt(cell.col);
      const normalized =
        column.normalizeValue === undefined ? value : column.normalizeValue(value);
      if (normalized === TM_PARSE_ERROR) {
        return this.buildWrite(rowId, cell, column.clearedValue, {
          rawText: String(value),
          reason: 'precision',
        });
      }
      return this.buildWrite(rowId, cell, normalized, null);
    });
  }

  /**
   * Commits editor text through the column's parse, then the column's
   * display-scale normalization. Unparseable text writes the column's
   * cleared value and records the raw text as an invalid input — the model
   * and the display never silently disagree. Columns without a parse take
   * the text as-is. Returns whether a commit happened.
   */
  commitText(text: string): boolean {
    return this.commitInternal((rowId, cell) => {
      const column = this.options.model.columnAt(cell.col);
      if (column.parse === undefined) {
        return this.buildWrite(rowId, cell, text, null);
      }
      const parsed = column.parse(text, { locale: untracked(() => this.options.locale()) });
      if (parsed === TM_PARSE_ERROR) {
        return this.buildWrite(rowId, cell, column.clearedValue, {
          rawText: text,
          reason: 'parse',
        });
      }
      const normalized =
        column.normalizeValue === undefined ? parsed : column.normalizeValue(parsed);
      if (normalized === TM_PARSE_ERROR) {
        return this.buildWrite(rowId, cell, column.clearedValue, {
          rawText: text,
          reason: 'precision',
        });
      }
      return this.buildWrite(rowId, cell, normalized, null);
    });
  }

  /**
   * Commits editor text through the label-resolution ladder — the same
   * conversion chain a paste runs, applied to one editor commit: empty text
   * writes the cleared value; a successful consumer parse commits
   * synchronously; unparseable text on a column WITH a resolver writes the
   * cleared value inside an OPEN history entry and returns the pending
   * commit for the caller to run the resolver against (the eventual
   * resolution lands in the same entry — one undo step); without a
   * resolver, the text becomes a definitive invalid input (never a
   * raw-text value write). Returns `null` when no async resolution is
   * needed (the sync rungs handled the commit).
   *
   * `deferToHost` says the CALLER has an async answer of its own to try
   * (the editor's own search, on an entity column). It suspends only the
   * no-resolver rung's verdict — the cell is cleared inside an open entry
   * and the pending commit is returned exactly as for a resolver column, so
   * "this column cannot resolve" stops being decided here while another
   * rung is still live.
   */
  commitLabel(
    text: string,
    opts?: { readonly deferToHost?: boolean },
  ): TmGridPendingLabelCommit | null {
    const session = untracked(this.sessionSignal);
    if (session === null) {
      return null;
    }
    const model = this.options.model;
    const column = model.columnAt(session.cell.col);
    if (column === undefined || column.key === null) {
      this.sessionSignal.set(null);
      return null;
    }
    // (1) Empty text clears the cell (the paste ladder's empty rung — it
    // never reaches parse or the resolver).
    if (text === '') {
      this.commitInternal((rowId, cell) => this.buildWrite(rowId, cell, column.clearedValue, null));
      return null;
    }
    // (2) A successful consumer parse commits synchronously (with the
    // display-scale normalization commitText applies).
    if (column.parse !== undefined) {
      const parsed = column.parse(text, { locale: untracked(() => this.options.locale()) });
      if (parsed !== TM_PARSE_ERROR) {
        this.commitInternal((rowId, cell) => {
          const normalized =
            column.normalizeValue === undefined ? parsed : column.normalizeValue(parsed);
          if (normalized === TM_PARSE_ERROR) {
            return this.buildWrite(rowId, cell, column.clearedValue, {
              rawText: text,
              reason: 'precision',
            });
          }
          return this.buildWrite(rowId, cell, normalized, null);
        });
        return null;
      }
    }
    // (3) No resolver and no host rung to try: a definitive invalid input
    // — the raw text is never written as the value.
    if (!column.hasResolver && opts?.deferToHost !== true) {
      this.commitInternal((rowId, cell) =>
        this.buildWrite(rowId, cell, column.clearedValue, { rawText: text, reason: 'parse' }),
      );
      return null;
    }
    // (4) The resolver rung: clear the cell inside an OPEN entry and hand
    // the caller the addresses; a placeholder session materializes its row
    // into the same entry first.
    this.sessionSignal.set(null);
    const handle = this.options.history.beginCompound('cellEdit');
    let rowId = session.rowId;
    if (rowId === null) {
      const created = handle.insertRows(untracked(() => model.modelRowCount()), 1, null);
      if (created.length === 0) {
        handle.finalize();
        return null;
      }
      rowId = created[0].id;
    } else if (model.modelIndexOfRow(rowId) === -1) {
      handle.finalize();
      return null; // the row vanished mid-edit; reconcile already announced
    }
    // The text is what a redo restores: its lookup is over by then, yet the
    // text must still hold the cell.
    const write = this.buildWrite(rowId, session.cell, column.clearedValue, {
      rawText: text,
      reason: 'resolutionFailed',
    });
    if (write !== null) {
      handle.applyWrites([write]);
    }
    this.options.onEdit?.();
    return { rowId, columnId: column.id, columnKey: column.key, handle };
  }

  /** Closes the session without writing anything (Esc, mode flips). */
  cancel(): void {
    this.sessionSignal.set(null);
  }

  /**
   * Re-points the open session at a new view position after the rows or the
   * columns moved under it (external data changes, a column that comes or
   * goes) — the session's identity is its row and column ids; the
   * coordinate is derived.
   */
  relocateSession(cell: TmRowCol): void {
    const session = untracked(this.sessionSignal);
    if (session !== null && (session.cell.row !== cell.row || session.cell.col !== cell.col)) {
      this.sessionSignal.set({ ...session, cell });
    }
  }

  /**
   * The boolean cell's atomic toggle — no session. On the placeholder row
   * the toggle materializes the row first (one undo entry). Returns whether
   * a write happened.
   */
  toggleBoolean(cell: TmRowCol): boolean {
    const model = this.options.model;
    if (!model.isCellEditable(cell) || model.columnAt(cell.col)?.type !== 'boolean') {
      return false;
    }
    if (model.isPlaceholder(cell.row)) {
      const handle = this.options.history.beginCompound('cellEdit');
      const created = handle.insertRows(untracked(() => model.modelRowCount()), 1, null);
      if (created.length === 0) {
        handle.finalize();
        return false;
      }
      const rowId = created[0].id;
      const row = model.rowById(rowId);
      const column = model.columnAt(cell.col);
      const before = row === undefined ? null : column.getValue(row as T);
      handle.applyWrites([
        {
          rowId,
          columnId: column.id,
          columnKey: column.key!,
          before,
          after: before !== true,
          invalidBefore: null,
          invalidAfter: null,
        },
      ]);
      handle.finalize();
      this.options.onEdit?.();
      return true;
    }
    const view = model.rowAt(cell.row);
    if (view === null) {
      return false;
    }
    const write = this.buildWrite(view.id, cell, model.cellValue(cell) !== true, null);
    if (write === null) {
      return false;
    }
    this.options.history.runCellWrites('cellEdit', [write]);
    this.options.onEdit?.();
    return true;
  }

  // ---- internals ----

  /**
   * Shared commit path: resolves (or materializes) the row, builds the
   * write, records it as one undo entry, closes the session.
   */
  private commitInternal(
    build: (rowId: TmRowId, cell: TmRowCol) => TmGridCellWrite | null,
  ): boolean {
    const session = untracked(this.sessionSignal);
    if (session === null) {
      return false;
    }
    const model = this.options.model;
    this.sessionSignal.set(null);
    if (session.rowId === null) {
      // Virtual placeholder session: materialize + write = one undo entry.
      const handle = this.options.history.beginCompound('cellEdit');
      const created = handle.insertRows(untracked(() => model.modelRowCount()), 1, null);
      if (created.length === 0) {
        handle.finalize();
        return false;
      }
      const write = build(created[0].id, session.cell);
      if (write !== null) {
        handle.applyWrites([write]);
      }
      handle.finalize();
      this.options.onEdit?.();
      return true;
    }
    if (model.modelIndexOfRow(session.rowId) === -1) {
      return false; // the row vanished mid-edit; reconcile already announced
    }
    const write = build(session.rowId, session.cell);
    if (write === null) {
      return false;
    }
    this.options.history.runCellWrites('cellEdit', [write]);
    this.options.onEdit?.();
    return true;
  }

  /** A write against the CURRENT cell state (before-values captured here). */
  private buildWrite(
    rowId: TmRowId,
    cell: TmRowCol,
    after: unknown,
    invalidAfter: { rawText: string; reason: TmGridInvalidInputReason } | null,
  ): TmGridCellWrite | null {
    const model = this.options.model;
    const column = model.columnAt(cell.col);
    if (column === undefined || column.key === null) {
      return null;
    }
    const row = model.rowById(rowId);
    const before = row === undefined ? null : column.getValue(row as T);
    return {
      rowId,
      columnId: column.id,
      columnKey: column.key,
      before,
      after,
      invalidBefore: this.options.annotations.invalidInput(rowId, column.id) ?? null,
      invalidAfter,
    };
  }
}
