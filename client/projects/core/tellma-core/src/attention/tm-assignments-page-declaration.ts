// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject } from '@angular/core';

import { tmEntity, type TmPlanRow } from '../entity/tm-entity-declaration';
import type { TmId } from '../json/tm-json';
import { TmUrls } from '../urls/tm-urls';
import type { TmAttentionPageBodies } from './tm-attention-page-declarations';

// The Assignments page (spec 0028 §10.4), declared apart from the other
// attention pages so that nothing the primary loads imports it: a declaration
// registers itself when its module runs, so the bundler keeps one that sits
// in a loaded module even when nothing reads it. It joins the core feature
// once the server composes the assignments' entity, which the merge and the
// build's configuration check would otherwise refuse as unknown; until then
// only its spec imports it, which also keeps its tab labels, Core's shared
// resources, spelled in client source.

/**
 * The Assignments page: the open work assigned to the user and by the
 * user, and every assignment the user may read; a row opens its target.
 * Not yet in the core feature.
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
});
