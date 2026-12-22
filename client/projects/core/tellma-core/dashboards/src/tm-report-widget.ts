// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  Injector,
  signal,
  untracked,
  viewChild,
  type Signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { TmIconRegistry } from '@tellma/core-ui/icon';
import { TmLocalization, TmUrls, ɵTM_ROUTE_ERROR_VIEWS, ɵTmRouteError, type TmReportArgs, type TmReportResult } from '@tellma/core';
import { TmButton } from '@tellma/core-ui/button';
import { TmEmptyState } from '@tellma/core-ui/empty-state';
import { TmSkeleton } from '@tellma/core-ui/skeleton';
import { TmReportHost } from '@tellma/core/reports';
import type { TmReportExpansion } from '@tellma/core/reports';
import SlidersHorizontal from 'lucide/dist/esm/icons/sliders-horizontal.mjs';

import { tmBindWidgetArguments } from './tm-bind-widget-arguments';
import { ɵTmDashboardChunks, type ɵTmDashboardChunkFailure } from './tm-dashboard-chunks';
import { ɵTM_DASHBOARD, ɵTM_DASHBOARD_BAR, ɵTM_REPORT_TILE, type TmHeldTile } from './tm-dashboard-context';
import { injectTmWidget } from './tm-widget-context';

// The body of `core.report` (spec 0035 §9.1), a chunk of its own: the
// report host in widget mode, which runs silently with the arguments the
// widget's bindings give it (§10.2) and never reads the report itself, its
// parameters coming from the grid's resolution. The host's code loads from
// /reports through the deferred block, so the chunk stays small and a grid
// of lists never downloads it. While a required dashboard parameter that
// feeds it is unset, the body waits (§8.6): no run, and "Fill in", which
// focuses the bar's field. Each tick runs the host with the tick's flags;
// the tile reads as loading until the host's code lands, then each state
// the host reaches is reported to the tile, with a summary's omitted
// totals; a silent run that failed over the held result is reported as a
// failure, which the tile marks stale (§8.5). A return's held result shows at once (§11.4), with its expansion
// and table view; the body remembers the arguments each result ran with,
// so a return that sends other arguments runs afresh. The held result is
// handed to the first host alone: a wait destroys the host, and the one
// created after it runs with the arguments the tile then sends. A host
// whose code does not load shows client-outdated or offline, and the tile
// hears a failure. The tile's menu reads the body's Open report and Export
// to Excel.

/**
 * The body of a report tile: the report host in widget mode, or the
 * waiting state. Internal: `core.report`'s declaration loads it.
 */
