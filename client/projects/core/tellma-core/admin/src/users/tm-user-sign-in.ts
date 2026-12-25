// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, linkedSignal, untracked } from '@angular/core';
import { TmApi, TmApiError, type TmId, type TmJson, TmLocalization, TmServerText, TmTelemetry } from '@tellma/core';
import { TmButton } from '@tellma/core-ui/button';
import { TmCopyButton } from '@tellma/core-ui/copy';
import { TmRelativeTime } from '@tellma/core-ui/relative-time';
import { injectTmDetails } from '@tellma/core/details';
import { TmValue } from '@tellma/core/entity';

import { tmRegisterAdminStrings } from '../tm-admin-strings';

// The user page's Sign-in tab (spec 0032 §4.5): how the user signs in and
// when they were last active. A person shows where they are in joining:
// not invited yet, invited (with the invitation's status, its last error
// and Check delivery), or joined. A service account shows its client id
// with Copy, or that it has none, then the deactivation note. Every user
// shows when they were last active, from the record's `activity` extra.
// Check delivery reads the invitation email's delivery on press, aborted
// when the user leaves, and its answer replaces the button's line.

/** The user's members the tab reads, as the wire names them. */
interface TmUserFacts {
  /** The user's id. */
  readonly id?: TmId;
  /** `Individual`, `System` or `Service`. */
  readonly kind?: string | null;
  /** `New`, `Invited` or `Joined`. */
  readonly state?: string | null;
  /** When the last invitation was sent. */
  readonly invitedAt?: string | null;
  /** The last invitation's status. */
  readonly inviteStatus?: string | null;
  /** Why the last invitation failed: a `Users.*` code, or the identity server's text. */
  readonly lastInviteError?: string | null;
  /** When the person joined. */
  readonly joinedAt?: string | null;
  /** The service account's client id. */
  readonly subject?: string | null;
}

/** An invitation email's delivery, as `users/invitation-status` answers it. */
interface TmInvitationDelivery {
  /** Where the email is: `NotFound`, `Pending`, `Sent`, `Delivered`, `Bounced`, `Complained`, `Rejected`, `Abandoned` or `Accepted`. */
  readonly state?: string | null;
  /** Whether the provider reports delivery events, without which `Sent` is as far as the email is known. */
  readonly expectsDeliveryEvents?: boolean | null;
  /** When the email's state last changed. */
  readonly updatedUtc?: string | null;
  /** Why the email failed. */
  readonly reason?: string | null;
}

/** One user's invitation status, as `users/invitation-status` answers it. */
interface TmInvitationStatus {
  /** The user's id. */
  readonly id?: TmId;
  /** The invitation email's delivery, or `null` when none was sent. */
  readonly delivery?: TmInvitationDelivery | null;
}

/** A line of text, around the relative time it may hold. */
interface TmTimedLine {
  /** The text before the time. */
  readonly before: string;
  /** The instant shown as a relative time, or `null` for none. */
  readonly at: string | null;
  /** The text after the time. */
  readonly after: string;
}

/** Where Check delivery is. */
type TmDeliveryCheck =
  | { readonly kind: 'idle' }
  | { readonly kind: 'checking' }
  | { readonly kind: 'done'; readonly line: TmTimedLine; readonly untracked: boolean }
  | { readonly kind: 'failed' };

/** The delivery states whose line names the failure and its reason. */
const FAILED_STATES: ReadonlySet<string> = new Set(['Bounced', 'Rejected', 'Complained', 'Abandoned']);

/** Stands for the relative time in a string, which the tab splits on. */
const TIME_MARK = '';

/** A server error code, such as `Users.SubjectMismatch`. */
const ERROR_CODE = /^[A-Z][A-Za-z0-9]*(\.[A-Z][A-Za-z0-9]*)+$/u;

/**
 * The user page's Sign-in tab body: how the user signs in, and when they
 * were last active. It renders in a details layout, inside a tab.
 *
 * @example
 * ```html
 * <tm-details-tab id="sign-in" labelKey="tm.admin.users.signIn">
 *   <ng-template tmDetailsTabContent><tm-user-sign-in /></ng-template>
 * </tm-details-tab>
 * ```
 */
