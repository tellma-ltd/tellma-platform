// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmJson, TmSettingKeyMetadata } from '@tellma/core';
import { tmTestMetadata } from '@tellma/core-testing';

import { tmSettingsChanges, type TmSettingsModel, tmSettingsErrorSegments } from './tm-settings-diff';
import { tmSettingsPatch, tmSettingsProblems, tmSettingsSaveFacts } from './tm-settings-save';

// The settings save's patch over the fixture's keys: typed members
// PascalCase in the field list and camelCase in the body with the typed
// row's stamp only beside them; entries with their own stamps, null for a
// key with no stored row; a value equal to its default sent as null, a
// secret only once replaced or cleared and never nulled for its default;
// the client checks; the closed facts a save reports to telemetry; and the
// validation paths mapped back onto the working copy.

/** The fixture's keys, by name. */
const KEYS: ReadonlyMap<string, TmSettingKeyMetadata> = new Map(tmTestMetadata().settingKeys.map((key) => [key.name, key]));

/** The typed row's stamp. */
const STAMP = '2026-10-01T08:00:00.0000000+00:00';

/** The stored prefix row's stamp. */
const PREFIX_STAMP = '2026-11-01T08:00:00.0000000+00:00';

/** A server copy: English, Riyadh, the prefix stored as `SI-`, every other key at its default. */
const BASE: TmSettingsModel = {
  name1: 'Acme Trading',
  name2: null,
  primaryLanguage: 'en',
  secondaryLanguage: null,
  primaryCalendar: 'gc',
  timeZone: 'Asia/Riyadh',
  region: null,
  digits: null,
  modifiedAt: STAMP,
  entries: {
    'core.general.shortCompanyName': null,
    'gl.posting.autoNumberOnPost': true,
    'gl.fiscalYearStartMonth': 1,
    'acme.invoicing.prefix': 'SI-',
    'acme.invoicing.padding': 5,
    'acme.sales.defaultCurrencyId': null,
    'acme.sales.allowedCustomerTypes': ['Retail', 'Corporate', 'Government'],
  },
  entryStamps: { 'acme.invoicing.prefix': PREFIX_STAMP },
};

/**
 * The base with typed members and entries changed.
 *
 * @param typed - The typed members that differ.
 * @param entries - The entries that differ.
 * @returns The working copy.
 */
function edit(typed: Partial<TmSettingsModel>, entries: Readonly<Record<string, TmJson>> = {}): TmSettingsModel {
  return { ...BASE, ...typed, entries: { ...BASE.entries, ...entries } };
}

/**
 * The patch of a working copy against the base, under Check.
 *
 * @param model - The working copy.
 * @returns The patch.
 */
function patch(model: TmSettingsModel): unknown {
  return tmSettingsPatch({ model, base: BASE, keys: KEYS, concurrency: 'Check' });
}

describe('the settings save patch', () => {
  it('sends nothing but the concurrency choice when nothing changed', () => {
    expect(patch(edit({}))).toEqual({ fields: [], concurrency: 'Check' });
    expect(tmSettingsChanges(edit({}), BASE, KEYS)).toEqual({ typed: [], entries: [] });
  });

  it("lists a typed member PascalCase, sends its camelCase value, and expects the typed row's stamp", () => {
    expect(patch(edit({ secondaryLanguage: 'ar', name2: 'أكمي' }))).toEqual({
      fields: ['Name2', 'SecondaryLanguage'],
      name2: 'أكمي',
      secondaryLanguage: 'ar',
      expectedModifiedAt: STAMP,
      concurrency: 'Check',
    });
    // A member the working copy lacks reads as null, as the base's null does.
    expect(patch(edit({ name3: undefined }))).toEqual({ fields: [], concurrency: 'Check' });
  });

  it("lists an entry under its dotted key with its own stamp, null for a key with no stored row, and no typed stamp", () => {
    expect(
      tmSettingsPatch({
        model: edit({}, { 'acme.invoicing.prefix': 'INV/', 'acme.invoicing.padding': 7 }),
        base: BASE,
        keys: KEYS,
        concurrency: 'Override',
      }),
    ).toEqual({
      fields: ['entries.acme.invoicing.prefix', 'entries.acme.invoicing.padding'],
      entries: { 'acme.invoicing.prefix': 'INV/', 'acme.invoicing.padding': 7 },
      expectedEntryStamps: { 'acme.invoicing.prefix': PREFIX_STAMP, 'acme.invoicing.padding': null },
      concurrency: 'Override',
    });
  });

  it("expects the stamps the working copy was read with, which a resumed draft keeps over its fresh base's", () => {
    const fresh: TmSettingsModel = { ...BASE, entryStamps: { 'acme.invoicing.prefix': '2026-12-01T08:00:00.0000000+00:00' } };
    expect(tmSettingsPatch({ model: edit({}, { 'acme.invoicing.prefix': 'SI/' }), base: fresh, keys: KEYS, concurrency: 'Check' })).toMatchObject({
      expectedEntryStamps: { 'acme.invoicing.prefix': PREFIX_STAMP },
    });
  });

  it('sends null for a value equal to its default, so the stored row is deleted', () => {
    expect(patch(edit({}, { 'acme.invoicing.prefix': 'INV-' }))).toEqual({
      fields: ['entries.acme.invoicing.prefix'],
      entries: { 'acme.invoicing.prefix': null },
      expectedEntryStamps: { 'acme.invoicing.prefix': PREFIX_STAMP },
      concurrency: 'Check',
    });
    // An array at its default, whatever its order, compares by canonical JSON.
    expect(patch(edit({}, { 'acme.sales.allowedCustomerTypes': ['Retail', 'Corporate'] }))).toMatchObject({
      entries: { 'acme.sales.allowedCustomerTypes': ['Retail', 'Corporate'] },
    });
  });

  it('lists a typed member and an entry together, in that order, with both stamps', () => {
    expect(patch(edit({ timeZone: 'Asia/Dubai' }, { 'gl.posting.autoNumberOnPost': false }))).toEqual({
      fields: ['TimeZone', 'entries.gl.posting.autoNumberOnPost'],
      timeZone: 'Asia/Dubai',
      entries: { 'gl.posting.autoNumberOnPost': false },
      expectedEntryStamps: { 'gl.posting.autoNumberOnPost': null },
      expectedModifiedAt: STAMP,
      concurrency: 'Check',
    });
  });

  it('lists a secret only once replaced or cleared, never nulled as its default, and an empty replacement not at all', () => {
    const secret = 'acme.integration.marminApiKey';
    expect(patch(edit({}))).toEqual({ fields: [], concurrency: 'Check' });
    expect(patch(edit({}, { [secret]: '' }))).toEqual({ fields: [], concurrency: 'Check' });
    expect(patch(edit({}, { [secret]: 'sk-new' }))).toEqual({
      fields: [`entries.${secret}`],
      entries: { [secret]: 'sk-new' },
      expectedEntryStamps: { [secret]: null },
      concurrency: 'Check',
    });
    // Cleared: null, which is also the secret's reported default, still travels as the clear it is.
    expect(patch(edit({}, { [secret]: null }))).toMatchObject({ fields: [`entries.${secret}`], entries: { [secret]: null } });
  });

  it('ignores an entry the working copy does not carry, such as one of a category the user may not read', () => {
    const entries = Object.fromEntries(Object.entries(BASE.entries).filter(([name]) => !name.startsWith('acme.sales.')));
    expect(patch({ ...BASE, entries })).toEqual({ fields: [], concurrency: 'Check' });
  });

  it('compares a decimal entry by number', () => {
    const keys = new Map([...KEYS, ['acme.sales.rate', { ...KEYS.get('acme.invoicing.padding')!, name: 'acme.sales.rate', valueType: 'Decimal' as const, defaultJson: '0' }]]);
    const base = { ...BASE, entries: { ...BASE.entries, 'acme.sales.rate': '1.5' } };
    expect(tmSettingsChanges({ ...base, entries: { ...base.entries, 'acme.sales.rate': '1.50' } }, base, keys).entries).toEqual([]);
    expect(tmSettingsChanges({ ...base, entries: { ...base.entries, 'acme.sales.rate': '1.51' } }, base, keys).entries).toEqual(['acme.sales.rate']);
  });
});

