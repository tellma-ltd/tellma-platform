// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, signal, ViewEncapsulation } from '@angular/core';
import { TmButton } from '@tellma/core-ui/button';
import { TmIcon, TmIconRegistry } from '@tellma/core-ui/icon';
import { TmLocalization, type TmPageAction, TmPageActions, TmPageContexts } from '@tellma/core';
import Ellipsis from 'lucide/dist/esm/icons/ellipsis.mjs';

import { TM_DETAILS_STRINGS_EN } from './tm-details-strings';
import { ɵTM_PAGE_ACTION_BAR_ELEMENT, ɵTM_PAGE_ACTION_BAR_HOST, ɵTM_PRIMARY_LOOK } from './tm-page-action-bar-host';
import { TmPageActionBarView } from './tm-page-action-bar-view';

// The page's action bar (spec 0031 §5.4): the compact header's end, and a
// page outside the details host that renders the same header, such as a
// coded report page. This element is what the route loads; its live buttons
// and its menu load in a deferred block just after the first frame. Until
// then it holds their places with disabled buttons of the same geometry, and
// if their code cannot load (offline, or a deploy replaced it) the primary
// actions stay usable as plain buttons while the menu's trigger says why it
// is disabled. The header's width labels the buttons through a container
// query, so nothing moves when the deferred view replaces the stand-in.
// The block inserts the view before its first update pass, and a frame may
// paint before that pass runs: the view's static More button alone, at the
// default size, without the classes that pass binds. So the stand-in sits
// beside the block, not in it, and the view stays hidden until that pass
// binds its drawn class, when the stand-in gives way in the same frame (as
// the search page's deferred controls do); once the view has drawn, the bar
// drops the stand-in, so the page holds one set of buttons. After a failed
// load the view never draws: the stand-in stays in the DOM for the page's
// life, natively disabled and hidden by CSS behind the live fallback, so a
// selector for the bar's buttons must skip it (the live ones come first).

/**
 * A view over the page's actions, for the end of a `tm-page-header`'s title
 * row (`[tmPageHeaderEnd]`): the `primary` actions as buttons in their
 * order, labelled from the `md` breakpoint up and icon-only below it, then
 * a "More actions" menu holding the `menu` actions in their order, the
 * trailing destructive ones in a group of their own. Below `sm` it keeps
 * the first two primary actions and moves the rest to the top of the menu.
 * Every button and item invokes its action through `TmPageActions`. The
 * ids that end in `.edit` or `.save` take the primary button's look.
 *
 * @example
 * ```html
 * <tm-page-header>
 *   <h1 tmPageTitle>Aging</h1>
 *   <tm-page-action-bar tmPageHeaderEnd />
 * </tm-page-header>
 * ```
 */
