// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { TM_BREAKPOINTS } from '@tellma/core-ui';
import { TmButton } from '@tellma/core-ui/button';
import { TmIcon } from '@tellma/core-ui/icon';
import { TmMenu, type TmMenuGroup, type TmMenuItem, TmMenuTrigger } from '@tellma/core-ui/menu';
import { TmTooltip } from '@tellma/core-ui/tooltip';
import { TmLocalization, type TmPageAction, TmPageActions, TmPageContexts } from '@tellma/core';

import { ɵTM_PAGE_ACTION_BAR_ELEMENT, ɵTM_PAGE_ACTION_BAR_HOST, ɵTM_PRIMARY_LOOK } from './tm-page-action-bar-host';

// The action bar's buttons and menu (spec 0031 §5.4), which the bar loads
// just after the first frame: a view over the routed page's actions, as its
// page context publishes them merged with its page scope's. The header's
// container query labels the buttons from md, as the bar's stand-in does,
// so the swap moves nothing; the header's width, read as the view is created
// and followed after, decides only the tooltips and, below sm, which primary
// actions past the first two move into the menu. A details host supplies the
// menu's groups in its own order (spec 0031 §10.1) and hides Save and Cancel
// in view mode; elsewhere the bar groups the menu actions itself.

/** A primary page action as the bar draws it. */
interface TmBarButton {
  /** The page action's id. */
  readonly id: string;
  /** Its label, in the active language. */
  readonly label: string;
  /** Its icon's registered name, if any. */
  readonly icon: string | undefined;
  /** Whether it may run now. */
  readonly enabled: boolean;
  /** Why it is disabled, for a fact the user can act on; `null` otherwise. */
  readonly reason: string | null;
  /** Its button's look: the primary one for a page's Edit and Save, as the details toolbar draws them. */
  readonly variant: 'primary' | 'secondary';
  /** Whether a toggle is on, which its button's `aria-pressed` says; `null` for an action that is no toggle. */
  readonly pressed: boolean | null;
}

