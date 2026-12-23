// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { NgTemplateOutlet } from '@angular/common';
import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type InputSignal,
  type InputSignalWithTransform,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { TmEntities, TmLocalization } from '@tellma/core';
import { TM_CELL_EDITOR_HOST } from '@tellma/core-ui';
import type { TmCellEditor, TmCellEditorHost } from '@tellma/core-ui/contracts';
import { TmIcon } from '@tellma/core-ui/icon';
import { TmOption, TmOptionGroup, TmSelect } from '@tellma/core-ui/select';
import { injectTmQueryexDraft, TmExpressionEditor } from '@tellma/core/expression-editor';
import ShieldCheck from 'lucide/dist/esm/icons/shield-check.mjs';

import { TmAdminChunkError } from '../tm-admin-chunk-error';
import { ɵTmFilterReview } from './tm-filter-review';
import { tmRegisterRoleStrings } from './tm-role-strings';

// The permissions grid's cell editors (spec 0032 §5.2, §5.3): a picker of
// choices for Resource and Action, and the Filter column's popup editor.
// Each is a composite cell editor: it registers itself through the grid's
// cell-editor host and gives its own controls a host that keeps none of
// them, so the inner select or expression editor never becomes the cell's
// editor. The picker shows its choices whenever the cell opens and commits
// on a pick, through the grid's editor contract and the template's commit.
// The Filter editor checks the text as a role save would,
// 250 ms after typing stops, against the pair's filter root, read-only
// panes included, so a long filter reads in full with its problems. Under a
// filter written in an older version of the expression language it loads the
// part that says so and confirms it.

/** The host the editors' own controls register with: it keeps none of them. */
const KEEP_NONE: TmCellEditorHost = { register: () => undefined };

/** Commits nothing: the default of a template's commit before the grid binds it. */
const NOTHING = (): void => undefined;

/** The next Filter hint's id. */
let nextHintId = 0;

/** One choice of a permission picker. */
export interface TmPermissionChoice {
  /** The value the cell takes, such as `acme.Customer` or `Read`. */
  readonly value: string;
  /** The label. */
  readonly label: string;
  /** A line after the label, such as the resource's raw name; empty for none. */
  readonly description: string;
  /** Whether the choice cannot be picked, such as "All resources" on a public role. */
  readonly disabled: boolean;
  /** Whether the choice needs identity confirmation, which a glyph marks. */
  readonly sensitive: boolean;
}

/** A run of choices under a heading; an empty heading draws the run with none. */
export interface TmPermissionChoiceGroup {
  /** What names the group across a change of its label or place, such as a feature's key; unique among the groups. */
  readonly key: string;
  /** The heading, such as a feature's label; empty for none. */
  readonly label: string;
  /** The choices. */
  readonly choices: readonly TmPermissionChoice[];
}

/**
 * A permission's Resource or Action cell editor: a select of the choices,
 * in groups, each sensitive one marked. Its choices show as the cell opens,
 * and a pick commits the cell. Internal to the permissions grid.
 */
