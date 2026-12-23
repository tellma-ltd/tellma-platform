// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, Injectable, Injector, signal } from '@angular/core';
import { NavigationEnd, type NavigationError, Router, RouterOutlet } from '@angular/router';

import { TM_ROUTE_ERROR_VIEWS, TmRouteError, type TmRouteErrorKind } from '../routes/tm-route-error';
import { TmRouteHost } from '../routes/tm-route-host';
import { TM_SESSION_HOST } from '../session/tm-session-host';
import { tmIsChunkError, tmRetryInPlace } from './tm-chunk-error';
import { tmChunkFailure, TmChunkRecovery } from './tm-chunk-recovery';

// The app's root component and the navigation failures it shows (spec 0024
// §4.4, §9.2). `tm-app` renders the router outlet; the shells are route
// components. A navigation that fails because a chunk did not load, such as
// a shell's after a deployment, asks the service worker for an update and
// shows `client-outdated` or `offline` until the next navigation lands.
// Try again loads the failed address as a new document: Chromium today keeps
// a module that failed to load as failed until its document goes, so the
// router's own retry would fail again without a request. The routed page
// stays usable below the view, so the document goes only while nothing on
// it would be lost, by the check every reload after a lost module asks.
//
// With no newer version to blame, the failure, on the document's first
// navigation or a later one, first reloads the document once: the recovery
// reload, a workaround for a Chromium bug (boot/tm-script-recovery.ts).
// A navigation that lands on a route without a route host also lets the
// recovery report a reload that started this document; a route host does
// so itself, once its page has rendered, since its page's chunk loads only
// after the navigation has landed.

/** The failure of the last navigation, when a chunk did not load. */
@Injectable({ providedIn: 'root' })
export class TmNavigationFailure {
  readonly #injector = inject(Injector);
  readonly #router = inject(Router);
  readonly #location = inject(Location);
  readonly #host = inject(TM_SESSION_HOST);

  /** The last navigation that lost a chunk: its address and its error. */
  #failed!: NavigationError;

  /** The view to show, or `null` while navigations succeed. */
  readonly #view = signal<TmRouteErrorKind | null>(null);

  /** The view to show, or `null` while navigations succeed. */
  readonly view = this.#view.asReadonly();

  /**
   * Starts following the router: a landed navigation clears the view, and on
   * a route without a route host reports a recovery reload that started
   * this document.
   */
  constructor() {
    const recovery = this.#injector.get(TmChunkRecovery);
    this.#router.events.subscribe((event) => {
      if (event instanceof NavigationEnd) {
        this.#view.set(null);
        let leaf = this.#router.routerState.snapshot.root;
        while (leaf.firstChild) {
          leaf = leaf.firstChild;
        }
        if (leaf.component !== TmRouteHost) {
          recovery.ɵlanded();
        }
      }
    });
  }

  /**
   * Handles a failed navigation: a chunk that did not load asks the worker
   * for an update, and with none to blame reloads the document once when
   * the recovery's guards allow. Other errors are the global error handler's.
   *
   * @param failure - The router's error event.
   */
  ɵfailed(failure: NavigationError): void {
    if (tmIsChunkError(failure.error)) {
      this.#failed = failure;
      // The recovery reload: a workaround for a Chromium bug (boot/tm-script-recovery.ts).
      void tmChunkFailure(this.#injector, failure.error, 'route').then((view) => this.#view.set(view));
    }
  }

  /**
   * Runs the failed navigation again, as a new document at its address,
   * which fetches the chunk anew. While the browser is offline, or while the
   * page below or a dialog holds work the new document would lose, the view
   * stays and the app says why.
   */
  retry(): void {
    const { error, url } = this.#failed;
    tmRetryInPlace(this.#injector, error, undefined, () => this.#host.location.assign(this.#location.prepareExternalUrl(url)));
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
