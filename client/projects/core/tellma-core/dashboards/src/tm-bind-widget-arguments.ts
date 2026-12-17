// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmDashboardParameter, TmJson, TmReportArgs } from '@tellma/core';

// How a report widget's parameters get their values (spec 0035 §10.2): for
// each parameter the report declares, the widget's explicit binding (a fixed
// value, a dashboard parameter, or unbound), else the dashboard parameter of
// the same key, else nothing. Keys match ignoring case, as the server
// matches them, and only the report's own keys are sent, in its spelling.

/** What a report widget sends, and what it waits for. */
export interface TmBoundArguments {
  /** The arguments the widget's runs send, by the report's own keys. */
  readonly args: TmReportArgs;
  /** The key of the first required dashboard parameter that feeds the widget and is unset; `null` when none. */
  readonly waitingFor: string | null;
}

/**
 * The entry of a map whose key equals a key ignoring case.
 *
 * @param map - The map.
 * @param key - The key.
 * @returns The value; `undefined` when no key matches.
 */
function entryOf<T>(map: Readonly<Record<string, T>>, key: string): T | undefined {
  const lower = key.toLowerCase();
  return Object.entries(map).find(([name]) => name.toLowerCase() === lower)?.[1];
}

/**
 * Where each parameter a report declares takes its value from on a
 * widget: a fixed value, a dashboard parameter, or nothing. Internal:
 * the dashboard page reads which tiles a dashboard parameter feeds.
 *
 * @param reportParameters - The report's declared parameters.
 * @param settings - The widget's settings, which hold its `bindings`.
 * @param declared - The dashboard's parameters.
 * @returns Each report parameter's key with its source: `{ value }`, a dashboard parameter, or `undefined` for none.
 */
export function ɵtmWidgetSources(
  reportParameters: readonly { readonly key: string }[],
  settings: TmJson | null,
  declared: readonly TmDashboardParameter[],
): readonly (readonly [string, { readonly value: TmJson } | TmDashboardParameter | undefined])[] {
  const raw = (settings as { readonly bindings?: unknown } | null)?.bindings;
  const bindings = (raw !== null && typeof raw === 'object' ? raw : {}) as Readonly<Record<string, Readonly<Record<string, TmJson>> | null>>;
  return reportParameters.map(({ key }) => {
    // --- Step 1, the explicit binding; step 2, the same key; step 3, unbound ---
    const binding = entryOf(bindings, key) ?? {};
    if (binding['unbound'] === true) {
      return [key, undefined];
    }
    if ('value' in binding) {
      return [key, { value: binding['value'] as TmJson }];
    }
    const name = (typeof binding['parameter'] === 'string' ? binding['parameter'] : key).toLowerCase();
    return [key, declared.find((candidate) => candidate.key.toLowerCase() === name)];
  });
}

/**
 * Resolves the arguments a report widget sends: each parameter the report
 * declares takes, in order, the widget's explicit binding (`{ value }` sends
 * the fixed value, a fixed `null` included; `{ parameter }` takes that
 * dashboard parameter; `{ unbound: true }` sends nothing), else the dashboard
 * parameter of the same key, else nothing, so the report applies its own
 * default. A dashboard parameter gives its supplied value, or nothing while
 * it is unset; an unset required one makes the widget wait.
 *
 * @param reportParameters - The report's declared parameters.
 * @param settings - The widget's settings, which hold its `bindings`.
 * @param declared - The dashboard's parameters.
 * @param args - The supplied dashboard arguments.
 * @returns The arguments to send, and the dashboard parameter the widget waits for.
 *
 * @example
 * ```ts
 * const bound = tmBindWidgetArguments([{ key: 'Year', required: true }], null, [{ key: 'Year', type: 'Numeric' }], { Year: 2026 });
 * // bound.args is { Year: 2026 }; bound.waitingFor is null
 * ```
 */
export function tmBindWidgetArguments(
  reportParameters: readonly { readonly key: string; readonly required?: boolean }[],
  settings: TmJson | null,
  declared: readonly TmDashboardParameter[],
  args: TmReportArgs,
): TmBoundArguments {
  const sent: Record<string, TmJson> = {};
  let waitingFor: string | null = null;
  for (const [key, source] of ɵtmWidgetSources(reportParameters, settings, declared)) {
    if (source === undefined) {
      continue;
    }
    if ('value' in source) {
      sent[key] = source.value;
      continue;
    }
    // --- The dashboard parameter's supplied value, or the wait for a required one ---
    const value = entryOf(args, source.key);
    if (value !== undefined && value !== null && value !== '') {
      sent[key] = value;
    } else if (source.required === true) {
      waitingFor ??= source.key;
    }
  }
  return { args: sent, waitingFor };
}
