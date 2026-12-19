// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmLocalization } from '@tellma/core';

// The English strings of the Access tab's body (spec 0032 §4.6), under
// `tm.admin.userAccess`: its chunk registers them, so the entry point, which
// every admin page loads, carries none of them. A language's table that
// holds a key wins over them.

/** The Access tab's English strings, under `tm.admin.userAccess`. */
export const TM_USER_ACCESS_STRINGS_EN = {
  // The toolbar: the search, the filter and its choices, and Refresh.
  search: 'Search permissions',
  show: 'Show',
  all: 'All',
  allowed: 'Allowed',
  denied: 'Not allowed',
  refresh: 'Refresh',
  // A row's outcome.
  unrestricted: 'Allowed',
  filtered: 'Allowed for some records',
  // A row's reasons: a public role's mark, a membership's end, the system user, a denial with no grant, a drifted permission and the link to the access page.
  publicRole: 'Everyone has this role',
  until: 'until {time}',
  system: 'System user',
  noGrant: 'No role grants this.',
  notInEffect: 'Not in effect',
  whoElse: 'Who else has this',
  // A failed check, and no row matching the search or the filter.
  failed: "Couldn't check this user's access.",
  noMatch: 'No permissions match.',
};

/**
 * Registers the Access tab's English strings under `tm.admin.userAccess`,
 * once: the scope's dotted name places them beside the entry point's keys,
 * which a flat merge leaves in place.
 *
 * @param l10n - The localization service.
 */
export function tmRegisterUserAccessStrings(l10n: TmLocalization): void {
  l10n.ɵregisterStrings('admin.userAccess', TM_USER_ACCESS_STRINGS_EN);
}
