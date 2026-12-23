// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmLocalization } from '@tellma/core';

// The English strings of the role page's permissions grid and members list
// (spec 0032 §5.3 to §5.5), under `tm.admin.roles` beside the entry point's
// own keys there (the notice, the public hint and the Members tab's label):
// the grid's and the list's chunks register them, so the entry point, which
// every admin page loads, carries none of them. A language's table that
// holds a key wins over them.

/** The permissions grid's and the members list's English strings, under `tm.admin.roles`. */
export const TM_ROLE_STRINGS_EN = {
  // The permissions grid: the status column's name, the wildcards and the sensitive glyph's words.
  status: 'Status',
  allResources: 'All resources',
  allActions: 'All actions',
  sensitive: 'Needs identity confirmation',
  // The Filter column: its hint, with `{root}` the plural of the records it filters, and a pair that takes no filter.
  filterHint: 'Records of {root} this permission covers. Leave empty for all records. me() is the signed-in user, as in CreatedById = me().',
  allRecords: 'All records',
  allRecordsDescription: "This permission can't be limited to some records.",
  // The row-end link to the access page, its name and its tooltip; `{permission}` names the pair.
  whoHasThisLabel: 'Who has {permission}',
  // The banner over permissions that grant nothing, one whole sentence pair per plural form.
  drift: "{n, plural, one {# permission isn't in effect. Fix or remove it.} other {# permissions aren't in effect. Fix or remove them.}}",
  // The Members tab.
  membersCapped: 'Showing the first {n} members.',
  searchMembers: 'Search members',
  addMembers: "Add a role to a user from the user's page.",
  membersHidden: "You can't see this role's members.",
  // A reader who may read some users alone: the line over the members they may see, and the text with none of them.
  membersPartial: 'You can only see members you have permission to view.',
  noneVisible: 'No members are visible to you.',
  noMembers: 'This role has no members.',
  noMatch: 'No members match.',
};

/**
 * Registers the permissions grid's and the members list's English strings
 * under `tm.admin.roles`, once: the scope's dotted name places them beside
 * the entry point's keys there, which a flat merge leaves in place.
 *
 * @param l10n - The localization service.
 */
export function tmRegisterRoleStrings(l10n: TmLocalization): void {
  l10n.ɵregisterStrings('admin.roles', TM_ROLE_STRINGS_EN);
}
