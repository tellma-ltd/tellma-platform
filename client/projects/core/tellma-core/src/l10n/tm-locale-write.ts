// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { DestroyRef, effect, inject, Injectable, signal, untracked, type Signal } from '@angular/core';

import { TmApi } from '../api/tm-api';
import { TmApiError } from '../api/tm-api-error';
import { TM_API_HOST } from '../api/tm-api-host';
import type { TmMeLocaleResult } from '../state/launch/tm-launch-docs';
import { TmCacheRefresher } from '../state/sync/tm-cache-refresher';
import { TM_STATE_PARTS } from '../state/tm-state-parts';
import { TM_LOCALE_FIELDS } from './tm-locale-resolution';

// The coalesced locale write (spec 0024 §7.2): the localization service's
// setters queue the members they change, and one `users/me/locale` write
// sends a tenant's queue 600 ms after its last change. Each tenant has its own
// queue, since each is a user row of its own: a change in one tenant never
// merges into, or drops, another's. One write per tenant is in flight at a
// time; changes made meanwhile queue behind it. Each result is adopted, so
// every tab's launch documents follow without a sync. An offline write keeps
// its queue and retries once the server is reachable again, or, when the
// failure left the server counted reachable, after a backoff; any other
// failure is reported. A queue left when the page hides goes out at once to
// its tenant, as a send whose answer is never read, and a queue left when
// the tab enters another tenant, or when the user signs out, goes out at once.
//
// A refused write keeps the members no later change replaced, and why, so
// My settings' Language & region section can mark a refused field and offer
// Try again, which sends them once more; the writer reports `failed` while
// any tenant has such members.
//
// The applied change stands either way: the writer keeps each member's
// latest choice, which stands over the stored preference while a write of
// that member is queued or in flight, and after that for as long as the
// stored value is the one this tab's own writes left. An earlier write that
// lands therefore never undoes a later change, and a refused or offline
// later write leaves the latest choice applied. A choice made before the
// tenant's stored preferences arrive stands over whatever they bring. The
// localization service loads the writer with the first change it saves, so
// the first frame never carries it.

/** A member of the locale write. */
export type TmLocaleMember = 'language' | 'calendar' | 'timeZone' | 'region' | 'digits';

/** The locale write's state, as the Language & region section shows it. */
export type TmLocaleSave = 'idle' | 'saving' | 'saved' | 'failed';

/** Queued members: a value to save, or `null` to return the member to the tenant's default. */
export type TmLocaleQueue = Partial<Record<TmLocaleMember, string | null>>;

/** The stored members of the user's preferences: each one set, by member. */
export type TmLocaleStored = Readonly<Partial<Record<TmLocaleMember, string>>>;

/** A member's latest choice, standing over the stored preference. */
interface TmLocaleChoice {
  /** The member's new value; `null` for the tenant's default. */
  readonly value: string | null;
  /** The stored value the choice stands over: `undefined` for none, and `null` while the stored members have not arrived. */
  readonly base: string | null | undefined;
}

/** Whether a choice whose write has ended still stands, over the member's stored value now. */
function stands({ base }: TmLocaleChoice, stored: string | undefined): boolean {
  return base === null || base === stored;
}

/** A tenant's refused write: the members it carried that no later change replaced, and the refusal. */
export interface TmLocaleFailure {
  /** The refused members, as they were sent. */
  readonly members: TmLocaleQueue;
  /** The refusal, a `TmApiError` unless the write failed in an unforeseen way. */
  readonly error: unknown;
}

/** A tenant's latest choices, by member. */
type TmLocaleChoices = Readonly<Partial<Record<TmLocaleMember, TmLocaleChoice>>>;

/** How long the write waits after the last change, in milliseconds. */
const DELAY_MS = 600;

/** The first wait before an offline write is tried again while the server counts as reachable, in milliseconds. */
const RETRY_FIRST_MS = 5_000;

/** The longest wait between those tries, in milliseconds. */
const RETRY_LAST_MS = 30_000;

/** How many times such a write is tried again before the write reports a failure. */
const RETRY_LIMIT = 4;

/** The route of the write. */
const ROUTE = 'users/me/locale';

/** The server's names of the members, which a reset lists. */
const RESET_NAMES: Readonly<Record<TmLocaleMember, string>> = {
  language: 'Language',
  calendar: 'Calendar',
  timeZone: 'TimeZone',
  region: 'Region',
  digits: 'Digits',
};

/**
 * The request body of a queue: each member set to a value, and the members
 * set to `null` in `reset`.
 *
 * @param queue - The queued members.
 * @returns The body.
 */
