// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { InjectionToken, type Signal, type Type, type WritableSignal } from '@angular/core';
import type { TmDashboardParameter, TmReportArgs, TmReportParameter, TmReportRef, TmReportResult } from '@tellma/core';
import type { TmMenuEntry } from '@tellma/core-ui/menu';

// What the grid shares with the bodies of its report tiles, and what the
// dashboard page shares with them, beside each tile's own context (spec
// 0035 §9.1, §10.3, §11.4): the stored dashboard's id and parameters, the
// supplied arguments, whether it is presented, and what a return to the
// page restores of each tile. The page chunk and the report widget chunk
// load on demand; their loaders live here, in the entry point's main module.

/** The report a `core.report` tile shows, as its grid resolved it. */
export interface TmTileReport {
  /** The report: a stored one by id, or a coded one by key. */
  readonly ref: TmReportRef;
  /** Its parameters, from the dashboard's `view` or the coded report's metadata; `undefined` when neither says. */
  readonly parameters: readonly TmReportParameter[] | undefined;
  /** Whether the user may open it on its own page: a stored report the user reads directly, or a coded one. */
  readonly openable: boolean;
}

/** A pivot's expanded members, by member id on each axis, as a report host's `expansion` holds them. */
export interface TmHeldExpansion {
  /** The expanded row members. */
  readonly rows: readonly number[];
  /** The expanded column members. */
  readonly columns: readonly number[];
}

/** What a report tile showed when its page was left, which a return renders at once. */
export interface TmHeldTile {
  /** The result it showed. */
  readonly result: TmReportResult;
  /** When its last run ended, success or failure, in epoch milliseconds. */
  readonly endedAt: number;
  /** Whether a run failed over the result, so the tile that shows it again marks its time stale until a run succeeds. */
  readonly stale?: boolean;
  /** A pivot's expanded members, when the user changed them. */
  readonly expansion?: TmHeldExpansion;
  /** Whether a chart showed as its table. */
  readonly asTable?: boolean;
  /** The arguments its report ran with, by the report's parameter keys; a return that sends others runs the tile afresh. */
  readonly args: TmReportArgs;
  /** Whether the return runs it once shown: a stale entry's tile, or an old result on a tile that never refreshes on its own. */
  readonly rerun?: boolean;
}

/** What a report tile's body offers its tile's menu and its page's memory. Internal. */
export interface ɵTmReportTileCommands {
  /** The commands the tile's menu adds after Refresh: Open report and Export to Excel, when they apply. */
  readonly menu: Signal<readonly TmMenuEntry[]>;
  /** What the tile shows, to remember; `undefined` before a result. */
  held(): Omit<TmHeldTile, 'endedAt' | 'stale'> | undefined;
}

/** What a report tile gives its body beside the widget context. Internal: the tile provides it under {@link ɵTM_REPORT_TILE}. */
export interface ɵTmReportTile {
  /** The report the tile shows, as its grid resolved it; `null` for any other type. */
  readonly report: Signal<TmTileReport | null>;
  /** What the body offers the tile; `null` until it offers anything. */
  readonly commands: WritableSignal<ɵTmReportTileCommands | null>;
}

/** The report tile a body renders in. Internal: the report widget reads it. */
export const ɵTM_REPORT_TILE = new InjectionToken<ɵTmReportTile>('ɵTM_REPORT_TILE');

/** What a grid shares with its tiles' bodies. Internal: the grid provides itself under {@link ɵTM_DASHBOARD}. */
export interface ɵTmDashboard {
  /** The stored dashboard's id; `undefined` on a code-defined grid. */
  readonly dashboardId: Signal<number | undefined>;
  /** The dashboard's declared parameters. */
  readonly dashboardParameters: Signal<readonly TmDashboardParameter[]>;
  /** The supplied dashboard arguments. */
  readonly parameters: Signal<TmReportArgs>;
  /** Whether the dashboard is presented, which turns drill-through off. */
  readonly presenting: Signal<boolean>;
  /** What a return to the page restores, by tile key. */
  readonly held: Signal<Readonly<Record<string, TmHeldTile>>>;
}

/** The grid a tile's body renders in. Internal: the report widget reads it. */
export const ɵTM_DASHBOARD = new InjectionToken<ɵTmDashboard>('ɵTM_DASHBOARD');

/** The dashboard page's parameter bar, which a waiting tile's "Fill in" focuses. Internal: the page provides it. */
export const ɵTM_DASHBOARD_BAR = new InjectionToken<{ fillIn(key: string): void }>('ɵTM_DASHBOARD_BAR');

/**
 * Loads the dashboard page: the stored dashboard's details hatch, with its
 * parameter bar, its grid and its present mode, a chunk of its own.
 *
 * @returns The page's component.
 *
 * @example
 * ```ts
 * details: { page: () => import('@tellma/core/dashboards').then((m) => m.tmDashboardPage()) }
 * ```
 */
export function tmDashboardPage(): Promise<Type<unknown>> {
  return import('./tm-dashboard-page').then((module) => module.TmDashboardPage);
}

/**
 * Loads the body of `core.report`, a chunk of its own, so a grid of lists
 * never downloads the report host. Internal: the core widget type's
 * declaration loads it.
 *
 * @returns The body's component.
 */
export function ɵtmReportWidget(): Promise<Type<unknown>> {
  return import('./tm-report-widget').then((module) => module.ɵTmReportWidget);
}

/**
 * A count of tiles as the dashboard's telemetry reports it, so no property
 * carries a raw count. Internal.
 *
 * @param count - The count, from 1.
 * @returns Its bucket.
 */
export function ɵtmTileBucket(count: number): '1' | '2-5' | '6-12' | '13-24' {
  return count <= 1 ? '1' : count <= 5 ? '2-5' : count <= 12 ? '6-12' : '13-24';
}
