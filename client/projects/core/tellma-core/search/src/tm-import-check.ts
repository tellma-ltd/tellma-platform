// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type InputSignal,
  type Signal,
  type WritableSignal,
} from '@angular/core';
import { type TmJsonObject, TmLocalization, type TmProblemError, TmServerText } from '@tellma/core';
import { TmAlert } from '@tellma/core-ui/alert';
import { TmButton } from '@tellma/core-ui/button';
import { TmCheckbox } from '@tellma/core-ui/checkbox';
import { TmModalFooter } from '@tellma/core-ui/modal';
import { TmRadio, TmRadioGroup } from '@tellma/core-ui/radio';
import { TmOption, TmSelect } from '@tellma/core-ui/select';

import { ɵTM_IMPORT_CHECK_STRINGS_EN } from './tm-import-check-strings';
import { ɵtmImportCount, ɵtmImportItems, ɵtmImportText, ɵtmImportTexts } from './tm-import-json';

// The import dialog's check step (spec 0030 §13.3, spec 0019 §2.3), loaded
// in a chunk of its own beside the file's first inspection, so the dialog's
// first step never carries it. It shows what `inspect-import` reported: the
// rows to import, the sheets, each column with what it imports into, a
// choice among its suggestions or Ignore for each unmapped one (a choice
// inspects the file again), Ignore every unmapped column, the mode with the
// row key the update modes match rows by, the warnings, and for a large file
// the note that it imports in the background, with All or nothing, or the
// word that it is saved in parts where the server allows no such run. A
// large file whose import needs the user's sign-in as it runs may not go to
// the background: the step says to split it, and Import stays disabled. The
// dialog owns the state; the step reads and writes it through its model.

/** How an import adds and updates rows, as the wire names it. Internal. */
export type ɵTmImportMode = 'Insert' | 'Update' | 'Upsert';

/** A column's choice among its suggestions, which every inspection after it sends. Internal. */
export interface ɵTmImportChoice {
  /** The sheet's name. */
  readonly sheet: string;
  /** The column's letter. */
  readonly column: string;
  /** The path chosen; `null` to ignore the column. */
  readonly path: string | null;
  /** The suggestions the column came with while it was unmapped. */
  readonly suggestions: readonly string[];
}

/** What the check step reads and writes of the import dialog. Internal. */
export interface ɵTmImportCheckModel {
  /** The entity's name, whose server texts the warnings read. */
  readonly entity: string;
  /** What `inspect-import` answered last; `null` before the first answer. */
  readonly answer: Signal<TmJsonObject | null>;
  /** The choices made for the columns that came unmapped, by column. */
  readonly choices: WritableSignal<ReadonlyMap<string, ɵTmImportChoice>>;
  /** Whether the import ignores every column that maps to nothing. */
  readonly ignoreUnmapped: WritableSignal<boolean>;
  /** How the import adds and updates rows. */
  readonly mode: WritableSignal<ɵTmImportMode>;
  /** The natural key the update modes match rows by. */
  readonly rowKey: WritableSignal<string | null>;
  /** Whether a background import runs all or nothing. */
  readonly atomic: WritableSignal<boolean>;
  /** Whether the file must be split: it is large, and its import never runs in the background. */
  readonly split: Signal<boolean>;
  /** Whether an inspection runs. */
  readonly inspecting: Signal<boolean>;
  /** Whether an upload's or an import's write is in flight. */
  readonly busy: Signal<boolean>;
  /** Inspects the file again, with the choices made so far. */
  inspect(): void;
  /** Imports the file. */
  run(): void;
  /** Starts over with another file. */
  another(): void;
}