export function tmLocaleWriteBody(queue: TmLocaleQueue): Readonly<Record<string, unknown>> {
  const body: Record<string, unknown> = {};
  const reset: string[] = [];
  for (const [member, value] of Object.entries(queue) as [TmLocaleMember, string | null][]) {
    if (value === null) {
      reset.push(RESET_NAMES[member]);
    } else {
      body[member] = value;
    }
  }
  if (reset.length > 0) {
    body['reset'] = reset;
  }
  return body;
}

/** One tenant's side of the write. */
interface TmTenantQueue {
  /** The members waiting to be sent. */
  members: TmLocaleQueue;
  /** The members of the write in flight, while one is. */
  sending: TmLocaleQueue | undefined;
  /** The timer that sends the members, while one is set. */
  timer: ReturnType<typeof setTimeout> | undefined;
  /** Whether an offline write waits for the server to be reachable again. */
  awaitingOnline: boolean;
  /** How many times in a row an offline write was tried again on a timer. */
  retries: number;
}

/** The coalesced write of the user's locale preferences, one queue per tenant, and the latest choices it saves. */
@Injectable({ providedIn: 'root' })
export class TmLocaleWrite {
  readonly #api = inject(TmApi);
  readonly #refresher = inject(TmCacheRefresher);

  /** The app's lifetime: once it ends, nothing more is sent, adopted or armed. */
  readonly #app = inject(DestroyRef);

  /** Each tenant's queue, while it has members, a timer or a write. */
  readonly #queues = new Map<number, TmTenantQueue>();

  /** The write's state. */
  readonly #state = signal<TmLocaleSave>('idle');

  /** Each tenant's latest choices. */
  readonly #choices = signal<ReadonlyMap<number, TmLocaleChoices>>(new Map());

  /** Each tenant's refused write, while one has members no later change replaced. */
  readonly #failures = signal<ReadonlyMap<number, TmLocaleFailure>>(new Map());

  /** The members each tenant has queued or in flight, as the queues last published them. */
  readonly #pending = signal<ReadonlyMap<number, ReadonlySet<TmLocaleMember>>>(new Map());

  /** The tenants whose write waits after its offline tries ran out. */
  readonly #stalled = signal<ReadonlySet<number>>(new Set());

  /** The write's state: `saving` from the first queued change, `saved` once it lands, `failed` while a refusal stands. */
  readonly state: Signal<TmLocaleSave> = this.#state.asReadonly();

  /** Creates the writer, which sends its queues when the page hides and retries once the server is reachable. */
  constructor() {
    // --- Leaving the page: every queue goes out at once, its answer unread ---
    const stop = inject(TM_API_HOST).listen('window', 'pagehide', () => this.#sendNow());
    // --- A sign-out: every waiting queue goes out at once, while the session can still save it ---
    const parts = inject(TM_STATE_PARTS);
    parts.localeFlush = () => this.#fireOthers(null);
    // --- My settings reads the refusals and the choices, and offers Try again, without importing this chunk ---
    parts.localeWrite = this;
    this.#app.onDestroy(() => {
      stop();
      for (const entry of this.#queues.values()) {
        clearTimeout(entry.timer);
      }
    });