@Component({
  selector: 'tm-permission-choice-editor',
  imports: [NgTemplateOutlet, TmIcon, TmOption, TmOptionGroup, TmSelect],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: TM_CELL_EDITOR_HOST, useValue: KEEP_NONE }],
  host: { class: 'tm-permission-choice-editor' },
  styles: `
    /* The select fills the cell box, its trigger as tall as the row, as the grid's own enum editor's. */
    :host {
      --field-height: 100%;
      --field-height-sm: 100%;
      --field-height-lg: 100%;

      display: flex;
      align-items: stretch;
      inline-size: 100%;
      block-size: 100%;
    }

    .tm-permission-choice-editor__select {
      flex: 1 1 auto;
      min-inline-size: 0;
      block-size: 100%;
    }

    /* A choice: its label, the raw name after it, then the sensitive glyph. */
    .tm-permission-choice-editor__option {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-inline-size: 0;
    }

    .tm-permission-choice-editor__label {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .tm-permission-choice-editor__description {
      overflow: hidden;
      color: var(--text-secondary);
      font-family: var(--font-mono);
      font-size: var(--text-xs);
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .tm-permission-choice-editor__sensitive {
      flex: none;
      color: var(--text-secondary);
    }
  `,
  template: `
    <tm-select
      class="tm-permission-choice-editor__select"
      [aria-label]="label()"
      [readonly]="readonly()"
      [value]="value() ?? undefined"
      (valueChange)="value.set($event ?? null)"
      (selectionChange)="done()()"
      (opened)="open.set(true)"
      (closed)="open.set(false)"
    >
      <!-- Each group by its key: a late label re-sorts the groups, and the open panel's choices must move, not be made again, or the highlight falls back to the first choice -->
      @for (group of groups(); track group.key) {
        @if (group.label === '') {
          <!-- A run with no heading, such as the wildcard's -->
          @for (choice of group.choices; track choice.value) {
            <tm-option [value]="choice.value" [label]="choice.label" [disabled]="choice.disabled">
              <ng-container *ngTemplateOutlet="row; context: { $implicit: choice }" />
            </tm-option>
          }
        } @else {
          <tm-option-group [label]="group.label">
            @for (choice of group.choices; track choice.value) {
              <tm-option [value]="choice.value" [label]="choice.label" [disabled]="choice.disabled">
                <ng-container *ngTemplateOutlet="row; context: { $implicit: choice }" />
              </tm-option>
            }
          </tm-option-group>
        }
      }
    </tm-select>

    <!-- A choice's row: the label, the raw name, then the sensitive glyph -->
    <ng-template #row let-choice>
      <span class="tm-permission-choice-editor__option">
        <span class="tm-permission-choice-editor__label">{{ choice.label }}</span>
        @if (choice.description !== '') {
          <span class="tm-permission-choice-editor__description" dir="ltr">{{ choice.description }}</span>
        }
        @if (choice.sensitive) {
          <tm-icon class="tm-permission-choice-editor__sensitive" [svg]="sensitiveIcon" [label]="sensitiveText()" />
        }
      </span>
    </ng-template>
  `,
})
export class ɵTmPermissionChoiceEditor implements TmCellEditor<string | null> {
  readonly #l10n = inject(TmLocalization);

  /** The accessible name: the column's header. */
  readonly label: InputSignal<string> = input('');

  /** The choices, in groups. */
  readonly groups: InputSignal<readonly TmPermissionChoiceGroup[]> = input<readonly TmPermissionChoiceGroup[]>([]);

  /** Whether the editor shows the value without editing it. */
  readonly readonly: InputSignalWithTransform<boolean, unknown> = input(false, { transform: booleanAttribute });

  /** Commits the cell: the template's commit, which a pick calls. */
  readonly done: InputSignal<() => void> = input<() => void>(NOTHING);

  /** The cell's value channel. */
  readonly value = signal<string | null>(null);

  /** The editor commits values, never text. */
  readonly text = signal<string | null>(null).asReadonly();

  /** Whether the choices' panel is open. */
  protected readonly open = signal(false);

  /** The sensitive glyph. */
  protected readonly sensitiveIcon = ShieldCheck;

  /** The sensitive glyph's text alternative. */
  protected readonly sensitiveText = this.#l10n.ɵtext('tm.admin.roles.sensitive');

  /** The select. */
  private readonly select = viewChild.required<TmSelect<string>>(TmSelect);

