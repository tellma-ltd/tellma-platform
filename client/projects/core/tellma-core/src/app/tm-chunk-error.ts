// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import type { Injector } from '@angular/core';

import { TmLocalization } from '../l10n/tm-localization';
import { TM_SESSION_HOST } from '../session/tm-session-host';

// Whether an error is a module that failed to load (spec 0024 §4.4), and
// what a Try again after a failed load does. The root's navigation failure,
// the route host and every lazy load that shows the offline view ask: only
// a module needs a new document to recover, since Chromium today keeps a
// module that failed to load as failed until its document goes, so
// importing it again in place fails again without a request. So Try again
// after a module loads the document again, which keeps the drafts (spec
// 0025 §11); while the browser is offline it keeps the view instead, as a
// reload would land on the browser's own offline page, and says the app is
// offline, so the press is not silent. After any other failure, such as a
// fetch of metadata, the caller loads again in place.

/** What a module that failed to load throws, in each engine and bundler. */
const CHUNK_ERROR = /dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk/i;

/**
 * Whether an error is a module that failed to load, by its message.
 *
 * @param error - What was thrown or rejected.
 * @returns True for a chunk that did not load.
 */
export function tmIsChunkError(error: unknown): boolean {
  return CHUNK_ERROR.test(String((error as { message?: unknown } | null)?.message ?? error));
}

/**
 * Try again after a failed load: whether the caller may load again in
 * place. After a module that failed to load it may not: the document loads
 * again instead, unless the browser is offline, when the view stays and a
 * polite announcement says the app is offline.
 *
 * @param injector - An injector of the app, whose document and address bar it reads.
 * @param error - What the failed load rejected with.
 * @param reload - False for a retry the user did not ask for, such as a
 *   background refresh, which never loads the document again.
 * @returns True when the caller should load again in place; false when the
 *   document is reloading or the view stays.
 */
export function tmRetryInPlace(injector: Injector, error: unknown, reload = true): boolean {
  const chunk = tmIsChunkError(error);
  if (chunk && reload) {
    if (navigator.onLine) {
      injector.get(TM_SESSION_HOST).location.reload();
    } else {
      // Polite, the announcer's default.
      void injector.get(LiveAnnouncer).announce(injector.get(TmLocalization).ɵtext('tm.errors.offline.title')());
    }
  }
  return !chunk;
}
