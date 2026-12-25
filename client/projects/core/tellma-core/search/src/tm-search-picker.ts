// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { InjectionToken, type Signal } from '@angular/core';
import type { TmId, TmPageContext, TmSearchContext } from '@tellma/core';

import type { TmSearchShown } from './tm-search-grid-page';

// The seam between the search host and the picker page that runs it as an
// entity picker's advanced search (spec 0030 §17): the page provides its
// setup to the host it renders, which then runs in picker mode, with no
// address and no page state, over the setup's text and fixed leaves; the
// host hands the page its context and its rows, and leaves each activation
// to it. Types and a token alone, so the host's chunk carries none of the
// picker's code.

/** What the search host hands the picker page: its context and the rows on screen. Internal. */
export interface ɵTmSearchPickerView {
  /** The page's context: its selection, its changes and its read. */
  readonly context: TmSearchContext;
  /** The rows on screen, with the wire cells aligned with them. */
  readonly shown: Signal<TmSearchShown>;
}

/** How a picker page sets the search host up. Internal: the picker page provides it. */
export interface ɵTmSearchPicker {
  /** The text the picker's field held, which the search field opens with. */
  readonly text: string;
  /** The leaves every read applies, beside the user's own: the entity's declared picker filter and the field's. */
  readonly fixedLeaves: readonly string[];
  /** What the grids' identities start with: `picker.`, or `picker.2.` in a picker modal opened from inside another. */
  readonly gridPrefix: string;
  /** Whether the rows show checkboxes: a multi-picker's page edits a selection. */
  readonly multiple: boolean;
  /** How the page's context is published: as an overlay above the routed page, under the picker's own template. */
  readonly context: Pick<TmPageContext, 'routeTemplate' | 'overlay'>;
  /**
   * The id of the modal's title, which stands for the page's own and
   * describes the search field. Read once the host is in the page.
   *
   * @returns The id, or `null` when the modal has no title.
   */
  titleId(): string | null;
  /**
   * Takes the host's view, as the host is made.
   *
   * @param view - The host's context and rows.
   */
  attach(view: ɵTmSearchPickerView): void;
  /**
   * Answers a row's activation: a pick, or a toggle of the row in a multi-picker's selection.
   *
   * @param id - The row's id.
   */
  activate(id: TmId): void;
  /**
   * The toolbar's New: opens the picker's Create over the search page.
   * Absent while the picker offers no Create, and the toolbar has no New.
   *
   * @param text - The search field's text, which the new record's name opens with.
   */
  readonly create?: (text: string) => void;
}

/** The setup of the picker page a search host runs in, which puts it in picker mode. Internal. */
export const ɵTM_SEARCH_PICKER = new InjectionToken<ɵTmSearchPicker>('TmSearchPicker');