    // --- Back online: each offline write is tried once more ---
    effect(() => {
      const online = this.#api.online();
      untracked(() => {
        if (!online) {
          return;
        }
        for (const [tenantId, entry] of [...this.#queues]) {
          if (entry.awaitingOnline) {
            entry.awaitingOnline = false;
            entry.retries = 0;
            this.#fire(tenantId);
          }
        }
      });
    });

    // --- Another tenant: the queues of the tenants left go out at once ---
    effect(() => {
      const tenantId = this.#refresher.ɵpartition()?.tenantId ?? null;
      untracked(() => this.#fireOthers(tenantId));
    });
  }

  /**
   * Queues members for a tenant, and makes each the member's latest choice:
   * they go out 600 ms after the tenant's last change. Members queued for
   * another tenant go out at once.
   *
   * @param tenantId - The tenant whose user row the members change.
   * @param members - The members: a value, or `null` to return one to the tenant's default.
   * @param stored - The tenant's stored members now, which the choices stand over; `undefined` before they arrive.
   */
  queue(tenantId: number, members: TmLocaleQueue, stored: TmLocaleStored | undefined): void {
    this.#fireOthers(tenantId);
    this.#forget(tenantId, members);
    const entry = this.#entry(tenantId);
    entry.members = { ...entry.members, ...members };
    entry.retries = 0;
    // A new change starts the tries afresh.
    this.#unstall(tenantId);
    const choices: Partial<Record<TmLocaleMember, TmLocaleChoice>> = { ...untracked(this.#choices).get(tenantId) };
    for (const [member, value] of Object.entries(members) as [TmLocaleMember, string | null][]) {
      choices[member] = { value, base: stored ? stored[member] : null };
    }
    this.#choices.update((all) => new Map(all).set(tenantId, choices));
    this.#publish();
    this.#state.set('saving');
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => this.#fire(tenantId), DELAY_MS);
  }

  /**
   * A tenant's stored members under the latest choices that stand: a
   * choice stands while a write of its member is queued or in flight, and
   * after that while the stored value is the one it stands over, or not
   * known yet. Reads signals, so a computed that calls it follows both.
   *
   * @param tenantId - The tenant.
   * @param stored - The tenant's stored members; `undefined` before they arrive.
   * @returns The members in effect; a member returned to the tenant's default is absent.
   */
  overlay(tenantId: number, stored: TmLocaleStored | undefined): TmLocaleStored {
    const choices = this.#choices().get(tenantId);
    if (choices === undefined) {
      return stored ?? {};
    }
    const pending = this.#pending().get(tenantId);
    const effective: Partial<Record<TmLocaleMember, string>> = { ...stored };
    for (const [member, choice] of Object.entries(choices) as [TmLocaleMember, TmLocaleChoice][]) {
      if (!stored || pending?.has(member) || stands(choice, stored[member])) {
        if (choice.value === null) {
          delete effective[member];
        } else {
          effective[member] = choice.value;
        }
      }
    }
    return effective;
  }

  /**
   * Forgets the choices that no longer stand, because the stored value moved
   * from under them through another tab's or device's change, so a later
   * move back never revives them. A choice made before the stored members
   * arrived stands over these.
   *
   * @param tenantId - The tenant.
   * @param stored - The tenant's stored members.
   */
  release(tenantId: number, stored: TmLocaleStored): void {
    const choices = untracked(this.#choices).get(tenantId);
    if (choices === undefined) {
      return;
    }
    const pending = untracked(this.#pending).get(tenantId);
    const made = Object.entries(choices) as [TmLocaleMember, TmLocaleChoice][];
    const kept = made
      .filter(([member, choice]) => pending?.has(member) || stands(choice, stored[member]))
      .map(([member, { value, base }]) => [member, { value, base: base === null ? stored[member] : base }]);
    if (kept.length === made.length && made.every(([, { base }]) => base !== null)) {
      return;
    }
    this.#choices.update((all) => {
      const next = new Map(all);
      if (kept.length === 0) {
        next.delete(tenantId);
      } else {
        next.set(tenantId, Object.fromEntries(kept));
      }
      return next;
    });
  }

  /**
   * A tenant's refused write: the members no later change replaced, and
   * why. Reads a signal, so a computed that calls it follows the refusals.
   *
   * @param tenantId - The tenant.
   * @returns The refusal, or `null` when none stands.
   */
  failure(tenantId: number): TmLocaleFailure | null {
    return this.#failures().get(tenantId) ?? null;
  }

  /**
   * The write's state as one tenant sees it: `failed` while the tenant's
   * refusal stands or its write waits after its offline tries ran out,
   * `saving` while it has members queued or in flight, `saved` while a
   * choice of its that went out stands, and `idle` otherwise, so another
   * tenant's failure never shows as this one's. Reads signals, so a computed
   * that calls it follows the write.
   *
   * @param tenantId - The tenant.
   * @returns The tenant's state.
   */
  stateOf(tenantId: number): TmLocaleSave {
    if (this.#failures().has(tenantId) || this.#stalled().has(tenantId)) {
      return 'failed';
    }
    if (this.#pending().has(tenantId)) {
      return 'saving';
    }
    return this.#choices().has(tenantId) ? 'saved' : 'idle';
  }

  /**
   * Try again: sends at once every refused write's members, under any
   * change queued since, and every write that waits after its offline
   * tries ran out.
   */
  retry(): void {
    const failures = untracked(this.#failures);
    // Only a tenant with members to send is tried again, so the state never
    // moves to saving without a write that ends it.
    const retried = new Set<number>();
    for (const [tenantId, entry] of this.#queues) {
      if (entry.awaitingOnline && Object.keys(entry.members).length > 0) {
        retried.add(tenantId);
      }
    }
    for (const [tenantId, failure] of failures) {
      if (Object.keys(failure.members).length > 0) {
        retried.add(tenantId);
      }
    }
    if (retried.size === 0) {
      return;
    }
    for (const [tenantId, failure] of failures) {
      const entry = this.#entry(tenantId);
      entry.members = { ...failure.members, ...entry.members };
    }
    this.#failures.set(new Map());
    for (const tenantId of retried) {
      const entry = this.#entry(tenantId);
      entry.retries = 0;
      entry.awaitingOnline = false;
    }
    this.#publish();
    this.#state.set('saving');
    for (const tenantId of retried) {
      this.#fire(tenantId);
    }
  }

  /**
   * Forgets the refused members a new change replaces.
   *
   * @param tenantId - The tenant.
   * @param members - The members the change queues.
   */
  #forget(tenantId: number, members: TmLocaleQueue): void {
    const failure = untracked(this.#failures).get(tenantId);
    if (failure === undefined || !Object.keys(members).some((member) => Object.hasOwn(failure.members, member))) {
      return;
    }
    const kept = Object.fromEntries(Object.entries(failure.members).filter(([member]) => !Object.hasOwn(members, member)));
    this.#failures.update((all) => {
      const next = new Map(all);
      if (Object.keys(kept).length === 0) {
        next.delete(tenantId);
      } else {
        next.set(tenantId, { members: kept, error: failure.error });
      }
      return next;
    });
  }

  /**
   * A tenant's queue, created when it has none.
   *
   * @param tenantId - The tenant.
   * @returns Its queue.
   */
  #entry(tenantId: number): TmTenantQueue {
    let entry = this.#queues.get(tenantId);
    if (entry === undefined) {
      entry = { members: {}, sending: undefined, timer: undefined, awaitingOnline: false, retries: 0 };
      this.#queues.set(tenantId, entry);
    }
    return entry;
  }

  /**
   * Sends at once every waiting queue but one tenant's.
   *
   * @param tenantId - The tenant whose queue keeps its timer, or `null` for none.
   */
  #fireOthers(tenantId: number | null): void {
    for (const [other, entry] of [...this.#queues]) {
      if (other !== tenantId && entry.timer !== undefined) {
        this.#fire(other);
      }
    }
  }

  /**
   * Sends a tenant's queue now, unless its write is in flight, in which case
   * the queue follows that write.
   *
   * @param tenantId - The tenant.
   */
  #fire(tenantId: number): void {
    const entry = this.#queues.get(tenantId);
    // After the app's end nothing is sent, not even the members queued behind a write.
    if (entry === undefined || this.#app.destroyed) {
      return;
    }
    clearTimeout(entry.timer);
    entry.timer = undefined;
    if (entry.sending !== undefined || Object.keys(entry.members).length === 0) {
      this.#prune(tenantId, entry);
      return;
    }
    const members = entry.members;
    entry.members = {};
    entry.sending = members;
    // A write that starts supersedes an earlier offline wait.
    entry.awaitingOnline = false;
    this.#unstall(tenantId);
    // A sync the write's own hub event starts waits for its result.
    const end = this.#refresher.ɵwriting(tenantId);
    this.#api
      .write<TmMeLocaleResult>(ROUTE, tmLocaleWriteBody(members), { tenantId })
      .then(
        (result) => {
          // A write that lands after the app's end is not adopted: the refresher has ended with it.
          if (this.#app.destroyed) {
            return;
          }
          entry.retries = 0;
          // The choices move onto the result before it shows, in the same pass.
          this.#rebase(tenantId, members, result);
          this.#refresher.adopt(tenantId, { locale: result });
        },
        (error: unknown) => {
          if (error instanceof TmApiError && error.kind === 'offline') {
            // The queue keeps the members, under any change made since.
            entry.members = { ...members, ...entry.members };
            this.#retry(tenantId, entry);
          } else {
            // The refused members wait for Try again, but those a change made since replaces.
            // A refusal whose every member a change replaced leaves nothing to report: that
            // change follows the write, and its own outcome settles the state.
            const refused = Object.fromEntries(Object.entries(members).filter(([member]) => !Object.hasOwn(entry.members, member)));
            if (Object.keys(refused).length > 0) {
              this.#failures.update((all) => new Map(all).set(tenantId, { members: { ...all.get(tenantId)?.members, ...refused }, error }));
              this.#state.set('failed');
            }
          }
        },
      )
      .finally(() => {
        end();
        entry.sending = undefined;
        // Changes made during the write follow it, unless their own timer is still running.
        if (entry.timer === undefined && !entry.awaitingOnline) {
          this.#fire(tenantId);
        }
        this.#prune(tenantId, entry);
        this.#publish();
        if (this.#state() === 'saving' && !this.#busy()) {
          // An earlier refusal that no change has replaced still stands.
          this.#state.set(untracked(this.#failures).size > 0 ? 'failed' : 'saved');
        }
      });
  }

