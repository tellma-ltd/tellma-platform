// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmEntity } from '../entity/tm-entity-declaration';

// The Assignments page (spec 0028 §10.4), a member of the core feature now
// that the server composes the assignments' stack. The page has no launcher
// entry and no details layout, so the primary carries only its name: its
// columns, tabs, row link and actions are its lazy part, in
// tm-attention-entity-parts.ts, which loads with the entity metadata, and
// its target cell's body stays in `/attention-pages`.

/**
 * The Assignments page: the open work assigned to the user and by the
 * user, and every assignment the user may read; a row opens its target.
 */
export const tmAssignments = tmEntity('core.Assignment', {
  lazy: () => import('../declarations/tm-core-entity-parts').then((parts) => parts.tmAssignmentsPart),
});
