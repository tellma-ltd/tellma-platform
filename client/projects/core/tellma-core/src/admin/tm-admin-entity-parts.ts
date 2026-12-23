// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmEntity, type TmEntityDeclaration } from '../entity/tm-entity-declaration';
import type { TmEntityType } from '../entity/tm-entity-types';
import { type TmAdminParts, tmJsonTextSchema, TM_USER_STATE_TONES } from './tm-admin-entities';

// The lazy parts of the core feature's stock entity declarations (spec 0032
// §3): their search defaults, their badges and tiles, their filters, their
// promoted actions with each one's visibility over the record's facts, and
// the schedules' JSON check. The entity registry loads them with the entity
// metadata, through the core feature's one module of lazy parts, so the
// first frame carries none of them; the declarations themselves, with their
// launcher places and layouts, are in tm-admin-entities.ts.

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

/**
 * Whether a schedule is one an administrator created, not a built-in.
 *
 * @param schedule - The schedule.
 * @returns Whether its id is past the reserved band.
 */
function isOwnSchedule(schedule: unknown): boolean {
  return (facts<TmScheduleFacts>(schedule).id ?? 0) > LAST_BUILT_IN_SCHEDULE;
}

/**
 * The users' lazy part: the grid's columns and order, the tiles, the state
 * as a badge, the picker's email line, and Invite, Issue credentials and Preferences, each shown to
 * the users it applies to.
 */
export const tmUsersPart: TmEntityDeclaration = tmEntity('core.User', {
  // No picture: a grid shows none by default; the tiles show it.
  columns: ['Name', 'Email', 'Kind', 'State', 'IsActive'],
  orderBy: 'Name',
  // The tile view (spec 0030 §2.3).
  tile: { image: 'Image', title: 'Name', subtitle: 'Email', topEnd: 'Kind', badge: 'State' },
  // The state shows as a badge in every grid and tile.
  badges: { State: TM_USER_STATE_TONES },
  // A picker row's second line is the email, which tells people of the same name apart.
  picker: { description: ['Email'] },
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
});

/** The roles' lazy part: the grid's columns and order, and the users its members list shows. */
export const tmRolesPart: TmEntityDeclaration = tmEntity('core.Role', {
  columns: ['Name', 'Code', 'IsPublic', 'IsActive'],
  orderBy: 'Name',
  // The members list shows each member's name, state and Active: a user's write makes a remembered role read again.
  embeds: ['core.User'],
  // The permissions grid's Review and confirm runs it on one filter; it is no command of its own.
  actions: [{ name: 'confirm-filters', visible: () => false, bulk: false }],
});

/**
 * The schedules' lazy part: the job as its handler's label, the JSON check
 * of the arguments, and Run now, Take over and Deactivate, the last two
 * hidden on a built-in schedule.
 */
export const tmSchedulesPart: TmEntityDeclaration = tmEntity('core.Schedule', {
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
 * The outgoing emails' lazy part: the grid's columns, the filter for the
 * emails that need attention, and Retry and Cancel, each while it applies.
 */
export const tmOutgoingEmailsPart: TmEntityDeclaration = tmEntity('core.OutgoingEmail', {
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
  // The outbox moves an email's state and its provider's delivery status
  // on, so a return to the list or to an email's page reads it again.
  volatile: true,
});

/** The column of an export's or an import's entity, shown as the entity's plural label; its text filter matches the stored name. */
const resource = {
  path: 'Resource',
  display: () => (import('@tellma/core/admin' as string) as Promise<TmAdminParts>).then((m) => m.TmEntityNameCell),
} as const;

/** The exports' lazy part: the grid's columns and where an export's rows come from while there are none. */
export const tmExportsPart: TmEntityDeclaration = tmEntity('core.Export', {
  columns: ['CreatedAt', resource, 'Kind', 'File', 'RowCount', 'ExpiresAt', 'CreatedBy'],
  emptyKey: 'Core_Export_Empty',
  // An export job adds its row when it finishes, and the file retention
  // deletes expired ones, so a return to the list or to an export's page
  // reads it again.
  volatile: true,
});

/** The imports' lazy part: the grid's columns, with each import's job's status, and where its rows come from while there are none. */
export const tmImportsPart: TmEntityDeclaration = tmEntity('core.Import', {
  columns: ['CreatedAt', resource, 'Mode', 'Job.Status', 'RowCount', 'ErrorCount', 'CreatedBy'],
  emptyKey: 'Core_Import_Empty',
  // An import's job moves it on, so a return to the list or to an import's
  // page reads it again: the job's follow rule then starts from the server's
  // status, not a remembered one.
  volatile: true,
});