  /**
   * Plans the next try of an offline write: once the server is reachable
   * again, or, when the failure left it counted reachable (a call that timed
   * out with its outcome unknown, a request that never reached the network),
   * on a timer that backs off. Once those tries are spent the write reports
   * a failure, and its members wait for the next change, the server's
   * return or the page's end.
   *
   * @param tenantId - The tenant.
   * @param entry - Its queue.
   */
  #retry(tenantId: number, entry: TmTenantQueue): void {
    // A failure that lands after the app's end plans no further try.
    if (this.#app.destroyed) {
      return;
    }
    entry.awaitingOnline = true;
    if (!untracked(this.#api.online)) {
      return;
    }
    if (entry.retries >= RETRY_LIMIT) {
      this.#stalled.update((all) => new Set(all).add(tenantId));
      this.#state.set('failed');
      return;
    }
    // No online transition will come; the write is idempotent, so trying it again is safe.
    const wait = Math.min(RETRY_FIRST_MS * 2 ** entry.retries, RETRY_LAST_MS);
    entry.retries++;
    entry.timer = setTimeout(() => this.#fire(tenantId), wait);
  }

  /**
   * Moves the choices of a write's members onto the stored values its result
   * leaves, so a later choice of the same member keeps standing over them
   * when its own write fails.
   *
   * @param tenantId - The tenant.
   * @param members - The members the write carried.
   * @param result - The write's result.
   */
  #rebase(tenantId: number, members: TmLocaleQueue, result: TmMeLocaleResult): void {
    const choices = untracked(this.#choices).get(tenantId);
    if (choices === undefined) {
      return;
    }
    const rebased: Partial<Record<TmLocaleMember, TmLocaleChoice>> = { ...choices };
    for (const member of Object.keys(members) as TmLocaleMember[]) {
      const choice = choices[member];
      if (choice !== undefined) {
        rebased[member] = { value: choice.value, base: result[TM_LOCALE_FIELDS[member]] };
      }
    }
    this.#choices.update((all) => new Map(all).set(tenantId, rebased));
  }

  /**
   * Forgets that a tenant's write waits after its offline tries ran out, as
   * a new change or a new try of it does.
   *
   * @param tenantId - The tenant.
   */
  #unstall(tenantId: number): void {
    if (untracked(this.#stalled).has(tenantId)) {
      this.#stalled.update((all) => new Set([...all].filter((stalled) => stalled !== tenantId)));
    }
  }

  /** Whether any tenant has members queued, a write in flight, or a write waiting to go online. */
  #busy(): boolean {
    return [...this.#queues.values()].some(
      (entry) => entry.sending !== undefined || entry.awaitingOnline || Object.keys(entry.members).length > 0,
    );
  }

