// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { LocationStrategy, NgComponentOutlet, NgTemplateOutlet } from '@angular/common';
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
  inject,
  Injector,
  type OnInit,
  reflectComponentType,
  signal,
  untracked,
  viewChild,
  ViewContainerRef,
  ViewEncapsulation,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TM_BREAKPOINTS } from '@tellma/core-ui';
import { TmBadge } from '@tellma/core-ui/badge';
import { TmButton } from '@tellma/core-ui/button';
import { TmCard } from '@tellma/core-ui/card';
import { TmIcon, TmIconRegistry } from '@tellma/core-ui/icon';
import { TmPageHeader } from '@tellma/core-ui/page-header';
import { TmProgressBar } from '@tellma/core-ui/progress';
import { TmSkeleton } from '@tellma/core-ui/skeleton';
import { TmTooltip } from '@tellma/core-ui/tooltip';
import {
  type TmApiError,
  type TmDetailsLayoutAction,
  TmDisplayName,
  TmEntities,
  type TmEntityActionDeclaration,
  type TmJsonObject,
  TmLocalization,
  TmPageActions,
  type TmPageActionInput,
  TmTelemetry,
  TmTitleStrategy,
  TmUrls,
  ɵtmScrollReach,
} from '@tellma/core';
import ChevronDown from 'lucide/dist/esm/icons/chevron-down.mjs';
import CircleCheck from 'lucide/dist/esm/icons/circle-check.mjs';
import CircleOff from 'lucide/dist/esm/icons/circle-off.mjs';
import Pencil from 'lucide/dist/esm/icons/pencil.mjs';
import Plus from 'lucide/dist/esm/icons/plus.mjs';
import RefreshCw from 'lucide/dist/esm/icons/refresh-cw.mjs';
import X from 'lucide/dist/esm/icons/x.mjs';

import { TmDetailsActions } from './tm-details-actions';
import { TmDetailsController } from './tm-details-controller';
import { TmDetailsNotice } from './tm-details-notice';
import { TmPageActionBar } from './tm-page-action-bar';
import { type ɵTmPageActionBarHost, ɵTM_PAGE_ACTION_BAR_HOST } from './tm-page-action-bar-host';

// The details page's frame (spec 0031 §5.1–§5.3, §10.1): the header's two
// rows (the crumb, the title and the badges; the toolbar), the body band
// with its progress bar and status strip, the layout in the record's own
// injector or the read's error state, and the one polite status region. It
// registers the page actions the toolbar's buttons are views of; the
// record's own actions, their promoted buttons and the Actions menu load in
// a deferred block just after the first frame; if they cannot load, New
// stays on the toolbar and the menu's trigger says why it is off. The band
// lays the layout's cards out (half cards pair from md) beside the layout's
// aside, a sticky column from lg; its rules reach the layout's own
// elements, so the frame is not encapsulated and every selector is
// namespaced under .tm-details. It follows the band's and each scroller's
// offsets as the user scrolls, so a record the tab remembers returns where
// it was left (spec 0031 §13). A record opened from a search page shows its
// pager at the trailing group's end (spec 0031 §12). In the picker's modal
// (spec 0031 §15) it draws no header, since the modal's title and footer
// stand for it, and its band takes the height the modal's body bounds. A
// page hatch (spec 0031 §3.7) fills the band as the whole body region, with
// the route's query as its inputs; under the compact header (spec 0031
// §5.4) the title row ends in the page's action bar, the hatch's header band
// wraps below it, and there is no toolbar row and no pager.

/** The icons the frame draws, registered when it first renders. */
const ICONS = {
  'chevron-down': ChevronDown,
  'circle-check': CircleCheck,
  'circle-off': CircleOff,
  pencil: Pencil,
  plus: Plus,
  'refresh-cw': RefreshCw,
  x: X,
};

/** Counts the frames, so each title gets its own id. */
let nextFrame = 0;

/**
 * The details host's seam for its action bar: the More actions menu the
 * record's actions supply in their groups; Save and Cancel hidden while the
 * record is in view mode, where they stay registered, disabled; and Refresh
 * hidden in edit and create modes, as the toolbar hides it.
 *
 * @returns The seam.
 */
function tmDetailsBarHost(): ɵTmPageActionBarHost {
  const controller = inject(TmDetailsController);
  return {
    menu: signal(null),
    hidden: computed(() => {
      const kind = controller.source().kind;
      if (controller.mode() === 'view') {
        return new Set([`${kind}.save`, `${kind}.cancel`]);
      }
      // Spec 0031 §5.2: Refresh, the host's or under refresh: 'page' the hatch's own, shows in view mode only.
      return new Set([`${kind}.refresh`, controller.ɵrefreshId() ?? `${kind}.refresh`]);
    }),
  };
}

