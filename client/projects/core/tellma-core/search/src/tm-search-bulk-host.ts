// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Injector, Signal } from '@angular/core';
import type { TmSearchContext, TmSearchPageActionDeclaration } from '@tellma/core';

// What the search host and its selection bar say to each other (spec 0030
// §12). The bar, its Actions menu and the bulk actions' page actions load
// in a chunk of their own once the page's first read has answered, so the host
// knows them by these types alone: it hands the bar its context, the
// declaration's page actions over the selection and the way to speak.

/**
 * What the search host hands its selection bar: the page's context, whose
 * selection the bar shows and acts on, the width, the declaration's page
 * actions over the selection, and the host's injector and live region.
 * Internal.
 */
export interface ɵTmSearchBulkPage {
  /** The page's context: the entity, the selection and its change, and the refresh. */
  readonly context: TmSearchContext;
  /** Whether the page is narrower than `sm`, where the count shows in its short form. */
  readonly compact: Signal<boolean>;
  /** The declaration's page actions over the selection, in declaration order. */
  readonly actions: Signal<readonly TmSearchPageActionDeclaration[]>;
  /** The host's injector, whose injection context a declared action runs in. */
  readonly injector: Injector;
  /** The id of the results region, which takes focus as the bar leaves. */
  readonly region: string;
  /**
   * Speaks a message in the polite live region, after any pause in the keys.
   *
   * @param message - The message.
   */
  speak(message: string): void;
  /** Tells the host the bar is there, so the bar takes the toolbar's leading group's place while rows are selected. */
  ready(): void;
}
