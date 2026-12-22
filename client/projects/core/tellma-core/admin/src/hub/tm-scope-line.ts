// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component } from '@angular/core';

// Where a page of settings applies, as the first line of a details page's
// band (spec 0032 §7.5, §8.1). The band keeps its status strip's height free
// over the first card (spec 0031 §5.3); the line stands in that room, so the
// room is not an empty gap, and a strip that shows covers the line, never
// the card under it.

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
    /* The line starts at the band's padding, and is as tall as the rest of the strip's room, less the cards' gap. */
    :host {
      display: block;
      min-block-size: calc(var(--tm-details-strip-size) - var(--tm-details-band-padding) - 10px);
      margin-block-start: calc(var(--tm-details-band-padding) - max(var(--tm-details-band-padding), var(--tm-details-strip-size)));
      color: var(--text-secondary);
      font-size: var(--page-header-back-font-size);
    }
  `,
  template: `<ng-content />`,
})
export class TmScopeLine {}