/** One column of an inspected sheet, as `inspect-import` reports it. */
interface TmImportPlanColumn {
  /** The column's letter, such as `B`. */
  readonly column: string;
  /** The column's header in the file. */
  readonly header: string;
  /** The property path it imports into; `null` when it imports into none. */
  readonly path: string | null;
  /** `Mapped`, `Unmapped`, `Ignored`, `Duplicate` or `ServerOwned`. */
  readonly status: string;
  /** The language slot a multilingual property's column fills, such as `ar`; `null` for none. */
  readonly language: string | null;
  /** The paths an unmapped column may import into, best first. */
  readonly suggestions: readonly string[];
}

/** One sheet of an inspected file. */
interface TmImportPlanSheet {
  /** The sheet's name. */
  readonly sheet: string;
  /** `Parent`, `Child`, `Manifest`, `Ignored` or `Duplicate`. */
  readonly status: string;
  /** Its data rows. */
  readonly rows: number;
  /** Its columns. */
  readonly columns: readonly TmImportPlanColumn[];
}

/** What `inspect-import` reports of a file. */
interface TmImportPlan {
  /** The sheets. */
  readonly sheets: readonly TmImportPlanSheet[];
  /** The natural keys an update may match rows by. */
  readonly rowKeyCandidates: readonly string[];
  /** The data rows of every sheet. */
  readonly totalRows: number;
  /** Whether the file is large enough to import in the background only. */
  readonly requiresBackground: boolean;
  /** Whether a background import may run all or nothing. */
  readonly atomicAllowed: boolean;
  /** What the file's mapping warns of. */
  readonly warnings: readonly TmJsonObject[];
}

/** One line of the columns table. */
interface TmImportColumnLine {
  /** The column's key: its sheet's name and its letter. */
  readonly key: string;
  /** The sheet's name. */
  readonly sheet: string;
  /** The column's letter. */
  readonly column: string;
  /** The column's letter and header, as the line labels it. */
  readonly label: string;
  /** What it imports into, or why it imports nothing; a line that offers a choice shows that instead. */
  readonly text: string | null;
  /** The choice the line offers: the value chosen and the suggestions; `null` for none. */
  readonly choice: { readonly value: string | undefined; readonly options: readonly string[] } | null;
}

/** The value of a column's choice that ignores it; a path is never empty. */
const IGNORE = '';

/** The modes in the order the step offers them; each one's label's key is its name in lower case. */
const MODES: readonly ɵTmImportMode[] = ['Insert', 'Update', 'Upsert'];

/** The sheets' statuses with a label of their own, whose key is `sheet` and the status; any other sheet reads as an ignored one. */
const SHEET_STATUS: readonly string[] = ['Parent', 'Child', 'Manifest', 'Duplicate'];

/** The columns' statuses that import nothing; each one's label's key is `column` and the status. */
const COLUMN_STATUS: readonly string[] = ['Ignored', 'Duplicate', 'ServerOwned'];

/**
 * Whether a sheet's rows import, rather than only show in the plan.
 *
 * @param sheet - The sheet.
 * @returns Whether they do.
 */
function imports(sheet: TmImportPlanSheet): boolean {
  return sheet.status === 'Parent' || sheet.status === 'Child';
}

/**
 * A name with its detail in brackets, or the name alone.
 *
 * @param name - The name.
 * @param detail - The detail; empty or `null` for none.
 * @returns The text.
 */
function named(name: string, detail: string | null): string {
  return detail ? `${name} (${detail})` : name;
}

/**
 * The plan `inspect-import` answered.
 *
 * @param body - The answer.
 * @returns The plan.
 */
function planOf(body: TmJsonObject): TmImportPlan {
  return {
    sheets: ɵtmImportItems(body['sheets']).map((sheet) => ({
      sheet: ɵtmImportText(sheet['sheet']) ?? '',
      status: ɵtmImportText(sheet['status']) ?? '',
      rows: ɵtmImportCount(sheet['rows']),
      columns: ɵtmImportItems(sheet['columns']).map((column) => ({
        column: ɵtmImportText(column['column']) ?? '',
        header: ɵtmImportText(column['header']) ?? '',
        path: ɵtmImportText(column['path']),
        status: ɵtmImportText(column['status']) ?? '',
        language: ɵtmImportText(column['language']),
        suggestions: ɵtmImportTexts(column['suggestions']),
      })),
    })),
    rowKeyCandidates: ɵtmImportTexts(body['rowKeyCandidates']),
    totalRows: ɵtmImportCount(body['totalRows']),
    requiresBackground: body['requiresBackground'] === true,
    atomicAllowed: body['atomicAllowed'] === true,
    warnings: ɵtmImportItems(body['warnings']),
  };
}

