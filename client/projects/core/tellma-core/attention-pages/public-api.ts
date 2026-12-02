/**
 * Public API Surface of @tellma/core/attention-pages — the attention pages'
 * bodies: the Notifications section of My settings
 * (`tm-notification-settings`), which edits the signed-in user's or another
 * user's arrival pop-ups and notification channels and saves every change
 * itself, and its page (`tm-notification-settings-page`), which the hub
 * renders and which publishes the section's page context; and, for the
 * core feature's declarations alone, the Notifications, Assignments and
 * Jobs pages' cells, the job details layout and the notification open
 * route's page. It loads with the pages that show it, never with the app's
 * first frame.
 *
 * @packageDocumentation
 */

// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

export { TmNotificationSettings } from './src/tm-notification-settings';
export { TmNotificationSettingsPage } from './src/tm-notification-settings-page';
export {
  type TmNotificationPreference,
  type TmNotificationSettingsUser,
  type TmTestNotificationResult,
} from './src/tm-notification-settings-model';

// --- Internal: what the core feature's attention page declarations load ---
export { TmNotificationTextCell as ɵTmNotificationTextCell } from './src/tm-notification-text-cell';
export { TmAssignmentTargetCell as ɵTmAssignmentTargetCell } from './src/tm-assignment-target-cell';
export { TmJobLabelCell as ɵTmJobLabelCell } from './src/tm-job-label-cell';
export { TmJobProgressCell as ɵTmJobProgressCell } from './src/tm-job-progress-cell';
export { TmJobDetails as ɵTmJobDetails } from './src/tm-job-details';
export { TmNotificationOpenPage as ɵTmNotificationOpenPage } from './src/tm-notification-open-page';
