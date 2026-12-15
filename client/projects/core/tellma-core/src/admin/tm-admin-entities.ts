// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Type } from '@angular/core';

import type { TmJsonObject } from '../json/tm-json';
import { tmPage, type TmPageDeclaration } from '../declarations/tm-page';
import { tmEntity, type TmBadgeTones, type TmEntityDeclaration, type TmEntityRules } from '../entity/tm-entity-declaration';
import type { TmEntityType } from '../entity/tm-entity-types';

// The core feature's stock entity declarations and the access page (spec
// 0032 §3): each one's launcher place in Administration (spec 0027 §3.2's
// orders), its search defaults and its promoted actions. They are data in
// the eager primary; everything they render loads lazily. The layouts, the
// dialogs, the custom cells and the access page's body ship in
// @tellma/core/admin (spec 0032 §4 to §11): the users' layout and their
// Invite, Issue credentials and Preferences dialogs, the roles' layout, the
// access page, the schedules' layout and Job cell, the outgoing emails'
// layout, and the exports' and imports' layouts and Resource cell. An
// action without a dialog of its own opens the generated dialog its
// metadata describes, and a column without a cell of its own renders its
// value's own cell.

/** The parts of @tellma/core/admin the declarations load, by their exported names; the primary names the entry point by a string, so its code stays out of the primary's bundle. */
interface TmAdminParts {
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

/** The members of a user the actions' visibility reads, as the wire names them. */
interface TmUserFacts {
  /** Who the user is: a person, the system, or a service account. */
  readonly kind?: string;
  /** Where the user is in joining the tenant. */
  readonly state?: string;
  /** Whether the user is active. */
  readonly isActive?: boolean;
}

/** The members of a schedule the actions' visibility reads. */
interface TmScheduleFacts {
  /** The schedule's id; a built-in schedule's is in the reserved band, 999 or less. */
  readonly id?: number;
  /** The user the schedule's jobs run as. */
  readonly runAsUserId?: number | null;
}

/** The members of an outgoing email the actions' visibility reads. */
interface TmOutgoingEmailFacts {
  /** Where the email is in its delivery. */
  readonly state?: string;
}

/**
 * Reads a record through the members a predicate needs. The record's type
 * is the emitted entity type when the distribution's declarations are
 * present, and a plain JSON object otherwise, so the read goes through
 * `unknown` either way.
 *
 * @param record - The record.
 * @returns The record, typed by the members read.
 */
function facts<F>(record: unknown): F {
  return record as F;
}

/** The highest id of the reserved band of built-in schedules. */
const LAST_BUILT_IN_SCHEDULE = 999;

/** Whether a schedule is one an administrator created, not a built-in. */
function isOwnSchedule(schedule: unknown): boolean {
  return (facts<TmScheduleFacts>(schedule).id ?? 0) > LAST_BUILT_IN_SCHEDULE;
}

/**
 * Where a person is in joining the tenant, as a badge's tone: the users'
 * grids and tiles, the user page's title row and the role page's members
 * list show it so.
 */
export const TM_USER_STATE_TONES: TmBadgeTones = { New: 'neutral', Invited: 'info', Joined: 'success' };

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
  // No picture: a grid shows none by default; the tiles show it.
  columns: ['Name', 'Email', 'Kind', 'State', 'IsActive'],
  orderBy: 'Name',
  // The tile view (spec 0030 §2.3).
  tile: { image: 'Image', title: 'Name', subtitle: 'Email', topEnd: 'Kind', badge: 'State' },
  // The state shows as a badge in every grid and tile.
  badges: { State: TM_USER_STATE_TONES },
  actions: [
    {
      name: 'invite',
      icon: 'send',
      button: true,
      visible: (user) => {
        const { kind, state, isActive } = facts<TmUserFacts>(user);
        return kind === 'Individual' && state !== 'Joined' && isActive === true;
      },
      dialog: () => (import('@tellma/core/admin' as string) as Promise<TmAdminParts>).then((m) => m.ɵTM_ADMIN_DIALOGS.invite()),
    },
    {
      name: 'issue-credentials',
      icon: 'key-round',
      button: true,
      visible: (user) => {
        const { kind, isActive } = facts<TmUserFacts>(user);
        return kind === 'Service' && isActive === true;
      },
      dialog: () => (import('@tellma/core/admin' as string) as Promise<TmAdminParts>).then((m) => m.ɵTM_ADMIN_DIALOGS.credentials()),
    },
    // "Preferences" (spec 0032 §4.8).
    {
      name: 'notification-preferences/save',
      icon: 'sliders-horizontal',
      button: true,
      visible: (user) => facts<TmUserFacts>(user).kind === 'Individual',
      dialog: () => (import('@tellma/core/admin' as string) as Promise<TmAdminParts>).then((m) => m.ɵTM_ADMIN_DIALOGS.preferences()),
    },
    // The preferences dialog runs these two itself; neither is a command of its own.
    { name: 'preferences/set', visible: () => false },
    { name: 'preferences/delete', visible: () => false },
  ],
  details: () => (import('@tellma/core/admin' as string) as Promise<TmAdminParts>).then((m) => m.TmUserDetails),
});

