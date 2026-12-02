// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TmLocalization } from '@tellma/core';

// The English strings of the stock admin pages that ship with
// @tellma/core/admin, registered when its first component is created: the
// locale fields' names and their default option, under `tm.admin.locale`
// (spec 0032 §4.2), and the numbering systems' names, under `tm.digits`. The
// launcher's and the page titles' strings under `tm.admin` are the
// primary's, since the first frame reads them. A language's table that holds
// a key wins over them.

/** The stock admin pages' English strings, under `tm.admin`. */
export const TM_ADMIN_STRINGS_EN = {
  /** The locale fields. */
  locale: {
    // A standalone field's label.
    language: 'Language',
    calendar: 'Calendar',
    timeZone: 'Time zone',
    region: 'Region',
    digits: 'Digits',
    // The first option of a nullable field, naming the value it falls back to, or not when it is unknown.
    tenantDefault: 'Tenant default ({value})',
    tenantDefaultUnknown: 'Tenant default',
  },
} as const;

/** The numbering systems' names, under `tm.digits`, by their Unicode name. */
export const TM_DIGITS_STRINGS_EN = {
  latn: 'Latin',
  arab: 'Arabic-Indic',
  arabext: 'Extended Arabic-Indic',
  deva: 'Devanagari',
} as const;

/**
 * Registers the stock admin pages' strings, once per app; a later call does nothing.
 *
 * @param l10n - The app's localization.
 */
export function tmRegisterAdminStrings(l10n: TmLocalization): void {
  l10n.ɵregisterStrings('admin', TM_ADMIN_STRINGS_EN);
  l10n.ɵregisterStrings('digits', TM_DIGITS_STRINGS_EN);
}
