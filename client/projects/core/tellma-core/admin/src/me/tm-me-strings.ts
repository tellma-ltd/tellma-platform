// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmLocalization } from '@tellma/core';

// The English strings of the My settings hub (spec 0032 §8), under
// `tm.admin.me` beside the primary's title there ("My settings"), which the
// launcher and the route's title read in the first frame. The hub registers
// them as it is created, and the sections' chunks too, since they render
// inside it. A language's table that holds a key wins over them.

/** The My settings hub's English strings, under `tm.admin.me`. */
export const TM_ME_STRINGS_EN = {
  // The sections' names, which the nav, the headings and the document title read.
  profile: 'Profile',
  region: 'Language & region',
  display: 'Display',
  notifications: 'Notifications',
  // The identity server's account page, and what its link says it does.
  account: 'Account',
  newTab: '(opens in a new tab)',
  // A member of several tenants, and a tenant under maintenance.
  scope: 'Applies in {tenant} only.',
  frozen: "{tenant} is under maintenance, so these settings can't change now.",
  // Profile.
  emailHint: 'Your sign-in email. Change it under Account.',
  signature: 'Signature',
  // Language & region: the save's status line and the automatic time zone.
  saving: 'Saving…',
  saved: 'All changes saved',
  failed: "Couldn't save your changes",
  autoTimeZone: "Change my time zone automatically when this device's time zone changes",
  deviceHint: 'Saved on this device only.',
  // Display.
  theme: 'Theme',
  system: 'System',
  light: 'Light',
  dark: 'Dark',
  pinnedBar: 'Show the pinned bar',
  pinnedBarHint: 'Applies in {tenant} on all your devices.',
};

/**
 * Registers the hub's English strings under `tm.admin.me`, once: the
 * scope's dotted name places them beside the primary's title there, which a
 * flat merge leaves in place.
 *
 * @param l10n - The localization service.
 */
export function tmRegisterMeStrings(l10n: TmLocalization): void {
  l10n.ɵregisterStrings('admin.me', TM_ME_STRINGS_EN);
}
