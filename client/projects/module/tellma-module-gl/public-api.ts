/**
 * Public API Surface of @tellma/module-gl — the general ledger pack's client:
 * `tmGlFeature()`, the feature a distribution that composes the GL module
 * lists in `provideTellma`, with the launcher's Financials section and the
 * Centers page, and `tmGlCenters`, the centers' declaration, which a
 * distribution's override patches. The Centers page's layout and its field
 * group are in `@tellma/module-gl/centers`, which loads with the page.
 *
 * @packageDocumentation
 */

// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

export { tmGlCenters, tmGlFeature } from './src/tm-gl-feature';
