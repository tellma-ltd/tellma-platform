// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Directionality } from '@angular/cdk/bidi';
import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  createEnvironmentInjector,
  DestroyRef,
  effect,
  ElementRef,
  EnvironmentInjector,
  forwardRef,
  inject,
  Injector,
  input,
  signal,
  untracked,
  viewChild,
  viewChildren,
  ViewEncapsulation,
  type Signal,
  type Type,
} from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';
import { Router } from '@angular/router';
import {
  TM_APP_DECLARATIONS,
  TmEntities,
  TmPageActions,
  TmApi,
  TmApiError,
  TmServerText,
  TmTelemetry,
  TmUrls,
  ɵtmRoutedTenant,
  type TmDashboardParameter,
  type TmDashboardWidgetModel,
  type TmDashboardWidgetView,
  type TmJson,
  type TmJsonObject,
  type TmReportArgs,
  type TmTenantUrls,
  type TmWidgetDefinition,
  type TmWidgetReportSummary,
  type TmWidgetTypeDeclaration,
  ɵtmWithStrings,
} from '@tellma/core';
import { TmAttention } from '@tellma/core/attention';
import { injectTmDetails, ɵTM_DETAILS_RECORD, type TmDetailsFieldRef } from '@tellma/core/details';
import { TmButton } from '@tellma/core-ui/button';
import { TmEmptyState } from '@tellma/core-ui/empty-state';
import { TmIcon, TmIconRegistry } from '@tellma/core-ui/icon';
import { TmMenu, TmMenuTrigger, type TmMenuEntry } from '@tellma/core-ui/menu';
import { TmModal } from '@tellma/core-ui/modal';
import { ɵtmSlotName } from '@tellma/core/private';
import GripVertical from 'lucide/dist/esm/icons/grip-vertical.mjs';
import Plus from 'lucide/dist/esm/icons/plus.mjs';

import { ɵtmArrowStep, ɵtmSameLayout, ɵtmStepDown, tmMoveWidget, tmResizeWidget } from './tm-dashboard-arrange';
import { ɵTM_DASHBOARD, ɵtmTileBucket, type TmHeldTile, type ɵTmDashboard } from './tm-dashboard-context';
import { ɵtmDashboardEditorStrings } from './tm-dashboard-editor-strings';
import type { TmGalleryChoice } from './tm-dashboard-gallery';
import { tmDashboardModel } from './tm-dashboard-model';
import type { TmDashboardSettingsData, TmParameterFeeds } from './tm-dashboard-settings';
import type { TmTileState } from './tm-dashboard-grid';
import { TmDashboardTile, type TmTileModel } from './tm-dashboard-tile';
import { ɵtmWidgetSources } from './tm-bind-widget-arguments';
import { tmTileList, type TmTileList } from './tm-list-tiles';
import { tmPackDashboard, type TmPlacement } from './tm-pack-dashboard';
import { ɵtmTileResolver } from './tm-tile-resolver';
import type { TmWidgetDialogData } from './tm-widget-dialog';
import { ɵtmRefusedSource, ɵtmReportSummary } from './tm-widget-report';

// The dashboard editor (spec 0035 §13), a chunk of its own that the
// dashboard page swaps in for the grid in edit and create mode. It edits the
// details host's working copy in place: every operation writes through
// `update()`, so drafts, the dirty flag, the leave guard and Cancel are the
// host's. The canvas always shows the wide layout: from md up as wide as the
// grid's column, below md a fixed 768 px in a region that scrolls sideways.
// Each tile keeps its body, inert, so moving and resizing re-run nothing,
// and gains a grip (pointer drag, arrow keys, Delete), an edit menu (Edit
// widget…, Size ▸, Move ▸, Remove) and a pointer-only resize handle. A drag
// previews from the layout it started from, one frame per new cell, and
// writes once on drop; a key writes each step. Each change is announced.
// The tiles a Save refused are marked invalid, and every path the editor
// shows is registered with the record, so the error summary opens the
// settings dialog, a widget's dialog or a tile's grip. The gallery and the
// two dialogs are chunks of their own, loaded when first opened.

/** A tile on the canvas, in reading order. */
interface TmEditorCell {
  /** The tile's key. */
  readonly key: string;
  /** The row of the working copy's widgets that holds it. */
  readonly index: number;
  /** What the tile shows. */
  readonly tile: TmTileModel;
  /** Where it sits. */
  readonly placement: TmPlacement;
  /** The problem a Save found on it; `null` when it has none. */
  readonly problem: string | null;
}

/** A pointer drag under way: a move of the grip, or a resize of the corner. */
interface TmDrag {
  /** What it does. */
  readonly kind: 'move' | 'resize';
  /** The tile's key. */
  readonly key: string;
  /** The layout when the drag began, which every preview starts from. */
  readonly snapshot: readonly TmDashboardWidgetModel[];
  /** The tiles' keys in reading order when it began, so no tile's element moves while the pointer holds one. */
  readonly order: readonly string[];
  /** The tile's place when it began. */
  readonly placement: TmPlacement;
  /** The type's minimum size. */
  readonly minSize: { readonly w: number; readonly h: number };
  /** The pointer's start, in client pixels. */
  readonly start: { readonly x: number; readonly y: number };
  /** Where the pointer grabbed the tile, in pixels from its inline-start and top edges. */
  readonly grab: { readonly x: number; readonly y: number };
  /** The tile's box when it began, in pixels. */
  readonly size: { readonly w: number; readonly h: number };
  /** The scroll offsets when it began: the page's and the canvas region's. */
  readonly scroll: { readonly top: number; readonly left: number };
  /** The element that holds the pointer. */
  readonly element: HTMLElement;
  /** The pointer's id. */
  readonly pointerId: number;
}

/** The cell a drag snaps to: a move's column and row, or a resize's width and height. */
interface TmSnap {
  /** The column, or the width. */
  readonly a: number;
  /** The row, or the height. */
  readonly b: number;
}

/** The pixels from a canvas edge within which a drag scrolls it. */
const EDGE = 40;

/** The most pixels a drag scrolls in one frame, at the very edge. */
const SCROLL_STEP = 24;

// spec 0035 §13.3
/** The Size menu's widths. */
const WIDTHS: readonly (readonly [string, number])[] = [
  ['quarter', 3],
  ['third', 4],
  ['half', 6],
  ['twoThirds', 8],
  ['fullWidth', 12],
];

/** The grid's twelve columns, which the guides draw. */
const COLUMNS: readonly number[] = Array.from({ length: 12 }, (_, index) => index + 1);

/** The dashboard's members the settings dialog edits. */
const SETTINGS_PATHS: readonly string[] = ['Title1', 'Title2', 'Title3', 'Code', 'RefreshMinutes', 'ParametersJson'];

/** A widget's members its dialog edits. */
const WIDGET_PATHS: readonly string[] = ['Title1', 'Title2', 'Title3', 'Description1', 'Description2', 'Description3', 'RefreshMinutes', 'SettingsJson'];

/** The circle-alert glyph an invalid tile's title shows after it, as a mask. */
const ALERT_MASK =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='10'/%3E%3Cline x1='12' x2='12' y1='8' y2='12'/%3E%3Cline x1='12' x2='12.01' y1='16' y2='16'/%3E%3C/svg%3E\")";

/**
 * A widget's key on the canvas: `w{id}` for a stored row, `n{k}` for a new
 * one, whose negative id the record gave it, so a key holds through every
 * edit and a restored draft.
 *
 * @param row - The widget's row.
 * @param index - Its place among the rows, the key of a row without an id.
 * @returns The key.
 */
function keyOf(row: TmJsonObject, index: number): string {
  const id = row['id'];
  return typeof id === 'number' && id !== 0 ? (id > 0 ? `w${id}` : `n${-id}`) : `n0.${index}`;
}

/**
 * A widget's settings with every binding that names a dashboard parameter
 * moved to its new key, or dropped as removing the parameter leaves them.
 * A report parameter that took it by its own key takes the new key by name;
 * one whose own key the new key is takes it by that key again.
 *
 * @param settings - The settings.
 * @param from - The parameter's key, lower-cased.
 * @param to - Its new key; `null` drops the bindings that name it.
 * @param parameters - The report's parameters.
 * @returns The settings; the same object when nothing changed, `null` when nothing is left.
 */
