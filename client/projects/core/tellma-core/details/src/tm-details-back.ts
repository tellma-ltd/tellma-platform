// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Location } from '@angular/common';
import type { Injector } from '@angular/core';
import { type Navigation, NavigationCancel, NavigationEnd, NavigationError, NavigationSkipped, Router } from '@angular/router';

// The way back a source page's Cancel takes to the page it names (spec 0031
// §10.1), in a chunk of its own that only such a Cancel loads. When the page
// opened over that page, Back returns to it, so history keeps no second entry
// of it and a later Back leaves for the page before; otherwise the caller
// opens the page in place of this entry.

/**
 * Goes Back to a page when the history entry before this one is that page:
 * the page opened over it by a push made in the app, and the entry is still
 * the one that navigation wrote, with no navigation since. The page's query
 * and fragment, such as a report's parameters, do not count, so Back
 * restores them.
 *
 * @param injector - The page's injector.
 * @param opened - The navigation that opened the page; `null` before the app's first.
 * @param url - The app URL of the page to go to.
 * @returns Whether the router followed the move, a guard's refusal or a newer navigation keeping the page; `null` when the entry before is not that page, and nothing moved.
 */
export function ɵtmDetailsBack(injector: Injector, opened: Navigation | null, url: string): Promise<boolean> | null {
  const router = injector.get(Router);
  const location = injector.get(Location);
  const previous = opened?.previousNavigation?.finalUrl;

  // --- Only a push made in the app, a link or code, leaves the page it came from one entry back ---
  // The router numbers its navigations in the history entries it writes, so a later one, pushed or replaced, shows.
  const pushed = opened?.trigger === 'imperative' && opened.extras.replaceUrl !== true && opened.extras.skipLocationChange !== true;
  const current = (location.getState() as { readonly navigationId?: unknown } | null)?.navigationId === opened?.id;
  const path = (value: string): string => value.split(/[?#]/u)[0]!;
  if (!pushed || !current || previous === undefined || path(router.serializeUrl(previous)) !== path(url)) {
    return null;
  }

  // --- The router follows the move on popstate; its first ending event says how it went ---
  const outcome = new Promise<boolean>((resolve) => {
    const subscription = router.events.subscribe((event) => {
      if (event instanceof NavigationEnd || event instanceof NavigationCancel || event instanceof NavigationError || event instanceof NavigationSkipped) {
        subscription.unsubscribe();
        resolve(event instanceof NavigationEnd);
      }
    });
  });
  location.back();
  return outcome;
}
