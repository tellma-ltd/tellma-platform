/**
 * Public API Surface of @tellma/core-testing — test providers, fakes and
 * component harnesses for apps built on @tellma/core. Its `/e2e` entry
 * point holds the Playwright helpers, and runs in Node.
 *
 * @packageDocumentation
 */

// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

export { provideTellmaTesting } from './src/provide-tellma-testing';
export { provideTellmaStateTesting } from './src/provide-tellma-state-testing';
export { TmChildGridHarness, type TmChildGridHarnessFilters, type TmChildGridState } from './src/tm-child-grid-harness';
export { TmColumnEditorHarness } from './src/tm-column-editor-harness';
export { TmColumnFilterHarness } from './src/tm-column-filter-harness';
export { TmImportDialogHarness, type TmImportDialogColumn, type TmImportDialogStep } from './src/tm-import-dialog-harness';
export { TmImportResultHarness, type TmImportResultLine } from './src/tm-import-result-harness';
export { type TmDetailsPageButton, TmDetailsPageHarness } from './src/tm-details-page-harness';
export { TmDetailsSummaryHarness, TmDetailsSummaryItemHarness } from './src/tm-details-summary-harness';
export { TmPageActionBarHarness } from './src/tm-page-action-bar-harness';
export { type TmDiagnosticsPanelButton, TmDiagnosticsPanelHarness, TmSupportOfflineHarness } from './src/tm-diagnostics-panel-harness';
export { type TmSupportDialogAlert, TmSupportDialogHarness, type TmSupportDialogState } from './src/tm-support-dialog-harness';
export { TmEntityFieldHarness, TmEntityMultiFieldHarness } from './src/tm-entity-field-harness';
export {
  type TmMembershipErrorCell,
  TmMembershipsHarness,
  type TmMembershipWindowChoice,
  TmMembershipWindowEditorHarness,
} from './src/tm-memberships-harness';
export { TmExpressionEditorHarness, type TmExpressionEditorChip } from './src/tm-expression-editor-harness';
export {
  type TmPermissionErrorCell,
  type TmPermissionsColumn,
  TmPermissionsEditorHarness,
  TmRoleMembersHarness,
} from './src/tm-permissions-editor-harness';
export {
  type TmAccessEveryone,
  type TmAccessHolder,
  TmAccessPageHarness,
  type TmUserAccessFilter,
  TmUserAccessHarness,
  TmUserAccessReasonHarness,
  TmUserAccessRowHarness,
  type TmUserAccessRowHarnessFilters,
} from './src/tm-access-harness';
export { type TmFieldGeometry, TmFieldHarness, type TmFieldHarnessFilters, type TmFieldMode } from './src/tm-field-harness';
export {
  type TmDashboardBox,
  TmDashboardGridHarness,
  TmDashboardTileHarness,
  type TmDashboardTileHarnessFilters,
  type TmDashboardTilePlacement,
} from './src/tm-dashboard-grid-harness';
export {
  TmDashboardEditorHarness,
  TmDashboardEditorTileHarness,
  type TmDashboardEditorTileHarnessFilters,
  TmDashboardGalleryHarness,
  type TmDashboardGripKey,
  TmDashboardSettingsHarness,
  TmWidgetDialogHarness,
} from './src/tm-dashboard-editor-harness';
export { TmDashboardPageHarness, type TmDashboardPageView } from './src/tm-dashboard-page-harness';
export { type TmFakeDashboard, type TmFakeDashboardOptions, tmFakeDashboard } from './src/tm-fake-dashboard';
export { type TmFakeDetails, type TmFakeDetailsCall, type TmFakeDetailsOptions, tmFakeDetails } from './src/tm-fake-details';
export { type TmFakeSettingsDetailsOptions, type TmFakeSettingsDetailsView, tmFakeSettingsDetails } from './src/tm-fake-settings-details';
export { tmFakeAssignmentsSummary, tmFakeInboxSummary } from './src/tm-fake-attention';
export { TmBannerHostHarness } from './src/tm-banner-host-harness';
export { TmReportHostHarness, type TmReportHostFooter, type TmReportHostView } from './src/tm-report-host-harness';
export {
  TmReportStudioHarness,
  type TmReportStudioColumn,
  TmReportStudioItemHarness,
  type TmReportStudioItemSelect,
  type TmReportStudioItemSwitch,
  type TmReportStudioList,
} from './src/tm-report-studio-harness';
export {
  type TmShareDialogState,
  TmShareDialogHarness,
  TmShareGrantHarness,
  type TmShareGrantRow,
  type TmShareMemberRow,
} from './src/tm-share-dialog-harness';
export {
  tmReportResultFixture,
  type TmReportFixtureColumn,
  type TmReportResultFixtureOptions,
} from './src/tm-report-result-fixture';
export {
  TmAttentionPanelHarness,
  TmBellPanelHarness,
  type TmBellPanelJob,
  type TmBellPanelNotification,
  TmTrayPanelHarness,
  type TmTrayPanelRow,
} from './src/tm-attention-panel-harness';
export { TmFakeApi, type TmFakeApiCall, type TmFakeApiCallKind, type TmFakeApiResponder } from './src/tm-fake-api';
export { TmFakeClientCache, type TmFakeClientCacheSweep } from './src/tm-fake-client-cache';
export { TmFakeDiscover, type TmFakeDiscoverAnswer } from './src/tm-fake-discover';
export {
  type TmFakeDisplayMedia,
  type TmFakeDisplayMediaOptions,
  type TmFakeDisplayMediaOutcome,
  tmFakeDisplayMedia,
} from './src/tm-fake-display-media';
export { TmFakeHub, TmFakeHubConnection } from './src/tm-fake-hub';
export { TmFakeLocks } from './src/tm-fake-locks';
export { TmFakeSession, tmTestProfile } from './src/tm-fake-session';
export { TmFakeTabBus } from './src/tm-fake-tab-bus';
export { TmFakeTelemetry } from './src/tm-fake-telemetry';
export {
  TmLauncherGroupHarness,
  type TmLauncherGroupHarnessFilters,
  type TmLauncherGroupKind,
  TmLauncherHarness,
  TmLauncherOptionHarness,
  type TmLauncherOptionHarnessFilters,
  type TmLauncherSurfaceKind,
} from './src/tm-launcher-harness';
export { TmHomePageHarness, type TmHomePageView } from './src/tm-home-page-harness';
export {
  type TmNotificationCellKind,
  type TmNotificationCellState,
  TmNotificationSettingsHarness,
  type TmNotificationTestRowState,
} from './src/tm-notification-settings-harness';
export { TmPageContextHarness } from './src/tm-page-context-harness';
export { TmPathPickerHarness } from './src/tm-path-picker-harness';
export {
  TmPinnedBarChipHarness,
  type TmPinnedBarChipHarnessFilters,
  type TmPinnedBarChipKind,
  type TmPinnedBarControl,
  TmPinnedBarHarness,
} from './src/tm-pinned-bar-harness';
export { TmSearchFiltersHarness } from './src/tm-search-filters-harness';
export { TmSearchPageHarness, type TmSearchPageCreate } from './src/tm-search-page-harness';
export { TmSettingFieldHarness, type TmSettingFieldHarnessFilters, TmSettingsPageHarness } from './src/tm-settings-page-harness';
export { TmSessionMenuHarness, type TmSessionMenuTenantCard } from './src/tm-session-menu-harness';
export { TmTenantPickerHarness, type TmTenantPickerName, TmTenantPickerRowHarness } from './src/tm-tenant-picker-harness';
export {
  TmTenantShellHarness,
  type TmTenantShellLauncherControl,
  type TmTenantShellMain,
  type TmTenantShellSlot,
} from './src/tm-tenant-shell-harness';
export { tmTestEntities, type TmTestEntities, type TmTestEntitiesOptions, type TmTestEntityRecording } from './src/tm-test-entities';
export { tmTestEntitiesChunk, tmTestMetadata } from './src/tm-test-metadata';
export { tmTestShellSlot, TmTestShellSlotPanel, type TmTestShellSlotOptions } from './src/tm-test-shell-slot';
export { tmWarmTenant, type TmWarmTenantOptions } from './src/tm-warm-tenant';
