// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { type TmEntityType, type TmReportArgs, TmPermissions } from '@tellma/core';
import { injectTmDetails, TmDetailsKit } from '@tellma/core/details';
import { TmReportHost } from '@tellma/core/reports';
import { TmSkeleton } from '@tellma/core-ui/skeleton';

import { customerSales } from './customer-sales.report';

/**
 * Acme's customer details layout, in the platform's layout kit: one card
 * of the customer's name (a field per tenant language), code, type,
 * currency, credit limit and picture, a card of the customer's contacts in
 * a grid that edits them in place, a card of the customer's sales by month
 * for a user who may read the invoice lines it sums, then the collapsed
 * audit card. The host owns the record's lifecycle,
 * modes, header, errors and actions, Set credit limit's generated dialog
 * among them; each field labels, formats and edits its value from the
 * entity's descriptors, and the declaration's rules ask a corporate
 * customer for a credit limit.
 */
@Component({
  selector: 'acme-customer-details',
  imports: [TmDetailsKit, TmReportHost, TmSkeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* The sales card's room while the report's code loads: the card-mode host's fixed height. */
    .acme-customer-details__sales {
      display: block;
      block-size: 360px;
    }
  `,
  template: `
    <!-- The customer: the multilingual name, then the code, the type, the currency (a link in view mode, a picker in edit mode), the
         credit limit and the picture (a thumbnail in view mode; picked, cropped and uploaded in edit mode). -->
    <tm-details-card>
      <tm-field path="Name" />
      <tm-field path="Code" />
      <tm-field path="CustomerType" />
      <tm-field path="Currency" />
      <tm-field path="CreditLimit" />
      <tm-field path="Image" />
    </tm-details-card>
    <!-- The contacts: a grid of their name, email and mobile, edited in place in edit mode. -->
    <tm-details-card titleKey="Acme_Customer_Contacts">
      <tm-child-grid collection="Contacts" [columns]="['Name', 'Email', 'Mobile']" />
    </tm-details-card>
    <!-- The customer's sales by month: an inline report bound to the record, in card mode, shown only to a user who may read
         the invoice lines it sums, so no other user meets a card that can only refuse them. Its code loads apart from the
         layout's, so the details route never carries the reports' entry point, while the reports' strings load with the layout, whose
         declaration names them (acme.feature.ts); a new customer shows "Available after saving". -->
    @if (readsSales()) {
      <tm-details-card titleKey="Acme_Customer_SalesByMonth" flush>
        @defer (on immediate) {
          <tm-report-host [report]="report" [parameters]="parameters()" />
        } @placeholder {
          <tm-skeleton class="acme-customer-details__sales" shape="table" [lines]="12" />
        }
      </tm-details-card>
    }
    <!-- Who created and last modified the customer, and when. -->
    <tm-details-audit />
  `,
})
export default class CustomerDetails {
  /** The record the page shows. */
  readonly #details = injectTmDetails<TmEntityType<'acme.Customer'>>();

  /** The sales card's report, a document that ships with the app. */
  protected readonly report = customerSales;

  /**
   * Whether the user may read the sales card's root, the invoice lines, and
   * so sees the card: a user who reads customers alone would only meet its
   * refusal on every customer.
   */
  protected readonly readsSales = inject(TmPermissions).can('acme.SalesInvoiceLine', 'Read');

  /**
   * The sales card's bound argument: the customer the page shows, or `null`
   * while it has no id, which the host shows as "Available after saving".
   * The page's id, not the read record's: the id is known from the address
   * at once, so the card's one run starts with the record's read and never
   * runs unbound before it lands.
   */
  protected readonly parameters = computed<TmReportArgs>(() => ({ Customer: this.#details.id() }));
}
