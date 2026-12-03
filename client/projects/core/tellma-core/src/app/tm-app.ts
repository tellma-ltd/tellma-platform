// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, Injectable, signal } from '@angular/core';
import { NavigationEnd, type NavigationError, Router, RouterOutlet } from '@angular/router';

import { TM_API_UPDATES } from '../api/tm-api-seams';
import { TM_ROUTE_ERROR_VIEWS, TmRouteError, type TmRouteErrorKind } from '../routes/tm-route-error';
import { TM_SESSION_HOST } from '../session/tm-session-host';

// The app's root component and the navigation failures it shows (spec 0024
// §4.4, §9.2). `tm-app` renders the router outlet; the shells are route
// components. A navigation that fails because a chunk did not load, such as
// a shell's after a deployment, asks the service worker for an update and
// shows `client-outdated` or `offline` until the next navigation lands.
// Try again loads the failed address as a new document: the browser keeps a
// module that failed to load as failed until its document goes, so the
// router's own retry would fail again without a request.

/** What a module that failed to load throws, in each engine and bundler. */
const CHUNK_ERROR = /dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk/i;

/** The failure of the last navigation, when a chunk did not load. */
@Injectable({ providedIn: 'root' })
export class TmNavigationFailure {
  readonly #updates = inject(TM_API_UPDATES);
  readonly #router = inject(Router);
  readonly #location = inject(Location);
  readonly #host = inject(TM_SESSION_HOST);

  /** The address of the navigation that failed. */
  #url = '/';

  /** The view to show, or `null` while navigations succeed. */
  readonly #view = signal<TmRouteErrorKind | null>(null);

  /** The view to show, or `null` while navigations succeed. */
  readonly view = this.#view.asReadonly();

  /** Starts following the router, so a landed navigation clears the view. */
  constructor() {
    this.#router.events.subscribe((event) => event instanceof NavigationEnd && this.#view.set(null));
  }

  /**
   * Handles a failed navigation: a chunk that did not load asks the worker
   * for an update. Other errors are the global error handler's.
   *
   * @param failure - The router's error event.
   */
  ɵfailed(failure: NavigationError): void {
    if (CHUNK_ERROR.test(String((failure.error as { message?: unknown } | null)?.message ?? failure.error))) {
      this.#url = failure.url;
      void this.#updates.check().then((update) => this.#view.set(update === 'ready' || update === 'failed' ? 'client-outdated' : 'offline'));
    }
  }

  /** Runs the failed navigation again, as a new document at its address, which fetches the chunk anew. */
  retry(): void {
    this.#host.location.assign(this.#location.prepareExternalUrl(this.#url));
  }
}

/**
 * The root component of every Tellma app, in the `tm-app` element of the
 * distribution's `index.html`: the router outlet, and a failed navigation's
 * error view.
 */
@Component({
  selector: 'tm-app',
  imports: [RouterOutlet, TmRouteError],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- A navigation that could not load its chunk; the routed page stays below. -->
    @if (failure(); as kind) {
      <tm-route-error [view]="views[kind]" (retry)="retry()" />
    }
    <router-outlet />
  `,
})
export class TmApp {
  readonly #failures = inject(TmNavigationFailure);

  /** A failed navigation's view, or `null`. */
  protected readonly failure = this.#failures.view;

  /** The error views a failed navigation shows. */
  protected readonly views = TM_ROUTE_ERROR_VIEWS;

  /** Runs the failed navigation again. */
  protected retry(): void {
    this.#failures.retry();
  }
}