@Component({
  selector: 'tm-user-sign-in',
  imports: [TmButton, TmCopyButton, TmRelativeTime, TmValue],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-user-sign-in' },
  styles: `
    :host {
      display: grid;
      gap: var(--space-2);
      padding-block: var(--space-3);
    }

    p {
      margin: 0;
    }

    /* A line with its button or its answer: the same height either way. */
    .tm-user-sign-in__line {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      min-block-size: var(--field-height-sm);
    }

    .tm-user-sign-in__client {
      font-family: var(--font-mono);
      direction: ltr;
      unicode-bidi: isolate;
    }

    .tm-user-sign-in__error {
      color: var(--error);
    }

    .tm-user-sign-in__muted,
    .tm-user-sign-in__note {
      color: var(--text-secondary);
    }

    .tm-user-sign-in__note {
      font-size: var(--text-sm);
    }
  `,
  template: `
    @switch (user().kind) {
      @case ('Individual') {
        @switch (user().state) {
          @case ('Invited') {
            <!-- Invited: when, the invitation's status and last error, then Check delivery or its answer -->
            <p>
              @if (timed('invited', user().invitedAt); as line) {
                {{ line.before }}
                @if (line.at) {
                  <tm-relative-time [value]="line.at" />
                }
                {{ line.after }}
              }
            </p>
            @if (user().inviteStatus) {
              <p><tm-value [property]="statusProperty" [value]="user().inviteStatus" /></p>
            }
            @if (inviteError(); as error) {
              <p class="tm-user-sign-in__error">{{ error }}</p>
            }
            <div class="tm-user-sign-in__line" aria-live="polite">
              @switch (check().kind) {
                @case ('done') {
                  @if (doneLine(); as line) {
                    <span>
                      {{ line.line.before }}
                      @if (line.line.at) {
                        <tm-relative-time [value]="line.line.at" />
                      }
                      {{ line.line.after }}
                    </span>
                    @if (line.untracked) {
                      <span class="tm-user-sign-in__muted">{{ text('deliveryUntracked') }}</span>
                    }
                  }
                }
                @case ('failed') {
                  <span class="tm-user-sign-in__error">{{ text('deliveryError') }}</span>
                  <button tmButton type="button" variant="ghost" size="sm" (click)="checkDelivery()">{{ text('deliveryRetry') }}</button>
                }
                @default {
                  <button tmButton type="button" variant="secondary" size="sm" [pending]="check().kind === 'checking'" (click)="checkDelivery()">
                    {{ text('checkDelivery') }}
                  </button>
                }
              }
            </div>
          }
          @case ('Joined') {
            <!-- Joined: when -->
            <p>
              @if (timed('joined', user().joinedAt); as line) {
                {{ line.before }}
                @if (line.at) {
                  <tm-relative-time [value]="line.at" />
                }
                {{ line.after }}
              }
            </p>
          }
          @default {
            <p>{{ text('notInvited') }}</p>
          }
        }
      }
      @case ('Service') {
        <!-- A service account: its client id with Copy, or none yet; then the deactivation note -->
        @if (user().subject; as subject) {
          <div class="tm-user-sign-in__line">
            <span>{{ text('clientId') }}</span>
            <bdi class="tm-user-sign-in__client" dir="ltr">{{ subject }}</bdi>
            <tm-copy-button size="sm" [text]="subject" [label]="text('clientId')" />
          </div>
        } @else {
          <p>{{ text('noCredentials') }}</p>
        }
        <p class="tm-user-sign-in__note">{{ text('deactivation') }}</p>
      }
    }

    <!-- Every user: when they were last active -->
    <p class="tm-user-sign-in__muted">
      @if (lastActive(); as line) {
        {{ line.before }}
        @if (line.at) {
          <tm-relative-time [value]="line.at" />
        }
        {{ line.after }}
      }
    </p>
  `,
})
export class TmUserSignIn {
  readonly #details = injectTmDetails();
  readonly #l10n = inject(TmLocalization);
  readonly #serverText = inject(TmServerText);
  readonly #api = inject(TmApi);
  readonly #telemetry = inject(TmTelemetry);

  /** The pending Check delivery, which leaving the page or checking again aborts. */
  #checking: AbortController | null = null;

