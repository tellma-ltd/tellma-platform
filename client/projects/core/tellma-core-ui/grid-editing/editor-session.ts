// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// The editor-session's view half: mounts exactly one live editor into the
// active cell's outlet (a consumer `*tmGridEditor` template or a built-in
// editor component), captures the hosted control's self-registration
// through a cell-scoped injector providing TM_CELL_EDITOR_HOST, and
// destroys the mounted view on commit/cancel. The engine's
// `TmGridEditState` owns the session STATE; this class owns its DOM.

import {
  Injector,
  type ComponentRef,
  type EmbeddedViewRef,
  type OutputRefSubscription,
  type Signal,
  type TemplateRef,
  type Type,
  type ViewContainerRef,
} from '@angular/core';

import type { TmCellEditor, TmCellEditorHost } from '@tellma/core-ui/contracts';
import { TM_CELL_EDITOR_HOST } from '@tellma/core-ui';

import type {
  ɵTmEntityAdoptedSearch,
  TmEntityId,
  TmEntityPickerPage,
  TmEntitySearchFn,
} from '@tellma/core-ui/entity-picker';

import { ɵTmGridEditorPane } from './editor-pane';
import {
  ɵTmGridDateEditor,
  ɵTmGridEntityEditor,
  ɵTmGridEnumEditor,
  ɵTmGridNumberEditor,
  ɵTmGridTextEditor,
} from './editors';

/**
 * Angular's development-mode flag. Production builds define it `false`,
 * which drops the checks it guards; read through `typeof`, so code running
 * where nothing defines it never throws.
 */
declare const ngDevMode: unknown;

/**
 * The context a consumer `*tmGridEditor` template renders with: the cell's
 * value when the editor opened, the row, whether the editor only shows
 * the cell, and the commit a pick makes. Declared here by shape, so this
 * entry point never imports the grid it serves.
 */
export interface ɵTmGridEditorTemplateContext {
  /** The cell's value when the editor opened. */
  readonly $implicit: unknown;
  /** The row being edited (`undefined` on the new-row placeholder). */
  readonly row: unknown;
  /** Whether the editor shows the cell read-only (a popup column's read-only pane). */
  readonly readonly: boolean;
  /** Commits the editor and closes the cell, as a pick in a built-in dropdown does; a read-only view only closes. */
  readonly commit: () => void;
}

/**
 * A popup column's pane, resolved against the defaults: its editor opens
 * over the cell instead of in the cell box. Declared here by shape, as
 * above.
 */
export interface ɵTmGridEditorPopupVm {
  /** The pane's least inline size, in px. */
  readonly minWidth: number;
  /** The pane's greatest block size, in px; the content scrolls inside beyond it. */
  readonly maxHeight: number;
  /** The column header, which labels a pane holding more than one control. */
  readonly header: Signal<string>;
}

/** Which editor source a mount resolved to. */
export type ɵTmGridEditorKind = 'text' | 'number' | 'date' | 'enum' | 'entity' | 'template';

