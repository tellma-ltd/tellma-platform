// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Injector } from '@angular/core';
import { TmLocalization, type TmStringTree } from '@tellma/core';

// The sharing dialogs' English strings (spec 0034 §10.3, §10.4), registered
// under `tm.sharing` by the first dialog that opens, so no other page's
// chunk carries them. The Arabic is in @tellma/locale-ar/reports-strings.

/** The sharing dialogs' English strings, under `tm.sharing`. */
export const TM_SHARING_STRINGS_EN = {
  tabs: {
    sharing: 'Sharing',
    audience: 'Who can see this',
  },
  people: 'People',
  roles: 'Roles',
  owner: 'Owner',
  inactive: 'Inactive',
  canView: 'Can view',
  canEdit: 'Can edit',
  accessOf: 'Access for {name}',
  remove: 'Remove {name}',
  addPeople: 'Add people',
  addRoles: 'Add roles',
  everyone: 'Everyone in {tenant}',
  loading: 'Loading who has access',
  failed: "Sharing couldn't be loaded.",
  retry: 'Try again',
  save: 'Save',
  close: 'Close',
  discard: {
    title: 'Discard changes?',
    message: "The sharing changes you made haven't been saved.",
    confirm: 'Discard',
  },
  saved: 'Sharing updated.',
  warning: {
    user: "{name} can't read {data} and will see an empty report.",
    role: "{n} of {total} members of {role} can't read {data}.",
    everyone: "{n} of {total} people can't read {data}.",
    tileUser: "{name} can't see {data}.",
    tileRole: "{n} of {total} members of {role} can't see {data}.",
    tileEveryone: "{n} of {total} people can't see {data}.",
    builtIn: '{title} (built-in; access through roles)',
    someData: 'some of its data',
    someTiles: 'some tiles',
    showWho: 'Show who',
  },
  audience: {
    people: '{total, plural, one {# person} other {# people}}{lacking}',
    confirmed: '{total, plural, one {# confirmed viewer} other {# confirmed viewers}}{lacking}. Additional users may have access depending on their individual permissions.',
    cannotReadOf: "{n} of them can't read {data}",
    search: 'Search people',
    cannotReadChip: "Can't read the data ({n})",
    cannotRead: "Can't read {data}",
    tileCannotSeeOf: "{n} of them can't see {data}",
    tileCannotSeeChip: "Can't see some tiles ({n})",
    tileCannotSee: "Can't see {data}",
    dataSeparator: '; ',
    emptyReport: "They'll see an empty report",
    lockedTile: "They'll see the tile locked",
    service: 'Service account',
    capped: 'Showing {shown} of {total} people',
    hidden: 'Only someone who may read roles sees who these people are.',
    noMatch: 'No one matches',
    owner: 'Owner',
    edit: 'Can edit',
    view: 'Can view',
  },
  reason: {
    owner: 'Owner',
    user: 'Shared by {name} on {date}',
    role: 'Member of {role}',
    roleEdit: 'Member of {role} (can edit)',
    everyone: 'Everyone',
    permission: '{role} role permission',
    through: 'Through the {entity} {title}',
  },
  transfer: {
    owner: 'New owner',
    hint: 'The new owner can share, edit and delete it.',
  },
} as const satisfies TmStringTree;

/**
 * Registers the strings under `tm.sharing`; only the first call registers.
 *
 * @param injector - An injector that reaches the app's localization.
 * @returns The localization service, to read them through.
 */
export function ɵtmSharingStrings(injector: Injector): TmLocalization {
  const localization = injector.get(TmLocalization);
  localization.ɵregisterStrings('sharing', TM_SHARING_STRINGS_EN);
  return localization;
}
