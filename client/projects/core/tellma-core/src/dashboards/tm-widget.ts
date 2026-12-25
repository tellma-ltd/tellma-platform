// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmMarkDeclaration } from '../declarations/tm-declaration-registry';
import type { TmLazyComponent, TmSecurableRef } from '../declarations/tm-declaration-types';
import type { TmJson } from '../json/tm-json';
import type { TmReportKind, TmReportParameter } from '../reports/tm-coded-report';
import type { TmReportRef } from '../reports/tm-report-ref';

// The client half of a dashboard widget type (spec 0035 §4.3). The server
// registers each type's key and validates its settings; the client declares
// how the type renders. The build fails when the two sides disagree.

/** A tile's size on the dashboard grid. */
export interface TmWidgetSize {
  /** The width, in columns from 1 to 12. */
  readonly w: number;
  /** The height, in rows from 1 to 24. */
  readonly h: number;
}

/** How a widget type renders and how the gallery offers it. */
export interface TmWidgetDefinition {
  /** The string key of the gallery entry and the default tile title. */
  readonly labelKey: string;
  /** The string key of the gallery entry's second line. */
  readonly descriptionKey?: string;
  /** A registered icon name. */
  readonly icon: string;
  /** The tile's body. */
  readonly component: TmLazyComponent;
  /** The settings editor, in edit mode; absent when the type has no settings. */
  readonly settingsEditor?: TmLazyComponent;
  /** The size of a newly added tile. */
  readonly defaultSize: TmWidgetSize;
  /** The smallest size the editor allows. */
  readonly minSize: TmWidgetSize;
  /** The permission the tile requires; without it the tile is denied and absent from the gallery. */
  readonly requires?: TmSecurableRef;
  /** Whether the tile shows the status line; default `false`. */
  readonly status?: boolean;
}

/**
 * One widget type's declaration: its key, and the members a feature set. It
 * is frozen, and the merge rule patches it member by member.
 */
export interface TmWidgetTypeDeclaration {
  /** The widget type's key, such as `acme.cash-position`. */
  readonly key: string;
  /** The members the feature set. */
  readonly [member: string]: unknown;
}

/**
 * A text in the three content slots, in the order the tenant's settings
 * name them; `null` where a slot has no text.
 */
export type TmTextSlots = readonly [string | null, string | null, string | null];

/**
 * One widget on a dashboard grid: a stored row's or a code-defined one,
 * such as the home page's. Its position and size are in grid cells, `x`
 * counting columns from the inline-start edge, so a layout is
 * direction-neutral.
 */
export interface TmDashboardWidgetModel {
  /** The tile's identity on its grid: `w42` for stored row 42, or a code key such as `home.recents`. */
  readonly key: string;
  /** The widget type's key, such as `core.recents`. */
  readonly type: string;
  /** The report a `core.report` widget shows: a stored one by id, or a coded one by key. */
  readonly report?: TmReportRef;
  /** The widget's own title, in the content slots; absent when it has none. */
  readonly title?: TmTextSlots;
  /** The string key of a code-defined widget's title. */
  readonly titleKey?: string;
  /** The widget's own description, in the content slots; absent when it has none. */
  readonly description?: TmTextSlots;
  /** The string key of a code-defined widget's description. */
  readonly descriptionKey?: string;
  /** The first column, from 0 at the inline-start edge. */
  readonly x: number;
  /** The first row, from 0 at the top. */
  readonly y: number;
  /** The width, in columns from 1 to 12. */
  readonly w: number;
  /** The height, in rows from 1 to 24. */
  readonly h: number;
  /** The widget's own refresh interval in minutes; `null` or absent: the dashboard's. */
  readonly refreshMinutes?: number | null;
  /** The type's settings, parsed. */
  readonly settings?: TmJson;
}

/**
 * One input a stored dashboard declares, shown in its parameter bar: a
 * report parameter's shape without a default, since a dashboard parameter
 * is either supplied or unset, and unset sends nothing.
 */
export type TmDashboardParameter = Omit<TmReportParameter, 'default' | 'hasDefault' | 'integer'>;

/**
 * What a stored report on a dashboard is, as the dashboard's read returns
 * it: read without the reports' own access filter, since reading the
 * dashboard authorizes it.
 */
export interface TmWidgetReportSummary {
  /** The report's id. */
  readonly id: number;
  /** The title in content slot 1. */
  readonly title1: string;
  /** The title in content slot 2. */
  readonly title2?: string | null;
  /** The title in content slot 3. */
  readonly title3?: string | null;
  /** The description in content slot 1. */
  readonly description1?: string | null;
  /** The description in content slot 2. */
  readonly description2?: string | null;
  /** The description in content slot 3. */
  readonly description3?: string | null;
  /** The kind of the report's output. */
  readonly kind: TmReportKind;
  /** The entity the report reads. */
  readonly root: string;
  /** The parameters a run of the report binds, in its document's order. */
  readonly parameters: readonly TmReportParameter[];
  /** Whether the report shows on the reports page by default. */
  readonly isActive: boolean;
  /** Whether the caller reads the report directly, so it can be opened on its own. */
  readonly readable: boolean;
}

/** What the caller may see of one widget of a stored dashboard. */
export interface TmDashboardWidgetView {
  /** The widget's id. */
  readonly widgetId: number;
  /** For a stored report's widget, the permission the caller lacks to read its data; `null` when it may, and for any other widget. */
  readonly missingAccess: { readonly resource: string; readonly action: string } | null;
  /** The stored report the widget shows; `null` for any other widget. */
  readonly report: TmWidgetReportSummary | null;
}

/**
 * The `view` extra of a dashboard's read: which widgets the caller may see,
 * and what each stored report a widget shows is, before any widget runs.
 */
export interface TmDashboardView {
  /** One entry per widget, by dashboard, then by widget id. */
  readonly widgets: readonly TmDashboardWidgetView[];
}

/**
 * Declares how the widget type the server registers under `key` renders.
 * Listed in a feature's `widgets`, it adds the type; listed in a later
 * feature's `overrides`, it patches the earlier declaration member by member.
 *
 * @param key - The widget type's key, as the server registers it.
 * @param definition - How the type renders.
 * @returns The frozen declaration.
 *
 * @example
 * ```ts
 * export const cashPosition = tmWidget('acme.cash-position', {
 *   labelKey: 'Acme_Widget_CashPosition', icon: 'wallet', status: true,
 *   component: () => import('./cash-position'),
 *   defaultSize: { w: 4, h: 4 }, minSize: { w: 3, h: 3 },
 * });
 * ```
 */
export function tmWidget(key: string, definition: TmWidgetDefinition): TmWidgetTypeDeclaration {
  return tmMarkDeclaration(Object.freeze({ ...definition, key }), 'widget');
}
