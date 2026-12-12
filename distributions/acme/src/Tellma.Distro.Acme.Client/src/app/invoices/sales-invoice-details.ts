// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TmDetailsKit } from '@tellma/core/details';

import { AcmeRelatedDocuments } from './related-documents';

/**
 * Acme's sales invoice details layout, in the platform's layout kit: the
 * header card of the invoice's serial number, posting date, customer and
 * state; a card of two tabs, the lines in a grid with their total and the
 * attached files; the customer's other invoices in the aside; then the
 * collapsed audit card. The host owns the record's lifecycle, modes,
 * header, errors and actions, Close among them, which the declaration
 * promotes to the toolbar.
 */
@Component({
  selector: 'acme-sales-invoice-details',
  imports: [AcmeRelatedDocuments, TmDetailsKit],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The header: the serial number, the posting date, the customer (a link in view mode, a picker in edit mode) and the
         invoice's state, which only its actions change. -->
    <tm-details-card>
      <tm-field path="SerialNumber" />
      <tm-field path="PostingDate" />
      <tm-field path="Customer" />
      <tm-field path="IsClosed" />
      <tm-field path="IsPosted" />
    </tm-details-card>
    <!-- The lines and the attachments, a tab each: each tab names its collection, which gives it its label, its count, its
         error dot and the child-row link's target. -->
    <tm-details-card flush>
      <tm-details-tabs>
        <tm-details-tab id="lines" collection="Lines">
          <ng-template tmDetailsTabContent>
            <tm-child-grid collection="Lines" [columns]="['Center', 'Description', 'Amount']" [totals]="['Amount']" />
          </ng-template>
        </tm-details-tab>
        <tm-details-tab id="attachments" collection="Attachments">
          <ng-template tmDetailsTabContent>
            <tm-child-files collection="Attachments" file="File" />
          </ng-template>
        </tm-details-tab>
      </tm-details-tabs>
    </tm-details-card>
    <!-- The aside: the customer's other invoices, which every read of the invoice brings. -->
    <tm-details-aside [titleKey]="relatedTitle">
      <acme-related-documents *tmDetailsExtra="'related-documents'; let rows" [rows]="rows" />
    </tm-details-aside>
    <!-- Who created and last modified the invoice, and when. -->
    <tm-details-audit />
  `,
})
export default class SalesInvoiceDetails {
  /**
   * The aside's title key, a literal of its own so the distribution's
   * resource audit sees the key used.
   */
  protected readonly relatedTitle = 'Acme_SalesInvoice_RelatedDocuments';
}
