// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Type } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { TmId, TmPlanRow } from '@tellma/core';
import type { TmFakeApiCall } from '@tellma/core-testing';

import { type TmAttentionRig, tmAttentionRig, tmSettle, tmSettleUntil } from '../../src/attention/tm-attention.testing.util';
import { TmAssignmentTargetCell } from './tm-assignment-target-cell';
import { TmJobLabelCell } from './tm-job-label-cell';
import { TmJobProgressCell } from './tm-job-progress-cell';
import { TmNotificationTextCell } from './tm-notification-text-cell';

// The attention pages' list cells in a whole test app entered into tenant
// 17: the notification text with its severity and unread mark, the
// assignment target's caption with its code isolated, the job label's
// order, and the job progress cell by status, with Review opening the
// record that owns a job, else the job's page.

/** A handler whose jobs a center owns, beside the rig's export handler. */
const HANDLERS = [
  { key: 'core.export', schedulable: false, commitsInSteps: false, labelKey: 'JobHandler_core_export', labelFallback: 'core.export' },
  { key: 'gl.center.post', schedulable: false, commitsInSteps: false, labelKey: 'JobHandler_gl_center_post', result: { entity: 'test.Center', via: 'Job' } },
];

/** An empty query answer. */
const EMPTY = { rows: { columns: [], rows: [] } };

/**
 * A search row, as the search page hands it to a cell.
 *
 * @param id - The row's id.
 * @param values - Its selected terms, by path.
 * @returns The row.
 */
function planRow(id: TmId, values: Readonly<Record<string, unknown>>): TmPlanRow {
  return { id, get: (path) => values[path] ?? null };
}

/**
 * Renders a cell with its value and row.
 *
 * @param type - The cell.
 * @param value - Its value.
 * @param row - Its row.
 * @returns The fixture.
 */
async function cell<C>(type: Type<C>, value: unknown, row: TmPlanRow): Promise<ComponentFixture<C>> {
  const fixture = TestBed.createComponent(type);
  fixture.componentRef.setInput('value', value);
  fixture.componentRef.setInput('row', row);
  await tmSettle();
  return fixture;
}

/**
 * The bodies of the queries that look up the record owning a job: those
 * filtered by a job, apart from the list the rig's own centers page reads.
 *
 * @param rig - The rig.
 * @returns The lookups' bodies, in call order.
 */
function ownerLookups(rig: TmAttentionRig): readonly unknown[] {
  return rig.api
    .calls()
    .filter((call) => call.route.endsWith('/query') && ((call.body as { readonly filters?: readonly string[] }).filters ?? []).some((term) => term.startsWith('Job = ')))
    .map((call) => call.body);
}

/** A cell's element. */
function element(fixture: ComponentFixture<unknown>): HTMLElement {
  return fixture.nativeElement as HTMLElement;
}

/** A cell's text, its whitespace collapsed. */
function text(fixture: ComponentFixture<unknown>): string {
  return (element(fixture).textContent ?? '').replace(/\s+/g, ' ').trim();
}

