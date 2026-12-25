// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  signal,
  type Signal,
  untracked,
  viewChild,
} from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';
import {
  type TmColumnInput,
  type TmColumnPlan,
  TmDisplayNames,
  TmEntities,
  type TmId,
  type TmJson,
  type TmJsonObject,
  TmLocalization,
  type TmVisibleData,
} from '@tellma/core';
import { TM_NOW, ɵtmControlSize } from '@tellma/core-ui';
import { TmButton } from '@tellma/core-ui/button';
import { TM_PARSE_ERROR, type TmCellEdit, type TmParseError } from '@tellma/core-ui/contracts';
import { TmGrid, TmGridColumn, TmGridDisplayDef, TmGridEditorDef, type TmGridEditorPopup } from '@tellma/core-ui/grid';
import { ɵtmReadInstant } from '@tellma/core-ui/l10n-input';
import { injectTmDetails, TmDetailsTab, ɵTM_DETAILS_RECORD, ɵtmGridCells } from '@tellma/core/details';
import { type TmGridColumnConfig, ɵtmGridColumnFor, tmSelectPlan, TmValue } from '@tellma/core/entity';

import { tmRegisterAdminStrings } from '../tm-admin-strings';
import { type TmMembershipWindowValue, type TmMembershipWindowWords, tmMembershipWindowAt, tmMembershipWindowText, tmNextWindowBoundary } from './tm-membership-window';
import { TmMembershipWindowEditor } from './tm-membership-window-editor';
import { ɵinjectTmMembershipWindowWords } from './tm-membership-window-words';

// A user's role memberships (spec 0032 §4.1): one editable grid over the
// record's `roleMemberships`, read-only in view mode, with spec 0031 §6.4's
// height rule (between 6 and 12 rows, plus the placeholder row, the header
// and the status band, set when the record lands), registered as the
// record's collection once its rows render, with its place, so a failed
// save's summary opens the tab and reveals a row. Its columns are Role,
// whose picker offers active roles that are not public, Period, a popup
// column whose window editor writes both bounds as one undo step, and
// Notes. The Period text re-renders at the next boundary among the rows.
// The tab over the collection holds its errors.

/** The collection the grid edits. */
const COLLECTION = 'RoleMemberships';

/** The roles a membership may name: active, and not public, since a public role takes no members. */
const MEMBER_ROLES = 'IsActive = true and IsPublic = false';

// Six, more than spec 0031 §6.4's four: a user's roles are read together.
/** The fewest body rows the frame shows. */
const MIN_ROWS = 6;

/** The most body rows the frame shows before the grid scrolls inside. */
const MAX_ROWS = 12;

/** The longest wait a timer takes; a boundary further out is waited for in steps. */
const LONGEST_WAIT = 86_400_000;

/** The window editor's pane: wide enough for Ends' durations on one line, in English and in Arabic, with no scrolling. */
const POPUP: TmGridEditorPopup = { minWidth: 440 };

/** The editing entry point's editable columns, once loaded. */
type TmEditableColumnFor = typeof import('@tellma/core/entity-editing').tmEditableGridColumnFor;

/** The editing entry point's editable columns, loaded once for every memberships grid. */
let editableColumns: Promise<TmEditableColumnFor> | null = null;

/**
 * Loads the editing entry point's editable columns once; a failed load is
 * forgotten, so the next mode change loads it again.
 *
 * @returns The column function.
 */
function loadEditableColumns(): Promise<TmEditableColumnFor> {
  editableColumns ??= import('@tellma/core/entity-editing').then(
    ({ tmEditableGridColumnFor }) => tmEditableGridColumnFor,
    (error: unknown) => {
      editableColumns = null;
      throw error;
    },
  );
  return editableColumns;
}

/** A Role or Notes column as the grid binds it. */
interface TmMembershipColumn {
  /** The plan's column. */
  readonly plan: TmColumnPlan;
  /** The inputs it binds. */
  readonly config: Partial<TmGridColumnConfig>;
  /** The row's member the cell holds. */
  readonly key: string | undefined;
  /** Whether a typed value renders the cell in view mode: the role's link. */
  readonly typed: boolean;
}