  /** Publishes the members each tenant has queued or in flight, which keep their choices standing. */
  #publish(): void {
    const pending = new Map<number, ReadonlySet<TmLocaleMember>>();
    for (const [tenantId, entry] of this.#queues) {
      const members = new Set([...Object.keys(entry.members), ...Object.keys(entry.sending ?? {})] as TmLocaleMember[]);
      if (members.size > 0) {
        pending.set(tenantId, members);
      }
    }
    this.#pending.set(pending);
  }

  /**
   * Forgets a tenant's queue once it holds nothing.
   *
   * @param tenantId - The tenant.
   * @param entry - Its queue.
   */
  #prune(tenantId: number, entry: TmTenantQueue): void {
    const empty = entry.sending === undefined && !entry.awaitingOnline && entry.timer === undefined;
    if (empty && Object.keys(entry.members).length === 0 && this.#queues.get(tenantId) === entry) {
      this.#queues.delete(tenantId);
    }
  }

  /** Sends every queue now, each to its own tenant, as a send that outlives the page, and drops them. */
  #sendNow(): void {
    for (const [tenantId, entry] of [...this.#queues]) {
      clearTimeout(entry.timer);
      entry.timer = undefined;
      entry.awaitingOnline = false;
      if (Object.keys(entry.members).length > 0) {
        this.#api.send(ROUTE, tmLocaleWriteBody(entry.members), { tenantId });
        entry.members = {};
      }
      this.#prune(tenantId, entry);
    }
    // Nothing waits after its offline tries any longer: every queue went out.
    this.#stalled.set(new Set());
    this.#publish();
    // The sends' answers are never read: with no write left in flight, nothing is saving.
    if (this.#state() === 'saving' && !this.#busy()) {
      this.#state.set('idle');
    }
  }
}
