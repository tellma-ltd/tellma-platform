// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { InjectionToken } from '@angular/core';
import type { ɵTmChartEngineFactory } from './chart-plot';

// The engine's one way in: a dynamic import, so the bundler splits ECharts
// and the adapter into their own chunk, which loads with the page's first
// plot. A token rather than a bare import() lets the chart's tests stand in
// a loader that fails, throws or never settles. Its description is for
// development only, as Angular's own tokens' are: the production build
// drops it, and the entry point's export carries its name.

/** Angular's development-mode flag, which a production build defines as false. */
declare const ngDevMode: unknown;

/**
 * Loads the engine chunk and resolves to its instance factory. The default
 * imports the chart's adapter; only tests provide another. A host that
 * knows a chart is coming calls it ahead of the chart, so the engine loads
 * beside the chart's data; the module loads once either way.
 */
export const ɵTM_CHART_ENGINE = new InjectionToken<() => Promise<ɵTmChartEngineFactory>>(
  typeof ngDevMode !== 'undefined' && ngDevMode ? 'ɵTM_CHART_ENGINE' : '',
  {
    providedIn: 'root',
    factory: () => () => import('./chart-engine').then((chunk) => chunk.ɵtmCreateChartEngine),
  },
);
