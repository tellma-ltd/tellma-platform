// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TmLocalization } from '@tellma/core';

// The English strings of the stock admin pages that ship with
// @tellma/core/admin, registered when its first component is created: the
// locale fields' names and their default option, under `tm.admin.locale`
// (spec 0032 §4.2); the user page's badge, hints, tabs and Sign-in tab,
// under `tm.admin.users` (§4.1, §4.5); the memberships' Period column and
// its window editor, under `tm.admin.memberships` (§4.1); the invite and
// credentials dialogs, under `tm.admin.invite` and `tm.admin.credentials`
// (§4.3, §4.4); and the numbering systems' names, under `tm.digits`. The
// dialogs' chunks register them too, since a dialog may open from a search
// page before any of the entry point's components exists. The launcher's
// and the page titles' strings under `tm.admin` are the primary's, since
// the first frame reads them. A language's table that holds a key wins over
// them.

/** The stock admin pages' English strings, under `tm.admin`. */
export const TM_ADMIN_STRINGS_EN = {
  /** The locale fields. */
  locale: {
    // A standalone field's label.
    language: 'Language',
    calendar: 'Calendar',
    timeZone: 'Time zone',
    region: 'Region',
    digits: 'Digits',
    // The first option of a nullable field, naming the value it falls back to, or not when it is unknown.
    tenantDefault: 'Tenant default ({value})',
    tenantDefaultUnknown: 'Tenant default',
  },
  /** The user page. */
  users: {
    // The title row's badge of a person, by their invitation state.
    stateNew: 'Not invited',
    stateInvited: 'Invited',
    stateJoined: 'Joined',
    emailHint: "Sign-in email. It can't change after the invitation is sent.",
    roleHint: "Public roles apply to everyone and don't need members.",
    // The signature image's text alternative.
    signature: 'Signature',
    // The tabs beside Roles, whose label is the collection's.
    signIn: 'Sign-in',
    access: 'Access',
    // The Sign-in tab; `{relative}` is how long ago, such as "2 min ago".
    notInvited: 'Not invited yet.',
    invited: 'Invited {relative}',
    joined: 'Joined {relative}',
    lastActive: 'Last active {relative}',
    neverActive: 'Never active',
    clientId: 'Client id',
    noCredentials: 'No credentials yet.',
    deactivation: 'Deactivating this account deletes its credentials. Issue new ones after activating it.',
    // Check delivery and the line its answer shows.
    checkDelivery: 'Check delivery',
    deliveryPending: 'Waiting to send',
    deliverySent: 'Sent',
    deliveryUntracked: "Delivery isn't tracked",
    deliveryDelivered: 'Delivered {relative}',
    deliveryFailed: '{state}: {reason}',
    deliveryNotFound: 'Sent by another application',
    deliveryError: "Couldn't check delivery",
    deliveryRetry: 'Retry',
    deliveryStates: {
      Bounced: 'Bounced',
      Rejected: 'Rejected',
      Complained: 'Complained',
      Abandoned: 'Abandoned',
    },
  },
  /** The memberships' Period column and its window editor. */
  memberships: {
    period: 'Period',
    permanent: 'Permanent',
    scheduled: 'Scheduled · {start}–{end} ({zone})',
    scheduledFrom: 'Scheduled from {start} ({zone})',
    activeUntil: 'Active until {end}',
    activeSince: 'Active since {start}',
    expired: 'Expired',
    // The window editor.
    timeLimited: 'Time-limited',
    starts: 'Starts',
    now: 'Now',
    at: 'Date and time',
    startDate: 'Start date',
    startTime: 'Start time',
    ends: 'Ends',
    endDate: 'End date',
    endTime: 'End time',
    hour1: '1 hour',
    hours4: '4 hours',
    hours8: '8 hours',
    day1: '1 day',
    week1: '1 week',
    custom: 'Custom',
  },
  /** The invite dialog. */
  invite: {
    one: 'Invite {name}?',
    many: 'Invite {n} users?',
    normal: 'Each person gets an email from the identity server to set up their sign-in, and a welcome email with a link to {tenant}.',
    sandbox: 'This is a sandbox. Only people who already have an account are added, and no one gets an invitation email.',
    sensitive: "You'll be asked to confirm it's you.",
    results: 'Results',
    invited: 'Invitation sent',
    reinvited: 'Invitation sent again',
    active: 'Added: already had an account',
    notAttempted: "{n} weren't attempted because the identity server stopped responding.",
    retry: 'Try again for these',
    close: 'Close',
  },
  /** The credentials dialog. */
  credentials: {
    confirm: 'Issue credentials for {name}?',
    rotation: 'The current secret stops working at once. Update every system that uses it.',
    title: 'Credentials for {name}',
    clientId: 'Client id',
    clientSecret: 'Client secret',
    copyBoth: 'Copy both',
    both: 'Client id: {clientId}\nClient secret: {clientSecret}',
    warning: 'This secret is shown only once. Copy it now and store it somewhere safe.',
    done: 'Done',
    closeUncopied: 'Close without copying the secret?',
    close: 'Close',
    keepOpen: 'Keep open',
  },
} as const;

/** The numbering systems' names, under `tm.digits`, by their Unicode name. */
export const TM_DIGITS_STRINGS_EN = {
  latn: 'Latin',
  arab: 'Arabic-Indic',
  arabext: 'Extended Arabic-Indic',
  deva: 'Devanagari',
} as const;

/**
 * Registers the stock admin pages' strings, once per app; a later call does nothing.
 *
 * @param l10n - The app's localization.
 */
export function tmRegisterAdminStrings(l10n: TmLocalization): void {
  l10n.ɵregisterStrings('admin', TM_ADMIN_STRINGS_EN);
  l10n.ɵregisterStrings('digits', TM_DIGITS_STRINGS_EN);
}
