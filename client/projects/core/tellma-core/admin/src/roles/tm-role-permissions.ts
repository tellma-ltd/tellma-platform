// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  Injector,
  signal,
  type Signal,
  untracked,
  viewChild,
} from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { TmEntities, type TmId, type TmJsonObject, TmLocalization, TmServerText, TmTelemetry, TmUrls, type TmVisibleData } from '@tellma/core';
import { TM_ERROR_DISPLAY, TM_UI_TRANSLATE, tmErrorParams, ɵtmControlSize } from '@tellma/core-ui';
import { TmAlert } from '@tellma/core-ui/alert';
import { TM_PARSE_ERROR, type TmCellEdit, type TmParseError } from '@tellma/core-ui/contracts';
import { TmButton } from '@tellma/core-ui/button';
import { TmGrid, TmGridColumn, TmGridDisplayDef, TmGridEditorDef, type TmGridEditorPopup, TmGridHeaderDef, TmGridRowEndDef } from '@tellma/core-ui/grid';
import { TmIcon } from '@tellma/core-ui/icon';
import { TmTooltip } from '@tellma/core-ui/tooltip';
import { injectTmDetails, TmDetailsTab, ɵTM_DETAILS_RECORD, ɵtmGridCells } from '@tellma/core/details';
import CircleAlert from 'lucide/dist/esm/icons/circle-alert.mjs';
import ShieldCheck from 'lucide/dist/esm/icons/shield-check.mjs';
import Users from 'lucide/dist/esm/icons/users.mjs';

import { ɵTmPermissionChoiceEditor, type TmPermissionChoiceGroup, ɵTmPermissionFilterEditor } from './tm-permission-editors';
import { TM_ADMINISTRATOR_ROLE_ID } from './tm-role-ids';
import { type TmPermissionProblem, tmPermissionProblems, tmProblemText } from './tm-role-problems';
import { TM_PERMISSION_WILDCARD, ɵTmRoleSecurables } from './tm-role-securables';
import { tmRegisterRoleStrings } from './tm-role-strings';

// A role's permissions (spec 0032 §5.3, §5.5): one editable grid over the
// record's `permissions`, read-only in view mode, with spec 0031 §6.4's
// height rule (between 4 and 12 rows, plus the placeholder row, the header
// and the status band, set when the record lands), registered as the
// record's collection once its rows render. Its columns are a narrow status
// column, whose marker and text say why a row grants nothing or what is
// wrong with it, drawn only while some row does; Resource, a grouped picker
// of labels alone, whose change clears an action the new resource lacks in
// the same undo step; Action, the resource's actions, a sensitive pair
// marked; Filter, mono and left to right in the
// cell, edited in a popup pane that checks it as a role save would, or
// "All records" on a pair that takes no filter; and Notes; then a row-end
// link to the access page on a pair without wildcards. A banner over the
// grid counts the stored permissions that grant nothing; a row leaves it
// once its resource, action or filter changes. A failed save's summary
// item on a filter opens the cell's pane. A filter written in an older
// version of the expression language offers Review and confirm to a user who
// may save the role: it opens the same pane, whose Confirm the server
// decides, in either mode, and unsaved edits stay.

/** The collection the grid edits. */
const COLLECTION = 'Permissions';

/** The fewest body rows the frame shows. */
const MIN_ROWS = 4;

/** The most body rows the frame shows before the grid scrolls inside. */
const MAX_ROWS = 12;

/** The Filter column's pane. */
const FILTER_POPUP: TmGridEditorPopup = { minWidth: 480 };

/** The reads whose problems the telemetry has counted, so each read counts once. */
const REPORTED_READS = new WeakSet<object>();

/** The status column's width, in px: its marker alone. */
const STATUS_WIDTH = 28;

/** The permission members the grid reads, as the wire names them. */
interface TmPermissionRow {
  /** The permission's id; negative while it is new. */
  readonly id?: TmId;
  /** The resource, or the wildcard. */
  readonly resource?: string | null;
  /** The action, or the wildcard. */
  readonly action?: string | null;
  /** The filter. */
  readonly filter?: string | null;
  /** The notes. */
  readonly notes?: string | null;
}

/** The members of a role the grid reads. */
interface TmRoleFacts {
  /** Whether the role applies to every active user. */
  readonly isPublic?: boolean | null;
}

/** A save's refusal of an unchanged filter written in an older version of the expression language. */
const VERSION_UNSUPPORTED = 'Permissions.FilterVersionUnsupported';

