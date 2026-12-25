// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  InjectionToken,
  Injector,
  input,
  runInInjectionContext,
  signal,
  untracked,
  viewChild,
  ViewContainerRef,
} from '@angular/core';
import { Router } from '@angular/router';
import {
  TmApi,
  TmApiError,
  type TmEntityType,
  type TmId,
  ɵTmClientMetadataStore,
  ɵTM_ROUTE_ERROR_VIEWS,
  ɵTmPageSkeleton,
  ɵTmRouteError,
  TmUrls,
} from '@tellma/core';
import { TmAttention } from '@tellma/core/attention';
import { tmIcuArguments, ɵtmJobOwner } from '@tellma/core/attention-rows';
import type { TmErrorPresenter, TmErrorState } from '@tellma/core/errors';

import { TmChunkLoad } from './tm-chunk-load';

// The notification open route's work (spec 0028 §10.2), behind the blank
// page skeleton:
//   1. find the row in the stored inbox document's latest rows, else read it
//      through `notifications/get`;
//   2. mark it read when it is unread and the inbox takes writes, without
//      waiting for that write;
//   3. replace the URL with the row's target: a held-jobs notice opens the
//      user's jobs; a failed or confirmation-waiting job's notice opens the
//      record that owns the job, else the job; any other notice its target,
//      else the page its type names, else the Notifications page. A page
//      the user may not open says so itself, as from any other link.
// A row gone or hidden shows spec 0024 §11's not-found view in place, a
// read that never reached the server the offline view with Try again, and
// any other failure the error views' description of it.

/** What the body reads of the error views' entry point. Internal. */
export interface TmNotificationOpenErrors {
  /** The presenter that describes a failed read. */
  readonly TmErrorPresenter: typeof TmErrorPresenter;
  /** The error state a failed read renders. */
  readonly TmErrorState: typeof TmErrorState;
}

/** Loads the error views' entry point for a failed read. Internal: a test makes it fail. */
export const TM_NOTIFICATION_OPEN_ERRORS_LOAD = new InjectionToken<() => Promise<TmNotificationOpenErrors>>('TM_NOTIFICATION_OPEN_ERRORS_LOAD', {
  providedIn: 'root',
  factory: () => () => import('@tellma/core/errors'),
});

/** Where the body is: at work, or showing why it could not open the notification. */
type OpenState = 'opening' | 'not-found' | 'offline' | 'error';

/** A notification as `notifications/get` returns it. */
interface NotificationResult {
  /** The notification, alone. */
  readonly entities: readonly TmEntityType<'core.Notification'>[];
}

