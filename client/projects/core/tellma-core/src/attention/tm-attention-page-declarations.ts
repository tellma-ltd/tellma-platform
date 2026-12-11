// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject, type Type } from '@angular/core';

import { TmApi } from '../api/tm-api';
import { tmPage } from '../declarations/tm-page';
import { tmEntity, type TmPlanRow, type TmSearchPageActionDeclaration } from '../entity/tm-entity-declaration';
import type { TmEntityType } from '../entity/tm-entity-types';
import type { TmId } from '../json/tm-json';
import { TmUrls } from '../urls/tm-urls';

// The core feature's attention pages (spec 0028 §10): the Notifications and
// Jobs search pages, the notification open route and the job details page,
// declared on the search and details frameworks (the Assignments page has a
// module of its own, which the primary does not load yet). Every component
// they name lives in @tellma/core/attention-pages, which each layout member
// reaches through an inline import() (spec 0024 §2.1), cast so that the
// package build does not follow it: that entry point imports this one. The
// labels of the tabs, the page actions, the confirmations and the open
// route's title are Core's shared resources, which reach the client in the
// string packs beside the bundle, so the primary carries none of their text.

/** What `@tellma/core/attention-pages` holds for these declarations. Internal. */
export interface TmAttentionPageBodies {
  /** The notification's severity, title and detail. */
  readonly ɵTmNotificationTextCell: Type<unknown>;
  /** The assignment's target: the entity's icon, its caption and its detail. */
  readonly ɵTmAssignmentTargetCell: Type<unknown>;
  /** The job's label. */
  readonly ɵTmJobLabelCell: Type<unknown>;
  /** The job's progress, error or Review link. */
  readonly ɵTmJobProgressCell: Type<unknown>;
  /** The job details layout. */
  readonly ɵTmJobDetails: Type<unknown>;
  /** The notification open route's page. */
  readonly ɵTmNotificationOpenPage: Type<unknown>;
}

/**
 * An inbox verb as a page action: its write, with the selected rows' ids
 * when it acts on the selection and the warnings the user confirmed, then
 * the page's refresh.
 *
 * @param route - The verb's route, such as `inbox/read-all`.
 * @returns The action's run.
 */
function inboxVerb(route: string): TmSearchPageActionDeclaration['run'] {
  return async (search, ids: readonly TmId[], confirmations: readonly string[]) => {
    // Injected before the first await, while the host's injection context holds.
    await inject(TmApi).write(route, ids.length > 0 ? { ids } : {}, { confirmations });
    search.refresh();
  };
}

/**
 * The Notifications page: the user's notifications, newest first, with the
 * Unread tab, rows that open through the open route, and the inbox verbs.
 */
export const tmNotifications = tmEntity('core.Notification', {
  columns: [
    // The client-rendered text. Spec 0028 §10.2 asks that it be neither
    // sortable nor filterable, which a column's inputs cannot say yet, so its
    // header still sorts, and its filter still matches, by the raw type key.
    {
      path: 'Type',
      select: ['Severity', 'ArgumentsJson', 'ReadAt', 'TargetResource', 'TargetId'],
      display: () => (import('@tellma/core/attention-pages' as string) as Promise<TmAttentionPageBodies>).then((m) => m.ɵTmNotificationTextCell),
    },
    'ActorUser',
    'CreatedAt',
    'ReadAt',
  ],
  orderBy: 'CreatedAt:desc',
  tabs: [
    { key: 'all', labelKey: 'Core_Notification_Tab_All' },
    { key: 'unread', labelKey: 'Core_Notification_Tab_Unread', queryex: 'ReadAt is null' },
  ],
  // The open route marks the row read, then opens its target.
  rowLink: (row: TmPlanRow) => inject(TmUrls).page(`notifications/${String(row.id)}/open`),
  // Arrivals, the bell's verbs, the open route and other tabs move the inbox,
  // so a return to the page reads its rows again under the remembered ones.
  volatile: true,
  pageActions: [
    { id: 'attention.notifications.read-all', labelKey: 'Core_Notification_ReadAll', icon: 'check-check', run: inboxVerb('inbox/read-all') },
    {
      id: 'attention.notifications.clear-read',
      labelKey: 'Core_Notification_ClearRead',
      group: 'menu',
      destructive: true,
      confirm: { titleKey: 'Core_Notification_ClearRead_Title', messageKey: 'Core_Notification_ClearRead_Message' },
      run: inboxVerb('inbox/clear-read'),
    },
    { id: 'attention.notifications.read', labelKey: 'Core_Notification_MarkRead', icon: 'check', selection: true, run: inboxVerb('inbox/read') },
    {
      id: 'attention.notifications.clear',
      labelKey: 'Core_Notification_Clear',
      selection: true,
      destructive: true,
      confirm: { titleKey: 'Core_Notification_Clear_Title', messageKey: 'Core_Notification_Clear_Message' },
      run: inboxVerb('inbox/clear'),
    },
  ],
});

/**
 * The notification open route: marks the notification read and replaces
 * its URL with the notification's target.
 */
export const tmNotificationOpen = tmPage('notifications/:id/open', {
  component: () => (import('@tellma/core/attention-pages' as string) as Promise<TmAttentionPageBodies>).then((m) => m.ɵTmNotificationOpenPage),
  titleKey: 'Core_Notification_Plural',
});

/**
 * The Jobs page under Administration, with the user's own jobs as a tab,
 * Stop that always confirms, Resume for a held job only, and the job
 * details layout, whose own button confirms a job's warnings.
 */
export const tmJobs = tmEntity('core.Job', {
  section: 'administration',
  order: 60,
  icon: 'loader',
  columns: [
    {
      path: 'HandlerKey',
      select: ['LabelKey', 'LabelArgumentsJson'],
      display: () => (import('@tellma/core/attention-pages' as string) as Promise<TmAttentionPageBodies>).then((m) => m.ɵTmJobLabelCell),
    },
    'Status',
    {
      path: 'ProgressPercent',
      // The handler key too, which Review's owner lookup needs when the label column is hidden.
      select: ['Status', 'ProgressKey', 'ProgressArgumentsJson', 'ErrorCode', 'ErrorArgumentsJson', 'HandlerKey'],
      display: () => (import('@tellma/core/attention-pages' as string) as Promise<TmAttentionPageBodies>).then((m) => m.ɵTmJobProgressCell),
    },
    'RequestedBy',
    'CreatedAt',
    'CompletedAt',
  ],
  tabs: [
    { key: 'all', labelKey: 'Core_Job_Tab_All' },
    { key: 'mine', labelKey: 'Core_Job_Tab_Mine', queryex: 'RequestedById = me()' },
  ],
  actions: [
    // Stop is destructive: it always confirms, through the page actions' dispatcher.
    { name: 'cancel', confirm: { titleKey: 'Core_Job_Stop_Title', messageKey: 'Core_Job_Stop_Message' } },
    { name: 'resume', visible: (job: TmEntityType<'core.Job'>) => job['status'] === 'Held' },
    // The details layout's own Confirm, which sends the warnings' keys.
    { name: 'confirm', visible: () => false },
  ],
  details: () => (import('@tellma/core/attention-pages' as string) as Promise<TmAttentionPageBodies>).then((m) => m.ɵTmJobDetails),
  // Workers, other users and other tabs move jobs on, so a return to the list
  // or to a job's page reads it again: the follow rule then starts from the
  // server's status, not a remembered one.
  volatile: true,
});
