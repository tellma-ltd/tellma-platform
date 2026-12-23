// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { NgComponentOutlet, NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  InjectionToken,
  input,
  PendingTasks,
  signal,
  type Type,
  untracked,
  ViewContainerRef,
  viewChild,
} from '@angular/core';
import { CdkConnectedOverlay, OverlayModule } from '@angular/cdk/overlay';
import { Directionality } from '@angular/cdk/bidi';
import { CdkScrollable } from '@angular/cdk/scrolling';
import type { ConnectedOverlayPositionChange, ConnectedPosition } from '@angular/cdk/overlay';
import ArrowDown from 'lucide/dist/esm/icons/arrow-down.mjs';
import ArrowUp from 'lucide/dist/esm/icons/arrow-up.mjs';

import { TmIcon, type TmIconSource } from '@tellma/core-ui/icon';
import { tmCreateAnchoredOverlay } from '@tellma/core-ui/overlay';
import { ɵTmErrorPopover } from '@tellma/core-ui/private';
import { TmSpinner } from '@tellma/core-ui/spinner';

import { ɵTmGridFindBar } from './find-bar';
import type { ɵTmGridViewCore } from './grid-core';
import { ɵTmGridEndCell } from './grid-end-cell';
import { ɵtmReloading } from './grid-reload';

/** The ascending sort indicator: a vertical arrow, which never mirrors. */
const SORT_ASC_GLYPH: TmIconSource = ArrowUp;
/** The descending sort indicator: a vertical arrow, which never mirrors. */
const SORT_DESC_GLYPH: TmIconSource = ArrowDown;

/** The grid's deferred parts, which the view renders once their chunk arrives. */
export interface ɵTmGridDeferredParts {
  /** The context menu, which hands itself to the core when it renders. */
  readonly contextMenu: Type<unknown>;
  /** The coarse-pointer selection handles. */
  readonly touchHandles: Type<unknown>;
  /** An editable grid's status band until its editing code arrives, which loads that code again after a failure. */
  readonly recovery: Type<unknown>;
  /** Loads the band's English strings, which the locale packs' key check reads: they ship in the band's chunk. */
  recoveryStrings(): Promise<Readonly<Record<string, string>>>;
}

/** Loads the grid's deferred parts. */
export type ɵTmGridDeferredLoader = () => Promise<ɵTmGridDeferredParts>;

/**
 * The wait, in ms, before the view loads the editing code again for waiting
 * entity text, when that code's recovery failed to load too.
 */
const EDITING_RETRY = 4000;

/**
 * The grid's deferred-parts loader: by default the lazy import of their
 * own chunk, shared by every grid. Internal; a test replaces it to hold or
 * fail the load.
 */
export const ɵTM_GRID_DEFERRED = new InjectionToken<ɵTmGridDeferredLoader>('TmGridDeferred', {
  providedIn: 'root',
  factory: () => {
    const load = ɵtmReloading(() => import('./grid-deferred'), 'ɵtmGridDeferredParts');
    return () => load().then((chunk) => chunk.ɵtmGridDeferredParts(ɵtmReloading));
  },
});

/**
 * The grid's one and only template: scroller, sticky header, virtualized
 * row window, the row-checkbox chrome column, the loading/empty overlays,
 * the editing-cell editor outlet, the editable-mode status-bar slot, the
 * context menu, the find bar, the coarse-pointer selection handles, and
 * the active-cell error overlay. `tm-grid` and `tm-tree-grid` are thin
 * shells around this component so the large template compiles exactly
 * once. All state and behavior live in the `core` it renders from; the
 * template only binds signals and routes DOM events back into it.
 */