@Component({
  selector: 'tm-report-widget',
  imports: [TmButton, TmEmptyState, TmReportHost, TmSkeleton, ɵTmRouteError],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (waiting(); as label) {
      <!-- A required dashboard parameter that feeds the tile is unset: nothing runs -->
      <tm-empty-state size="panel" icon="sliders-horizontal" [heading]="text('waiting', { label })">
        @if (bar !== null) {
          <button tmButton tmEmptyStateActions type="button" (click)="fillIn()">{{ text('fillIn') }}</button>
        }
      </tm-empty-state>
    } @else if (failed(); as failure) {
      <!-- The host's code did not load: client-outdated with Reload, or offline with Try again -->
      <tm-route-error [view]="errorViews[failure.kind]" (retry)="retry()" />
    } @else if (report(); as shown) {
      <!-- The host, whose code loads with /reports, once the body's own load of it landed; drill-through is off while presenting -->
      @defer (when loaded()) {
        <tm-report-host
          #host
          mode="widget"
          refresh="silent"
          [report]="shown.ref"
          [parameters]="bound().args"
          [declarations]="shown.parameters"
          [dashboardId]="dashboard?.dashboardId()"
          [held]="held()?.result"
          [stateScope]="scope"
          [drillable]="!presenting()"
          [(expansion)]="expansion"
          [(asTable)]="asTable"
        />
      } @placeholder {
        <!-- The host's code is loading: the rows a loading tile draws -->
        <tm-skeleton class="tm-dashboard-frame__rows" shape="line" [lines]="5" />
      }
    }
  `,
  styles: `
    :host {
      display: block;
      block-size: 100%;
    }
  `,
})
export class ɵTmReportWidget {
  readonly #widget = injectTmWidget();
  readonly #tile = inject(ɵTM_REPORT_TILE);
  readonly #l10n = inject(TmLocalization);
  readonly #injector = inject(Injector);

  /** The grid this tile renders in; `null` outside one. */
  protected readonly dashboard = inject(ɵTM_DASHBOARD, { optional: true });

  /** The dashboard page's parameter bar, which "Fill in" focuses; `null` without one. */
  protected readonly bar = inject(ɵTM_DASHBOARD_BAR, { optional: true });

  /** The report host in the view, which a deferred block can create before it binds the host's inputs. */
  private readonly hostQuery = viewChild<TmReportHost>('host');

  /** The report host, once its deferred code lands and the view has rendered it with its inputs. */
  private readonly host = signal<TmReportHost | undefined>(undefined);

  /** The report the grid resolved for the tile. */
  protected readonly report = this.#tile.report;

  /** The code the body loads beyond its own chunk. */
  readonly #chunks = inject(ɵTmDashboardChunks);

  /** Why the host's code did not load; `null` while it loads or has loaded. */
  protected readonly failed = signal<ɵTmDashboardChunkFailure | null>(null);

  /** Whether the host's code has loaded, which lets the deferred block render the host. */
  protected readonly loaded = signal(false);

  /** The inline views of a chunk that did not load. */
  protected readonly errorViews = ɵTM_ROUTE_ERROR_VIEWS;

  /** Where the host keeps its grid state: per dashboard and tile, so two tiles of one report keep their own. */
  protected readonly scope = untracked(() => {
    const id = this.dashboard?.dashboardId();
    return id === undefined ? `home.${this.#widget.key}` : `d${String(id)}.${this.#widget.key}`;
  });

  /** Whether the dashboard is presented, which turns drill-through off. */
  protected readonly presenting: Signal<boolean> = computed(() => this.dashboard?.presenting() ?? false);

  /** The arguments the tile sends, and the dashboard parameter it waits for. */
  protected readonly bound = computed(
    () =>
      tmBindWidgetArguments(
        this.report()?.parameters ?? [],
        this.#widget.settings(),
        this.dashboard?.dashboardParameters() ?? [],
        this.#widget.parameters(),
      ),
    { equal: (a, b) => a.waitingFor === b.waitingFor && JSON.stringify(a.args) === JSON.stringify(b.args) },
  );

  /** The label of the dashboard parameter the tile waits for; `null` while it waits for none. */
  protected readonly waiting: Signal<string | null> = computed(() => {
    const key = this.bound().waitingFor;
    if (key === null) {
      return null;
    }
    const parameter = this.dashboard?.dashboardParameters().find((candidate) => candidate.key === key);
    const slot = this.#l10n.contentSlot();
    const own = parameter && ([parameter.label1, parameter.label2, parameter.label3][slot - 1] || parameter.label1);
    return own || (parameter?.labelKey ? this.#l10n.ɵtext(parameter.labelKey)() : key);
  });

  /** What a return to the page, or the swap between the grid and the editor, hands this tile, as the body was created. */
  readonly #handed: TmHeldTile | undefined = untracked(() => {
    const held = this.dashboard?.held()[this.#widget.key];
    return held !== undefined && JSON.stringify(held.args) === JSON.stringify(this.bound().args) ? held : undefined;
  });

  /**
   * The result the host shows first, with no run: the one handed over, for
   * the first host alone; `undefined` on a first visit, when the tile sends
   * other arguments than the handed result ran with, and once the tile has
   * waited, so a host created after a wait runs with the arguments it then
   * sends. It is only ever dropped while no host is rendered, which would
   * read a change of its input as dropping what it shows.
   */
  protected readonly held = signal<TmHeldTile | undefined>(this.#handed);

  /** The arguments the shown result ran with: a return's, then each new result's. */
  #shownWith: TmReportArgs = this.#handed?.args ?? {};

  /** A pivot's expanded members: a return's, until the user changes them. */
  protected readonly expansion = signal<TmReportExpansion | undefined>(this.#handed?.expansion as TmReportExpansion | undefined);

  /** Whether a chart shows as its table: a return's, until the user changes it. */
  protected readonly asTable = signal(this.#handed?.asTable ?? false);

  /** Registers its glyph, offers the tile its commands, runs on each tick and reports each state. */
  constructor() {
    const icons = inject(TmIconRegistry);
    if (icons.get('sliders-horizontal') === undefined) {
      icons.register({ 'sliders-horizontal': SlidersHorizontal });
    }

    // --- The host is read only after a render: a deferred block's view resolves the query before
    // its update pass binds the host's required inputs, so an earlier read would throw ---
    afterRenderEffect({ read: () => this.host.set(this.hostQuery()) });

    // --- The host's code, which the deferred block loads too: a failure is said in the body ---
    this.#load();

    // --- The handed result is spent once the tile waits or loses its report: no host shows meanwhile,
    // and the next one runs with the arguments the tile then sends ---
    effect(() => {
      if (this.bound().waitingFor !== null || this.report() === null || this.failed() !== null) {
        untracked(() => this.held.set(undefined));
      }
    });

    // --- The tile's menu after Refresh (Open report for a report the user
    // may open, Export to Excel when the host can), and what a return restores ---
    this.#tile.commands.set({
      menu: computed(() => [
        ...(this.report()?.openable ? [{ id: 'open', label: this.text('openReport'), action: () => void this.#open() }] : []),
        ...(this.host()?.ɵexportable() ? [{ id: 'export', label: this.text('export'), action: () => void this.host()?.export() }] : []),
      ]),
      held: () => {
        const result = this.host()?.result();
        const expansion = this.expansion();
        return result === undefined
          ? undefined
          : { result, args: this.#shownWith, ...(expansion !== undefined && { expansion }), ...(this.asTable() && { asTable: true }) };
      },
    });

    // --- Each tick after the first runs the host with the tick's flags; a return's held result may run once shown ---
    let generation = untracked(this.#widget.tick).generation;
    let rerun = this.#handed?.rerun === true;
    effect(() => {
      const tick = this.#widget.tick();
      const host = this.host();
      if (host === undefined) {
        return;
      }
      if (tick.generation !== generation) {
        generation = tick.generation;
        rerun = false;
        untracked(() => host.run({ clear: tick.clear, background: tick.background }));
      } else if (rerun) {
        // Silently, over the held result; in present mode the run keeps the session alive (spec 0035 §11.2).
        rerun = false;
        untracked(() => host.run({ background: !this.presenting() }));
      }
    });

    // --- Each state the tile shows: waiting, failed, loading until the host renders, or the host's run ---
    let seen: TmReportResult | undefined;
    effect(() => {
      if (this.bound().waitingFor !== null) {
        this.#widget.report({ status: 'waiting' });
        return;
      }
      if (this.failed() !== null) {
        // The host's code did not load: the tile hears a failure, so it stops reading as loading.
        this.#widget.report({ status: 'error' });
        return;
      }
      const host = this.host();
      if (host === undefined) {
        // The host's code is still loading: the tile has not run yet.
        this.#widget.report({ status: 'loading' });
        return;
      }
      const status = host.status();
      const result = host.result();
      // A new result ran with the arguments the tile sends now, which a return compares.
      if (status === 'ready' && result !== undefined && result !== seen) {
        seen = result;
        this.#shownWith = untracked(this.bound).args;
      }
      // A silent run that failed leaves the host ready over its held result, and stale: the tile
      // hears a failure with no new time, so it keeps the held time and marks it stale, and the
      // runs that follow carry no time until one succeeds, so the marker stays meanwhile.
      const stale = host.stale();
      this.#widget.report({
        status: stale && status === 'ready' ? 'error' : status,
        executedAt: stale ? null : host.executedAt(),
        error: host.error(),
        totalsOmitted: result?.table?.totalsOmitted === true,
      });
    });
  }

  /**
   * A string under `tm.dashboard`.
   *
   * @param key - Its key.
   * @param params - Its arguments.
   * @returns The text.
   */
  protected text(key: string, params?: Readonly<Record<string, unknown>>): string {
    return this.#l10n.ɵtext(`tm.dashboard.${key}`, params)();
  }

  /** Offline's Try again: loads the host's code again, or the document after a module that failed. */
  protected retry(): void {
    const failure = this.failed();
    if (failure !== null) {
      this.#chunks.retry(failure, () => {
        this.failed.set(null);
        this.#load();
      });
    }
  }

  /**
   * Loads the report entry point, which holds the host, ahead of the
   * deferred block, which then renders the host from the loaded module; a
   * failure shows in the body once the update check says why.
   */
  #load(): void {
    this.#chunks.reports().then(
      () => this.loaded.set(true),
      (error: unknown) => this.#fail(error),
    );
  }

  /**
   * Shows a failed load of the host's code.
   *
   * @param error - What the load rejected with.
   */
  #fail(error: unknown): void {
    void this.#chunks.failure(error, 'tm-report-widget').then((failure) => this.failed.set(failure));
  }

  /** Brings the user to the bar's field the tile waits for. */
  protected fillIn(): void {
    const key = this.bound().waitingFor;
    if (key !== null) {
      this.bar?.fillIn(key);
    }
  }

  /** Opens the report on its own page, with the arguments the tile sends as `p.*`. */
  async #open(): Promise<void> {
    const report = untracked(this.report);
    if (report === null) {
      return;
    }
    // The entry point holds the URL codec; a failure shows in the body.
    const entry = await this.#chunks.reports().catch((error: unknown) => {
      this.#fail(error);
      return null;
    });
    if (entry === null) {
      return;
    }
    const { tmReportArgsToUrl } = entry;
    const args: TmReportArgs = untracked(this.bound).args;
    const query = new URLSearchParams(tmReportArgsToUrl(args, report.parameters ?? []).map(([name, value]) => [name, value]));
    const path = `reports/${'id' in report.ref ? String(report.ref.id) : 'key' in report.ref ? report.ref.key : ''}`;
    const search = query.toString();
    await this.#injector.get(Router).navigateByUrl(this.#injector.get(TmUrls).page(search === '' ? path : `${path}?${search}`));
  }
}
