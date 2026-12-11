// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject } from '@angular/core';
import {
  TM_APP_DECLARATIONS,
  TmLocalization,
  TmPermissions,
  type TmDashboardWidgetView,
  type TmDashboardWidgetModel,
  type TmSecurableRef,
  type TmTextSlots,
  type TmWidgetDefinition,
  type TmWidgetTypeDeclaration,
} from '@tellma/core';

import type { TmTileReport } from './tm-dashboard-context';
import { ɵtmWidgetInvalid } from './tm-dashboard-model';
import type { TmTileModel } from './tm-dashboard-tile';
import type { TmTileList } from './tm-list-tiles';

// What a widget's tile shows in the dashboard editor, resolved against
// the app's declarations (spec 0035 §6.2, §8.4, §9.1): a type no
// declaration knows renders "not available", and one whose permission the
// user lacks is denied. A report widget resolves its report too: a stored
// one from the dashboard's `view`, which names the permission a denied tile
// lacks and the report's title and parameters, or from the report the
// gallery picked; a coded one from the app's coded reports, whose securable
// the user must hold. It is the grid's resolution, kept in step with
// TmDashboardGrid's: the grid keeps its own copy, since sharing this one
// with it weighed on the dashboards entry point's first load, which the
// editor must not add to.

/**
 * Resolves a widget into the tile that shows it.
 *
 * @param widget - The widget.
 * @param entry - A stored report tile's entry of the dashboard's `view` extra, by the tile's key.
 * @param refreshMinutes - The dashboard's interval, which a widget with none of its own takes.
 * @param list - A built-in list type's count and "View all", read only for a tile that shows.
 * @param hide - Whether a denied tile leaves the grid rather than show its lock.
 * @param edit - Whether the tile is edited, where a list type shows its description too.
 * @returns The tile; `null` for a denied tile that leaves the grid.
 */
export type ɵTmTileResolve = (
  widget: TmDashboardWidgetModel,
  entry: (key: string) => TmDashboardWidgetView | undefined,
  refreshMinutes: number | null,
  list: () => TmTileList | null,
  hide: boolean,
  edit?: boolean,
) => TmTileModel | null;

/**
 * The resolver of widgets into tiles, against the app's declarations, the
 * user's permissions and the active content slot. Internal: the dashboard
 * editor creates one in its injection context.
 *
 * @returns The resolver.
 */
export function ɵtmTileResolver(): ɵTmTileResolve {
  const l10n = inject(TmLocalization);
  const permissions = inject(TmPermissions);
  const declarations = inject(TM_APP_DECLARATIONS);
  const types = new Map(declarations.widgets.map((declaration) => [declaration.key, declaration as TmWidgetTypeDeclaration & Partial<TmWidgetDefinition>]));

  // The permission a tile requires, when the user lacks it; `null` when the user holds it, or none is required.
  const lacks = (requires: TmSecurableRef | undefined): TmSecurableRef | null =>
    requires !== undefined && !permissions.can(requires[0], requires[1])() ? requires : null;

  // A text a widget carries: its own content slots, the active slot else slot 1, else its string key's text.
  const text = (slots: TmTextSlots | undefined, key: string | undefined): string | null =>
    (slots && ((slots[l10n.contentSlot() - 1] ?? '').trim() || (slots[0] ?? '').trim())) || (key === undefined ? null : l10n.ɵtext(key)());

  // A report widget's report, the permission it lacks and its title: a stored one from the dashboard's
  // `view`, matched by the widget's key; a coded one from the app's coded reports, whose securable the user must hold.
  const report = (
    widget: TmDashboardWidgetModel,
    entry: (key: string) => TmDashboardWidgetView | undefined,
  ): { readonly report: TmTileReport | null; readonly denied: TmSecurableRef | null; readonly title: string | null } => {
    const ref = widget.report;
    if (ref !== undefined && 'id' in ref) {
      const found = entry(widget.key);
      const summary = found?.report ?? undefined;
      const missing = found?.missingAccess;
      return {
        report: { ref, parameters: summary?.parameters, openable: summary?.readable === true },
        // The server decides a stored report's access (spec 0035 §6.2).
        denied: missing ? [missing.resource, missing.action] : null,
        title: summary ? text([summary.title, summary.title2 ?? null, summary.title3 ?? null], undefined) : null,
      };
    }
    const coded = ref !== undefined && 'key' in ref ? declarations.reports.find((candidate) => candidate.key === ref.key) : undefined;
    return coded === undefined
      ? { report: null, denied: null, title: null }
      : { report: { ref: { key: coded.key }, parameters: coded.parameters, openable: true }, denied: lacks(coded.securable), title: text(undefined, coded.titleKey) };
  };

  return (widget, entry, refreshMinutes, list, hide, edit = false) => {
    // --- The type: its body, its header and its access ---
    const declaration = types.get(widget.type);
    const resolved = widget.type === 'core.report' ? report(widget, entry) : null;
    const denied = resolved?.denied ?? lacks(declaration?.requires);
    if (denied !== null && hide) {
      return null;
    }
    const lists = list();
    return {
      key: widget.key,
      type: widget.type,
      title: text(widget.title, widget.titleKey) ?? resolved?.title ?? text(undefined, declaration?.labelKey) ?? widget.type,
      description: lists === null || edit ? text(widget.description, widget.descriptionKey) : null,
      // A widget whose settings do not parse, and a report widget whose report is unknown, are not available.
      component: ɵtmWidgetInvalid(widget) || resolved?.report === null ? undefined : declaration?.component,
      denied,
      status: declaration?.status === true,
      list: lists,
      size: { w: widget.w, h: widget.h },
      settings: widget.settings ?? null,
      report: resolved?.report ?? null,
      refreshMinutes: widget.refreshMinutes ?? refreshMinutes,
    };
  };
}
