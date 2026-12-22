// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { LocationStrategy } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type DestroyableInjector,
  DestroyRef,
  effect,
  EnvironmentInjector,
  inject,
  Injector,
  input,
  type InputSignal,
  type OnInit,
  type Signal,
  signal,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import { TM_BREAKPOINTS } from '@tellma/core-ui';
import { TmButton } from '@tellma/core-ui/button';
import { TmIcon, TmIconRegistry } from '@tellma/core-ui/icon';
import { TmMenu, type TmMenuGroup, type TmMenuItem, type TmMenuLink, TmMenuTrigger } from '@tellma/core-ui/menu';
import { TmTooltip } from '@tellma/core-ui/tooltip';
import {
  type TmActionOrigin,
  type TmActionResult,
  type TmApiError,
  type TmEntityActionDescriptor,
  type TmJson,
  type TmJsonObject,
  TmLaunchCache,
  TmLocalization,
  type TmPageAction,
  type TmPageActionInput,
  TmPageActions,
  type TmPermissionOperation,
  TmPermissions,
  type TmSecurableRef,
  TmServerText,
  type TmStringTree,
  TmTelemetry,
  TmUrls,
} from '@tellma/core';
import { TmEntityActions, ɵtmLoad } from '@tellma/core/entity';
import { ɵtmEntityActionId, ɵtmEntityActionLabelKey } from '@tellma/core/private';
import CircleCheck from 'lucide/dist/esm/icons/circle-check.mjs';
import CircleOff from 'lucide/dist/esm/icons/circle-off.mjs';
import Copy from 'lucide/dist/esm/icons/copy.mjs';
import Trash from 'lucide/dist/esm/icons/trash.mjs';

import type { TmDetailsActionHost } from './tm-details-action-run';
import { TmDetailsController } from './tm-details-controller';
import type { TmDetailsRecordState } from './tm-details-record';
import { ɵTM_PAGE_ACTION_BAR_HOST } from './tm-page-action-bar-host';

// The record's actions on the details page (spec 0031 §5.2, §10.1), which
// the frame loads in a deferred block just after its first frame, so the
// route's first load carries none of them. It registers the record's page
// actions (Clone; Activate or Deactivate by the record's state; Delete, and
// Delete with descendants on a tree; the entity's own actions as
// `<schema>.<entity-kebab>.<action>`), each enabled in view mode over the
// routed record, with the reason a permission, the tenant's state or the
// record's own refusal gives. It renders the promoted and other primary
// actions on the toolbar from lg, and the Actions menu in its groups: below
// lg, New and those actions move into its first group. Under the compact
// header (spec 0031 §5.4) it renders nothing: its actions still register,
// the promoted ones in the menu group, and the page's action bar shows
// them. What the actions do when they run loads on first use.

/** The record actions' English strings, merged under `tm.detailsActions` when they load; a language pack carries the same tree. */
export const TM_DETAILS_ACTIONS_STRINGS_EN = {
  clone: 'Clone',
  activate: 'Activate',
  deactivate: 'Deactivate',
  delete: 'Delete',
  deleteTree: 'Delete with descendants',
  confirmDelete: 'Delete this record?',
  confirmDeleteMessage: "{name} will be deleted. This can't be undone.",
  confirmDeleteTree: 'Delete {name} and everything under it?',
  confirmDeleteTreeMessage: "This can't be undone.",
  deleting: 'Deleting…',
  deleted: '{entity} deleted.',
} as const satisfies TmStringTree;

/** The icons the record's actions draw, registered when they first load. */
const ICONS = { 'circle-check': CircleCheck, 'circle-off': CircleOff, copy: Copy, trash: Trash };

/** The actions the frame shows itself, by the part after the page kind: they never move into the Actions menu. */
const FRAME_ACTIONS: readonly string[] = ['edit', 'create', 'save', 'cancel', 'refresh', 'previous', 'next'];

/** The securable a refused activation names: the built-in actions' own. */
const ACTIVATE = 'Activate';