/**
 * The import dialog's check step. Internal: the dialog shows it once the
 * file is inspected.
 */
@Component({
  selector: 'tm-import-check',
  imports: [TmAlert, TmButton, TmCheckbox, TmModalFooter, TmOption, TmRadio, TmRadioGroup, TmSelect],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* The step's parts are the dialog's own rows, so its footer sits where the dialog's other steps put theirs. */
    :host {
      display: contents;
    }

    p,
    ul {
      margin: 0;
    }

    .tm-import-check__lead {
      color: var(--text-strong);
      font-weight: var(--weight-semibold);
    }

    .tm-import-check__lead:focus {
      outline: none;
    }

    .tm-import-check__sheets {
      display: grid;
      gap: var(--space-1);
      padding: 0;
      list-style: none;
    }

    .tm-import-check__muted {
      color: var(--text-secondary);
    }

    /* The columns table scrolls inside its own box, so a wide file never widens the dialog. */
    .tm-import-check__columns {
      max-block-size: 40vh;
      overflow: auto;
    }

    /* The box takes focus, so the keyboard scrolls it; a transparent real outline under the ring, which forced colors repaint. */
    .tm-import-check__columns:focus-visible {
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
      vertical-align: middle;
      border-block-end: var(--border-width) solid var(--divider);
    }

    th {
      color: var(--text-secondary);
      font-weight: var(--weight-semibold);
    }

    .tm-import-check__options {
      display: grid;
      gap: var(--space-3);
    }
  `,
  template: `
    @if (plan(); as plan) {
      <!-- How many rows, then the sheets with their parts and rows. -->
      <p class="tm-import-check__lead" tabindex="-1" data-tm-import-lead>{{ text('rows', { n: plan.totalRows }) }}</p>
      <ul class="tm-import-check__sheets" data-tm-import-sheets>
        @for (sheet of plan.sheets; track sheet.sheet) {
          <li>
            <span>{{ sheet.sheet }}</span>
            <span class="tm-import-check__muted"> · {{ sheetLabel(sheet) }}</span>
          </li>
        }
      </ul>

      <!-- The columns of the sheets that import, each with what it imports into or its choice. -->
      @if (columns().length > 0) {
        <!-- A region of its own that takes focus, so a keyboard scrolls a long file where the browser does not. -->
        <div class="tm-import-check__columns" tabindex="0" role="region" [attr.aria-label]="text('columns')">
          <table data-tm-import-columns>
            <thead>
              <tr>
                <th scope="col">{{ text('column') }}</th>
                <th scope="col">{{ text('importsInto') }}</th>
              </tr>
            </thead>
            <tbody>
              @for (line of columns(); track line.key) {
                <tr [attr.data-column]="line.column">
                  <td>{{ line.label }}</td>
                  <td>
                    @if (line.choice; as choice) {
                      <tm-select
                        size="sm"
                        [aria-label]="text('columnChoice', { column: line.label })"
                        [value]="choice.value"
                        [disabled]="model().inspecting()"
                        (valueChange)="choose(line, $event)"
                      >
                        <tm-option [value]="ignore" [label]="text('ignore')">{{ text('ignore') }}</tm-option>
                        @for (option of choice.options; track option) {
                          <tm-option [value]="option" [label]="option">{{ option }}</tm-option>
                        }
                      </tm-select>
                    } @else {
                      {{ line.text }}
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      <!-- The options: Ignore every unmapped column, the mode with its row key, and a large file's background note. -->
      <div class="tm-import-check__options">
        @if (unmapped()) {
          <tm-checkbox data-tm-import-ignore-unmapped [checked]="model().ignoreUnmapped()" (checkedChange)="model().ignoreUnmapped.set($event)">
            {{ text('ignoreUnmapped') }}
          </tm-checkbox>
        }
        <tm-radio-group data-tm-import-mode [ariaLabel]="text('mode')" [value]="model().mode()" (valueChange)="model().mode.set($event ?? 'Insert')">
          @for (option of modes; track option) {
            <tm-radio [value]="option" [label]="text(option.toLowerCase())" [disabled]="option !== 'Insert' && plan.rowKeyCandidates.length === 0" />
          }
        </tm-radio-group>
        @if (model().mode() !== 'Insert' && plan.rowKeyCandidates.length > 0) {
          <tm-select
            data-tm-import-row-key
            [aria-label]="text('rowKey')"
            [placeholder]="text('rowKey')"
            [value]="model().rowKey() ?? undefined"
            (valueChange)="model().rowKey.set($event ?? null)"
          >
            @for (key of plan.rowKeyCandidates; track key) {
              <tm-option [value]="key" [label]="key">{{ key }}</tm-option>
            }
          </tm-select>
        }
        @if (large(); as key) {
          <p [attr.data-tm-import-large]="key">{{ text(key) }}</p>
        }
        @if (large() === 'background') {
          <tm-checkbox data-tm-import-atomic [checked]="model().atomic()" (checkedChange)="model().atomic.set($event)">
            {{ text('atomic') }}
            <span class="tm-import-check__muted"> · {{ text('atomicHint') }}</span>
          </tm-checkbox>
        }
      </div>

      <!-- What the file's mapping warns of, each at its sheet and row. -->
      @if (warnings().length > 0) {
        <tm-alert kind="warning" data-tm-import-warnings [heading]="text('warnings')">
          <ul>
            @for (warning of warnings(); track $index) {
              <li>{{ warning }}</li>
            }
          </ul>
        </tm-alert>
      }

      <div tmModalFooter>
        <button tmButton type="button" variant="ghost" data-tm-import-another (click)="model().another()">{{ another() }}</button>
        <button
          tmButton
          type="button"
          variant="primary"
          data-tm-import-run
          [pending]="model().inspecting() || model().busy()"
          [disabledReason]="blocked()"
          (click)="model().run()"
        >
          {{ text('import') }}
        </button>
      </div>
    }
  `,
})
export class ɵTmImportCheck {
  readonly #l10n = inject(TmLocalization);
  readonly #serverText = inject(TmServerText);

  /** What the step reads and writes of the dialog. */
  readonly model: InputSignal<ɵTmImportCheckModel> = input.required<ɵTmImportCheckModel>();

  /** The modes the step offers. */
  protected readonly modes = MODES;

  /** The value of a column's choice that ignores it. */
  protected readonly ignore = IGNORE;

  /** Choose another file's label, which the dialog's result step shares. */
  protected readonly another = this.#l10n.ɵtext('tm.searchImport.another');

  /** The plan of the uploaded file; `null` before the first inspection. */
  protected readonly plan = computed(() => {
    const answer = this.model().answer();
    return answer === null ? null : planOf(answer);
  });

  /** The columns table's lines: each column of the imported sheets, with what it imports into or its choice. */
  protected readonly columns = computed<readonly TmImportColumnLine[]>(() => {
    const choices = this.model().choices();
    return (this.plan()?.sheets ?? [])
      .filter(imports)
      .flatMap((sheet) =>
        sheet.columns.map((column) => {
          const key = `${sheet.sheet}\n${column.column}`;
          const chosen = choices.get(key);
          const status = column.status;
          const label = named(column.column, column.header);
          // A column that came unmapped keeps its choice through every inspection after it.
          const choice =
            status === 'Unmapped' || chosen !== undefined
              ? { value: chosen && (chosen.path ?? IGNORE), options: chosen?.suggestions ?? column.suggestions }
              : null;
          const into = column.path && named(column.path, column.language);
          return { key, sheet: sheet.sheet, column: column.column, label, choice, text: COLUMN_STATUS.includes(status) ? this.text(`column${status}`) : into };
        }),
      );
  });

  /** Whether a column still maps to nothing and has no choice. */
  protected readonly unmapped = computed(() => this.columns().some((line) => line.choice !== null && line.choice.value === undefined));

  /**
   * What the step says of a large file, as its string's key: `split` for one
   * to split, `background` for one the background may import all or nothing,
   * and `parts` for one it imports only in parts; `null` for a file that
   * imports here.
   */
  protected readonly large = computed(() => {
    const plan = this.plan();
    return !plan?.requiresBackground ? null : this.model().split() ? 'split' : plan.atomicAllowed ? 'background' : 'parts';
  });

  /**
   * Why Import may not run yet: a file to split, or an unmapped column with
   * no choice and no Ignore every unmapped column; `null` when it may.
   */
  protected readonly blocked = computed(() =>
    this.large() === 'split' ? this.text('split') : this.unmapped() && !this.model().ignoreUnmapped() ? this.text('unresolved') : null,
  );

  /** The plan's warnings, each with the sheet and row it is at. */
  protected readonly warnings = computed(() =>
    (this.plan()?.warnings ?? []).map((warning) => {
      const message = this.#message(warning);
      const sheet = ɵtmImportText(warning['sheet']);
      const row = warning['row'];
      return sheet !== null && typeof row === 'number' ? this.text('at', { sheet, row: String(row), message }) : message;
    }),
  );

  /** Registers the step's strings; the dialog moves focus to the step's lead as it shows. */
  constructor() {
    this.#l10n.ɵregisterStrings('searchImportCheck', ɵTM_IMPORT_CHECK_STRINGS_EN);
  }

  /**
   * A string of the step's own, in the active language.
   *
   * @param key - Its key under `tm.searchImportCheck`.
   * @param args - Its arguments.
   * @returns The string.
   */
  protected text(key: string, args?: Readonly<Record<string, string | number>>): string {
    return this.#l10n.ɵtext(`tm.searchImportCheck.${key}`, args)();
  }

  /**
   * A sheet's line: its status, and its rows for a sheet that imports.
   *
   * @param sheet - The sheet.
   * @returns The line.
   */
  protected sheetLabel(sheet: TmImportPlanSheet): string {
    const status = this.text(`sheet${SHEET_STATUS.includes(sheet.status) ? sheet.status : 'Ignored'}`);
    return imports(sheet) ? `${status} · ${this.text('sheetRows', { n: sheet.rows })}` : status;
  }

  /**
   * Takes a column's choice among its suggestions, or Ignore, and inspects
   * the file again with it.
   *
   * @param line - The column's line.
   * @param value - The path chosen, or the value that ignores the column.
   */
  protected choose(line: TmImportColumnLine, value: string | undefined): void {
    const choice = line.choice;
    if (value === undefined || choice === null) {
      return;
    }
    const model = this.model();
    model.choices.update((choices) => new Map(choices).set(line.key, { sheet: line.sheet, column: line.column, path: value === IGNORE ? null : value, suggestions: choice.options }));
    model.inspect();
  }

  /**
   * A warning's message: the server's text when it rendered one, else its
   * code's message from the server packs in the active language.
   *
   * @param item - The warning.
   * @returns The message.
   */
  #message(item: TmJsonObject): string {
    const code = ɵtmImportText(item['code']) ?? '';
    return ɵtmImportText(item['message']) || this.#serverText.error({ ...item, code, message: code } as TmProblemError, this.model().entity)();
  }
}
