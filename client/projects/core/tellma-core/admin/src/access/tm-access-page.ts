// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, type InputSignal } from '@angular/core';
import { TmPageContexts, TmTitleStrategy } from '@tellma/core';
import { TmPageHeader } from '@tellma/core-ui/page-header';
import { TmSkeleton } from '@tellma/core-ui/skeleton';

import { TmAdminChunkError } from '../tm-admin-chunk-error';
import { TmAccessPageBody } from './tm-access-page-body';
import { ɵTmAccessPageState } from './tm-access-page-state';

// The access page at /{t}/access (spec 0032 §4.9): who holds a permission,
// and what a user can do. The shell is what the route loads: the page
// header, the URL state its query parameters hold and the `access` page
// context (spec 0026 §9.3), published from the first frame. The tabs, the
// reads and the grids are a chunk of their own, which loads as the shell
// renders, a skeleton holding its place meanwhile, and client-outdated or
// offline in its place if it does not load.

/**
 * The access page: By permission, who holds a resource and action, and
 * why; By user, what a user can do. The core feature's access route loads
 * it.
 */
@Component({
  selector: 'tm-access-page',
  imports: [TmAccessPageBody, TmAdminChunkError, TmPageHeader, TmSkeleton],
  providers: [ɵTmAccessPageState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* The header, then the band that fills the rest of the page and scrolls on its own, as on a details page. */
    :host {
      display: flex;
      flex-direction: column;
      block-size: 100%;
      min-block-size: 0;
    }

    .tm-access-page__band {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      gap: var(--space-4);
      min-block-size: 0;
      padding: var(--page-header-padding-x);
      overflow: auto;
      border-block-start: var(--border-width) solid var(--border-subtle);
      background: var(--surface-subtle);
      scrollbar-gutter: stable;
    }

    /* Narrower than sm: the narrow padding. */
    @media (width < 576px) {
      .tm-access-page__band {
        padding: var(--page-header-padding-narrow);
      }
    }
  `,
  template: `
    <!-- The page's title, which navigation focus moves to -->
    <tm-page-header>
      <h1 tmPageTitle tabindex="-1">{{ title() }}</h1>
    </tm-page-header>

    <!-- The tabs, in a chunk of their own -->
    <div class="tm-access-page__band">
      @defer (on immediate) {
        <tm-access-page-body />
      } @placeholder {
        <tm-skeleton [lines]="6" />
      } @error {
        <tm-admin-chunk-error source="tm-access-page" />
      }
    </div>
  `,
})
export class TmAccessPage {
  readonly #state = inject(ɵTmAccessPageState);

  /** The tab, from the URL: `user` for By user, else By permission. */
  readonly tab: InputSignal<string | undefined> = input<string | undefined>(undefined);

  /** By permission's resource, from the URL. */
  readonly resource: InputSignal<string | undefined> = input<string | undefined>(undefined);

  /** By permission's action, from the URL. */
  readonly action: InputSignal<string | undefined> = input<string | undefined>(undefined);

  /** By user's user id, from the URL. */
  readonly user: InputSignal<string | undefined> = input<string | undefined>(undefined);

  /** The page's title. */
  protected readonly title = inject(TmTitleStrategy).pageTitle;

  /** Follows the URL, and publishes the page's context while it stays. */
  constructor() {
    // --- The URL's state, read from the query parameters as they change ---
    this.#state.bind(computed(() => ({ tab: this.tab(), resource: this.resource(), action: this.action(), user: this.user() })));

    // --- The page context: kind `access`, its state the URL's (spec 0026 §9.3) ---
    const url = this.#state.url;
    inject(TmPageContexts).register(
      {
        kind: 'access',
        routeTemplate: '/:t/access',
        title: this.title,
        status: this.#state.status,
        state: computed(() => ({ ...url() })),
        errors: this.#state.errors,
        actions: computed(() => []),
      },
      inject(DestroyRef),
    );
  }
}
