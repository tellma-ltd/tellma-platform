// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  type ComponentRef,
  computed,
  effect,
  inject,
  InjectionToken,
  input,
  type Signal,
  signal,
  viewChild,
  ViewContainerRef,
} from '@angular/core';
import { ɵTM_ROUTE_ERROR_VIEWS, ɵTmRouteError, type ɵTmRouteErrorKind } from '@tellma/core';
import { TmCard, type TmCardHeadingLevel } from '@tellma/core-ui/card';
import { TmSkeleton } from '@tellma/core-ui/skeleton';

import { TmChunkLoad } from './tm-chunk-load';
import type { TmNotificationSettingsUser } from './tm-notification-settings-model';
import type { TmNotificationSettingsBody } from './tm-notification-settings-body';

// The shell of the Notifications section of My settings (spec 0028 §10.3).
// The section's body (its model, its saving, its template and its strings)
// is a chunk of its own, so the other pages of this entry point (the
// notification, assignment and job pages and their cells) never download
// it. The shell loads the chunk when it renders, draws the body's first-read
// skeleton in the body's place meanwhile, and passes its inputs through. A
// chunk that fails to load shows client-outdated or offline inline, as every
// shell of this entry point does (TmChunkLoad).

/** What the section body's chunk exports. Internal. */
export interface TmNotificationSettingsChunk {
  /** The section's body, created in the shell's place with the `user` and `headingLevel` inputs. */
  readonly TmNotificationSettingsBody: typeof TmNotificationSettingsBody;
}

/** Loads the section body's chunk. Internal: a test delays it or makes it fail. */
export const TM_NOTIFICATION_SETTINGS_LOAD = new InjectionToken<() => Promise<TmNotificationSettingsChunk>>('TM_NOTIFICATION_SETTINGS_LOAD', {
  providedIn: 'root',
  factory: () => () => import('./tm-notification-settings-body'),
});

/**
 * The Notifications section of My settings: arrival pop-ups on or off, each
 * notification type's channels on or off, and test messages. Every change
 * applies at once and saves itself; the header says how the saving goes.
 * With another user's id it edits that user's settings through their routes
 * and has no test delivery.
 *
 * @example
 * ```html
 * <tm-notification-settings />
 * <tm-notification-settings [user]="42" [headingLevel]="3" />
 * ```
 */
@Component({
  selector: 'tm-notification-settings',
  imports: [TmCard, TmSkeleton, ɵTmRouteError],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'tm-notification-settings',
    '[attr.aria-busy]': 'busy() ? "true" : null',
  },
  template: `
    <!-- The body, once its chunk loads. -->
    <ng-container #slot />

    @if (failure(); as kind) {
      <!-- The chunk did not load: client-outdated or offline, inline, with its action. -->
      <tm-route-error [view]="views[kind]" (retry)="retry()" />
    } @else if (body() === null) {
      <!-- While the chunk loads: the body's first-read layout, an empty status line over skeleton cards. -->
      <div class="tm-notification-settings__placeholder" aria-hidden="true">
        @if (statusLine()) {
          <div class="tm-notification-settings__header"></div>
        }
        @for (index of [0, 1]; track index) {
          <tm-card>
            <tm-skeleton width="30%" />
            <tm-skeleton [lines]="3" />
          </tm-card>
        }
      </div>
    }
  `,
  styles: `
    :host,
    .tm-notification-settings__placeholder {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }

    /* The status line's box, as the body keeps it. */
    .tm-notification-settings__placeholder > .tm-notification-settings__header {
      min-block-size: var(--space-8);
    }
  `,
})
export class TmNotificationSettings {
  /** Loads the body's chunk. */
  readonly #load = inject(TM_NOTIFICATION_SETTINGS_LOAD);

  /** The loads of the body's chunk, and why the last one failed. */
  readonly #chunk = new TmChunkLoad('tm-notification-settings');

  /** The body, once its chunk loads. */
  readonly #body = signal<ComponentRef<TmNotificationSettingsBody> | null>(null);

  /** Whose settings to edit: `'me'`, the signed-in user, or another user's id. */
  readonly user = input<TmNotificationSettingsUser>('me');

  /** The cards' heading level: 2 on the hub's page, 3 inside a dialog. */
  readonly headingLevel = input<TmCardHeadingLevel>(2);

  /** Whether the section draws its save status over its cards; a host that draws it itself turns it off. */
  readonly statusLine = input(true);

  /** Where the body is created. */
  protected readonly slot = viewChild.required('slot', { read: ViewContainerRef });

  /** The body's instance, once its chunk loads; `null` before. */
  protected readonly body: Signal<TmNotificationSettingsBody | null> = computed(() => this.#body()?.instance ?? null);

  /** Why the chunk did not load, or `null` while it loads or has loaded. */
  protected readonly failure: Signal<ɵTmRouteErrorKind | null> = this.#chunk.failure;

  /** The inline views of a chunk that did not load. */
  protected readonly views = ɵTM_ROUTE_ERROR_VIEWS;

  /** Whether the section is loading: its chunk, its first read, or a reload over the shown values. */
  protected readonly busy = computed(() => {
    if (this.failure() !== null) {
      return false;
    }
    const model = this.body()?.ɵmodel();
    return model === undefined || model === null || model.status() === 'loading' || model.refreshing();
  });

  /** Creates the shell, which loads the body's chunk once it renders and passes its inputs on. */
  constructor() {
    // --- The chunk: loaded once the shell has rendered its slot ---
    afterNextRender(() => this.load());

    // --- The inputs: passed to the body as they change ---
    effect(() => {
      const body = this.#body();
      body?.setInput('user', this.user());
      body?.setInput('headingLevel', this.headingLevel());
      body?.setInput('statusLine', this.statusLine());
    });
  }

  /** The section's body, for the page that hosts it, whose page context reads it; not for apps. */
  get ɵbody(): Signal<TmNotificationSettingsBody | null> {
    return this.body;
  }

  /** Why the body's chunk did not load, for the page that hosts it, whose page context reads it; not for apps. */
  get ɵfailure(): Signal<ɵTmRouteErrorKind | null> {
    return this.failure;
  }

  /** Loads the body's chunk and creates the body in the slot, once the shell has rendered. */
  protected load(): void {
    if (this.#body() === null) {
      this.#chunk.run(this.#load, (chunk) => this.#body.set(this.slot().createComponent(chunk.TmNotificationSettingsBody)));
    }
  }

  /** The offline view's Try again: the document again after a module that failed, else the chunk again in place. */
  protected retry(): void {
    this.#chunk.retry();
  }
}