/** The securable a refused delete names. */
const DELETE = 'Delete';

/** The record actions' run chunk loader, which a test may replace to hold or fail the load. Internal. */
export const ɵtmDetailsActionRunLoader: {
  /** Loads the run chunk and resolves its exports. */
  load: () => Promise<typeof import('./tm-details-action-run')>;
} = { load: () => import('./tm-details-action-run') };

/** A primary page action as the toolbar draws it. */
interface TmToolbarAction {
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
  /** Whether a toggle is on, which its button's `aria-pressed` says; `null` for an action that is no toggle. */
  readonly pressed: boolean | null;
}

/**
 * The record's actions on the details page: their registrations, the
 * toolbar's promoted buttons and the Actions menu. Internal: the details
 * frame renders it in a deferred block.
 */
@Component({
  selector: 'tm-details-actions',
  imports: [TmButton, TmIcon, TmMenu, TmMenuTrigger, TmTooltip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* The buttons are items of the toolbar's own row. */
    :host {
      display: contents;
    }
  `,
  template: `
    @if (viewing() && !compact()) {
      <!-- From lg: the promoted and other primary actions, after New; labelled at xl, icon-only with a tooltip below it. -->
      @if (lg()) {
        @for (action of toolbar(); track action.id) {
          @if (action.reason; as reason) {
            <!-- A refused action says why, as its tooltip. -->
            <button
              tmButton
              class="tm-details__promoted"
              type="button"
              [attr.data-tm-action]="action.id"
              [disabledReason]="reason"
              [attr.aria-label]="labelled(action) ? null : action.label"
            >
              @if (action.icon) {
                <tm-icon [name]="action.icon" />
              }
              @if (labelled(action)) {
                {{ action.label }}
              }
            </button>
          } @else if (labelled(action)) {
            <button
              tmButton
              class="tm-details__promoted"
              type="button"
              [attr.data-tm-action]="action.id"
              [disabled]="!action.enabled && !running().has(action.id)"
              [pending]="running().has(action.id)"
              [attr.aria-pressed]="action.pressed"
              (click)="invoke(action.id)"
            >
              @if (action.icon) {
                <tm-icon [name]="action.icon" />
              }
              {{ action.label }}
            </button>
          } @else {
            <button
              tmButton
              class="tm-details__promoted"
              type="button"
              [attr.data-tm-action]="action.id"
              [disabled]="!action.enabled && !running().has(action.id)"
              [pending]="running().has(action.id)"
              [attr.aria-label]="action.label"
              [attr.aria-pressed]="action.pressed"
              [tmTooltip]="action.label"
              (click)="invoke(action.id)"
            >
              <tm-icon [name]="action.icon!" />
            </button>
          }
        }
      }
      <!-- The Actions menu, in the placeholder's place: natively disabled while none of its items can run or say why it
           cannot. A settings page has it only when it registers actions of its own. -->
      @if (hasMenu()) {
        <button tmButton class="tm-details__actions" type="button" [disabled]="!openable()" [tmMenuTriggerFor]="actionsMenu">
          {{ text('tm.details.actions') }}<tm-icon name="chevron-down" />
        </button>
        <tm-menu #actionsMenu [items]="menu()" [aria-label]="text('tm.details.actions')" />
      }
    }
  `,
})
export class TmDetailsActions implements OnInit {
  readonly #injector = inject(Injector);
  readonly #l10n = inject(TmLocalization);
  readonly #urls = inject(TmUrls);
  readonly #actions = inject(TmPageActions);
  readonly #permissions = inject(TmPermissions);
  readonly #destroyRef = inject(DestroyRef);

  /** Whether the actions are gone, with the page. */
  #destroyed = false;

  /** Whether a record action is running, from its invocation to its end, its dialog's whole time included. */
  #inFlight = false;

  /** The host's state. */
  readonly #controller: TmDetailsController<TmJsonObject> = inject(TmDetailsController);

  /** The header's width, which lays the buttons out. */
  readonly width: InputSignal<number> = input.required<number>();

  /** Whether the promoted and other primary actions show on the toolbar: the header reaches `lg`. */
  protected readonly lg = computed(() => this.width() >= TM_BREAKPOINTS.lg);

  /** Whether every toolbar button is labelled: the header reaches `xl`. */
  protected readonly wide = computed(() => this.width() >= TM_BREAKPOINTS.xl);

  /** Whether the record is in view mode, where the toolbar shows its buttons and the menu. */
  protected readonly viewing = computed(() => this.#controller.mode() === 'view');

  /** Whether the header is the compact one, which has no toolbar: the page's action bar shows the actions. */
  protected readonly compact = computed(() => this.#controller.ɵpage().compact);

  /** The ids being invoked, which the buttons show busy. */
  protected readonly running = this.#actions.running;

  // The ids follow the source, read once the host's inputs are set: with its chunk already loaded, the
  // deferred block creates this component while the host itself is created, before the router binds them.
  /** The prefix of the page's action ids: `details`, or `settings` on a settings page. */
  readonly #kind = computed(() => this.#controller.source().kind);

  /** The ids of the actions the frame shows itself. */
  readonly #frame = computed(() => new Set(FRAME_ACTIONS.map((name) => `${this.#kind()}.${name}`)));

  /** The ids of the record actions in the menu's record group, in order. */
  readonly #record = computed(() => ['clone', 'activate', 'deactivate'].map((name) => `${this.#kind()}.${name}`));

  /** The ids of the menu's last group, the deletes, in order. */
  readonly #deletes = computed(() => ['delete', 'delete-with-descendants'].map((name) => `${this.#kind()}.${name}`));

  /** The ids of the entity's own actions, in their offered order. */
  readonly #offered = signal<readonly string[]>([]);

  /** The page's other primary actions, which the toolbar draws from lg and the menu's first group holds below it. */
  protected readonly toolbar = computed<readonly TmToolbarAction[]>(() =>
    this.#controller
      .actions()
      // A hatch's own Refresh, under refresh: 'page', is the frame's Refresh too (spec 0031 §3.7).
      .filter((action) => action.group === 'primary' && !this.#frame().has(action.id) && action.id !== this.#controller.ɵrefreshId())
      .map((action) => {
        const enabled = action.enabled();
        return {
          id: action.id,
          label: this.#label(action),
          icon: action.icon,
          enabled,
          reason: enabled ? null : action.disabledReason(),
          pressed: action.pressed?.() ?? null,
        };
      }),
  );

  /**
   * The Actions menu's groups: the page's (below lg; Edit and New under the
   * compact header), the record's, the entity's own and the others, then the
   * deletes.
   */
  protected readonly menu = computed<readonly TmMenuGroup[]>(() => {
    const actions = this.#controller.actions();
    const byId = new Map(actions.map((action) => [action.id, action]));
    const item = (action: TmPageAction): TmMenuItem => this.#item(action);
    const pick = (ids: readonly string[]): TmMenuItem[] => ids.flatMap((id) => (byId.has(id) ? [item(byId.get(id)!)] : []));
    const offered = this.#offered();
    const placed = new Set([...this.#frame(), ...this.#record(), ...this.#deletes(), ...offered]);
    // --- Below lg, New and the other primary actions are the first group ---
    const page: (TmMenuItem | TmMenuLink)[] = [];
    if (this.compact()) {
      // Spec 0031 §5.4: the action bar's menu starts with Edit, then New, as a link. A page that edits on its own
      // route registers its own Edit menu action instead (spec 0034 §10.2), which leads in its place.
      const edit = byId.get(`${untracked(this.#kind)}.edit`);
      const own = actions.filter((action) => action.group === 'menu' && !placed.has(action.id) && /\.edit$/.test(action.id));
      for (const action of edit === undefined ? own : [edit]) {
        page.push(item(action));
        placed.add(action.id);
      }
      const create = byId.get(`${untracked(this.#kind)}.create`);
      if (create !== undefined) {
        page.push(this.#createLink(create));
      }
    } else if (!this.lg()) {
      const create = byId.get(`${untracked(this.#kind)}.create`);
      if (create !== undefined) {
        page.push(this.#createLink(create));
      }
      page.push(...this.toolbar().map((entry) => item(byId.get(entry.id)!)));
    }
    // --- The entity's own actions in their offered order, then any other menu action the page registers ---
    const others = [
      ...pick(offered.filter((id) => byId.get(id)?.group === 'menu')),
      ...actions.filter((action) => action.group === 'menu' && !placed.has(action.id)).map(item),
    ];
    return [page, pick(this.#record()), others, pick(this.#deletes())].filter((items) => items.length > 0).map((items): TmMenuGroup => ({ group: true, items }));
  });

  /** Whether the toolbar has the menu: always on a record's page, and on a settings page while the menu has an item. */
  protected readonly hasMenu = computed(() => this.#kind() !== 'settings' || this.menu().length > 0);

  /** Whether the menu has an item that can run or says why it cannot, so it opens. */
  protected readonly openable = computed(() => this.menu().some((group) => group.items.some((entry) => entry.disabled !== true)));

  /**
   * A string in the active language.
   *
   * @param key - Its full key.
   * @returns The string.
   */
  protected readonly text: (key: string) => string = (key) => this.#l10n.ɵtext(key)();

  /** Registers the strings and the icons. */
  constructor() {
    this.#destroyRef.onDestroy(() => (this.#destroyed = true));
    this.#l10n.ɵregisterStrings('detailsActions', TM_DETAILS_ACTIONS_STRINGS_EN);
    const icons = inject(TmIconRegistry);
    const missing = Object.entries(ICONS).filter(([name]) => icons.get(name) === undefined);
    if (missing.length > 0) {
      icons.register(Object.fromEntries(missing));
    }
  }

  /** Registers the record's page actions, once the host's inputs, which name the source, are set. */
  ngOnInit(): void {
    // Spec 0031 §5.4: under the compact header, the action bar's More actions menu is this menu, in its groups.
    const bar = this.#injector.get(ɵTM_PAGE_ACTION_BAR_HOST, null);
    if (bar !== null && untracked(this.compact)) {
      bar.menu.set(this.menu);
      this.#destroyRef.onDestroy(() => bar.menu.set(null));
    }
    // A settings page's record has none of an entity's actions.
    if (untracked(this.#kind) === 'details') {
      this.#registerRecordActions();
    }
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
   * Whether a toolbar button shows its label: at xl, or when it has no icon to stand for it.
   *
   * @param action - The button's action.
   * @returns Whether it is labelled.
   */
  protected labelled(action: TmToolbarAction): boolean {
    return this.wide() || action.icon === undefined;
  }

  /**
   * Registers the record's page actions, each enabled in
   * view mode over the routed record, with its reason while a permission,
   * the tenant's state or the record's own refusal disables it. An
   * operation the entity lacks registers nothing.
   */
  #registerRecordActions(): void {
    const controller = this.#controller;
    const descriptor = untracked(controller.descriptor);
    const { name: entity, operations, capabilities } = descriptor;
    const permissions = this.#permissions;
    // Spec 0031 §10.1: the routed record shown is the routed record, landed: `ready`, or a read over
    // that same record (a refresh, a stale return). On a step the held record is another one.
    const shown = computed(() => {
      const record = controller.record();
      const source = controller.source();
      return record !== null && record.source === source && String(record.id()) === String(source.id()) && record.landed() && controller.status() !== 'error';
    });
    // In edit and create mode, while a write runs and while the routed record is not the one shown,
    // every record action is disabled with no reason: those causes are transient.
    const live = computed(() => this.viewing() && !controller.busy() && shown());
    // The first reason that applies: the tenant's state or a missing grant, then the record's own refusal.
    const reason = (operation: TmPermissionOperation, [resource, permission]: TmSecurableRef): Signal<string | null> =>
      computed(() => {
        if (!live()) {
          return null;
        }
        if (!permissions.allows(entity, operation)()) {
          return permissions.disabledReason(entity, operation)();
        }
        const refusal = controller.record()?.refused()[operation];
        if (refusal === undefined) {
          return null;
        }
        // Any other reason is a server code, such as `Schedules.BuiltInImmutable`, whose resource is the code with `.` as `_` (spec 0024 §7.5).
        return refusal === 'outside-filter'
          ? this.#l10n.ɵtext('tm.details.outsideFilter', { permission: permissions.label(resource, permission)() })()
          : this.#injector.get(TmServerText).message(refusal.replaceAll('.', '_'))();
      });
    const can = (ability: 'create' | 'delete' | 'activate'): Signal<boolean> => computed(() => live() && (controller.record()?.can[ability]() ?? false));
    const register = (action: TmPageActionInput, destroyRef: DestroyRef = this.#destroyRef): void => this.#actions.register(action, destroyRef);

    // --- Clone, beside New on the routed page: the create page over a copy of the record ---
    if (controller.routed && operations.has('save')) {
      register({
        id: `${untracked(this.#kind)}.clone`,
        labelKey: 'tm.detailsActions.clone',
        icon: 'copy',
        order: 10,
        enabled: can('create'),
        disabledReason: computed(() => (live() ? controller.createReason() : null)),
        invoke: () => this.#clone(),
      });
    }

    // --- Activate or Deactivate, by the record's state, unless the declaration's visible hides it ---
    if (capabilities.has('activatable') && operations.has('save')) {
      const json = descriptor.property('IsActive')?.json ?? 'isActive';
      const launch = this.#injector.get(TmLaunchCache);
      const which = computed<'activate' | 'deactivate' | null>(() => {
        const record = controller.record()?.entity();
        const name = record?.[json] === false ? 'activate' : 'deactivate';
        const visible = descriptor.actions.find((action) => action.name === name)?.declaration?.visible;
        const userId = launch.docs.me()?.user.id;
        // A `visible` that judges the record waits for it, so the menu never offers what the record then takes away.
        if (visible === undefined) {
          return name;
        }
        return record !== undefined && userId !== undefined && visible(record as never, { userId }) ? name : null;
      });
      this.#follow(which, (name, destroyRef) =>
        register(
          {
            id: `${untracked(this.#kind)}.${name}`,
            labelKey: `tm.detailsActions.${name}`,
            icon: name === 'activate' ? 'circle-check' : 'circle-off',
            order: 20,
            enabled: can('activate'),
            disabledReason: reason('activate', [entity, ACTIVATE]),
            invoke: () => this.#run((chunk, host, record) => chunk.ɵtmDetailsActivate(host, record, name === 'activate', `${untracked(this.#kind)}.${name}`)),
          },
          destroyRef,
        ),
      );
    }

    // --- Delete, and on a tree Delete with descendants, last in the menu, on the routed page ---
    if (controller.routed && operations.has('delete')) {
      const name = computed(() => this.#controller.title().text);
      for (const tree of capabilities.has('tree') ? [false, true] : [false]) {
        const id = `${untracked(this.#kind)}.${tree ? 'delete-with-descendants' : 'delete'}`;
        register({
          id,
          labelKey: tree ? 'tm.detailsActions.deleteTree' : 'tm.detailsActions.delete',
          icon: 'trash',
          // Last in the order too, after every entity action, as the compact header's menu lists them (spec 0031 §5.4).
          order: 1000,
          destructive: true,
          confirm: tree
            ? { titleKey: 'tm.detailsActions.confirmDeleteTree', messageKey: 'tm.detailsActions.confirmDeleteTreeMessage', args: computed(() => ({ name: name() })) }
            : { titleKey: 'tm.detailsActions.confirmDelete', messageKey: 'tm.detailsActions.confirmDeleteMessage', args: computed(() => ({ name: name() })) },
          enabled: can('delete'),
          disabledReason: reason('delete', [entity, DELETE]),
          invoke: () => this.#run((chunk, host, record) => chunk.ɵtmDetailsDelete(host, record, tree, id)),
        });
      }
    }

    // --- The entity's own actions, as offered for the record, re-registered when that list changes ---
    const entityActions = this.#injector.get(TmEntityActions);
    const offered = computed(
      () => {
        const record = controller.record()?.entity();
        // Before the record arrives, an action whose `visible` judges the record waits for it: offering it at
        // once would show every such action while the record loads, then take away those it hides.
        return record === undefined
          ? entityActions.offered(entity).filter((action) => action.declaration?.visible === undefined)
          : entityActions.offered(entity, { record });
      },
      { equal: (a, b) => a.length === b.length && a.every((action, index) => action === b[index]) },
    );
    this.#follow(offered, (actions, destroyRef) => {
      this.#offered.set(actions.map((action) => ɵtmEntityActionId(entity, action.name)));
      actions.forEach((action, index) => {
        const id = ɵtmEntityActionId(entity, action.name);
        const operation = `action:${action.name}` as const;
        register(
          {
            id,
            labelKey: ɵtmEntityActionLabelKey(this.#l10n, entity, action),
            ...(action.declaration?.icon !== undefined && { icon: action.declaration.icon }),
            // Spec 0031 §10.1: a declaration's button promotes the action to the toolbar; the compact header's
            // menu holds the promoted ones too (spec 0031 §5.4).
            group: action.declaration?.button === true && !untracked(this.compact) ? 'primary' : 'menu',
            order: 100 + index,
            destructive: action.destructive,
            ...(action.destructive && { confirm: entityActions.confirmation(entity, action.name, 1) }),
            ...(action.arguments !== undefined && { params: action.arguments }),
            enabled: computed(() => live() && permissions.allows(entity, operation)() && controller.record()?.refused()[operation] === undefined),
            disabledReason: reason(operation, [entity, action.action ?? '']),
            invoke: (args, origin) => this.#entityAction(action, id, args, origin),
          },
          destroyRef,
        );
      });
    });
  }

  /**
   * Keeps registrations in step with a value: each new value ends the
   * registrations made for the one before and makes its own, until the
   * actions end; `null` makes none.
   *
   * @param value - The value.
   * @param make - Makes the value's registrations, ended by the lifetime it is given.
   */
  #follow<V>(value: Signal<V | null>, make: (value: V, destroyRef: DestroyRef) => void): void {
    let lifetime: DestroyableInjector | null = null;
    this.#destroyRef.onDestroy(() => lifetime?.destroy());
    effect(
      () => {
        const current = value();
        untracked(() => {
          lifetime?.destroy();
          lifetime = null;
          if (current !== null) {
            lifetime = Injector.create({ providers: [], parent: this.#injector });
            make(current, lifetime.get(DestroyRef));
          }
        });
      },
      { injector: this.#injector },
    );
  }

  /**
   * Clone: the create page over a copy of the record.
   *
   * @returns How it ended.
   */
  async #clone(): Promise<TmActionResult> {
    const record = untracked(this.#controller.record);
    const id = record === null ? null : untracked(record.id);
    if (record === null || id === null) {
      return { outcome: 'refused', reason: 'disabled' };
    }
    const url = this.#urls.create(record.source.entity, { clone: id });
    const moved = await this.#injector.get(Router).navigateByUrl(url);
    this.#injector.get(TmTelemetry).event('tm.details.action', { action: `${untracked(this.#kind)}.clone`, outcome: moved ? 'ok' : 'dismissed' });
    return moved ? { outcome: 'done' } : { outcome: 'cancelled' };
  }

  /**
   * Runs one of the entity's own actions on the record. Its overlay shows at
   * once unless the user clicked its button on the toolbar, which stays on
   * screen and shows itself busy.
   *
   * @param action - The action.
   * @param id - Its page action's id.
   * @param args - The invocation's arguments.
   * @param origin - Who invoked it.
   * @returns How it ended.
   */
  #entityAction(action: TmEntityActionDescriptor, id: string, args: TmJson, origin: TmActionOrigin): Promise<TmActionResult> {
    // Spec 0031 §10.1: a menu item, a shortcut, the assistant and a destructive action's confirmation have all closed.
    const onToolbar = origin === 'user' && !action.destructive && untracked(this.lg) && action.declaration?.button === true && !untracked(this.compact);
    return this.#run((chunk, host, record) => chunk.ɵtmDetailsEntityAction(host, record, action, { id, args, origin, immediate: !onToolbar }));
  }

  /**
   * Runs a record action from the chunk that holds them, loaded on first
   * use, over the record on screen, the host busy from the start. One runs
   * at a time: another, a destructive one whose question closed meanwhile
   * included, is refused as busy. A chunk that cannot load frees the host
   * and is presented as the offline failure it is.
   *
   * @param work - The action's run.
   * @returns How it ended.
   */
  async #run(
    work: (
      chunk: typeof import('./tm-details-action-run'),
      host: TmDetailsActionHost<TmJsonObject>,
      record: TmDetailsRecordState<TmJsonObject>,
    ) => Promise<TmActionResult>,
  ): Promise<TmActionResult> {
    const controller = this.#controller;
    const record = untracked(controller.record);
    if (record === null) {
      return { outcome: 'refused', reason: 'disabled' };
    }
    // Spec 0031 §10.1: busy disables natively. A write in flight, or another action whose dialog is open,
    // refuses this one; so does a write that started while this destructive action's question was open.
    if (this.#inFlight || untracked(controller.busy)) {
      return { outcome: 'refused', reason: 'busy' };
    }
    // --- Busy from the invocation, so the other actions, Edit and the leave guard wait while the run loads ---
    this.#inFlight = true;
    controller.ɵbusy.set(true);
    try {
      const environment = this.#injector.get(EnvironmentInjector);
      let chunk: typeof import('./tm-details-action-run');
      try {
        chunk = await ɵtmLoad(() => ɵtmDetailsActionRunLoader.load());
      } catch (error) {
        controller.ɵbusy.set(false);
        controller.ɵwrote(error as TmApiError);
        const { TmErrorPresenter } = await import('@tellma/core/errors');
        void environment.get(TmErrorPresenter).present(error as TmApiError, { kind: 'action', entity: record.descriptor.name });
        return { outcome: 'failed', error };
      }
      // --- The host the run reads and drives: the app's injector, the record on screen, the busy state and the read ---
      // The run's own paths take the busy state over: each resets it when its write ends, and a dialog's follows its overlay.
      const host: TmDetailsActionHost<TmJsonObject> = {
        injector: environment,
        routed: controller.routed,
        list: () => untracked(controller.ɵlist),
        destroyed: () => this.#destroyed,
        current: () => untracked(controller.record),
        busy: (busy) => controller.ɵbusy.set(busy),
        reading: () => untracked(controller.status) === 'loading',
        refresh: () => controller.refresh(),
        wrote: (failure) => controller.ɵwrote(failure),
      };
      return await work(chunk, host, record);
    } finally {
      this.#inFlight = false;
    }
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
   * New as the menu's link below lg: the browser's own new-tab behaviours
   * keep working, and a plain activation runs the action.
   *
   * @param create - New's page action.
   * @returns The link.
   */
  #createLink(create: TmPageAction): TmMenuLink {
    const enabled = create.enabled();
    const reason = enabled ? null : create.disabledReason();
    const href = this.#injector.get(LocationStrategy).prepareExternalUrl(this.#urls.create(untracked(this.#controller.source).entity));
    return {
      id: create.id,
      label: this.#label(create),
      icon: 'plus',
      href,
      ...(reason === null ? { disabled: !enabled } : { disabledReason: reason }),
      action: () => this.invoke(create.id),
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
