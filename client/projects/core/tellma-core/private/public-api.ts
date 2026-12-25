/**
 * Public API Surface of @tellma/core/private — wiring shared by the
 * platform's own packages and entry points.
 *
 * This entry point is importable but carries NO stability guarantees: its
 * surface is excluded from the API goldens and may change in any release
 * without notice. Application code never imports it, and the platform's lint
 * refuses it outside platform packages. It holds the keys an entity's own
 * actions register as page actions under, which the details page's actions
 * and the search page's selection bar share, and the names of a multilingual
 * group's slots, which the report studio, the reports and the dashboards
 * share.
 *
 * @packageDocumentation
 */

// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

export { ɵtmEntityActionId, ɵtmEntityActionLabelKey } from './src/tm-entity-action-keys';
export { ɵtmSlotName, type ɵTmSlotName } from './src/tm-slot-name';