  /** The stored user, by the members the tab reads. */
  protected readonly user = computed<TmUserFacts>(() => (this.#details.entity() as TmUserFacts | undefined) ?? {});

  /** The invitation status's property, which renders its value's label. */
  protected readonly statusProperty = this.#details.descriptor.property('InviteStatus')!;

  /** Where Check delivery is: back to its button whenever the stored user changes. */
  protected readonly check = linkedSignal<TmUserFacts, TmDeliveryCheck>({ source: this.user, computation: () => ({ kind: 'idle' }) });

  /** Check delivery's answer, once it has one. */
  protected readonly doneLine = computed(() => {
    const check = this.check();
    return check.kind === 'done' ? check : null;
  });

  /** The last invitation's error: a server code's message in the active language, else the identity server's text. */
  protected readonly inviteError = computed(() => {
    const error = this.user().lastInviteError;
    if (typeof error !== 'string' || error === '') {
      return null;
    }
    return ERROR_CODE.test(error) ? this.#serverText.error({ code: error, message: error })() : error;
  });

  /** When the user was last active, from the `activity` extra; "Never active" when the extra has no time. */
  protected readonly lastActive = computed<TmTimedLine>(() => {
    const at = lastActiveOf(this.#details.extras()['activity'], this.#details.id());
    return at === null ? { before: this.text('neverActive'), at: null, after: '' } : this.timed('lastActive', at);
  });

  /** Registers the strings, and aborts a pending check when the tab goes. */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);
    inject(DestroyRef).onDestroy(() => this.#checking?.abort());
  }

  /**
   * A string of the user page's words.
   *
   * @param key - The key under `tm.admin.users`.
   * @param args - Its arguments.
   * @returns The text.
   */
  protected text(key: string, args?: Readonly<Record<string, string>>): string {
    return this.#l10n.ɵtext(`tm.admin.users.${key}`, args)();
  }

  /**
   * A line holding a relative time, split around it.
   *
   * @param key - The key under `tm.admin.users`, whose `{relative}` is the time.
   * @param at - The instant, or `null` when it is unknown.
   * @param args - The line's other arguments.
   * @returns The line.
   */
  protected timed(key: string, at: string | null | undefined, args: Readonly<Record<string, string>> = {}): TmTimedLine {
    const text = this.text(key, { ...args, relative: TIME_MARK });
    const index = text.indexOf(TIME_MARK);
    return index < 0 ? { before: text, at: null, after: '' } : { before: text.slice(0, index), at: at ?? null, after: text.slice(index + TIME_MARK.length) };
  }

  /** Reads the invitation email's delivery, replacing the button's line with the answer. */
  protected async checkDelivery(): Promise<void> {
    const id = untracked(this.#details.id);
    if (id === null) {
      return;
    }
    this.#checking?.abort();
    const abort = new AbortController();
    this.#checking = abort;
    this.check.set({ kind: 'checking' });
    const started = performance.now();
    try {
      const statuses = await this.#api.read<readonly TmInvitationStatus[]>('users/invitation-status', { ids: [id] }, { signal: abort.signal });
      const delivery = statuses.find((status) => status.id === id)?.delivery ?? null;
      const state = delivery?.state ?? 'NotFound';
      this.check.set({ kind: 'done', line: this.#deliveryLine(state, delivery), untracked: isSent(state) && delivery?.expectsDeliveryEvents === false });
      this.#telemetry.timing('tm.admin.users.delivery', performance.now() - started, { outcome: state });
    } catch (error) {
      // A check the user left, or replaced, shows nothing.
      if (abort.signal.aborted || (error instanceof TmApiError && error.kind === 'cancelled')) {
        return;
      }
      this.check.set({ kind: 'failed' });
      this.#telemetry.timing('tm.admin.users.delivery', performance.now() - started, { outcome: 'error' });
    } finally {
      if (this.#checking === abort) {
        this.#checking = null;
      }
    }
  }

  /**
   * The line a delivery state shows.
   *
   * @param state - The delivery's state.
   * @param delivery - The delivery, or `null` when none was found.
   * @returns The line.
   */
  #deliveryLine(state: string, delivery: TmInvitationDelivery | null): TmTimedLine {
    const plain = (key: string, args?: Readonly<Record<string, string>>): TmTimedLine => ({ before: this.text(key, args), at: null, after: '' });
    if (state === 'Pending') {
      return plain('deliveryPending');
    }
    if (isSent(state)) {
      return plain('deliverySent');
    }
    if (state === 'Delivered') {
      return this.timed('deliveryDelivered', delivery?.updatedUtc ?? null);
    }
    if (FAILED_STATES.has(state)) {
      return plain('deliveryFailed', { state: this.text(`deliveryStates.${state}`), reason: delivery?.reason ?? '' });
    }
    return plain('deliveryNotFound');
  }
}

/**
 * Whether a delivery state means the email left without further news: `Sent`,
 * or the provider's `Accepted`, which says no more.
 *
 * @param state - The delivery's state.
 * @returns Whether it reads as sent.
 */
function isSent(state: string): boolean {
  return state === 'Sent' || state === 'Accepted';
}

/**
 * The user's last activity from the `activity` extra: a row set of
 * `UserId` and `LastActiveAt`.
 *
 * @param extra - The extra's value.
 * @param id - The user's id.
 * @returns The instant, or `null` when there is none.
 */
function lastActiveOf(extra: TmJson | undefined, id: TmId | null): string | null {
  if (extra === null || typeof extra !== 'object' || Array.isArray(extra)) {
    return null;
  }
  const { columns, rows } = extra as { readonly columns?: unknown; readonly rows?: unknown };
  if (!Array.isArray(columns) || !Array.isArray(rows)) {
    return null;
  }
  const names = (columns as readonly { readonly name?: unknown }[]).map((column) => column.name);
  const userAt = names.indexOf('UserId');
  const activeAt = names.indexOf('LastActiveAt');
  if (activeAt < 0) {
    return null;
  }
  const row = (rows as readonly (readonly TmJson[])[]).find((cells) => userAt < 0 || id === null || cells[userAt] === id);
  const at = row?.[activeAt];
  return typeof at === 'string' && at !== '' ? at : null;
}
