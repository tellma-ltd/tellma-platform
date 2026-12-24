/**
 * Public API Surface of @tellma/core/errors — error presentation: the one
 * table that turns an API error into what the user sees, the inline error
 * state a page renders for a failed read, the shared dialogs a failed write
 * or action shows, the step-up question, and the handling of a tenant that
 * is gone or suspended. The app loads it when it first needs it.
 *
 * @packageDocumentation
 */

// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

export { TmErrorPresenter } from './src/tm-error-presenter';
// The route's client-outdated state, which the primary renders; not for app code.
export { tmClientOutdatedState as ɵtmClientOutdatedState } from './src/tm-error-presenter';
// Reload from the toast of a press whose code an update removed, which the primary shows; not for app code.
export { tmUpdateToast as ɵtmUpdateToast } from './src/tm-update-toast';
export { TmErrorState } from './src/tm-error-state';
export type { TmErrorAction, TmErrorContext, TmErrorView } from './src/tm-error-view';
// The page behind the error views' Reload, which a test replaces, and Reload itself,
// which the shell's About dialog shares; not for app code.
export {
  TM_RELOAD_HOST as ɵTM_RELOAD_HOST,
  TmErrorUpdates as ɵTmErrorUpdates,
  type TmReloadHost as ɵTmReloadHost,
} from './src/tm-error-updates';
