// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { DestroyRef, effect, type Injector, untracked } from '@angular/core';

import { TmApi } from '../api/tm-api';
import { TmTelemetry } from '../observe/tm-telemetry';

// The recovery of the loads no press asks for (spec 0025 §7.2 step 5, §8.1):
// the entry points the app starts after its first page, and the leader's
// realtime connection. The code sits in the first bundle, as a chunk of its
// own would be lost to the same outage.

/** The longest wait after a first failure, before its jitter; each failure doubles it. */
const FIRST_WAIT_MS = 2_000;

/** The longest wait between two attempts, before its jitter. */
const LAST_WAIT_MS = 300_000;

/** A load that is tried again until it succeeds. */
export interface TmLoadRetry {
  /**
   * Cuts the wait before the next attempt short; does nothing while an
   * attempt runs, once one has succeeded, or with no server in reach.
   */
  nudge(): void;
  /** Ends the attempts; one in flight still settles, and its failure is not reported. */
  stop(): void;
}

/**
 * Loads now, and after a failure again and again until a load succeeds: one
 * attempt at a time, after a wait that doubles from 2 s to 5 min, ±20 %. The
 * first load runs even with no server in reach, as the service worker may hold
 * the file; no later one does. The wait is cut short, and the next ones start
 * over, when the server becomes reachable. A failure is reported once, until
 * one of another kind follows it, and so is a use that throws, which is not
 * tried again.
 *
 * @param injector - An injector of the app, whose end stops the attempts and the reports as `stop()` does.
 * @param where - Where the failures are reported from, such as `tm-leader`.
 * @param load - The load.
 * @param use - Receives what the load that succeeded settled with, even after `stop()`.
 * @returns The handle that cuts a wait short, or ends the attempts.
 */
export function tmLoadRetry<T>(injector: Injector, where: string, load: () => Promise<T>, use: (loaded: T) => unknown): TmLoadRetry {
  const online = injector.get(TmApi).online;
  // Resolved now: once the app ends its injector answers nothing.
  const telemetry = injector.get(TmTelemetry);
  let failures = 0;
  // The last failure reported, without the fragment a retry adds to the file's address.
  let reported: string | undefined;
  let stopped = false;
  // Whether the server was in reach when last looked.
  let was = true;
  // Set only between two attempts, so no two ever overlap; a wait that ended with no server in reach keeps it.
  let timer: ReturnType<typeof setTimeout> | undefined;

  const attempt = (): void => {
    clearTimeout(timer);
    timer = undefined;
    load()
      .then(use, (error: unknown) => {
        if (!stopped) {
          timer = setTimeout(nudge, Math.min(FIRST_WAIT_MS * 2 ** failures++, LAST_WAIT_MS) * (0.8 + Math.random() * 0.4));
        }
        // A repeat says nothing new, and would push other errors out of the tab's records.
        const kind = String(error).replace(/#\d+/, '');
        if (kind !== reported) {
          reported = kind;
          // The failure goes on to the report below.
          throw error;
        }
      })
      .catch((error: unknown) => stopped || telemetry.error(error, { where }));
  };
  const nudge = (): void => {
    if (timer !== undefined) {
      was = untracked(online);
      if (was) {
        attempt();
      }
    }
  };

  // --- The server becoming reachable, not its being so, cuts the wait short ---
  const watch = effect(
    () => {
      const now = online();
      if (now && !was) {
        failures = 0;
        untracked(nudge);
      }
      was = now;
    },
    { injector },
  );

  const stop = (): void => {
    stopped = true;
    clearTimeout(timer);
    timer = undefined;
    watch.destroy();
    forget();
  };
  const forget = injector.get(DestroyRef).onDestroy(stop);

  attempt();
  return { nudge, stop };
}
