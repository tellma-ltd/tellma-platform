/**
 * Public API Surface of @tellma/core/details — an entity record's details
 * page: the routed host that reads, views, edits and creates the record,
 * the source page over any other source, the context a layout reads with
 * `injectTmDetails()`, the layout kit a layout is written in, the
 * validation schema every record's form gets, and the page action bar that
 * ends a page hatch's compact header. It loads with the first
 * details route; the edit controls load on the first edit, a child grid's
 * grid once it nears the viewport, the pager as a search page opens a
 * record, and the entity picker's Create and Edit page when a
 * picker opens it.
 *
 * @packageDocumentation
 */

// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// --- The routed host, the source page, and the loader of the picker's Create and Edit page ---
export { TmDetailsHost, ɵtmDetailsPickerPage } from './src/tm-details-host';
export { TmDetailsPage } from './src/tm-details-page';

// --- The pager's loader, which the search page calls as it opens a row ---
export { ɵtmDetailsPagingLoader } from './src/tm-details-controller';

// --- The page's action bar, which the compact header ends with, and a page outside the host renders too ---
export { TmPageActionBar } from './src/tm-page-action-bar';
export { ɵTM_PAGE_ACTION_BAR_HOST, type ɵTmPageActionBarHost } from './src/tm-page-action-bar-host';

// --- The record's context, as its layout sees it ---
export {
  injectTmDetails,
  TM_DETAILS_CONTEXT as ɵTM_DETAILS_CONTEXT,
  type TmDetailsCollectionRef,
  type TmDetailsContext,
  type TmDetailsCrumb,
  type TmDetailsEditOptions,
  type TmDetailsFieldRef,
  type TmDetailsHeldCell,
  type TmDetailsMode,
  type TmDetailsRefreshOptions,
  type TmDetailsStatus,
  type TmDetailsUpdateOptions,
  type TmRelated,
} from './src/tm-details-context';

// --- The layout kit ---
export { TmDetailsKit } from './src/tm-details-kit';
export { TmDetailsCard, TmDetailsCardSection } from './src/tm-details-card';
export { TmField, type TmFieldEditContext, TmFieldEdit, TmFieldView, type TmFieldViewContext, ɵtmFieldEditorLoader } from './src/tm-field';
export { TmFieldGroup } from './src/tm-field-group';
export { TmChildGrid } from './src/tm-child-grid';
export { ɵtmGridCells } from './src/tm-details-grid-cells';
export { TmChildFiles } from './src/tm-child-files';
export { TmDetailsTab, TmDetailsTabContent, TmDetailsTabs } from './src/tm-details-tabs';
export { TM_DETAILS_SCOPE as ɵTM_DETAILS_SCOPE, TmDetailsScope as ɵTmDetailsScope, ɵtmElementShown } from './src/tm-details-scope';
export { TmDetailsAside, ɵTmDetailsAsideContent } from './src/tm-details-aside';
export { TmDetailsAudit } from './src/tm-details-audit';
export { TmDetailsExtra, type TmDetailsExtraContext, TmDetailsHeaderBand, ɵTmDetailsHeaderEnd, TmDetailsTitleExtra } from './src/tm-details-extra';

// --- Validation ---
export {
  tmDetailsPlatformSchema,
  type TmDetailsSchemaOptions,
  type TmDetailsServerError,
  ɵtmDetailsNodeAt,
} from './src/tm-details-schema';

// --- The editor's parts: the leave guard, and the dialogs, which load on first use ---
export { tmLeaveGuard, type TmLeaveGuardCheck } from './src/tm-leave-guard';
export { type TmConflictInfo, TmDetailsDialogs } from './src/tm-details-dialogs';

// --- Sources ---
export {
  type TmDetailsAbilities,
  type TmDetailsChange,
  type TmDetailsReadOptions,
  type TmDetailsRecord,
  type TmDetailsResumed,
  type TmDetailsSource,
  tmEntitySource,
  type TmValidationProblem,
} from './src/tm-details-source';

// --- Internal: the record's state and the model rules, for the testing package ---
export {
  TM_DETAILS_RECORD as ɵTM_DETAILS_RECORD,
  type TmDetailsHostView as ɵTmDetailsHostView,
  TmDetailsRecordState as ɵTmDetailsRecordState,
} from './src/tm-details-record';
export { tmDetailsComplete as ɵtmDetailsComplete, tmDetailsCreateModel as ɵtmDetailsCreateModel } from './src/tm-details-model';
