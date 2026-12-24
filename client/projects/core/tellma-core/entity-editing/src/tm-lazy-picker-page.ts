// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, Injector, type Signal, signal, type Type } from '@angular/core';
import { TmLocalization, TmTelemetry, ɵtmRetryInPlace, ɵtmWithStrings } from '@tellma/core';
import { TM_UI_TRANSLATE } from '@tellma/core-ui';
import { TmButton } from '@tellma/core-ui/button';
import { TmEmptyState } from '@tellma/core-ui/empty-state';
import type { TmEntityPickerPageData } from '@tellma/core-ui/entity-picker';
import { TM_MODAL_DATA, TmModalFooter, TmModalRef } from '@tellma/core-ui/modal';
import { TmSpinner } from '@tellma/core-ui/spinner';
import { ɵTM_PICKER_DEPTH, ɵTM_PICKER_PAGES, type TmEntityPickerContext, type ɵTmPickerPages } from '@tellma/core/entity';

import { ɵTM_PICKER_STRINGS_EN } from './tm-entity-editing-strings';

// The page an entity picker opens in its modal (spec 0029 §14.4): one shim
// for every entity, which loads the search page's picker mode (spec 0030
// §17) or the details page's (spec 0031 §15) inside the modal and renders
// it there, the picker's data and the modal's ref reaching it through the
// modal's injector. Which page a kind loads is a seam each page family
// provides its own half of (the search pages Advanced search, the details
// pages Create and Edit); both halves are built in, and a provided half
// replaces the built-in one. Each page learns how deep in nested picker
// modals it sits. A page that fails to load offers Try again, which loads
// the page again in place after any failure but a module's. A module that
// failed to load stays failed for the life of its document, so only a new
// document recovers it, but the modal cannot tell whether what lies under it
// would survive one: a details page's edit form keeps its draft (spec 0025
// §11), while an action's dialog, a report's parameters or a sharing dialog
// keep nothing. So the modal never reloads the document: it keeps the
// failure, says so again, and leaves Close as the way out.

/** The search entry point, as far as the picker page reads it. */
interface TmSearchPickerModule {
  /** Loads the search page's picker mode, its Advanced search page. */
  readonly ɵtmSearchPickerPage: () => Promise<Type<unknown>>;
}

/** The details entry point, as far as the picker page reads it. */
interface TmDetailsPickerModule {
  /** Loads the details page's picker mode, its Create and Edit page. */
  readonly ɵtmDetailsPickerPage: () => Promise<Type<unknown>>;
}

/**
 * The search and details families' halves, built in, so an app provides
 * nothing for Advanced search, Create and Edit: each page loads with its
 * family's entry point, before any provided half, so a provider of the same
 * half replaces it. The specifiers are cast so that TypeScript does not
 * resolve them: both entry points load this one with `import()` themselves,
 * and the package build would report the dynamic imports back as cycles.
 * The emitted code keeps the literal `import('@tellma/core/search')` and
 * `import('@tellma/core/details')`, which the app's build splits into the
 * search and details chunks.
 */
const BUILT_IN: Required<ɵTmPickerPages> = {
  search: () =>
    ɵtmWithStrings(
      () => (import('@tellma/core/search' as string) as Promise<TmSearchPickerModule>).then((search) => search.ɵtmSearchPickerPage()),
      'search',
    ),
  details: () =>
    ɵtmWithStrings(
      () => (import('@tellma/core/details' as string) as Promise<TmDetailsPickerModule>).then((details) => details.ɵtmDetailsPickerPage()),
      'details',
    ),
};

/** The picker pages open now, oldest first: their count is a new page's depth. */
const openPages = new Set<object>();

/**
 * Registers the pickers' English strings, once per app. Internal.
 *
 * @param localization - The app's localization.
 */
export function ɵtmRegisterPickerStrings(localization: TmLocalization): void {
  localization.ɵregisterStrings('picker', ɵTM_PICKER_STRINGS_EN);
}

/**
 * The page an entity picker opens in its modal for advanced search, a new
 * record or the chosen record's details. It loads the page its context
 * names and renders it in place, under the modal's injector, which also
 * gives the page its depth in nested picker modals; the page reads the
 * picker's data and closes the modal itself. The search page's Advanced
 * search and the details pages' Create and Edit are built in, and a page
 * that fails to load offers a retry. Each page it shows is reported once,
 * with how the modal closed.
 *
 * @example
 * ```ts
 * const page: TmEntityPickerPage = {
 *   component: TmLazyPickerPage,
 *   size: 'lg',
 *   context: { entity: 'gl.Center', filter: null, kind: 'search' } satisfies TmEntityPickerContext,
 * };
 * ```
 */
