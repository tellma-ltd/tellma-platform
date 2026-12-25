// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { InjectionToken, type Signal, type WritableSignal } from '@angular/core';
import type { TmMenuGroup } from '@tellma/core-ui/menu';

// What the page action bar's element and its deferred view share: the seam
// a page host fills (the details host's own menu groups, and the actions it
// hides for now), the element the view measures with the stand-in it drops,
// and the rule for the buttons' primary look.

/**
 * What a page host tells its action bar beside the page's actions. Internal:
 * the details host provides it, so the bar's menu is the host's own.
 */
export interface ɵTmPageActionBarHost {
  /** The More actions menu's groups as the host builds them, or `null` while it has none: the bar then groups the menu actions itself. */
  readonly menu: WritableSignal<Signal<readonly TmMenuGroup[]> | null>;
  /** The ids of the actions the bar shows nowhere for now, such as Save and Cancel in view mode. */
  readonly hidden: Signal<ReadonlySet<string>>;
}

/** The page host's seam for its action bar. Internal: the details host provides it. */
export const ɵTM_PAGE_ACTION_BAR_HOST = new InjectionToken<ɵTmPageActionBarHost>('ɵTM_PAGE_ACTION_BAR_HOST');

/** The action bar as its deferred view sees it. Internal: the bar provides it to the view. */
export interface ɵTmPageActionBarElement {
  /** The bar's element, which the view measures as it is created. */
  readonly nativeElement: HTMLElement;
  /** Whether the bar's stand-in is on the page, which the view clears once it has drawn. */
  readonly standin: WritableSignal<boolean>;
}

/** The action bar's element and stand-in, for its deferred view. Internal. */
export const ɵTM_PAGE_ACTION_BAR_ELEMENT = new InjectionToken<ɵTmPageActionBarElement>('ɵTM_PAGE_ACTION_BAR_ELEMENT');

/** The ids whose buttons take the primary look: a page's Edit and Save, as the details toolbar draws them. Internal. */
export const ɵTM_PRIMARY_LOOK = /\.(edit|save)$/;
