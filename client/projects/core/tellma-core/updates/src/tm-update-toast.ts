// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Injector } from '@angular/core';
import { TmLocalization, ɵtmReloadSafety } from '@tellma/core';
import { TmToasts } from '@tellma/core-ui/toast';

import { TmUpdates } from './tm-updates';

// Reload for a press whose code an update removed and that has no place on
// the page to show an error view in: the error dialog's flow (spec 0024
// §11), in a toast. The title says that the app was updated for as long as
// the toast shows, and the detail says where the reload stands. A toast is
// no modal: the user goes on working under it, so whether a reload would
// lose work is asked at the press, and again once the download, which may
// take long, has ended.

/**
 * The flow's words in English, which the error views register under
 * `tm.errors` when they load and this toast may show without. A language
 * pack carries them there.
 */
const ENGLISH: Readonly<Record<string, string>> = {
  updating: 'Getting the update…',
  updateFailed: "Couldn't download the update. Check your connection and try again.",
  reloadAnyway: 'Reload anyway',
};

/**
 * Says in a toast that the app was updated, with Reload, which gets the new
 * version first; while a reload could lose unsaved work, it says that
 * instead. Internal: the primary shows it for a press.
 *
 * @param injector - An injector of the app.
 * @param failures - How many downloads failed so far; from the second one Reload anyway waits for none.
 * @param said - What the toast says, by its key under `tm.errors`; whether a reload would lose work when omitted.
 */
export function tmUpdateToast(injector: Injector, failures = 0, said?: string): void {
  const updates = injector.get(TmUpdates);
  const l10n = injector.get(TmLocalization);
  const text = (key: string): string => l10n.ɵtext(`tm.errors.${key}`, { displayName: l10n.displayName() }, ENGLISH[key])();
  const safe = (): boolean => ɵtmReloadSafety(injector) === 'safe';
  /** Shows the toast in place of the last one; with no action while the version downloads. */
  const show = (detail: string, run?: () => void): unknown =>
    injector.get(TmToasts).show({
      tone: 'warning',
      title: text('clientOutdated.title'),
      detail: text(detail),
      duration: 'sticky',
      key: 'press',
      action: run && { label: text(failures > 1 ? 'reloadAnyway' : 'reload'), run },
    });

  /** Reload: the download, then the reload into it, unless either cannot be. */
  const reload = async (): Promise<void> => {
    if (safe() && failures < 2) {
      show('updating');
      const found = await updates.check();
      if (found !== 'ready' && found !== 'disabled') {
        return tmUpdateToast(injector, failures + 1, 'updateFailed');
      }
    }
    if (safe()) {
      updates.reload();
    } else {
      tmUpdateToast(injector, failures);
    }
  };

  show(
    said ?? (safe() ? 'clientOutdated.message' : 'reloadBlocked'),
    // The action runs once the toast has closed: showing the same key from it would close the new one with it.
    () => queueMicrotask(() => void reload()),
  );
}
