// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { afterNextRender, inject, Injectable, Injector, signal } from '@angular/core';

import { TmTelemetry } from '../observe/tm-telemetry';
import { TmTabBus } from '../state/bus/tm-tab-bus';
import { TM_PROFILE_COOKIE, type TmProfile, tmParseProfileCookie } from './tm-profile';
import type { TmSessionFlows } from './tm-session-flows';
import { TM_SESSION_HOST } from './tm-session-host';

// What the session does beyond the tab's own state (spec 0024 §8.4-§8.8):
// sign-out across tabs, signed out elsewhere, the expiry path with its
// session-ended dialog, the changed-user path and the re-check triggers.
// This file is the primary's part: the session's writable state, which
// `TmSession` shows read-only, the expiry's synchronous half (the state
// turns `expired` at once, so the HTTP layer stops sending), and the
// routing of the tab bus's session messages and drafts queries. The flows,
// the re-check triggers among them, live in a chunk of their own, which the app loads at idle
// after its first render and every path loads on demand, since no first
// frame needs them. A chunk that cannot load falls back to what the boot
// script does on its own: the expiry and a signed-out session reload into
// the boot's expiry branch, and a changed user restarts the app at the root.

/** Where the tab's session stands. */
export type TmSessionState = 'active' | 'expired' | 'signing-out';

/** The assignment that deletes the profile cookie, with the attributes the server sets it with. */
export const TM_PROFILE_COOKIE_DELETE = `${TM_PROFILE_COOKIE}=; Max-Age=0; Path=/; Secure`;

/** The session's paths beyond this tab's own state, and the state they write. */
@Injectable({ providedIn: 'root' })
export class TmSessionPaths {
  readonly #injector = inject(Injector);
  readonly #host = inject(TM_SESSION_HOST);
  readonly #telemetry = inject(TmTelemetry);

  /** The flows' chunk, once asked for. */
  #flows: Promise<TmSessionFlows> | undefined;

  /**
   * How long, in milliseconds, a tab whose session the server refused, or
   * replaced, waits for the cookie of a sign-in under way in another tab.
   * The server ends the old session and tells its realtime connections, for
   * up to two seconds in all when some of them stall, before it answers the
   * sign-in. Internal: a spec sets a shorter wait.
   */
  ɵrenewalWaitMs = 5_000;

  /** The session's state: active until an expiry or a sign-out. */
  readonly state = signal<TmSessionState>('active');

