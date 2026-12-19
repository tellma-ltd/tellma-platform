// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject } from '@angular/core';

import { TmApi } from '../api/tm-api';
import { tmEntity, type TmEntityDeclaration, type TmPlanRow, type TmSearchPageActionDeclaration } from '../entity/tm-entity-declaration';
import type { TmEntityType } from '../entity/tm-entity-types';
import type { TmId } from '../json/tm-json';
import { TmUrls } from '../urls/tm-urls';
import type { TmAttentionPageBodies } from './tm-attention-page-declarations';

// The lazy parts of the attention pages' declarations (spec 0028 §10): the
// Notifications, Jobs and Assignments search pages' columns, orders, tabs,
// row links and page actions, and the jobs' and assignments' actions. The
// entity registry loads them with the entity metadata, through the core
// feature's one module of lazy parts, so the first frame carries none of
// them. The cells they name live in @tellma/core/attention-pages, which
// each one reaches through an inline import(), cast so that the package
// build does not follow it: that entry point imports this one. The labels
// of the tabs, the page actions and the confirmations are Core's shared
// resources, which reach the client in the string packs beside the bundle.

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
 * The Notifications page's lazy part: the notifications newest first, the
 * Unread tab, rows that open through the open route, and the inbox verbs.
 */
export const tmNotificationsPart: TmEntityDeclaration = tmEntity('core.Notification', {
  columns: [
    // The client-rendered text, neither sortable nor filterable (spec 0028
    // §10.2): its raw type key would sort and match in an order and on words
    // the user never sees.
    {
      path: 'Type',
      select: ['Severity', 'ArgumentsJson', 'ReadAt', 'TargetResource', 'TargetId'],
      display: () => (import('@tellma/core/attention-pages' as string) as Promise<TmAttentionPageBodies>).then((m) => m.ɵTmNotificationTextCell),
      queryable: false,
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
 * The Jobs page's lazy part: the job's label and progress cells, the
 * user's own jobs as a tab, Stop that always confirms, and Resume for a
 * held job only.
 */
export const tmJobsPart: TmEntityDeclaration = tmEntity('core.Job', {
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
  // Workers, other users and other tabs move jobs on, so a return to the list
  // or to a job's page reads it again: the follow rule then starts from the
  // server's status, not a remembered one.
  volatile: true,
});

/**
 * The Assignments page's lazy part: the target cell, the open work
 * assigned to the user and by the user, every assignment the user may
 * read, and rows that open their targets. The stack's two API actions
 * serve the tray and the home lists, never a page: listing them here says
 * they are left out on purpose.
 */
export const tmAssignmentsPart: TmEntityDeclaration = tmEntity('core.Assignment', {
  columns: [
    {
      path: 'Resource',
      select: ['TargetId', 'CaptionJson'],
      display: () => (import('@tellma/core/attention-pages' as string) as Promise<TmAttentionPageBodies>).then((m) => m.ɵTmAssignmentTargetCell),
    },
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
  // The tray's and the home lists' reads and marks, which no page offers.
  actions: [{ name: 'summary' }, { name: 'seen' }],
});
