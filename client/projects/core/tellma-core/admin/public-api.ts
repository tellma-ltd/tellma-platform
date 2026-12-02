/**
 * Public API Surface of @tellma/core/admin — the stock admin pages' parts,
 * which the core feature's declarations load lazily: the five locale fields
 * (`tm-language-field`, `tm-calendar-field`, `tm-time-zone-field`,
 * `tm-region-field` and `tm-digits-field`), which offer only valid codes,
 * each in a details layout or standalone. It loads with the pages that show
 * them, never with the app's first frame.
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
