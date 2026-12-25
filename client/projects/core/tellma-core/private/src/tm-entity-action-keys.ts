// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { untracked } from '@angular/core';
import type { TmEntityActionDescriptor, TmLocalization } from '@tellma/core';

// The keys an entity's own actions register as page actions under, shared by
// the details page's actions and the search page's selection bar. They live
// here rather than in `/entity`, which both routes import statically, so they
// load with those pages' own chunks and never with `/entity`.

/**
 * The page action id of an entity's own action: the schema, the entity's
 * name in kebab case, then the action's name with each `/` as a `.`, such
 * as `acme.sales-invoice.close`. Internal: the details and search pages
 * register the actions under it.
 *
 * @param entity - The entity's name, such as `acme.SalesInvoice`.
 * @param action - The action's name, such as `close`.
 * @returns The id.
 */
export function ɵtmEntityActionId(entity: string, action: string): string {
  const dot = entity.indexOf('.');
  const kebab = entity
    .slice(dot + 1)
    // An acronym's run ends before the next word's capital: HTMLTemplate is html-template.
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase();
  return `${entity.slice(0, dot).toLowerCase()}.${kebab}.${action.replaceAll('/', '.')}`;
}

/**
 * The key an entity action's page action registers its label under: the
 * metadata's own when a language holds it; otherwise a key of the entity
 * actions' own, holding the metadata's fallback as its English, so every
 * view of the action and the dispatcher's question read the label rather
 * than the bare key. Internal: the details and search pages register the
 * actions with it.
 *
 * @param l10n - The localization service.
 * @param entity - The entity's name.
 * @param action - The action.
 * @returns The key.
 */
export function ɵtmEntityActionLabelKey(l10n: TmLocalization, entity: string, action: TmEntityActionDescriptor): string {
  if (l10n.ɵhas(action.labelKey)) {
    return action.labelKey;
  }
  // A key of the entity actions' own, unique per entity and action, holding the metadata's fallback.
  const scope = `entityActionLabel_${`${entity}_${action.name}`.replace(/[^A-Za-z0-9]/g, '_')}`;
  l10n.ɵregisterStrings(scope, { label: untracked(action.label) });
  return `tm.${scope}.label`;
}