/** The membership members the grid reads, as the wire names them. */
interface TmMembershipRow {
  /** The membership's id; negative while it is new. */
  readonly id?: TmId;
  /** The role's id. */
  readonly roleId?: number | null;
  /** The window's start. */
  readonly startsAt?: string | null;
  /** The window's end. */
  readonly endsAt?: string | null;
  /** The notes. */
  readonly notes?: string | null;
}

/**
 * Reads a bound of a row as the wire holds it.
 *
 * @param value - The member's value.
 * @returns The instant text, or `null`.
 */
function bound(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * A row's start, as the wire holds it; none on the placeholder row.
 *
 * @param row - The row, or `undefined` on the placeholder row.
 * @returns The start, or `null`.
 */
function startOf(row: unknown): string | null {
  return row !== null && typeof row === 'object' ? bound((row as TmJsonObject)['startsAt']) : null;
}

/**
 * A user's role memberships, as the user page's Roles tab shows them: an
 * editable grid of Role, Period and Notes. It renders in a details layout,
 * inside a `tm-details-tab` over `RoleMemberships`, which holds its errors.
 *
 * @example
 * ```html
 * <tm-details-tab id="roles" collection="RoleMemberships">
 *   <ng-template tmDetailsTabContent><tm-user-memberships /></ng-template>
 * </tm-details-tab>
 * ```
 */
@Component({
  selector: 'tm-user-memberships',
  imports: [TmButton, TmGrid, TmGridColumn, TmGridDisplayDef, TmGridEditorDef, TmMembershipWindowEditor, TmValue],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'tm-user-memberships',
    '[class.tm-user-memberships--sm]': "size() === 'sm'",
    '[class.tm-user-memberships--lg]': "size() === 'lg'",
    '[style.--tm-user-memberships-rows]': 'rows()',
    'data-tm-collection': COLLECTION,
  },
  styles: `
    :host {
      display: block;
      min-inline-size: 0;
    }

    /* The grid's own row heights, by the size the grid draws at. */
    :host(.tm-user-memberships--sm) {
      --grid-row-height: var(--grid-row-height-sm);
    }

    :host(.tm-user-memberships--lg) {
      --grid-row-height: var(--grid-row-height-lg);
    }

    /* The frame: the header, the rows shown, the scroller's border and the status band, in every mode. */
    .tm-user-memberships__frame {
      position: relative;
      box-sizing: border-box;
      block-size: calc(var(--grid-row-height) * (var(--tm-user-memberships-rows) + 1) + 2 * var(--border-width) + var(--grid-status-height));
    }

    .tm-user-memberships__grid {
      display: block;
      block-size: 100%;
    }

    /* An ended membership's Period, muted with the secondary ink, which still meets AA contrast. */
    .tm-user-memberships__expired {
      color: var(--text-secondary);
    }

    /* The hint under the grid, with the room the fields have from the card's edges. */
    .tm-user-memberships__hint {
      margin: 0;
      padding: var(--space-3) var(--space-8);
      color: var(--text-secondary);
      font-size: var(--text-sm);
    }

    @container (width < 576px) {
      .tm-user-memberships__hint {
        padding: var(--space-2) var(--card-body-padding);
      }
    }

    /* The edit side's failed load, over the grid's status band: the message in the error colour, then Try again. */
    .tm-user-memberships__failed {
      position: absolute;
      inset-inline: var(--border-width);
      inset-block-end: var(--border-width);
      box-sizing: border-box;
      display: flex;
      align-items: center;
      gap: var(--space-2);
      block-size: var(--grid-status-height);
      margin: 0;
      padding-inline: var(--space-3);
      background: var(--surface-card);
      color: var(--error);
      font-size: var(--text-sm);
    }
  `,
  template: `
    <!-- The frame keeps its height in every mode -->
    <div class="tm-user-memberships__frame">
      <tm-grid
        class="tm-user-memberships__grid"
        [gridId]="gridId"
        [contentKey]="contentKey()"
        [field]="field()"
        [data]="field() === undefined ? none : undefined"
        [rowId]="rowId"
        [readonly]="!editable()"
        [newRow]="adds() ? newRow : undefined"
        [size]="size()"
      >
        <!-- Role: the picker offers active roles that are not public; a link in view mode -->
        @if (role(); as column) {
          <tm-grid-column
            [key]="column.key"
            [type]="column.config.type ?? 'text'"
            [header]="column.plan.label()"
            [value]="column.config.value"
            [format]="column.config.format"
            [formatParts]="column.config.formatParts"
            [parse]="column.config.parse"
            [readonly]="column.config.readonly ?? true"
            [width]="220"
            [search]="column.config.search"
            [itemId]="column.config.itemId"
            [itemLabel]="column.config.itemLabel"
            [itemDescription]="column.config.itemDescription"
            [itemLabelParts]="column.config.itemLabelParts"
            [advancedSearch]="column.config.advancedSearch"
            [create]="column.config.create"
            [edit]="column.config.edit"
            [resolvePastedLabels]="column.config.resolvePastedLabels"
          >
            @if (column.typed && !editable()) {
              <tm-value *tmGridDisplay="let value" surface="grid" [property]="column.plan.resolution!" [value]="related(value)" />
            }
          </tm-grid-column>
        }

        <!-- Period: the window's words; its pane edits both bounds -->
        <tm-grid-column key="endsAt" [header]="periodHeader()" [format]="period()" [parse]="parsePeriod" [readonly]="false" [width]="280" [editorPopup]="popup">
          <span *tmGridDisplay="let value; row as row" [class.tm-user-memberships__expired]="expired(value, row)">{{ period()(value, row) }}</span>
          <tm-membership-window-editor
            *tmGridEditor="let value; row as row; readonly as readonly"
            [startsAt]="startOf(row)"
            [endsAt]="endOf(value)"
            [readonly]="readonly"
            [write]="writerOf(row)"
          />
        </tm-grid-column>

        <!-- Notes -->
        @if (notes(); as column) {
          <tm-grid-column
            [key]="column.key"
            [type]="column.config.type ?? 'text'"
            [header]="column.plan.label()"
            [value]="column.config.value"
            [format]="column.config.format"
            [parse]="column.config.parse"
            [readonly]="column.config.readonly ?? true"
            [width]="320"
          />
        }
      </tm-grid>

      @if (failed()) {
        <!-- The edit side failed to load in edit mode: say so, and offer the load again -->
        <p class="tm-user-memberships__failed">
          <span role="alert">{{ failedText() }}</span>
          <button tmButton type="button" variant="ghost" size="sm" (click)="retry()">{{ retryText() }}</button>
        </p>
      }
    </div>

    <!-- Why the public roles are not offered -->
    <p class="tm-user-memberships__hint">{{ roleHint() }}</p>
  `,
})
export class TmUserMemberships {
  readonly #details = injectTmDetails<TmJsonObject>();
  readonly #record = inject(ɵTM_DETAILS_RECORD);
  readonly #injector = inject(Injector);
  readonly #entities = inject(TmEntities);
  readonly #names = inject(TmDisplayNames);
  readonly #l10n = inject(TmLocalization);
  readonly #now = inject(TM_NOW);
  readonly #tab = inject(TmDetailsTab, { optional: true });

