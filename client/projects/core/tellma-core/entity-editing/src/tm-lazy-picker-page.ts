// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, Injector, signal, type Type } from '@angular/core';
import { TmLocalization, TmTelemetry } from '@tellma/core';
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
// pages Create and Edit); the details half is built in, and a family that
// provides no half has its page say it is not available. Each page learns
// how deep in nested picker modals it sits.

/** The details entry point, as far as the picker page reads it. */
interface TmDetailsPickerModule {
  /** Loads the details page's picker mode, its Create and Edit page. */
  readonly ɵtmDetailsPickerPage: () => Promise<Type<unknown>>;
}

/**
 * The details family's half, built in, so an app provides nothing for
 * Create and Edit: its page loads with the details entry point, before any
 * provided half, so a provider of the same half replaces it. The specifier
 * is cast so that TypeScript does not resolve it: the details entry point
 * loads this one with `import()` itself, and the package build would
 * report the dynamic import back as a cycle between the two. The emitted
 * code keeps the literal `import('@tellma/core/details')`, which the app's
 * build splits into the details chunk.
 */
const BUILT_IN: ɵTmPickerPages = {
  details: () =>
    (import('@tellma/core/details' as string) as Promise<TmDetailsPickerModule>).then((details) => details.ɵtmDetailsPickerPage()),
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
 * picker's data and closes the modal itself. The details pages' Create and
 * Edit are built in; while no page family provides a kind, it says the
 * page is not available; a page that fails to load offers a retry. Each
 * page it shows is reported once, with how the modal closed.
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
    :host {
      display: block;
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
      <!-- No page family provides the kind yet -->
      @case ('unavailable') {
        <tm-empty-state size="panel" live="polite" [heading]="unavailableText()" />
        <div tmModalFooter>
          <button tmButton type="button" variant="primary" (click)="close()">{{ closeText() }}</button>
        </div>
      }
      <!-- The page's code failed to load: a retry -->
      @case ('failed') {
        <tm-empty-state size="panel" tone="error" live="polite" [heading]="failedText()" />
        <div tmModalFooter>
          <button tmButton type="button" variant="ghost" (click)="close()">{{ closeText() }}</button>
          <button tmButton type="button" variant="primary" (click)="load()">{{ retryText() }}</button>
        </div>
      }
    }
  `,
})
export class TmLazyPickerPage {
  readonly #ref: TmModalRef<unknown> = inject(TmModalRef);
  readonly #pages: readonly ɵTmPickerPages[] = [BUILT_IN, ...(inject(ɵTM_PICKER_PAGES, { optional: true }) ?? [])];
  readonly #telemetry = inject(TmTelemetry);
  readonly #context = (inject(TM_MODAL_DATA) as TmEntityPickerPageData).context as TmEntityPickerContext;

  /** Whether the shim is torn down, so a late load renders nothing. */
  #destroyed = false;

  /** Whether a page was shown, so its modal's outcome is reported. */
  #shown = false;

  /** Where the shim is: loading the page, showing it, or explaining why it shows none. */
  protected readonly state = signal<'loading' | 'ready' | 'unavailable' | 'failed'>('loading');

  /** The loaded page. */
  protected readonly page = signal<Type<unknown> | null>(null);

  /** The not-available message. */
  protected readonly unavailableText: ReturnType<TmLocalization['ɵtext']>;

  /** The load-failure message. */
  protected readonly failedText: ReturnType<TmLocalization['ɵtext']>;

  /** The retry button's label. */
  protected readonly retryText: ReturnType<TmLocalization['ɵtext']>;

  /** The close button's label, the modal's own. */
  protected readonly closeText = inject(TM_UI_TRANSLATE)('modal.close');

  /** The injector the loaded page renders in: the modal's, with the page's depth in nested picker modals. */
  protected readonly pageInjector: Injector;

  constructor() {
    const localization = inject(TmLocalization);
    ɵtmRegisterPickerStrings(localization);
    this.unavailableText = localization.ɵtext('tm.picker.unavailable');
    this.failedText = localization.ɵtext('tm.picker.loadFailed');
    this.retryText = localization.ɵtext('tm.errors.retry');
    // --- The page's depth: one more than the picker pages open beneath it ---
    openPages.add(this);
    this.pageInjector = Injector.create({ providers: [{ provide: ɵTM_PICKER_DEPTH, useValue: openPages.size }], parent: inject(Injector) });
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
      openPages.delete(this);
    });

    // --- Each shown page is reported once, with how its modal closed ---
    void this.#ref.closed.then((result) => {
      if (!this.#shown) {
        return; // Nothing was shown: an unavailable page is no use of one.
      }
      // A page closes with its pick; `null` (a record gone) and a bare close pick nothing.
      const picked = result.via === 'api' && result.value !== null && result.value !== undefined;
      this.#telemetry.event('tm.entity.picker-page', { page: this.#context.kind, outcome: picked ? 'picked' : 'dismissed' });
    });
    void this.load();
  }

  /** Loads the page the context names, showing it, or why there is none. */
  protected async load(): Promise<void> {
    this.state.set('loading');
    // Advanced search is the search family's; Create and Edit the details family's, the last provider's.
    const family = this.#context.kind === 'search' ? 'search' : 'details';
    const loader = this.#pages.reduce<(() => Promise<Type<unknown>>) | undefined>((found, pages) => pages[family] ?? found, undefined);
    let page: Type<unknown> | null;
    try {
      page = loader === undefined ? null : await loader();
    } catch {
      if (!this.#destroyed) {
        this.state.set('failed');
      }
      return;
    }
    if (this.#destroyed) {
      return;
    }
    this.#shown ||= page !== null;
    this.page.set(page);
    this.state.set(page === null ? 'unavailable' : 'ready');
  }

  /** Closes the modal with no pick. */
  protected close(): void {
    this.#ref.close();
  }
}
