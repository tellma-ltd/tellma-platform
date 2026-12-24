// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Type } from '@angular/core';

import { tmEntity, type TmEntityDeclaration } from '../entity/tm-entity-declaration';
import { ɵtmWithStrings } from '../l10n/tm-with-strings';

// The Support requests pages (spec 0026 §12.5): a stock search page and a
// details page on the page frameworks, declared in the implicit core
// feature. The launcher's entry shows under Administration while the
// distribution accepts support requests, for every member, since each one
// reads the requests they sent; the stack has no save, so neither page
// offers Create or Edit, and `submit`, an API call of its own that the
// support dialog makes, is listed as left out on purpose. The grid's
// columns and the actions are the declaration's lazy part, in
// tm-support-requests-part.ts, which loads with the entity metadata. The
// details layout is @tellma/core/support's, which the loader reaches through an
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
  details: () =>
    ɵtmWithStrings(
      () => (import('@tellma/core/support' as string) as Promise<TmSupportRequestParts>).then((m) => m.TmSupportRequestDetails),
      'support',
      'details',
    ),
  // The grid's columns and the actions, which load with the entity metadata.
  lazy: () => import('../declarations/tm-core-entity-parts').then((parts) => parts.tmSupportRequestsPart),
});
