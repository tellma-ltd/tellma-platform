// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, input, type InputSignal } from '@angular/core';
import type { TmId } from '@tellma/core';
import { TmSkeleton } from '@tellma/core-ui/skeleton';

import { TmAdminChunkError } from '../tm-admin-chunk-error';
import { TmUserAccessBody } from './tm-user-access-body';

// The Access tab (spec 0032 §4.6): what a user can do, and why. The user
// page's Access tab and the access page's By user tab render it with the
// user as `[user]`. Its body, the checks, the rows and their reasons, is a
// chunk of its own, which loads as the component renders, a skeleton
// holding its place meanwhile, and client-outdated or offline in its place
// if it does not load. The body aborts its checks when it is destroyed, and
// when the user page's tab it sits in is left.

/**
 * What a user can do, and why: one row per resource and action the
 * deployment registers, grouped by resource, each saying whether the user
 * is allowed and, when expanded, through which roles and criteria. A
 * search, a filter and Refresh sit above the rows.
 *
 * @example
 * ```html
 * <tm-user-access [user]="9" />
 * ```
 */
@Component({
  selector: 'tm-user-access',
  imports: [TmAdminChunkError, TmSkeleton, TmUserAccessBody],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
      min-inline-size: 0;
    }
  `,
  template: `
    @defer (on immediate) {
      <tm-user-access-body [user]="user()" />
    } @placeholder {
      <tm-skeleton [lines]="6" />
    } @error {
      <tm-admin-chunk-error source="tm-user-access" />
    }
  `,
})
export class TmUserAccess {
  /** The user whose access the tab shows; `null` shows nothing. */
  readonly user: InputSignal<TmId | null> = input<TmId | null>(null);
}
