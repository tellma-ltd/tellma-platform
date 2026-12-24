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
  DestroyRef,
  effect,
  inject,
  Injector,
  signal,
  untracked,
  viewChild,
  ViewContainerRef,
} from '@angular/core';
import {
  TmApi,
  ɵtmChunkFailure,
  ɵTM_ROUTE_ERROR_VIEWS,
  ɵTmRouteError,
  type ɵTmRouteErrorKind,
  TmDisplayNames,
  type TmId,
  TmLocalization,
  TmPermissions,
  tmPinnedBarVisibleKey,
  TmTelemetry,
  TmUrls,
  tmWithStrings,
} from '@tellma/core';
import type { TmNotificationSettings } from '@tellma/core/attention-pages';
import { TmAlert } from '@tellma/core-ui/alert';
import { TmButton } from '@tellma/core-ui/button';
import { TmCard } from '@tellma/core-ui/card';
import { TmModalFooter, TmModalRef } from '@tellma/core-ui/modal';
import { TmSkeleton } from '@tellma/core-ui/skeleton';
import { TmSwitch } from '@tellma/core-ui/switch';
import { injectTmActionDialog } from '@tellma/core/entity';

import { tmRegisterAdminStrings } from '../tm-admin-strings';
import { tmRegisterUserPreferencesStrings } from './tm-user-preferences-strings';

// Another user's Preferences dialog (spec 0032 §4.8), in a chunk of its
// own: `core.User`'s `notification-preferences/save` action opens it for
// an Individual user. It holds a Display card, whose pinned-bar switch
// reads `users/preferences/get` and writes `users/preferences/set` (or
// `delete`, for the shown-by-default value) at once, and the Notifications
// section of My settings for the user. Every change saves itself, outside
// the page's Edit and Save; the footer holds Close only, and a write in
// flight still lands after it.
//
// Spec 0032 §4.8 places the section in a `@defer (on immediate)` block; the
// entry points' import graph lets /admin reach /attention-pages through
// `import()` only, so the dialog loads the section's shell that way as it
// renders, which is what the block would do. A chunk that fails to load
// shows client-outdated or offline inline (spec 0024 §4.4), as the section's
// own shell does.

/** The answer of `users/preferences/get`: the user's preference bag, each value a JSON text. */
interface TmUserPreferencesBag {
  /** The bag, keyed by preference key. */
  readonly preferences?: Readonly<Record<string, string>>;
}

/** Where the Display card's read stands. */
type TmDisplayRead = 'loading' | 'ready' | 'error';

/** Where the pinned-bar switch's saves stand. */
type TmDisplaySave = 'idle' | 'saving' | 'saved' | 'failed';

/** The section's shell, once its entry point loads. */
type TmNotificationSettingsType = typeof TmNotificationSettings;

/**
 * Reads a stored pinned-bar value: a JSON boolean, else the key's fallback.
 *
 * @param text - The stored JSON text, if any.
 * @returns The value.
 */
function pinnedBarOf(text: string | undefined): boolean {
  try {
    const value: unknown = text === undefined ? undefined : JSON.parse(text);
    return typeof value === 'boolean' ? value : tmPinnedBarVisibleKey.fallback;
  } catch {
    return tmPinnedBarVisibleKey.fallback;
  }
}

/**
 * Another user's Preferences dialog, the `notification-preferences/save`
 * action of `core.User`: the pinned bar and the notification settings the
 * user's own hub keeps, each change saved at once. Internal: the users'
 * declaration loads it.
 */
