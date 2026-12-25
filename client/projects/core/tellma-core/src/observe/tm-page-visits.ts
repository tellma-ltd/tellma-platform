// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { afterNextRender, DestroyRef, DOCUMENT, effect, inject, Injectable, Injector, signal, untracked } from '@angular/core';
import { NavigationCancel, NavigationCancellationCode, NavigationEnd, NavigationError, NavigationSkipped, NavigationStart, ResolveEnd, Router } from '@angular/router';

import type { TmPageContext } from '../context/tm-page-context';
import { TmPageContexts } from '../context/tm-page-contexts';
import { tmUrlPath } from '../urls/tm-url-path';
import { TmTelemetry } from './tm-telemetry';

// Page visits (spec 0026 §5.1). A visit is one routed page: it starts at the
// router's NavigationStart, or at the document's time origin for its first
// route, and ends at the next NavigationStart or at `pagehide`, emitting one
// sampled `tm.page.visit` timing. Its `ms` runs to the first status change of
// its page context away from `loading` (data on screen, or the error state),
// and its `chromeMs` to the first paint after its context is registered: the
// render after it, then one animation frame. A visit adopts the routed
// context registered after it starts; a navigation that keeps its page, as a
// reused route does, adopts the context it kept one render after it ends,
// unless another navigation has started since. A visit that adopted no
// context is not a page's when its navigation rendered a route, as the launch
// page's redirect does, kept the route shown, or was redirected: its start and
// entry pass to the next visit. One whose navigation was abandoned before it
// rendered a route, in a guard or a resolver, is reported as left. Times are
// `performance.now()` readings, milliseconds since the time origin. The
// first navigation to settle, ended for good and rendered, is the first
// page's render, and runs the startup's work that waits for it; but not one
// that ends at `/`, whose launch page only waits for the user's memberships
// and then leads on to the first page.

/** One visit while it runs. */
interface TmVisit {
  /** When it started. */
  readonly start: number;
  /** How it started: the document's first route, or a navigation. */
  readonly entry: 'load' | 'navigation';
  /** The routed context when it started, which it adopts only once its navigation has ended. */
  readonly kept: TmPageContext | null;
  /** The context it adopted, once it has. */
  own: TmPageContext | null;
  /**
   * Whether its start passes to the next visit if it adopts no context: its
   * navigation rendered a route, kept the one shown, or was redirected.
   */
  passes?: boolean;
  /** The chrome's paint, once stamped. */
  chromeMs?: number;
  /** The data's arrival, once stamped. */
  ms?: number;
  /** The status the data arrived in. */
  outcome?: 'ready' | 'error';
}

/** Times the routed page visits and reports each one. Internal: the app's startup starts it. */
@Injectable({ providedIn: 'root' })
export class TmPageVisits {
  readonly #router = inject(Router);
  readonly #contexts = inject(TmPageContexts);
  readonly #telemetry = inject(TmTelemetry);
  readonly #injector = inject(Injector);
  readonly #window = inject(DOCUMENT).defaultView;

  /** The running visit, or `null` after `pagehide` until the next navigation. */
  readonly #visit = signal<TmVisit | null>({ start: 0, entry: 'load', kept: null, own: null });

  /** Whether the running visit's navigation has ended and rendered. */
  readonly #settled = signal(false);

  /** Whether the first navigation has started; it belongs to the first visit. */
  #navigated = false;

  /** The id of the latest navigation started. */
  #latest = 0;