@Component({
  selector: 'tm-lazy-picker-page',
  imports: [NgComponentOutlet, TmButton, TmEmptyState, TmModalFooter, TmSpinner],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'tm-lazy-picker-page',
    '[attr.aria-busy]': "state() === 'loading' ? 'true' : null",
  },
  styles: `
    /* The page fills the modal's body, which bounds it, so a page whose rows scroll inside it has a definite height. */
    :host {
      display: flex;
      flex-direction: column;
      block-size: 100%;
      min-block-size: 0;
    }
    .tm-lazy-picker-page__loading {
      display: flex;
      align-items: center;
      justify-content: center;
      min-block-size: 12rem;
    }
  `,
  template: `
    @switch (state()) {
      <!-- The loaded page, under the modal's injector -->
      @case ('ready') {
        <ng-container *ngComponentOutlet="page(); injector: pageInjector" />
      }
      <!-- Loading: a spinner in the space the page will take -->
      @case ('loading') {
        <div class="tm-lazy-picker-page__loading"><tm-spinner /></div>
      }
      <!-- The page's code failed to load: a retry -->
      @case ('failed') {
        <tm-empty-state size="panel" tone="error" live="polite" [heading]="failedText()">{{ blocked()?.() }}</tm-empty-state>
        <div tmModalFooter>
          <button tmButton type="button" variant="ghost" (click)="close()">{{ closeText() }}</button>
          <button tmButton type="button" variant="primary" (click)="retry()">{{ retryText() }}</button>
        </div>
      }
    }
  `,
})
export class TmLazyPickerPage {
  readonly #ref: TmModalRef<unknown> = inject(TmModalRef);
  readonly #pages: readonly ɵTmPickerPages[] = inject(ɵTM_PICKER_PAGES, { optional: true }) ?? [];
  readonly #telemetry = inject(TmTelemetry);
  /** The modal's injector, the parent of the loaded page's, and what the retry rule reads. */
  readonly #injector = inject(Injector);
  readonly #context = (inject(TM_MODAL_DATA) as TmEntityPickerPageData).context as TmEntityPickerContext;

  /** What the page's failed load rejected with, which decides what Try again does. */
  #error: unknown = null;

  /** Whether the shim is torn down, so a late load renders nothing. */
  #destroyed = false;

  /** Whether a page was shown, so its modal's outcome is reported. */
  #shown = false;

  /** Where the shim is: loading the page, showing it, or offering a retry. */
  protected readonly state = signal<'loading' | 'ready' | 'failed'>('loading');

  /** The loaded page. */
  protected readonly page = signal<Type<unknown> | null>(null);

  /** The load-failure message. */
  protected readonly failedText: ReturnType<TmLocalization['ɵtext']>;

  /** Why the last Try again could not load the page, as a text that follows the language; none before one, or once it loads again. */
  protected readonly blocked = signal<Signal<string> | null>(null);

  /** The retry button's label. */
  protected readonly retryText: ReturnType<TmLocalization['ɵtext']>;

  /** The close button's label, the modal's own. */
  protected readonly closeText = inject(TM_UI_TRANSLATE)('modal.close');

  /** The injector the loaded page renders in: the modal's, with the page's depth in nested picker modals. */
  protected readonly pageInjector: Injector;

  constructor() {
    const localization = inject(TmLocalization);
    ɵtmRegisterPickerStrings(localization);
    this.failedText = localization.ɵtext('tm.picker.loadFailed');
    this.retryText = localization.ɵtext('tm.errors.retry');
    // --- The page's depth: one more than the picker pages open beneath it ---
    openPages.add(this);
    this.pageInjector = Injector.create({ providers: [{ provide: ɵTM_PICKER_DEPTH, useValue: openPages.size }], parent: this.#injector });
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
      openPages.delete(this);
    });

    // --- The shim holds no input; the page it loads answers for itself ---
    this.#ref.unsaved = () => false;

    // --- Each shown page is reported once, with how its modal closed ---
    void this.#ref.closed.then((result) => {
      if (!this.#shown) {
        return; // Nothing was shown: a page that never loaded is no use of one.
      }
      // A page closes with its pick; `null` (a record gone) and a bare close pick nothing.
      const picked = result.via === 'api' && result.value !== null && result.value !== undefined;
      this.#telemetry.event('tm.entity.picker-page', { page: this.#context.kind, outcome: picked ? 'picked' : 'dismissed' });
    });
    void this.#load();
  }

  /** Loads the page the context names and shows it, or offers a retry when it fails to load. */
  async #load(): Promise<void> {
    this.state.set('loading');
    this.blocked.set(null);
    // Advanced search is the search family's; Create and Edit the details family's: the last provider's, else the built-in one.
    const family = this.#context.kind === 'search' ? 'search' : 'details';
    const loader = this.#pages.reduce<() => Promise<Type<unknown>>>((found, pages) => pages[family] ?? found, BUILT_IN[family]);
    let page: Type<unknown>;
    try {
      page = await loader();
    } catch (error: unknown) {
      if (!this.#destroyed) {
        this.#error = error;
        this.state.set('failed');
      }
      return;
    }
    if (this.#destroyed) {
      return;
    }
    this.#shown = true;
    this.#ref.unsaved = undefined;
    this.page.set(page);
    this.state.set('ready');
  }

  /**
   * Try again: the page again in place, unless a module failed to load,
   * when the document loads again if that loses nothing, on the page beneath
   * or in any open dialog; otherwise the failure stays and says why, and
   * Close returns the user to their work.
   */
  protected retry(): void {
    const say = (reason: Signal<string>): void => {
      // The live region says a new reason; one it already shows is announced again, so no press is silent.
      if (this.blocked()?.() === reason()) {
        void this.#injector.get(LiveAnnouncer).announce(reason());
      }
      this.blocked.set(reason);
    };
    if (ɵtmRetryInPlace(this.#injector, this.#error, say)) {
      void this.#load();
    }
  }

  /** Closes the modal with no pick. */
  protected close(): void {
    this.#ref.close();
  }
}