/** Where a server error's member puts the user: the cell of its column, by the member's name folded. */
const ERROR_COLUMNS: Readonly<Record<string, string>> = {
  resource: 'resource',
  action: 'action',
  filter: 'filter',
  filterqueryexversion: 'filter',
  notes: 'notes',
};

/**
 * A text, or `null` for an empty one.
 *
 * @param value - The value.
 * @returns The text.
 */
function textOf(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * Pasted or typed text for a nullable text member: empty, or only spaces, is none.
 *
 * @param text - The text.
 * @returns The value.
 */
function nullable(text: string): string | null {
  return text.trim() === '' ? null : text;
}

/**
 * Whether a row's id is a stored permission's: new rows take negative ids.
 *
 * @param id - The id.
 * @returns Whether it is stored.
 */
function stored(id: TmId | undefined): id is number {
  return typeof id === 'number' && id > 0;
}

/**
 * A role's permissions, as the role page's Permissions tab shows them: an
 * editable grid of Resource, Action, Filter and Notes, with each row's
 * status and a link to who holds the pair. It renders in a details
 * layout, inside a `tm-details-tab` over `Permissions`, which holds its
 * errors. Internal: the role tabs load it in a chunk of its own.
 */
@Component({
  selector: 'tm-role-permissions',
  imports: [
    RouterLink,
    TmAlert,
    TmButton,
    TmGrid,
    TmGridColumn,
    TmGridDisplayDef,
    TmGridEditorDef,
    TmGridHeaderDef,
    TmGridRowEndDef,
    TmIcon,
    TmTooltip,
    ɵTmPermissionChoiceEditor,
    ɵTmPermissionFilterEditor,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'tm-role-permissions',
    '[class.tm-role-permissions--sm]': "size() === 'sm'",
    '[class.tm-role-permissions--lg]': "size() === 'lg'",
    '[style.--tm-role-permissions-rows]': 'rows()',
  },
  styles: `
    :host {
      display: grid;
      gap: var(--space-3);
      min-inline-size: 0;
    }

    /* The grid's own row heights, by the size the grid draws at. */
    :host(.tm-role-permissions--sm) {
      --grid-row-height: var(--grid-row-height-sm);
    }

    :host(.tm-role-permissions--lg) {
      --grid-row-height: var(--grid-row-height-lg);
    }

    /* The frame: the header, the rows shown, the scroller's border and the status band, in every mode. */
    .tm-role-permissions__frame {
      box-sizing: border-box;
      /* A grid item of the host's column, so its width is the column's, and the grid scrolls its columns inside it
         rather than widening the tab past a narrow screen's edge. */
      min-inline-size: 0;
      block-size: calc(var(--grid-row-height) * (var(--tm-role-permissions-rows) + 1) + 2 * var(--border-width) + var(--grid-status-height));
    }

    .tm-role-permissions__grid {
      display: block;
      block-size: 100%;
    }

    /* Text only a screen reader reads. */
    .tm-role-permissions__hidden {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    /* The status marker, centred in its narrow cell. */
    .tm-role-permissions__marker {
      display: flex;
      justify-content: center;
      color: var(--warning);
    }

    .tm-role-permissions__marker--error {
      color: var(--error);
    }

    /* An action's label, then the sensitive glyph; a filter to review, then its button, which the text gives way to. */
    .tm-role-permissions__action {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
      min-inline-size: 0;
    }

    .tm-role-permissions__sensitive,
    .tm-role-permissions__review {
      flex: none;
    }

    .tm-role-permissions__sensitive {
      color: var(--text-secondary);
    }

    /* A filter: code, left to right in any page, cut short in the cell. */
    .tm-role-permissions__filter {
      display: block;
      overflow: hidden;
      font-family: var(--font-mono);
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .tm-role-permissions__all {
      color: var(--text-muted);
    }

    /* The row-end link: a square icon target the size of a header action, which fits the row-end column in every language. */
    .tm-role-permissions__who {
      --icon-size: var(--icon-size-md);

      inline-size: var(--grid-header-action-size);
      block-size: var(--grid-header-action-size);
      padding: 0;
      color: var(--text-secondary);
    }
  `,
  template: `
    @if (driftCount() > 0) {
      <!-- The stored permissions that grant nothing -->
      <tm-alert kind="warning"><span class="tm-role-permissions__drift">{{ driftText() }}</span></tm-alert>
    }

    <!-- The frame keeps its height in every mode -->
    <div class="tm-role-permissions__frame">
      <tm-grid
        class="tm-role-permissions__grid"
        [gridId]="gridId"
        [contentKey]="contentKey()"
        [field]="field()"
        [data]="field() === undefined ? none : undefined"
        [rowId]="rowId"
        [readonly]="!editable()"
        [newRow]="editable() ? newRow : undefined"
        [rowDeletable]="deletable()"
        [dependentEdits]="dependentEdits"
        [size]="size()"
      >
        <!-- Status: why a row grants nothing, or what is wrong with it, as a marker with its text; while no row has
             either, the column is not drawn -->
        @if (marked()) {
          <tm-grid-column [header]="statusHeader()" [value]="status()" [readonly]="true" [width]="statusWidth" [minWidth]="statusWidth">
            <span *tmGridHeader="let header" class="tm-role-permissions__hidden">{{ header }}</span>
            <ng-container *tmGridDisplay="let value; row as row">
              @let reason = filterText(value);
              @if (reason) {
                <span class="tm-role-permissions__marker" [class.tm-role-permissions__marker--error]="hasLocalError(row)" [tmTooltip]="reason">
                  <tm-icon [svg]="markerIcon" [label]="reason" />
                </span>
              }
            </ng-container>
          </tm-grid-column>
        }

        <!-- Resource: the securables by feature, "All resources" first -->
        <tm-grid-column key="resource" [header]="resourceHeader()" [format]="resourceText()" [parse]="parseResource()" [readonly]="locked()" [width]="220">
          <tm-permission-choice-editor
            *tmGridEditor="let value; row as row; readonly as readonly; commit as commit"
            [label]="resourceHeader()"
            [groups]="resourceGroups()"
            [readonly]="readonly"
            [done]="commit"
          />
        </tm-grid-column>

        <!-- Action: the resource's actions, a sensitive pair marked -->
        <tm-grid-column key="action" [header]="actionHeader()" [format]="actionText()" [parse]="parseAction()" [readonly]="locked()" [width]="200">
          <span *tmGridDisplay="let value; row as row" class="tm-role-permissions__action">
            <span>{{ actionText()(value, row) }}</span>
            @if (sensitive(row)) {
              <tm-icon class="tm-role-permissions__sensitive" [svg]="sensitiveIcon" [label]="sensitiveText()" [tmTooltip]="sensitiveText()" />
            }
          </span>
          <tm-permission-choice-editor
            *tmGridEditor="let value; row as row; readonly as readonly; commit as commit"
            [label]="actionHeader()"
            [groups]="actionGroups(row)"
            [readonly]="readonly"
            [done]="commit"
          />
        </tm-grid-column>

        <!-- Filter: code in the cell, edited in a pane below it; "All records" on a pair that takes none -->
        <tm-grid-column key="filter" [header]="filterHeader()" [format]="filterText" [parse]="parseText" [readonly]="filterLocked()" [width]="280" [editorPopup]="filterPopup">
          <ng-container *tmGridDisplay="let value; row as row">
            @if (reviewOf(row)) {
              <!-- Written in an older version of the expression language: the button opens the pane, as Enter or F2 on the cell does -->
              <span class="tm-role-permissions__action">
                <span class="tm-role-permissions__filter" dir="ltr">{{ value }}</span>
                <button tmButton type="button" size="sm" class="tm-role-permissions__review" (click)="openFilter($any(row).id)">{{ reviewText() }}</button>
              </span>
            } @else if (value) {
              <span class="tm-role-permissions__filter" dir="ltr">{{ value }}</span>
            } @else if (rootOf(row) === null) {
              <span class="tm-role-permissions__all" [attr.aria-description]="allRecordsDescription()">{{ allRecords() }}</span>
            }
          </ng-container>
          <tm-permission-filter-editor
            *tmGridEditor="let value; row as row; readonly as readonly; commit as commit"
            [label]="filterHeader()"
            [root]="rootOf(row)"
            [readonly]="readonly"
            [review]="reviewOf(row)"
            [done]="commit"
          />
        </tm-grid-column>

        <!-- Notes -->
        <tm-grid-column key="notes" [header]="notesHeader()" [parse]="parseText" [readonly]="locked()" [width]="240" />

        <!-- Who holds the pair, on the access page: an icon link whose name and tooltip carry the words -->
        <ng-template tmGridRowEnd let-row>
          @if (pairOf(row); as pair) {
            @let who = whoHasLabel(pair);
            <a tmButton variant="ghost" class="tm-role-permissions__who" [routerLink]="accessPage()" [queryParams]="pair" [attr.aria-label]="who" [tmTooltip]="who">
              <tm-icon [svg]="whoIcon" />
            </a>
          }
        </ng-template>
      </tm-grid>
    </div>
  `,
})
export class TmRolePermissions {
  readonly #details = injectTmDetails<TmJsonObject>();
  readonly #record = inject(ɵTM_DETAILS_RECORD);
  readonly #injector = inject(Injector);
  readonly #entities = inject(TmEntities);
  readonly #l10n = inject(TmLocalization);
  readonly #server = inject(TmServerText);
  readonly #urls = inject(TmUrls);
  readonly #translate = inject(TM_UI_TRANSLATE);
  readonly #display = inject(TM_ERROR_DISPLAY);
  readonly #securables = inject(ɵTmRoleSecurables);
  readonly #tab = inject(TmDetailsTab, { optional: true });

  /** The grid. */
  protected readonly grid: Signal<TmGrid<TmJsonObject> | undefined> = viewChild<TmGrid<TmJsonObject>>(TmGrid);

  /** The rows of a record whose read left the collection out. */
  protected readonly none: readonly TmJsonObject[] = [];

  /** The Filter column's pane. */
  protected readonly filterPopup = FILTER_POPUP;

  /** The status column's width. */
  protected readonly statusWidth = STATUS_WIDTH;

  /** The status marker. */
  protected readonly markerIcon = CircleAlert;

  /** The sensitive glyph. */
  protected readonly sensitiveIcon = ShieldCheck;

  /** The row-end link's glyph. */
  protected readonly whoIcon = Users;

  /** The size the grid draws at: the app's control size, `lg` on a narrow screen. */
  protected readonly size = ɵtmControlSize(signal(undefined));

  /** The grid's id: its scroll and widths are kept for every role's permissions. */
  protected readonly gridId = `details:core.Role:${COLLECTION}`;

  /** The grid's content key: the role's id, so each role keeps its own scroll. */
  protected readonly contentKey = computed(() => this.#details.id() ?? 'new');

  /** The collection. */
  readonly #child = this.#details.descriptor.child(COLLECTION)!;

  /** The permission entity. */
  readonly #descriptor = this.#entities.get(this.#child.entity);

  /** Whether the grid edits: in edit and create mode. */
  protected readonly editable = computed(() => this.#details.mode() !== 'view');

  /** The body rows the frame shows, set when the record lands. */
  protected readonly rows = signal(MIN_ROWS);

  /** The collection's form field; `undefined` while the working copy lacks the collection. */
  protected readonly field = computed<FieldTree<TmJsonObject[]> | undefined>(() => {
    const rows = this.#details.model()[this.#child.json];
    const form = this.#details.form as unknown as Readonly<Record<string, FieldTree<TmJsonObject[]> | undefined>>;
    return Array.isArray(rows) ? form[this.#child.json] : undefined;
  });

  /** The permissions in the working copy. */
  readonly #permissions = computed<readonly TmPermissionRow[]>(() => {
    const rows = this.#details.model()[this.#child.json];
    return Array.isArray(rows) ? (rows as readonly TmPermissionRow[]) : [];
  });

  /** The stored permissions, by id, as the record was read. */
  readonly #stored = computed(() => {
    const rows = (this.#details.entity() as TmJsonObject | undefined)?.[this.#child.json];
    return new Map((Array.isArray(rows) ? (rows as readonly TmPermissionRow[]) : []).filter((row) => stored(row.id)).map((row) => [row.id as number, row]));
  });

  // ---- the headers ----

  /** The status column's name, which only a screen reader reads. */
  protected readonly statusHeader = this.#l10n.ɵtext('tm.admin.roles.status');

  /** The Resource column's header. */
  protected readonly resourceHeader = this.#label('Resource');

  /** The Action column's header. */
  protected readonly actionHeader = this.#label('Action');

  /** The Filter column's header. */
  protected readonly filterHeader = this.#label('Filter');

  /** The Notes column's header. */
  protected readonly notesHeader = this.#label('Notes');

  // ---- the words ----

  /** The sensitive glyph's text. */
  protected readonly sensitiveText = this.#l10n.ɵtext('tm.admin.roles.sensitive');

  /** A pair that takes no filter, in the Filter cell. */
  protected readonly allRecords = this.#l10n.ɵtext('tm.admin.roles.allRecords');

  /** Why a pair takes no filter, which describes the cell. */
  protected readonly allRecordsDescription = this.#l10n.ɵtext('tm.admin.roles.allRecordsDescription');

  /** The label of the button that opens a filter to review. */
  protected readonly reviewText = this.#l10n.ɵtext('tm.admin.roles.review');

  /** The access page's path. */
  protected readonly accessPage = computed(() => this.#urls.page('access'));

  // ---- the locks ----

  /** Whether the role is public, by the working copy, so "All resources" follows the switch. */
  readonly #public = computed(() => (this.#details.model() as TmRoleFacts).isPublic === true);

  /**
   * Whether a row is locked: the Administrator role's stored grant of
   * everything, which no one may change or delete.
   */
  // Spec 0014 §3.5 keeps the Administrator role's grant of everything.
  protected readonly locked = computed(() => {
    const administrator = this.#details.id() === TM_ADMINISTRATOR_ROLE_ID;
    return (row: TmJsonObject): boolean => {
      const permission = row as TmPermissionRow;
      return administrator && stored(permission.id) && permission.resource === TM_PERMISSION_WILDCARD && permission.action === TM_PERMISSION_WILDCARD;
    };
  });

  /** Whether a row may be deleted: any but a locked one. */
  protected readonly deletable = computed(() => {
    const locked = this.locked();
    return (row: TmJsonObject): boolean => !locked(row);
  });

  /** Whether a row's Filter cell is read-only: a locked row, or a pair that takes no filter and holds none. */
  protected readonly filterLocked = computed(() => {
    const locked = this.locked();
    return (row: TmJsonObject): boolean => locked(row) || (this.rootOf(row) === null && textOf(row['filter']) === null);
  });

  // ---- the cells ----

  /** A Resource cell's text: the securable's label, the wildcard's words, else the raw name. */
  protected readonly resourceText = computed(() => {
    this.#l10n.language();
    return (value: unknown): string => {
      const resource = textOf(value);
      return resource === null ? '' : untracked(() => this.#securables.resourceLabel(resource));
    };
  });

  /** An Action cell's text: the pair's label, the wildcard's words, else the raw name. */
  protected readonly actionText = computed(() => {
    this.#l10n.language();
    return (value: unknown, row: unknown): string => {
      const action = textOf(value);
      const resource = textOf((row as TmPermissionRow | undefined)?.resource) ?? TM_PERMISSION_WILDCARD;
      return action === null ? '' : untracked(() => this.#securables.actionLabel(resource, action));
    };
  });

  /** A Filter or status cell's text, as copy and find read it. */
  protected readonly filterText = (value: unknown): string => textOf(value) ?? '';

  /** Typed or pasted text for Filter and Notes: empty is none. */
  protected readonly parseText = (text: string): string | null => nullable(text);

  /** Pasted Resource text: a resource by its label or its name, the wildcard, or nothing. */
  protected readonly parseResource = computed(() => {
    const choices = this.#securables.groups().flatMap((group) => group.resources);
    return (text: string): string | null | TmParseError => {
      const folded = text.trim().toLowerCase();
      if (folded === '') {
        return null;
      }
      const choice = choices.find((candidate) => candidate.value.toLowerCase() === folded || candidate.label.toLowerCase() === folded);
      return choice === undefined ? TM_PARSE_ERROR : choice.value;
    };
  });

  /** Pasted Action text: an action by its label or its name, the wildcard, or nothing. */
  protected readonly parseAction = computed(() => {
    const choices = this.#securables.actions(null);
    return (text: string): string | null | TmParseError => {
      const folded = text.trim().toLowerCase();
      if (folded === '') {
        return null;
      }
      const choice = choices.find((candidate) => candidate.value.toLowerCase() === folded || candidate.label.toLowerCase() === folded);
      return choice === undefined ? TM_PARSE_ERROR : choice.value;
    };
  });

  /** The Resource picker's groups, labels alone, "All resources" disabled on a public role. */
  // Spec 0014 §3.7: a public role may not grant every resource.
  protected readonly resourceGroups = computed<readonly TmPermissionChoiceGroup[]>(() => {
    const publicRole = this.#public();
    return this.#securables.groups().map((group) => ({
      key: group.feature,
      label: group.label,
      choices: group.resources.map((resource) => ({
        value: resource.value,
        label: resource.label,
        // Labels alone: the list is the cell's width, which a description beside each label would trim both to.
        description: '',
        disabled: publicRole && resource.value === TM_PERMISSION_WILDCARD,
        sensitive: resource.sensitive,
      })),
    }));
  });

  /** The Action picker's groups by resource, made once per resource and language. */
  readonly #actionGroups = computed(() => {
    this.#l10n.language();
    return new Map<string, readonly TmPermissionChoiceGroup[]>();
  });

  // ---- the status ----

  /** The stored problems, by permission id. */
  readonly #problems = computed(() => tmPermissionProblems(this.#details.extras()['problems']));

  /** The rows whose stored problem still holds: their resource, action and filter are as stored. */
  readonly #drifted = computed(() => {
    const problems = this.#problems();
    const stored = this.#stored();
    const drifted = new Map<TmId, TmPermissionProblem>();
    for (const row of this.#permissions()) {
      const problem = row.id === undefined ? undefined : problems.get(row.id as number);
      const before = problem === undefined ? undefined : stored.get(problem.permissionId);
      if (
        problem !== undefined &&
        before !== undefined &&
        // Spec 0014 §3.7: "All resources" grants nothing only while the role is public.
        (problem.code !== 'WildcardResourceOnPublicRole' || this.#public()) &&
        textOf(row.resource) === textOf(before.resource) &&
        textOf(row.action) === textOf(before.action) &&
        textOf(row.filter) === textOf(before.filter)
      ) {
        drifted.set(problem.permissionId, problem);
      }
    }
    return drifted;
  });

  /**
   * The permissions whose filter is to review, written in a version of the
   * expression language the server no longer runs: the stored ones whose
   * text the user has not changed, and those a failed save refused; none for
   * a user who may not save the role. One stays while the user edits its
   * resource or action, since a save still refuses its text; its pane then
   * says what to put back before it can be confirmed.
   */
  readonly #reviews = computed(() => {
    const ids = new Set<TmId | undefined>();
    if (this.#details.can.edit()) {
      const rows = this.#permissions();
      const stored = this.#stored();
      for (const { id, filter } of rows) {
        if (this.#problems().get(id as number)?.code === 'VersionUnsupported' && textOf(filter) === textOf(stored.get(id as number)?.filter)) {
          ids.add(id);
        }
      }
      for (const { segments, value, error } of this.#record.errors()) {
        const row = rows[segments[1] as number];
        // The refusal holds while the row's text is the one it named.
        if ((error as { readonly code?: string }).code === VERSION_UNSUPPORTED && row?.filter === value) {
          ids.add(row.id);
        }
      }
    }
    return ids;
  });

  /** How many rows grant nothing. */
  protected readonly driftCount = computed(() => this.#drifted().size);

  /** The banner's text. */
  protected readonly driftText = computed(() => this.#l10n.ɵtext('tm.admin.roles.drift', { n: this.driftCount() })());

  /** Each row's errors the grid shows, the first one's message, by row id. */
  readonly #localErrors = computed(() => {
    const tree = this.field();
    const errors = new Map<TmId, string>();
    if (tree === undefined || !this.editable()) {
      return errors;
    }
    const rows = this.#permissions();
    for (let index = 0; index < rows.length; index++) {
      const id = rows[index]!.id;
      const rowField = (tree as unknown as ReadonlyArray<FieldTree<TmJsonObject> | undefined>)[index];
      if (id === undefined || rowField === undefined) {
        continue;
      }
      // The errors the grid's display policy shows, on members the user can fix.
      const shown = rowField()
        .errorSummary()
        .find((error) => {
          const state = error.fieldTree();
          return !state.readonly() && this.#display({ invalid: state.invalid(), touched: state.touched(), dirty: state.dirty(), pending: state.pending() });
        });
      if (shown !== undefined) {
        errors.set(id, shown.message || this.#translate(`errors.${shown.kind}`, tmErrorParams(shown))());
      }
    }
    return errors;
  });

  /** Each row's status text: its first error, else why its stored grant does nothing. */
  readonly #reasons = computed(() => {
    const reasons = new Map<TmId, string>(this.#localErrors());
    for (const [id, problem] of this.#drifted()) {
      if (!reasons.has(id)) {
        reasons.set(id, this.#problemText(problem));
      }
    }
    return reasons;
  });

  /** Whether the status column shows: some row grants nothing or has an error. */
  protected readonly marked = computed(() => this.#reasons().size > 0);

  /** The status column's value of a row: its status text, empty when all is well. */
  protected readonly status = computed(() => {
    const reasons = this.#reasons();
    return (row: TmJsonObject): string => reasons.get(row['id'] as TmId) ?? '';
  });

  /** What the grid displays, for the page context: its columns and its rows. */
  readonly #visible: Signal<TmVisibleData> = computed(() => {
    const reasons = this.#reasons();
    const resourceText = this.resourceText();
    const actionText = this.actionText();
    const rows = this.#permissions();
    return {
      columns: [
        { path: 'Resource', label: this.resourceHeader() },
        { path: 'Action', label: this.actionHeader() },
        { path: 'Filter', label: this.filterHeader() },
        { path: 'Notes', label: this.notesHeader() },
        { path: 'Status', label: this.statusHeader() },
      ],
      rows: rows.map((row) => ({
        // A new permission's negative id is no record's.
        id: stored(row.id) ? row.id : null,
        cells: {
          Resource: resourceText(row.resource),
          'Resource.Name': row.resource ?? null,
          Action: actionText(row.action, row),
          'Action.Name': row.action ?? null,
          Filter: row.filter ?? null,
          Notes: row.notes ?? null,
          Status: reasons.get(row.id as TmId) ?? null,
        },
      })),
      total: rows.length,
      truncated: false,
    };
  });

  /** Sets the frame's height, registers the collection and reports the drift a read found. */
  constructor() {
    tmRegisterRoleStrings(this.#l10n);

    // --- The height: the rows and the placeholder row, at least 4, at most 12; fixed across modes and while typing ---
    effect(() => {
      this.#details.entity();
      const count = untracked(this.#permissions).length + 1;
      this.rows.set(Math.min(MAX_ROWS, Math.max(MIN_ROWS, count)));
    });

    // --- How many of a read's permissions grant nothing: none, one, or more; once per read, so Edit then Cancel or a re-rendered tab counts nothing again ---
    // The mode is tracked and checked before the set, so a read that arrives in edit mode (a restored draft, a conflict's re-read) counts once the page returns to view mode.
    const telemetry = inject(TmTelemetry);
    effect(() => {
      const entity = this.#details.entity();
      const mode = this.#details.mode();
      if (entity === undefined || mode !== 'view' || REPORTED_READS.has(entity)) {
        return;
      }
      REPORTED_READS.add(entity);
      const count = untracked(this.#problems).size;
      untracked(() => telemetry.event('tm.admin.roles.problems', { count: count > 1 ? '2+' : String(count) }));
    });

    // --- The collection registers once the grid's rows have rendered ---
    const destroyRef = inject(DestroyRef);
    const ready = signal(false);
    afterNextRender(() => {
      ready.set(true);
      this.#details.registerCollection(COLLECTION, { ready: ready.asReadonly(), visible: this.#visible, ...ɵtmGridCells(this.grid), reveal: (rowId, options) => this.#reveal(rowId, options) }, destroyRef);
    });
  }

  /** A row's id. */
  protected readonly rowId = (row: TmJsonObject): TmId => row['id'] as TmId;

  /** A new permission: no pair yet, with the next new row's id. */
  protected readonly newRow = (): TmJsonObject => this.#record.ɵnewChildRow(this.#child, { resource: null, action: null, filter: null, notes: null });

  /**
   * The entity a row's filter reads, or `null` when its pair takes no filter.
   *
   * @param row - The row, or `undefined` on the placeholder row.
   * @returns The root.
   */
  protected rootOf(row: unknown): string | null {
    const resource = textOf((row as TmPermissionRow | undefined)?.resource);
    const action = textOf((row as TmPermissionRow | undefined)?.action);
    return resource === null || action === null ? null : this.#securables.filterRoot(resource, action);
  }

  /**
   * The row's permission while its filter is to review.
   *
   * @param row - The row, or `undefined` on the placeholder row.
   * @returns Its id, or `null` when there is nothing to review or the user may not save the role.
   */
  protected reviewOf(row: unknown): number | null {
    const id = (row as TmPermissionRow | undefined)?.id;
    return stored(id) && this.#reviews().has(id) ? id : null;
  }

  /**
   * Opens a row's filter in its pane.
   *
   * @param rowId - The permission's id.
   */
  protected openFilter(rowId: TmId): void {
    this.#reveal(rowId, { column: 'Filter' });
  }

  /**
   * Whether a row's pair needs identity confirmation, its wildcards covering every pair they name.
   *
   * @param row - The row.
   * @returns Whether it does.
   */
  protected sensitive(row: unknown): boolean {
    const resource = textOf((row as TmPermissionRow | undefined)?.resource);
    const action = textOf((row as TmPermissionRow | undefined)?.action);
    return resource !== null && action !== null && this.#securables.sensitive(resource, action);
  }

  /**
   * Whether a row shows an error of its own, rather than a stored problem.
   *
   * @param row - The row.
   * @returns Whether it does.
   */
  protected hasLocalError(row: unknown): boolean {
    const id = (row as TmPermissionRow | undefined)?.id;
    return id !== undefined && this.#localErrors().has(id);
  }

  /**
   * A row's pair for the access page: both named and neither a wildcard.
   *
   * @param row - The row.
   * @returns The pair as the page's query, or `null`.
   */
  protected pairOf(row: unknown): { readonly resource: string; readonly action: string } | null {
    const resource = textOf((row as TmPermissionRow | undefined)?.resource);
    const action = textOf((row as TmPermissionRow | undefined)?.action);
    return resource === null || action === null || resource === TM_PERMISSION_WILDCARD || action === TM_PERMISSION_WILDCARD ? null : { resource, action };
  }

  /**
   * The row-end link's accessible name, naming the pair.
   *
   * @param pair - The pair.
   * @returns The name.
   */
  protected whoHasLabel(pair: { readonly resource: string; readonly action: string }): string {
    const permission = `${this.#securables.resourceLabel(pair.resource)}: ${this.#securables.actionLabel(pair.resource, pair.action)}`;
    return this.#l10n.ɵtext('tm.admin.roles.whoHasThisLabel', { permission })();
  }

  /**
   * The Action picker's groups for a row: its resource's actions, then "All actions".
   *
   * @param row - The row, or `undefined` on the placeholder row.
   * @returns The groups, the same array for the same resource.
   */
  protected actionGroups(row: unknown): readonly TmPermissionChoiceGroup[] {
    const resource = textOf((row as TmPermissionRow | undefined)?.resource);
    const cache = this.#actionGroups();
    const key = resource ?? '';
    let groups = cache.get(key);
    if (groups === undefined) {
      const choices = this.#securables.actions(resource).map((action) => ({ ...action, description: '', disabled: false }));
      groups = [{ key: '', label: '', choices }];
      cache.set(key, groups);
    }
    return groups;
  }

  /**
   * What follows a Resource cell's write, however it was written (a pick, a
   * paste, a fill or a clear): an action the new resource lacks is cleared,
   * in the same undo step.
   *
   * @param edit - The cell's write.
   * @param row - The row before it.
   * @returns The action's clearing, or nothing.
   */
  // Spec 0032 §5.3: changing the resource clears an action it lacks.
  protected readonly dependentEdits = (edit: TmCellEdit, row: TmJsonObject): readonly TmCellEdit[] => {
    const resource = textOf(edit.value);
    const action = textOf(row['action']);
    return edit.key !== 'resource' || action === null || (resource !== null && this.#securables.hasAction(resource, action)) ? [] : [{ rowId: edit.rowId, key: 'action', value: null }];
  };

  /**
   * A property's label signal on the permission entity.
   *
   * @param name - The property, such as `Resource`.
   * @returns Its label, the name until the metadata has one.
   */
  #label(name: string): Signal<string> {
    const label = this.#descriptor.property(name)?.label;
    return computed(() => label?.() ?? name);
  }

  /**
   * Why a stored permission grants nothing, in the active language; an
   * invalid filter's text carries its first diagnostic's message.
   *
   * @param problem - The problem.
   * @returns The text.
   */
  #problemText(problem: TmPermissionProblem): string {
    return tmProblemText(this.#server, problem);
  }

  /**
   * Scrolls a row into view, revealing the tab around the grid, and focuses
   * its cell with `column`; a filter's cell opens its pane, so the user
   * reads the filter's problems where they fix them.
   *
   * @param rowId - The permission's id.
   * @param options - Whether to flash the row, and the column to focus: `Resource`, `Action`, `Filter` or `Notes`.
   * @returns Whether the row was found.
   */
  #reveal(rowId: TmId, options: { readonly flash?: boolean; readonly column?: string } = {}): boolean {
    const grid = untracked(this.grid);
    if (grid === undefined) {
      return false;
    }
    this.#tab?.scope.reveal();
    const folded = options.column?.toLowerCase();
    const key = folded === undefined ? undefined : ERROR_COLUMNS[folded];
    const found = grid.scrollToRow(rowId, { ...(options.flash !== undefined && { flash: options.flash }), ...(key !== undefined && { column: key }) });
    if (found && key !== undefined) {
      afterNextRender(
        () => {
          grid.focus();
          if (key === 'filter') {
            // Opening an editor renders it at once, which a render callback may not: open it once this render ends.
            queueMicrotask(() => grid.editActiveCell());
          }
        },
        { injector: this.#injector },
      );
    }
    return found;
  }
}