/** What the session mounts for one open editor. */
export type ɵTmGridEditorMountConfig =
  | {
      readonly kind: 'template';
      /** The consumer's `*tmGridEditor` template. */
      readonly template: TemplateRef<ɵTmGridEditorTemplateContext>;
      /** The template's context (value at open + row). */
      readonly context: ɵTmGridEditorTemplateContext;
    }
  | {
      readonly kind: 'text';
      /** The accessible name (column header). */
      readonly label: string;
    }
  | {
      readonly kind: 'number';
      /** The accessible name (column header). */
      readonly label: string;
    }
  | {
      readonly kind: 'date';
      /** The accessible name (column header). */
      readonly label: string;
      /** Called when the user picks a date in the calendar popup. */
      onActivation(): void;
    }
  | {
      readonly kind: 'enum';
      /** The accessible name (column header). */
      readonly label: string;
      /** The column's options. */
      readonly options: readonly unknown[];
      /** Maps an option to its display label. */
      readonly optionLabel: ((option: unknown) => string) | undefined;
      /** Maps an option to the value written to the model. */
      readonly optionValue: ((option: unknown) => unknown) | undefined;
      /** Called when the user activates an option (commit-and-close). */
      onActivation(): void;
    }
  | {
      readonly kind: 'entity';
      /** The accessible name (column header). */
      readonly label: string;
      /** The column's search facility. */
      readonly search: TmEntitySearchFn<unknown>;
      /** Maps a search result to its id. */
      readonly itemId: (item: unknown) => TmEntityId;
      /** Maps a search result to its display text. */
      readonly itemLabel: (item: unknown) => string;
      /** Maps a search result to its description line, if the column binds one. */
      readonly itemDescription: ((item: unknown) => string | null) | undefined;
      /** Maps a search result to its label parts, if the column binds them. */
      readonly itemLabelParts: ((item: unknown) => readonly string[] | null) | undefined;
      /** The committed-id display resolver (the column's `format`, adapted). */
      readonly displayWith: ((id: unknown) => string | null) | undefined;
      /** The column's advanced-search page, if any. */
      readonly advancedSearch: TmEntityPickerPage | undefined;
      /** The column's create page, if any. */
      readonly create: TmEntityPickerPage | undefined;
      /** The column's edit page, if any. */
      readonly edit: TmEntityPickerPage | undefined;
      /** Called on pick-commits that close the cell (commit-and-close). */
      onActivation(): void;
    };

/** One mounted editor: the registered control plus its view's lifetime. */
export interface ɵTmGridMountedEditor {
  /** The editor source that was mounted. */
  readonly kind: ɵTmGridEditorKind;
  /** The control registered through TM_CELL_EDITOR_HOST. */
  readonly editor: TmCellEditor<unknown>;
  /** Whether the editor's dropdown panel is open (dropdown editors, else false). */
  isDropdownOpen(): boolean;
  /** Opens the editor's dropdown panel (dropdown editors, else a no-op). */
  openDropdown(): void;
  /**
   * Entity only: installs text WITHOUT searching or opening the dropdown —
   * edit-mode opens show the display text (or an errored cell's raw text)
   * quietly, where `seed()` would search.
   */
  setTextQuiet?(text: string): void;
  /**
   * Entity only: takes over the editor's own search for `text` — the set it
   * already settled, the request still in flight for it, or the query still
   * inside its coalescing window (flushed rather than dropped) — so the
   * grid can decide a typed commit from the search the user already asked
   * for.
   * The request is detached from the editor's lifetime, so the returned
   * `abort` becomes the only handle; returns `null` when the editor has
   * nothing for this exact text.
   */
  adoptSearch?(text: string): ɵTmEntityAdoptedSearch<unknown> | null;
}

/**
 * Mount/teardown of the single live editor view. The outlet is the
 * `ng-container` the shared view template renders inside the editing
 * cell's `[data-tm-editor]` container; the editing controller forces that
 * outlet into existence synchronously (see its `mount`) and then asks this
 * class to mount into it.
 */
export class ɵTmGridEditorSession {
  /** The staged mount, waiting for its outlet; `null` when none is staged. */
  private pending: ɵTmGridEditorMountConfig | null = null;
  /** Whether the staged mount shows its cell read-only. */
  private pendingReadonly = false;
  /** The staged mount's popup pane, or `null` to mount in the cell box. */
  private pendingPopup: ɵTmGridEditorPopupVm | null = null;
  /** The mounted editor, or `null` while nothing is live. */
  private mounted: ɵTmGridMountedEditor | null = null;
  /** Destroys the mounted view, or `null` while nothing is live. */
  private destroyView: (() => void) | null = null;
  /** The mounted dropdown editor's activation subscription, if any. */
  private activationSub: OutputRefSubscription | null = null;

