/**
 * Public API Surface of @tellma/core-ui/grid-engine — the headless grid
 * engine: navigation, selection, editing state, clipboard serialization and
 * paste shaping, undo/redo, and tree flattening as pure signal-driven
 * classes. No DOM, no dependency injection, no components (enforced by
 * lint), so every behavior is unit-testable without a browser harness and
 * the rendering layer stays a thin shell.
 *
 * @packageDocumentation
 */

// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.
export * from './tm-grid-types';
export * from './tm-grid-host';
export * from './tm-grid-windowing';
export * from './tm-grid-data-model';
export * from './tm-grid-cell-annotations';
export * from './tm-grid-nav';
export * from './tm-grid-selection';
export * from './tm-grid-history';
export * from './tm-grid-edit-state';
export * from './tm-grid-clipboard-serialize';
export * from './tm-grid-paste-source';
export * from './tm-grid-clipboard';
export * from './tm-grid-engine';
// The tree resolution, for list components outside the grid that show the
// same flat adjacency-list rows as a tree (the tiles' tree mode,
// TmTilesTree); not public API.
export {
  tmFlattenVisible as ɵtmFlattenVisible,
  tmResolveTree as ɵtmResolveTree,
  type TmTreeIrregularity as ɵTmTreeIrregularity,
  type TmTreeNode as ɵTmTreeNode,
  type TmTreeStructure as ɵTmTreeStructure,
} from './tm-grid-tree-flatten';
// Element reuse for windowed lists (the data grid's rows, the pivot's rows
// and columns); not public API.
export { tmAssignSlots as ɵtmAssignSlots } from './tm-grid-slots';