/** The roles' page, whose layout edits a role's permissions and lists its members. */
export const tmRoles: TmEntityDeclaration = tmEntity('core.Role', {
  section: 'administration',
  order: 20,
  icon: 'shield',
  columns: ['Name', 'Code', 'IsPublic', 'IsActive'],
  orderBy: 'Name',
  // The members list shows each member's name, state and Active: a user's write makes a remembered role read again.
  embeds: ['core.User'],
  details: () => (import('@tellma/core/admin' as string) as Promise<TmAdminParts>).then((m) => m.TmRoleDetails),
});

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
 * The schedules' page: each schedule's job as its handler's label; Run
 * now, Take over for a schedule another user's jobs run as, and
 * Deactivate, all but Run now hidden on a built-in schedule; and the
 * schedule's layout, whose arguments the JSON check guards.
 */
export const tmSchedules: TmEntityDeclaration = tmEntity('core.Schedule', {
  section: 'administration',
  order: 50,
  icon: 'calendar-clock',
  columns: [
    'Name',
    // The job, as its handler's label.
    { path: 'HandlerKey', display: () => (import('@tellma/core/admin' as string) as Promise<TmAdminParts>).then((m) => m.ɵTM_ADMIN_LAYOUTS.jobHandlerCell()) },
    'CronExpression',
    'RunAsUser',
    'PausedReason',
    'IsActive',
  ],
  orderBy: 'Name',
  details: () => (import('@tellma/core/admin' as string) as Promise<TmAdminParts>).then((m) => m.ɵTM_ADMIN_LAYOUTS.schedule()),
  // Spec 0032 §9: the arguments are JSON text.
  validate: tmJsonTextSchema<TmEntityType<'core.Schedule'>>('argumentsJson'),
  actions: [
    { name: 'run-now', icon: 'play', button: true },
    {
      name: 'take-over',
      icon: 'user-check',
      visible: (schedule, context) => isOwnSchedule(schedule) && facts<TmScheduleFacts>(schedule).runAsUserId !== context.userId,
    },
    // The built-in action (spec 0015 §2.2).
    { name: 'deactivate', visible: (schedule) => isOwnSchedule(schedule) },
  ],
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
  // Newest first, by the stack's own default order.
  columns: ['CreatedAt', 'To', 'Subject', 'State', 'DeliveryStatus', 'AttemptCount'],
  // The emails that need attention (spec 0032 §10.1).
  filters: [
    {
      key: 'attention',
      labelKey: 'tm.admin.emails.attention',
      queryex: "State in ('Failed', 'Rejected') or DeliveryStatus in ('Dropped', 'Failed', 'Bounced', 'SpamReported')",
    },
  ],
  actions: [
    {
      name: 'retry',
      icon: 'rotate-cw',
      button: true,
      // A live job refuses with Email.NotRetryable (spec 0022 §7.1).
      visible: (email) => {
        const { state } = facts<TmOutgoingEmailFacts>(email);
        return state === 'Pending' || state === 'Sending' || state === 'Failed';
      },
    },
    { name: 'cancel', visible: (email) => facts<TmOutgoingEmailFacts>(email).state === 'Pending' },
  ],
  details: () => (import('@tellma/core/admin' as string) as Promise<TmAdminParts>).then((m) => m.ɵTM_ADMIN_LAYOUTS.outgoingEmail()),
  // The outbox moves an email's state and its provider's delivery status
  // on, so a return to the list or to an email's page reads it again.
  volatile: true,
});

/** The column of an export's or an import's entity, shown as the entity's plural label; its text filter matches the stored name. */
const resource = {
  path: 'Resource',
  display: () => (import('@tellma/core/admin' as string) as Promise<TmAdminParts>).then((m) => m.TmEntityNameCell),
} as const;

/**
 * The exports' page, newest first by the stack's own default order: the
 * File column downloads the file, as every file column does, and the
 * export's page leads with Download.
 */
export const tmExports: TmEntityDeclaration = tmEntity('core.Export', {
  section: 'administration',
  order: 70,
  icon: 'file-down',
  columns: ['CreatedAt', resource, 'Kind', 'File', 'RowCount', 'ExpiresAt', 'CreatedBy'],
  emptyKey: 'Core_Export_Empty',
  details: () => (import('@tellma/core/admin' as string) as Promise<TmAdminParts>).then((m) => m.ɵTM_ADMIN_LAYOUTS.export()),
  // An export job adds its row when it finishes, and the file retention
  // deletes expired ones, so a return to the list or to an export's page
  // reads it again.
  volatile: true,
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
  columns: ['CreatedAt', resource, 'Mode', 'Job.Status', 'RowCount', 'ErrorCount', 'CreatedBy'],
  emptyKey: 'Core_Import_Empty',
  details: () => (import('@tellma/core/admin' as string) as Promise<TmAdminParts>).then((m) => m.ɵTM_ADMIN_LAYOUTS.import()),
  // An import's job moves it on, so a return to the list or to an import's
  // page reads it again: the job's follow rule then starts from the server's
  // status, not a remembered one.
  volatile: true,
});

/**
 * The access page at `/{t}/access`, the launcher's `access` entry, shown
 * with Read on roles, which the page's reads require.
 */
export const tmAccessPage: TmPageDeclaration = tmPage('access', {
  component: () => (import('@tellma/core/admin' as string) as Promise<TmAdminParts>).then((m) => m.TmAccessPage),
  titleKey: 'tm.admin.access.title',
  kind: 'access',
  section: 'administration',
  order: 25,
  icon: 'shield-check',
  securable: ['core.Role', 'Read'],
});

/** The core feature's stock entity declarations. */
export const TM_ADMIN_ENTITIES: readonly TmEntityDeclaration[] = [tmUsers, tmRoles, tmSchedules, tmOutgoingEmails, tmExports, tmImports];
