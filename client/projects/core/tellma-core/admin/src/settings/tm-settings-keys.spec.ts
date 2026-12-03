// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmSettingKeyMetadata } from '@tellma/core';
import { tmTestMetadata } from '@tellma/core-testing';

import {
  tmHumanizeName,
  tmSettingControl,
  tmSettingDescriptor,
  tmSettingEnumKey,
  tmSettingEquals,
  tmSettingFallbackLabel,
  tmSettingGroupKey,
  tmSettingGroups,
  tmSettingJsonText,
  tmSettingWide,
} from './tm-settings-keys';
import { tmSettingLinesText, tmSettingParseJson, tmSettingParseLines } from './tm-settings-text';

// The pure rules a settings tab renders a key by: the humanized fallback
// label, the value editor's type facts, the control per key shape, the
// cards (the untitled one first, then each group, declared or derived, in
// the order it first appears), the string keys of group titles and enum
// values, equality by number for decimals and longs, and the text areas of
// lists and JSON with their invalid marker.

/**
 * A key, with what a test states over a nullable server-only string.
 *
 * @param name - The key's name.
 * @param patch - What differs.
 * @returns The key.
 */
function key(name: string, patch: Partial<TmSettingKeyMetadata> = {}): TmSettingKeyMetadata {
  return {
    name,
    category: 'general',
    visibility: 'Server',
    valueType: 'String',
    isNullable: true,
    isArray: false,
    defaultJson: null,
    labelKey: `Setting_${name.replaceAll('.', '_')}`,
    ...patch,
  };
}