  /** Registers the strings, then the editor with the grid's cell, past its own select's host. */
  constructor() {
    tmRegisterRoleStrings(this.#l10n);
    inject(TM_CELL_EDITOR_HOST, { skipSelf: true, optional: true })?.register(this);
  }

  /** Flushes nothing: a pick sets the value channel, which the grid writes. */
  commit(): void {
    // The value channel already holds the pick.
  }

  /** Writes nothing: the select returns to the cell's value and closes its choices. */
  cancel(): void {
    untracked(this.select).cancel();
  }

  /** Focuses the select's trigger. */
  focus(): void {
    untracked(this.select).focus();
  }

  /**
   * Opens the choices with a typed seed searching them.
   *
   * @param text - The seed.
   */
  seed(text: string): void {
    untracked(this.select).seed(text);
  }

  /**
   * Whether the choices' panel is open.
   *
   * @returns Whether it is.
   */
  isDropdownOpen(): boolean {
    return untracked(this.open);
  }

  /** Opens the choices' panel. */
  openDropdown(): void {
    untracked(this.select).open();
  }
}

/**
 * A permission's Filter cell editor, in the column's popup pane: the
 * Queryex editor of the filter, checked as a role save checks it against
 * the pair's filter root, then the hint. An empty filter is no filter.
 * Internal to the permissions grid.
 */
@Component({
  selector: 'tm-permission-filter-editor',
  imports: [TmAdminChunkError, TmExpressionEditor, ɵTmFilterReview],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: TM_CELL_EDITOR_HOST, useValue: KEEP_NONE }],
  host: { class: 'tm-permission-filter-editor' },
  styles: `
    :host {
      display: grid;
      gap: var(--space-2);
      padding: var(--space-3);
    }

    .tm-permission-filter-editor__hint {
      margin: 0;
      color: var(--text-secondary);
      font-size: var(--text-sm);
    }
  `,
  template: `
    <!-- The filter, checked as the user types -->
    <tm-expression-editor
      clause="filter"
      [rows]="4"
      [draft]="draft"
      [readonly]="readonly()"
      [ariaLabel]="label()"
      [aria-describedby]="hintId"
      [value]="draftText()"
      (valueChange)="draftText.set($event)"
    />
    <!-- What the filter covers, or why the permission takes none -->
    <p class="tm-permission-filter-editor__hint" [id]="hintId">{{ hint() }}</p>
    @if (review(); as id) {
      <!-- Under the text it asks the user to read, which it never moves as it loads: what an older version means, and Confirm -->
      @defer (on immediate) {
        <tm-filter-review [permissionId]="id" [filter]="value()!" [edited]="draftText() !== value()" (confirmed)="done()()" />
      } @error {
        <tm-admin-chunk-error where="tm-filter-review" />
      }
    }
  `,
})
export class ɵTmPermissionFilterEditor implements TmCellEditor<string | null> {
  readonly #l10n = inject(TmLocalization);
  readonly #entities = inject(TmEntities);

  /** The accessible name: the column's header. */
  readonly label: InputSignal<string> = input('');

  /** The entity the filter reads, or `null` when the permission takes no filter. */
  readonly root: InputSignal<string | null> = input<string | null>(null);

  /** Whether the editor shows the filter without editing it, as F2 on a cell the user cannot edit opens it. */
  readonly readonly: InputSignalWithTransform<boolean, unknown> = input(false, { transform: booleanAttribute });

  /** The permission's id, for a user who may confirm its filter, while that is written in an older version of the expression language; `null` otherwise. */
  readonly review: InputSignal<number | null> = input<number | null>(null);

  /** Closes the pane: the template's commit, which a confirmed filter calls. */
  readonly done: InputSignal<() => void> = input<() => void>(NOTHING);

  /** The cell's value channel: the filter, `null` for none. */
  readonly value = signal<string | null>(null);

  /** The editor commits values, never text. */
  readonly text = signal<string | null>(null).asReadonly();

  /** The text being typed, from the value the grid seeds until the user types. */
  protected readonly draftText = linkedSignal(() => this.value() ?? '');

  /** The check of the filter, as a role save checks it, against the pair's root. */
  protected readonly draft = injectTmQueryexDraft({ root: computed(() => this.root() ?? ''), profile: 'permission' });

  /** The hint's id, which describes the editor. */
  protected readonly hintId = `tm-permission-filter-hint-${nextHintId++}`;

  /** The hint: what the filter covers, or that the permission takes none. */
  protected readonly hint = computed(() => {
    const root = this.root();
    return root === null
      ? this.#l10n.ɵtext('tm.admin.roles.allRecordsDescription')()
      : this.#l10n.ɵtext('tm.admin.roles.filterHint', { root: this.#entities.label(root, true)() })();
  });

  /** The expression editor. */
  private readonly editor = viewChild.required(TmExpressionEditor);

  /** Registers the strings, then the editor with the grid's cell, past its own editor's host. */
  constructor() {
    tmRegisterRoleStrings(this.#l10n);
    inject(TM_CELL_EDITOR_HOST, { skipSelf: true, optional: true })?.register(this);
  }

  /** Takes the typed text as the value: empty, or only spaces, is no filter. */
  commit(): void {
    if (untracked(this.readonly)) {
      return;
    }
    const text = untracked(this.draftText);
    this.value.set(text.trim() === '' ? null : text);
  }

  /** Writes nothing: the typed text goes with the pane. */
  cancel(): void {
    this.draftText.set(untracked(this.value) ?? '');
  }

  /** Focuses the editor, the caret at the end of the filter. */
  focus(): void {
    untracked(this.editor).focus();
  }

  /**
   * Replaces the filter with a typed seed.
   *
   * @param text - The seed.
   */
  seed(text: string): void {
    this.draftText.set(text);
    untracked(this.editor).seed(text);
  }
}
