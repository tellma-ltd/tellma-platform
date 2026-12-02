// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component } from '@angular/core';

import { TmPageActionBarView } from './tm-page-action-bar-view';

// The page's action bar (spec 0031 §5.4): the compact header's end, and a
// page outside the details host that renders the same header, such as a
// coded report page. This element is all the route loads; its buttons and
// its menu load in a deferred block just after the first frame.

/**
 * A view over the page's actions, for the end of a `tm-page-header`'s title
 * row (`[tmPageHeaderEnd]`): the `primary` actions as buttons in their
 * order, labelled from the `md` breakpoint up and icon-only below it, then
 * a "More actions" menu holding the `menu` actions in their order, the
 * trailing destructive ones in a group of their own. Below `sm` it keeps
 * the first two primary actions and moves the rest to the top of the menu.
 * Every button and item invokes its action through `TmPageActions`.
 *
 * @example
 * ```html
 * <tm-page-header>
 *   <h1 tmPageTitle>Aging</h1>
 *   <tm-page-action-bar tmPageHeaderEnd />
 * </tm-page-header>
 * ```
 */
@Component({
  selector: 'tm-page-action-bar',
  imports: [TmPageActionBarView],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The buttons and the menu load just after the first frame, so the route carries none of their code. -->
    @defer (on immediate) {
      <tm-page-action-bar-view />
    }
  `,
  styles: `
    /* The buttons are items of the header's end slot. */
    :host {
      display: contents;
    }
  `,
})
export class TmPageActionBar {}
