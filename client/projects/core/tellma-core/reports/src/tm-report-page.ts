// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, input, type InputSignal } from '@angular/core';
import { ɵTmPageSkeleton } from '@tellma/core';
import { injectTmDetails } from '@tellma/core/details';
import { TmSkeleton } from '@tellma/core-ui/skeleton';

import { ɵTmReportPageBody } from './tm-report-page-body';

// The report pages (spec 0034 §10): thin shells over one body, a chunk of
// its own, so the entry point that every report card and dashboard tile
// loads carries none of a page's header, actions or page context. The
// stored report's page is the core.Report declaration's details hatch; the
// coded report's page is the route host's component for `/{t}/reports/{key}`.

/**
 * A stored report's page: the details page's hatch over `core.Report`,
 * under the compact header, with the parameter bar in its band, the output,
 * and the report's page actions and context. A create opens the studio,
 * which the declaration's `create` names, so this page shows saved reports.
 */
@Component({
  selector: 'tm-report-page',
  imports: [TmSkeleton, ɵTmReportPageBody],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* The details band grows a hatch with its content and scrolls it; a report's page is as tall as the band's
       visible height instead (the band is a size container), so the output, as tall as the page, scrolls in its
       own box under its header rows while the bar above it stays put (spec 0034 §3.3, §6.2). */
    :host {
      display: block;
      block-size: 100cqb;
    }
  `,
  template: `
    <!-- A saved report; the studio is its create page -->
    @if (details.mode() !== 'create') {
      @defer (on immediate) {
        <tm-report-page-body />
      } @placeholder {
        <tm-skeleton shape="table" [lines]="12" />
      }
    }
  `,
})
export class TmReportPage {
  /** The record, as the details host reads it. */
  protected readonly details = injectTmDetails();
}

/**
 * A coded report's page at `/{t}/reports/{key}`: its own header with the
 * About popover, the action bar and the parameter bar in the band, then
 * the output; the forbidden state when the user lacks its securable.
 */
@Component({
  selector: 'tm-coded-report-page',
  imports: [ɵTmPageSkeleton, ɵTmReportPageBody],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* The route host fills the shell's main; a coded report's page fills the route host, so its body splits that
       height into the header and the output, which scrolls in its own box while the header and its band stay put
       (spec 0034 §3.3, §10.1). */
    :host {
      display: block;
      block-size: 100%;
    }
  `,
  template: `
    <!-- The page; the route's skeleton holds its place until its chunk lands -->
    @defer (on immediate) {
      <tm-report-page-body [key]="key()" />
    } @placeholder {
      <tm-page-skeleton kind="report" />
    }
  `,
})
export class TmCodedReportPage {
  /** The report's key, from the route. */
  readonly key: InputSignal<string> = input.required<string>();
}
