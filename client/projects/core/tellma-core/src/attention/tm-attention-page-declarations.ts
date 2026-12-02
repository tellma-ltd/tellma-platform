// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject, type Type } from '@angular/core';

import { TmApi } from '../api/tm-api';
import type { TmLazyComponent } from '../declarations/tm-declaration-types';
import { tmPage } from '../declarations/tm-page';
import { tmEntity, type TmPlanRow, type TmSearchPageActionDeclaration } from '../entity/tm-entity-declaration';
import type { TmEntityType } from '../entity/tm-entity-types';
import type { TmId } from '../json/tm-json';
import { TmUrls } from '../urls/tm-urls';

// The core feature's attention pages (spec 0028 §10): the Notifications,
// Assignments and Jobs search pages, the notification open route and the
// job details page, declared on the search and details frameworks. Every
// component they name lives in @tellma/core/attention-pages, which the
// declarations reach through import(), cast so that the package build does
// not follow it: that entry point imports this one. The labels of the tabs,
// the page actions and the confirmations are Core's shared resources, which
// reach the client in the string packs beside the bundle, so the primary
// carries none of their text.

/** What `@tellma/core/attention-pages` holds for these declarations. Internal. */
interface TmAttentionPageBodies {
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
 * Loads one of the attention pages' components.
 *
 * @param name - The component's export.
 * @returns The loader.
 */
function body(name: keyof TmAttentionPageBodies): TmLazyComponent {
  return () => (import('@tellma/core/attention-pages' as string) as Promise<TmAttentionPageBodies>).then((m) => m[name]);
}

/**
 * An inbox verb as a page action: its write, with the selected rows' ids
 * when it acts on the selection, then the page's refresh.
 *
 * @param route - The verb's route, such as `inbox/read-all`.
 * @returns The action's run.
 */
function inboxVerb(route: string): TmSearchPageActionDeclaration['run'] {
  return async (search, ids: readonly TmId[]) => {
    // Injected before the first await, while the host's injection context holds.
    await inject(TmApi).write(route, ids.length > 0 ? { ids } : {});
    search.refresh();
  };
}

/**
 * The Notifications page: the user's notifications, newest first, with the
 * Unread tab, rows that open through the open route, and the inbox verbs.
 */
export const tmNotifications = tmEntity('core.Notification', {
  columns: [
    // The client-rendered text: neither sortable nor filterable.
    {
      path: 'Type',
      select: ['Severity', 'ArgumentsJson', 'ReadAt', 'TargetResource', 'TargetId'],
      display: body('ɵTmNotificationTextCell'),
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
  component: body('ɵTmNotificationOpenPage'),
  titleKey: 'Core_Notification_Plural',
});

/**
 * The Assignments page: the open work assigned to the user and by the
 * user, and every assignment the user may read; a row opens its target.
 * Not yet in the core feature: it joins once the server composes the
 * assignments' entity, which the merge and the build's configuration
 * check would otherwise refuse as unknown.
 */
export const tmAssignments = tmEntity('core.Assignment', {
  columns: [
    { path: 'Resource', select: ['TargetId', 'CaptionJson'], display: body('ɵTmAssignmentTargetCell') },
    'Comment',
    'Assignee',
    'AssignedBy',
    'AssignedAt',
    'State',
    'ClosedAt',
  ],
  tabs: [
    { key: 'to-me', labelKey: 'Core_Assignment_Tab_ToMe', queryex: "AssigneeId = me() and State = 'Open'" },
    { key: 'by-me', labelKey: 'Core_Assignment_Tab_ByMe', queryex: "AssignedById = me() and AssigneeId != me() and State = 'Open'" },
    { key: 'all', labelKey: 'Core_Assignment_Tab_All' },
  ],
  rowLink: (row: TmPlanRow) => inject(TmUrls).target(String(row.get('Resource')), row.get('TargetId') as TmId),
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
    { path: 'HandlerKey', select: ['LabelKey', 'LabelArgumentsJson'], display: body('ɵTmJobLabelCell') },
    'Status',
    {
      path: 'ProgressPercent',
      // The handler key too, which Review's owner lookup needs when the label column is hidden.
      select: ['Status', 'ProgressKey', 'ProgressArgumentsJson', 'ErrorCode', 'ErrorArgumentsJson', 'HandlerKey'],
      display: body('ɵTmJobProgressCell'),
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
  details: body('ɵTmJobDetails'),
});
