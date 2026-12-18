// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmEntity, type TmEntityDeclaration } from '../entity/tm-entity-declaration';

// The lazy part of the Support requests pages' declaration (spec 0026
// §12.5): the grid's columns and the actions. The entity registry loads it
// with the entity metadata, through the core feature's one module of lazy
// parts, so the first frame carries only the launcher entry and the layout.

/**
 * The Support requests pages' lazy part: the requests newest first, with
 * the sender, the message, the page and the screenshot, and `submit`, the
 * support dialog's own call, listed as left out on purpose.
 */
export const tmSupportRequestsPart: TmEntityDeclaration = tmEntity('core.SupportRequest', {
  // Newest first, by the stack's own default order (spec 0026 §12.3).
  columns: ['Id', 'CreatedAt', 'CreatedBy', 'Message', 'RouteTemplate', 'Screenshot'],
  // The support dialog sends a request through submit, an API call of its own that no page offers;
  // listing it says so, as the actions' development warning asks (spec 0031 §10.4).
  actions: [{ name: 'submit' }],
});
