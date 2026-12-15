// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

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
  untracked,
} from '@angular/core';
import {
  type TmActionResult,
  type TmApiError,
  type TmEntityOperation,
  type TmId,
  type TmJson,
  type TmJsonSchema,
  TmLocalization,
  TmPageActions,
  TmPermissions,
} from '@tellma/core';
import { ɵtmLoad } from '@tellma/core/entity';
import { TmButton } from '@tellma/core-ui/button';
import { TmIcon } from '@tellma/core-ui/icon';
import { TmMenu, type TmMenuItem, TmMenuTrigger } from '@tellma/core-ui/menu';
import ChevronDown from 'lucide/dist/esm/icons/chevron-down.mjs';
import Download from 'lucide/dist/esm/icons/download.mjs';
import Upload from 'lucide/dist/esm/icons/upload.mjs';

import type { ɵTmSearchBulkPage } from './tm-search-bulk-host';
import type { ɵTmSearchExportKind } from './tm-search-export-run';
import { ɵTM_SEARCH_TRANSFER_STRINGS_EN } from './tm-search-transfer-strings';

// The search page's Export and Import controls (spec 0030 §3.1, §3.2,
// §13.2, §13.3, §19), which the search host loads in a deferred block right
// after its first render, so the route's first load carries none of them.
// In the leading group after Create: the Export menu (Export grid, Export
// for import, the import template), a plain Export button when the entity
// offers one export only, as a child surface does, and the Import button.
// A drill-through list imports nothing (spec 0030 §17), so it offers a
// plain Export, the import's file and template riding Import. Below `sm`, their items open the More menu instead; while rows are
// selected, the selection bar has their place. Each item is disabled with
// its reason while a permission or the tenant's state refuses it. The
// controls register `search.export { kind, scope? }` and `search.import`,
// which the controls, the selection bar's export items, a shortcut and the
// assistant all invoke through the dispatcher; what an export does when it
// runs, and the import dialog, each load in a chunk of their own on first
// use.

/** What an export may be over: the query on screen, or the selected rows. */
type TmExportScope = 'query' | 'selection';

/**
 * The exports `search.export` runs, with the operation each needs and its label's key, in the Export menu's order. The
 * import template is not in the menu (`menu: false`), where it would read as a command to import: the Import dialog
 * offers it.
 */
const EXPORTS: readonly { readonly kind: ɵTmSearchExportKind; readonly operation: TmEntityOperation; readonly labelKey: string; readonly menu: boolean }[] = [
  { kind: 'grid', operation: 'export', labelKey: 'grid', menu: true },
  { kind: 'for-import', operation: 'import', labelKey: 'forImport', menu: true },
  { kind: 'template', operation: 'import', labelKey: 'template', menu: false },
];

/** The arguments of `search.export`, as a JSON Schema: which file, and over which rows. */
const EXPORT_PARAMS: TmJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['kind'],
  properties: {
    kind: { enum: EXPORTS.map((entry) => entry.kind) },
    scope: { enum: ['query', 'selection'] },
  },
};

/**
 * The resource segment the page reads: its rows request's, which a
 * drill-through list over a child surface names, else the entity's.
 *
 * @param page - What the host hands the controls.
 * @returns The segment, such as `customers`.
 */
function segmentOf(page: ɵTmSearchBulkPage): string {
  const route = untracked(page.request)?.route;
  return route === undefined ? (page.context.descriptor.segment ?? '') : route.slice(0, route.lastIndexOf('/'));
}

/** The chunks the controls load on first use, which a test may replace to hold or fail a load. Internal. */
export const ɵtmSearchTransferLoader: {
  /** Loads what an export does when it runs. */
  export: () => Promise<typeof import('./tm-search-export-run')>;
  /** Loads the import dialog. */
  import: () => Promise<typeof import('./tm-import-dialog')>;
} = { export: () => import('./tm-search-export-run'), import: () => import('./tm-import-dialog') };

/**
 * The search page's Export menu and Import button, and their page actions.
 * Internal: the search host renders it in a deferred block.
 */
