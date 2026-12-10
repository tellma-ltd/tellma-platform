// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TmLocalization } from '@tellma/core';
import { TmEmptyState } from '@tellma/core-ui/empty-state';

// The body of `core.report` (spec 0035 §4.2): a stored or a coded report on
// a dashboard. Until the report host gains its widget mode, the body is a
// stand-in that shows the tile's unavailable state, so a stored dashboard
// that holds report tiles still lays out and the server's widget types and
// the client's declarations agree.

/** A report on a dashboard, as a tile's body; a stand-in that shows the unavailable state. */
@Component({
  selector: 'tm-report-widget',
  imports: [TmEmptyState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The unavailable state, until the report renders here. -->
    <tm-empty-state size="panel" icon="chart-column" [heading]="unavailable()" />
  `,
  styles: `
    :host {
      display: block;
    }
  `,
})
export class ɵTmReportWidget {
  /** The unavailable state's heading. */
  protected readonly unavailable = inject(TmLocalization).ɵtext('tm.dashboard.unavailable');
}