describe('the settings key rules', () => {
  // --- Labels ---

  it('humanizes a name as the server does when no pack holds the label', () => {
    expect(tmHumanizeName('autoNumberOnPost')).toBe('Auto number on post');
    expect(tmHumanizeName('defaultCurrencyId')).toBe('Default currency id');
    expect(tmHumanizeName('HTTPServer')).toBe('HTTP server');
    expect(tmHumanizeName('e-invoicing_v2')).toBe('E invoicing v2');
    expect(tmHumanizeName('invoicing')).toBe('Invoicing');
    expect(tmHumanizeName('vat2Rate')).toBe('Vat2 rate');
    expect(tmHumanizeName('')).toBe('');
    expect(tmSettingFallbackLabel(key('acme.sales.defaultCurrencyId'))).toBe('Default currency id');
  });

  it('names a group title and an enum value by their string keys', () => {
    expect(tmSettingGroupKey('gl', 'posting.numbers')).toBe('SettingGroup_gl_posting_numbers');
    expect(tmSettingEnumKey('acme.CustomerType', 'Retail')).toBe('Acme_CustomerType_Retail');
    expect(tmSettingEnumKey('Rank', 'High')).toBe('Rank_High');
  });

  // --- Type facts and controls ---

  it('gives each key shape its type facts and its control', () => {
    const shapes: readonly [TmSettingKeyMetadata, string, boolean][] = [
      [key('a.b', { visibility: 'Secret' }), 'secret', false],
      [key('a.b', { valueType: 'Int32', references: 'acme.Currency' }), 'value', false],
      [key('a.b', { valueType: 'Int32', isArray: true, references: 'acme.Currency' }), 'value', false],
      [key('a.b', { valueType: 'Json' }), 'json', true],
      [key('a.b', { valueType: 'Enum', isArray: true, enumType: 'acme.CustomerType' }), 'enums', false],
      [key('a.b', { valueType: 'String', isArray: true }), 'lines', true],
      [key('a.b', { valueType: 'Int64', isArray: true }), 'lines', true],
      [key('a.b', { valueType: 'Boolean' }), 'bool', false],
      [key('a.b'), 'text', false],
      [key('a.b', { valueType: 'Enum', enumType: 'acme.CustomerType' }), 'enum', false],
      [key('a.b', { valueType: 'Decimal' }), 'value', false],
      [key('a.b', { valueType: 'Date' }), 'value', false],
    ];
    expect(shapes.map(([k]) => [tmSettingControl(k), tmSettingWide(k)])).toEqual(shapes.map(([, control, wide]) => [control, wide]));

    expect(tmSettingDescriptor(key('a.b', { valueType: 'Int64', isNullable: false }))).toEqual({ type: 'integer', nullable: false, long: true });
    expect(tmSettingDescriptor(key('a.b', { valueType: 'Enum', isArray: true, enumType: 'acme.CustomerType' }))).toEqual({
      type: 'enum',
      nullable: true,
      enum: 'acme.CustomerType',
      array: true,
    });
    expect(tmSettingDescriptor(key('a.b', { valueType: 'Int32', isArray: true, references: 'acme.Currency' }))).toEqual({
      type: 'integer',
      nullable: true,
      target: 'acme.Currency',
      array: true,
    });
    // A list of strings is edited as text, so its facts name no list.
    expect(tmSettingDescriptor(key('a.b', { isArray: true }))).toEqual({ type: 'string', nullable: true });
  });

  // --- Cards ---

  it('puts the keys without a group in the first, untitled card, then a card per group in first-appearance order', () => {
    const keys = [
      key('gl.posting.autoNumberOnPost', { group: 'posting' }),
      key('core.general.shortCompanyName'),
      key('gl.closing.reminderDays', { group: 'closing.reminders' }),
      key('gl.fiscalYearStartMonth', { group: 'posting' }),
      key('acme.invoicing.prefix', { category: 'invoicing' }),
      key('core.general.motto', { group: '' }),
    ];
    const cards = tmSettingGroups(keys, 'general');
    expect(cards.map((card) => [card.name, card.titleKey, card.titleFallback, card.keys.map((k) => k.name)])).toEqual([
      [null, null, null, ['core.general.shortCompanyName', 'core.general.motto']],
      ['posting', 'SettingGroup_general_posting', 'Posting', ['gl.posting.autoNumberOnPost', 'gl.fiscalYearStartMonth']],
      ['closing.reminders', 'SettingGroup_general_closing_reminders', 'Reminders', ['gl.closing.reminderDays']],
    ]);
    expect(tmSettingGroups(keys, 'sales')).toEqual([]);
  });

  it("groups the fixture's general keys by the groups the server declared and derived", () => {
    const cards = tmSettingGroups(tmTestMetadata().settingKeys, 'general');
    expect(cards.map((card) => [card.name, card.keys.map((k) => k.name)])).toEqual([
      [null, ['core.general.shortCompanyName']],
      ['posting', ['gl.posting.autoNumberOnPost', 'gl.fiscalYearStartMonth']],
    ]);
  });

  // --- Equality ---

  it('compares decimals and longs by number, and any other value by canonical JSON', () => {
    expect(tmSettingEquals(key('a.b', { valueType: 'Decimal' }), '1.50', '1.5')).toBe(true);
    expect(tmSettingEquals(key('a.b', { valueType: 'Int64' }), '0012', '12')).toBe(true);
    expect(tmSettingEquals(key('a.b', { valueType: 'Decimal' }), '1.5', '1.51')).toBe(false);
    expect(tmSettingEquals(key('a.b'), '1.50', '1.5')).toBe(false);
    expect(tmSettingEquals(key('a.b', { valueType: 'Json' }), { b: 1, a: [{ y: 2, x: 1 }] }, { a: [{ x: 1, y: 2 }], b: 1 })).toBe(true);
    expect(tmSettingEquals(key('a.b', { valueType: 'Enum', isArray: true }), ['Retail', 'Corporate'], ['Corporate', 'Retail'])).toBe(false);
    expect(tmSettingEquals(key('a.b'), undefined, null)).toBe(true);
  });

  // --- Text areas ---

  it('reads a list one value per line, dropping blank lines, and marks text with a line that does not read', () => {
    const strings = key('a.b', { isArray: true });
    const ints = key('a.b', { valueType: 'Int32', isArray: true });
    const longs = key('a.b', { valueType: 'Int64', isArray: true });
    expect(tmSettingParseLines(strings, ' x \r\n\n y')).toEqual([' x ', ' y']);
    expect(tmSettingParseLines(ints, '1\n -2 \n\n+3')).toEqual([1, -2, 3]);
    expect(tmSettingParseLines(ints, '2147483648')).toEqual({ $invalid: '2147483648' });
    expect(tmSettingParseLines(ints, '1.5')).toEqual({ $invalid: '1.5' });
    expect(tmSettingParseLines(longs, '9223372036854775807')).toEqual(['9223372036854775807']);
    expect(tmSettingParseLines(longs, '9223372036854775808')).toEqual({ $invalid: '9223372036854775808' });
    expect(tmSettingParseLines(longs, '1.5')).toEqual({ $invalid: '1.5' });
    expect(tmSettingParseLines(ints, '')).toEqual([]);
    expect(tmSettingLinesText([1, null, 3])).toBe('1\n\n3');
    expect(tmSettingLinesText({ $invalid: 'x\ny' })).toBe('x\ny');
    expect(tmSettingLinesText(null)).toBe('');
  });

  it('reads a list of decimals, booleans, dates, times and GUIDs as the server reads each item', () => {
    const lines = (valueType: TmSettingKeyMetadata['valueType'], text: string): unknown => tmSettingParseLines(key('a.b', { valueType, isArray: true }), text);
    expect(lines('Decimal', '1.50\n-0.25')).toEqual(['1.50', '-0.25']);
    expect(lines('Decimal', '1,5')).toEqual({ $invalid: '1,5' });
    expect(lines('Boolean', 'TRUE\nfalse')).toEqual([true, false]);
    expect(lines('Boolean', 'yes')).toEqual({ $invalid: 'yes' });
    expect(lines('Date', '2026-02-28')).toEqual(['2026-02-28']);
    expect(lines('Date', '2026-02-30')).toEqual({ $invalid: '2026-02-30' });
    expect(lines('Time', '09:30\n23:59:59.5')).toEqual(['09:30:00', '23:59:59.5']);
    expect(lines('Time', '24:00')).toEqual({ $invalid: '24:00' });
    expect(lines('Guid', '0F8FAD5B-D9CB-469F-A165-70867728950E')).toEqual(['0f8fad5b-d9cb-469f-a165-70867728950e']);
    expect(lines('Guid', '0f8fad5b')).toEqual({ $invalid: '0f8fad5b' });
  });

  it('reads JSON text, empty as null, and marks text that does not parse or that looks like the marker', () => {
    expect(tmSettingParseJson('  ')).toBeNull();
    expect(tmSettingParseJson('{"a": [1, 2]}')).toEqual({ a: [1, 2] });
    expect(tmSettingParseJson('{"a": ')).toEqual({ $invalid: '{"a": ' });
    expect(tmSettingParseJson('{"$invalid": "x"}')).toEqual({ $invalid: '{"$invalid": "x"}' });
    expect(tmSettingJsonText({ a: 1 })).toBe('{\n  "a": 1\n}');
    expect(tmSettingJsonText(null)).toBe('');
    expect(tmSettingJsonText({ $invalid: 'oops' })).toBe('oops');
  });
});
