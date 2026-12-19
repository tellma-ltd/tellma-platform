// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { type TmEntityType, TmLocalization, TmUrls } from '@tellma/core';
import { TmButton } from '@tellma/core-ui/button';
import { injectTmDetails, TmDetailsKit } from '@tellma/core/details';

import { TmJsonField } from '../json/tm-json-field';
import { ɵTmTransferExpiry, ɵTmTransferResource } from './tm-transfer-fields';
import { tmRegisterTransferStrings } from './tm-transfer-strings';

// The export page's layout (spec 0032 §11), view-only, since the exports'
// stack never saves: the primary Download link to the exported file, then
// the resource as the entity's plural label linked to its search page, the
// kind, the file, the row count, the expiry, the job and who ran it; then
// the request as the server stored it, in a collapsed card. It loads in a
// chunk of its own when an export's page first opens, never with the admin
// entry point.

/** The blob kind of an export's file. */
const EXPORT_FILE = 'export-file';

/**
 * The export page's layout: Download, the export's fields and its request.
 * Internal: the core feature's Exports declaration loads it.
 */
@Component({
  selector: 'tm-export-details',
  imports: [TmButton, TmDetailsKit, TmJsonField, ɵTmTransferExpiry, ɵTmTransferResource],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: contents;
    }

    .tm-export-details__download {
      grid-column: 1 / -1;
      justify-self: start;
    }
  `,
  template: `
    <tm-details-card>
      <!-- Download, the first thing the page offers, while the export owns its file. -->
      @if (download(); as href) {
        <a tmButton class="tm-export-details__download" variant="primary" [attr.href]="href" download data-tm-export-download>{{ downloadLabel() }}</a>
      }
      <!-- What was exported and when it goes. -->
      <tm-transfer-resource />
      <tm-field path="Kind" />
      <tm-field path="File" />
      <tm-field path="RowCount" />
      <tm-transfer-expiry />
      <tm-field path="Job" />
      <tm-field path="CreatedBy" />
    </tm-details-card>

    <!-- The request as the server stored it, collapsed. -->
    <tm-details-card id="request" titleKey="tm.admin.transfers.request" collapsible collapsed>
      <tm-json-field path="RequestJson" [span]="2" />
    </tm-details-card>
  `,
})
export class TmExportDetails {
  readonly #l10n = inject(TmLocalization);
  readonly #urls = inject(TmUrls);

  /** The record. */
  readonly #details = injectTmDetails<TmEntityType<'core.Export'>>();

  /** The download link of the exported file; `null` while the export owns none. */
  protected readonly download = computed(() => {
    const fileId = this.#details.entity()?.['fileId'];
    return typeof fileId === 'number' ? this.#urls.blob(EXPORT_FILE, fileId, { download: true }) : null;
  });

  /** "Download". */
  protected readonly downloadLabel = this.#l10n.ɵtext('tm.admin.exports.download');

  /** Registers the page's strings. */
  constructor() {
    tmRegisterTransferStrings(this.#l10n);
  }
}
