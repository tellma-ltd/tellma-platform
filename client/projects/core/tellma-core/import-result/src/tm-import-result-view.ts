// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject, input, type InputSignal } from '@angular/core';
import { type TmJson, type TmJsonObject, TmLocalization, type TmProblemError, TmServerText } from '@tellma/core';
import { TmL10n } from '@tellma/core-ui';
import { TmCopyButton } from '@tellma/core-ui/copy';
import { TmProgressBar } from '@tellma/core-ui/progress';

import { ɵTM_IMPORT_RESULT_STRINGS_EN } from './tm-import-result-strings';

// What an import came to (spec 0030 §13.3, spec 0019 §2.1, §12.6): the
// search page's import dialog shows it as its last step, and the Imports
// page shows it over a background import's stored result. It reads three
// shapes, told apart by their members: an `ImportOutcome` (the counts, the
// child counts, the warnings, `stopped` and the committed rows), the 422
// problem body of an `ImportException` (its `errors`, with `totalErrors`
// and the committed rows under `errorDetails`), and a failed background
// import's stored result, which carries the same three members flat. An
// error carries its message in the request's language when the server
// rendered one; a stored result's errors carry only their codes, which the
// server packs render in the active language. The errors table lists the
// first 100 and counts the rest; Copy errors writes the listed ones as
// tab-separated text, the header row first. While the import runs, a bar
// sweeps, or fills to the job's percent once the Imports page knows it. The
// line under the bar says "Importing…" in a polite live region whose text
// never changes, so a moving percent is never announced: the percent beside
// it is hidden from assistive technology, which reads it from the bar.

/** How many errors and warnings the tables list; the rest are counted. */
const LISTED = 100;

/** One line of the errors or the warnings table. */
interface TmImportResultLine {
  /** The sheet's name; empty when the error names none. */
  readonly sheet: string;
  /** The Excel row, 1-based; empty when the error names none. */
  readonly row: string;
  /** The column's letter, with its header when the file has one; empty when the error names none. */
  readonly column: string;
  /** What is wrong, in the active language. */
  readonly message: string;
}

/** A run of rows an import committed, as the wire writes it. */
interface TmImportRange {
  /** The first row of the run. */
  readonly from: number;
  /** The last row of the run. */
  readonly to: number;
}

/** What the view shows of a result. */
type TmImportResultShown =
  | {
      /** A completed import: its counts and warnings. */
      readonly kind: 'outcome';
      /** "{inserted} added, {updated} updated". */
      readonly counts: string;
      /** The child rows' counts; `null` when no child row changed. */
      readonly children: string | null;
      /** The warnings, the first ones listed. */
      readonly lines: readonly TmImportResultLine[];
      /** How many warnings there are past the listed ones. */
      readonly more: number;
      /** One line per run of rows committed before a stop; none for an import that ran to its end. */
      readonly committed: readonly string[];
    }
  | {
      /** A failed import: its errors. */
      readonly kind: 'errors';
      /** "{n} errors", counting every error, the unlisted ones included. */
      readonly heading: string;
      /** The errors, the first ones listed. */
      readonly lines: readonly TmImportResultLine[];
      /** How many errors there are past the listed ones. */
      readonly more: number;
      /** One line per run of rows committed before the failure. */
      readonly committed: readonly string[];
    };

/**
 * An object member of a JSON value, or `null` when it is not an object.
 *
 * @param value - The value.
 * @returns The object, or `null`.
 */
function objectOf(value: TmJson | undefined): TmJsonObject | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as TmJsonObject) : null;
}

/**
 * The objects of a JSON array member, or none when it is not an array.
 *
 * @param value - The value.
 * @returns The array's objects.
 */
function itemsOf(value: TmJson | undefined): readonly TmJsonObject[] {
  return Array.isArray(value) ? value.filter((item): item is TmJsonObject => objectOf(item) !== null) : [];
}

/**
 * A count member, `0` when it is missing or not a number.
 *
 * @param value - The value.
 * @returns The count.
 */
