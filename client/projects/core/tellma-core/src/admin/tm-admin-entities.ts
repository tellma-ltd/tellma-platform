// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Type } from '@angular/core';

import type { TmJsonObject } from '../json/tm-json';
import type { TmStringsFeature } from '../app/tm-app-config';
import { tmPage, type TmPageDeclaration } from '../declarations/tm-page';
import { tmEntity, type TmBadgeTones, type TmEntityDeclaration, type TmEntityRules } from '../entity/tm-entity-declaration';
import { ɵtmWithStrings } from '../l10n/tm-with-strings';

// The core feature's stock entity declarations and the access page (spec
// 0032 §3): each one's launcher place in Administration (spec 0027 §3.2's
// orders) and its layout, in the eager primary. Their search defaults,
// their promoted actions and the rest are the declarations' lazy parts, in
// tm-admin-entity-parts.ts, which load with the entity metadata, so the
// first frame carries none of them. Everything they render loads lazily.
// The layouts, the dialogs, the custom cells and the access page's body
// ship in @tellma/core/admin (spec 0032 §4 to §11): the users' layout and
// their Invite, Issue credentials and Preferences dialogs, the roles'
// layout, the access page, the schedules' layout and Job cell, the outgoing
// emails' layout, and the exports' and imports' layouts and Resource cell.
// An action without a dialog of its own opens the generated dialog its
// metadata describes, and a column without a cell of its own renders its
// value's own cell.

/**
 * The parts of @tellma/core/admin the declarations and their lazy parts
 * load, by their exported names; the primary names the entry point by a
 * string, so its code stays out of the primary's bundle. Internal.
 */
export interface TmAdminParts {
  /** The user page's layout. */
  readonly TmUserDetails: Type<unknown>;
  /** The role page's layout. */
  readonly TmRoleDetails: Type<unknown>;
  /** The action dialogs' loaders. */
  readonly ɵTM_ADMIN_DIALOGS: {
    /** Loads the Invite dialog. */
    readonly invite: () => Promise<Type<unknown>>;
    /** Loads the Issue credentials dialog. */
    readonly credentials: () => Promise<Type<unknown>>;
    /** Loads another user's Preferences dialog. */
    readonly preferences: () => Promise<Type<unknown>>;
  };
  /** The access page. */
  readonly TmAccessPage: Type<unknown>;
  /** The settings page. */
  readonly TmSettingsPage: Type<unknown>;
  /** The My settings hub. */
  readonly TmMeHub: Type<unknown>;
  /** The cell that shows a stored entity name as the entity's plural label. */
  readonly TmEntityNameCell: Type<unknown>;
  /** The loaders of the layouts and cells that load in a chunk of their own. */
  readonly ɵTM_ADMIN_LAYOUTS: {
    /** Loads the schedule page's layout. */
    readonly schedule: () => Promise<Type<unknown>>;
    /** Loads the schedules' Job cell. */
    readonly jobHandlerCell: () => Promise<Type<unknown>>;
    /** Loads the outgoing email page's layout. */
    readonly outgoingEmail: () => Promise<Type<unknown>>;
    /** Loads the export page's layout. */
    readonly export: () => Promise<Type<unknown>>;
    /** Loads the import page's layout. */
    readonly import: () => Promise<Type<unknown>>;
  };
}

/**
 * A loader of one of `@tellma/core/admin`'s parts, with the strings of the
 * administration and of the details fields its parts show. Internal: these
 * declarations and their lazy parts use it.
 *
 * @param pick - Picks the part, which may load in a chunk of its own.
 * @param features - The other features whose strings the part shows.
 * @returns The lazy component.
 */
export function tmAdminPart(pick: (parts: TmAdminParts) => Type<unknown> | Promise<Type<unknown>>, ...features: readonly TmStringsFeature[]): () => Promise<Type<unknown>> {
  return () => ɵtmWithStrings(() => (import('@tellma/core/admin' as string) as Promise<TmAdminParts>).then(pick), 'admin', 'details', ...features);
}

/**
 * Where a person is in joining the tenant, as a badge's tone: the users'
 * grids and tiles, the user page's title row and the role page's members
 * list show it so.
 */
export const TM_USER_STATE_TONES: TmBadgeTones = { New: 'neutral', Invited: 'info', Joined: 'success' };