function rebound(settings: TmJson | null, from: string, to: string | null, parameters: readonly { readonly key: string }[] = []): TmJson | null {
  const object = (settings !== null && typeof settings === 'object' && !Array.isArray(settings) ? settings : {}) as TmJsonObject;
  const raw = object['bindings'];
  const bindings = (raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Readonly<Record<string, TmJsonObject | null>>;
  const lower = to?.toLowerCase();
  const next: Record<string, TmJson> = {};
  for (const [name, binding] of Object.entries(bindings)) {
    const named = binding?.['parameter'];
    if (typeof named !== 'string' || named.toLowerCase() !== from) {
      next[name] = binding;
    } else if (to !== null && name.toLowerCase() !== lower) {
      // One the same key would make anyway goes.
      next[name] = { parameter: to };
    }
  }
  // --- A report parameter fed by its own key, with no source of its own, follows by name ---
  for (const { key } of to === null || lower === from ? [] : parameters) {
    const name = Object.keys(next).find((candidate) => candidate.toLowerCase() === key.toLowerCase()) ?? key;
    const binding: object = Object(next[name]);
    if (key.toLowerCase() === from && !['parameter', 'value', 'unbound'].some((member) => member in binding)) {
      next[name] = { parameter: to };
    }
  }
  if (JSON.stringify(next) === JSON.stringify(bindings)) {
    return settings;
  }
  const rest = Object.fromEntries(Object.entries(object).filter(([name]) => name !== 'bindings'));
  const result: TmJsonObject = Object.keys(next).length === 0 ? rest : { ...rest, bindings: next };
  return Object.keys(result).length === 0 ? null : result;
}

/**
 * A widget row in its new box: the same row when the box did not change, so
 * a Save's errors on a tile that did not move keep showing.
 *
 * @param row - The row.
 * @param box - Its new box; none keeps the row.
 * @returns The row.
 */
function placed(row: TmJsonObject, box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number } | undefined): TmJsonObject {
  return box === undefined || (row['x'] === box.x && row['y'] === box.y && row['w'] === box.w && row['h'] === box.h) ? row : { ...row, x: box.x, y: box.y, w: box.w, h: box.h };
}

/**
 * A working copy's widget rows.
 *
 * @param model - The working copy.
 * @returns Its rows, none before it has any.
 */
function widgetRows(model: TmJsonObject | null | undefined): readonly TmJsonObject[] {
  const rows = model?.['widgets'];
  return Array.isArray(rows) ? (rows as readonly TmJsonObject[]) : [];
}

/**
 * A widget row's settings, parsed.
 *
 * @param row - The row.
 * @returns The settings; `null` when it has none or they do not parse.
 */
function settingsOf(row: TmJsonObject): TmJson | null {
  try {
    return typeof row['settingsJson'] === 'string' ? (JSON.parse(row['settingsJson']) as TmJson) : null;
  } catch {
    return null;
  }
}

/**
 * Whether two tiles show the same, so a tile whose widget only moved keeps
 * its model, and its body neither re-runs nor lays out again.
 *
 * @param a - One tile.
 * @param b - The other.
 * @returns Whether they agree.
 */
function sameTile(a: TmTileModel, b: TmTileModel): boolean {
  const facts = (tile: TmTileModel): string =>
    JSON.stringify([tile.title, tile.description, tile.denied, tile.status, tile.refreshMinutes, tile.size, tile.settings, tile.report]);
  return a.component === b.component && a.list === b.list && facts(a) === facts(b);
}

/**
 * The dashboard editor: the canvas of the working copy's widgets with their
 * grips, menus and resize handles, the gallery and the dialogs. Internal:
 * the dashboard page loads it in edit and create mode, inside the details
 * host.
 */
@Component({
  selector: 'tm-dashboard-editor',
  imports: [TmButton, TmDashboardTile, TmEmptyState, TmIcon, TmMenu, TmMenuTrigger],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The rules reach into each tile's card, whose header makes room for the grip and the menu.
  encapsulation: ViewEncapsulation.None,
  providers: [{ provide: ɵTM_DASHBOARD, useExisting: forwardRef(() => TmDashboardEditor) }],
  host: { class: 'tm-dashboard-editor' },
  template: `
    @if (cells().length === 0) {
      <!-- An empty canvas: the first widget's invitation -->
      <tm-empty-state icon="layout-dashboard" [heading]="text('first')">
        {{ text('firstLine') }}
        <button tmButton tmEmptyStateActions class="tm-dashboard-editor__first" type="button" variant="primary" (click)="addWidget()">
          {{ text('addWidget') }}
        </button>
      </tm-empty-state>
    } @else {
      <!-- The canvas on its band, in the centred column; below md it keeps 768 px and scrolls sideways -->
      <div class="tm-dashboard-band">
        <div #region class="tm-dashboard-column tm-dashboard-editor__region">
          <div
            #canvas
            class="tm-dashboard-grid tm-dashboard-editor__canvas"
            role="region"
            [attr.aria-label]="canvasLabel()"
            [class.tm-dashboard-editor__canvas--dragging]="drag() !== null"
          >
            @if (drag(); as active) {
              <!-- While dragging: the twelve column guides, and the cells where the tile lands -->
              <div class="tm-dashboard-editor__guides" aria-hidden="true">
                @for (column of columns; track column) {
                  <span class="tm-dashboard-editor__guide"></span>
                }
              </div>
              @if (landing(); as land) {
                <div
                  class="tm-dashboard-editor__placeholder tm-dashboard-grid__cell"
                  aria-hidden="true"
                  [style.--tm-col]="land.col"
                  [style.--tm-span]="land.span"
                  [style.--tm-row]="land.row"
                  [style.--tm-rows]="land.rows"
                ></div>
              }
            }
            @for (cell of cells(); track cell.key) {
              <!-- A tile: its inert card, its grip, its menu and its resize handle -->
              @let dragged = drag()?.key === cell.key ? drag() : null;
              @let resized = dragged?.kind === 'resize' ? dragged : null;
              <div
                class="tm-dashboard-editor__cell tm-dashboard-grid__cell"
                [attr.data-tile]="cell.key"
                [attr.data-row]="cell.index"
                [class.tm-dashboard-editor__cell--lifted]="dragged !== null"
                [class.tm-dashboard-editor__cell--resizing]="resized !== null"
                [class.tm-dashboard-editor__cell--invalid]="cell.problem !== null"
                [style.--tm-col]="cell.placement.col"
                [style.--tm-span]="cell.placement.span"
                [style.--tm-row]="cell.placement.row"
                [style.--tm-rows]="cell.placement.rows"
                [style.transform]="dragged?.kind === 'move' ? translate() : null"
                [style.inline-size.px]="resized ? frame().w : null"
                [style.block-size.px]="resized ? frame().h : null"
              >
                <tm-dashboard-tile
                  inert
                  [tile]="cell.tile"
                  [placement]="cell.placement"
                  [parameters]="parameters()"
                  mode="edit"
                  [style.inline-size.px]="resized ? resized.size.w : null"
                  [style.block-size.px]="resized ? resized.size.h : null"
                />
                <button
                  type="button"
                  class="tm-dashboard-editor__grip"
                  [attr.data-grip]="cell.key"
                  [attr.aria-label]="gripLabel(cell)"
                  [attr.aria-describedby]="cell.problem === null ? null : problemId(cell)"
                  (pointerdown)="press($event, cell, 'move')"
                  (keydown)="keydown($event, cell)"
                >
                  <tm-icon name="grip-vertical" />
                </button>
                <button
                  tmButton
                  class="tm-dashboard-editor__options"
                  variant="ghost"
                  size="sm"
                  type="button"
                  [tmMenuTriggerFor]="options"
                  [attr.aria-label]="optionsLabel(cell)"
                >
                  <tm-icon name="ellipsis" />
                </button>
                <tm-menu #options [items]="menuOf(cell)" [aria-label]="optionsLabel(cell)" />
                <!-- The pointer's resize handle; the keyboard resizes with Shift and the arrows, and the menu by Size -->
                <span class="tm-dashboard-editor__resize" aria-hidden="true" (pointerdown)="press($event, cell, 'resize')"></span>
                @if (cell.problem !== null) {
                  <span class="tm-dashboard-editor__problem" [id]="problemId(cell)">{{ cell.problem }}</span>
                }
              </div>
            }
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    .tm-dashboard-editor {
      display: flex;
      flex-direction: column;
      flex: 1 1 auto;
      --tm-dashboard-alert: ${ALERT_MASK};
    }

    /* The region keeps the column's width and scrolls sideways once the canvas outgrows it. */
    .tm-dashboard-editor__region {
      overflow-x: auto;
    }

    /* The canvas always lays out wide: its content box never narrows below 768 px. */
    .tm-dashboard-editor__canvas {
      position: relative;
      min-inline-size: calc(768px + 2 * var(--tm-dashboard-padding-inline));
    }
    .tm-dashboard-editor__canvas--dragging {
      user-select: none;
    }

    /* The column guides: twelve dashed columns over the canvas's content box. */
    .tm-dashboard-editor__guides {
      position: absolute;
      inset: var(--tm-dashboard-padding-block) var(--tm-dashboard-padding-inline);
      display: grid;
      grid-template-columns: repeat(12, minmax(0, 1fr));
      gap: var(--tm-dashboard-gap);
      pointer-events: none;
    }
    .tm-dashboard-editor__guide {
      border: var(--border-width) dashed var(--border-strong);
      border-radius: var(--card-radius);
      opacity: 0.5;
    }

    /* The cells where the dragged tile lands. */
    .tm-dashboard-editor__placeholder {
      box-sizing: border-box;
      border: var(--border-width) dashed var(--border-strong);
      border-radius: var(--card-radius);
    }

    /* A tile's cell: the card under its controls. */
    .tm-dashboard-editor__cell {
      position: relative;
    }
    .tm-dashboard-editor__cell > .tm-dashboard-tile {
      block-size: 100%;
    }

    /* The header makes room for the grip at its start and the menu at its end; the tile's own menu and link give way. */
    .tm-dashboard-editor__cell > .tm-dashboard-tile > .tm-dashboard-tile__section > .tm-card > .tm-card__header > .tm-card__heading-row {
      padding-inline: 22px 26px;
    }
    .tm-dashboard-editor__cell .tm-dashboard-tile__options,
    .tm-dashboard-editor__cell .tm-dashboard-tile__view-all {
      display: none;
    }
    .tm-dashboard-editor__grip {
      position: absolute;
      inset-block-start: 6px;
      inset-inline-start: 4px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      inline-size: 24px;
      block-size: 24px;
      padding: 0;
      color: var(--text-secondary);
      background: transparent;
      border: none;
      border-radius: var(--radius-sm, 4px);
      cursor: grab;
      touch-action: none;
      --icon-size: 16px;
    }
    .tm-dashboard-editor__grip:hover {
      color: var(--text-strong);
    }
    .tm-dashboard-editor__grip:focus-visible {
      outline: var(--focus-ring-width) solid var(--focus-ring-color);
      outline-offset: var(--focus-ring-offset);
    }
    .tm-dashboard-editor__options {
      position: absolute;
      inset-block-start: 4px;
      inset-inline-end: 4px;
    }

    /* The resize handle in the block-end, inline-end corner, pointer only. */
    .tm-dashboard-editor__resize {
      position: absolute;
      inset-block-end: 0;
      inset-inline-end: 0;
      inline-size: 16px;
      block-size: 16px;
      cursor: nwse-resize;
      touch-action: none;
      background: linear-gradient(135deg, transparent 0 55%, var(--border-strong) 55% 62%, transparent 62% 75%, var(--border-strong) 75% 82%, transparent 82%);
    }
    [dir='rtl'] .tm-dashboard-editor__resize,
    .tm-dashboard-editor__resize:dir(rtl) {
      cursor: nesw-resize;
      transform: scaleX(-1);
    }

    /* The dragged tile on its raised layer; a resized one grows its frame while its body keeps its first size. */
    .tm-dashboard-editor__cell--lifted {
      z-index: 2;
      box-shadow: var(--shadow-lg);
      border-radius: var(--card-radius);
    }
    .tm-dashboard-editor__cell--resizing {
      align-self: start;
      justify-self: start;
      overflow: hidden;
      outline: var(--border-width) dashed var(--border-strong);
    }

    /* An invalid tile: the error outline, and the circle-alert after its title. */
    .tm-dashboard-editor__cell--invalid > .tm-dashboard-tile > .tm-dashboard-tile__section > .tm-card {
      outline: 2px solid var(--error);
      outline-offset: -1px;
    }
    .tm-dashboard-editor__cell--invalid .tm-card__heading::after {
      content: '';
      flex: none;
      inline-size: 16px;
      block-size: 16px;
      margin-inline-start: var(--space-1);
      background: var(--error);
      mask: var(--tm-dashboard-alert) center / contain no-repeat;
    }
    .tm-dashboard-editor__problem {
      display: none;
    }
  `,
})
export class TmDashboardEditor implements ɵTmDashboard {
  readonly #injector = inject(Injector);
  readonly #destroyRef = inject(DestroyRef);
  readonly #document = inject(DOCUMENT);
  readonly #element: HTMLElement = inject(ElementRef).nativeElement;
  readonly #direction = inject(Directionality);
  readonly #announcer = inject(LiveAnnouncer);
  readonly #telemetry = inject(TmTelemetry);
  readonly #modal = inject(TmModal);
  readonly #entities = inject(TmEntities);
  readonly #serverText = inject(TmServerText);
  readonly #attention = inject(TmAttention);
  readonly #record = inject(ɵTM_DETAILS_RECORD);
  readonly #l10n = ɵtmDashboardEditorStrings(this.#injector);
  readonly #resolve = ɵtmTileResolver();

