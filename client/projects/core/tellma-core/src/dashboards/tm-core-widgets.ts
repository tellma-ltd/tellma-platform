// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Type } from '@angular/core';

import type { TmStringsFeature } from '../app/tm-app-config';
import { ɵtmWithStrings } from '../l10n/tm-with-strings';
import { tmWidget, type TmWidgetTypeDeclaration } from './tm-widget';

// The widget types Core registers on the server, declared for the client
// (spec 0035 §4.2): each body lives in @tellma/core/dashboards, so the
// declaration carries only its loader. The server's registry and these keys
// must agree; the build's configuration check refuses a difference. The
// loader's specifier is cast so that the package build does not follow it:
// the dashboards entry point imports this one, and the build would report
// the import back as a cycle. The two assignment lists share one body,
// which reads its party from its widget type. The report widget's body is a
// chunk of its own, which the entry point loads on demand, so a grid of
// lists never downloads the report host.

/** What `@tellma/core/dashboards` holds for the core widget types' bodies. Internal. */
interface TmCoreWidgetBodies {
  /** Loads the body of `core.report`: a stored or a coded report. */
  ɵtmReportWidget(): Promise<Type<unknown>>;
  /** The body of `core.assignments-to-me` and `core.assignments-by-me`: the open assignments either way. */
  readonly ɵTmAssignmentsWidget: Type<unknown>;
  /** The body of `core.recents`: the pages the user last visited. */
  readonly ɵTmRecentsWidget: Type<unknown>;
}

/** A loader of a widget's body, with the dashboards' strings and those of the other features the body shows. */
const tmWidgetPart =
  (pick: (bodies: TmCoreWidgetBodies) => Type<unknown> | Promise<Type<unknown>>, ...features: readonly TmStringsFeature[]) =>
  (): Promise<Type<unknown>> =>
    ɵtmWithStrings(() => (import('@tellma/core/dashboards' as string) as Promise<TmCoreWidgetBodies>).then(pick), 'dashboards', ...features);

/** The widget types of the platform's implicit `core` feature. */
export const TM_CORE_WIDGETS: readonly TmWidgetTypeDeclaration[] = [
  // The open assignments waiting on the user, first on the home page.
  tmWidget('core.assignments-to-me', {
    labelKey: 'tm.dashboard.toMe.title',
    icon: 'inbox',
    component: tmWidgetPart((m) => m.ɵTmAssignmentsWidget, 'attention'),
    defaultSize: { w: 7, h: 9 },
    minSize: { w: 4, h: 5 },
  }),
  // The open assignments the user handed to others, under them.
  tmWidget('core.assignments-by-me', {
    labelKey: 'tm.dashboard.byMe.title',
    icon: 'send',
    component: tmWidgetPart((m) => m.ɵTmAssignmentsWidget, 'attention'),
    defaultSize: { w: 7, h: 9 },
    minSize: { w: 4, h: 5 },
  }),
  // The recently visited pages, beside the assignment lists.
  tmWidget('core.recents', {
    labelKey: 'tm.dashboard.recents.title',
    icon: 'history',
    component: tmWidgetPart((m) => m.ɵTmRecentsWidget),
    defaultSize: { w: 5, h: 9 },
    minSize: { w: 3, h: 4 },
  }),
  // A stored or a coded report, the one type that shows a report, with a status line.
  tmWidget('core.report', {
    labelKey: 'tm.dashboard.report.title',
    icon: 'chart-column',
    component: tmWidgetPart((m) => m.ɵtmReportWidget(), 'reports'),
    defaultSize: { w: 6, h: 9 },
    minSize: { w: 3, h: 5 },
    status: true,
  }),
];