  /**
   * Starts listening: the other tabs' session messages and drafts queries
   * go to the flows, and the flows' chunk loads after the first render, so
   * a sign-out shows its overlay in the click's frame. Internal: the startup
   * calls it once.
   */
  ɵstart(): void {
    this.#injector.get(TmTabBus).messages.subscribe((message) => {
      if (message.type === 'drafts.query' || message.type.startsWith('session.')) {
        this.#run((flows) => flows.received(message));
      }
    });
    afterNextRender(() => void this.#load().catch(() => undefined), { injector: this.#injector });
  }

  /**
   * Announces that this tab's session started, after a sign-in, so that the
   * user's other tabs that saw the session end reload.
   *
   * @param sub - The signed-in user's subject identifier.
   */
  started(sub: string): void {
    this.#run((flows) => flows.started(sub));
  }

  /**
   * Runs the expiry path, once: the session turns expired at once, the
   * expiry is recorded, and the flows clean up, keep the expiry for the next
   * sign-in to report, tell the user's other tabs and show the
   * session-ended dialog. A `401` for a request sent under a
   * session the cookie no longer names belongs to a session already
   * replaced, and runs nothing.
   *
   * @param source - What found the expiry: the cookie check, or a `401` from the server.
   * @param sh - For a `401`, the session handle the request went out under, when known.
   */
  expired(source: 'cookie' | '401', sh?: string): void {
    if (this.state() !== 'active') {
      return;
    }
    // A newer session's cookie must survive a late answer to an older one.
    if (this.ɵnewer(sh) !== null) {
      return;
    }
    const current = this.ɵnewer('')?.sh ?? '';
    // The state turns first, so the event waits in the telemetry queue
    // rather than leaving under the session that ended: the flows write it
    // for the next sign-in to report (spec 0026 §3.4).
    this.state.set('expired');
    this.#telemetry.event('tm.session.expired', { source });
    this.#run(
      (flows) => flows.expired(source, current),
      () => this.#reboot(current),
    );
  }

  /**
   * Runs the changed-user path: another user's session replaced this tab's,
   * so the tab drops the previous user's drafts, tells the other tabs and
   * restarts the app at the root.
   */
  changedUser(): void {
    this.#run(
      (flows) => flows.changedUser(),
      () => this.#host.location.replace('/'),
    );
  }

  /**
   * Runs the signed-out-elsewhere path: the server ended the session from
   * another device or an administrator's action, which the leader tab heard
   * from its realtime connection. Every tab cleans up and shows the
   * signed-out page. Internal: the leader tab calls it.
   *
   * @param sh - The handle of the session that ended, when the server named it.
   */
  ɵsignedOutElsewhere(sh?: string): void {
    this.#run(
      (flows) => flows.signedOutElsewhere(sh),
      () => this.#reboot(sh),
    );
  }

  /**
   * The cookie's session when it is a newer one than the session named: the
   * user signed in again, as the same user or another. Internal.
   *
   * @param sh - The handle of a session, when known; an empty one stands for no session, which any session is newer than.
   * @returns The newer session's profile, or `null` when no handle is given, no session runs, or the cookie's is the one named.
   */
  ɵnewer(sh: string | undefined): TmProfile | null {
    const current = sh === undefined ? null : tmParseProfileCookie(this.#host.cookies());
    return current !== null && current.sh !== sh ? current : null;
  }

  /**
   * Deletes the profile cookie an ended session left behind. A newer
   * session's cookie stays: deleting it would sign the user out of a
   * session that runs. Internal.
   *
   * @param sh - The handle of the session that ended, when known; empty when there was none.
   */
  ɵdropCookie(sh: string | undefined): void {
    if (this.ɵnewer(sh) === null) {
      this.#host.writeCookie(TM_PROFILE_COOKIE_DELETE);
    }
  }

  /**
   * Waits until the cookie names a newer session than the one given, for
   * {@link ɵrenewalWaitMs} at most. Internal: a refused tab calls it before
   * it takes the refusal for an expiry or for a sign-out already done, and
   * the leader tab before it connects again.
   *
   * @param sh - The handle of the session that was replaced; with none there is nothing to wait for.
   * @param cancelled - Ends the wait early once it answers true.
   * @returns A promise that settles once the wait is over.
   */
  async ɵrenewed(sh: string | undefined, cancelled?: () => boolean): Promise<void> {
    // The page's own clock, which a change of the device's does not move.
    const until = performance.now() + this.ɵrenewalWaitMs;
    while (sh && this.ɵnewer(sh) === null && !cancelled?.() && performance.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  /**
   * Signs out of every tab of the user, after waiting for running saves and
   * asking about unsaved changes. Internal: `TmSession.signOut()` calls it.
   *
   * @returns A promise that never settles once the tab leaves; it resolves
   *   when the user cancels, and rejects when the sign-out fails.
   */
  ɵsignOut(): Promise<void> {
    return this.#load().then((flows) => flows.signOut());
  }

  /** Loads the flows' chunk once; a failed load is tried again next time. */
  #load(): Promise<TmSessionFlows> {
    return (this.#flows ??= import('./tm-session-flows').then(
      ({ TmSessionFlows: flows }) => this.#injector.get(flows),
      (error: unknown) => {
        this.#flows = undefined;
        throw error;
      },
    ));
  }

  /**
   * Runs a path in the flows; when their chunk cannot load, the fallback
   * runs instead, and the failure is reported.
   */
  #run(path: (flows: TmSessionFlows) => unknown, fallback?: () => void): void {
    this.#load().then(path, (error: unknown) => {
      this.#telemetry.error(error, { where: 'tm-session' });
      fallback?.();
    });
  }

  /**
   * The fallback of an ended session: with the stale cookie deleted, a
   * reload reaches the boot script's expiry branch, which deletes the
   * user's stored data and signs in again. A newer session's cookie stays,
   * and the reload goes on under it.
   *
   * @param sh - The handle of the session that ended, when known; empty when there was none.
   */
  #reboot(sh: string | undefined): void {
    this.ɵdropCookie(sh);
    this.#host.location.reload();
  }
}
