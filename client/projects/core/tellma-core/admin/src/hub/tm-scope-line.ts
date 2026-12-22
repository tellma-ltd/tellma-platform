// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component } from '@angular/core';

// Where a page of settings applies, as the first line of a details page's
// band (spec 0032 §7.5, §8.1).

/**
 * The line that says where a page's settings apply, over the first card of
 * a details layout.
 *
 * @example
 * ```html
 * <tm-scope-line>Applies in Acme only.</tm-scope-line>
 * ```
 */
@Component({
  selector: 'tm-scope-line',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
      color: var(--text-secondary);
      font-size: var(--page-header-back-font-size);
    }
  `,
  template: `<ng-content />`,
})
export class TmScopeLine {}