@Component({
  selector: 'tm-grid-view',
  imports: [
    CdkScrollable,
    NgComponentOutlet,
    NgTemplateOutlet,
    OverlayModule,
    TmIcon,
    TmSpinner,
    ɵTmErrorPopover,
    ɵTmGridEndCell,
    ɵTmGridFindBar,
  ],
  template: `
    <!-- The header's band across the scroller's width, behind it: the
         scrollbar's gutter shows it beside the header row. A box's border,
         unlike a gradient, snaps to a device pixel. -->
    <div class="tm-grid__header-band" aria-hidden="true"></div>
    <div
      #scroller
      cdkScrollable
      class="tm-grid__scroller"
      [id]="core().scrollerId"
      [attr.role]="core().gridRole()"
      aria-multiselectable="true"
      [class.tm-grid__scroller--readonly]="!core().editable()"
      [class.tm-grid__scroller--rows]="core().rowMode()"
      [class.tm-grid__scroller--row-end]="core().rowEnd()"
      [class.tm-grid__scroller--end-overlap]="endOverlap()"
      [attr.aria-rowcount]="core().ariaRowCount()"
      [attr.aria-colcount]="core().ariaColCount()"
      [attr.aria-busy]="core().loading() ? 'true' : null"
      [tabindex]="core().containerTabindex()"
      (keydown)="core().onKeydown($event)"
      (pointerdown)="core().onPointerDown($event)"
      (click)="core().onClick($event)"
      (auxclick)="core().onAuxClick($event)"
      (dblclick)="core().onDblClick($event)"
      (contextmenu)="core().onContextMenu($event)"
      (focusout)="core().onFocusOut($event)"
      (copy)="core().onCopy($event)"
      (cut)="core().onCut($event)"
      (paste)="core().onPaste($event)"
      (scroll)="onScrollerScroll($event)"
    >
      <div class="tm-grid__header" role="row" aria-rowindex="1">
        @if (core().rowHeaders()) {
          <div class="tm-grid__corner" role="columnheader" aria-colindex="1" data-tm-corner></div>
        }
        @if (core().checkboxColumn()) {
          <div
            class="tm-grid__checkhdr"
            role="columnheader"
            data-tm-checkhdr
            [attr.aria-colindex]="core().checkColIndex()"
          >
            <div
              class="tm-grid__check"
              role="checkbox"
              data-tm-checkall
              data-tm-hslot="-1"
              [attr.tabindex]="core().headerTabStop() === -1 ? 0 : -1"
              [class.tm-grid__check--on]="core().checkAllState() === 'all'"
              [class.tm-grid__check--mixed]="core().checkAllState() === 'mixed'"
              [attr.aria-checked]="checkAllAria()"
              [attr.aria-label]="core().selectAllLabel()"
            ></div>
          </div>
        }
        @for (col of core().columnModel(); track col.id) {
          @let sort = core().headerSort()[col.index];
          <div
            class="tm-grid__colhdr"
            role="columnheader"
            data-tm-colhdr
            [attr.data-col]="col.index"
            [attr.data-key]="col.key"
            [attr.data-tm-hslot]="col.index"
            [attr.tabindex]="core().headerTabIndex(col.index)"
            [attr.aria-describedby]="core().headerHintIds()[col.index]"
            [attr.aria-colindex]="col.ariaColIndex"
            [attr.aria-sort]="sort?.ariaSort ?? null"
            [class.tm-grid__colhdr--hit]="core().hitCols()[col.index]"
            [class.tm-grid__colhdr--sortable]="!!sort"
            [class.tm-grid__colhdr--end]="!!col.headerEndTemplate"
            [style.text-align]="col.align"
          >
            @if (col.headerTemplate; as headerTemplate) {
              <ng-container
                [ngTemplateOutlet]="headerTemplate"
                [ngTemplateOutletContext]="{ $implicit: col.header() }"
                [ngTemplateOutletInjector]="core().headerTemplateInjector"
              />
            } @else {
              <span class="tm-grid__colhdr-label">{{ col.header() }}</span>
            }
            @if (sort) {
              <!-- Sort slot: the current arrow, which changes only once a click sorts. -->
              <span class="tm-grid__sort" aria-hidden="true">
                @if (sort.direction; as direction) {
                  <tm-icon
                    class="tm-grid__sort-glyph"
                    size="sm"
                    [svg]="direction === 'asc' ? sortAscGlyph : sortDescGlyph"
                  />
                }
              </span>
            }
            @if (col.headerEndTemplate; as headerEndTemplate) {
              <!-- The header-end slot: the column's header action. -->
              <span class="tm-grid__hdrend">
                <ng-container
                  [ngTemplateOutlet]="headerEndTemplate"
                  [ngTemplateOutletContext]="{
                    $implicit: col.header(),
                    key: col.key ?? undefined,
                    sort: sort?.direction ?? null,
                  }"
                  [ngTemplateOutletInjector]="core().headerTemplateInjector"
                />
              </span>
            }
            <div
              class="tm-grid__resize"
              data-tm-resize
              (pointerdown)="core().resize.start(col, $event)"
              (dblclick)="core().resize.reset()"
            ></div>
          </div>
        }
        @if (core().rowEnd()) {
          <!-- The row-end header. -->
          <tm-grid-end-cell [core]="core()" />
        }
      </div>

      <div class="tm-grid__spacer" role="presentation" [style.block-size.px]="core().totalHeight()">
        <div class="tm-grid__window" role="rowgroup" [style.transform]="core().windowTransform()">
          <!-- Rows are tracked by slot: a scroll re-binds the elements of
               the rows that left to the rows that enter. -->
          @for (row of core().renderRows(); track row.slot) {
            <div
              class="tm-grid__row"
              role="row"
              [id]="row.elementId"
              [class]="row.rowClass"
              [class.tm-grid__row--active]="row.activeRow"
              [attr.aria-rowindex]="row.ariaRowIndex"
              [attr.aria-level]="row.ariaLevel"
              [attr.aria-expanded]="row.ariaExpanded"
              [attr.aria-posinset]="row.ariaPosInSet"
              [attr.aria-setsize]="row.ariaSetSize"
              [attr.aria-selected]="row.checked ? 'true' : null"
              [class.tm-grid__row--zebra]="row.zebra"
              [class.tm-grid__row--checked]="row.checked"
              [class.tm-grid__row--placeholder]="row.isPlaceholder"
              [class.tm-grid__row--outlier]="row.outlier"
              [class.tm-grid__row--flash]="row.flash !== 0"
              [class.tm-grid__row--reflash]="row.flash === 2"
              [attr.data-tm-key]="row.rowKey"
              [style.transform]="row.outlierTransform"
            >
              @if (core().rowHeaders()) {
                <div
                  class="tm-grid__rowhdr"
                  role="rowheader"
                  aria-colindex="1"
                  data-tm-rowhdr
                  [attr.data-row]="row.viewIndex"
                  [attr.aria-label]="row.isPlaceholder ? core().newRowLabel() : null"
                  [class.tm-grid__rowhdr--hit]="row.headerHit"
                >
                  {{ row.rowHeaderText }}
                </div>
              }
              @if (core().checkboxColumn()) {
                <div
                  class="tm-grid__checkcell"
                  role="gridcell"
                  data-tm-checkcell
                  [attr.aria-colindex]="core().checkColIndex()"
                  [attr.data-row]="row.viewIndex"
                >
                  <!-- The placeholder row has no checkbox; its chrome cell
                       stays to keep the grid tracks aligned. -->
                  @if (!row.isPlaceholder) {
                    <div
                      class="tm-grid__check"
                      role="checkbox"
                      tabindex="-1"
                      [class.tm-grid__check--on]="row.checked"
                      [attr.aria-checked]="row.checked ? 'true' : 'false'"
                      [attr.aria-label]="core().selectRowLabel()"
                    ></div>
                  }
                </div>
              }
              @for (cell of row.cells; track cell.columnId) {
                <div
                  class="tm-grid__cell"
                  role="gridcell"
                  data-tm-cell
                  [attr.data-row]="row.viewIndex"
                  [attr.data-col]="cell.colIndex"
                  [attr.aria-colindex]="cell.ariaColIndex"
                  [attr.aria-selected]="cell.selected ? 'true' : null"
                  [attr.aria-invalid]="cell.invalid ? 'true' : null"
                  [attr.aria-readonly]="cell.readonly ? 'true' : null"
                  [attr.aria-describedby]="
                    cell.active && cell.invalid && !cell.editing && showErrorBubble()
                      ? core().errorMsgId
                      : null
                  "
                  [tabindex]="cell.active && core().bodyTabStop() ? 0 : -1"
                  [class.tm-grid__cell--active]="cell.active"
                  [class.tm-grid__cell--selected]="cell.fill"
                  [class.tm-grid__cell--error]="cell.invalid"
                  [class.tm-grid__cell--readonly]="cell.readonly"
                  [class.tm-grid__cell--editing]="cell.editing"
                  [class.tm-grid__cell--cut]="cell.inCutRange"
                  [attr.data-tm-cut]="cell.cutEdges || null"
                  [class.tm-grid__cell--find]="cell.findMatch"
                  [class.tm-grid__cell--find-active]="cell.activeFindMatch"
                  [class.tm-grid__cell--hierarchy]="cell.hierarchy"
                  [style.--grid-level]="cell.hierarchy ? cell.level : null"
                  [style.text-align]="cell.align"
                >
                  @if (cell.hierarchy) {
                    <!-- The tree affordance, which the tree grid declares. -->
                    <ng-container
                      [ngTemplateOutlet]="core().treeAffordance()"
                      [ngTemplateOutletContext]="{ $implicit: cell }"
                    />
                  }
                  @if (cell.editing) {
                    <div class="tm-grid__editor" data-tm-editor>
                      <ng-container #editorOutlet />
                      @if (core().draft(); as draft) {
                        <!-- The draft: a plain input that takes the typing
                             until the editing code arrives and the editor
                             mounts with its text. The core sets its value
                             and focuses it. It is never in the tab order:
                             a Tab that commits the draft and leaves the
                             grid must not land on it before it unrenders. -->
                        <input
                          class="tm-grid__draft"
                          data-tm-draft
                          tabindex="-1"
                          autocomplete="off"
                          [attr.dir]="cell.dir"
                          [attr.aria-label]="draft.label"
                          [attr.inputmode]="draft.numeric ? 'decimal' : null"
                          [style.text-align]="cell.align"
                          (compositionstart)="core().onDraftComposition(true)"
                          (compositionend)="core().onDraftComposition(false)"
                        />
                        <tm-spinner class="tm-grid__cell-spin" />
                      }
                    </div>
                  } @else if (cell.displayTemplate; as displayTemplate) {
                    <!-- A consumer's display view is its row's own, keyed by
                         the row: a re-bound row element never hands one row's
                         view, and whatever state it holds, to another row.
                         Tracked by a property, not the item: a new row's
                         view is the point here, not the costly mistake an
                         identity track's warning takes it for. -->
                    @for (keyed of [{ key: row.rowKey }]; track keyed.key) {
                      <ng-container
                        [ngTemplateOutlet]="displayTemplate"
                        [ngTemplateOutletContext]="cell.displayCtx ?? null"
                      />
                    }
                  } @else if (cell.glyphClass; as glyphClass) {
                    <span [class]="glyphClass" aria-hidden="true"></span>
                    <span class="tm-visually-hidden">{{ cell.text }}</span>
                  } @else if (cell.parts; as parts) {
                    <!-- Display parts: isolated runs joined by " - ". -->
                    <span class="tm-grid__text" [attr.dir]="cell.dir">
                      @for (part of parts; track $index) {
                        @if (!$first) { - }
                        <bdi>{{ part }}</bdi>
                      }
                    </span>
                  } @else {
                    <!-- A number's text is its own left-to-right run, so its
                         minus sits at the left in an RTL grid too. -->
                    <span class="tm-grid__text" [attr.dir]="cell.dir">{{ cell.text }}</span>
                  }
                  @if (cell.pending) {
                    <tm-spinner class="tm-grid__cell-spin" />
                  }
                </div>
              }
              @if (core().rowEnd()) {
                <!-- The row-end cell. -->
                <tm-grid-end-cell [core]="core()" [row]="row" />
              }
            </div>
          }
        </div>
        @if (core().coarsePointer()) {
          <!-- Range-selection drag handles (coarse pointers): inside the
               spacer so their measured positions scroll with the rows. They
               come with the deferred chunk, which a coarse pointer asks for
               at once. -->
          @if (deferred(); as parts) {
            <ng-container *ngComponentOutlet="parts.touchHandles; inputs: { core: core() }" />
          }
        }
      </div>
    </div>

    <!-- The navigable headers' hidden hints. -->
    @for (hint of core().headerHints(); track hint.id) {
      <span class="tm-visually-hidden" [id]="hint.id">{{ hint.text }}</span>
    }

    <!-- Loading / empty overlay: a sibling of the scroller (not inside its
         scrolling flow) so it covers the visible viewport regardless of the
         scroll position — inside the scroller it would flow after the
         full-height row spacer and render off-screen while rows are bound. -->
    @if (core().loading()) {
      <div
        class="tm-grid__overlay"
        data-tm-loading
        [style.inset-inline-end.px]="scrollbarInline()"
        [style.inset-block-end.px]="scrollbarBlock()"
      >
        @if (core().loadingDef(); as loadingDef) {
          <ng-container [ngTemplateOutlet]="loadingDef.template" />
        } @else {
          <tm-spinner class="tm-grid__overlay-spinner" />
          <span class="tm-grid__overlay-text">{{ core().loadingText() }}</span>
        }
      </div>
    } @else if (core().showEmpty()) {
      <div
        class="tm-grid__overlay"
        data-tm-empty
        [style.inset-inline-end.px]="scrollbarInline()"
        [style.inset-block-end.px]="scrollbarBlock()"
      >
        @if (core().emptyDef(); as emptyDef) {
          <ng-container [ngTemplateOutlet]="emptyDef.template" />
        } @else {
          <span class="tm-grid__overlay-text">{{ core().emptyText() }}</span>
        }
      </div>
    }

    @if (core().findOpen()) {
      <!-- Outside the scroller: the bar's keys never reach the grid's
           delegated handlers, and the roving-focus effect leaves focus
           alone while it rests here. -->
      <tm-grid-find-bar [core]="core()" />
    }

    @if (core().editable()) {
      <!-- The status bar's fixed band; the bar itself arrives with the
           editing code, which an editable grid loads on demand. Until then
           the band is the recovery's, empty unless that load failed. -->
      <div class="tm-grid__status">
        <ng-container
          *ngComponentOutlet="
            core().statusBar() ?? deferred()?.recovery ?? null;
            inputs: { core: core() }
          "
        />
      </div>
    } @else {
      <!-- Readonly grids have no status bar; the transient clipboard-failure
           notice overlays the grid's block-end edge instead (zero layout shift). -->
      @if (core().transientNotice(); as notice) {
        <div class="tm-grid__notice" data-tm-notice>{{ notice }}</div>
      }
    }

    <!-- The context menu comes with the deferred chunk, which loads once the browser is idle
         after the first render, or at once when the menu is asked for sooner, so its code is
         not part of what a grid's first paint waits for. It hands itself to the core when it
         renders. -->
    @if (deferred(); as parts) {
      <ng-container *ngComponentOutlet="parts.contextMenu; inputs: { core: core() }" />
    }

    <!-- Active-cell error message: a top-layer overlay so errors appearing
         or clearing never shift the grid's (or the page's) layout. The same
         bubble tm-form-field uses, so a cell error and a field error read as
         the same object. Unlike the field's, this one is NOT decoration —
         the cell has no live region of its own, so it carries the tooltip
         role and the active cell's aria-describedby points here. That
         binding is gated on showErrorBubble() with the overlay: detached,
         this element (the id's only carrier) leaves the DOM, and the
         still-rendered cell must not describe itself by a dangling id. -->
    <ng-template
      [cdkConnectedOverlay]="errorAnchored.overlayConfig()"
      [cdkConnectedOverlayOpen]="showErrorBubble()"
      (positionChange)="onErrorPositionChange($event)"
    >
      <!-- Wholly inert: it hangs over the next ROW, and a press meant for
           that cell has to reach it rather than dismissing a bubble first. -->
      <tm-error-popover
        class="tm-grid__error-msg"
        role="tooltip"
        [id]="core().errorMsgId"
        [messages]="errorMessages()"
        [above]="errorPopoverAbove()"
        [selectable]="false"
      />
    </ng-template>
  `,
  // The header row's rules load first, in a sheet of their own: together
  // with the body's they outgrow one component stylesheet's budget.
  styleUrls: ['./grid-header.css', './grid-view.css', './grid-flash.css'],
  host: { class: 'tm-grid-view' },
})
export class ɵTmGridView {
  /** The composition root this view renders from (built by the grid shell). */
  readonly core = input.required<ɵTmGridViewCore>();

