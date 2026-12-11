// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { ChangeDetectionStrategy, Component, computed, inject, viewChild } from '@angular/core';
import { TmReportHost } from '@tellma/core/reports';
import { TmButton } from '@tellma/core-ui/button';
import { TmIcon } from '@tellma/core-ui/icon';
import Download from 'lucide/dist/esm/icons/download.mjs';
import RefreshCw from 'lucide/dist/esm/icons/refresh-cw.mjs';

import { ɵTmStudioState } from './tm-studio-state';

// The studio's preview (spec 0034 §12.2, §12.8): a page-mode report host
// over an unnamed inline report, titled by the Title field, with a toolbar
// of Refresh and Export. Refresh runs the document as it stands, a new
// report each time; a result handed over by a create's first save shows
// first, with no run. The Auto-preview switch and the presentation overlay
// are the validation's, which runs the preview as the definition changes.

/**
 * The studio's preview: its toolbar and the report host. Internal.
 */
@Component({
  selector: 'tm-studio-preview',
  imports: [TmButton, TmIcon, TmReportHost],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-studio-preview' },
  template: `
    <!-- The toolbar: Refresh runs the document as it stands; Export exports what the preview shows. -->
    <div class="tm-studio-preview__toolbar" role="toolbar" [attr.aria-label]="state.text('toolbar.label')">
      <button type="button" tmButton size="sm" [disabled]="state.root() === ''" (click)="state.refresh()">
        <tm-icon [svg]="refreshGlyph" />
        {{ state.text('toolbar.refresh') }}
      </button>
      <button type="button" tmButton size="sm" variant="ghost" [disabled]="!exportable()" (click)="host()?.export()">
        <tm-icon [svg]="exportGlyph" />
        {{ state.text('toolbar.export') }}
      </button>
    </div>

    <!-- The output: the host once a report runs, else what to do first. -->
    @if (state.preview(); as report) {
      <tm-report-host class="tm-studio-preview__host" [report]="report" mode="page" [held]="state.held()" (ran)="state.result.set($event)" />
    } @else {
      <p class="tm-studio-preview__empty">{{ state.text(state.root() === '' ? 'previewRoot' : 'previewEmpty') }}</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      gap: var(--space-2);
      min-block-size: 0;
      padding: var(--space-3);
    }

    .tm-studio-preview__toolbar {
      display: flex;
      gap: var(--space-2);
    }

    .tm-studio-preview__host {
      flex: 1 1 auto;
      min-block-size: 0;
    }

    .tm-studio-preview__empty {
      margin: auto;
      color: var(--text-muted);
    }
  `,
})
export class TmStudioPreview {
  /** The studio's state. */
  protected readonly state = inject(ɵTmStudioState);

  /** The report host, once a report runs. */
  protected readonly host = viewChild(TmReportHost);

  /** Whether the preview holds a result Export can export. */
  protected readonly exportable = computed(() => this.host()?.ɵexportable() ?? false);

  /** The glyph on Refresh. */
  protected readonly refreshGlyph = RefreshCw;

  /** The glyph on Export. */
  protected readonly exportGlyph = Download;
}
