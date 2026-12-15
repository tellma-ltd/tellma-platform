// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Signal } from '@angular/core';
import type { TmColumnInput, TmColumnPlan } from '@tellma/core';

import type { TmSearchSetting } from './tm-search-model';

// What the search host and its column editor say to each other (spec 0030
// §11). The editor loads in a chunk of its own on the first click of the
// Columns button, so the host knows it by these types alone: it hands the
// editor the shown columns and takes back each change, which applies at
// once.

/**
 * What the search host hands its column editor: the page's setting, the
 * shown columns and their plan, and the one way the editor changes them.
 * Internal.
 */
export interface ɵTmSearchColumnsPage {
  /** The page's setting: its entity, declaration and mode. */
  readonly setting: Signal<TmSearchSetting>;
  /** The shown columns, in their order. */
  readonly columns: Signal<readonly TmColumnInput<string>[]>;
  /** The shown columns' plan, whose labels the editor shows. */
  readonly plan: Signal<readonly TmColumnPlan[]>;
  /** Whether the editor opens as an end drawer: below `sm`. */
  readonly drawer: Signal<boolean>;
  /** Whether the page opened with more columns named than it shows, the rest left out, until the columns change. */
  readonly capped: Signal<boolean>;
  /**
   * Shows other columns, at once: the URL replaced and, in page mode, the
   * preference written. Columns equal to what shows still end a stored
   * preference when they are the code default, as Reset to default does.
   *
   * @param columns - The columns, in their order.
   */
  setColumns(columns: readonly TmColumnInput<string>[]): void;
  /** Undoes the user's column resizes: each column takes its default width again. */
  resetWidths(): void;
}

/** The column editor as the host drives it. Internal. */
export interface ɵTmSearchColumnEditorApi {
  /** Whether the editor is open. */
  readonly open: Signal<boolean>;
  /**
   * Opens the editor at the Columns button, or closes it when it is open.
   *
   * @param anchor - The Columns button, which takes focus back as the editor closes.
   */
  toggle(anchor: HTMLElement): void;
}
