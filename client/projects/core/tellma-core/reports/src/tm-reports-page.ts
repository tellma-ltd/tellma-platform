// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TmSkeleton } from '@tellma/core-ui/skeleton';

import { ɵTmReportsPageBody } from './tm-reports-page-body';

// The reports page's results region (spec 0034 §11): a thin shell over its
// body, a chunk of its own, so the entry point that every report card and
// dashboard tile loads carries none of the reports page.

/**
 * The reports page's results: the core.Report declaration's `search`
 * hatch, which shows the search page's rows in fixed columns with the
 * kinds' icons and the Standard badge, the tabs' empty states, and the line
 * that opens the launcher for the built-in reports.
 */
@Component({
  selector: 'tm-reports-page',
  imports: [TmSkeleton, ɵTmReportsPageBody],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-reports-page' },
  styles: `
    .tm-reports-page {
      display: flex;
      flex-direction: column;
      flex: 1 1 auto;
      min-block-size: 0;
    }
  `,
  template: `
    <!-- The results; skeleton lines until their chunk lands -->
    @defer (on immediate) {
      <tm-reports-page-body />
    } @placeholder {
      <tm-skeleton shape="table" [lines]="12" />
    }
  `,
})
export class TmReportsPage {}
