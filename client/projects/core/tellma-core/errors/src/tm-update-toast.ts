// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Injector } from '@angular/core';
import { TmLocalization, ɵTM_API_UPDATES, ɵtmReloadSafety } from '@tellma/core';
import { TmToasts } from '@tellma/core-ui/toast';

import { TmErrorPresenter } from './tm-error-presenter';
import { TmErrorUpdates } from './tm-error-updates';

// Reload of the toast that says an update removed the code a press needed
// (spec 0024 §11's Reload, for a press with no place on the page to show a
// view in). It is the error dialog's flow, in the toast: it says that the
// new version downloads, then whether that failed, with Reload anyway from
// the second failure. A toast is no modal: the user goes on working under
// it, so whether a reload would lose work is asked at the press, and again
// once the download, which may take long, has ended.

/**
 * Gets the new version and reloads into it, saying in the press's own toast
 * where it stands. Work that a reload could lose keeps the page. Internal:
 * the primary's toast runs it.
 *
 * @param injector - An injector of the app.
 * @param failures - How many downloads failed so far; from the second one the reload no longer waits for one.
 */
export async function tmUpdateToast(injector: Injector, failures = 0): Promise<void> {
  // The presenter registers the words of the download.
  injector.get(TmErrorPresenter);
  const updates = injector.get(TmErrorUpdates);
  const l10n = injector.get(TmLocalization);
  const text = (key: string): string => l10n.ɵtext(`tm.errors.${key}`, { displayName: l10n.displayName() })();
  const toast = injector.get(TmToasts).show({ tone: 'warning', title: text('clientOutdated.title'), detail: text('updating'), duration: 'sticky', key: 'press' });
  /** Says why the page has not reloaded, with Reload, or Reload anyway; a toast dismissed meanwhile stays closed. */
  const say = (detail: string): void =>
    toast.update({
      detail: text(detail),
      // The action runs once the toast has closed: showing the same key from it would close the new one with it.
      action: { label: text(failures > 1 ? 'reloadAnyway' : 'reload'), run: () => queueMicrotask(() => void tmUpdateToast(injector, failures)) },
    });
  const safe = (): boolean => ɵtmReloadSafety(injector) === 'safe';

  if (safe() && failures < 2) {
    const found = await injector.get(ɵTM_API_UPDATES).check();
    if (found !== 'ready' && found !== 'disabled') {
      failures++;
      return say('updateFailed');
    }
  }
  // --- The version is here, no worker is in the way, or the reload no longer waits: nothing may be lost to it ---
  if (!safe()) {
    say('reloadBlocked');
  } else if (failures > 1) {
    updates.reload();
  } else {
    await updates.update();
  }
}