/**
 * A schema helper for an entity's `validate`: the member, a JSON text, must
 * be text that `JSON.parse` accepts, or the field shows "This isn't valid
 * JSON.". The rules load in a chunk of their own on the record's first edit,
 * so neither they nor Signal Forms reach the app's first load. Empty text
 * is no value, and a member the read already holds as parsed JSON is valid.
 *
 * @param member - The member's wire name, such as `argumentsJson`.
 * @returns The `validate` loader.
 *
 * @example
 * ```ts
 * tmEntity('acme.Webhook', { validate: tmJsonTextSchema<TmEntityType<'acme.Webhook'>>('headersJson') });
 * ```
 */
export function tmJsonTextSchema<T = TmJsonObject>(member: Extract<keyof T, string>): () => Promise<TmEntityRules<T>> {
  return () => import('./tm-json-text-rules').then(({ tmJsonTextRules }) => tmJsonTextRules<T>(member));
}

/**
 * The users' page: the launcher's first Administration entry, with Invite
 * for a person not yet joined, Issue credentials for a service account,
 * and the user's notification preferences for a person. The preferences
 * dialog's own two actions never show as buttons or menu items.
 */
export const tmUsers: TmEntityDeclaration = tmEntity('core.User', {
  section: 'administration',
  order: 10,
  icon: 'users',
  details: tmAdminPart((m) => m.TmUserDetails),
  lazy: () => import('../declarations/tm-core-entity-parts').then((parts) => parts.tmUsersPart),
});

/** The roles' page, whose layout edits a role's permissions and lists its members. */
export const tmRoles: TmEntityDeclaration = tmEntity('core.Role', {
  section: 'administration',
  order: 20,
  icon: 'shield',
  details: tmAdminPart((m) => m.TmRoleDetails, 'queryex'),
  lazy: () => import('../declarations/tm-core-entity-parts').then((parts) => parts.tmRolesPart),
});

/**
 * The schedules' page: each schedule's job as its handler's label; Run
 * now, Take over for a schedule another user's jobs run as, and
 * Deactivate, all but Run now hidden on a built-in schedule; and the
 * schedule's layout, whose arguments the JSON check guards.
 */
export const tmSchedules: TmEntityDeclaration = tmEntity('core.Schedule', {
  section: 'administration',
  order: 50,
  icon: 'calendar-clock',
  details: tmAdminPart((m) => m.ɵTM_ADMIN_LAYOUTS.schedule(), 'attention'),
  lazy: () => import('../declarations/tm-core-entity-parts').then((parts) => parts.tmSchedulesPart),
});

/**
 * The outgoing emails' page, newest first, with a filter for the emails
 * that need attention, Retry while a send may still run or failed, Cancel
 * while one waits, and the email's layout with its sandboxed body.
 */
export const tmOutgoingEmails: TmEntityDeclaration = tmEntity('core.OutgoingEmail', {
  section: 'administration',
  order: 90,
  icon: 'mail',
  details: tmAdminPart((m) => m.ɵTM_ADMIN_LAYOUTS.outgoingEmail()),
  lazy: () => import('../declarations/tm-core-entity-parts').then((parts) => parts.tmOutgoingEmailsPart),
});

/**
 * The exports' page, newest first by the stack's own default order: the
 * File column downloads the file, as every file column does, and the
 * export's page leads with Download.
 */
export const tmExports: TmEntityDeclaration = tmEntity('core.Export', {
  section: 'administration',
  order: 70,
  icon: 'file-down',
  details: tmAdminPart((m) => m.ɵTM_ADMIN_LAYOUTS.export()),
  lazy: () => import('../declarations/tm-core-entity-parts').then((parts) => parts.tmExportsPart),
});

/**
 * The imports' page, newest first by the stack's own default order, with
 * each import's job's status; the import's page follows its job while it
 * runs.
 */
export const tmImports: TmEntityDeclaration = tmEntity('core.Import', {
  section: 'administration',
  order: 80,
  icon: 'file-up',
  details: tmAdminPart((m) => m.ɵTM_ADMIN_LAYOUTS.import(), 'search'),
  lazy: () => import('../declarations/tm-core-entity-parts').then((parts) => parts.tmImportsPart),
});

/**
 * The access page at `/{t}/access`, the launcher's `access` entry, shown
 * with Read on roles, which the page's reads require.
 */
export const tmAccessPage: TmPageDeclaration = tmPage('access', {
  component: tmAdminPart((m) => m.TmAccessPage),
  titleKey: 'tm.admin.access.title',
  kind: 'access',
  section: 'administration',
  order: 25,
  icon: 'shield-check',
  securable: ['core.Role', 'Read'],
});

/** The core feature's stock entity declarations. */
export const TM_ADMIN_ENTITIES: readonly TmEntityDeclaration[] = [tmUsers, tmRoles, tmSchedules, tmOutgoingEmails, tmExports, tmImports];