@Component({
  selector: 'tm-user-preferences-dialog',
  imports: [TmAlert, TmButton, TmCard, TmModalFooter, TmSkeleton, TmSwitch, ɵTmRouteError],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-user-preferences-dialog' },
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }

    .tm-user-preferences-dialog__hint {
      margin: 0;
      color: var(--text-secondary);
    }

    /* The Display card's status line keeps its box while empty, so the card never moves. */
    .tm-user-preferences-dialog__status-line {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-block-size: var(--space-8);
    }

    .tm-user-preferences-dialog__status {
      margin: 0;
      color: var(--text-muted);
      font-size: var(--text-sm);
    }

    .tm-user-preferences-dialog__status--failed {
      color: var(--error);
    }

    .tm-user-preferences-dialog__hidden {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    /* The section's skeleton while its entry point loads: two cards' worth. */
    .tm-user-preferences-dialog__placeholder {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }
  `,
  template: `
    <p class="tm-user-preferences-dialog__hint">{{ text('hint', { name: name() }) }}</p>

    <!-- Display: the pinned bar, saved at once, with the save's status under the switch -->
    <tm-card class="tm-user-preferences-dialog__display" [heading]="text('display')" [headingLevel]="3">
      @switch (read()) {
        @case ('loading') {
          <tm-skeleton width="40%" />
        }
        @case ('error') {
          <tm-alert kind="error" live="assertive">
            {{ text('loadFailed') }}
            <button tmButton type="button" variant="ghost" size="sm" (click)="load()">{{ retryText() }}</button>
          </tm-alert>
        }
        @default {
          @if (lockReason(); as reason) {
            <span class="tm-user-preferences-dialog__hidden" [id]="lockId">{{ reason }}</span>
          }
          <tm-switch
            class="tm-user-preferences-dialog__pinned-bar"
            [checked]="pinnedBar()"
            [disabled]="lockReason() !== null"
            [aria-describedby]="lockReason() !== null ? lockId : null"
            (checkedChange)="setPinnedBar($event)"
            >{{ text('pinnedBar') }}</tm-switch
          >
          <div class="tm-user-preferences-dialog__status-line">
            <p class="tm-user-preferences-dialog__status" role="status" [class.tm-user-preferences-dialog__status--failed]="save() === 'failed'">
              @switch (save()) {
                @case ('saving') {
                  {{ text('saving') }}
                }
                @case ('saved') {
                  {{ text('saved') }}
                }
                @case ('failed') {
                  {{ text('failed') }}
                }
              }
            </p>
            @if (save() === 'failed') {
              <button tmButton type="button" variant="ghost" size="sm" (click)="retry()">{{ retryText() }}</button>
            }
          </div>
        }
      }
    </tm-card>

    <!-- Notifications: the section of My settings, for this user, once its entry point loads -->
    <ng-container #notifications />
    @if (failure(); as kind) {
      <tm-route-error [view]="views[kind]" (retry)="loadNotifications()" />
    } @else if (!notificationsLoaded()) {
      <div class="tm-user-preferences-dialog__placeholder" aria-hidden="true">
        @for (index of [0, 1]; track index) {
          <tm-card>
            <tm-skeleton width="30%" />
            <tm-skeleton [lines]="3" />
          </tm-card>
        }
      </div>
    }

    <div tmModalFooter>
      <button tmButton type="button" variant="primary" (click)="dialog.close()">{{ text('close') }}</button>
    </div>
  `,
})
export class TmUserPreferencesDialog {
  readonly #api = inject(TmApi);
  readonly #l10n = inject(TmLocalization);
  readonly #names = inject(TmDisplayNames);
  readonly #permissions = inject(TmPermissions);
  readonly #telemetry = inject(TmTelemetry);
  /** The dialog's injector, whose document a lost chunk may reload. */
  readonly #injector = inject(Injector);
  readonly #ref = inject(TmModalRef);

  /** The action dialog's context. */
  protected readonly dialog = injectTmActionDialog();

  /** The user whose preferences the dialog edits. */
  readonly #id = Number(this.dialog.ids[0] as TmId);

  /**
   * The tenant the dialog opened in, fixed for its read and its writes: a
   * write that lands after Close, or follows another after a tenant switch,
   * still goes to the user it was meant for.
   */
  readonly #tenant = { tenantId: untracked(inject(TmUrls).tenantId) ?? undefined };

  /** The user's name, else their id while it is unknown. */
  protected readonly name = computed(() => this.#names.label('core.User', this.#id)() ?? String(this.#id));

  /** Try again's label. */
  protected readonly retryText = this.#l10n.ɵtext('tm.errors.retry');

  /** The id of the reason the switch is disabled, which it reads as its description. */
  protected readonly lockId = `tm-user-preferences-lock-${this.#id}`;

  /** Where the Display card's read stands. */
  protected readonly read = signal<TmDisplayRead>('loading');

  /** The pinned-bar switch's value. */
  protected readonly pinnedBar = signal<boolean>(tmPinnedBarVisibleKey.fallback);

  /** Where the pinned-bar switch's saves stand. */
  protected readonly save = signal<TmDisplaySave>('idle');

  /** Why the switch is disabled: the tenant's state or a missing grant, else offline; `null` when it is enabled. */
  protected readonly lockReason = computed(
    () => this.#permissions.disabledReason('core.User', 'action:preferences/set')() ?? (this.#api.online() ? null : this.#l10n.ɵtext('tm.errors.offline.title')()),
  );

  /** The inline views of an entry point that did not load. */
  protected readonly views = ɵTM_ROUTE_ERROR_VIEWS;

  /** Why the section's entry point did not load, or `null` while it loads or has loaded. */
  protected readonly failure = signal<ɵTmRouteErrorKind | null>(null);

  /** The section's shell, once created. */
  readonly #notifications = signal<ComponentRef<TmNotificationSettings> | null>(null);

  /** Whether the section's shell is created. */
  protected readonly notificationsLoaded = computed(() => this.#notifications() !== null);

  /** Where the section is created. */
  protected readonly slot = viewChild.required('notifications', { read: ViewContainerRef });

  /** The aborts of the Display card's read. */
  readonly #abort = new AbortController();

  /** The value the next save sends; `undefined` with nothing waiting. */
  #wanted: boolean | undefined;

  /** Whether a save is in flight. */
  #flying = false;

  /** Whether the section's entry point is loading. */
  #loading = false;

  /** Whether the dialog is closed, so a late entry point is dropped. */
  #ended = false;

  /** Registers the strings, reads the user's display preferences, titles the dialog and loads the section as it renders. */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);
    tmRegisterUserPreferencesStrings(this.#l10n);
    inject(DestroyRef).onDestroy(() => {
      this.#ended = true;
      this.#abort.abort();
    });

    // --- What a reload would lose: a switch or a setting not saved yet, as after a failed save ---
    this.#ref.unsaved = () => untracked(() => this.#wanted !== undefined || this.#notifications()?.instance.ɵbody()?.ɵmodel()?.dirty() === true);

    // --- The title: the user's name, once known ---
    effect(() => this.#ref.ɵsetTitle(this.text('title', { name: this.name() })));

    // --- The section's saves, reported as they end ---
    let last: string | null = null;
    effect(() => {
      const status = this.#notifications()?.instance.ɵbody()?.ɵmodel()?.saveStatus() ?? null;
      if (last === 'saving' && (status === 'saved' || status === 'failed')) {
        this.#telemetry.event('tm.admin.users.preferences', { part: 'notifications', outcome: status === 'saved' ? 'ok' : 'error' });
      }
      last = status;
    });

    this.load();
    afterNextRender(() => this.loadNotifications());
  }

  /**
   * A string of the dialog's words.
   *
   * @param key - The key under `tm.admin.preferences`.
   * @param args - Its arguments.
   * @returns The text.
   */
  protected text(key: string, args?: Readonly<Record<string, string>>): string {
    return this.#l10n.ɵtext(`tm.admin.preferences.${key}`, args)();
  }

  /** Reads the user's display preferences: first as the dialog opens, then on Try again. */
  protected load(): void {
    this.read.set('loading');
    this.#api.read<TmUserPreferencesBag>('users/preferences/get', { userId: this.#id }, { signal: this.#abort.signal, ...this.#tenant }).then(
      (bag) => {
        // A value waiting or saving is kept: the read would show the stored one.
        if (this.#wanted === undefined && !this.#flying) {
          this.pinnedBar.set(pinnedBarOf(bag.preferences?.[tmPinnedBarVisibleKey.key]));
        }
        this.read.set('ready');
      },
      () => {
        if (!this.#abort.signal.aborted) {
          this.read.set('error');
        }
      },
    );
  }

  /**
   * Shows the pinned-bar value at once and saves it.
   *
   * @param visible - Whether the pinned bar shows.
   */
  protected setPinnedBar(visible: boolean): void {
    this.pinnedBar.set(visible);
    this.#wanted = visible;
    this.#run();
  }

  /** Sends what a failed save left waiting: Try again. */
  protected retry(): void {
    if (this.save() === 'failed') {
      this.#run();
    }
  }

  /** Loads the section's entry point and creates its shell for the user: as the dialog renders, then on the offline view's Try again. */
  protected loadNotifications(): void {
    if (this.#loading || this.#notifications() !== null) {
      return;
    }
    this.#loading = true;
    this.failure.set(null);
    this.ɵsettings().then(
      (m) => {
        this.#loading = false;
        if (this.#ended) {
          return;
        }
        const ref = this.slot().createComponent(m.TmNotificationSettings);
        ref.setInput('user', this.#id);
        ref.setInput('headingLevel', 3);
        this.#notifications.set(ref);
      },
      (error: unknown) => {
        this.#telemetry.error(error, { where: 'tm-user-preferences-dialog' });
        // Nobody waits for the section of a closed dialog, so its loss asks for no reload.
        if (this.#ended) {
          return;
        }
        // Spec 0024 §4.4: an update the worker has, or failed to get, means the client is outdated; else the
        // recovery reload, a workaround for a Chromium bug (@tellma/core's boot/tm-script-recovery.ts).
        void ɵtmChunkFailure(this.#injector, error).then((kind) => {
          this.#loading = false;
          if (!this.#ended) {
            this.failure.set(kind);
          }
        });
      },
    );
  }

  /**
   * Loads the Notifications section's entry point. Internal: a test stands in for the network.
   *
   * @returns The entry point.
   */
  ɵsettings(): Promise<{ readonly TmNotificationSettings: TmNotificationSettingsType }> {
    return tmWithStrings(() => import('@tellma/core/attention-pages'), 'attention');
  }

  /** Sends the value wanted, unless a save is in flight, which it then follows; a write is never aborted, so one in flight lands after Close. */
  #run(): void {
    const value = this.#wanted;
    if (this.#flying || value === undefined) {
      return;
    }
    this.#wanted = undefined;
    this.#flying = true;
    this.save.set('saving');
    const { key, fallback } = tmPinnedBarVisibleKey;
    // Spec 0025 §9.1: a value equal to the fallback deletes the key.
    const write =
      value === fallback
        ? this.#api.write('users/preferences/delete', { id: this.#id, arguments: { keys: [key] } }, this.#tenant)
        : this.#api.write('users/preferences/set', { id: this.#id, arguments: { items: [{ key, value: JSON.stringify(value) }] } }, this.#tenant);
    write.then(
      () => this.#settled('ok'),
      () => {
        // A newer value wins; else the failed one waits for Try again.
        this.#wanted ??= value;
        this.#settled('error');
      },
    );
  }

  /**
   * After a save: the latest value follows it, else the status says how it ended.
   *
   * @param outcome - How the save ended.
   */
  #settled(outcome: 'ok' | 'error'): void {
    this.#flying = false;
    this.#telemetry.event('tm.admin.users.preferences', { part: 'display', outcome });
    if (outcome === 'ok' && this.#wanted !== undefined) {
      this.#run();
      return;
    }
    this.save.set(outcome === 'ok' ? 'saved' : 'failed');
  }
}
