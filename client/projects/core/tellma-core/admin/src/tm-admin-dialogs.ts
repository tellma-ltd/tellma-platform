// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Type } from '@angular/core';

// The stock admin pages' action dialogs (spec 0032 §4.3, §4.4, §4.8), each in a
// chunk of its own: the core feature's declarations load them through this
// table when the action opens, never with the page.

/** The loaders of the stock admin pages' action dialogs. */
export interface TmAdminDialogs {
  /** Loads the users' Invite dialog. */
  readonly invite: () => Promise<Type<unknown>>;
  /** Loads the users' Issue credentials dialog. */
  readonly credentials: () => Promise<Type<unknown>>;
  /** Loads the users' Preferences dialog, for another user. */
  readonly preferences: () => Promise<Type<unknown>>;
}

/** The stock admin pages' action dialogs, by action. */
export const TM_ADMIN_DIALOGS: TmAdminDialogs = {
  invite: () => import('./users/tm-invite-dialog').then((m) => m.TmInviteDialog),
  credentials: () => import('./users/tm-credentials-dialog').then((m) => m.TmCredentialsDialog),
  preferences: () => import('./users/tm-user-preferences-dialog').then((m) => m.TmUserPreferencesDialog),
};
