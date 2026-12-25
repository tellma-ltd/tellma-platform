// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { computed, createEnvironmentInjector, EnvironmentInjector, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TmEntities, type TmEntitiesChunk, type TmReportColumn } from '@tellma/core';
import { TmFormats } from '@tellma/core/entity';
import { TM_DEVICE_TIME_ZONE, TM_NOW, TM_TIME_ZONE, TmL10n } from '@tellma/core-ui';
import { tmUmalquraCalendar } from '@tellma/core-ui/calendar-umalqura';
import { tmGregorianCalendar } from '@tellma/core-ui/l10n';
import { tmTestEntities } from '@tellma/core-testing';

import { tmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { ɵTmReportFormat } from './tm-report-format';

// How a report writes its values and heads its columns: numbers exactly from
// their decimal text with their default digits, named enums, choices and
// labels by the viewer's slot, navigations' display names once the metadata
// loads, months, quarters and years in their format's calendar or the
// viewer's, month names in their format's calendar, instants in the column's
// mode with the display zone's label.

/** A user who reads everything. */
const SYSTEM: TmEntityRigOptions = { access: { isSystem: true } };

/**
 * A value column.
 *
 * @param members - The column's other members.
 * @returns The column.
 */
function column(members: Partial<TmReportColumn>): TmReportColumn {
  return { role: 'Column', kind: 'Value', type: 'String', ...members };
}

/**
 * The format service in the rig.
 *
 * @param options - The rig's options.
 * @returns The service.
 */
async function format(options: TmEntityRigOptions = {}): Promise<ɵTmReportFormat> {
  await tmEntityRig({ ...SYSTEM, ...options });
  return TestBed.inject(ɵTmReportFormat);
}

describe('ɵTmReportFormat', () => {
  afterEach(() => TestBed.resetTestingModule());

  describe('numbers', () => {
    it('writes a decimal of more than 15 digits exactly, at its scale, and ungrouped when asked', async () => {
      const service = await format();
      const amount = column({ role: 'Measure', type: 'Numeric', scale: 2 });
      expect(service.value(amount, '123456789012345678.25')).toBe('123,456,789,012,345,678.25');
      expect(service.value(amount, '-0.5')).toBe('-0.50');
      expect(service.value({ ...amount, format: { grouping: false } }, '123456789012345678.25')).toBe('123456789012345678.25');
      expect(service.value({ ...amount, format: { decimals: 0 } }, '1234.5')).toBe('1,235');
      expect(service.value({ ...amount, display: 'integer' }, 42)).toBe('42');
      expect(service.value({ ...amount, display: 'percent', format: { decimals: 1 } }, '0.125')).toBe('12.5%');
      expect(service.value(amount, null)).toBe('');
    });

    it('takes its default digits from the scale, six for a floating result, two fewer for a percentage, within 0 to 6', async () => {
      const service = await format();
      const measure = column({ role: 'Measure', type: 'Numeric' });
      expect(service.value(measure, '1.5')).toBe('1.500000');
      expect(service.value({ ...measure, scale: 9 }, '1.5')).toBe('1.500000');
      expect(service.value({ ...measure, display: 'percent', scale: 4 }, '0.1234')).toBe('12.34%');
      expect(service.value({ ...measure, display: 'percent', scale: 1 }, '0.5')).toBe('50%');
      expect(service.value({ ...measure, display: 'integer', scale: 4 }, '7')).toBe('7');
    });
  });

  describe('choices and labels', () => {
    it("reads a choice's label in the viewer's slot, falls back to slot 1, and writes an unlisted value as it is", async () => {
      const service = await format({ languages: 2, language: 'ar' });
      const status = column({
        display: 'enum',
        format: { choices: [{ value: 'A', label1: 'Active', label2: 'نشط' }, { value: 'C', label1: 'Closed' }] },
      });
      expect(service.value(status, 'A')).toBe('نشط');
      expect(service.value(status, 'C')).toBe('Closed');
      expect(service.value(status, 'X')).toBe('X');
    });

    it('matches a text choice ignoring case but not accents, as SQL groups it, and a number by its value', async () => {
      const service = await format();
      const status = column({
        display: 'enum',
        format: { choices: [{ value: 'Open', label1: 'Open orders' }, { value: 'resume', label1: 'Resumed' }] },
      });
      expect(service.value(status, 'OPEN')).toBe('Open orders');
      expect(service.value(status, 'open')).toBe('Open orders');
      expect(service.value(status, 'RESUME')).toBe('Resumed');
      expect(service.value(status, 'résumé')).toBe('résumé');
      const level = column({ type: 'Numeric', display: 'enum', format: { choices: [{ value: 3, label1: 'High' }] } });
      expect(service.value(level, '3.00')).toBe('High');
    });

    it("reads a named enum's labels, else the choices", async () => {
      const service = await format({ labels: { en: { Test_CustomerType_Retail: 'Retail customer' } } });
      const type = column({ display: 'enum', format: { enum: 'acme.CustomerType', choices: [{ value: 'Other', label1: 'Something else' }] } });
      expect(service.value(type, 'Retail')).toBe('Retail customer');
      expect(service.value(type, 'Other')).toBe('Something else');
    });

    it("names a navigation's row once the metadata loads, when it was first read before", async () => {
      await tmEntityRig({ ...SYSTEM, load: false });
      const service = TestBed.inject(ɵTmReportFormat);
      const customer = column({ kind: 'Navigation', entity: 'acme.Customer', path: 'Customer' });
      const values = [1, 'Acme'];
      const text = computed(() => service.text(customer, values));
      const before = text();
      expect(before).not.toBe('Acme');
      await TestBed.inject(TmEntities).load();
      expect(text()).toBe('Acme');
    });

    it("names a navigation's row by its metadata's wire names, an acronym-led name's leading capitals all lowercased", async () => {
      // A currency named by an ISOCode property, whose wire name the server writes isoCode, not iSOCode.
      const { summaries, chunk } = tmTestEntities();
      const iso = { source: 'ISOCode', multilingual: false } as const;
      const patched: TmEntitiesChunk = {
        ...chunk,
        entities: chunk.entities.map((entity) =>
          entity.name === 'acme.Currency'
            ? { ...entity, displayName: iso, properties: entity.properties.map((property) => (property.name === 'Code' ? { ...property, name: 'ISOCode', json: 'isoCode' } : property)) }
            : entity,
        ),
      };
      const service = await format({
        chunk: patched,
        metadata: { entities: summaries.map((summary) => (summary.name === 'acme.Currency' ? { ...summary, displayName: iso } : summary)) },
      });
      const currency = column({ kind: 'Navigation', entity: 'acme.Currency', path: 'Currency' });
      expect(service.text(currency, [7, 'SAR'])).toBe('SAR');
    });

    it("writes a named enum's value by the choices before the metadata loads, and by the enum's label once it does", async () => {
      await tmEntityRig({ ...SYSTEM, load: false, labels: { en: { Test_CustomerType_Retail: 'Retail customer' } } });
      const service = TestBed.inject(ɵTmReportFormat);
      const type = column({ display: 'enum', format: { enum: 'acme.CustomerType', choices: [{ value: 'Retail', label1: 'Retail (choice)' }] } });
      const text = computed(() => service.value(type, 'Retail'));
      expect(text()).toBe('Retail (choice)');
      await TestBed.inject(TmEntities).load();
      expect(text()).toBe('Retail customer');
    });

    it("heads a column by its label, its path's labels from the root, and else its expression, as code", async () => {
      const service = await format();
      expect(service.label(column({ label1: 'Customer', path: 'Name' }), 'acme.Customer')).toBe('Customer');
      expect(service.label(column({ path: 'Nope.Name' }), 'acme.Customer')).toBe('Nope / Name');
      const expression = column({ kind: 'Expression', expression: 'sum(Amount) / sum(Qty)' });
      expect(service.label(expression, 'acme.Customer')).toBe('sum(Amount) / sum(Qty)');
      expect(service.headedByExpression(expression)).toBe(true);
      expect(service.headedByExpression({ ...expression, label1: 'Unit price' })).toBe(false);
    });
  });

  describe('dates', () => {
    it("names a month in its format's calendar, and in the Gregorian one when it names none", async () => {
      const service = await format({ calendars: ['gc', 'uq'] });
      const month = column({ type: 'Numeric', display: 'monthName' });
      expect(service.value(month, 9)).toBe('September');
      const hijri = { ...month, format: { calendar: 'uq' as const } };
      const expected = TestBed.inject(TmL10n).formatMonthName(9, { calendar: tmUmalquraCalendar() });
      expect(expected).not.toBe('September');
      // The calendar loads on the first read; the text follows once it lands.
      service.value(hijri, 9);
      await tmSettleUntil(() => service.value(hijri, 9) === expected, 'the month is named in the Umm al-Qura calendar');
    });

    it("writes a month, a quarter and a year in the viewer's calendar, or in their format's", async () => {
      const service = await format({ calendars: ['uq', 'gc'] });
      const l10n = TestBed.inject(TmL10n);
      for (const display of ['month', 'quarter', 'year'] as const) {
        const date = column({ type: 'Date', display });
        const viewer = l10n.formatDate('2026-03-01', { dateStyle: display });
        const gregorian = l10n.formatDate('2026-03-01', { dateStyle: display, calendar: tmGregorianCalendar() });
        expect({ display, text: service.value(date, '2026-03-01') }).toEqual({ display, text: viewer });
        expect({ display, text: service.value({ ...date, format: { calendar: 'gc' } }, '2026-03-01') }).toEqual({ display, text: gregorian });
      }
      expect(l10n.formatDate('2026-03-01', { dateStyle: 'month' })).not.toBe(l10n.formatDate('2026-03-01', { dateStyle: 'month', calendar: tmGregorianCalendar() }));
    });

    it('names a weekday from its ISO number', async () => {
      const service = await format();
      const weekday = column({ type: 'Numeric', display: 'weekdayName' });
      expect(service.value(weekday, 1)).toBe('Monday');
      expect(service.value(weekday, 7)).toBe('Sunday');
    });

    it("labels a column of instants with the display zone while it differs from the device's, and no other column", async () => {
      await tmEntityRig(SYSTEM);
      const injector = createEnvironmentInjector(
        [
          ɵTmReportFormat,
          TmFormats,
          TmL10n,
          { provide: TM_TIME_ZONE, useValue: signal('Asia/Riyadh') },
          { provide: TM_DEVICE_TIME_ZONE, useValue: signal('Europe/London') },
          { provide: TM_NOW, useValue: () => Date.parse('2026-11-26T06:00:00Z') },
        ],
        TestBed.inject(EnvironmentInjector),
      );
      const service = injector.get(ɵTmReportFormat);
      const at = column({ type: 'DateTimeOffset' });
      expect(service.zoneSuffix(at)).toBe(' (GMT+3)');
      expect(service.zoneSuffix(column({ type: 'Date' }))).toBe('');
      // Column mode: a time today alone, an instant of another day with its date.
      const formats = injector.get(TmFormats);
      const descriptor = { type: 'instant', nullable: true } as const;
      expect(service.value(at, '2026-11-26T06:00:00Z')).toBe(formats.ɵgridText('2026-11-26T06:00:00Z', descriptor));
      expect(service.value(at, '2026-11-26T06:00:00Z')).toContain('9:00');
      expect(service.value(at, '2026-11-20T06:00:00Z')).not.toBe(service.value(at, '2026-11-26T06:00:00Z'));
      expect(service.value(at, '2026-11-20T06:00:00Z')).toBe(formats.ɵgridText('2026-11-20T06:00:00Z', descriptor));
    });
  });
});
