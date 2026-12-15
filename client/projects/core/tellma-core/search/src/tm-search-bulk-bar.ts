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
  type DestroyableInjector,
  DestroyRef,
  DOCUMENT,
  effect,
  ElementRef,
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
import {
  type TmActionOrigin,
  type TmActionResult,
  type TmApiError,
  type TmEntityActionDescriptor,
  type TmEntityDescriptor,
  type TmId,
  type TmJson,
  type TmJsonObject,
  type TmJsonSchema,
  TmLocalization,
  type TmPageActionInput,
  TmPageActions,
  type TmPermissionOperation,
  TmPermissions,
  type TmSearchPageActionDeclaration,
} from '@tellma/core';
import { TmEntityActions, ɵtmLoad } from '@tellma/core/entity';
import { ɵtmEntityActionId, ɵtmEntityActionLabelKey } from '@tellma/core/private';
import { TmButton } from '@tellma/core-ui/button';
import { TmIcon, TmIconRegistry } from '@tellma/core-ui/icon';
import { TmMenu, type TmMenuGroup, type TmMenuItem, TmMenuTrigger } from '@tellma/core-ui/menu';
import ChevronDown from 'lucide/dist/esm/icons/chevron-down.mjs';
import CircleCheck from 'lucide/dist/esm/icons/circle-check.mjs';
import CircleOff from 'lucide/dist/esm/icons/circle-off.mjs';
import Trash from 'lucide/dist/esm/icons/trash.mjs';
import X from 'lucide/dist/esm/icons/x.mjs';

import type { ɵTmSearchBulkPage } from './tm-search-bulk-host';
import type { ɵTmSearchBulkHost, ɵTmSearchBulkRequest } from './tm-search-bulk-run';
import { ɵTM_SEARCH_BULK_STRINGS_EN } from './tm-search-bulk-strings';

// The selection bar and the bulk actions (spec 0030 §3.1, §12, §19), which
// the search host loads in a deferred block once its first read has
// answered, so the route's first load carries none of them. While rows are selected the
// bar takes the toolbar's leading group's place: the count, the Actions
// menu and Clear selection. It registers the page actions over the
// selection, which the menu, a shortcut and the assistant all invoke
// through the dispatcher: Activate and Deactivate on an activatable
// entity, the entity's own actions as `<schema>.<entity-kebab>.<action>`,
// the declaration's page actions over the selection, Delete, and on a tree
// Delete with descendants; and `search.select`, which changes the
// selection. Each is disabled with its reason while a permission or the
// tenant's state refuses it, or while the selection is larger than the
// entity's `maxIds`. One bulk action runs at a time, the Actions button busy
// meanwhile and the page usable; what an action does when it runs loads on
// first use. The menu's first group, Export and Export for import over the
// selection, invokes the Export controls' `search.export` under the same
// gate.

/** The icons the bar and its menu draw, registered when they first load. */
const ICONS = { 'circle-check': CircleCheck, 'circle-off': CircleOff, trash: Trash };

/** The arguments of `search.select`, as a JSON Schema: the rows, and whether they join the selection, leave it, or replace it. */
const SELECT_PARAMS: TmJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['ids', 'mode'],
  properties: {
    ids: { type: 'array', items: { type: ['integer', 'string'] } },
    mode: { enum: ['add', 'remove', 'replace'] },
  },
};

/** The bulk actions' run chunk loader, which a test may replace to hold or fail the load. Internal. */
export const ɵtmSearchBulkRunLoader: {
  /** Loads the run chunk and resolves its exports. */
  load: () => Promise<typeof import('./tm-search-bulk-run')>;
} = { load: () => import('./tm-search-bulk-run') };