function countOf(value: TmJson | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * A text member, empty when it is missing; a number is written as is.
 *
 * @param value - The value.
 * @returns The text.
 */
function textOf(value: TmJson | undefined): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

/**
 * The committed runs of rows a result names.
 *
 * @param value - The `committedRowRanges` member.
 * @returns The runs.
 */
function rangesOf(value: TmJson | undefined): readonly TmImportRange[] {
  return itemsOf(value).flatMap((range) =>
    typeof range['from'] === 'number' && typeof range['to'] === 'number' ? [{ from: range['from'], to: range['to'] }] : [],
  );
}

/**
 * A cell of Copy errors' text: tabs and line breaks inside it become spaces, so each error stays one row.
 *
 * @param text - The cell's text.
 * @returns The cell.
 */
function cell(text: string): string {
  return text.replace(/[\t\r\n]+/gu, ' ');
}

/**
 * What an import came to: a completed import's counts, its child rows'
 * counts and its warnings, or a failed import's errors in a table with Copy
 * errors; and, for an import that stopped or failed part way, the rows it
 * saved before it did. While the import runs, a bar: indeterminate, or
 * filled to the job's percent when the page knows it.
 *
 * It takes an import's outcome, the 422 problem body of a refused import,
 * or a failed background import's stored result.
 *
 * @example
 * ```html
 * <tm-import-result-view [result]="outcome()" [running]="running()" [percent]="percent()" />
 * ```
 */
@Component({
  selector: 'tm-import-result-view',
  imports: [TmCopyButton, TmProgressBar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-import-result-view' },
  styles: `
    :host {
      display: grid;
      gap: var(--space-3);
      min-inline-size: 0;
    }

    p {
      margin: 0;
    }

    .tm-import-result-view__heading {
      color: var(--text-strong);
      font-weight: var(--weight-semibold);
    }

    /* The table scrolls inside its own box, so a long message never widens the dialog. */
    .tm-import-result-view__table {
      max-block-size: 40vh;
      overflow: auto;
      border: var(--border-width) solid var(--border-subtle);
      border-radius: var(--radius-md);
    }

    /* The box takes focus, so the keyboard scrolls it; a transparent real outline under the ring, which forced colors repaint. */
    .tm-import-result-view__table:focus-visible {
      outline: var(--focus-ring-width) solid transparent;
      outline-offset: var(--focus-ring-offset);
      box-shadow: var(--focus-ring);
    }

    table {
      inline-size: 100%;
      border-collapse: collapse;
      font-size: var(--text-sm);
    }

    th,
    td {
      padding: var(--space-1) var(--space-2);
      text-align: start;
      vertical-align: top;
      border-block-end: var(--border-width) solid var(--divider);
    }

    /* The header row stays in view while the rows scroll under it. */
    th {
      position: sticky;
      inset-block-start: 0;
      background: var(--surface-card);
      color: var(--text-secondary);
      font-weight: var(--weight-semibold);
    }

    /* Row numbers read as numbers, whatever the language's direction. */
    .tm-import-result-view__row {
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    .tm-import-result-view__copy {
      justify-self: start;
    }
  `,
  template: `
    <!-- While the import runs: the bar, filled to the percent when known, and what it is doing. -->
    @if (running()) {
      <tm-progress-bar [value]="percent()" [label]="text('running')" />
      <!-- The live region's text stays "Importing…"; the percent beside it is for the eye, as the bar exposes it. -->
      <p data-tm-import-running>
        <span role="status">{{ text('running') }}</span>
        @if (percentText(); as shownPercent) {
          <span aria-hidden="true"> {{ shownPercent }}</span>
        }
      </p>
    }

    @if (shown(); as view) {
      @if (view.kind === 'outcome') {
        <!-- A completed import: the parent rows' counts, the child rows' when any changed. -->
        <p class="tm-import-result-view__heading" data-tm-import-counts>{{ view.counts }}</p>
        @if (view.children; as children) {
          <p data-tm-import-children>{{ children }}</p>
        }
      } @else {
        <!-- A failed import: how many errors. -->
        <p class="tm-import-result-view__heading" data-tm-import-errors>{{ view.heading }}</p>
      }

      <!-- The runs of rows saved before the import stopped or failed. -->
      @for (line of view.committed; track $index) {
        <p data-tm-import-committed>{{ line }}</p>
      }

      <!-- The errors, or a completed import's warnings, the first ones listed and the rest counted. -->
      @if (view.lines.length > 0) {
        @if (view.kind === 'outcome') {
          <p class="tm-import-result-view__heading" data-tm-import-warnings>{{ text('warnings') }}</p>
        }
        <!-- A region of its own that takes focus, so a keyboard scrolls a long list where the browser does not. -->
        <div class="tm-import-result-view__table" tabindex="0" role="region" [attr.aria-label]="view.kind === 'errors' ? view.heading : text('warnings')">
          <table [attr.data-tm-import-table]="view.kind">
            <thead>
              <tr>
                <th scope="col">{{ text('sheet') }}</th>
                <th scope="col">{{ text('row') }}</th>
                <th scope="col">{{ text('column') }}</th>
                <th scope="col">{{ text('message') }}</th>
              </tr>
            </thead>
            <tbody>
              @for (line of view.lines; track $index) {
                <tr>
                  <td>{{ line.sheet }}</td>
                  <td class="tm-import-result-view__row">{{ line.row }}</td>
                  <td>{{ line.column }}</td>
                  <td>{{ line.message }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        @if (view.more > 0) {
          <p data-tm-import-more>{{ text('more', { n: view.more }) }}</p>
        }
        @if (view.kind === 'errors') {
          <tm-copy-button class="tm-import-result-view__copy" showLabel [text]="copyText" [label]="text('copy')" />
        }
      }
    }
  `,
})
export class TmImportResultView {
  readonly #l10n = inject(TmLocalization);
  readonly #serverText = inject(TmServerText);
  readonly #numbers = inject(TmL10n);

  /**
   * The result: an import's outcome, the 422 problem body of a refused
   * import, or a failed background import's stored result; `null` for
   * none yet.
   */
  readonly result: InputSignal<TmJsonObject | null> = input<TmJsonObject | null>(null);

  /** Whether the import runs, which shows the bar. */
  readonly running: InputSignal<boolean> = input(false);

  /** How far a running import has come, 0 to 100; `null` while unknown, which sweeps the bar. */
  readonly percent: InputSignal<number | null> = input<number | null>(null);

  /** A running import's percent, such as "40%", once known; `null` before. */
  protected readonly percentText = computed(() => {
    const percent = this.percent();
    // The language's own percent sign and digits, as the job's progress shows them elsewhere.
    return percent === null ? null : this.#numbers.formatNumber(percent / 100, { percent: true });
  });

  /** What the view shows of the result; `null` for none. */
  protected readonly shown = computed<TmImportResultShown | null>(() => {
    const result = this.result();
    if (result === null) {
      return null;
    }
    // A refused import's problem body nests its total and committed rows under errorDetails; a stored result has them flat.
    const details = objectOf(result['errorDetails']) ?? result;
    const committed = rangesOf(details['committedRowRanges']);
    if (Array.isArray(result['errors'])) {
      const errors = itemsOf(result['errors']);
      const total = Math.max(errors.length, countOf(details['totalErrors']));
      const lines = this.#lines(errors);
      return {
        kind: 'errors',
        heading: this.text('errors', { n: total }),
        lines,
        more: total - lines.length,
        committed: this.#committed(committed),
      };
    }
    const warnings = itemsOf(result['warnings']);
    const lines = this.#lines(warnings);
    const [inserted, updated, deleted] = ['childrenInserted', 'childrenUpdated', 'childrenDeleted'].map((key) => countOf(result[key]));
    return {
      kind: 'outcome',
      counts: this.text('counts', { inserted: countOf(result['inserted']), updated: countOf(result['updated']) }),
      children: inserted! + updated! + deleted! > 0 ? this.text('children', { inserted: inserted!, updated: updated!, deleted: deleted! }) : null,
      lines,
      more: warnings.length - lines.length,
      // A run that ended by itself committed the whole file; only a stop says which rows it kept.
      committed: result['stopped'] === true ? this.#committed(committed) : [],
    };
  });

  /** Copy errors' text: the header row, then one tab-separated row per listed error. */
  protected readonly copyText = (): string => {
    const view = this.shown();
    const header = ['sheet', 'row', 'column', 'message'].map((key) => this.text(key));
    const rows = (view?.lines ?? []).map((line) => [line.sheet, line.row, line.column, line.message]);
    return [header, ...rows].map((row) => row.map(cell).join('\t')).join('\n');
  };

  /** Registers the strings. */
  constructor() {
    this.#l10n.ɵregisterStrings('importResult', ɵTM_IMPORT_RESULT_STRINGS_EN);
  }

  /**
   * A string of the view's own, in the active language.
   *
   * @param key - Its key under `tm.importResult`.
   * @param args - Its arguments.
   * @returns The string.
   */
  protected text(key: string, args?: Readonly<Record<string, string | number>>): string {
    return this.#l10n.ɵtext(`tm.importResult.${key}`, args)();
  }

  /**
   * The table's lines of the first listed errors or warnings.
   *
   * @param items - The errors or the warnings, as the wire writes them.
   * @returns The lines.
   */
  #lines(items: readonly TmJsonObject[]): readonly TmImportResultLine[] {
    return items.slice(0, LISTED).map((item) => {
      const column = textOf(item['column']);
      const header = textOf(item['header']);
      return {
        sheet: textOf(item['sheet']),
        row: textOf(item['row']),
        column: column !== '' && header !== '' ? `${column} (${header})` : column || header,
        message: this.#message(item),
      };
    });
  }

  /**
   * An error's message: the server's text when it rendered one, else its
   * code's message from the server packs in the active language.
   *
   * @param item - The error.
   * @returns The message.
   */
  #message(item: TmJsonObject): string {
    const message = textOf(item['message']);
    if (message !== '') {
      return message;
    }
    const code = textOf(item['code']);
    return this.#serverText.error({ ...item, code, message: code } as TmProblemError)();
  }

  /**
   * One line per committed run of rows.
   *
   * @param ranges - The runs.
   * @returns The lines.
   */
  #committed(ranges: readonly TmImportRange[]): readonly string[] {
    return ranges.map((range) => this.text('committed', { from: String(range.from), to: String(range.to) }));
  }
}