  /**
   * Starts following the visits. Internal: the app's startup calls it before
   * the first navigation.
   *
   * @param firstPage - Runs once, in the render after the first navigation
   *   that ends for good: not one redirected or superseded, whose page has not
   *   rendered, nor one that ends at the launch page, which leads on.
   */
  ɵstart(firstPage?: () => void): void {
    // What runs once the first page has rendered, until it has run.
    let pending = firstPage;
    // --- Each visit's context, chrome and data ---
    effect(
      () => {
        const visit = this.#visit();
        const own = this.#contexts.current();
        // A context registered after the visit started is its own; the one it kept, only once its navigation has ended.
        if (visit === null || own === null || (own === visit.kept && !this.#settled())) {
          return;
        }
        const status = own.status();
        untracked(() => {
          if (visit.own === null) {
            visit.own = own;
            this.#paint(visit);
          }
          if (visit.ms === undefined && status !== 'loading') {
            visit.ms = performance.now() - visit.start;
            visit.outcome = status;
          }
        });
      },
      { injector: this.#injector },
    );

    // --- Boundaries: a navigation starts the next visit; its end lets a kept page count ---
    const events = this.#router.events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        // The document's first navigation belongs to the first visit.
        if (this.#navigated) {
          const carried = this.#end();
          this.#visit.set({
            start: carried?.start ?? performance.now(),
            entry: carried?.entry ?? 'navigation',
            kept: untracked(this.#contexts.current),
            own: null,
          });
        }
        this.#navigated = true;
        this.#latest = event.id;
        this.#settled.set(false);
      } else if (
        (event instanceof ResolveEnd ||
          event instanceof NavigationSkipped ||
          (event instanceof NavigationCancel && event.code === NavigationCancellationCode.Redirect)) &&
        event.id === this.#latest
      ) {
        // Past its guards and resolvers the navigation renders its route, as the launch page does
        // before it redirects; a skipped one keeps the route shown, and a redirected one hands on.
        const visit = untracked(this.#visit);
        if (visit !== null) {
          visit.passes = true;
        }
      }
      if (
        event instanceof NavigationEnd ||
        event instanceof NavigationCancel ||
        event instanceof NavigationSkipped ||
        event instanceof NavigationError
      ) {
        // Only the latest navigation settles: an earlier one's render must not let the next visit adopt the page it leaves.
        // The first to settle is the first page's render, which the startup's work after it waits for.
        // A navigation that ends at `/` shows the launch page, which leads on: work started there, the worker's
        // install of the whole app among it, would compete with the page the user waits for.
        const { id } = event;
        const launch = event instanceof NavigationEnd && tmUrlPath(event.urlAfterRedirects) === '/';
        afterNextRender(
          () => {
            if (id === this.#latest) {
              this.#settled.set(true);
              if (!launch) {
                pending?.();
                pending = undefined;
              }
            }
          },
          { injector: this.#injector },
        );
      }
    });

    // --- The page hidden for good ends the visit ---
    const hide = (): void => void this.#end();
    this.#window?.addEventListener('pagehide', hide);
    this.#injector.get(DestroyRef).onDestroy(() => {
      events.unsubscribe();
      this.#window?.removeEventListener('pagehide', hide);
    });
  }

  /**
   * Stamps the chrome's paint: the render after the context's registration,
   * then one animation frame.
   *
   * @param visit - The visit whose context was registered.
   */
  #paint(visit: TmVisit): void {
    afterNextRender(
      () => {
        const frame = this.#window?.requestAnimationFrame?.bind(this.#window) ?? ((step: () => void) => setTimeout(step));
        frame(() => (visit.chromeMs ??= performance.now() - visit.start));
      },
      { injector: this.#injector },
    );
  }

  /**
   * Ends the running visit and reports it, unless it adopted no context and
   * its start passes on.
   *
   * @returns The visit when it adopted no context and its start passes on, whose
   *   start and entry pass to the next; `null` once it was reported, or when
   *   none was running.
   */
  #end(): TmVisit | null {
    const visit = untracked(this.#visit);
    this.#visit.set(null);
    if (visit === null || (visit.own === null && visit.passes)) {
      return visit;
    }
    const now = performance.now();
    // A visit left before its data arrived reports how long it was waited for.
    this.#telemetry.timing('tm.page.visit', Math.round(visit.ms ?? now - visit.start), {
      ...(visit.chromeMs === undefined ? {} : { chromeMs: Math.round(visit.chromeMs) }),
      visitS: Math.round((now - visit.start) / 100) / 10,
      entry: visit.entry,
      outcome: visit.outcome ?? 'left',
    });
    return null;
  }
}
