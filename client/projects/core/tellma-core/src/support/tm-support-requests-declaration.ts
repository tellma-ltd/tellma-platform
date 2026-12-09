// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Type } from '@angular/core';

import { tmEntity, type TmEntityDeclaration } from '../entity/tm-entity-declaration';

// The Support requests pages (spec 0026 §12.5): a stock search page and a
// details page on the page frameworks, declared in the implicit core
// feature. The launcher's entry shows under Administration while the
// distribution accepts support requests, for every member, since each one
// reads the requests they sent; the stack has no save, so neither page
// offers Create or Edit, and `submit`, an API call of its own that the
// support dialog makes, is listed as left out on purpose. The details
// layout is @tellma/core/support's, which the loader reaches through an
// inline import(), cast so that the package build does not follow it: the
// primary names the entry point by a string, so none of its code joins the
// primary's bundle.

/** What `@tellma/core/support` holds for this declaration. */
interface TmSupportRequestParts {
  /** The support request's details layout. */
  readonly TmSupportRequestDetails: Type<unknown>;
}

/**
 * The Support requests pages: the requests the user may read, newest first,
 * with the sender, the message, the page and the screenshot; each opens its
 * details, which summarise the diagnostic file the request stored and offer
 * it and the screenshot for download.
 */
export const tmSupportRequests: TmEntityDeclaration = tmEntity('core.SupportRequest', {
  section: 'administration',
  order: 100,
  icon: 'life-buoy',
  // Shown only while the distribution accepts support requests (spec 0027 §3.1).
  visibleWhen: ({ distribution }) => distribution.support.enabled,
  // Newest first, by the stack's own default order (spec 0026 §12.3).
  columns: ['Id', 'CreatedAt', 'CreatedBy', 'Message', 'RouteTemplate', 'Screenshot'],
  // The support dialog sends a request through submit, an API call of its own that no page offers;
  // listing it says so, as the actions' development warning asks (spec 0031 §10.4).
  actions: [{ name: 'submit' }],
  details: () => (import('@tellma/core/support' as string) as Promise<TmSupportRequestParts>).then((m) => m.TmSupportRequestDetails),
});
