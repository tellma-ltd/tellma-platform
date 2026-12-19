// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  type ComponentRef,
  inject,
  InjectionToken,
  signal,
  viewChild,
  ViewContainerRef,
} from '@angular/core';
import { ɵTM_ROUTE_ERROR_VIEWS, ɵTmRouteError } from '@tellma/core';
import { TmSkeleton } from '@tellma/core-ui/skeleton';

import { TmChunkLoad } from './tm-chunk-load';
import type { TmJobDetailsBody } from './tm-job-details-body';

// The job details page's layout (spec 0028 §10.5), which the Jobs
// declaration names as its details layout. The layout's body (the progress
// block, the confirmation block, the fields, and following the job while it
// runs) is a chunk of its own, so the Jobs page's cells, which load from
// this entry point, never download it. The shell holds the progress block's
// box with a skeleton until the body takes over, and a chunk that fails to
// load shows client-outdated or offline in its place (TmChunkLoad). The
// details frame around it draws the header, the status and the actions.

/** What the job details body's chunk exports. Internal. */
export interface TmJobDetailsChunk {
  /** The body, created in the shell's place, in the record's context. */
  readonly TmJobDetailsBody: typeof TmJobDetailsBody;
}

/** Loads the job details body's chunk. Internal: a test delays it or makes it fail. */
export const TM_JOB_DETAILS_LOAD = new InjectionToken<() => Promise<TmJobDetailsChunk>>('TM_JOB_DETAILS_LOAD', {
  providedIn: 'root',
  factory: () => () => import('./tm-job-details-body'),
});

/**
 * The job details layout: the job's progress and status, its warnings and
 * Confirm while it waits for its initiator, and its fields; it follows the
 * job while it runs. Internal: the Jobs declaration names it.
 */
@Component({
  selector: 'tm-job-details',
  imports: [TmSkeleton, ɵTmRouteError],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The body, once its chunk loads. -->
    <ng-container #slot />

    @if (failure(); as kind) {
      <!-- The chunk did not load: client-outdated or offline, with its action. -->
      <tm-route-error [view]="views[kind]" (retry)="retry()" />
    } @else if (body() === null) {
      <!-- While the chunk loads: the progress block's box. -->
      <div class="tm-job-details__placeholder" aria-hidden="true">
        <tm-skeleton width="8rem" />
        <tm-skeleton [lines]="3" />
      </div>
    }
  `,
  styles: `
    :host {
      display: contents;
    }

    .tm-job-details__placeholder {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      padding: var(--space-4);
    }
  `,
})
export class TmJobDetails {
  /** Loads the body's chunk. */
  readonly #load = inject(TM_JOB_DETAILS_LOAD);

  /** The loads of the body's chunk, and why the last one failed. */
  readonly #chunk = new TmChunkLoad('tm-job-details');

  /** Where the body is created. */
  protected readonly slot = viewChild.required('slot', { read: ViewContainerRef });

  /** The body, once its chunk loads. */
  protected readonly body = signal<ComponentRef<TmJobDetailsBody> | null>(null);

  /** Why the chunk did not load, or `null` while it loads or has loaded. */
  protected readonly failure = this.#chunk.failure;

  /** The inline views of a chunk that did not load. */
  protected readonly views = ɵTM_ROUTE_ERROR_VIEWS;

  /** Creates the layout, which loads the body's chunk once it renders. */
  constructor() {
    afterNextRender(() => this.load());
  }

  /** Loads the body's chunk and creates the body in the slot, once the layout has rendered. */
  protected load(): void {
    if (this.body() === null) {
      this.#chunk.run(this.#load, (chunk) => this.body.set(this.slot().createComponent(chunk.TmJobDetailsBody)));
    }
  }

  /** The offline view's Try again: the document again after a module that failed, else the chunk again in place. */
  protected retry(): void {
    this.#chunk.retry();
  }
}
