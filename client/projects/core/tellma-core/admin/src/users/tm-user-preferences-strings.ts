// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmLocalization } from '@tellma/core';

// The English strings of another user's Preferences dialog (spec 0032
// §4.8), under `tm.admin.preferences`: the dialog's chunk registers them,
// so neither the primary nor the entry point carries them. The Display
// card's status line words a save as the user's own hub does. A language's
// table that holds a key wins over them.

/** The Preferences dialog's English strings, under `tm.admin.preferences`. */
export const TM_USER_PREFERENCES_STRINGS_EN = {
  // The title, once the user's name is known, and the hint under it.
  title: 'Preferences for {name}',
  hint: 'These apply to {name} on all their devices.',
  // The Display card and its switch.
  display: 'Display',
  pinnedBar: 'Show the pinned bar',
  // The Display card's status line.
  saving: 'Saving…',
  saved: 'All changes saved',
  failed: "Couldn't save your changes",
  // A failed read of the user's preferences.
  loadFailed: "Couldn't load these preferences.",
  // The footer's one button.
  close: 'Close',
};

/**
 * Registers the Preferences dialog's English strings under
 * `tm.admin.preferences`, once.
 *
 * @param l10n - The localization service.
 */
export function tmRegisterUserPreferencesStrings(l10n: TmLocalization): void {
  l10n.ɵregisterStrings('admin.preferences', TM_USER_PREFERENCES_STRINGS_EN);
}