@Component({
  selector: 'tm-search-transfer',
  imports: [TmButton, TmIcon, TmMenu, TmMenuTrigger],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* The controls are items of the toolbar's own row; the Export menu's host, its panel in the overlay, takes no gap. */
    :host,
    tm-menu {
      display: contents;
    }
  `,
  template: `
    @if (shown()) {
      <!-- Export: a menu of its files, or a plain button when the entity offers one; busy while an export runs. Each
           button leads with its icon; its label drops on a narrow page (the global search styles), and its name stays. -->
      @if (exports().length > 1) {
        <button tmButton type="button" data-tm-export [attr.aria-label]="label.export()" [pending]="exporting()" [tmMenuTriggerFor]="exportMenu">
          <tm-icon [svg]="glyphs.export" /><span class="tm-search-transfer-label">{{ label.export() }}</span><tm-icon [svg]="glyphs.down" />
        </button>
        <tm-menu #exportMenu [items]="exports()" [aria-label]="label.export()" />
      } @else if (exports()[0]; as only) {
        <button
          tmButton
          type="button"
          data-tm-export
          [attr.aria-label]="label.export()"
          [pending]="exporting()"
          [disabledReason]="only.disabledReason ?? null"
          (click)="only.action()"
        >
          <tm-icon [svg]="glyphs.export" /><span class="tm-search-transfer-label">{{ label.export() }}</span>
        </button>
      }

      <!-- Import, while the entity imports, disabled with its reason while it may not. -->
      @if (importItem(); as item) {
        <button tmButton type="button" data-tm-import [attr.aria-label]="item.label" [disabledReason]="item.disabledReason ?? null" (click)="item.action()">
          <tm-icon [svg]="glyphs.import" /><span class="tm-search-transfer-label">{{ item.label }}</span>
        </button>
      }
    }
  `,
})
export class ɵTmSearchTransfer implements OnInit {
  readonly #injector = inject(Injector);
  readonly #l10n = inject(TmLocalization);
  readonly #actions = inject(TmPageActions);
  readonly #permissions = inject(TmPermissions);
  readonly #destroyRef = inject(DestroyRef);

  /** What the host hands the controls. */
  readonly page: InputSignal<ɵTmSearchBulkPage> = input.required<ɵTmSearchBulkPage>();

  /** The glyphs of the Export and Import buttons, and the Export menu's chevron. */
  protected readonly glyphs = { export: Download, import: Upload, down: ChevronDown };

  /** The entity's name. */
  readonly #entity = computed(() => this.page().context.descriptor.name);

  /** The operations the controls offer: the entity's endpoint's, but no import in a drill-through list. */
  readonly #operations = computed(() => {
    const { mode, descriptor } = this.page().context;
    return new Set([...descriptor.operations].filter((operation) => operation !== 'import' || mode !== 'list'));
  });

  /** Whether the controls show in the toolbar: from `sm` up, and while no rows are selected. */
  protected readonly shown = computed(() => !this.page().compact() && !this.page().selecting());

  /** Whether an export runs, from its invocation to its end. */
  protected readonly exporting = computed(() => this.#actions.running().has('search.export'));

  /** The Export menu's items: each export the entity offers, disabled with its reason while it is refused or another runs. */
  protected readonly exports = computed<readonly TmMenuItem[]>(() => {
    const operations = this.#operations();
    const busy = this.exporting();
    return EXPORTS.filter((entry) => entry.menu && operations.has(entry.operation)).map((entry) => ({
      id: `search.export.${entry.kind}`,
      label: this.text(entry.labelKey),
      ...this.#gate(entry.operation, busy),
      action: () => void this.#actions.invoke('search.export', { kind: entry.kind }, 'user'),
    }));
  });

  /** The Import button's item, while the entity imports; `null` otherwise. */
  protected readonly importItem = computed<TmMenuItem | null>(() =>
    this.#operations().has('import')
      ? {
          id: 'search.import',
          label: this.label.import(),
          ...this.#gate('import', this.#actions.running().has('search.import')),
          action: () => void this.#actions.invoke('search.import', {}, 'user'),
        }
      : null,
  );

  /**
   * A string of the controls' own, in the active language.
   *
   * @param key - Its key under `tm.searchTransfer`.
   * @returns The string.
   */
  protected readonly text: (key: string) => string = (key) => this.#l10n.ɵtext(`tm.searchTransfer.${key}`)();

  /** The Export and Import buttons' labels: the search page's, which their stand-ins show before this code lands. */
  protected readonly label = { export: this.#l10n.ɵtext('tm.search.export'), import: this.#l10n.ɵtext('tm.search.import') };

  /** Registers the strings. */
  constructor() {
    this.#l10n.ɵregisterStrings('searchTransfer', ɵTM_SEARCH_TRANSFER_STRINGS_EN);
  }

  /** Hands the More menu its items below `sm`, and registers the page actions once the host's input is set. */
  ngOnInit(): void {
    const page = untracked(this.page);

    // --- Below sm, Export's and Import's items open the More menu; the menu drops them as the controls go ---
    page.more.set(
      computed(() => {
        const item = this.importItem();
        return page.compact() ? [...this.exports(), ...(item === null ? [] : [item])] : [];
      }),
    );
    this.#destroyRef.onDestroy(() => page.more.set(null));

    // --- The page actions, registered again whenever the operations they rest on change ---
    const offered = computed(
      () => {
        const operations = this.#operations();
        return `${operations.has('export')},${operations.has('import')}`;
      },
      { equal: (a, b) => a === b },
    );
    this.#follow(offered, (destroyRef) => this.#register(destroyRef));
  }

  /**
   * Registers `search.export` while the entity offers an export, and
   * `search.import` while it imports, for as long as the operations stand.
   *
   * @param destroyRef - The registrations' lifetime.
   */
  #register(destroyRef: DestroyRef): void {
    const operations = untracked(this.#operations);
    const entity = untracked(this.#entity);
    const permissions = this.#permissions;

    // --- search.export: enabled while any of its files is; the file's own gate holds when it runs ---
    if (EXPORTS.some((entry) => operations.has(entry.operation))) {
      const first = EXPORTS.find((entry) => operations.has(entry.operation))!.operation;
      this.#actions.register(
        {
          id: 'search.export',
          labelKey: 'tm.search.export',
          group: 'menu',
          params: EXPORT_PARAMS,
          enabled: computed(() => EXPORTS.some((entry) => operations.has(entry.operation) && permissions.allows(entity, entry.operation)())),
          disabledReason: permissions.disabledReason(entity, first),
          invoke: (args) => this.#export(args),
        },
        destroyRef,
      );
    }

    // --- search.import: opens the import dialog ---
    if (operations.has('import')) {
      this.#actions.register(
        {
          id: 'search.import',
          labelKey: 'tm.search.import',
          group: 'primary',
          enabled: permissions.allows(entity, 'import'),
          disabledReason: permissions.disabledReason(entity, 'import'),
          invoke: () => this.#import(),
        },
        destroyRef,
      );
    }
  }

  /**
   * An item's state under an operation's gate: disabled with the reason
   * while it is refused, else disabled while it or another of its kind
   * runs.
   *
   * @param operation - The operation the item needs.
   * @param busy - Whether it runs.
   * @returns The item's `disabled` or `disabledReason`.
   */
  #gate(operation: TmEntityOperation, busy: boolean): Pick<TmMenuItem, 'disabled' | 'disabledReason'> {
    const entity = this.#entity();
    if (this.#permissions.allows(entity, operation)()) {
      return { disabled: busy };
    }
    const reason = this.#permissions.disabledReason(entity, operation)();
    // A refusal with no reason yet is transient, such as access still loading, and says nothing.
    return reason === null ? { disabled: true } : { disabledReason: reason };
  }

  /**
   * Runs an export, from the chunk that holds the runs, loaded on first
   * use: the file the arguments name, over the query on screen or the
   * selected rows. A file the entity does not offer or the user may not
   * have, an empty or too large selection, and a query that reads nothing
   * are refused.
   *
   * @param args - The kind, and the scope; the query when omitted.
   * @returns How it ended.
   */
  async #export(args: TmJson): Promise<TmActionResult> {
    const { kind, scope = 'query' } = args as { readonly kind: ɵTmSearchExportKind; readonly scope?: TmExportScope };
    const page = untracked(this.page);
    const { context } = page;
    const entity = untracked(this.#entity);
    const operation = EXPORTS.find((entry) => entry.kind === kind)?.operation;
    if (operation === undefined || !untracked(this.#operations).has(operation)) {
      return { outcome: 'refused', reason: 'disabled' };
    }
    if (!untracked(this.#permissions.allows(entity, operation))) {
      const message = untracked(this.#permissions.disabledReason(entity, operation));
      return { outcome: 'refused', reason: 'disabled', ...(message !== null && { message }) };
    }
    // --- The rows: the template has none, a selection names them, a query sends its clauses ---
    const request = untracked(page.request);
    let ids: readonly TmId[] | null = null;
    if (kind !== 'template' && scope === 'selection') {
      ids = [...untracked(context.selection)];
      const { maxIds } = context.descriptor.limits;
      if (ids.length === 0 || (maxIds > 0 && ids.length > maxIds)) {
        return { outcome: 'refused', reason: 'disabled' };
      }
    } else if (kind !== 'template' && request === null) {
      // A drill-through list whose filter is not valid reads nothing, and exports nothing.
      return { outcome: 'refused', reason: 'disabled' };
    }
    let chunk: typeof import('./tm-search-export-run');
    try {
      chunk = await ɵtmLoad(() => ɵtmSearchTransferLoader.export());
    } catch (error) {
      void this.#present(error as TmApiError);
      return { outcome: 'failed', error };
    }
    return chunk.ɵtmSearchExport({ injector: page.injector, context, request, segment: segmentOf(page) }, kind, scope, ids);
  }

  /**
   * Opens the import dialog, from its chunk, loaded on first use; the
   * action ends as the dialog closes.
   *
   * @returns How it ended.
   */
  async #import(): Promise<TmActionResult> {
    const page = untracked(this.page);
    let chunk: typeof import('./tm-import-dialog');
    try {
      chunk = await ɵtmLoad(() => ɵtmSearchTransferLoader.import());
    } catch (error) {
      void this.#present(error as TmApiError);
      return { outcome: 'failed', error };
    }
    await chunk.ɵtmOpenImportDialog({
      injector: page.injector,
      context: page.context,
      segment: segmentOf(page),
      compact: untracked(page.compact),
      template: () => void this.#actions.invoke('search.export', { kind: 'template' }, 'user'),
    });
    return { outcome: 'done' };
  }

  /**
   * Presents a chunk that could not load as the offline failure it is.
   *
   * @param error - The failure.
   */
  async #present(error: TmApiError): Promise<void> {
    const { TmErrorPresenter } = await import('@tellma/core/errors');
    await this.#injector.get(EnvironmentInjector).get(TmErrorPresenter).present(error, { kind: 'action', entity: untracked(this.#entity) });
  }

  /**
   * Makes what a value calls for, for as long as the value stands: each
   * change ends the previous lifetime, removing its registrations, and
   * starts a new one.
   *
   * @param value - The value.
   * @param make - Makes what the value calls for, tied to the lifetime it is handed.
   */
  #follow(value: Signal<unknown>, make: (destroyRef: DestroyRef) => void): void {
    let lifetime: DestroyableInjector | null = null;
    this.#destroyRef.onDestroy(() => lifetime?.destroy());
    effect(
      () => {
        value();
        untracked(() => {
          lifetime?.destroy();
          lifetime = Injector.create({ providers: [], parent: this.#injector });
          make(lifetime.get(DestroyRef));
        });
      },
      { injector: this.#injector },
    );
  }
}