  /** The app's widget type declarations, by key. */
  readonly #types = new Map(inject(TM_APP_DECLARATIONS).widgets.map((declaration) => [declaration.key, declaration as TmWidgetTypeDeclaration & Partial<TmWidgetDefinition>]));

  /** The editor's own tenant's URL builders, which a list tile's "View all" builds into. */
  readonly #urls: TmTenantUrls = ((urls: TmUrls, tenant: number | null): TmTenantUrls =>
    tenant === null ? urls : urls.forTenant(tenant))(inject(TmUrls), ɵtmRoutedTenant(inject(Router).url));

  /** The record's context. */
  protected readonly details = injectTmDetails<TmJsonObject>();

  /** The canvas's accessible name's title: the dashboard's. */
  readonly label = input('');

  /** The supplied dashboard arguments, which the tiles' bodies read. */
  readonly parameters = input<TmReportArgs>({});

  /** What the grid's tiles showed, by key, which the editor's tiles show at once. */
  readonly held = input<Readonly<Record<string, TmHeldTile>>>({});

  /** The tiles never present in edit mode. */
  readonly presenting: Signal<boolean> = signal(false).asReadonly();

  /** The dashboard's id; `undefined` while it has none. */
  readonly dashboardId: Signal<number | undefined> = computed(() => {
    const id = Number(this.details.id());
    return this.details.id() === null || Number.isNaN(id) ? undefined : id;
  });

  /** The working copy, as the canvas lays it out. */
  readonly #model = computed(() => tmDashboardModel(this.details.model() ?? {}));

  /** The dashboard's declared parameters. */
  readonly dashboardParameters: Signal<readonly TmDashboardParameter[]> = computed(() => this.#model().parameters);

  /** The working copy's widgets, each keyed by its row's id, in the rows' order. */
  readonly widgets: Signal<readonly TmDashboardWidgetModel[]> = computed(() => {
    const rows = this.#rows();
    return this.#model().widgets.map((widget, index) => ({ ...widget, key: keyOf(rows[index] ?? {}, index) }));
  });

  /** The column guides. */
  protected readonly columns = COLUMNS;

  /** The drag under way; `null` when none is. */
  protected readonly drag = signal<TmDrag | null>(null);

  /** The layout a drag previews; `null` outside a drag, and before its first new cell. */
  readonly #preview = signal<readonly TmDashboardWidgetModel[] | null>(null);

  /** The pointer's travel since the drag began, scroll included, in client pixels. */
  readonly #travel = signal({ x: 0, y: 0 });

  /** The stored reports the view extra does not describe, by id: picked in the gallery, or read for a copy's or a restored draft's tiles. */
  readonly #summaries = signal<ReadonlyMap<number, TmWidgetReportSummary>>(new Map());

  /** The reads of stored reports for tiles the view extra does not describe, by id: one at a time, and none again once one answers. */
  readonly #reads = new Map<number, Promise<void>>();

  /** Cancels those reads when the editor goes. */
  readonly #abort = new AbortController();

  /** The API those reads go through. */
  readonly #api = inject(TmApi);

  /** The stored reports such a read did not find, which the saver cannot read, by id. */
  readonly #unread = signal<ReadonlySet<number>>(new Set());

  /** Whether the last Save stored the working copy, so the tiles handed back take the saved rows' keys. */
  #saved = false;

  /** Each list type's count and "View all", by key, created once. */
  readonly #lists = new Map<string, TmTileList | null>();

  /** The tiles last resolved, by key, which an unchanged tile keeps. */
  #tileCache = new Map<string, TmTileModel>();

  /** The edits reported this session, as `op via`. */
  readonly #reported = new Set<string>();

  /** The preview frame asked for; 0 when none is. */
  #frame = 0;

  /** The auto-scroll frame under way; 0 when none is. */
  #scrolling = 0;

  /** The cell the drag last snapped to. */
  #snap: TmSnap | null = null;

  /** The pointer's last position, in client pixels. */
  #pointer = { x: 0, y: 0 };

  /** The canvas, while it shows. */
  private readonly canvas = viewChild<ElementRef<HTMLElement>>('canvas');

  /** The sideways-scrolling region, while it shows. */
  private readonly region = viewChild<ElementRef<HTMLElement>>('region');

  /** The tiles' components, in reading order. Internal: the dashboard page reads their states and results while the editor shows. */
  readonly ɵtileViews = viewChildren(TmDashboardTile);

  /** Each tile's state, in reading order, as the grid's: a tile not yet rendered is loading. */
  readonly tiles: Signal<readonly TmTileState[]> = computed(() => {
    const views = new Map(this.ɵtileViews().map((view) => [view.tile().key, view]));
    return this.cells().map(({ key, tile }) => {
      const view = views.get(key);
      return {
        key,
        title: tile.title,
        executedAt: view?.executedAt() ?? null,
        status: view === undefined ? 'loading' : (view.run()?.status ?? view.view()),
        stale: view?.ɵstale() ?? false,
      };
    });
  });

  /** The canvas region's accessible name. */
  protected readonly canvasLabel = computed(() => this.text('canvas', { title: this.label() }));

  /** The working copy's widget rows. */
  readonly #rows: Signal<readonly TmJsonObject[]> = computed(() => widgetRows(this.details.model()));

  /** Each widget's tile, by key: resolved again as the copy changes, the same model kept while nothing it shows changed. */
  readonly #tiles: Signal<ReadonlyMap<string, TmTileModel>> = computed(() => {
    const view = this.details.extras()['view'] as unknown as { readonly widgets: readonly TmDashboardWidgetView[] } | undefined;
    const picked = this.#summaries();
    const refresh = this.#model().refreshMinutes;
    const tiles = new Map<string, TmTileModel>();
    for (const widget of this.widgets()) {
      const entry = (key: string): TmDashboardWidgetView | undefined => {
        // A stored tile reads the view; a new one reads the report picked for it.
        const stored = view?.widgets.find((candidate) => `w${candidate.widgetId}` === key);
        const ref = widget.report;
        const summary = stored === undefined && ref !== undefined && 'id' in ref ? picked.get(ref.id) : undefined;
        return stored ?? (summary === undefined ? undefined : { widgetId: 0, missingAccess: null, report: summary });
      };
      const fresh = this.#resolve(widget, entry, refresh, () => this.#list(widget), false, true)!;
      const kept = untracked(() => this.#tileCache.get(widget.key));
      tiles.set(widget.key, kept !== undefined && sameTile(kept, fresh) ? kept : fresh);
    }
    this.#tileCache = tiles;
    return tiles;
  });

  /** The problems a Save found, by tile key: the message the tile's grip describes itself with. */
  readonly #problems: Signal<ReadonlyMap<string, string>> = computed(() => {
    const problems = new Map<string, string>();
    const rows = this.#form()?.['widgets'] as unknown as Readonly<Record<number, FieldTree<unknown> & Readonly<Record<string, FieldTree<unknown>>>>> | undefined;
    const unread = this.#unread();
    this.widgets().forEach((widget, index) => {
      const row = rows?.[index];
      const errors = row === undefined ? [] : row().errorSummary();
      const ref = widget.report;
      if (errors.length === 0 && ref !== undefined && 'id' in ref && unread.has(ref.id)) {
        problems.set(widget.key, this.#unreadable());
      } else if (errors.length > 0) {
        // A stored report the saver cannot read is a not-found reference at its ReportId.
        const unreadable = row?.['reportId'] !== undefined && row['reportId']().errors().length > 0;
        problems.set(widget.key, unreadable ? this.#unreadable() : (errors[0]!.message ?? ''));
      }
    });
    return problems;
  });

  /** The tiles on the canvas, in reading order: a drag keeps the order it began with and the dragged tile's first place. */
  protected readonly cells: Signal<readonly TmEditorCell[]> = computed(() => {
    const drag = this.drag();
    const widgets = this.#preview() ?? this.widgets();
    const tiles = this.#tiles();
    const problems = this.#problems();
    const rows = new Map(this.widgets().map((widget, index) => [widget.key, index]));
    const placements = new Map(tmPackDashboard(widgets).map((placement) => [placement.key, placement]));
    const order = drag?.order ?? [...placements.keys()];
    return order.flatMap((key) => {
      const tile = tiles.get(key);
      const placement = drag?.key === key ? drag.placement : placements.get(key);
      return tile === undefined || placement === undefined ? [] : [{ key, index: rows.get(key) ?? -1, tile, placement, problem: problems.get(key) ?? null }];
    });
  });

  /** The cells where the dragged tile lands; `null` outside a drag. */
  protected readonly landing: Signal<TmPlacement | null> = computed(() => {
    const drag = this.drag();
    return drag === null ? null : (tmPackDashboard(this.#preview() ?? drag.snapshot).find((placement) => placement.key === drag.key) ?? null);
  });

  /** The dragged tile's translation while it moves. */
  protected readonly translate = computed(() => `translate(${String(this.#travel().x)}px, ${String(this.#travel().y)}px)`);

  /** The resized tile's frame, in pixels: its first box grown by the pointer's travel. */
  protected readonly frame = computed(() => {
    const drag = this.drag();
    const travel = this.#travel();
    const inline = this.#rtl() ? -travel.x : travel.x;
    return drag === null ? { w: 0, h: 0 } : { w: Math.max(48, drag.size.w + inline), h: Math.max(40, drag.size.h + travel.y) };
  });

  /** Registers the glyphs, the editor's actions, its fields and its save telemetry. */
  constructor() {
    // --- The glyphs the editor draws that the app may not have registered ---
    const icons = inject(TmIconRegistry);
    const missing = Object.entries({ 'grip-vertical': GripVertical, plus: Plus }).filter(([name]) => icons.get(name) === undefined);
    if (missing.length > 0) {
      icons.register(Object.fromEntries(missing));
    }

    // --- Add widget and Dashboard settings, in edit and create mode (spec 0035 §12.2) ---
    const actions = inject(TmPageActions);
    const done = { outcome: 'done' } as const;
    actions.register({
      id: 'dashboard.add-widget',
      labelKey: 'tm.dashboardEditor.addWidget',
      icon: 'plus',
      group: 'primary',
      order: 10,
      invoke: () => {
        void this.addWidget();
        return Promise.resolve(done);
      },
    });
    actions.register({
      id: 'dashboard.settings',
      labelKey: 'tm.dashboardEditor.settings',
      icon: 'settings',
      group: 'primary',
      order: 20,
      invoke: () => {
        void this.openSettings();
        return Promise.resolve(done);
      },
    });

    this.#registerFields();
    this.#readSummaries();

    // --- The Save's outcome, once per Save (spec 0035 §16) ---
    // A Save declined at a confirmation is no Save; a client or server refusal is invalid.
    const listener = (outcome: string): void => {
      this.#saved = outcome === 'ok';
      if (outcome !== 'declined') {
        const count = untracked(this.widgets).length;
        this.#telemetry.event('tm.dashboard.saved', {
          isNew: untracked(this.details.mode) === 'create',
          widgets: ɵtmTileBucket(Math.max(count, 1)),
          outcome: outcome === 'client-invalid' || outcome === 'validation' ? 'invalid' : outcome === 'ok' || outcome === 'conflict' ? outcome : 'error',
        });
      }
    };
    this.#record.ɵsaveEnded = listener;
    this.#destroyRef.onDestroy(() => {
      if (this.#record.ɵsaveEnded === listener) {
        this.#record.ɵsaveEnded = null;
      }
      this.#end();
    });
  }

  /**
   * A string under `tm.dashboardEditor`.
   *
   * @param key - Its key.
   * @param params - Its parameters.
   * @returns The text.
   */
  protected text(key: string, params?: Readonly<Record<string, unknown>>): string {
    return this.#l10n.ɵtext(`tm.dashboardEditor.${key}`, params)();
  }

  /**
   * What each tile showed, by key, to hand back to the grid as the editor
   * closes. Internal: the dashboard page reads it.
   *
   * @returns The held tiles.
   */
  ɵheld(): Readonly<Record<string, TmHeldTile>> {
    // After a Save, a new tile's row comes back with its id, in the same place: the canvas still
    // shows the rows as they were saved, so each cell's row gives its tile's saved key, when that
    // row shows the same type and report.
    const widgets = untracked(this.widgets);
    const rows = new Map(
      Array.from(this.#element.querySelectorAll<HTMLElement>('.tm-dashboard-editor__cell')).map((cell) => [cell.dataset['tile'], Number(cell.dataset['row'])]),
    );
    return Object.fromEntries(
      untracked(this.ɵtileViews).flatMap((view) => {
        const tile = view.ɵheld();
        const { key, type, report } = untracked(view.tile);
        const saved = this.#saved && key.startsWith('n') ? widgets[rows.get(key) ?? -1] : undefined;
        const same = saved !== undefined && saved.type === type && JSON.stringify(saved.report ?? null) === JSON.stringify(report?.ref ?? null);
        return tile === undefined ? [] : [[same ? saved.key : key, tile]];
      }),
    );
  }

  // ---------------------------------------------------------------------------
  // The tiles' controls
  // ---------------------------------------------------------------------------

  /**
   * A grip's accessible name: "Move or resize {title}".
   *
   * @param cell - The tile.
   * @returns The name.
   */
  protected gripLabel(cell: TmEditorCell): string {
    return this.text('grip', { title: cell.tile.title });
  }

  /**
   * A tile menu's accessible name: "Widget options for {title}".
   *
   * @param cell - The tile.
   * @returns The name.
   */
  protected optionsLabel(cell: TmEditorCell): string {
    return this.#l10n.ɵtext('tm.dashboard.options', { title: cell.tile.title })();
  }

  /**
   * The id of the element that holds a tile's problem.
   *
   * @param cell - The tile.
   * @returns The id.
   */
  protected problemId(cell: TmEditorCell): string {
    return `tm-dashboard-editor-problem-${cell.key}`;
  }

  // spec 0035 §8.4
  /**
   * A tile's edit menu: Edit widget…, Size ▸, Move ▸ and Remove.
   *
   * @param cell - The tile.
   * @returns The entries.
   */
  protected menuOf(cell: TmEditorCell): readonly TmMenuEntry[] {
    const key = cell.key;
    const size = (w: number, h: number): void => this.#resize(key, w, h, 'menu');
    const at = (): TmDashboardWidgetModel | undefined => untracked(this.widgets).find((widget) => widget.key === key);
    return [
      { id: 'edit', label: this.text('editWidget'), icon: 'settings', action: () => void this.editWidget(key) },
      {
        id: 'size',
        label: this.text('size'),
        items: [
          ...WIDTHS.map(([name, w]) => ({ id: name, label: `${this.text(name)} (${String(w)})`, action: () => size(w, at()?.h ?? 1) })),
          { separator: true as const },
          { id: 'taller', label: this.text('taller'), action: () => size(at()?.w ?? 1, (at()?.h ?? 1) + 3) },
          { id: 'shorter', label: this.text('shorter'), action: () => size(at()?.w ?? 1, (at()?.h ?? 1) - 3) },
        ],
      },
      {
        id: 'move',
        label: this.text('move'),
        items: [
          { id: 'up', label: this.text('moveUp'), action: () => this.#step(key, { dx: 0, dy: -1 }, 'menu') },
          { id: 'down', label: this.text('moveDown'), action: () => this.#step(key, { dx: 0, dy: 1 }, 'menu') },
          { id: 'start', label: this.text('toStart'), action: () => this.#moveTo(key, 0, at()?.y ?? 0, 'menu') },
          { id: 'end', label: this.text('toEnd'), action: () => this.#moveTo(key, 12, at()?.y ?? 0, 'menu') },
        ],
      },
      { separator: true },
      { id: 'remove', label: this.text('remove'), action: () => this.#remove(key, 'menu') },
    ];
  }

  // spec 0035 §13.3
  /**
   * A key on a grip: the arrows move the tile, Left and
   * Right in the visual direction; with Shift they resize it; Delete
   * removes it; Escape cancels a drag.
   *
   * @param event - The key.
   * @param cell - The tile.
   */
  protected keydown(event: KeyboardEvent, cell: TmEditorCell): void {
    if (event.key === 'Escape' && untracked(this.drag) !== null) {
      event.preventDefault();
      this.#end();
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey || untracked(this.drag) !== null) {
      return;
    }
    if (event.key === 'Delete') {
      event.preventDefault();
      this.#remove(cell.key, 'keyboard');
      return;
    }
    const step = ɵtmArrowStep(event.key, this.#rtl());
    if (step === null) {
      return;
    }
    event.preventDefault();
    if (event.shiftKey) {
      const widget = untracked(this.widgets).find((candidate) => candidate.key === cell.key);
      if (widget !== undefined) {
        this.#resize(cell.key, widget.w + step.dx, widget.h + step.dy, 'keyboard');
      }
    } else {
      this.#step(cell.key, step, 'keyboard');
    }
  }

  // ---------------------------------------------------------------------------
  // Pointer drags
  // ---------------------------------------------------------------------------

  /**
   * Starts a drag: the grip moves the tile, the corner resizes it. The
   * pointer is captured, so the drag follows it anywhere.
   *
   * @param event - The pointer's press.
   * @param cell - The tile.
   * @param kind - What the drag does.
   */
  protected press(event: PointerEvent, cell: TmEditorCell, kind: 'move' | 'resize'): void {
    if (event.button !== 0 || !event.isPrimary || untracked(this.drag) !== null) {
      return;
    }
    const element = event.currentTarget as HTMLElement;
    const box = (element.closest('.tm-dashboard-editor__cell') ?? element).getBoundingClientRect();
    const widgets = untracked(this.widgets);
    const declaration = this.#types.get(cell.tile.type);
    event.preventDefault();
    // A pointer that is no longer down cannot be captured; the drag then follows the element's own events.
    try {
      element.setPointerCapture(event.pointerId);
    } catch {
      // Nothing to capture.
    }
    this.#pointer = { x: event.clientX, y: event.clientY };
    this.#snap = null;
    this.#travel.set({ x: 0, y: 0 });
    this.drag.set({
      kind,
      key: cell.key,
      snapshot: widgets,
      order: untracked(this.cells).map((candidate) => candidate.key),
      placement: cell.placement,
      minSize: declaration?.minSize ?? { w: 1, h: 1 },
      start: { x: event.clientX, y: event.clientY },
      grab: { x: this.#rtl() ? box.right - event.clientX : event.clientX - box.left, y: event.clientY - box.top },
      size: { w: box.width, h: box.height },
      scroll: { top: this.#scroller()?.scrollTop ?? 0, left: untracked(this.region)?.nativeElement.scrollLeft ?? 0 },
      element,
      pointerId: event.pointerId,
    });
    element.addEventListener('pointermove', this.#moved);
    element.addEventListener('pointerup', this.#dropped);
    element.addEventListener('pointercancel', this.#cancelled);
    element.addEventListener('lostpointercapture', this.#cancelled);
    this.#document.addEventListener('keydown', this.#escaped, true);
  }

  /** Follows the pointer: the tile's travel, the cell it snaps to, and the edge's auto-scroll. */
  readonly #moved = (event: PointerEvent): void => {
    const drag = untracked(this.drag);
    if (drag === null || event.pointerId !== drag.pointerId) {
      return;
    }
    this.#pointer = { x: event.clientX, y: event.clientY };
    this.#follow();
    this.#autoScroll();
  };

  /** Drops the tile where it snapped: one write of the previewed layout. */
  readonly #dropped = (event: PointerEvent): void => {
    const drag = untracked(this.drag);
    if (drag === null || event.pointerId !== drag.pointerId) {
      return;
    }
    // The last cell's preview lands now, even when its frame has not come yet.
    const next = this.#snap === null ? null : this.#arranged(drag, this.#snap);
    this.#end();
    if (next !== null && !ɵtmSameLayout(next, drag.snapshot)) {
      this.#write(next, drag.kind, 'pointer', drag.key);
    }
  };

  /** Ends the drag without a write: a cancelled pointer, or a lost capture. */
  readonly #cancelled = (): void => this.#end();

  /**
   * Cancels a drag on Escape, wherever focus is.
   *
   * @param event - The key.
   */
  readonly #escaped = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.#end();
    }
  };

  /** Ends the drag under way: its listeners, its frames and its preview, so every tile is back where it was unless its drop then writes. */
  #end(): void {
    const drag = untracked(this.drag);
    const view = this.#document.defaultView;
    // No frame is numbered 0, so cancelling it does nothing.
    view?.cancelAnimationFrame(this.#frame);
    view?.cancelAnimationFrame(this.#scrolling);
    this.#frame = this.#scrolling = 0;
    if (drag !== null) {
      drag.element.removeEventListener('pointermove', this.#moved);
      drag.element.removeEventListener('pointerup', this.#dropped);
      drag.element.removeEventListener('pointercancel', this.#cancelled);
      drag.element.removeEventListener('lostpointercapture', this.#cancelled);
      if (drag.element.hasPointerCapture?.(drag.pointerId)) {
        drag.element.releasePointerCapture(drag.pointerId);
      }
    }
    this.#document.removeEventListener('keydown', this.#escaped, true);
    this.drag.set(null);
    this.#preview.set(null);
    this.#snap = null;
  }

  /**
   * Follows the pointer's last position: the travel the tile shows, and the
   * cell it snaps to, whose preview comes in the next frame, from the
   * layout the drag began with.
   */
  #follow(): void {
    const drag = untracked(this.drag);
    const canvas = untracked(this.canvas)?.nativeElement;
    if (drag === null || canvas === undefined) {
      return;
    }
    // --- The travel, with whatever the page and the region scrolled since the drag began ---
    const scrolledTop = (this.#scroller()?.scrollTop ?? 0) - drag.scroll.top;
    const scrolledLeft = (untracked(this.region)?.nativeElement.scrollLeft ?? 0) - drag.scroll.left;
    this.#travel.set({ x: this.#pointer.x - drag.start.x + scrolledLeft, y: this.#pointer.y - drag.start.y + scrolledTop });

    // --- The pointer in logical pixels from the canvas's content box: in RTL, left is the inline end ---
    const rect = canvas.getBoundingClientRect();
    const style = this.#document.defaultView!.getComputedStyle(canvas);
    const padStart = parseFloat(style.paddingInlineStart) || 0;
    const padEnd = parseFloat(style.paddingInlineEnd) || 0;
    const gap = parseFloat(style.columnGap) || 0;
    const rowPitch = (parseFloat(style.gridAutoRows) || 30) + (parseFloat(style.rowGap) || 0);
    const columnPitch = (rect.width - padStart - padEnd - 11 * gap) / 12 + gap;
    const x = this.#rtl() ? rect.right - padEnd - this.#pointer.x : this.#pointer.x - rect.left - padStart;
    const y = this.#pointer.y - rect.top - (parseFloat(style.paddingTop) || 0);

    // --- The cell: a move's top-left cell under the grab point; a resize's size up to the pointer ---
    const snap: TmSnap =
      drag.kind === 'move'
        ? { a: Math.round((x - drag.grab.x) / columnPitch), b: Math.round((y - drag.grab.y) / rowPitch) }
        : {
            a: Math.max(1, Math.round((x - (drag.placement.col - 1) * columnPitch + gap) / columnPitch)),
            b: Math.max(1, Math.round((y - (drag.placement.row - 1) * rowPitch + (rowPitch - (parseFloat(style.gridAutoRows) || 30))) / rowPitch)),
          };
    if (this.#snap !== null && this.#snap.a === snap.a && this.#snap.b === snap.b) {
      return;
    }
    this.#snap = snap;
    // One preview per new cell, in the next frame (spec 0035 §13.3).
    if (this.#frame === 0) {
      this.#frame = this.#document.defaultView!.requestAnimationFrame(() => {
        this.#frame = 0;
        const current = untracked(this.drag);
        if (current !== null && this.#snap !== null) {
          this.#preview.set(this.#arranged(current, this.#snap));
        }
      });
    }
  }

  /**
   * The layout a drag previews at a cell: the operation applied to the
   * layout the drag began with, never to the last preview, so a tile
   * dragged down and back up restores every tile it pushed.
   *
   * @param drag - The drag.
   * @param snap - The cell.
   * @returns The layout.
   */
  #arranged(drag: TmDrag, snap: TmSnap): readonly TmDashboardWidgetModel[] {
    return drag.kind === 'move' ? tmMoveWidget(drag.snapshot, drag.key, snap.a, snap.b) : tmResizeWidget(drag.snapshot, drag.key, snap.a, snap.b, drag.minSize);
  }

  /** Scrolls the page or the region while the pointer is within 40 px of an edge, faster the deeper it goes. */
  #autoScroll(): void {
    const speed = (low: number, high: number, at: number): number =>
      at < low + EDGE ? -Math.ceil(((low + EDGE - at) / EDGE) * SCROLL_STEP) : at > high - EDGE ? Math.ceil(((at - (high - EDGE)) / EDGE) * SCROLL_STEP) : 0;
    const scroller = this.#scroller();
    const region = untracked(this.region)?.nativeElement;
    const vertical = scroller === null ? 0 : speed(scroller.getBoundingClientRect().top, scroller.getBoundingClientRect().bottom, this.#pointer.y);
    const across = region === undefined || region.scrollWidth <= region.clientWidth ? 0 : speed(region.getBoundingClientRect().left, region.getBoundingClientRect().right, this.#pointer.x);
    if ((vertical === 0 && across === 0) || this.#scrolling !== 0) {
      return;
    }
    // A frame at a time while the pointer stays at the edge and the content still scrolls;
    // each frame snaps again under the scrolled content.
    this.#scrolling = this.#document.defaultView!.requestAnimationFrame(() => {
      this.#scrolling = 0;
      const before = [scroller?.scrollTop, region?.scrollLeft];
      if (untracked(this.drag) === null) {
        return;
      }
      scroller?.scrollBy({ top: vertical });
      region?.scrollBy({ left: across });
      if (scroller?.scrollTop !== before[0] || region?.scrollLeft !== before[1]) {
        this.#follow();
        this.#autoScroll();
      }
    });
  }

  /**
   * The element the page scrolls in: the editor's nearest scrolling ancestor.
   *
   * @returns The element; `null` when none scrolls.
   */
  #scroller(): HTMLElement | null {
    const view = this.#document.defaultView;
    for (let element = this.#element.parentElement; element !== null; element = element.parentElement) {
      const overflow = view?.getComputedStyle(element).overflowY;
      if (overflow === 'auto' || overflow === 'scroll') {
        return element;
      }
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Operations
  // ---------------------------------------------------------------------------

  /**
   * Moves a tile one step: up past the tile above, down past the tile
   * below, or one column toward either edge.
   *
   * @param key - The tile's key.
   * @param step - The step.
   * @param via - What asked for it.
   */
  #step(key: string, step: { readonly dx: number; readonly dy: number }, via: 'keyboard' | 'menu'): void {
    const widgets = untracked(this.widgets);
    const widget = widgets.find((candidate) => candidate.key === key);
    if (widget === undefined) {
      return;
    }
    const next = step.dy > 0 ? ɵtmStepDown(widgets, key) : tmMoveWidget(widgets, key, widget.x + step.dx, widget.y + step.dy);
    this.#apply(widgets, next, 'move', via, key);
  }

  /**
   * Moves a tile to a column of a row.
   *
   * @param key - The tile's key.
   * @param x - The column; past the end, the last that fits.
   * @param y - The row.
   * @param via - What asked for it.
   */
  #moveTo(key: string, x: number, y: number, via: 'menu'): void {
    const widgets = untracked(this.widgets);
    this.#apply(widgets, tmMoveWidget(widgets, key, x, y), 'move', via, key);
  }

  /**
   * Resizes a tile, within its type's minimum.
   *
   * @param key - The tile's key.
   * @param w - The width.
   * @param h - The height.
   * @param via - What asked for it.
   */
  #resize(key: string, w: number, h: number, via: 'keyboard' | 'menu'): void {
    const widgets = untracked(this.widgets);
    const type = widgets.find((candidate) => candidate.key === key)?.type;
    const minSize = type === undefined ? undefined : this.#types.get(type)?.minSize;
    this.#apply(widgets, tmResizeWidget(widgets, key, w, h, minSize), 'resize', via, key);
  }

  /**
   * Writes a keyboard or menu step, or says that the tile cannot go further.
   *
   * @param before - The layout before.
   * @param next - The layout after.
   * @param op - The operation.
   * @param via - What asked for it.
   * @param key - The tile's key, whose grip keeps focus.
   */
  #apply(before: readonly TmDashboardWidgetModel[], next: readonly TmDashboardWidgetModel[], op: 'move' | 'resize', via: 'keyboard' | 'menu', key: string): void {
    if (ɵtmSameLayout(before, next)) {
      void this.#announcer.announce(this.text('cantMove'), 'polite');
      return;
    }
    this.#write(next, op, via, key);
    this.#focusGrip(key, false);
  }

  /**
   * Writes a layout to the working copy, once, and announces the tile's new place.
   *
   * @param next - The layout, in the rows' order.
   * @param op - The operation.
   * @param via - What asked for it.
   * @param key - The tile's key.
   */
  #write(next: readonly TmDashboardWidgetModel[], op: 'move' | 'resize', via: 'pointer' | 'keyboard' | 'menu', key: string): void {
    this.details.update((model) => {
      return { ...model, widgets: widgetRows(model).map((row, index) => placed(row, next[index])) };
    });
    this.#edited(op, via);
    const widget = next.find((candidate) => candidate.key === key);
    const placement = tmPackDashboard(next).find((candidate) => candidate.key === key);
    if (widget !== undefined && placement !== undefined) {
      const title = untracked(this.#tiles).get(key)?.title ?? '';
      void this.#announcer.announce(this.text('placed', { title, row: placement.row, column: placement.col, w: widget.w, h: widget.h }), 'polite');
    }
  }

  /**
   * Removes a tile at once, unconfirmed, since Cancel restores it; focus
   * moves to the next tile's grip, else the previous one's, else Add widget.
   *
   * @param key - The tile's key.
   * @param via - What asked for it.
   */
  #remove(key: string, via: 'keyboard' | 'menu'): void {
    const order = untracked(this.cells).map((cell) => cell.key);
    const at = order.indexOf(key);
    const index = untracked(this.widgets).findIndex((widget) => widget.key === key);
    if (index < 0) {
      return;
    }
    const title = untracked(this.#tiles).get(key)?.title ?? '';
    this.details.update((model) => {
      return { ...model, widgets: widgetRows(model).filter((_, row) => row !== index) };
    });
    this.#edited('remove', via);
    void this.#announcer.announce(this.text('removed', { title }), 'polite');
    const neighbour = order[at + 1] ?? order[at - 1];
    if (neighbour === undefined) {
      afterNextRender(() => this.#focusAdd(), { injector: this.#injector });
    } else {
      this.#focusGrip(neighbour, false);
    }
  }

  /**
   * Reports an edit, once per operation and way per edit session.
   *
   * @param op - The operation.
   * @param via - What asked for it.
   */
  #edited(op: 'add' | 'remove' | 'move' | 'resize' | 'configure', via: 'pointer' | 'keyboard' | 'menu'): void {
    if (!this.#reported.has(`${op} ${via}`)) {
      this.#reported.add(`${op} ${via}`);
      this.#telemetry.event('tm.dashboard.edited', { op, via });
    }
  }

  /**
   * Focuses a tile's grip once the canvas has rendered, and scrolls it into view.
   *
   * @param key - The tile's key.
   * @param scroll - Whether to scroll it into view first.
   */
  #focusGrip(key: string, scroll: boolean): void {
    afterNextRender(
      () => {
        const grip = this.#element.querySelector<HTMLElement>(`[data-grip="${CSS.escape(key)}"]`);
        if (scroll) {
          grip?.closest('.tm-dashboard-editor__cell')?.scrollIntoView({ block: 'nearest' });
        }
        grip?.focus();
      },
      { injector: this.#injector },
    );
  }

  /** Focuses Add widget: the action bar's button, else the empty canvas's. */
  #focusAdd(): void {
    const button =
      this.#document.querySelector<HTMLElement>('[data-tm-action="dashboard.add-widget"]') ?? this.#element.querySelector<HTMLElement>('.tm-dashboard-editor__first');
    button?.focus();
  }

  // ---------------------------------------------------------------------------
  // The gallery and the dialogs
  // ---------------------------------------------------------------------------

  /**
   * Opens the gallery, and appends the widget the user chooses: at the
   * first column below the lowest tile, at its type's default size; the
   * editor compacts, focuses its grip and announces it. A report widget
   * with a required parameter that nothing feeds opens its dialog at once.
   */
  async addWidget(): Promise<void> {
    const gallery = await this.#load(() => import('./tm-dashboard-gallery').then((module) => module.ɵTmDashboardGallery), []);
    if (gallery === null) {
      return;
    }
    const choice = await this.#ask<TmGalleryChoice>(gallery, this.text('addWidget'));
    if (choice === undefined) {
      return;
    }
    const declaration = this.#types.get(choice.type);
    const size = declaration?.defaultSize ?? { w: 6, h: 9 };
    const id = this.#record.ɵnewRowId();
    const key = `n${String(-id)}`;
    const widgets = untracked(this.widgets);
    const bottom = widgets.reduce((lowest, widget) => Math.max(lowest, widget.y + widget.h), 0);

    // --- The new row, then the layout compacted around it, in one write ---
    const ref = choice.report;
    const row: TmJsonObject = {
      id,
      type: choice.type,
      reportId: ref !== undefined && 'id' in ref ? ref.id : null,
      reportKey: ref !== undefined && 'key' in ref ? ref.key : null,
      // Every text the entity has, in each slot: the widget's dialog shows a field for each member the row holds.
      ...Object.fromEntries((['title', 'description'] as const).flatMap((name) => ([1, 2, 3] as const).map((slot) => [ɵtmSlotName(name, slot), null]))),
      x: 0,
      y: bottom,
      w: size.w,
      h: size.h,
      refreshMinutes: null,
      settingsJson: null,
    };
    if (choice.summary !== undefined) {
      this.#summaries.update((summaries) => new Map(summaries).set(choice.summary!.id, choice.summary!));
    }
    const appended = [...widgets, { key, type: choice.type, x: 0, y: bottom, w: size.w, h: size.h }];
    const next = tmMoveWidget(appended, key, 0, bottom);
    this.details.update((model) => {
      return { ...model, widgets: [...widgetRows(model), row].map((each, index) => placed(each, next[index])) };
    });
    this.#edited('add', 'menu');
    this.#focusGrip(key, true);
    const title = untracked(this.#tiles).get(key)?.title ?? '';
    void this.#announcer.announce(this.text('added', { title }), 'polite');

    // --- A required parameter that nothing feeds as a Save requires opens the widget's dialog (spec 0035 §5.3 rule 3, §13.4) ---
    const parameters = untracked(this.#tiles).get(key)?.report?.parameters ?? choice.summary?.parameters ?? [];
    const declared = untracked(this.dashboardParameters);
    const unfed = ɵtmWidgetSources(parameters, null, declared).some(([name, source]) => {
      const parameter = parameters.find((candidate) => candidate.key === name);
      return parameter !== undefined && ɵtmRefusedSource(parameter, source, 'id' in (ref ?? {}));
    });
    if (unfed) {
      await this.editWidget(key);
    }
  }

  /**
   * Opens a widget's dialog, at a control when an error points at one.
   *
   * @param key - The tile's key.
   * @param focus - The member whose control takes focus, such as `title2`.
   */
  async editWidget(key: string, focus?: string): Promise<void> {
    // A report a failed read left unknown is read again, so the dialog shows its parameters.
    const dialog = await this.#load(
      () => ɵtmWithStrings(() => import('./tm-widget-dialog').then((module) => module.ɵTmWidgetDialog), 'reports'),
      untracked(this.widgets).filter((widget) => widget.key === key),
    );
    const index = untracked(this.widgets).findIndex((widget) => widget.key === key);
    const tile = untracked(this.#tiles).get(key);
    if (dialog === null || index < 0 || tile === undefined) {
      return;
    }
    const before = JSON.stringify(untracked(this.#rows)[index]);
    const data: TmWidgetDialogData = {
      details: this.details,
      index,
      report: tile.report,
      settingsEditor: this.#types.get(tile.type)?.settingsEditor,
      focus,
    };
    await this.#editIn(dialog, tile.title, data);
    if (JSON.stringify(untracked(this.#rows)[index]) !== before) {
      this.#edited('configure', 'menu');
    }
    this.#focusGrip(key, false);
  }

  /**
   * Opens the dashboard's settings dialog, at a control when an error points at one.
   *
   * @param focus - The member whose control takes focus, such as `code`.
   */
  async openSettings(focus?: string): Promise<void> {
    // The reports a failed read left unknown are read again, so the parameters' warnings name their tiles.
    const dialog = await this.#load(() => import('./tm-dashboard-settings').then((module) => module.ɵTmDashboardSettings));
    if (dialog === null) {
      return;
    }
    const data: TmDashboardSettingsData = {
      details: this.details,
      focus,
      feeds: (parameter) => this.#feeds(parameter),
      rebind: (from, to, model) => this.#rebind(from, to, model),
      prefill: (parameter) => this.#prefill(parameter),
    };
    await this.#editIn(dialog, this.text('settings'), data);
  }

  /**
   * Opens a dialog and waits for its answer.
   *
   * @param dialog - The dialog.
   * @param title - Its title.
   * @param data - What it is given.
   * @returns What it closed itself with; `undefined` for any other way out.
   */
  async #ask<R>(dialog: Type<unknown>, title: string, data?: unknown): Promise<R | undefined> {
    const result = await this.#modal.open<R>(dialog, { size: 'md', title, data }).closed;
    return result.via === 'api' ? result.value : undefined;
  }

  // Spec 0035 §13.4, §13.5: Done keeps the edits; any other way out undoes them, and nothing done before them.
  /**
   * Opens a dialog that writes the working copy as the user edits, and puts
   * the copy back as it was unless the dialog closes with its Done.
   *
   * @param dialog - The dialog.
   * @param title - Its title.
   * @param data - What it edits.
   */
  async #editIn(dialog: Type<unknown>, title: string, data: unknown): Promise<void> {
    const before = untracked(this.details.model);
    // An editor that went meanwhile left its record's edit mode, or the record.
    if (!(await this.#ask(dialog, title, data)) && !this.#destroyRef.destroyed) {
      this.details.update(() => before);
    }
  }

  /**
   * The tiles a dashboard parameter feeds, by the same key or by name, and
   * those its removal would leave with a required report parameter the Save
   * refuses, once the bindings that name it are dropped.
   *
   * @param parameter - The parameter's key.
   * @returns The tiles' titles, in reading order.
   */
  #feeds(parameter: string): TmParameterFeeds {
    const declared = untracked(this.dashboardParameters);
    const lower = parameter.toLowerCase();
    const left = declared.filter((candidate) => candidate.key.toLowerCase() !== lower);
    const tiles: string[] = [];
    const needing: string[] = [];
    for (const cell of untracked(this.cells)) {
      const parameters = cell.tile.report?.parameters ?? [];
      const fed = ɵtmWidgetSources(parameters, cell.tile.settings, declared).flatMap(([name, source]) =>
        source !== undefined && !('value' in source) && source.key.toLowerCase() === lower ? [name] : [],
      );
      if (fed.length > 0) {
        tiles.push(cell.tile.title);
        const after = new Map(ɵtmWidgetSources(parameters, rebound(cell.tile.settings, lower, null), left));
        const stored = 'id' in (cell.tile.report?.ref ?? {});
        if (parameters.some((candidate) => fed.includes(candidate.key) && ɵtmRefusedSource(candidate, after.get(candidate.key), stored))) {
          needing.push(cell.tile.title);
        }
      }
    }
    return { tiles, needing };
  }

  /**
   * The working copy with every binding that names a dashboard parameter
   * moved to its new key, or dropped as removing it leaves them.
   *
   * @param from - The parameter's key.
   * @param to - Its new key; `null` drops the bindings.
   * @param model - The working copy.
   * @returns The working copy; a widget whose bindings did not change keeps its row.
   */
  #rebind(from: string, to: string | null, model: TmJsonObject): TmJsonObject {
    const keys = untracked(this.widgets).map((widget) => widget.key);
    return {
      ...model,
      widgets: widgetRows(model).map((row, index) => {
        const settings = settingsOf(row);
        const next = rebound(settings, from.toLowerCase(), to, untracked(this.#tiles).get(keys[index] ?? '')?.report?.parameters);
        return next === settings ? row : { ...row, settingsJson: next === null ? null : JSON.stringify(next) };
      }),
    };
  }

  /**
   * What a new dashboard parameter takes from the first report parameter,
   * in reading order, it would feed: its type, entity, display and format.
   *
   * @param parameter - The parameter's key.
   * @returns The members; `null` when it would feed none.
   */
  #prefill(parameter: string): Partial<TmDashboardParameter> | null {
    const probe: TmDashboardParameter = { key: parameter, type: 'String' };
    for (const cell of untracked(this.cells)) {
      const parameters = cell.tile.report?.parameters ?? [];
      const fed = ɵtmWidgetSources(parameters, cell.tile.settings, [probe]).find(([, source]) => source === probe);
      const found = fed === undefined ? undefined : parameters.find((candidate) => candidate.key === fed[0]);
      if (found !== undefined) {
        const { type, entity, display, format } = found;
        return Object.fromEntries(Object.entries({ type, entity, display, format }).filter(([, value]) => value !== undefined)) as Partial<TmDashboardParameter>;
      }
    }
    return null;
  }

  /**
   * Reads the stored reports of the tiles the view extra does not describe
   * and the gallery did not pick: a copy's tiles, whose rows are new, and
   * the new tiles of a restored draft. A report the read does not find is
   * one the saver cannot read, and its tile says so before the Save.
   */
  #readSummaries(): void {
    this.#destroyRef.onDestroy(() => this.#abort.abort());
    // Each change to the working copy, or to what the view extra describes, asks again for those a
    // failed read left unknown; another read's answer does not.
    effect(() => {
      const widgets = this.widgets();
      this.details.extras();
      untracked(() => void this.#need(widgets));
    });
  }

  /**
   * Reads the stored reports some widgets show that nothing describes yet.
   *
   * @param widgets - The widgets.
   * @returns A promise that settles once the reads have.
   */
  #need(widgets: readonly TmDashboardWidgetModel[]): Promise<unknown> {
    const view = this.details.extras()['view'] as unknown as { readonly widgets: readonly TmDashboardWidgetView[] } | undefined;
    const known = this.#summaries();
    return Promise.all(
      widgets.flatMap((widget) => {
        const ref = widget.report;
        const described = view?.widgets.some((candidate) => `w${candidate.widgetId}` === widget.key) === true;
        return ref !== undefined && 'id' in ref && !described && !known.has(ref.id) ? [this.#read(ref.id)] : [];
      }),
    );
  }

  /**
   * Reads a stored report's summary, once while the read is under way or
   * has answered; a failure other than not found is forgotten, so the next
   * need reads it again.
   *
   * @param id - The report's id.
   * @returns The read.
   */
  #read(id: number): Promise<void> {
    const read =
      this.#reads.get(id) ??
      this.#api.read<{ readonly entities: readonly TmJsonObject[] }>('reports/get', { id }, { signal: this.#abort.signal }).then(
        (answer) => {
          const row = answer.entities[0];
          if (row !== undefined) {
            this.#summaries.update((summaries) => new Map(summaries).set(id, ɵtmReportSummary(row)));
          }
        },
        (error: unknown) => {
          // Not found: the saver cannot read it. Any other failure is tried again when next needed.
          if (error instanceof TmApiError && error.status === 404) {
            this.#unread.update((unread) => new Set(unread).add(id));
          } else {
            this.#reads.delete(id);
          }
        },
      );
    this.#reads.set(id, read);
    return read;
  }

  /**
   * Loads a part of the editor that is a chunk of its own, beside the
   * reports it shows that nothing describes yet; a failure says so.
   *
   * @param load - The chunk's loader.
   * @param widgets - The widgets whose reports the part shows; every one when omitted.
   * @returns The component; `null` when the chunk did not load, or the user left meanwhile, over whose next page no dialog opens.
   */
  async #load(load: () => Promise<Type<unknown>>, widgets = untracked(this.widgets)): Promise<Type<unknown> | null> {
    try {
      const [type] = await Promise.all([load(), untracked(() => this.#need(widgets))]);
      return this.#destroyRef.destroyed ? null : type;
    } catch {
      void this.#announcer.announce(this.text('loadFailed'), 'assertive');
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // Errors
  // ---------------------------------------------------------------------------

  // spec 0035 §13.6
  /**
   * Registers a field for every path the editor shows:
   * the dashboard's own members open the settings dialog; each widget's
   * row focuses its grip, and its texts, interval and settings open its
   * dialog. The rows' fields follow the rows.
   */
  #registerFields(): void {
    const parent = inject(EnvironmentInjector);
    const descriptor = this.details.descriptor;
    const editable = signal(true).asReadonly();
    const field = (labelKey: string, label: Signal<string>, focus: () => void, message?: (code: string) => string | null): TmDetailsFieldRef => ({
      labelKey,
      label,
      editable,
      focus,
      ...(message && { message }),
    });

    // --- The dashboard's members ---
    for (const name of SETTINGS_PATHS) {
      const property = descriptor.property(name);
      if (property !== undefined) {
        this.details.registerField(name, field(property.labelKey, property.label, () => void this.openSettings(property.json)));
      }
    }

    // --- Each row's: registered again whenever the rows change ---
    let scope: EnvironmentInjector | null = null;
    effect(() => {
      const widgets = this.widgets();
      untracked(() => {
        scope?.destroy();
        scope = createEnvironmentInjector([], parent);
        const destroyRef = scope.get(DestroyRef);
        const child = descriptor.child('Widgets');
        const rowDescriptor = child === undefined ? undefined : this.#entities.get(child.entity);
        widgets.forEach((widget, index) => {
          const key = widget.key;
          const title = computed(() => this.#tiles().get(key)?.title ?? '');
          this.details.registerField(`Widgets.${String(index)}`, field('Core_DashboardWidget', title, () => this.#focusGrip(key, true)), destroyRef);
          this.details.registerField(
            `Widgets.${String(index)}.ReportId`,
            field('Core_DashboardWidget_ReportId', title, () => this.#focusGrip(key, true), (code) => (code === 'Fk.NotFound' ? this.#unreadable() : null)),
            destroyRef,
          );
          for (const name of WIDGET_PATHS) {
            const property = rowDescriptor?.property(name);
            if (property !== undefined) {
              this.details.registerField(`Widgets.${String(index)}.${name}`, field(property.labelKey, property.label, () => void this.editWidget(key, property.json)), destroyRef);
            }
          }
        });
      });
    });
    this.#destroyRef.onDestroy(() => scope?.destroy());
  }

  /**
   * The message of a stored report the saver cannot read: the server's
   * not-found reference says no more, so a copy's tile never tells whether
   * the report exists.
   *
   * @returns The message.
   */
  #unreadable(): string {
    return this.#serverText.message('Dashboard_ReportInvisible')();
  }

  /**
   * The working copy's form, once the record has one.
   *
   * @returns The form's members, by name.
   */
  #form(): Readonly<Record<string, FieldTree<unknown>>> | undefined {
    return this.details.form as unknown as Readonly<Record<string, FieldTree<unknown>>> | undefined;
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /**
   * A list type's count and "View all", created once per tile.
   *
   * @param widget - The widget.
   * @returns The list; `null` for any other type.
   */
  #list(widget: TmDashboardWidgetModel): TmTileList | null {
    if (!this.#lists.has(widget.key)) {
      this.#lists.set(widget.key, tmTileList(widget.type, this.#attention, this.#urls, this.#entities));
    }
    return this.#lists.get(widget.key) ?? null;
  }

  /**
   * Whether the page is right to left.
   *
   * @returns Whether it is.
   */
  #rtl(): boolean {
    return this.#direction.value === 'rtl';
  }
}