/** A bulk action as the Actions menu lists it. */
interface TmBulkEntry {
  /** The page action's id. */
  readonly id: string;
  /** The string key of its label. */
  readonly labelKey: string;
  /** Its icon's registered name, if any. */
  readonly icon?: string;
  /** Whether it may run now. */
  readonly enabled: Signal<boolean>;
  /** Why it is disabled, for a fact the user can act on; `null` otherwise. */
  readonly reason: Signal<string | null>;
  /** Whether the menu lists it: a declared action's `requires` holds. */
  readonly shown: Signal<boolean>;
  /** For an export over the selection, the arguments of the Export controls' `search.export`, which it invokes in place of a page action of its own. */
  readonly exportArgs?: TmJsonObject;
}

/** The Actions menu's groups, in order. */
type TmBulkGroup = 'export' | 'state' | 'entity' | 'page' | 'delete';

/** The exports over the selection, which the Export controls' `search.export` runs: each with its kind, its label's key and the operation it needs. */
const EXPORTS = [
  { kind: 'grid', labelKey: 'export', operation: 'export' },
  { kind: 'for-import', labelKey: 'exportForImport', operation: 'import' },
] as const;

/** What the bulk actions rest on: the entity's metadata, its own actions over a selection and the declared ones. */
interface TmBulkPlan {
  /** The entity's resource segment; `null` for one with no endpoint. */
  readonly segment: TmEntityDescriptor['segment'];
  /** The operations the entity's endpoint takes. */
  readonly operations: TmEntityDescriptor['operations'];
  /** The entity's capabilities, such as `tree` and `activatable`. */
  readonly capabilities: TmEntityDescriptor['capabilities'];
  /** The most rows one request may name; 0 for no limit. */
  readonly maxIds: number;
  /** The entity's own actions a selection may run, in their order. */
  readonly offered: readonly TmEntityActionDescriptor[];
  /** The declaration's page actions over the selection, in declaration order. */
  readonly declared: readonly TmSearchPageActionDeclaration[];
}

/**
 * The search page's selection bar: the count of the selected rows, the
 * Actions menu over them and Clear selection, in the toolbar's leading
 * group while rows are selected; and the page actions over the selection.
 * Internal: the search host renders it in a deferred block.
 */
