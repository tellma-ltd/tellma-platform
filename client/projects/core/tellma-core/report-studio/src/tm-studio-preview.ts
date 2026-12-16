// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, viewChild } from '@angular/core';
import { TmPageActions } from '@tellma/core';
import { TmReportHost } from '@tellma/core/reports';
import { TmButton } from '@tellma/core-ui/button';
import { TmIcon } from '@tellma/core-ui/icon';
import { TmSwitch } from '@tellma/core-ui/switch';
import Download from 'lucide/dist/esm/icons/download.mjs';
import RefreshCw from 'lucide/dist/esm/icons/refresh-cw.mjs';

import { ɵTmStudioState } from './tm-studio-state';

// The studio's preview (spec 0034 §12.2, §12.8): a page-mode report host
// over an unnamed inline report, titled by the Title field, with a toolbar
// of Refresh, Export and the Auto-preview switch. Refresh is the studio's
// Preview action, which runs the document as it stands, a new report each
// time; a result handed over by a create's first save shows first, with no
// run. The checks lay the presentation edits over the result, and a strip
// says when the preview is out of date and no run of the definition is
// pending, whatever the Auto-preview setting.

/**
 * The studio's preview: its toolbar and the report host. Internal.
 */
@Component({
  selector: 'tm-studio-preview',
  imports: [TmButton, TmIcon, TmReportHost, TmSwitch],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-studio-preview' },
  template: `
    <!-- The toolbar: Refresh runs the document as it stands; Export exports what the preview shows; Auto-preview runs it as the query changes. -->
    <div class="tm-studio-preview__toolbar" role="toolbar" [attr.aria-label]="state.text('toolbar.label')">
      <button type="button" tmButton size="sm" [disabled]="state.root() === ''" (click)="refresh()">
        <tm-icon [svg]="refreshGlyph" />
        {{ state.text('toolbar.refresh') }}
      </button>
      <button type="button" tmButton size="sm" variant="ghost" [disabled]="!exportable()" (click)="host()?.export()">
        <tm-icon [svg]="exportGlyph" />
        {{ state.text('toolbar.export') }}
      </button>
      <tm-switch class="tm-studio-preview__auto" [checked]="state.autoPreview()" (checkedChange)="state.autoPreview.set($event)">
        {{ state.text('autoPreview') }}
      </tm-switch>
    </div>

    <!-- The strip, while the definition runs differently from what the preview shows and no run of it is pending. -->
    @if (state.checks()?.outdated()) {
      <p class="tm-studio-preview__stale" role="status">{{ state.text('stale') }}</p>
    }

    <!-- The output: the host once a report runs, else what to do first. -->
    @if (state.preview(); as report) {
      <tm-report-host
        class="tm-studio-preview__host"
        [report]="report"
        mode="page"
        [held]="state.held()"
        [overlay]="state.checks()?.overlay()"
        (ran)="state.landed(report, $event)"
      />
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
      align-items: center;
      gap: var(--space-2);
    }

    /* A deferred block inserts the preview before its first update pass, and a frame may paint before that pass binds
       the toolbar's labels and sizes: until it labels the toolbar, the toolbar takes no room, so it lands whole. */
    .tm-studio-preview__toolbar:not([aria-label]) {
      display: none;
    }

    .tm-studio-preview__auto {
      margin-inline-start: auto;
    }

    .tm-studio-preview__stale {
      margin: 0;
      padding: var(--space-1) var(--space-2);
      border: var(--border-width) solid var(--warning-border);
      border-radius: var(--radius-sm);
      background: var(--warning-bg);
      color: var(--text-primary);
      font-size: var(--text-sm);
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

  readonly #actions = inject(TmPageActions);

  /** Whether the preview holds a result Export can export. */
  protected readonly exportable = computed(() => this.host()?.ɵexportable() ?? false);

  /** The glyph on Refresh. */
  protected readonly refreshGlyph = RefreshCw;

  /** The glyph on Export. */
  protected readonly exportGlyph = Download;

  /** Publishes the report host to the studio while it shows. */
  constructor() {
    effect(() => this.state.host.set(this.host()));
    inject(DestroyRef).onDestroy(() => this.state.host.set(undefined));
  }

  /** Runs the preview through the studio's Preview action, which the page's header shows too; before the checks load, at once. */
  protected async refresh(): Promise<void> {
    const result = await this.#actions.invoke('studio.preview', {}, 'user');
    if (result.outcome === 'refused' && result.reason === 'not-found') {
      this.state.refresh();
    }
  }
}