/** The action bar's buttons and menu. Internal: `tm-page-action-bar` renders it in a deferred block. */
@Component({
  selector: 'tm-page-action-bar-view',
  // Bound, not static, so the class lands with the first update pass, with the buttons: the bar shows the view then.
  host: { '[class.tm-page-action-bar-view--drawn]': 'true' },
  imports: [TmButton, TmIcon, TmMenu, TmMenuTrigger, TmTooltip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The primary actions in their order; the header's container query hides a label below md, where a tooltip
         names the icon. -->
    @for (action of buttons(); track action.id) {
      <!-- A refused action says why as its tooltip; a disabled reason swallows the click. -->
      @if (labelled() || !action.icon) {
        <button
          tmButton
          class="tm-page-action-bar__button"
          [class.tm-page-action-bar__button--iconless]="!action.icon"
          type="button"
          [variant]="action.variant"
          [attr.data-tm-action]="action.id"
          [disabled]="!action.reason && !action.enabled && !running().has(action.id)"
          [disabledReason]="action.reason"
          [pending]="running().has(action.id)"
          [attr.aria-label]="action.label"
          [attr.aria-pressed]="action.pressed"
          (click)="invoke(action.id)"
        >
          @if (action.icon) {
            <tm-icon [name]="action.icon" />
          }
          <span class="tm-page-action-bar__label">{{ action.label }}</span>
        </button>
      } @else {
        <!-- Icon-only: its name as its tooltip, then any reason it is refused. -->
        <button
          tmButton
          class="tm-page-action-bar__button"
          type="button"
          [variant]="action.variant"
          [attr.data-tm-action]="action.id"
          [disabled]="!action.reason && !action.enabled && !running().has(action.id)"
          [disabledReason]="action.reason"
          [pending]="running().has(action.id)"
          [attr.aria-label]="action.label"
          [attr.aria-pressed]="action.pressed"
          [tmTooltip]="action.label"
          (click)="invoke(action.id)"
        >
          <tm-icon [name]="action.icon!" />
          <span class="tm-page-action-bar__label">{{ action.label }}</span>
        </button>
      }
    }
    <!-- More actions: the menu actions, and below sm the primary ones past the first two; natively disabled while
         none of its items can run or say why it cannot, an empty menu included, so its box never comes or goes. -->
    <button
      tmButton
      class="tm-page-action-bar__more"
      type="button"
      variant="ghost"
      [disabled]="!openable()"
      [attr.aria-label]="more()"
      [tmTooltip]="more()"
      [tmMenuTriggerFor]="moreMenu"
    >
      <tm-icon name="ellipsis" />
    </button>
    <tm-menu #moreMenu [items]="menu()" [aria-label]="more()" />
  `,
})
export class TmPageActionBarView {
  readonly #l10n = inject(TmLocalization);
  readonly #actions = inject(TmPageActions);
  readonly #contexts = inject(TmPageContexts);
  readonly #host = inject(ɵTM_PAGE_ACTION_BAR_HOST, { optional: true });

  /** The ids being invoked, which the buttons show busy. */
  protected readonly running = this.#actions.running;

  /** The header's width, read as the view is created when the bar is on the page, else wide until measured. */
  readonly #width = signal(Number.POSITIVE_INFINITY);

  /** Whether the header reaches `md`, where the labels show and the icons need no tooltip. */
  protected readonly labelled = computed(() => this.#width() >= TM_BREAKPOINTS.md);

  /** The routed page's actions the bar shows now, as its context publishes them, merged with its page scope's, in their order. */
  readonly #all = computed<readonly TmPageAction[]>(() => {
    const hidden = this.#host?.hidden();
    return (this.#contexts.current()?.actions() ?? []).filter((action) => hidden?.has(action.id) !== true);
  });

  /** The primary actions; below `sm`, the ones past the first two open the menu instead. */
  readonly #primary = computed(() => {
    const primary = this.#all().filter((action) => action.group === 'primary');
    const kept = this.#width() >= TM_BREAKPOINTS.sm ? primary.length : 2;
    return { shown: primary.slice(0, kept), moved: primary.slice(kept) };
  });

  /** The bar's buttons. */
  protected readonly buttons = computed<readonly TmBarButton[]>(() =>
    this.#primary().shown.map((action) => {
      const enabled = action.enabled();
      return {
        id: action.id,
        label: this.#label(action),
        icon: action.icon,
        enabled,
        reason: enabled ? null : action.disabledReason(),
        variant: ɵTM_PRIMARY_LOOK.test(action.id) ? 'primary' : 'secondary',
        pressed: action.pressed?.() ?? null,
      };
    }),
  );

  /**
   * The More actions menu's groups: below `sm`, the primary actions the bar
   * has no room for; then the host's own groups, or else the menu actions in
   * their order, the trailing run of destructive ones, such as Delete, in a
   * group of their own.
   */
  protected readonly menu = computed<readonly TmMenuGroup[]>(() => {
    const moved = this.#primary().moved;
    const hosted = this.#host?.menu()?.();
    let groups: TmMenuGroup['items'][];
    if (hosted === undefined) {
      const menu = this.#all().filter((action) => action.group === 'menu');
      let split = menu.length;
      while (split > 0 && menu[split - 1]!.destructive) {
        split--;
      }
      groups = [menu.slice(0, split), menu.slice(split)].map((actions) => actions.map((action) => this.#item(action)));
    } else {
      groups = hosted.map((group) => group.items);
    }
    return [moved.map((action) => this.#item(action)), ...groups]
      .filter((items) => items.length > 0)
      .map((items): TmMenuGroup => ({ group: true, items }));
  });

  /** Whether the menu has an item that can run or says why it cannot, so it opens. */
  protected readonly openable = computed(() => this.menu().some((group) => group.items.some((entry) => entry.disabled !== true)));

  /** The More actions trigger's name and tooltip. */
  protected readonly more = this.#l10n.ɵtext('tm.details.moreActions');

  /** Reads the header's width as the view is created, then follows it. */
  constructor() {
    // --- The header's width: the bar draws no box of its own, so the header it ends is measured, else its parent ---
    const { nativeElement: bar, standin } = inject(ɵTM_PAGE_ACTION_BAR_ELEMENT);
    const measured = (): Element | null => bar.closest('.tm-page-header') ?? bar.parentElement;
    // The bar's element is on the page when its code loads after the first frame: its width lays the first render
    // out, so the swap from the stand-in moves nothing.
    const now = measured()?.getBoundingClientRect().width ?? 0;
    if (now > 0) {
      this.#width.set(now);
    }
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      // Drawn: the bar drops the stand-in it hid as this view's first update pass ran.
      standin.set(false);
      const target = measured();
      if (target === null) {
        return;
      }
      const observer = new ResizeObserver(([entry]) => this.#width.set(entry?.contentRect.width ?? target.clientWidth));
      observer.observe(target);
      destroyRef.onDestroy(() => observer.disconnect());
    });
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
   * A page action as a menu item: disabled with its reason, or natively
   * disabled for a transient cause or while it runs.
   *
   * @param action - The action.
   * @returns The item.
   */
  #item(action: TmPageAction): TmMenuItem {
    const enabled = action.enabled();
    const reason = enabled ? null : action.disabledReason();
    return {
      id: action.id,
      label: this.#label(action),
      ...(action.icon !== undefined && { icon: action.icon }),
      ...(reason === null ? { disabled: !enabled || this.running().has(action.id) } : { disabledReason: reason }),
      action: () => this.invoke(action.id),
    };
  }

  /**
   * A page action's label in the active language.
   *
   * @param action - The action.
   * @returns The label.
   */
  #label(action: TmPageAction): string {
    return this.#l10n.ɵtext(action.labelKey)();
  }
}
