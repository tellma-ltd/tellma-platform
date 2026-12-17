// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject, input, type InputSignal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TmEntities, type TmJson, type TmJsonObject, TmServerText, TmUrls } from '@tellma/core';
import { TmValue } from '@tellma/core/entity';

// The sales invoice's related documents (spec 0018 §1.4, spec 0031 §6.7):
// the customer's other invoices the server's `related-documents` extra
// answers with every read, latest first, at most ten. The invoice page shows
// them in its aside, each as a link to its own page with its posting date.

/** The entity of the invoices the extra relates. */
const INVOICES = 'acme.SalesInvoice';

/**
 * The list of a sales invoice's related documents: each of the customer's
 * other invoices as a link to its page, named by its serial number, with its
 * posting date; or a line saying there are none.
 */
@Component({
  selector: 'acme-related-documents',
  imports: [RouterLink, TmValue],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'acme-related-documents' },
  styles: `
    /* The aside's card pads its body, so the list adds none of its own. */
    :host {
      display: block;
    }
    .acme-related-documents__list {
      display: grid;
      gap: var(--space-2, 0.5rem);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .acme-related-documents__item {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--space-3, 0.75rem);
      min-block-size: 24px;
    }
    .acme-related-documents__none {
      margin: 0;
      color: var(--text-secondary);
    }
  `,
  template: `
    @if (invoices().length === 0) {
      <!-- No other invoice of the customer that the user may read. -->
      <p class="acme-related-documents__none">{{ none() }}</p>
    } @else {
      <!-- Each related invoice: its serial number, a link to its page, then its posting date. -->
      <ul class="acme-related-documents__list">
        @for (row of invoices(); track row['Id']) {
          <li class="acme-related-documents__item">
            <a [routerLink]="link(row)"><tm-value [property]="serialNumber" [value]="row['SerialNumber']" /></a>
            <tm-value [property]="postingDate" [value]="row['PostingDate']" />
          </li>
        }
      </ul>
    }
  `,
})
export class AcmeRelatedDocuments {
  readonly #urls = inject(TmUrls);

  /** The extra as the details kit hands it: the related invoices, one object per row keyed by the extra's column names. */
  readonly rows: InputSignal<TmJson | readonly TmJsonObject[]> = input.required<TmJson | readonly TmJsonObject[]>();

  /** The serial number's path on the invoices, which writes each row's number in the page's digits, as the header does. */
  protected readonly serialNumber = inject(TmEntities).resolve(INVOICES, 'SerialNumber')!;

  /** The posting date's path on the invoices, which formats each row's date as the page formats its own. */
  protected readonly postingDate = inject(TmEntities).resolve(INVOICES, 'PostingDate')!;

  /** What the list says when the customer has no other invoice the user may read. */
  protected readonly none = inject(TmServerText).message('Acme_SalesInvoice_RelatedDocuments_None');

  /** The related invoices; an extra that is not a row set relates none. */
  protected readonly invoices = computed<readonly TmJsonObject[]>(() => {
    const rows = this.rows();
    return Array.isArray(rows) ? (rows as readonly TmJsonObject[]) : [];
  });

  /** Each row's page, built once per list. */
  readonly #links = computed(() => new Map(this.invoices().map((row) => [row['Id'], this.#urls.details(INVOICES, row['Id'] as number)])));

  /**
   * A related invoice's page.
   *
   * @param row - The invoice's row.
   * @returns The page's URL in the routed tenant.
   */
  protected link(row: TmJsonObject): string {
    return this.#links().get(row['Id'])!;
  }
}
