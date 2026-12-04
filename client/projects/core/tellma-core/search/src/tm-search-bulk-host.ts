// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Injector, Signal, WritableSignal } from '@angular/core';
import type { TmSearchContext, TmSearchPageActionDeclaration } from '@tellma/core';
import type { TmMenuItem } from '@tellma/core-ui/menu';

import type { TmSearchRequest } from './tm-search-request';

// What the search host and its deferred toolbar parts say to each other
// (spec 0030 §3.1, §12, §13.2, §13.3). The selection bar with its Actions
// menu and the bulk actions' page actions, and the Export and Import
// controls with their page actions, each load in a chunk of their own, so
// the host knows them by these types alone: it hands them its context, the
// rows request, the declaration's page actions over the selection, the way
// to speak, and a slot for the items the narrowest form's More menu adds.

/**
 * What the search host hands its deferred toolbar parts, the selection bar
 * and the Export and Import controls: the page's context, whose selection
 * the bar shows and acts on, the width, whether rows are selected, the rows
 * request an export by query sends again, the declaration's page actions
 * over the selection, the host's injector and live region, and the More
 * menu's slot for the controls' items below `sm`. Internal.
 */
export interface ɵTmSearchBulkPage {
  /** The page's context: the entity, the selection and its change, and the refresh. */
  readonly context: TmSearchContext;
  /** Whether the page is narrower than `sm`, where the count shows in its short form and Export and Import join the More menu. */
  readonly compact: Signal<boolean>;
  /** Whether rows are selected and the selection bar is there, in the leading group's place. */
  readonly selecting: Signal<boolean>;
  /** The rows request of the query on screen; `null` while the query reads nothing. */
  readonly request: Signal<TmSearchRequest | null>;
  /** The declaration's page actions over the selection, in declaration order. */
  readonly actions: Signal<readonly TmSearchPageActionDeclaration[]>;
  /** The host's injector, whose injection context a declared action runs in, and whose end aborts an export. */
  readonly injector: Injector;
  /** The id of the results region, which takes focus as the bar leaves. */
  readonly region: string;
  /** The items the Export and Import controls add at the start of the More menu below `sm`; `null` until they load. */
  readonly more: WritableSignal<Signal<readonly TmMenuItem[]> | null>;
  /**
   * Speaks a message in the polite live region, after any pause in the keys.
   *
   * @param message - The message.
   */
  speak(message: string): void;
  /** Tells the host the bar is there, so the bar takes the toolbar's leading group's place while rows are selected. */
  ready(): void;
}