  /** The grid. */
  protected readonly grid: Signal<TmGrid<TmJsonObject> | undefined> = viewChild<TmGrid<TmJsonObject>>(TmGrid);

  /** The rows of a record whose read left the collection out. */
  protected readonly none: readonly TmJsonObject[] = [];

  /** The window editor's pane. */
  protected readonly popup = POPUP;

  /** The size the grid draws at: the app's control size, `lg` on a narrow screen. */
  protected readonly size = ɵtmControlSize(signal(undefined));

  /** The grid's id: its scroll and widths are kept for every user's memberships. */
  protected readonly gridId = `details:core.User:${COLLECTION}`;

  /** The grid's content key: the user's id, so each user keeps their own scroll. */
  protected readonly contentKey = computed(() => this.#details.id() ?? 'new');

  /** The collection. */
  readonly #child = this.#details.descriptor.child(COLLECTION)!;

  /** The membership entity. */
  readonly #descriptor = this.#entities.get(this.#child.entity);

  /** Whether the grid edits: in edit and create mode. */
  protected readonly editable = computed(() => this.#details.mode() !== 'view');

  /** The editing entry point's editable columns, once loaded. */
  readonly #editableColumnFor = signal<TmEditableColumnFor | null>(null);

  /** Whether the last load of the edit columns failed. */
  readonly #loadFailed = signal(false);

  /** Whether the placeholder row adds memberships: once the grid edits and its edit columns have loaded. */
  protected readonly adds = computed(() => this.editable() && this.#editableColumnFor() !== null);

  /** Whether the grid should edit but its edit columns failed to load. */
  protected readonly failed = computed(() => this.editable() && this.#loadFailed() && this.#editableColumnFor() === null);

  /** The failed load's message, the details page's. */
  protected readonly failedText = computed(() => this.#l10n.ɵtext('tm.details.listEditorFailed')());

  /** The failed load's retry label, the details page's. */
  protected readonly retryText = computed(() => this.#l10n.ɵtext('tm.details.retry')());

  /** The hint under the grid. */
  protected readonly roleHint = computed(() => this.#l10n.ɵtext('tm.admin.users.roleHint')());

  /** The Period column's header. */
  protected readonly periodHeader = computed(() => this.#l10n.ɵtext('tm.admin.memberships.period')());

  /** The body rows the frame shows, set when the record lands. */
  protected readonly rows = signal(MIN_ROWS);

  /** The collection's form field; `undefined` while the working copy lacks the collection. */
  protected readonly field = computed<FieldTree<TmJsonObject[]> | undefined>(() => {
    const rows = this.#details.model()[this.#child.json];
    const form = this.#details.form as unknown as Readonly<Record<string, FieldTree<TmJsonObject[]> | undefined>>;
    return Array.isArray(rows) ? form[this.#child.json] : undefined;
  });

  /** The memberships in the working copy. */
  readonly #memberships = computed<readonly TmMembershipRow[]>(() => {
    const rows = this.#details.model()[this.#child.json];
    return Array.isArray(rows) ? (rows as readonly TmMembershipRow[]) : [];
  });

  /** The select plan of Role, picked from the member roles, and Notes. */
  readonly #plan = computed(() =>
    tmSelectPlan(this.#descriptor, [{ path: 'Role', filter: MEMBER_ROLES }, 'Notes'] satisfies readonly TmColumnInput<string>[], [], { injector: this.#injector }),
  );

  /** The Role and Notes columns, made again on a language switch and once the edit columns load. */
  readonly #columns = computed<readonly TmMembershipColumn[]>(() => {
    const editableColumnFor = this.#editableColumnFor();
    return this.#plan().columns.map((plan) => {
      const config = editableColumnFor !== null ? editableColumnFor(plan, { injector: this.#injector }) : ɵtmGridColumnFor(plan, { rows: 'model', injector: this.#injector }, true);
      const end = plan.resolution?.end;
      const foreignKey = end?.kind === 'navigation' ? end.navigation.foreignKey : undefined;
      return {
        plan,
        config,
        key: config.key ?? (foreignKey === undefined ? undefined : this.#descriptor.property(foreignKey)?.json),
        typed: end?.kind === 'navigation',
      };
    });
  });

  /** The Role column. */
  protected readonly role = computed(() => this.#columns()[0]);

  /** The Notes column. */
  protected readonly notes = computed(() => this.#columns()[1]);

  /** Bumped at each boundary among the rows, when some window changes standing. */
  readonly #boundary = signal(0);

  /** How a window's words are written, in the active language, the display zone and the calendar. */
  readonly #words: Signal<TmMembershipWindowWords> = ɵinjectTmMembershipWindowWords();

  /**
   * The Period's words of a row, as the cell shows, copies and finds them;
   * made anew at each boundary and switch, so every cell draws again. Each
   * call reads the clock as it writes the words: a window committed after
   * the function was made starts at the commit's minute, which a clock read
   * earlier could still be before, and the window would then read as
   * scheduled until its end.
   */
  protected readonly period = computed(() => {
    this.#boundary();
    const words = this.#words();
    return (value: unknown, row: unknown): string => {
      const now = this.#now();
      return tmMembershipWindowText(tmMembershipWindowAt({ startsAt: startOf(row), endsAt: bound(value) }, now), now, words);
    };
  });

  /** What the grid displays, for the page context: its columns and its rows. */
  readonly #visible: Signal<TmVisibleData> = computed(() => {
    const role = this.role();
    const notes = this.notes();
    const period = this.period();
    const rows = this.#memberships();
    return {
      columns: [
        { path: 'Role', label: role?.plan.label() ?? 'Role' },
        { path: 'Period', label: this.periodHeader() },
        { path: 'Notes', label: notes?.plan.label() ?? 'Notes' },
      ],
      rows: rows.map((row) => {
        const id = row.id ?? null;
        const roleId = row.roleId ?? null;
        const name = roleId === null ? null : this.#roleName(roleId);
        return {
          // A new membership's negative id is no record's.
          id: id === null || (typeof id === 'number' && id < 0) ? null : id,
          cells: {
            Role: name,
            'Role.Id': roleId,
            Period: period(row.endsAt ?? null, row as TmJsonObject),
            StartsAt: row.startsAt ?? null,
            EndsAt: row.endsAt ?? null,
            Notes: row.notes ?? null,
          },
        };
      }),
      total: rows.length,
      truncated: false,
    };
  });

  /** The window writers, one per row, so a row's editor keeps the same one. */
  readonly #writers = new WeakMap<object, (window: TmMembershipWindowValue) => void>();

  /** The start the placeholder row's editor committed, which the new row takes; `undefined` once taken. */
  #staged: string | null | undefined = undefined;

  /** Loads the edit columns, sets the frame's height, re-renders the Period at its boundaries and registers the collection. */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);

    // --- The edit columns load once the record may be edited; a failed load tries again at the next mode change ---
    effect(() => {
      const mayEdit = this.editable() || this.#details.can.edit();
      if (mayEdit && this.#editableColumnFor() === null) {
        untracked(() => this.#loadEdit());
      }
    });

    // --- The height: the rows and the placeholder row, at least 4, at most 12; fixed across modes and while typing ---
    effect(() => {
      this.#details.entity();
      const count = untracked(this.#memberships).length + 1;
      this.rows.set(Math.min(MAX_ROWS, Math.max(MIN_ROWS, count)));
    });

    // --- The Period re-renders at the next boundary among the rows ---
    effect((onCleanup) => {
      this.#boundary();
      const now = this.#now();
      const next = tmNextWindowBoundary(this.#memberships(), now);
      if (next !== null) {
        const timer = setTimeout(() => this.#boundary.update((count) => count + 1), Math.min(LONGEST_WAIT, next - now + 1));
        onCleanup(() => clearTimeout(timer));
      }
    });

    // --- Where the collection renders, which a failed save's summary opens; the tab around it reveals it ---
    const destroyRef = inject(DestroyRef);
    this.#record.registerPlace(
      { name: () => COLLECTION, scope: this.#tab?.scope ?? null, element: inject<ElementRef<HTMLElement>>(ElementRef).nativeElement, grid: true },
      destroyRef,
    );

    // --- The collection registers once the grid's rows have rendered ---
    const ready = signal(false);
    afterNextRender(() => {
      ready.set(true);
      this.#details.registerCollection(COLLECTION, { ready: ready.asReadonly(), visible: this.#visible, ...ɵtmGridCells(this.grid), reveal: (rowId, options) => this.#reveal(rowId, options) }, destroyRef);
    });
  }

  /** A row's id. */
  protected readonly rowId = (row: TmJsonObject): TmId => row['id'] as TmId;

  /** A new membership: Permanent, unless the placeholder row's window editor committed a start, with the next new row's id. */
  protected readonly newRow = (): TmJsonObject => {
    const startsAt = this.#staged ?? null;
    this.#staged = undefined;
    return this.#record.ɵnewChildRow(this.#child, { startsAt, endsAt: null });
  };

  /**
   * Pasted Period text: an instant, or empty for no end.
   *
   * @param text - The pasted text.
   * @returns The end, or the parse error.
   */
  protected readonly parsePeriod = (text: string): string | null | TmParseError => {
    const trimmed = text.trim();
    return trimmed === '' ? null : ɵtmReadInstant(trimmed) === null ? TM_PARSE_ERROR : trimmed;
  };

  /**
   * Whether a row's window has ended, so its Period shows muted.
   *
   * @param value - The end.
   * @param row - The row.
   * @returns Whether it has ended.
   */
  protected expired(value: unknown, row: unknown): boolean {
    this.#boundary();
    return tmMembershipWindowAt({ startsAt: startOf(row), endsAt: bound(value) }, this.#now()).kind === 'expired';
  }

  /**
   * A row's start, for its window editor; none on the placeholder row.
   *
   * @param row - The row, or `undefined` on the placeholder row.
   * @returns The start.
   */
  protected startOf(row: unknown): string | null {
    return startOf(row);
  }

  /**
   * A cell's end, for its window editor.
   *
   * @param value - The cell's value.
   * @returns The end.
   */
  protected endOf(value: unknown): string | null {
    return bound(value);
  }

  /**
   * The function a row's window editor writes both bounds through: one
   * transaction of two cell edits, one undo step, on a stored row; on the
   * placeholder row, the start waits for the row the grid's commit of the
   * end creates.
   *
   * @param row - The row, or `undefined` on the placeholder row.
   * @returns The writer.
   */
  protected writerOf(row: unknown): (window: TmMembershipWindowValue) => void {
    if (row === undefined || row === null) {
      return this.#stage;
    }
    let writer = this.#writers.get(row);
    if (writer === undefined) {
      const rowId = (row as TmJsonObject)['id'] as TmId;
      writer = (window) => {
        const edits: TmCellEdit[] = [
          { rowId, key: 'startsAt', value: window.startsAt },
          { rowId, key: 'endsAt', value: window.endsAt },
        ];
        untracked(this.grid)?.applyTransaction(edits);
      };
      this.#writers.set(row, writer);
    }
    return writer;
  }

  /** Loads the edit columns again after a failed load: the failed load's Try again. */
  protected retry(): void {
    this.#loadEdit();
  }

  /**
   * The value a role's link renders: the related row the read returned, else the id.
   *
   * @param value - The role's id.
   * @returns The value.
   */
  protected related(value: unknown): unknown {
    const id = typeof value === 'number' || typeof value === 'string' ? (value as TmId) : null;
    return this.#record.related.get('core.Role', id) ?? value;
  }

  /** Keeps the placeholder row's start for the row the commit creates, within the commit's task. */
  readonly #stage = (window: TmMembershipWindowValue): void => {
    this.#staged = window.startsAt;
    // The grid creates the row in the same task; a start that no row took is dropped.
    queueMicrotask(() => (this.#staged = undefined));
  };

  /** Loads the edit columns; a failure shows in edit mode, and a failed prefetch in view mode shows nothing. */
  #loadEdit(): void {
    loadEditableColumns().then(
      (columnFor) => {
        this.#loadFailed.set(false);
        this.#editableColumnFor.set(columnFor);
      },
      () => this.#loadFailed.set(true),
    );
  }

  /**
   * A role's display name: the related row the read returned, else the name read in the background.
   *
   * @param id - The role's id.
   * @returns The name, or the id while it is unknown.
   */
  #roleName(id: number): TmJson {
    const related = this.#record.related.get('core.Role', id);
    return related !== undefined ? this.#names.of('core.Role', related)() : (this.#names.label('core.Role', id)() ?? String(id));
  }

  /**
   * Scrolls a row into view, revealing the tab around the grid, and focuses its cell with `column`.
   *
   * @param rowId - The membership's id.
   * @param options - Whether to flash the row, and the column to focus: `Role`, `RoleId`, `StartsAt`, `EndsAt` or `Notes`.
   * @returns Whether the row was found.
   */
  #reveal(rowId: TmId, options: { readonly flash?: boolean; readonly column?: string } = {}): boolean {
    const grid = untracked(this.grid);
    if (grid === undefined) {
      return false;
    }
    this.#tab?.scope.reveal();
    const folded = options.column?.toLowerCase();
    // The Period cell is keyed by the end, so only an end's error marks it. An error at the start
    // (an overlap, a lockout) has no column of its own and marks the row's first cell, Role, where
    // the grid attributes it; the summary goes where the message shows.
    const key =
      folded === undefined
        ? undefined
        : folded === 'role' || folded === 'roleid' || folded === 'startsat'
          ? 'roleId'
          : folded === 'endsat'
            ? 'endsAt'
            : folded === 'notes'
              ? 'notes'
              : undefined;
    const found = grid.scrollToRow(rowId, { ...(options.flash !== undefined && { flash: options.flash }), ...(key !== undefined && { column: key }) });
    if (found && key !== undefined) {
      afterNextRender(() => grid.focus(), { injector: this.#injector });
    }
    return found;
  }
}
