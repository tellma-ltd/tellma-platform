// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  type ComponentRef,
  effect,
  inject,
  InjectionToken,
  input,
  signal,
  untracked,
  viewChild,
  ViewContainerRef,
} from '@angular/core';
import { ɵTM_ROUTE_ERROR_VIEWS, ɵTmPageSkeleton, ɵTmRouteError } from '@tellma/core';

import { TmChunkLoad } from './tm-chunk-load';
import type { TmNotificationOpenBody } from './tm-notification-open-body';

// The notification open route's page (spec 0028 §10.2), which every
// notification row's link and the arrival toasts' View open. Its work (find
// the row, mark it read, pick its target and replace the URL with it) is a
// chunk of its own, so the search pages' cells, which load from this entry
// point, never download it. The shell draws the blank page skeleton until
// the body takes over, and a chunk that fails to load shows client-outdated
// or offline in its place (TmChunkLoad).

/** What the open route body's chunk exports. Internal. */
export interface TmNotificationOpenChunk {
  /** The body, created in the shell's place with the `id` input. */
  readonly TmNotificationOpenBody: typeof TmNotificationOpenBody;
}

/** Loads the open route body's chunk. Internal: a test delays it or makes it fail. */
export const TM_NOTIFICATION_OPEN_LOAD = new InjectionToken<() => Promise<TmNotificationOpenChunk>>('TM_NOTIFICATION_OPEN_LOAD', {
  providedIn: 'root',
  factory: () => () => import('./tm-notification-open-body'),
});

/**
 * The notification open route's page: it marks the notification read and
 * replaces its own URL with the notification's target, showing the blank
 * page skeleton meanwhile, or the not-found view for a notification that is
 * gone or hidden. Internal: the core feature routes it.
 */
@Component({
  selector: 'tm-notification-open-page',
  imports: [ɵTmPageSkeleton, ɵTmRouteError],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The body, once its chunk loads. -->
    <ng-container #slot />

    @if (failure(); as kind) {
      <!-- The chunk did not load: client-outdated or offline, with its action. -->
      <tm-route-error [view]="views[kind]" (retry)="retry()" />
    } @else if (body() === null) {
      <tm-page-skeleton kind="blank" />
    }
  `,
})
export class TmNotificationOpenPage {
  /** Loads the body's chunk. */
  readonly #load = inject(TM_NOTIFICATION_OPEN_LOAD);

  /** The loads of the body's chunk, and why the last one failed. */
  readonly #chunk = new TmChunkLoad('tm-notification-open');

  /** The notification's id, from the route. */
  readonly id = input.required<string>();

  /** Where the body is created. */
  protected readonly slot = viewChild.required('slot', { read: ViewContainerRef });

  /** The body, once its chunk loads. */
  protected readonly body = signal<ComponentRef<TmNotificationOpenBody> | null>(null);

  /** Why the chunk did not load, or `null` while it loads or has loaded. */
  protected readonly failure = this.#chunk.failure;

  /** The inline views of a chunk that did not load. */
  protected readonly views = ɵTM_ROUTE_ERROR_VIEWS;

  /** Creates the page, which loads the body's chunk once it renders. */
  constructor() {
    afterNextRender(() => this.load());

    // --- The id: passed to the body as the route changes it ---
    effect(() => this.body()?.setInput('id', this.id()));
  }

  /** Loads the body's chunk and creates the body in the slot, once the page has rendered. */
  protected load(): void {
    if (this.body() === null) {
      this.#chunk.run(this.#load, (chunk) => {
        const body = this.slot().createComponent(chunk.TmNotificationOpenBody);
        // The id before the body's first check, which opens the notification.
        body.setInput('id', untracked(this.id));
        this.body.set(body);
      });
    }
  }

  /** The offline view's Try again: the document again after a module that failed, else the chunk again in place. */
  protected retry(): void {
    this.#chunk.retry();
  }
}