@Component({
  selector: 'tm-page-action-bar',
  imports: [NgTemplateOutlet, TmButton, TmIcon, TmPageActionBarView],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  providers: [{ provide: ɵTM_PAGE_ACTION_BAR_ELEMENT, useFactory: () => ({ nativeElement: inject(ElementRef).nativeElement, standin: signal(true) }) }],
  template: `
    <!-- The live buttons and the menu load just after the first frame, so the route carries none of their code. -->
    @defer (on immediate) {
      <tm-page-action-bar-view />
    } @error {
      <ng-container [ngTemplateOutlet]="fallback" [ngTemplateOutletContext]="{ $implicit: true }" />
    }
    <!-- The stand-in, until the view has drawn; hidden behind the live fallback when the view cannot load. -->
    @if (standin()) {
      <span class="tm-page-action-bar__standin"><ng-container [ngTemplateOutlet]="fallback" [ngTemplateOutletContext]="{ $implicit: false }" /></span>
    }

    <!-- The bar before its code lands (disabled), or when it cannot load (live): the primary actions in the geometry
         the view draws them in, then the More actions trigger, which says why it is disabled when the menu cannot load. -->
    <ng-template #fallback let-live>
      @for (action of primary(); track action.id) {
        <button
          tmButton
          class="tm-page-action-bar__button"
          [class.tm-page-action-bar__button--iconless]="!action.icon"
          type="button"
          [variant]="look(action)"
          [disabled]="!live || !action.enabled()"
          [attr.aria-label]="label(action)"
          [attr.aria-pressed]="action.pressed?.() ?? null"
          [attr.data-tm-action]="live ? action.id : null"
          (click)="invoke(action.id)"
        >
          @if (action.icon) {
            <tm-icon [name]="action.icon" />
          }
          <span class="tm-page-action-bar__label">{{ label(action) }}</span>
        </button>
      }
      @if (live) {
        <button tmButton class="tm-page-action-bar__more" type="button" variant="ghost" [disabledReason]="offline()" [attr.aria-label]="more()">
          <tm-icon name="ellipsis" />
        </button>
      } @else {
        <button tmButton class="tm-page-action-bar__more" type="button" variant="ghost" disabled [attr.aria-label]="more()"><tm-icon name="ellipsis" /></button>
      }
    </ng-template>
  `,
  styles: `
    /* The buttons are items of the header's end slot. The view's menu host draws nothing there (its panel is an
       overlay) and is no item either, so it adds no slot gap the stand-in lacks and More ends flush in both. */
    tm-page-action-bar,
    tm-page-action-bar-view,
    tm-page-action-bar-view > .tm-menu,
    .tm-page-action-bar__standin {
      display: contents;
    }

    /* The view shows once its first update pass has bound its drawn class, and the stand-in gives way to it, or
       to the live fallback's buttons, in the same frame. */
    tm-page-action-bar-view:not(.tm-page-action-bar-view--drawn),
    :is(.tm-page-action-bar-view--drawn, .tm-page-action-bar__more) ~ .tm-page-action-bar__standin {
      display: none;
    }

    /* Below md, a button with an icon shows its icon alone; its name stays its accessible name. */
    @container (width < 768px) {
      .tm-page-action-bar__button:not(.tm-page-action-bar__button--iconless) .tm-page-action-bar__label {
        display: none;
      }
    }

    /* Below sm, the first two primary actions stay; the view moves the rest into the menu. */
    @container (width < 576px) {
      .tm-page-action-bar__button:nth-child(n + 3 of .tm-page-action-bar__button) {
        display: none;
      }
    }
  `,
})
export class TmPageActionBar {
  readonly #l10n = inject(TmLocalization);
  readonly #actions = inject(TmPageActions);
  readonly #contexts = inject(TmPageContexts);
  readonly #host = inject(ɵTM_PAGE_ACTION_BAR_HOST, { optional: true });

  /** The routed page's primary actions the bar shows now, in their order. */
  protected readonly primary = computed<readonly TmPageAction[]>(() => {
    const hidden = this.#host?.hidden();
    return (this.#contexts.current()?.actions() ?? []).filter((action) => action.group === 'primary' && hidden?.has(action.id) !== true);
  });

  /** Whether the stand-in is on the page: until the deferred view has drawn. */
  protected readonly standin = inject(ɵTM_PAGE_ACTION_BAR_ELEMENT).standin.asReadonly();

  /** The More actions trigger's name. */
  protected readonly more = this.#l10n.ɵtext('tm.details.moreActions');

  /** Why the menu's trigger is disabled when the menu's code could not load. */
  protected readonly offline = this.#l10n.ɵtext('tm.errors.offline.title');

  /** Registers the strings and the trigger's icon. */
  constructor() {
    this.#l10n.ɵregisterStrings('details', TM_DETAILS_STRINGS_EN);
    const icons = inject(TmIconRegistry);
    if (icons.get('ellipsis') === undefined) {
      icons.register({ ellipsis: Ellipsis });
    }
  }

  /**
   * A page action's label in the active language.
   *
   * @param action - The action.
   * @returns The label.
   */
  protected label(action: TmPageAction): string {
    return this.#l10n.ɵtext(action.labelKey)();
  }

  /**
   * A button's look: the primary one for a page's Edit and Save.
   *
   * @param action - The button's action.
   * @returns The variant.
   */
  protected look(action: TmPageAction): 'primary' | 'secondary' {
    return ɵTM_PRIMARY_LOOK.test(action.id) ? 'primary' : 'secondary';
  }

  /**
   * Invokes a page action, as every view of one does.
   *
   * @param id - The action's id.
   */
  protected invoke(id: string): void {
    void this.#actions.invoke(id, {}, 'user');
  }
}