describe("the settings save's telemetry facts", () => {
  /**
   * The facts of a working copy's patch against the base.
   *
   * @param model - The working copy.
   * @returns The facts.
   */
  function facts(model: TmSettingsModel): ReturnType<typeof tmSettingsSaveFacts> {
    return tmSettingsSaveFacts(tmSettingsPatch({ model, base: BASE, keys: KEYS, concurrency: 'Check' }), KEYS);
  }

  it('counts the typed row as General, and says when a content language changes', () => {
    expect(facts(edit({ timeZone: 'Asia/Dubai' }, { 'core.general.shortCompanyName': 'Acme' }))).toEqual({ categories: '1', typed: true, languages: false });
    expect(facts(edit({ secondaryLanguage: 'ar' }))).toEqual({ categories: '1', typed: true, languages: true });
  });

  it('bands the categories a save touches', () => {
    expect(facts(edit({}, { 'acme.invoicing.prefix': 'X-', 'acme.invoicing.padding': 6 }))).toEqual({ categories: '1', typed: false, languages: false });
    expect(facts(edit({}, { 'acme.invoicing.prefix': 'X-', 'acme.sales.defaultCurrencyId': 3 }))).toEqual({ categories: '2-3', typed: false, languages: false });
    expect(
      facts(edit({ name1: 'Acme' }, { 'acme.invoicing.prefix': 'X-', 'acme.sales.defaultCurrencyId': 3, 'acme.integration.marminApiKey': 'k' })),
    ).toEqual({ categories: '4+', typed: true, languages: false });
  });
});

describe('the settings client checks', () => {
  it('refuses an empty value of a key that takes one, and a text editor whose text does not read', () => {
    expect(tmSettingsProblems(edit({}), KEYS)).toEqual([]);
    expect(
      tmSettingsProblems(
        edit({}, { 'acme.invoicing.padding': null, 'acme.invoicing.prefix': { $invalid: 'x' }, 'acme.sales.defaultCurrencyId': null }),
        KEYS,
      ),
    ).toEqual([
      { path: 'entries.acme.invoicing.prefix', code: 'Settings.EntryTypeMismatch' },
      { path: 'entries.acme.invoicing.padding', code: 'Required' },
    ]);
  });
});

describe('the settings error paths', () => {
  it("keeps an entry's dotted key whole, maps a typed member in either casing, and names nothing else", () => {
    expect(tmSettingsErrorSegments('entries.acme.invoicing.prefix')).toEqual(['entries', 'acme.invoicing.prefix']);
    expect(tmSettingsErrorSegments('PrimaryLanguage')).toEqual(['primaryLanguage']);
    expect(tmSettingsErrorSegments('timeZone')).toEqual(['timeZone']);
    expect(tmSettingsErrorSegments('entries.')).toBeNull();
    expect(tmSettingsErrorSegments('ExpectedModifiedAt')).toBeNull();
    expect(tmSettingsErrorSegments('Fields[0]')).toBeNull();
  });
});