@Component({
  selector: 'tm-search-bulk',
  imports: [TmButton, TmIcon, TmMenu, TmMenuTrigger],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* The bar's controls are items of the toolbar's own row. */
    :host {
      display: contents;
    }

    /* The count: one line at the toolbar buttons' size, its digits of one width, so the bar keeps its place as it
       changes. */
    .tm-search-bulk__count {
      align-self: center;
      color: var(--text-strong);
      font-size: var(--button-font-size-sm);
      font-weight: var(--weight-medium);
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }

    /* The Actions menu's element is no item of the row, so Actions and Clear selection keep the toolbar's one gap;
       its panel opens in the top layer. */
    tm-menu {
      display: none;
    }

  `,
  template: `
    @if (count() > 0) {
      <!-- The count, in full from sm and short below it. -->
      <span class="tm-search-bulk__count" data-tm-selection-count>{{ countText() }}</span>

      <!-- The Actions menu over the selected rows, busy while one of them runs. -->
      <button tmButton type="button" data-tm-selection-actions [pending]="busy()" [tmMenuTriggerFor]="actionsMenu">
        {{ text('actions') }}<tm-icon [svg]="glyphs.down" />
      </button>
      <tm-menu #actionsMenu [items]="menu()" [aria-label]="text('actions')" />

      <!-- Cancel selection: the bar leaves with the selection, and focus moves to the results. Its short label drops
           on a narrow page as Export's and Import's do (the global search styles); its name stays. -->
      <button
        tmButton
        type="button"
        data-tm-selection-clear
        [attr.aria-label]="text('clear')"
        [title]="text('clear')"
        (click)="clear()"
      >
        <tm-icon [svg]="glyphs.clear" /><span class="tm-search-bulk-label">{{ text('cancel') }}</span>
      </button>
    }
  `,
})
export class ɵTmSearchBulk implements OnInit {
  readonly #injector = inject(Injector);
  readonly #l10n = inject(TmLocalization);
  readonly #actions = inject(TmPageActions);
  readonly #permissions = inject(TmPermissions);
  readonly #destroyRef = inject(DestroyRef);
  readonly #document = inject(DOCUMENT);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** What the host hands the bar. */
  readonly page: InputSignal<ɵTmSearchBulkPage> = input.required<ɵTmSearchBulkPage>();

  /** How many rows are selected. */
  protected readonly count = computed(() => this.page().context.selection().size);

  /** The count's text: "{n} items selected", or "{n} selected" below sm. */
  protected readonly countText = computed(() =>
    this.#l10n.ɵtext(this.page().compact() ? 'tm.searchBulk.selectedShort' : 'tm.searchBulk.selected', { n: this.count() })(),
  );

  /** Whether a bulk action runs, from its invocation to its end. */
  protected readonly busy = signal(false);

  /** The glyphs of the Actions button and Clear selection. */
  protected readonly glyphs = { down: ChevronDown, clear: X };

  /** The bulk actions, by the menu group they belong to, in registration order. */
  readonly #entries = signal<readonly (TmBulkEntry & { readonly group: TmBulkGroup })[]>([]);

  /** The Actions menu's groups: the exports, the state, the entity's actions, the declared ones, then the deletes. */
  protected readonly menu = computed<readonly TmMenuGroup[]>(() => {
    const busy = this.busy();
    const text = (key: string): string => this.#l10n.ɵtext(key)();
    const groups: TmMenuItem[][] = [];
    for (const group of ['export', 'state', 'entity', 'page', 'delete'] as const) {
      groups.push(
        this.#entries()
          .filter((entry) => entry.group === group && entry.shown())
          .map((entry) => {
            const enabled = entry.enabled();
            const reason = enabled ? null : entry.reason();
            return {
              id: entry.id,
              label: text(entry.labelKey),
              ...(entry.icon !== undefined && { icon: entry.icon }),
              ...(reason === null ? { disabled: !enabled || busy } : { disabledReason: reason }),
              action: () => void this.#actions.invoke(entry.exportArgs ? 'search.export' : entry.id, entry.exportArgs ?? {}, 'user'),
            };
          }),
      );
    }
    return groups.filter((items) => items.length > 0).map((items): TmMenuGroup => ({ group: true, items }));
  });

  /**
   * A string of the bar's own, in the active language.
   *
   * @param key - Its key under `tm.searchBulk`.
   * @returns The string.
   */
  protected readonly text: (key: string) => string = (key) => this.#l10n.ɵtext(`tm.searchBulk.${key}`)();

  /** Registers the strings and the icons. */
  constructor() {
    this.#l10n.ɵregisterStrings('searchBulk', ɵTM_SEARCH_BULK_STRINGS_EN);
    const icons = inject(TmIconRegistry);
    const missing = Object.entries(ICONS).filter(([name]) => icons.get(name) === undefined);
    if (missing.length > 0) {
      icons.register(Object.fromEntries(missing));
    }
  }

  /** Registers the page actions over the selection, once the host's input is set, and tells the host the bar is there. */
  ngOnInit(): void {
    const page = untracked(this.page);
    const { context, actions: declared } = page;
    const entity = untracked(() => context.descriptor).name;
    const size = computed(() => context.selection().size);
    const entityActions = this.#injector.get(TmEntityActions);

    // --- search.select: the assistant's way to change the selection ---
    this.#actions.register(
      {
        id: 'search.select',
        labelKey: 'tm.searchBulk.select',
        params: SELECT_PARAMS,
        invoke: (args) => {
          const { ids, mode } = args as { readonly ids: readonly TmId[]; readonly mode: 'add' | 'remove' | 'replace' };
          context.select(ids, mode);
          return Promise.resolve({ outcome: 'done', data: { selected: untracked(size) } });
        },
      },
      this.#destroyRef,
    );

    // --- The bulk actions, registered again whenever the entity's metadata, its actions or the declared ones change ---
    const plan = computed<TmBulkPlan>(
      () => {
        const { segment, operations, capabilities, limits } = context.descriptor;
        return { segment, operations, capabilities, maxIds: limits.maxIds, offered: entityActions.offered(entity, { bulk: true }), declared: declared() };
      },
      { equal: samePlan },
    );
    this.#follow(plan, (current, destroyRef) => this.#register(current, entity, entityActions, size, destroyRef));
    page.ready();
  }

  /**
   * Registers the bulk actions of one plan, for as long as it stands, and
   * lists them in the Actions menu.
   *
   * @param plan - The entity's metadata and actions the bulk actions rest on.
   * @param entity - The entity's name.
   * @param entityActions - The entity actions.
   * @param size - How many rows are selected.
   * @param destroyRef - The plan's lifetime, which removes its registrations.
   */
  #register(plan: TmBulkPlan, entity: string, entityActions: TmEntityActions, size: Signal<number>, destroyRef: DestroyRef): void {
    const { segment, operations, capabilities, maxIds } = plan;
    const permissions = this.#permissions;

    // --- The gate every bulk action shares: rows selected, no more than the entity's maxIds, and the grant ---
    const tooMany = computed(() => (maxIds > 0 && size() > maxIds ? this.#l10n.ɵtext('tm.searchBulk.tooMany', { max: maxIds })() : null));
    const gate = (allowed: Signal<boolean>, refusal: Signal<string | null>): Pick<TmBulkEntry, 'enabled' | 'reason'> => ({
      enabled: computed(() => size() > 0 && tooMany() === null && allowed()),
      // An empty selection is transient, and says nothing.
      reason: computed(() => (size() === 0 ? null : (tooMany() ?? (allowed() ? null : refusal())))),
    });
    const permitted = (operation: TmPermissionOperation): Pick<TmBulkEntry, 'enabled' | 'reason'> =>
      gate(permissions.allows(entity, operation), permissions.disabledReason(entity, operation));
    const always = signal(true).asReadonly();
    const entries: (TmBulkEntry & { readonly group: TmBulkGroup })[] = [];
    const register = (
      group: TmBulkGroup,
      entry: Omit<TmBulkEntry, 'shown'> & { readonly shown?: Signal<boolean> },
      action: Omit<TmPageActionInput, 'id' | 'labelKey' | 'icon' | 'enabled' | 'disabledReason'>,
    ): void => {
      entries.push({ ...entry, shown: entry.shown ?? always, group });
      this.#actions.register(
        {
          id: entry.id,
          labelKey: entry.labelKey,
          ...(entry.icon !== undefined && { icon: entry.icon }),
          group: 'menu',
          enabled: entry.enabled,
          disabledReason: entry.reason,
          ...action,
        },
        destroyRef,
      );
    };

    // --- Export and Export for import over the selection, which the Export controls' page action runs; a drill-through list imports nothing ---
    if (segment !== null) {
      for (const { kind, labelKey, operation } of EXPORTS) {
        if (operations.has(operation) && (operation === 'export' || untracked(this.page).context.mode !== 'list')) {
          entries.push({
            id: `search.export.${kind}`,
            labelKey: `tm.searchBulk.${labelKey}`,
            shown: always,
            group: 'export',
            exportArgs: { kind, scope: 'selection' },
            ...permitted(operation),
          });
        }
      }
    }

    // --- Activate and Deactivate, on an activatable entity ---
    if (segment !== null && capabilities.has('activatable') && operations.has('save')) {
      for (const verb of ['activate', 'deactivate'] as const) {
        register(
          'state',
          { id: `search.${verb}`, labelKey: `tm.searchBulk.${verb}`, icon: verb === 'activate' ? 'circle-check' : 'circle-off', ...permitted('activate') },
          { order: 20, invoke: () => this.#run(`search.${verb}`, { kind: 'write', verb }) },
        );
      }
    }

    // --- The entity's own actions over a selection: neither single-target nor declared `bulk: false` ---
    plan.offered.forEach((action, index) => {
      const id = ɵtmEntityActionId(entity, action.name);
      const icon = action.declaration?.icon;
      register(
        'entity',
        { id, labelKey: ɵtmEntityActionLabelKey(this.#l10n, entity, action), ...(icon !== undefined && { icon }), ...permitted(`action:${action.name}`) },
        {
          order: 100 + index,
          destructive: action.destructive,
          ...(action.destructive && { confirm: this.#question(entityActions, entity, action, size) }),
          ...(action.arguments !== undefined && { params: action.arguments }),
          invoke: (args, origin) => this.#run(id, { kind: 'entity', action, ...filled(args, origin) }),
        },
      );
    });

    // --- The declaration's page actions over the selection, in declaration order, each shown while its requires holds ---
    for (const action of plan.declared) {
      const required = action.requires;
      const shown = required === undefined ? always : permissions.can(required[0], required[1]);
      register(
        'page',
        { id: action.id, labelKey: action.labelKey, ...(action.icon !== undefined && { icon: action.icon }), shown, ...gate(shown, signal(null)) },
        {
          ...(action.order !== undefined && { order: action.order }),
          destructive: action.destructive === true,
          ...(action.confirm !== undefined && { confirm: action.confirm }),
          invoke: () => this.#run(action.id, { kind: 'page', declared: action }),
        },
      );
    }

    // --- Delete, and on a tree Delete with descendants, each asking first ---
    if (segment !== null && operations.has('delete')) {
      for (const tree of capabilities.has('tree') ? [false, true] : [false]) {
        const verb = tree ? 'delete-with-descendants' : 'delete';
        register(
          'delete',
          { id: `search.${verb}`, labelKey: tree ? 'tm.searchBulk.deleteTree' : 'tm.searchBulk.delete', icon: 'trash', ...permitted('delete') },
          {
            order: 90,
            destructive: true,
            confirm: {
              titleKey: tree ? 'tm.searchBulk.confirmDeleteTree' : 'tm.searchBulk.confirmDelete',
              messageKey: 'tm.searchBulk.cannotUndo',
              args: () => ({ n: untracked(size) }),
            },
            invoke: () => this.#run(`search.${verb}`, { kind: 'write', verb }),
          },
        );
      }
    }
    this.#entries.set(entries);
  }

  /**
   * Makes what a value calls for, for as long as the value stands: each
   * change ends the previous lifetime, removing its registrations, and
   * starts a new one.
   *
   * @param value - The value.
   * @param make - Makes what the value calls for, tied to the lifetime it is handed.
   */
  #follow<V>(value: Signal<V>, make: (value: V, destroyRef: DestroyRef) => void): void {
    let lifetime: DestroyableInjector | null = null;
    this.#destroyRef.onDestroy(() => lifetime?.destroy());
    effect(
      () => {
        const current = value();
        untracked(() => {
          lifetime?.destroy();
          lifetime = Injector.create({ providers: [], parent: this.#injector });
          make(current, lifetime.get(DestroyRef));
        });
      },
      { injector: this.#injector },
    );
  }

  /** Clears the selection: the bar leaves with it, and focus moves to the results. */
  protected clear(): void {
    untracked(this.page).context.select([], 'replace');
    this.#settled(true);
  }

  /**
   * The question a destructive entity action asks: its declaration's, else
   * the default, over the rows selected when it asks.
   *
   * @param actions - The entity actions.
   * @param entity - The entity's name.
   * @param action - The action.
   * @param size - How many rows are selected.
   * @returns The confirmation.
   */
  #question(actions: TmEntityActions, entity: string, action: TmEntityActionDescriptor, size: Signal<number>): NonNullable<TmPageActionInput['confirm']> {
    const { titleKey, messageKey } = actions.confirmation(entity, action.name, 1);
    return {
      titleKey,
      messageKey,
      args: () => {
        const args = actions.confirmation(entity, action.name, untracked(size)).args;
        return args === undefined ? {} : untracked(args);
      },
    };
  }

  /**
   * Runs a bulk action over the selected rows, from the chunk that holds
   * the runs, loaded on first use. One runs at a time: another is refused
   * as busy. A chunk that cannot load is presented as the offline failure
   * it is.
   *
   * @param id - The page action's id.
   * @param request - What the action writes.
   * @returns How it ended.
   */
  async #run(id: string, request: ɵTmSearchBulkRequest): Promise<TmActionResult> {
    const page = untracked(this.page);
    const ids = [...untracked(page.context.selection)];
    if (untracked(this.busy)) {
      return { outcome: 'refused', reason: 'busy' };
    }
    if (ids.length === 0) {
      return { outcome: 'refused', reason: 'disabled' };
    }
    // --- Busy from the invocation, so a second one waits while the run's code loads ---
    this.busy.set(true);
    try {
      let chunk: typeof import('./tm-search-bulk-run');
      try {
        chunk = await ɵtmLoad(() => ɵtmSearchBulkRunLoader.load());
      } catch (error) {
        const { TmErrorPresenter } = await import('@tellma/core/errors');
        void this.#injector.get(EnvironmentInjector).get(TmErrorPresenter).present(error as TmApiError, { kind: 'action', entity: page.context.descriptor.name });
        return { outcome: 'failed', error };
      }
      const host: ɵTmSearchBulkHost = {
        injector: page.injector,
        context: page.context,
        speak: (message) => page.speak(message),
        settled: () => this.#settled(false),
      };
      return await chunk.ɵtmSearchBulkRun(host, id, request, ids);
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * Moves focus to the results once the bar has left, when the bar held it
   * or nothing does; focus elsewhere stays where the user put it.
   *
   * @param clicked - Whether Clear selection was pressed, so the bar holds focus.
   */
  #settled(clicked: boolean): void {
    const active = this.#document.activeElement;
    if (!clicked && active !== null && active !== this.#document.body && !this.#element.contains(active)) {
      return;
    }
    afterNextRender(
      () => {
        const region = this.#document.getElementById(untracked(this.page).region);
        // The grid's, the tree grid's or the tiles' tab stop.
        region?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
      },
      { injector: this.#injector },
    );
  }
}

/**
 * Whether two plans register the same bulk actions: the same segment, cap,
 * operations and capabilities, and the same actions in the same order.
 *
 * @param a - One plan.
 * @param b - The other.
 * @returns Whether they are the same.
 */
function samePlan(a: TmBulkPlan, b: TmBulkPlan): boolean {
  const sameSet = <T>(x: ReadonlySet<T>, y: ReadonlySet<T>): boolean => x.size === y.size && [...x].every((item) => y.has(item));
  const sameList = <T>(x: readonly T[], y: readonly T[]): boolean => x.length === y.length && x.every((item, index) => item === y[index]);
  return (
    a.segment === b.segment &&
    a.maxIds === b.maxIds &&
    sameSet(a.operations, b.operations) &&
    sameSet(a.capabilities, b.capabilities) &&
    sameList(a.offered, b.offered) &&
    sameList(a.declared, b.declared)
  );
}

/**
 * The arguments an assistant's invocation fills an entity action's dialog with.
 *
 * @param args - The invocation's arguments.
 * @param origin - Who invoked it.
 * @returns The dialog's start, if any.
 */
function filled(args: TmJson, origin: TmActionOrigin): { readonly args?: TmJsonObject } {
  return origin === 'assistant' && args !== null && typeof args === 'object' && !Array.isArray(args) ? { args: args as TmJsonObject } : {};
}