  /** The ascending sort indicator: an up arrow. */
  protected readonly sortAscGlyph = SORT_ASC_GLYPH;
  /** The descending sort indicator: a down arrow. */
  protected readonly sortDescGlyph = SORT_DESC_GLYPH;

  /**
   * Whether content scrolls under the row-end column — there is more of it
   * beyond the inline end — which draws the column's hairline.
   */
  protected readonly endOverlap = signal(false);

  /** The select-all checkbox's `aria-checked` value (`mixed` is tri-state). */
  protected readonly checkAllAria = computed(() => {
    const state = this.core().checkAllState();
    return state === 'mixed' ? 'mixed' : state === 'all' ? 'true' : 'false';
  });

  /** Error-overlay placement: below the cell, flipping above. */
  protected readonly errorPositions: ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top' },
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom' },
  ];

  /** The bubble takes a list; a cell reports one message at a time. */
  protected readonly errorMessages = computed(() => [this.core().errorMessage()]);

  /**
   * Whether the errored cell is still inside the scroller's viewport. The
   * bubble is a top-layer overlay, so nothing clips it: scrolled away from
   * its cell it would keep hanging outside the grid, pointing at a row that
   * is no longer there.
   */
  private readonly errorAnchorInView = signal(true);

  /** The bubble shows for an anchored cell that is still on screen. */
  protected readonly showErrorBubble = computed(
    () => this.core().errorAnchor() !== null && this.errorAnchorInView(),
  );

  /**
   * Re-checks the anchor against the scroller's viewport. The sticky header
   * covers the top band, so a cell hidden BEHIND it counts as gone too.
   */
  private measureErrorAnchorInView(): void {
    const anchor = this.core().errorAnchor();
    const scroller = this.scroller()?.nativeElement;
    if (anchor === null || scroller === undefined) {
      return;
    }
    const cell = (anchor as Element).getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    const header = scroller.querySelector('.tm-grid__header')?.getBoundingClientRect();
    const top = header === undefined ? view.top : header.bottom;
    this.errorAnchorInView.set(
      cell.bottom > top &&
        cell.top < view.bottom &&
        cell.right > view.left &&
        cell.left < view.right,
    );
  }

  /**
   * The scroller's own scroll: the core drives virtualization from it, and
   * the bubble re-checks whether the cell it points at is still on screen.
   */
  protected onScrollerScroll(event: Event): void {
    this.core().onScroll(event);
    this.measureErrorAnchorInView();
    this.measureEndOverlap();
  }

  /**
   * Re-measures {@link endOverlap} from the header row: content runs under
   * the row-end column while the last data column's inline end lies past the
   * row-end header's inline start. Geometry rather than scroll metrics,
   * because the reachable scroll range is not always `scrollWidth` less
   * `clientWidth` (a hidden scrollbar keeps its gutter in the client box but
   * not in the scrollport). Only a grid with a row-end column measures.
   */
  private measureEndOverlap(): void {
    const end = untracked(this.core().rowEnd)
      ? this.scroller()?.nativeElement.querySelector('[data-tm-endhdr]')
      : null;
    const last = end?.previousElementSibling;
    if (!end || !last?.hasAttribute('data-tm-colhdr')) {
      this.endOverlap.set(false);
      return;
    }
    const lastBox = last.getBoundingClientRect();
    const endBox = end.getBoundingClientRect();
    this.endOverlap.set(
      this.directionality.value === 'rtl'
        ? lastBox.left < endBox.right - 1
        : lastBox.right > endBox.left + 1,
    );
  }

  /** Set when the overlay flips above the cell, to turn the arrow over. */
  protected readonly errorPopoverAbove = signal(false);

  /**
   * The scrollbars' thickness. The loading / empty layer is a sibling of the
   * scroller covering the whole grid box; left flush against the edge it
   * paints over a classic scrollbar, and the grid looks like it has drawn on
   * its own chrome. Zero on overlay-scrollbar platforms.
   */
  protected readonly scrollbarInline = signal(0);
  protected readonly scrollbarBlock = signal(0);

  /**
   * The overlay reports where it actually landed. A bubble that flipped
   * above the cell must turn its arrow over, or it points at the row below
   * the one it belongs to.
   */
  protected onErrorPositionChange(change: ConnectedOverlayPositionChange): void {
    this.errorPopoverAbove.set(change.connectionPair.overlayY === 'bottom');
  }

  /**
   * The error overlay's shared anchored-overlay wiring. The popover host
   * attaches to THIS component's element, not inline at the origin: inline
   * insertion would place it inside the `role="row"` element, where a
   * tooltip is not an allowed child (axe aria-required-children); the view
   * host keeps token/direction inheritance and the top layer positions it
   * all the same. The message box is statically sized, so no post-attach
   * re-measure is needed.
   */
  private readonly errorOverlay = viewChild(CdkConnectedOverlay);

  /**
   * The view's host element — the box the loading/empty overlay is inset
   * against, and the error popover's top-layer host.
   */
  private readonly hostElement = inject(ElementRef).nativeElement as HTMLElement;
  /** The reading direction, which decides which edge of a header is its inline end. */
  private readonly directionality = inject(Directionality);

  protected readonly errorAnchored = tmCreateAnchoredOverlay({
    overlay: () => this.errorOverlay(),
    origin: () => this.core().errorAnchor(),
    positions: this.errorPositions,
    popoverHost: { type: 'parent', element: this.hostElement },
    // The anchor is written from an afterRender effect and only reaches
    // CDK on the NEXT change detection, so the re-measure has to cross a
    // pass boundary — measuring in the same pass reads the old origin.
    remeasure: 'afterNextRender',
  });

  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly editorOutlet = viewChild('editorOutlet', { read: ViewContainerRef });
  /** Loads the deferred chunk. */
  private readonly loadDeferred = inject(ɵTM_GRID_DEFERRED);
  /** Keeps the app unstable while the deferred chunk loads, as a deferred block does. */
  private readonly pendingTasks = inject(PendingTasks);
  /** The deferred parts, once their chunk has arrived. */
  protected readonly deferred = signal<ɵTmGridDeferredParts | null>(null);
  /** Whether the deferred chunk is loading or has arrived. */
  private deferredRequested = false;
  /** Whether the view is destroyed, after which nothing loads. */
  private destroyed = false;

  /**
   * Measures the loading/empty overlay's trailing insets, only while a
   * layer is actually up. offsetWidth - clientWidth is BOTH borders plus
   * the scrollbar, and the overlay's leading edges already sit INSIDE the
   * border (grid-view.css) — so the trailing inset keeps ONE border-width,
   * not two. The block inset is measured against the HOST's bottom edge:
   * on an editable grid the status bar sits between the scroller and that
   * edge, and the overlay must stop above the scrollbar, not partway into
   * the status bar.
   */
  private measureOverlayInsets(): void {
    const core = this.core();
    const scroller = this.scroller()?.nativeElement;
    if (scroller === undefined || (!core.loading() && !core.showEmpty())) {
      return;
    }
    const border = Number.parseFloat(getComputedStyle(scroller).borderTopWidth) || 0;
    this.scrollbarInline.set(scroller.offsetWidth - scroller.clientWidth - border);
    this.scrollbarBlock.set(
      this.hostElement.getBoundingClientRect().bottom -
        scroller.getBoundingClientRect().top -
        border -
        scroller.clientHeight,
    );
  }

  /**
   * Loads the deferred chunk once. A failed load drops the menu open the
   * core holds for it, and the next request (the next right-click or
   * long-press) loads again. The recovery of the editing code is in this
   * chunk, so while entity text waits the view loads that code again itself.
   */
  private requestDeferred(): void {
    if (this.deferredRequested || this.destroyed) {
      return;
    }
    this.deferredRequested = true;
    const done = this.pendingTasks.add();
    void this.loadDeferred()
      .finally(done)
      .then(
        (parts) => {
          if (!this.destroyed) {
            this.deferred.set(parts);
          }
        },
        () => {
          this.deferredRequested = false;
          if (!this.destroyed) {
            const core = untracked(this.core);
            core.menuLoadFailed();
            if (untracked(core.pendingCount) > 0) {
              // A failure asks for this chunk again (see the effect below); a load that runs, or the
              // code in place, makes this nothing.
              setTimeout(() => core.loadEditing(), EDITING_RETRY);
            }
          }
        },
      );
  }

  constructor() {
    // The error anchor moves from cell to cell WHILE the overlay stays
    // attached (arrowing between two invalid cells). CDK re-applies a
    // position only when its dedicated `origin` INPUT changes; an
    // object-form config updates the strategy's origin without
    // re-applying it, so the box would keep the first cell's screen
    // position while only its text swapped. The helper's
    // `afterNextRender` strategy defers the measure past the change
    // detection that hands CDK the new origin.
    afterRenderEffect(() => {
      const anchor = this.core().errorAnchor();
      untracked(() => {
        if (anchor !== null) {
          // A fresh anchor is on screen by construction (the grid scrolled
          // it into view to activate it); measure anyway rather than assume.
          this.measureErrorAnchorInView();
          this.errorAnchored.reanchor();
        }
      });
    });

    afterRenderEffect(() => {
      const core = this.core();
      const scroller = this.scroller();
      if (scroller !== undefined) {
        untracked(() => core.attachScroller(scroller.nativeElement));
      }
    });
    // The editing cell's outlet exists only while a session renders; the
    // core forces that render synchronously and mounts right after (see
    // ɵTmGridCore.openEditor) — this effect only keeps the reference fresh.
    afterRenderEffect(() => {
      const core = this.core();
      const outlet = this.editorOutlet();
      untracked(() => core.attachEditorOutlet(outlet ?? null));
    });
    // The deferred chunk: at once when the menu is asked for (a right-click, a long-press or the
    // Menu key before it arrived), the pointer is coarse (the handles show with a selection) or the
    // editing code failed to load (its recovery is there), else once the browser is idle after the first render.
    // Text that starts to wait for that code asks again too.
    effect(() => {
      const core = this.core();
      core.pendingCount();
      if (core.menuWanted() || core.coarsePointer() || core.editingFailure() !== null) {
        untracked(() => this.requestDeferred());
      }
    });
    afterNextRender(() => {
      const idle = (run: () => void): unknown =>
        typeof requestIdleCallback === 'function' ? requestIdleCallback(run) : setTimeout(run);
      idle(() => this.requestDeferred());
    });
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    // Measured after render so the scroller has its final box, re-running
    // when a layer goes up or the scroller arrives.
    afterRenderEffect(() => {
      const core = this.core();
      core.loading();
      core.showEmpty();
      this.scroller();
      untracked(() => this.measureOverlayInsets());
    });
    // Re-measured whenever the scroller's box changes: a window resize can
    // toggle a scrollbar while a layer is up without any signal changing,
    // and content-box observation sees both outer resizes and a scrollbar
    // appearing or disappearing.
    // The header row is observed too: its box grows and shrinks with the
    // column tracks (a resize, a column added), which changes how much of
    // the content hides past the row-end column without moving the scroller.
    effect((onCleanup) => {
      const scroller = this.scroller()?.nativeElement;
      if (scroller === undefined) {
        return;
      }
      const observer = new ResizeObserver(() => {
        this.measureOverlayInsets();
        this.measureEndOverlap();
      });
      observer.observe(scroller);
      const header = scroller.querySelector('.tm-grid__header');
      if (header !== null) {
        observer.observe(header);
      }
      onCleanup(() => observer.disconnect());
    });
    // The row-end column arriving or leaving re-measures its hairline.
    afterRenderEffect(() => {
      this.core().rowEnd();
      this.core().columnModel();
      untracked(() => this.measureEndOverlap());
    });
    // A live direction flip re-lays the grid, but an already-open overlay
    // keeps the inline offset the CDK measured against the OLD side, so the
    // cell's error bubble stays on the edge it opened against.
    const directionChange = this.directionality.change.subscribe(() =>
      this.errorAnchored.reanchor(),
    );
    inject(DestroyRef).onDestroy(() => directionChange.unsubscribe());
  }
}