/** A string member of a row, else `undefined`. */
function textOf(row: TmEntityType<'core.Notification'>, member: keyof TmEntityType<'core.Notification'> & string): string | undefined {
  const value = row[member];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * The notification open route's body: it finds the notification, marks it
 * read and replaces the URL with its target. Internal: the open route's page
 * creates it.
 */
@Component({
  selector: 'tm-notification-open-body',
  imports: [ɵTmPageSkeleton, ɵTmRouteError],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (state()) {
      @case ('opening') {
        <tm-page-skeleton kind="blank" />
      }
      @case ('not-found') {
        <tm-route-error [view]="views['not-found']" />
      }
      @case ('offline') {
        <tm-route-error [view]="views.offline" (retry)="open()" />
      }
      @case ('error') {
        <!-- The error views' entry point did not load: client-outdated or offline, whose Try again reloads the document
             after a module that failed, else opens the notification again. -->
        @if (errorsFailure(); as kind) {
          <tm-route-error [view]="views[kind]" (retry)="retryErrors()" />
        }
      }
    }
    <!-- The error views' description of any other failure. -->
    <ng-container #error />
  `,
})
export class TmNotificationOpenBody {
  /** The API. */
  readonly #api = inject(TmApi);

  /** The attention model, whose inbox holds the latest rows and marks them read. */
  readonly #attention = inject(TmAttention);

  /** The client metadata, whose types may name a page. */
  readonly #metadata = inject(ɵTmClientMetadataStore);

  /** The app's URLs. */
  readonly #urls = inject(TmUrls);

  /** The router, which replaces the URL. */
  readonly #router = inject(Router);

  /** The body's injector, which the owner lookup runs in. */
  readonly #injector = inject(Injector);

  /** Loads the error views' entry point. */
  readonly #errorsLoad = inject(TM_NOTIFICATION_OPEN_ERRORS_LOAD);

  /** The loads of the error views' entry point, and why the last one failed. */
  readonly #errors = new TmChunkLoad('tm-notification-open');

  /** Ends the reads and the navigation when the user leaves first. */
  readonly #life = new AbortController();

  /** The current open's number, so a superseded one does nothing. */
  #run = 0;

  /** The notification's id, from the route. */
  readonly id = input.required<string>();

  /** Where the body is. */
  protected readonly state = signal<OpenState>('opening');

  /** Why the error views' entry point did not load. */
  protected readonly errorsFailure = this.#errors.failure;

  /** The route's error views. */
  protected readonly views = ɵTM_ROUTE_ERROR_VIEWS;

  /** Where the error views' description renders. */
  protected readonly errorSlot = viewChild('error', { read: ViewContainerRef });

  /** Creates the body, which opens the notification its id names, and again when the id changes. */
  constructor() {
    inject(DestroyRef).onDestroy(() => this.#life.abort());
    effect(() => {
      this.id();
      untracked(() => void this.open());
    });
  }

  /**
   * The Try again of the view the error views' failed load shows: the
   * document again after a module that failed, else the notification opened
   * again.
   */
  protected retryErrors(): void {
    this.#errors.retry(() => void this.open());
  }

  /** Opens the notification: finds it, marks it read and replaces the URL with its target. */
  protected async open(): Promise<void> {
    const run = ++this.#run;
    const current = (): boolean => run === this.#run && !this.#life.signal.aborted;
    this.state.set('opening');
    this.errorSlot()?.clear();
    const id = Number(this.id());

    // --- 1. The row: the stored inbox's copy, else the server's ---
    let row: TmEntityType<'core.Notification'>;
    try {
      row = await this.#find(id);
    } catch (error: unknown) {
      if (current()) {
        this.#failed(error, run);
      }
      return;
    }
    if (!current()) {
      return;
    }

    // --- 2. Read, without waiting for the write, which toasts its own failure ---
    if ((row['readAt'] === undefined || row['readAt'] === null) && untracked(this.#attention.writable)) {
      void this.#attention.read([id]);
    }

    // --- 3. The target, in place of this URL ---
    const url = await runInInjectionContext(this.#injector, () => this.#target(row));
    if (current()) {
      void this.#router.navigateByUrl(url, { replaceUrl: true });
    }
  }

  /**
   * The notification: the stored inbox's copy when it holds the row, else
   * the server's.
   *
   * @param id - The notification's id.
   * @returns The row.
   */
  async #find(id: number): Promise<TmEntityType<'core.Notification'>> {
    const stored = untracked(this.#attention.inbox)?.latest.find((candidate) => Number(candidate['id']) === id);
    if (stored !== undefined) {
      return stored;
    }
    const result = await this.#api.read<NotificationResult>('notifications/get', { id, include: [] }, { signal: this.#life.signal });
    const [row] = result.entities;
    if (row === undefined) {
      throw new TmApiError({ kind: 'not-found' });
    }
    return row;
  }

  /**
   * The notification's target as an app URL. Call it in an injection
   * context: the owner lookup reads through it.
   *
   * @param row - The notification.
   * @returns The URL.
   */
  async #target(row: TmEntityType<'core.Notification'>): Promise<string> {
    const type = textOf(row, 'type');
    const resource = textOf(row, 'targetResource');
    const targetId = row['targetId'] as TmId | null | undefined;
    const target = resource !== undefined && targetId !== undefined && targetId !== null ? this.#urls.target(resource, targetId) : null;
    // Held jobs: the user's own jobs, where Resume is.
    if (type === 'core.job.held') {
      return this.#urls.search('core.Job', { tab: 'mine' });
    }
    // A failed or confirmation-waiting job: the record that owns it, else the job.
    if ((type === 'core.job.failed' || type === 'core.job.pending-confirmation') && targetId !== undefined && targetId !== null) {
      const handlerKey = tmIcuArguments(textOf(row, 'argumentsJson') ?? null)?.['handlerKey'];
      const owner = typeof handlerKey === 'string' ? await ɵtmJobOwner({ id: targetId, handlerKey }, this.#life.signal) : null;
      if (owner !== null) {
        return owner;
      }
    }
    if (target !== null) {
      return target;
    }
    // A type that points at no record may name a page of the app instead.
    const page = this.#metadata.current()?.notificationTypes.find((candidate) => candidate.key === type)?.targetPage;
    return page === undefined ? this.#urls.search('core.Notification') : this.#urls.page(page);
  }

  /**
   * Shows why the notification could not be opened.
   *
   * @param error - The failure.
   * @param run - The open it belongs to.
   */
  #failed(error: unknown, run: number): void {
    const kind = error instanceof TmApiError ? error.kind : 'server';
    if (kind === 'cancelled') {
      return;
    }
    // A row gone, or hidden from this user, reads as not found: the route never tells them apart.
    if (kind === 'not-found' || kind === 'forbidden') {
      this.state.set('not-found');
      return;
    }
    if (kind === 'offline') {
      this.state.set('offline');
      return;
    }
    // Any other failure: the error views describe it, once their entry point loads.
    this.state.set('error');
    this.#errors.run(this.#errorsLoad, ({ TmErrorPresenter, TmErrorState }) => {
      const slot = this.errorSlot();
      if (run !== this.#run || slot === undefined) {
        return;
      }
      const apiError = error instanceof TmApiError ? error : new TmApiError({ kind: 'server', message: String(error) });
      const view = this.#injector.get(TmErrorPresenter).describe(apiError, { kind: 'read', entity: 'core.Notification' });
      const state = slot.createComponent(TmErrorState, { injector: this.#injector });
      state.setInput('view', view);
      state.instance.retry.subscribe(() => void this.open());
    });
  }
}
