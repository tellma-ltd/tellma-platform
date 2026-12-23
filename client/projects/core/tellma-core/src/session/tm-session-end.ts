// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Injector } from '@angular/core';

import { TmTelemetry } from '../observe/tm-telemetry';
import type { TmStorageLike } from '../state/tm-storage-json';
import { TmSession } from './tm-session';
import { TM_SESSION_HOST } from './tm-session-host';

// The session end a tab could not report (spec 0024 §8.4-§8.7, spec 0026
// §3.4): `sessionStorage['tm.session.end']`. Telemetry leaves only under the
// tab's own session, so an expiry, a sign-out heard from another tab or the
// server, and a change of user can no longer send their own event: the
// session it would go under has ended. The tab that took the path writes the
// event here instead, after its clean-up and just before it leaves, and the
// next authenticated start of the tab reports it under the new session (the
// previous session's queue is never sent), as the telemetry pipeline starts
// at idle after the first render, off the first frame. The storage is read
// and written here, not through the shared storage helpers, so none of this
// reaches the first frame through them.

/** The session-storage key of the session end waiting to be reported. */
export const TM_SESSION_END_KEY = 'tm.session.end';

/** A session end waiting to be reported: the session event it is, and its property. */
export type TmSessionEnd =
  | { readonly event: 'expired'; readonly source: 'cookie' | '401' }
  | { readonly event: 'signed-out'; readonly origin: 'other-tab' | 'elsewhere' }
  | { readonly event: 'changed-user' };

/**
 * Writes the session end the next authenticated start reports; a refusing
 * storage is ignored.
 *
 * @param storage - The tab's session storage, or `null` when it is unavailable.
 * @param end - The session end.
 */
export function tmWriteSessionEnd(storage: TmStorageLike | null, end: TmSessionEnd): void {
  try {
    storage?.setItem(TM_SESSION_END_KEY, JSON.stringify(end));
  } catch {
    // A full or refusing storage.
  }
}

/**
 * Reads and removes the session end waiting to be reported, or `null` when
 * there is none or the stored value is not a well-formed one.
 *
 * @param storage - The tab's session storage, or `null` when it is unavailable.
 * @returns The session end, or `null`.
 */
export function tmTakeSessionEnd(storage: TmStorageLike | null): TmSessionEnd | null {
  let value: unknown;
  try {
    const text = storage?.getItem(TM_SESSION_END_KEY);
    if (!text) {
      return null;
    }
    storage?.removeItem(TM_SESSION_END_KEY);
    value = JSON.parse(text);
  } catch {
    // A refusing storage, or a value that is not JSON.
    return null;
  }
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  // Each member is checked, so a stored value of another shape reports nothing.
  const { event, source, origin } = value as Readonly<Record<string, unknown>>;
  if (event === 'expired' && (source === 'cookie' || source === '401')) {
    return { event, source };
  }
  if (event === 'signed-out' && (origin === 'other-tab' || origin === 'elsewhere')) {
    return { event, origin };
  }
  return event === 'changed-user' ? { event } : null;
}

/**
 * Reports, under the session the tab now runs, how its previous session
 * ended, when the tab that saw the end could not send it: an expiry, a
 * sign-out heard from another tab or the server, or a change of user. With
 * no session running, or one that ended before the pipeline started, the
 * record waits for the next start. Internal: the telemetry pipeline calls it
 * once it has started.
 *
 * @param injector - The root injector.
 */
export function tmReportSessionEnd(injector: Injector): void {
  const session = injector.get(TmSession);
  if (session.profile() === null || session.state() !== 'active') {
    return;
  }
  const end = tmTakeSessionEnd(injector.get(TM_SESSION_HOST).sessionStorage);
  const telemetry = injector.get(TmTelemetry);
  if (end?.event === 'expired') {
    telemetry.event('tm.session.expired', { source: end.source });
  } else if (end?.event === 'signed-out') {
    telemetry.event('tm.session.signed-out', { origin: end.origin });
  } else if (end?.event === 'changed-user') {
    telemetry.event('tm.session.changed-user');
  }
}
