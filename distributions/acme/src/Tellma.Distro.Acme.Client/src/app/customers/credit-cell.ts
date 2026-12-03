// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TmDecimals, type TmDecimal } from '@tellma/core';
import { TmFormats } from '@tellma/core/entity';
import { TmSearchCell } from '@tellma/core/search';
import { TmProgressBar } from '@tellma/core-ui/progress';

/** The credit limit at which the bar is full: the limit a customer of the high band reaches twice over. */
const ACME_CREDIT_FULL = 1_000_000;

/**
 * The credit limit's cell on the customers' search page: the limit as the
 * grid formats it, and beside it a bar of how far the limit reaches toward
 * {@link ACME_CREDIT_FULL}. The search page loads it with the column it
 * draws, in a chunk of its own. Like every cell it is static: one line at
 * the row's height, nothing focusable and nothing fetched.
 */
@Component({
  selector: 'acme-credit-cell',
  imports: [TmProgressBar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The bar first, so the number keeps the cell's physical right, where the grid aligns numbers in either direction. -->
    <tm-progress-bar class="acme-credit-cell__bar" [value]="percent()" [label]="text()" />
    <span class="acme-credit-cell__text">{{ text() }}</span>
  `,
  styles: `
    :host {
      display: inline-flex;
      gap: var(--space-2);
      align-items: center;
      max-inline-size: 100%;
      vertical-align: middle;
    }

    /* Right to left, the row turns round, so the number stays physically right of the bar. */
    :host(:dir(rtl)) {
      flex-direction: row-reverse;
    }

    .acme-credit-cell__bar {
      flex: 0 0 auto;
      inline-size: 3rem;
    }

    .acme-credit-cell__text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `,
})
export default class CreditCell extends TmSearchCell<TmDecimal | null> {
  readonly #formats = inject(TmFormats);

  /** The limit as the grid's own cell of the column formats it: in the locale's digits, at the column's scale. */
  protected readonly text = computed(() => {
    const column = this.column();
    return column === undefined ? '' : this.#formats.cell(column, this.row());
  });

  /**
   * How far the limit reaches toward a full bar, 0 to 100. A row without a
   * limit shows an empty bar: a `null` value would make it an indeterminate
   * sweep, which reads as loading.
   */
  protected readonly percent = computed(() => {
    const value = this.value();
    return TmDecimals.isDecimal(value) ? Math.min(100, Math.max(0, (TmDecimals.toNumber(value) / ACME_CREDIT_FULL) * 100)) : 0;
  });
}
