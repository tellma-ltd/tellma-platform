// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { computed, effect, inject, Injectable, Injector, signal, type Signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { type TmContextError, TmUrls } from '@tellma/core';

import { type TmAccessPageQuery, type TmAccessPageTab, type TmAccessPageUrlState, tmReadAccessPageUrl, tmWriteAccessPageUrl } from './tm-access-page-url';

// What the access page's shell and its body share (spec 0032 §4.9): the URL
// state, read from the route's query parameters; the navigation a tab click
// or a pick makes, which replaces the URL; and the body's read status and
// errors, which the shell's page context publishes. The URL holds the shown
// tab only, so the state remembers the other tab's pick for the visit: a
// return to that tab shows it again.

/**
 * The access page's state, shared by its shell and its body. Internal: the
 * access page provides it.
 */
@Injectable()
export class ɵTmAccessPageState {
  readonly #router = inject(Router);
  readonly #urls = inject(TmUrls);

  readonly #injector = inject(Injector);

  /** The route's query parameters, once the shell binds them. */
  readonly #query = signal<Signal<TmAccessPageQuery>>(signal({}));

  /** By permission's last pick, for a return to that tab. */
  #pair: { readonly resource: string; readonly action: string } | null = null;

  /** By user's last pick, for a return to that tab. */
  #user: number | null = null;

  /** What the page shows, as its URL holds it. */
  readonly url: Signal<TmAccessPageUrlState> = computed(() => tmReadAccessPageUrl(this.#query()()));

  /** Whether the body's read runs, has its answer, or failed; the page context's status. */
  readonly status = signal<'loading' | 'ready' | 'error'>('ready');

  /** What is wrong on the page now; the page context's errors. */
  readonly errors = signal<readonly TmContextError[]>([]);

  /**
   * Binds the route's query parameters, and remembers each tab's pick as
   * they change. The shell calls it once, in its constructor.
   *
   * @param query - The query parameters, the shell's inputs.
   */
  bind(query: Signal<TmAccessPageQuery>): void {
    this.#query.set(query);
    effect(
      () => {
        const state = this.url();
        if (state.tab === 'user') {
          this.#user = state.user ?? this.#user;
        } else if (state.resource !== null && state.action !== null) {
          this.#pair = { resource: state.resource, action: state.action };
        }
      },
      { injector: this.#injector },
    );
  }

  /**
   * Shows a tab, with the pick it last showed this visit, replacing the URL.
   *
   * @param tab - The tab.
   */
  showTab(tab: TmAccessPageTab): void {
    if (tab === untracked(this.url).tab) {
      return;
    }
    this.#go(
      tab === 'user'
        ? { tab, resource: null, action: null, user: this.#user }
        : { tab, resource: this.#pair?.resource ?? null, action: this.#pair?.action ?? null, user: null },
    );
  }

  /**
   * Shows who holds a pair, replacing the URL.
   *
   * @param pair - The pair, or `null` for none.
   */
  showPair(pair: { readonly resource: string; readonly action: string } | null): void {
    this.#pair = pair;
    this.#go({ tab: 'permission', resource: pair?.resource ?? null, action: pair?.action ?? null, user: null });
  }

  /**
   * Shows what a user can do, replacing the URL.
   *
   * @param user - The user, or `null` for none.
   */
  showUser(user: number | null): void {
    this.#user = user;
    this.#go({ tab: 'user', resource: null, action: null, user });
  }

  /**
   * Navigates to a state, replacing the URL's entry.
   *
   * @param state - The state.
   */
  #go(state: TmAccessPageUrlState): void {
    const tree = this.#router.createUrlTree([this.#urls.page('access')], { queryParams: tmWriteAccessPageUrl(state) });
    void this.#router.navigateByUrl(tree, { replaceUrl: true });
  }
}
