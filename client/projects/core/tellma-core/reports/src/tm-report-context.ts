// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject, InjectionToken } from '@angular/core';
import type { TmReportChartOptions, TmReportChartType, TmReportDimension } from '@tellma/core';

import type { TmReportHost } from './tm-report-host';

/** Where a report host sits, which decides what it shows and does. */
export type TmReportHostMode = 'page' | 'card' | 'widget' | 'assistant';

/** How a pending run looks: the reloading state, or the held output unchanged until it lands. */
export type TmReportRefresh = 'spinner' | 'silent';

/** A pivot's expanded members, by member id on each axis. */
export interface TmReportExpansion {
  /** The expanded row members. */
  readonly rows: readonly number[];
  /** The expanded column members. */
  readonly columns: readonly number[];
}

/** The presentation edits a studio lays over a held result without a run. */
export interface TmReportOverlay {
  /** One entry per term, in document order. */
  readonly terms: readonly Partial<Pick<TmReportDimension, 'label1' | 'label2' | 'label3' | 'labelKey' | 'display' | 'format' | 'expand'>>[];
  /** The chart's type and options. */
  readonly chart?: { readonly type: TmReportChartType; readonly options?: TmReportChartOptions };
}

/** A drill-through a host is about to open; a listener may prevent the host's navigation. */
export interface TmReportDrillEvent {
  /** The drill-through list's URL. */
  readonly url: string;
  /** The root's query segment. */
  readonly segment: string;
  /** The list's filter. */
  readonly filter: string | null;
  /** The list's columns. */
  readonly columns: readonly string[];
  /** The members, the measure and the arguments, as displayed. */
  readonly chips: readonly { readonly label: string; readonly value: string }[];
  /** Whether it opens in a new tab. */
  readonly newTab: boolean;
  /** Stops the host from navigating. */
  preventDefault(): void;
  /** Whether a listener stopped the host from navigating. */
  readonly defaultPrevented: boolean;
}

/** The report host a component renders inside. Internal: the host provides itself under it. */
export const TM_REPORT_HOST = new InjectionToken<TmReportHost>('TM_REPORT_HOST');

/**
 * The report host a component renders inside: a coded report's own
 * component reads its arguments, result, generation and abort signal from it.
 *
 * @returns The host.
 * @throws Error outside a report host.
 *
 * @example
 * ```ts
 * export class AgingBuckets {
 *   readonly #host = injectTmReportHost();
 *   readonly rows = computed(() => this.#host.result()?.table?.rows.rows ?? []);
 * }
 * ```
 */
export function injectTmReportHost(): TmReportHost {
  const host = inject(TM_REPORT_HOST, { optional: true });
  if (host === null) {
    throw new Error('injectTmReportHost() is called outside a tm-report-host.');
  }
  return host;
}
