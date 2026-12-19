// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmLocalization } from '@tellma/core';

// The English strings of the access page's tabs (spec 0032 §4.9), under
// `tm.admin.access` beside the primary's page title there: the tabs' chunk
// registers them, so neither the primary nor the entry point carries them.
// A language's table that holds a key wins over them.

/** The access page's tabs' English strings, under `tm.admin.access`. */
export const TM_ACCESS_PAGE_STRINGS_EN = {
  // The tabs and their pickers.
  byPermission: 'By permission',
  byUser: 'By user',
  permission: 'Permission',
  permissionPlaceholder: 'Search by name or raw name',
  user: 'User',
  openUser: "Open the user's page",
  pickPermission: 'Choose a permission to see who has it.',
  pickUser: 'Choose a user to see what they can do.',
  // The Everyone banner, by what it allows, and a public role's mark.
  everyone: 'Everyone has this',
  everyoneFiltered: 'Everyone has this for some records',
  publicRole: 'Public role',
  // The holders grid's headers, a holder's access and its end.
  holder: 'User',
  access: 'Access',
  roles: 'Roles',
  filters: 'Filters',
  unrestricted: 'Allowed',
  filtered: 'Allowed for some records',
  until: 'until {time}',
  noHolders: 'No one holds this through their roles.',
  // The counts under the grid: a capped answer, and the holders the reader can't see.
  capped: 'Showing the first {n}.',
  hidden: "{n} more you can't see.",
  // The permissions that would have matched but grant nothing.
  notInEffect: 'Not in effect ({n})',
  // A failed read.
  failed: "Couldn't load who has this.",
};

/**
 * Registers the access page's tabs' English strings under
 * `tm.admin.access`, once: the scope's dotted name places them beside the
 * primary's page title there, which a flat merge leaves in place.
 *
 * @param l10n - The localization service.
 */
export function tmRegisterAccessPageStrings(l10n: TmLocalization): void {
  l10n.ɵregisterStrings('admin.access', TM_ACCESS_PAGE_STRINGS_EN);
}