describe('the attention list cells', () => {
  let rig: TmAttentionRig;

  beforeEach(async () => {
    rig = await tmAttentionRig({}, { jobHandlers: HANDLERS });
  });

  describe('the notification text cell', () => {
    it("shows the severity's icon, the title and the detail, bold with a dot while unread", async () => {
      const fixture = await cell(
        TmNotificationTextCell,
        'core.export.ready',
        planRow(3, { Severity: 'Success', ArgumentsJson: '{"fileName":"centers.xlsx","rowCount":12}', ReadAt: null }),
      );

      expect(element(fixture).querySelector('tm-icon')?.getAttribute('data-severity')).toBe('Success');
      expect(element(fixture).querySelector('.tm-notification-text-cell__title')?.textContent).toBe('Export is ready');
      expect(element(fixture).querySelector('.tm-notification-text-cell__detail')?.textContent).toBe('centers.xlsx · 12 rows');
      expect(element(fixture).classList).toContain('tm-notification-text-cell--unread');
      expect(element(fixture).querySelector('.tm-notification-text-cell__dot')).not.toBeNull();
      expect(element(fixture).querySelector('.tm-notification-text-cell__hidden')?.textContent).toBe('Unread');
    });

    it("takes its type's severity when the row has none, and drops the unread mark once read", async () => {
      const fixture = await cell(TmNotificationTextCell, 'core.job.failed', planRow(4, { ReadAt: '2026-11-23T09:00:00.000Z' }));

      expect(element(fixture).querySelector('tm-icon')?.getAttribute('data-severity')).toBe('Error');
      expect(element(fixture).classList).not.toContain('tm-notification-text-cell--unread');
      expect(element(fixture).querySelector('.tm-notification-text-cell__dot')).toBeNull();
      expect(text(fixture)).toBe('A job failed');
    });
  });

  describe('the assignment target cell', () => {
    it("shows the caption's entity and code, the code in its own isolate, and the detail", async () => {
      const fixture = await cell(
        TmAssignmentTargetCell,
        'test.Center',
        planRow(9, { TargetId: '23', CaptionJson: '{"code":"C-23","detail":{"manager":"Farah"}}' }),
      );

      expect(element(fixture).querySelector('bdi')?.textContent).toBe('C-23');
      expect(element(fixture).querySelector('.tm-assignment-target-cell__detail')?.textContent).toBe('Managed by Farah');
      expect(element(fixture).querySelector('tm-icon')).not.toBeNull();
    });
  });

  describe('the job label cell', () => {
    it("renders the job's own label with its entity's plural, else its handler's label", async () => {
      const own = await cell(
        TmJobLabelCell,
        'core.export',
        planRow(1, { LabelKey: 'Excel.Export.Label', LabelArgumentsJson: '{"entity":"test.Center"}' }),
      );
      const handler = await cell(TmJobLabelCell, 'core.import', planRow(2, {}));

      expect(text(own)).toMatch(/^Exporting /);
      expect(text(own)).not.toContain('test.Center');
      expect(text(handler)).toBe('Importing');
    });
  });

  describe('the job progress cell', () => {
    it('shows the bar and the percent while running', async () => {
      const fixture = await cell(TmJobProgressCell, 40, planRow(1, { Status: 'Running' }));

      expect(element(fixture).querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('40');
      expect(element(fixture).querySelector('.tm-job-progress-cell__percent')?.textContent).toBe('40%');
    });

    it('shows "Waiting to start" before the job starts, and the error once it failed or is held', async () => {
      const pending = await cell(TmJobProgressCell, null, planRow(1, { Status: 'Pending' }));
      const failed = await cell(TmJobProgressCell, 30, planRow(2, { Status: 'Failed', ErrorCode: 'Jobs.Unknown.Failure' }));
      const succeeded = await cell(TmJobProgressCell, 100, planRow(3, { Status: 'Succeeded' }));

      expect(text(pending)).toBe('Waiting to start');
      expect(element(pending).querySelector('[role="progressbar"]')).toBeNull();
      // A code no strings hold renders as itself.
      expect(text(failed)).toBe('Jobs.Unknown.Failure');
      expect(text(succeeded)).toBe('');
    });

    it("links Review to the job's page, and opens the record that owns the job on a plain click", async () => {
      rig.api.respond('centers/query', (call: TmFakeApiCall) =>
        (call.body as { readonly select?: string }).select === 'Id'
          ? { rows: { columns: [{ name: 'Id', type: 'Numeric', nullable: false, groupingKey: false }], rows: [[23]] } }
          : EMPTY,
      );
      rig.api.respond('centers/get', { entities: [{ id: 23, code: 'C-23', name: 'Center 23', managerId: null }], related: {}, extras: { permissions: [] } });
      const fixture = await cell(TmJobProgressCell, 50, planRow(4, { Status: 'PendingConfirmation', HandlerKey: 'gl.center.post' }));
      const link = element(fixture).querySelector<HTMLAnchorElement>('a.tm-job-progress-cell__link')!;

      expect(link.textContent?.trim()).toBe('Review');
      expect(link.getAttribute('href')).toBe('/17/jobs/4');
      link.click();
      await tmSettleUntil(() => rig.router.url === '/17/centers/23', "the owner's page opens");
      expect(ownerLookups(rig)).toEqual([{ select: 'Id', filters: ['Job = 4'], take: 1, includeInactive: true }]);
    });

    it("opens the job's own page when its handler declares no result", async () => {
      rig.api.respond('jobs/get', { entities: [{ id: 5, handlerKey: 'core.export', status: 'PendingConfirmation' }], related: {}, extras: {} });
      const fixture = await cell(TmJobProgressCell, 40, planRow(5, { Status: 'PendingConfirmation', HandlerKey: 'core.export' }));

      element(fixture).querySelector<HTMLAnchorElement>('a.tm-job-progress-cell__link')!.click();
      await tmSettleUntil(() => rig.router.url === '/17/jobs/5', "the job's page opens");
      expect(ownerLookups(rig)).toEqual([]);
    });
  });
});