  /**
   * @param injector The grid's injector, parent of each cell-scoped one.
   * @param outlet Reads the editing cell's outlet, or `null` while none renders.
   */
  constructor(
    private readonly injector: Injector,
    private readonly outlet: () => ViewContainerRef | null,
  ) {}

  /** The mounted editor, or `null` while nothing is live. */
  current(): ɵTmGridMountedEditor | null {
    return this.mounted;
  }

  /**
   * Stages the next mount; `mountIfReady` performs it once the outlet
   * exists. A `readonly` mount sets a built-in editor's `readonly` input (a
   * template reads it from its context); a `popup` mount puts the editor in
   * a pane over the cell.
   */
  stage(
    config: ɵTmGridEditorMountConfig,
    readonly = false,
    popup: ɵTmGridEditorPopupVm | null = null,
  ): void {
    this.pending = config;
    this.pendingReadonly = readonly;
    this.pendingPopup = popup;
  }

  /**
   * Mounts the staged editor into the current outlet. Creation runs the
   * view's creation pass synchronously, so the hosted control constructs —
   * and registers through TM_CELL_EDITOR_HOST — before this returns; one
   * `detectChanges` flushes the initial bindings so the editor is
   * focusable and seeded within the same task (the IME requirement).
   * Returns the mounted editor, or `null` when nothing registered (a
   * dev-mode error) or no outlet exists.
   */
  mountIfReady(): ɵTmGridMountedEditor | null {
    const config = this.pending;
    const cellOutlet = this.outlet();
    if (config === null || cellOutlet === null) {
      return this.mounted;
    }
    this.pending = null;
    this.destroy();

    // A popup column's editor (spec 0010 §C.15) mounts inside its pane,
    // which renders (and attaches its overlay) synchronously first.
    const readonly = this.pendingReadonly;
    const popup = this.pendingPopup;
    const pane = popup === null ? null : cellOutlet.createComponent(ɵTmGridEditorPane);
    let outlet = cellOutlet;
    if (pane !== null) {
      pane.setInput('popup', popup);
      pane.setInput('readonly', readonly);
      pane.changeDetectorRef.detectChanges();
      outlet = pane.instance.outlet()!;
    }

    let registered: TmCellEditor<unknown> | null = null;
    let registrations = 0;
    const host: TmCellEditorHost = {
      register: (editor) => {
        registered = editor;
        registrations++;
      },
    };
    const cellInjector = Injector.create({
      providers: [{ provide: TM_CELL_EDITOR_HOST, useValue: host }],
      parent: this.injector,
    });

    // A built-in editor: created in the cell-scoped injector, named by the
    // column header, read-only when the mount asks for it.
    const create = <C>(type: Type<C>, label: string): ComponentRef<C> => {
      const ref = outlet.createComponent(type, { injector: cellInjector });
      ref.setInput('label', label);
      if (readonly) {
        ref.setInput('readonly', true);
      }
      return ref;
    };

    let isDropdownOpen: () => boolean = () => false;
    let openDropdown: () => void = () => undefined;
    let setTextQuiet: ((text: string) => void) | undefined;
    let adoptSearch: ɵTmGridMountedEditor['adoptSearch'];

    if (config.kind === 'template') {
      const view: EmbeddedViewRef<ɵTmGridEditorTemplateContext> =
        outlet.createEmbeddedView(config.template, config.context, { injector: cellInjector });
      view.detectChanges();
      this.destroyView = () => view.destroy();
      // A template's control with a panel of choices gates the editing keymap
      // and opens on Alt+ArrowDown through the editor contract, as an enum's does.
      isDropdownOpen = () => registered?.isDropdownOpen?.() ?? false;
      openDropdown = () => registered?.openDropdown?.();
    } else if (config.kind === 'text') {
      const ref = create(ɵTmGridTextEditor, config.label);
      ref.changeDetectorRef.detectChanges();
      this.destroyView = () => ref.destroy();
    } else if (config.kind === 'number') {
      const ref = create(ɵTmGridNumberEditor, config.label);
      ref.changeDetectorRef.detectChanges();
      this.destroyView = () => ref.destroy();
    } else if (config.kind === 'date') {
      const ref = create(ɵTmGridDateEditor, config.label);
      ref.changeDetectorRef.detectChanges();
      // The dropdown hooks make the editing keymap's dropdown gate and the
      // two-stage Esc compose for date cells exactly as for enum cells.
      this.activationSub = ref.instance.activated.subscribe(() => config.onActivation());
      isDropdownOpen = () => ref.instance.isPopupOpen();
      openDropdown = () => ref.instance.openPopup();
      this.destroyView = () => ref.destroy();
    } else if (config.kind === 'entity') {
      const ref = create(ɵTmGridEntityEditor, config.label);
      ref.setInput('search', config.search);
      ref.setInput('itemId', config.itemId);
      ref.setInput('itemLabel', config.itemLabel);
      ref.setInput('itemDescription', config.itemDescription);
      ref.setInput('itemLabelParts', config.itemLabelParts);
      ref.setInput('displayWith', config.displayWith);
      ref.setInput('advancedSearch', config.advancedSearch);
      ref.setInput('create', config.create);
      ref.setInput('edit', config.edit);
      ref.changeDetectorRef.detectChanges();
      this.activationSub = ref.instance.activated.subscribe(() => config.onActivation());
      isDropdownOpen = () => ref.instance.isDropdownOpen();
      openDropdown = () => ref.instance.openDropdown();
      setTextQuiet = (text) => ref.instance.setText(text);
      adoptSearch = (text) => ref.instance.adoptSearch(text);
      this.destroyView = () => ref.destroy();
    } else {
      const ref = create(ɵTmGridEnumEditor, config.label);
      ref.setInput('options', config.options);
      ref.setInput('optionLabel', config.optionLabel);
      ref.setInput('optionValue', config.optionValue);
      ref.changeDetectorRef.detectChanges();
      this.activationSub = ref.instance.activated.subscribe(() => config.onActivation());
      isDropdownOpen = () => ref.instance.panelOpen();
      openDropdown = () => ref.instance.openPanel();
      this.destroyView = () => ref.destroy();
    }
    if (pane !== null) {
      // The pane goes with its editor, the overlay with it.
      const destroyEditor = this.destroyView;
      this.destroyView = () => {
        destroyEditor();
        pane.destroy();
      };
    }

    if (typeof ngDevMode !== 'undefined' && ngDevMode && registrations > 1) {
      // A composite whose own controls registered too: the last one would
      // silently become the cell's editor.
      this.destroy();
      throw new Error(
        `tm-grid: ${registrations} controls registered as the cell editor — a composite ` +
          'editor must provide its own TM_CELL_EDITOR_HOST to its controls and register ' +
          "itself through the grid's, injected with { skipSelf: true }.",
      );
    }
    if (registered === null) {
      this.destroy();
      if (typeof ngDevMode !== 'undefined' && ngDevMode) {
        throw new Error(
          'tm-grid: the cell editor mounted nothing that implements TmCellEditor — ' +
            'a *tmGridEditor template must host a control that injects ' +
            'TM_CELL_EDITOR_HOST and registers itself on construction ' +
            '(every tm-* form control does).',
        );
      }
      return null;
    }
    this.mounted = {
      kind: config.kind,
      editor: registered,
      isDropdownOpen,
      openDropdown,
      ...(setTextQuiet !== undefined ? { setTextQuiet } : {}),
      ...(adoptSearch !== undefined ? { adoptSearch } : {}),
    };
    return this.mounted;
  }

  /** Destroys the mounted editor view (commit, cancel, mode flips, disposal). */
  destroy(): void {
    this.activationSub?.unsubscribe();
    this.activationSub = null;
    this.destroyView?.();
    this.destroyView = null;
    this.mounted = null;
  }
}
