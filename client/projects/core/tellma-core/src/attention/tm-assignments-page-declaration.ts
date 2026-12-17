// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject } from '@angular/core';

import { tmEntity, type TmPlanRow } from '../entity/tm-entity-declaration';
import type { TmId } from '../json/tm-json';
import { TmUrls } from '../urls/tm-urls';
import type { TmAttentionPageBodies } from './tm-attention-page-declarations';

// The Assignments page (spec 0028 §10.4), a member of the core feature now
// that the server composes the assignments' stack. It keeps a module of its
// own, apart from the other attention pages, so that its target cell's body
// stays in `/attention-pages` and the declaration is all the primary carries.
// The stack's two API actions serve the tray and the home lists, never a
// page: listing them here says they are left out on purpose.

/**
 * The Assignments page: the open work assigned to the user and by the
 * user, and every assignment the user may read; a row opens its target.
 */
export const tmAssignments = tmEntity('core.Assignment', {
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
