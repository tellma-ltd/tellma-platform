/**
 * Public API Surface of @tellma/core/admin — the stock admin pages' parts,
 * which the core feature's declarations load lazily: the five locale fields
 * (`tm-language-field`, `tm-calendar-field`, `tm-time-zone-field`,
 * `tm-region-field` and `tm-digits-field`), which offer only valid codes,
 * each in a details layout or standalone; and the user page, its layout
 * (`tm-user-details`), the parts a distribution's layout reuses
 * (`tm-user-fields`, `tm-user-tabs`, `tm-user-memberships`,
 * `tm-user-sign-in`, `tm-signature-field`) and the Invite and Issue
 * credentials and Preferences dialogs, each in a chunk of its own; the
 * Access tab (`tm-user-access`), what a user can do and why, which the
 * user page and the access page show; the access page (`TmAccessPage`),
 * who holds a permission and what a user can do; the role page, its
 * layout (`tm-role-details`) and the parts a distribution's layout reuses
 * (`tm-role-fields`, `tm-role-tabs`), whose permissions grid and members
 * list load in chunks of their own; and the settings page
 * (`TmSettingsPage`), its source and context, and the parts a feature's own
 * settings tab reuses (`tm-setting-field`, `tm-settings-category`); and
 * the My settings hub (`TmMeHub`), the user's own Profile source page
 * (`tmMeSource`, `tm-me-profile-layout`), Language & region, Display and
 * the Notifications section's frame, whose bodies load in chunks of their
 * own; the JSON text field (`tm-json-field`), which shows a JSON column
 * indented and edits it as mono text; the Exports and Imports pages'
 * Resource cell (`tm-entity-name-cell`), with their layouts, each in a
 * chunk of its own, the import's following its job while it runs; and the
 * Schedules and Outgoing emails pages' layouts and the schedules' Job cell,
 * each in a chunk of its own, the email's with its sandboxed body viewer.
 * It loads with the pages that show them, never with the app's first
 * frame.
 *
 * @packageDocumentation
 */

// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// --- The locale fields ---
export {
  TmCalendarField,
  TmDigitsField,
  TmLanguageField,
  ɵTmLocaleField,
  TmRegionField,
  TmTimeZoneField,
} from './src/locale/tm-locale-fields';
export type { TmCalendarScope, TmLanguageScope, TmRegionScope } from './src/locale/tm-locale-options';

// --- The user page: its layout, the parts a distribution's layout reuses, and the actions' dialogs ---
export { TmSignatureField } from './src/users/tm-signature-field';
export { TmUserDetails, TmUserFields, TmUserLocaleFields, TmUserStateBadge, TmUserTabs } from './src/users/tm-user-details';
export { TmUserMemberships } from './src/users/tm-user-memberships';
export { TmUserSignIn } from './src/users/tm-user-sign-in';
export { TmUserAccess } from './src/access/tm-user-access';
export { TmAccessPage } from './src/access/tm-access-page';
export { TM_ADMIN_DIALOGS as ɵTM_ADMIN_DIALOGS, type TmAdminDialogs as ɵTmAdminDialogs } from './src/tm-admin-dialogs';

// --- The role page: its layout and the parts a distribution's layout reuses ---
export { TmRoleDetails, TmRoleFields, TmRoleTabs } from './src/roles/tm-role-details';

// --- The settings page: its source, its context, and the parts a feature's own tab reuses ---
export { TmSettingField } from './src/settings/tm-setting-field';
export { TmSettingsCategory } from './src/settings/tm-settings-category';
export { injectTmSettings, type TmSettingsContext, ɵTmSettingsPageState } from './src/settings/tm-settings-context';
export { type TmSettingsModel, type TmSettingsPatch } from './src/settings/tm-settings-diff';
export { TmSettingsPage } from './src/settings/tm-settings-page';
export { tmSettingsSource, type TmSettingsDetailsWire as ɵTmSettingsDetailsWire, ɵtmSettingsRecord } from './src/settings/tm-settings-source';

// --- The JSON text field, which a layout reuses for any JSON column ---
export { TmJsonField } from './src/json/tm-json-field';

// --- The Schedules, Outgoing emails, Exports and Imports pages: the Resource cell, and the loaders of the layouts and the Job cell ---
export { TmEntityNameCell } from './src/transfers/tm-entity-name-cell';
export { TM_ADMIN_LAYOUTS as ɵTM_ADMIN_LAYOUTS, type TmAdminLayouts as ɵTmAdminLayouts } from './src/tm-admin-layouts';

// --- My settings: the hub, Profile's source and Profile's layout ---
export { TmMeHub } from './src/me/tm-me-hub';
export { TmMeProfileLayout } from './src/me/tm-me-profile-layout';
export { tmMeSource } from './src/me/tm-me-source';
