// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { type Injector, type Signal, untracked } from '@angular/core';
import { ɵtmModalsUnsaved } from '@tellma/core-ui/overlay';
import { TmToasts } from '@tellma/core-ui/toast';

import { TmApi } from '../api/tm-api';
import { TmPageContexts } from '../context/tm-page-contexts';
import { TmLocalization } from '../l10n/tm-localization';
import { TM_SESSION_HOST } from '../session/tm-session-host';

// Whether an error is a module that failed to load (spec 0024 §4.4), and
// what a Try again after a failed load does. The root's navigation failure,
// the route host and every lazy load that shows the offline view ask: only
// a module needs a new document to recover, since Chromium today keeps a
// module that failed to load as failed until its document goes, so
// importing it again in place fails again without a request. So Try again
// after a module loads the document again, but only while nothing could be
// lost by it: a page's draft doesn't make a reload safe, since a dialog over
// the page has none. Otherwise the view stays and the app says why. While
// the browser is offline it keeps the view too, as a reload would land on
// the browser's own offline page, and says the app is offline, so the press
// is not silent. After any other failure, such as a fetch of metadata, the
// caller loads again in place. The check sits here, in the first bundle, and
// loads nothing: it runs just when chunks fail to load.

/** What a module that failed to load throws, in each engine and bundler, and Angular for a `@defer` block whose modules did. */
const CHUNK_ERROR = /NG0750|dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk/i;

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
 * Whether loading the document again now would lose work: a write in
 * flight, or unsaved changes on the routed page or in any open dialog.
 *
 * @param injector - An injector of the app.
 * @returns `safe` when nothing would be lost, `unsafe` when something
 *   would, and `unknown` when an open dialog doesn't say whether it holds
 *   input, which must block a reload as `unsafe` does.
 */
export function tmReloadSafety(injector: Injector): 'safe' | 'unsafe' | 'unknown' {
  return untracked(() => {
    const contexts = injector.get(TmPageContexts);
    const modals = ɵtmModalsUnsaved();
    return injector.get(TmApi).writesInFlight() > 0 ||
      modals.includes(true) ||
      [contexts.current(), ...contexts.overlays()].some(
        (context) => !!context && ((context.state() as { dirty?: unknown } | null)?.dirty === true || !!context.form?.dirty()),
      )
      ? 'unsafe'
      : modals.includes(undefined)
        ? 'unknown'
        : 'safe';
  });
}

/**
 * Try again after a failed load: whether the caller may load again in
 * place. After a module that failed to load it may not: the document loads
 * again instead, when that loses nothing. Otherwise the view stays: while
 * the browser is offline a polite announcement says so, and while work
 * could be lost, or the app cannot tell, a toast says why.
 *
 * @param injector - An injector of the app, whose document and address bar it reads.
 * @param error - What the failed load rejected with.
 * @param say - Shows why the document does not load again, in place of the
 *   toast, and is told of the browser being offline too; it is given the
 *   text as a signal, which follows the language. `false` for a
 *   retry the user did not ask for, such as a background refresh, which
 *   never loads the document again and says nothing.
 * @param reload - Loads the document again; by default at the address it is at.
 * @returns True when the caller should load again in place; false when the
 *   document is reloading or the view stays.
 */
export function tmRetryInPlace(
  injector: Injector,
  error: unknown,
  say?: ((reason: Signal<string>) => void) | false,
  reload = (): void => injector.get(TM_SESSION_HOST).location.reload(),
): boolean {
  const chunk = tmIsChunkError(error);
  if (chunk && say !== false) {
    const text = (key: string): Signal<string> => injector.get(TmLocalization).ɵtext(`tm.errors.${key}`);
    if (!navigator.onLine) {
      // Polite, the announcer's default.
      void injector.get(LiveAnnouncer).announce(text('offline.title')());
      say?.(text('offline.retry'));
    } else if (tmReloadSafety(injector) === 'safe') {
      reload();
    } else if (say) {
      say(text('reloadBlocked'));
    } else {
      // Sticky, as it asks for something; a second press replaces the first one's.
      injector.get(TmToasts).show({ tone: 'warning', title: text('reloadBlocked')(), duration: 'sticky', key: 'reload' });
    }
  }
  return !chunk;
}
