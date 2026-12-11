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
import { tmIsChunkError } from './tm-chunk-error';

// The app's root component and the navigation failures it shows (spec 0024
// §4.4, §9.2). `tm-app` renders the router outlet; the shells are route
// components. A navigation that fails because a chunk did not load, such as
// a shell's after a deployment, asks the service worker for an update and
// shows `client-outdated` or `offline` until the next navigation lands.
// Try again loads the failed address as a new document: Chromium today keeps
// a module that failed to load as failed until its document goes, so the
// router's own retry would fail again without a request.
//
// A document's first navigation whose chunk failed with no newer version to
// blame was most often cut short rather than missing: a tab that lands on the
// signed-out page while the browser clears its cache for the sign-out loses a
// fetch of its shell. Such a document reloads once on its own; the reload's
// own failure, a navigation of type `reload`, shows `offline`, so it never
// loops.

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
   * for an update. With none to blame, a document whose first navigation
   * failed, and that is no reload itself, reloads once. Other errors are the
   * global error handler's.
   *
   * @param failure - The router's error event.
   */
  ɵfailed(failure: NavigationError): void {
    if (tmIsChunkError(failure.error)) {
      this.#url = failure.url;
      // No navigation has landed in this document, and it was not loaded by a reload.
      const again = !this.#router.navigated && (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type !== 'reload';
      void this.#updates.check().then((update) => {
        const outdated = update === 'ready' || update === 'failed';
        if (again && !outdated) {
          this.#host.location.reload();
        } else {
          this.#view.set(outdated ? 'client-outdated' : 'offline');
        }
      });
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