/** The details page's header, band and status, over the host's state. Internal: the routed host and the source page render it. */
@Component({
  selector: 'tm-details-frame',
  imports: [
    NgComponentOutlet,
    NgTemplateOutlet,
    RouterLink,
    TmBadge,
    TmButton,
    TmCard,
    TmDetailsActions,
    TmDetailsNotice,
    TmDisplayName,
    TmIcon,
    TmPageActionBar,
    TmPageHeader,
    TmProgressBar,
    TmSkeleton,
    TmTooltip,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  template: `
    <!-- Rows 1 and 2: the header; in the picker's modal, the modal's title and footer stand for it. -->
    @if (!picker) {
      <!-- New as the toolbar renders it: from lg, and below it too when the Actions menu that would hold it cannot load. -->
      <ng-template #createButton>
        @if (controller.createReason(); as reason) {
          <!-- A refused New is a button that says why: a link cannot be disabled. -->
          <button tmButton class="tm-details__create" type="button" [disabledReason]="reason" [attr.aria-label]="wide() ? null : text('create')">
            <tm-icon name="plus" />
            @if (wide()) {
              {{ text('create') }}
            }
          </button>
        } @else if (wide()) {
          <a tmButton class="tm-details__create" [attr.href]="createHref()" (click)="create($event)"><tm-icon name="plus" />{{ text('create') }}</a>
        } @else {
          <a tmButton class="tm-details__create" [attr.href]="createHref()" [attr.aria-label]="text('create')" [tmTooltip]="text('create')" (click)="create($event)">
            <tm-icon name="plus" />
          </a>
        }
      </ng-template>
      <ng-template #recordActions>
        <!-- The record's actions, the promoted buttons and the Actions menu: their code loads just after the first
             frame, which holds their places with disabled buttons of the same geometry: one per action the
             declaration promotes (from lg, labelled as the toolbar labels it), then the Actions trigger. One block
             serves both headers: the toolbar renders it, and under the compact header, which has no toolbar, it
             renders after the header and draws nothing, while the actions still register for the action bar, the
             shortcuts and the assistant. -->
        @defer (on immediate) {
          <tm-details-actions [width]="width()" />
        } @placeholder {
          <!-- A settings page has record actions only when it registers its own, so no place is held for the menu. -->
          @if (mode() === 'view' && !compact() && !settings()) {
            @if (lg()) {
              @for (action of promoted(); track action.name) {
                <button tmButton class="tm-details__promoted" type="button" disabled [attr.aria-label]="action.label()">
                  @if (action.declaration?.icon; as icon) {
                    <tm-icon [name]="icon" />
                  }
                  @if (wide() || !action.declaration?.icon) {
                    {{ action.label() }}
                  }
                </button>
              }
            }
            <button tmButton class="tm-details__actions" type="button" disabled>{{ text('actions') }}<tm-icon name="chevron-down" /></button>
          }
        } @error {
          <!-- Their code could not load (offline, or a deploy replaced it): below lg New stays on the toolbar, since
               the menu that holds it there cannot open, and the trigger says why it is disabled. -->
          @if (mode() === 'view' && !compact() && !settings()) {
            @if (creates() && !lg()) {
              <ng-container [ngTemplateOutlet]="createButton" />
            }
            <button tmButton class="tm-details__actions" type="button" [disabledReason]="offlineReason()">{{ text('actions') }}<tm-icon name="chevron-down" /></button>
          }
        }
      </ng-template>
      <tm-page-header>
        <!-- The crumb: the entity's list. -->
        @if (crumb(); as back) {
          <a tmPageBack class="tm-details__crumb" [routerLink]="back.url">{{ back.label() }}</a>
        }
        <!-- The title: the record's display name, the new record's label, or a skeleton while unknown. -->
        <h1 tmPageTitle class="tm-details__title" [id]="titleId">
          @if (controller.title().parts; as parts) {
            <tm-display-name [parts]="parts" />
          } @else if (controller.title().text) {
            {{ controller.title().text }}
          } @else {
              <tm-skeleton class="tm-details__title-skeleton" width="14rem" />
          }
        </h1>
        <!-- The badges, each in a box of its own: Active or Inactive, the layout's extras, then Unsaved changes. -->
        @if (activity(); as state) {
          <span tmPageTitleExtra class="tm-details__badge">
            @if (state === 'loading') {
              <tm-skeleton width="4.5rem" />
            } @else if (state === 'active') {
              <tm-badge tone="success" icon="circle-check">{{ text('active') }}</tm-badge>
            } @else {
              <tm-badge tone="neutral" icon="circle-off">{{ text('inactive') }}</tm-badge>
            }
          </span>
        }
        <!-- The layout's title extras, after Active, each in a box of its own. -->
        @for (extra of controller.record()?.titleExtras() ?? []; track extra) {
          <span tmPageTitleExtra class="tm-details__badge"><ng-container [ngTemplateOutlet]="extra" /></span>
        }
        @if (mode() !== 'view') {
          <!-- Always the last badge, kept in edit and create mode and shown while dirty: its hidden box ends the row,
               where it leaves no gap between badges, and the first keystroke moves nothing. -->
          <span tmPageTitleExtra class="tm-details__badge" [class.tm-details__badge--hidden]="!dirty()">
            <tm-badge tone="warning" dot>{{ text('unsaved') }}</tm-badge>
          </span>
        }

        <!-- The layout's header end leads the title row's end slot, its own elements the slot's items, so while it draws
             nothing it takes no gap; the slot packs toward the row's end, so its arrival moves nothing drawn. -->
        @if (controller.record()?.headerEnd(); as end) {
          <ng-container ngProjectAs="[tmPageHeaderEnd]" [ngTemplateOutlet]="end" />
        }
        <!-- The compact header (spec 0031 §5.4): the page's action bar ends the title row, and the hatch's band
             wraps below it; each block has one root, which the header projects by its selector. -->
        @if (compact()) {
          <tm-page-action-bar tmPageHeaderEnd />
        }
        @if (headerBand(); as band) {
          <ng-container ngProjectAs="[tmPageHeaderBand]" [ngTemplateOutlet]="band" />
        }

        <!-- Row 2, leading: Edit, New and the Actions menu in view mode; Save and Cancel in edit and create mode. -->
        @if (!compact()) {
          <div tmPageToolbar class="tm-details__group">
            @if (writes()) {
              @if (mode() === 'view') {
                <!-- A hatch that edits on its own route has no Edit here (spec 0031 §3.7). Narrower than sm, Edit is
                     its icon alone, named by its label, so the toolbar fits a phone. One element at every width, so
                     the focus Save and Cancel return to it survives the header's first measure. -->
                @if (!page().edit) {
                  <button
                    #editButton
                    tmButton
                    class="tm-details__edit"
                    type="button"
                    variant="primary"
                    [disabled]="!editEnabled() && !controller.editReason()"
                    [disabledReason]="controller.editReason()"
                    [pending]="running().has(ids().edit)"
                    [attr.aria-label]="sm() ? null : text('edit')"
                    (click)="invoke(ids().edit)"
                  >
                    <tm-icon name="pencil" />
                    @if (sm()) {
                      {{ text('edit') }}
                    }
                  </button>
                }
                <!-- Below lg, New moves into the Actions menu's first group (spec 0031 §5.2). -->
                @if (creates() && lg()) {
                  <ng-container [ngTemplateOutlet]="createButton" />
                }
              } @else {
                <button
                  tmButton
                  class="tm-details__save"
                  type="button"
                  variant="primary"
                  [disabled]="!saveEnabled() && !running().has(ids().save)"
                  [pending]="running().has(ids().save)"
                  (click)="invoke(ids().save)"
                >
                  {{ text('save') }}
                </button>
                @if (wide()) {
                  <button tmButton class="tm-details__cancel" type="button" [disabled]="controller.busy()" (click)="invoke(ids().cancel)">
                    <tm-icon name="x" />{{ text('cancel') }}
                  </button>
                } @else {
                  <button
                    tmButton
                    class="tm-details__cancel"
                    type="button"
                    [disabled]="controller.busy()"
                    [attr.aria-label]="text('cancel')"
                    [tmTooltip]="text('cancel')"
                    (click)="invoke(ids().cancel)"
                  >
                    <tm-icon name="x" />
                  </button>
                }
              }
            }
            <ng-container [ngTemplateOutlet]="recordActions" />
          </div>
        }
        <!-- Row 2, trailing: Refresh in view mode, then the pager's place, packed to the inline end; while the pager's
             code loads, Refresh waits for it, so the group appears whole. Refresh is a view of the host's refresh, or
             of a hatch's own under refresh: 'page' (spec 0031 §3.7), in the same place. -->
        @if (!compact()) {
          <div tmPageToolbarEnd class="tm-details__group">
            @if (mode() === 'view' && !pagerLoading() && refresh(); as action) {
              <button
                tmButton
                class="tm-details__refresh"
                type="button"
                variant="ghost"
                [disabled]="!action.enabled()"
                [attr.aria-label]="text('refresh')"
                [tmTooltip]="text('refresh')"
                (click)="invoke(action.id)"
              >
                <tm-icon name="refresh-cw" />
              </button>
            }
            <!-- Narrower than sm the pager is not drawn: the toolbar has no room for it on a phone, where the list is
                 a step back away. -->
            <span class="tm-details__pager">
              @if (sm() && paging(); as pager) {
                <ng-container *ngComponentOutlet="pager.component; inputs: { paging: pager }" />
              }
            </span>
          </div>
        }
      </tm-page-header>
      <!-- Under the compact header, which has no toolbar, the record's actions render after it and draw nothing. -->
      @if (compact()) {
        <ng-container [ngTemplateOutlet]="recordActions" />
      }
    }

    <!-- Row 3: the band, under the progress bar and the status strip, which overlay its top edge. -->
    <div class="tm-details__body">
      <!-- The bar runs over a held record, and from New's click until the create page replaces this one, so New
           changes the screen in its click's frame however long the router takes to get there. -->
      <tm-progress-bar class="tm-details__bar" [active]="controller.holding() || running().has(ids().create)" [label]="text('loading')" />
      <div class="tm-details__strip">
        @if (controller.summary(); as summary) {
          <!-- A failed Save's error summary, first in the strip's order. -->
          <ng-container *ngComponentOutlet="summary.component; inputs: summary.inputs" />
        } @else if (controller.refreshFailure()) {
          <!-- A refresh that failed under the edit: the edit stays, and the strip says so. -->
          <p class="tm-details__notice" role="alert">{{ text('refreshFailed') }}</p>
          <button tmButton class="tm-details__retry" type="button" variant="ghost" size="sm" (click)="controller.refresh()">{{ text('retry') }}</button>
        } @else if (controller.notice(); as notice) {
          <!-- A restored draft's, a child-row link's or the step-up notice, whose code loads with the first one. -->
          @defer (on immediate) {
            <tm-details-notice [text]="notice" (dismissed)="controller.dismissNotice()" />
          }
        }
      </div>
      <!-- The band is a region labelled by the title (spec 0031 §5.3). A title drawn as its skeleton names nothing, and
           a section with no name is no region, so until the title has a name or a text the band is named "Loading". -->
      <section #band class="tm-details__band" [class.tm-details__band--hatch]="page().hatch" [attr.aria-labelledby]="picker || untitled() ? null : titleId" [attr.aria-label]="!picker && untitled() ? text('loading') : null" [attr.aria-busy]="controller.loud() ? 'true' : null">
        @if (controller.status() === 'error') {
          <!-- The read's error state, with its way out to the list. -->
          <ng-container #errorSlot />
        } @else if (controller.record(); as record) {
          @if (page().hatch) {
            <!-- A page hatch: the whole body region, in the record's own injector, with the route's query as its inputs. -->
            <div class="tm-details__hatch">
              @if (controller.layout(); as layout) {
                <ng-container *ngComponentOutlet="layout; injector: record.injector; inputs: hatchInputs()" />
              }
            </div>
          } @else {
            <div class="tm-details__columns" [class.tm-details__columns--aside]="record.aside() !== null">
              <!-- The main column: the layout, in the record's own injector, whose cards are the column's grid items; a re-key renders a fresh one. -->
              <div class="tm-details__main">
                <div class="tm-details__cards">
                  @if (controller.layout(); as layout) {
                    <ng-container *ngComponentOutlet="layout; injector: record.injector" />
                  }
                </div>
              </div>
              <!-- The layout's aside: a sticky column at the inline end from lg up, a card after the main cards below. -->
              @if (record.aside(); as aside) {
                <aside #aside class="tm-details__aside" [attr.aria-label]="aside.title() || text('aside')">
                  <tm-card [heading]="aside.title() || undefined" flush>
                    <div class="tm-details__aside-body"><ng-container [ngTemplateOutlet]="aside.template" /></div>
                  </tm-card>
                </aside>
              }
            </div>
          }
        }
      </section>
    </div>

    <!-- The page's one polite status region. -->
    <div class="tm-details__live" role="status">{{ live() }}</div>
  `,
  styles: `
    /* The frame fills the shell's main and splits it into the header and the band. */
    .tm-details {
      display: flex;
      flex-direction: column;
      block-size: 100%;
      min-block-size: 0;
    }

    /* In the picker's modal: a flex item of the page's column, which the modal's body bounds, so the band's height is
       definite: a size container takes none from its content. The body has no padding, so the band's grey, its
       padding and its rule run to the modal's edges as they run to the page's, and the status strip overlays the
       band's padding, never a card's fields. */
    .tm-details--picker {
      flex: 1 1 auto;
      block-size: auto;
    }

    /* A compact header, as the search page's: its controls are all small, so each row is their height and the
       padding is tighter, 84 px for both rows, the same height as the search page's; the toolbar's buttons and
       the pager read at 12 px. */
    .tm-details tm-page-header {
      --tm-page-header-row-size: var(--field-height-sm);
      --page-header-padding-y: var(--space-2);
      --page-header-padding-narrow: var(--space-2) var(--page-header-padding-x);
      --button-font-size-sm: var(--text-xs);
    }

    .tm-details tm-page-header tm-pager {
      --field-font-size-sm: var(--text-xs);
    }

    /* The crumb reads as the list page's title, in its size and weight and at its place, so the entity's plural
       label stays put from the list to a record. The selector outweighs the page header's own for its crumb link. */
    .tm-details .tm-page-header [tmPageBack].tm-details__crumb {
      font-size: var(--page-header-title-font-size);
      font-weight: var(--weight-semibold);
      line-height: var(--page-header-title-line-height);
    }

    /* The title's placeholder sits on the title's line, so the h1 keeps one full line's height until the title lands. Its
       selector outweighs the skeleton's own encapsulated line display (its shape attribute and its host attribute), which
       would make the h1 as short as its bar. */
    h1 .tm-details__title-skeleton[data-shape] {
      display: inline-flex;
      vertical-align: middle;
    }

    /* A badge's box keeps its place while its badge hides, so the title row never moves. A layout's own element
       in the box, such as a badge's component, is a flex box too, so its badge stands centred on the row as the
       frame's own do rather than on a text line's baseline. */
    .tm-details__badge,
    .tm-details__badge > * {
      display: inline-flex;
      align-items: center;
    }

    .tm-details__badge--hidden {
      visibility: hidden;
    }

    /* Each toolbar group's buttons are items of its slot's own row. */
    .tm-details__group {
      display: contents;
    }

    /* The pager's place: a flex box, so the pager stands centred on the row beside Refresh rather than on a text
       line's baseline. With no pager, or one that is not drawn, it is gone, gap and all, so Refresh ends the row. */
    .tm-details__pager {
      display: inline-flex;
      align-items: center;
    }

    .tm-details__pager:empty,
    .tm-details__pager:has(> .tm-details-pager--hidden) {
      display: none;
    }

    /* The band fills the rest of the page and scrolls on its own. */
    .tm-details__body {
      position: relative;
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      min-block-size: 0;
    }

    .tm-details__bar {
      position: absolute;
      z-index: 2;
      inset-block-start: 0;
      inset-inline: 0;
    }

    /* The status strip: one row over the band's top, taking no space; empty, it is not drawn. */
    .tm-details__strip {
      position: absolute;
      z-index: 1;
      inset-block-start: 0;
      inset-inline: 0;
      display: flex;
      align-items: center;
      block-size: 36px;
      background: var(--surface-card);
      box-shadow: var(--shadow-xs);
    }

    .tm-details__strip:empty {
      display: none;
    }

    .tm-details__notice {
      flex: 1 1 auto;
      margin: 0;
      padding-inline: var(--page-header-padding-x);
      overflow: hidden;
      color: var(--text-body);
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* The band: a size container, so the aside can be as tall as its visible height. Its top padding is the status
       strip's height, so a notice or an error summary overlays only the padding, never the first card, and no box
       moves when one shows. */
    .tm-details__band {
      --tm-details-band-padding: var(--page-header-padding-x);
      --tm-details-strip-size: 36px;

      container: tm-details-band / size;
      /* The containing block of what the content hides from sight, such as a field's error region: without it those
         boxes escape the band's scrolling and lengthen the document, which then scrolls to an empty area. */
      position: relative;
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      gap: 10px;
      min-block-size: 0;
      padding: var(--tm-details-band-padding);
      padding-block-start: max(var(--tm-details-band-padding), var(--tm-details-strip-size));
      overflow: auto;
      border-block-start: var(--border-width) solid var(--border-subtle);
      background: var(--surface-subtle);
      scroll-padding-block-start: var(--tm-details-strip-size);
      scrollbar-gutter: stable;
    }

    /* As a tab stop, which it is only while it scrolls with nothing in it the keyboard reaches, the band shows the
       keyboard's focus inside its edge. */
    .tm-details__band:focus-visible {
      outline: var(--focus-ring-width) solid var(--focus-ring-color);
      outline-offset: calc(-1 * var(--focus-ring-width));
    }

    /* Narrower than sm: a 44 px strip and 10 px padding. */
    @media (width < 576px) {
      .tm-details__strip {
        block-size: 44px;
      }

      .tm-details__band {
        --tm-details-band-padding: var(--page-header-padding-narrow);
        --tm-details-strip-size: 44px;
      }
    }

    /* A page hatch is the whole body region: the band holds it unpadded, at least as tall as the band's visible
       height, and scrolls it when it is taller. */
    .tm-details__band.tm-details__band--hatch {
      --tm-details-band-padding: 0;

      padding-block-start: 0;
    }

    .tm-details__hatch {
      display: flex;
      flex: 1 0 auto;
      flex-direction: column;
      min-inline-size: 0;
    }

    .tm-details__hatch > * {
      flex: 1 0 auto;
      min-inline-size: 0;
    }

    /* The columns: the main one, then the aside below it, or beside it from lg. */
    .tm-details__columns {
      display: grid;
      flex: none;
      grid-template-columns: minmax(0, 1fr);
      gap: 10px;
      align-items: start;
    }

    .tm-details__main {
      min-inline-size: 0;
      container-type: inline-size;
    }

    /* The cards: they stack; half cards pair up while the column is at least md wide. */
    .tm-details__cards {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 10px;
    }

    /* The layout's own element takes no box: its children are the column's grid items. */
    .tm-details .tm-details__cards > * {
      display: contents;
    }

    .tm-details__cards > * > *,
    .tm-details__cards .tm-details-card {
      grid-column: 1 / -1;
    }

    @container (width >= 768px) {
      .tm-details__cards {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }

      .tm-details__cards .tm-details-card--half {
        grid-column: auto;
      }
    }

    .tm-details__aside-body {
      padding: var(--card-body-padding);
    }

    /* From lg: the aside is a column of its own, 272 px (320 px from xxl), sticky and as tall as the band's visible height. */
    @container tm-details-band (width >= 992px) {
      .tm-details__columns--aside {
        grid-template-columns: minmax(0, 1fr) 272px;
      }

      .tm-details__aside {
        position: sticky;
        inset-block-start: 0;
        max-block-size: 100cqb;
        overflow: auto;
      }
    }

    @container tm-details-band (width >= 1440px) {
      .tm-details__columns--aside {
        grid-template-columns: minmax(0, 1fr) 320px;
      }
    }

    /* Read by assistive technology, never drawn. */
    .tm-details__live {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  `,
  host: { class: 'tm-details', '[class.tm-details--picker]': 'picker' },
  // The action bar's seam: the record's actions supply the More actions menu in its groups, and Save and Cancel
  // show only while the record is edited (spec 0031 §5.4).
  providers: [{ provide: ɵTM_PAGE_ACTION_BAR_HOST, useFactory: tmDetailsBarHost }],
})
export class TmDetailsFrame implements OnInit {
  readonly #injector = inject(Injector);
  readonly #l10n = inject(TmLocalization);
  readonly #urls = inject(TmUrls);
  readonly #entities = inject(TmEntities);
  readonly #actions = inject(TmPageActions);

  /** The host's state. */
  protected readonly controller: TmDetailsController<TmJsonObject> = inject(TmDetailsController);

  /** The title's id, which labels the band. */
  protected readonly titleId = `tm-details-title-${nextFrame++}`;

  /** Whether the frame is the picker's Create or Edit page, in its modal: no header, and no document title. */
  protected readonly picker = this.controller.picker !== null;

  /** Whether the title names nothing yet: it is drawn as its skeleton, with neither a name nor a text. */
  protected readonly untitled = computed(() => {
    const title = this.controller.title();
    return !(title.parts || title.text);
  });

  /** The page hatch's shape: whether the layout is one, and whether it edits and refreshes itself. */
  protected readonly page = this.controller.ɵpage;

  // Spec 0031 §5.4.
  /** Whether the header is the compact one: one title row ending in the action bar, and the hatch's band. */
  protected readonly compact = computed(() => this.page().compact);

  /** The hatch's header band under the compact header, or `null` for none. */
  protected readonly headerBand = computed(() => (this.compact() ? (this.controller.record()?.headerBand() ?? null) : null));

  /**
   * The page action the toolbar's Refresh is a view of, with its id and
   * whether it may run: the host's own, or a hatch's own under
   * `refresh: 'page'`; `null` while there is none.
   */
  protected readonly refresh = computed(() => {
    const id = this.controller.ɵrefreshId();
    if (id === null) {
      return null;
    }
    const action = this.controller.actions().find((candidate) => candidate.id === id);
    return { id, enabled: action?.enabled ?? this.#viewing };
  });

  // Spec 0031 §3.7: the route's query reaches a hatch's inputs.
  /** A hatch's inputs: the route's query parameters it declares as inputs. */
  protected readonly hatchInputs = computed(() => {
    const layout = this.controller.layout();
    const declared = new Set(layout === null ? [] : (reflectComponentType(layout)?.inputs.map((input) => input.templateName) ?? []));
    return Object.fromEntries(Object.entries(this.controller.ɵquery()).filter(([name]) => declared.has(name)));
  });

  /** The pager of a record opened from a search page, once its chunk has loaded; `null` otherwise. */
  protected readonly paging = this.controller.ɵpaging.asReadonly();

  /** Whether the pager's chunk is loading, which holds Refresh back. */
  protected readonly pagerLoading = computed(() => this.controller.ɵpagerState() === 'loading');

  /** The page actions' ids: `details.*` on an entity's page, `settings.*` on a settings page. */
  protected readonly ids = computed(() => {
    const prefix = this.controller.source().kind;
    return { edit: `${prefix}.edit`, create: `${prefix}.create`, save: `${prefix}.save`, cancel: `${prefix}.cancel`, refresh: `${prefix}.refresh` };
  });

  /** The ids being invoked, which the buttons show busy. */
  protected readonly running = this.#actions.running;

  /** The header's width, which labels the buttons and which the record's actions lay theirs out by; wide until measured. */
  protected readonly width = signal(Number.POSITIVE_INFINITY);

  /** Whether every button is labelled: the header reaches `xl`. */
  protected readonly wide = computed(() => this.width() >= TM_BREAKPOINTS.xl);

  /** Whether Edit is labelled and the pager drawn: the header reaches `sm`; below it, Edit is its icon alone. */
  protected readonly sm = computed(() => this.width() >= TM_BREAKPOINTS.sm);

  /** Whether New stays on the toolbar: the header reaches `lg`; below it, New is in the Actions menu. */
  protected readonly lg = computed(() => this.width() >= TM_BREAKPOINTS.lg);

  /**
   * The entity's actions its declaration promotes to the toolbar, in the
   * declaration's order as the toolbar shows them, whose places the first
   * frame holds until the record's actions load.
   */
  protected readonly promoted = computed(() => {
    if (this.settings()) {
      return [];
    }
    const { declaration, actions } = this.controller.descriptor();
    const entries = declaration['actions'];
    const names = Array.isArray(entries) ? (entries as readonly TmEntityActionDeclaration<string>[]).filter((entry) => entry.button === true).map((entry) => entry.name) : [];
    return names.flatMap((name) => actions.filter((action) => action.name === name));
  });


  /** The band, which scrolls the record's cards. */
  protected readonly band = viewChild<ElementRef<HTMLElement>>('band');

  /** The aside column, while the layout has an aside. */
  protected readonly asideElement = viewChild<ElementRef<HTMLElement>>('aside');

  /** The read's error state's slot. */
  protected readonly errorSlot = viewChild('errorSlot', { read: ViewContainerRef });

  /** The Edit button, which Cancel and Save focus. */
  protected readonly editButton = viewChild<ElementRef<HTMLButtonElement>>('editButton');

  /** Counts the error state's renders, so a superseded one is dropped. */
  #errorRun = 0;

  /** The strings the frame shows, by key under `tm.details`. */
  protected readonly text: (key: string) => string = (key) => this.#l10n.ɵtext(`tm.details.${key}`)();

  /** The record's mode. */
  protected readonly mode = this.controller.mode;

  /** Whether the working copy has changes. */
  protected readonly dirty = computed(() => this.controller.record()?.dirty() ?? false);

  /**
   * The crumb: the entity's plural label, linking to the list the record
   * was opened from, on the page last read, else to its search page; on a
   * source page, its own crumb, if any.
   */
  protected readonly crumb = computed(() => {
    const source = this.controller.source();
    if (!this.controller.routed) {
      // A source page's own crumb, such as a studio's link back to its record's page, named by the record unless it says.
      const own = this.controller.ɵcrumb();
      if (own === null) {
        return null;
      }
      const title = this.controller.title;
      return { label: computed(() => own.label ?? title().text), url: this.#injector.get(Router).parseUrl(own.url) };
    }
    if (source.kind !== 'details') {
      return null;
    }
    // Spec 0031 §12.2: the list's canonical URL, which carries its query.
    const url = this.#injector.get(Router).parseUrl(this.controller.ɵlist());
    return { label: this.#entities.label(source.entity, true), url };
  });

  /** Whether the page shows settings rather than a record of a list, such as My settings' Profile. */
  protected readonly settings = computed(() => this.controller.source().kind === 'settings');

  /**
   * The Active or Inactive badge's state, on an activatable entity outside
   * create mode: `loading` holds its box while the record loads. The compact
   * header shows Inactive alone, never Active.
   */
  protected readonly activity = computed<'active' | 'inactive' | 'loading' | null>(() => {
    const descriptor = this.controller.descriptor();
    const record = this.controller.record();
    // A settings page shows one's own or the tenant's settings, which nobody deactivates there.
    if (this.settings() || !descriptor.capabilities.has('activatable') || record?.mode() === 'create' || this.controller.status() === 'error') {
      return null;
    }
    const entity = record?.entity();
    const json = descriptor.property('IsActive')?.json ?? 'isActive';
    const state = entity === undefined ? 'loading' : entity[json] === false ? 'inactive' : 'active';
    return this.compact() && state !== 'inactive' ? null : state;
  });

  /** Whether the record is in view mode. */
  readonly #viewing = computed(() => this.controller.mode() === 'view');

  /** Whether Edit may run now: in view mode, over a record that has landed and may be edited, with no write in flight. */
  protected readonly editEnabled = computed(
    () => this.#viewing() && !this.controller.busy() && this.controller.status() === 'ready' && (this.controller.record()?.can.edit() ?? false),
  );

  /** Why the Actions trigger is disabled when the record's actions could not load. */
  protected readonly offlineReason = computed(() => this.#l10n.ɵtext('tm.errors.offline.title')());

  /** Whether Save may run now: in edit or create mode, over a record that has landed, with no write in flight. */
  protected readonly saveEnabled = computed(() => !this.#viewing() && !this.controller.busy() && (this.controller.record()?.landed() ?? false));

  /** Whether New may run now. */
  protected readonly createEnabled = computed(() => this.#viewing() && this.controller.source().can.create());

  /** New's link. */
  protected readonly createHref = computed(() => this.#href(this.#urls.create(this.controller.source().entity)));

  /** Whether the toolbar offers Edit, New and Save: the source writes; an operation the stack lacks offers none. */
  protected readonly writes = computed(() => this.controller.source().kind === 'settings' || this.controller.descriptor().operations.has('save'));

  /** Whether the toolbar offers New: an entity's routed page that writes. */
  protected readonly creates = computed(() => this.writes() && this.controller.routed && this.controller.source().kind === 'details');

  /** The frame's lifetime, which ends its page actions. */
  readonly #destroyRef = inject(DestroyRef);

  /** What the polite status region says: an announcement, else "Loading" while the layout shows skeletons. */
  protected readonly live = computed(() => {
    const said = this.controller.announcement();
    if (said !== '') {
      return said;
    }
    return this.controller.status() === 'loading' && !this.controller.record()?.landed() ? this.text('loading') : '';
  });

  /** Sets the frame up: its icons, the document title, the width and the error state. */
  constructor() {
    const controller = this.controller;
    const icons = inject(TmIconRegistry);
    const missing = Object.entries(ICONS).filter(([name]) => icons.get(name) === undefined);
    if (missing.length > 0) {
      icons.register(Object.fromEntries(missing));
    }

    // --- The document title names the record (spec 0031 §5.1), or the source's own; a picker's modal leaves the page's title ---
    if (!this.picker) {
      const titles = inject(TmTitleStrategy);
      titles.ɵsetPageTitle(this, computed(() => controller.source().pageTitle?.() ?? controller.title().text));
      inject(DestroyRef).onDestroy(() => titles.ɵsetPageTitle(this, null));
    }

    // --- Cancel and Save return focus to Edit ---
    // Spec 0031 §18 names Edit, which the compact header holds in the action bar's menu: focus goes to the menu's
    // trigger, or to the title while the bar's trigger cannot take it.
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    controller.ɵfocusEdit = () => {
      // The standard header's Edit, else under the compact header the More actions trigger that holds it; else, with
      // no Edit to land on (a page that edits on its own route, or a record that offers no edit), the title.
      const edit = untracked(this.compact) ? element.querySelector<HTMLElement>('.tm-page-action-bar__more:not(:disabled)') : (this.editButton()?.nativeElement ?? null);
      const target = edit ?? element.querySelector<HTMLElement>('[tmPageTitle]');
      if (target !== null && !target.matches('button')) {
        target.setAttribute('tabindex', '-1');
      }
      target?.focus();
    };

    // --- The header's width labels the buttons, as a container query would ---
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const observer = new ResizeObserver(([entry]) => this.width.set(entry?.contentRect.width ?? element.clientWidth));
      observer.observe(element);
      destroyRef.onDestroy(() => observer.disconnect());
    });

    // --- The band is a tab stop while it scrolls with nothing in it the keyboard reaches ---
    // WCAG 2.1.1: a read-only record taller than the band, its cards holding text alone, gives the keyboard no other
    // way to scroll it. The band is no focus target otherwise, so a click inside it focuses nothing.
    effect((onCleanup) => {
      const band = this.band()?.nativeElement;
      if (band !== undefined) {
        onCleanup(ɵtmScrollReach(band, null));
      }
    });

    // --- The aside column's scroll is remembered with the record's (spec 0031 §6.7) ---
    effect((onCleanup) => {
      const aside = this.asideElement()?.nativeElement;
      const record = controller.record();
      if (aside !== undefined && record !== null) {
        untracked(() => {
          const lifetime = Injector.create({ providers: [], parent: this.#injector });
          record.registerScroller('aside', aside, lifetime.get(DestroyRef));
          onCleanup(() => lifetime.destroy());
        });
      }
    });

    // --- The band's, the aside's and each card's scroll are followed as the user scrolls, for a return (spec 0031 §13) ---
    // A scroll event does not bubble, so one listener in the capture phase sees every scroller's.
    const follow = (event: Event): void => this.#follow(event.target);
    element.addEventListener('scroll', follow, { capture: true, passive: true });
    destroyRef.onDestroy(() => element.removeEventListener('scroll', follow, { capture: true }));

    // --- A restored snapshot's offsets apply once the layout and each scroller have rendered ---
    effect(() => {
      const record = controller.record();
      const band = this.band()?.nativeElement;
      if (record === null || band === undefined || controller.layout() === null || !record.landed()) {
        return;
      }
      const scrollers = record.view.scrollers();
      untracked(() => controller.ɵrestoreScroll(record, band, scrollers));
    });

    // --- The read's error state, from the error presenter, loaded on first use ---
    // A page gone before the presenter loads makes its pending run stale.
    destroyRef.onDestroy(() => this.#errorRun++);
    effect(() => {
      const slot = this.errorSlot();
      const error = controller.error();
      untracked(() => void this.#showError(slot, error));
    });
  }

  /**
   * Registers the page actions the toolbar's buttons are views of, once the
   * host's inputs, which name the source, are set.
   */
  ngOnInit(): void {
    // Spec 0031 §10.1: edit, create, save, cancel and refresh; a source that does not write registers Refresh alone.
    const controller = this.controller;
    const ids = untracked(this.ids);
    const viewing = this.#viewing;
    const editing = computed(() => !viewing());
    const page = untracked(this.page);
    // Spec 0031 §5.4: under the compact header, Edit and New open the action bar's menu; Save and Cancel stay
    // registered in view mode too, disabled, so Mod+S never reaches the browser, and the bar hides them there.
    const group = page.compact ? 'menu' : 'primary';
    const register = (action: TmPageActionInput): void => this.#actions.register(action, this.#destroyRef);
    if (untracked(this.writes)) {
      // Spec 0031 §3.7: a hatch that edits on its own route has no in-place edit mode.
      if (!page.edit) {
        register({
          id: ids.edit,
          labelKey: 'tm.details.edit',
          icon: 'pencil',
          group,
          order: page.compact ? 1 : 10,
          shortcut: 'F2',
          enabled: this.editEnabled,
          disabledReason: computed(() => (viewing() ? controller.editReason() : null)),
          invoke: async (_args, origin) => {
            controller.edit();
            // Spec 0031 §18: how users enter edit mode, sampled.
            this.#injector.get(TmTelemetry).event('tm.details.edit', { via: origin }, { sampled: true });
            return { outcome: 'done' };
          },
        });
      }
      if (untracked(this.creates)) {
        register({
          id: ids.create,
          labelKey: 'tm.details.create',
          icon: 'plus',
          group,
          order: page.compact ? 2 : 20,
          enabled: this.createEnabled,
          disabledReason: computed(() => (viewing() ? controller.createReason() : null)),
          invoke: async () => {
            await this.#injector.get(Router).navigateByUrl(this.#urls.create(untracked(controller.source).entity));
            return { outcome: 'done' };
          },
        });
      }
      register({
        id: ids.save,
        labelKey: 'tm.details.save',
        group: 'primary',
        order: 10,
        shortcut: 'Mod+S',
        enabled: this.saveEnabled,
        invoke: async () => ((await controller.save()) ? { outcome: 'done' } : { outcome: 'cancelled' }),
      });
      register({
        id: ids.cancel,
        labelKey: 'tm.details.cancel',
        icon: 'x',
        group: 'primary',
        order: 20,
        enabled: computed(() => editing() && !controller.busy()),
        invoke: async () => ((await controller.cancel()) ? { outcome: 'done' } : { outcome: 'cancelled' }),
      });
      // A create hatch's own toolbar actions show with Save and Cancel, not when its code arrives (spec 0034 §12.9).
      this.#holdCreateActions(page.createActions);
    }
    // Spec 0031 §3.7: a hatch that owns Refresh registers its own in its place.
    if (!page.refresh) {
      register({
        id: ids.refresh,
        labelKey: 'tm.details.refresh',
        icon: 'refresh-cw',
        group: 'primary',
        order: 25,
        enabled: viewing,
        invoke: async () => {
          controller.refresh();
          return { outcome: 'done' };
        },
      });
    }
  }

  /**
   * Holds the places of the toolbar actions the create layout registers
   * itself while the record is new: each shows with Save and Cancel,
   * disabled, and gives way to the layout's own once its code has loaded,
   * so the toolbar does not move as it arrives.
   *
   * @param held - The create layout's actions, as the hatch declares them.
   */
  #holdCreateActions(held: readonly TmDetailsLayoutAction[]): void {
    if (held.length === 0) {
      return;
    }
    // A scope of its own, whose end removes the placeholders once the record is no longer new.
    let scope: EnvironmentInjector | null = null;
    effect(
      () => {
        const creating = this.mode() === 'create';
        untracked(() => {
          if (creating && scope === null) {
            scope = createEnvironmentInjector([], this.#injector.get(EnvironmentInjector));
            for (const action of held) {
              this.#actions.register(
                { ...action, group: 'primary', placeholder: true, enabled: signal(false), invoke: () => Promise.resolve({ outcome: 'cancelled' }) },
                scope.get(DestroyRef),
              );
            }
          } else if (!creating && scope !== null) {
            scope.destroy();
            scope = null;
          }
        });
      },
      { injector: this.#injector },
    );
    this.#destroyRef.onDestroy(() => scope?.destroy());
  }

  /**
   * Invokes a page action, as every view of one does.
   *
   * @param id - The action's id.
   */
  protected invoke(id: string): void {
    void this.#actions.invoke(id, {}, 'user');
  }

  /**
   * New's click: a plain click runs the action; a click that opens a new tab
   * or window stays the browser's.
   *
   * @param event - The click.
   */
  protected create(event: MouseEvent): void {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    this.invoke(untracked(this.ids).create);
  }

  /**
   * The link's address of an app URL, as the router writes it.
   *
   * @param url - The app URL.
   * @returns The address.
   */
  #href(url: string): string {
    return this.#injector.get(LocationStrategy).prepareExternalUrl(url);
  }

  /**
   * Follows a scroll of the band, the aside or a scrollable card into the
   * record's latest offsets.
   *
   * @param target - The element that scrolled.
   */
  #follow(target: EventTarget | null): void {
    const record = untracked(this.controller.record);
    if (record === null || !(target instanceof HTMLElement)) {
      return;
    }
    const { scroll } = record.view;
    if (target === untracked(this.band)?.nativeElement) {
      scroll.body = target.scrollTop;
      return;
    }
    for (const [id, element] of untracked(record.view.scrollers)) {
      if (element === target) {
        if (id === 'aside') {
          scroll.aside = target.scrollTop;
        } else {
          scroll.panels[id] = target.scrollTop;
        }
        return;
      }
    }
  }

  /**
   * Renders the error state of a failed read: its view from the presenter,
   * a primary link to the entity's list on `not-found` and `forbidden`, and
   * Try again, which reads again.
   *
   * @param slot - The state's slot, while it renders.
   * @param error - The failure, or `null`.
   */
  async #showError(slot: ViewContainerRef | undefined, error: TmApiError | null): Promise<void> {
    const run = ++this.#errorRun;
    slot?.clear();
    if (slot === undefined || error === null) {
      return;
    }
    const { TmErrorPresenter, TmErrorState } = await import('@tellma/core/errors');
    if (run !== this.#errorRun) {
      return;
    }
    const entity = untracked(this.controller.source).entity;
    const view = this.#injector.get(TmErrorPresenter).describe(error, { kind: 'read', entity });
    const state = slot.createComponent(TmErrorState, { injector: this.#injector });
    state.setInput('view', view);
    // Spec 0031 §3.5, §12.2: a way out to the list, as the crumb links to it; New and the pager stay live beside it.
    const crumb = untracked(this.crumb);
    if (crumb !== null && (error.kind === 'not-found' || error.kind === 'forbidden')) {
      state.setInput('link', crumb);
    }
    state.instance.retry.subscribe(() => this.controller.refresh());
  }
}
