// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, input, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TmApiError, type TmReportRef, type TmReportResult } from '@tellma/core';
import { TmOutcomeToasts } from '@tellma/core/attention';
import { TmErrorPresenter } from '@tellma/core/errors';
import { tmReportResultFixture, type TmFakeApiCall } from '@tellma/core-testing';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmSettle } from '../../src/routes/tm-app.testing.util';
import { TmReportHost } from './tm-report-host';

// Export to Excel over a held result: a list or a summary whose count is
// capped starts in the background at once; any other downloads in the tab
// under the Exporting… toast with its progress, and saves under the
// server's name; a download over the row limit starts in the background
// once when the server names that remedy; Cancel says nothing; any other
// failure is presented; each export is recorded with its kind, mode and
// outcome. A coded report that writes its own export downloads even a
// capped count and presents a refusal over the row limit; one that exports
// nothing, or a host whose run returned too much data, exports nothing.

/** A host showing a held result. */
@Component({
  selector: 'tm-report-export-test',
  imports: [TmReportHost],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<tm-report-host [report]="report()" [declarations]="[]" [held]="result()" />`,
})
class TmReportExportTest {
  /** The result. */
  readonly result = input.required<TmReportResult>();

  /** The report. */
  readonly report = input<TmReportRef>({ id: 42 });

  /** The host. */
  readonly host = viewChild.required(TmReportHost);
}

/**
 * A result of a kind, its count capped or not.
 *
 * @param kind - The kind.
 * @param capped - Whether its count stopped at its cap.
 * @returns The result.
 */
function result(kind: 'List' | 'Summary' | 'Pivot', capped = false): TmReportResult {
  return kind === 'Pivot'
    ? tmReportResultFixture('Pivot', {
        root: 'acme.Customer',
        columns: [{ role: 'Measure', type: 'Numeric' }],
        cube: { rowLevels: [], columnLevels: [], rowMembers: [], columnMembers: [], cells: [] },
      })
    : tmReportResultFixture(kind, { root: 'acme.Customer', columns: [{ path: 'Name', label1: 'Name' }], rows: [['Acme']], count: 10_000, countCapped: capped });
}

/**
 * The rig options that declare a coded list report with its own route,
 * whose export is written as given.
 *
 * @param exported - Who writes its export.
 * @returns The options.
 */
function coded(exported: 'Custom' | 'None'): TmEntityRigOptions {
  return {
    metadata: {
      codedReports: [
        {
          key: 'acme-aging',
          feature: 'acme',
          route: 'acme-reports/aging',
          securable: ['acme.Customer', 'Read'],
          kind: 'List',
          titleKey: 'Acme_Report_CreditExposure',
          export: exported,
          parameters: [],
        },
      ],
    },
  };
}

/**
 * The server's refusal of a download over its row limit.
 *
 * @param remedy - The operation the server names as the remedy; `null` for none.
 * @returns The refusal.
 */
function rowLimit(remedy: string | null): TmApiError {
  const args = { limit: 'Excel.Export.RowLimitExceeded', actual: 70_000, maximum: 50_000, ...(remedy !== null && { remedy }) };
  return new TmApiError({ kind: 'limit', status: 413, code: 'limit', problem: { code: 'limit', arguments: args } as never });
}

/** What a test reads of a mounted host. */
interface TmMounted {
  /** The test host. */
  readonly test: TmReportExportTest;
  /** The rig. */
  readonly rig: TmEntityRig;
  /** The names of the files saved, in order. */
  readonly saved: string[];
  /** The Exporting… toasts: their progress details, whether each closed, and each one's Cancel. */
  readonly toasts: { readonly details: string[]; closed: boolean; readonly cancel: () => void }[];
  /** The background jobs started, by id. */
  readonly jobs: number[];
  /** Takes the page down, as leaving it does. */
  readonly leave: () => void;
}

/**
 * Mounts a host over a held result, watching the saves and the toasts.
 *
 * @param held - The result.
 * @param report - The report; stored report 42 when absent.
 * @param options - The rig's options.
 * @returns What the test reads.
 */
async function mount(held: TmReportResult, report?: TmReportRef, options: TmEntityRigOptions = {}): Promise<TmMounted> {
  const rig = await tmEntityRig({ access: { isSystem: true }, ...options });
  const fixture = TestBed.createComponent(TmReportExportTest);
  fixture.componentRef.setInput('result', held);
  if (report !== undefined) {
    fixture.componentRef.setInput('report', report);
  }
  await tmSettle();

  // --- The saves, the Exporting… toasts and the started jobs, watched ---
  const saved: string[] = [];
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:export');
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(this.download);
  });
  const toasts: TmMounted['toasts'] = [];
  const outcomes = TestBed.inject(TmOutcomeToasts);
  vi.spyOn(outcomes, 'exporting').mockImplementation((cancel) => {
    const toast = { details: [] as string[], closed: false, cancel };
    toasts.push(toast);
    return { update: ({ detail }: { readonly detail?: string }) => void toast.details.push(detail ?? ''), close: () => void (toast.closed = true) } as never;
  });
  const jobs: number[] = [];
  vi.spyOn(outcomes, 'jobStarted').mockImplementation((jobId) => {
    jobs.push(jobId);
    return undefined as never;
  });
  return { test: fixture.componentInstance, rig, saved, toasts, jobs, leave: () => fixture.destroy() };
}

/**
 * The export events the telemetry recorded.
 *
 * @param rig - The rig.
 * @returns Their props.
 */
function exports(rig: TmEntityRig): unknown[] {
  return rig.telemetry
    .recent()
    .filter((item) => item.name === 'tm.report.export')
    .map((item) => item.props);
}

/**
 * The calls to the export routes, by kind and route.
 *
 * @param rig - The rig.
 * @returns Each call's kind and route.
 */
function calls(rig: TmEntityRig): Pick<TmFakeApiCall, 'kind' | 'route'>[] {
  return rig.api
    .calls()
    .filter((call) => call.route.startsWith('reports/export'))
    .map(({ kind, route }) => ({ kind, route }));
}

describe('a report export', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('starts a capped list in the background at once, with the shown arguments', async () => {
    const mounted = await mount(result('List', true));
    mounted.rig.api.respond('reports/export/start', { jobId: 9 });
    await mounted.test.host().export();
    expect(calls(mounted.rig)).toEqual([{ kind: 'write', route: 'reports/export/start' }]);
    expect(mounted.rig.api.calls().find((call) => call.route === 'reports/export/start')?.body).toEqual({ id: 42, arguments: {} });
    expect(mounted.jobs).toEqual([9]);
    expect(exports(mounted.rig)).toEqual([{ kind: 'list', mode: 'background', outcome: 'ok' }]);
  });

  it("downloads a known count, and a pivot, in the tab under the toast with its progress, saved under the server's name", async () => {
    for (const kind of ['Summary', 'Pivot'] as const) {
      const mounted = await mount(result(kind));
      mounted.rig.api.respond('reports/export', (call: TmFakeApiCall) => {
        (call.options as { onProgress?: (bytes: number) => void }).onProgress?.(2048);
        return { fileName: `${kind}.xlsx`, contentType: 'application/octet-stream', blob: new Blob(['x']) };
      });
      await mounted.test.host().export();
      expect(calls(mounted.rig)).toEqual([{ kind: 'download', route: 'reports/export' }]);
      expect(mounted.saved).toEqual([`${kind}.xlsx`]);
      expect(mounted.toasts.map((toast) => ({ details: toast.details, closed: toast.closed }))).toEqual([{ details: ['2 kB received'], closed: true }]);
      expect(exports(mounted.rig)).toEqual([{ kind: kind.toLowerCase(), mode: 'sync', outcome: 'ok' }]);
      TestBed.resetTestingModule();
    }
  });

  it('starts a download over the row limit in the background, once, when the server names the remedy', async () => {
    const mounted = await mount(result('Summary'));
    mounted.rig.api.respond('reports/export', () => {
      throw rowLimit('export/start');
    });
    mounted.rig.api.respond('reports/export/start', { jobId: 11 });
    await mounted.test.host().export();
    expect(calls(mounted.rig)).toEqual([
      { kind: 'download', route: 'reports/export' },
      { kind: 'write', route: 'reports/export/start' },
    ]);
    expect(mounted.jobs).toEqual([11]);
    expect(exports(mounted.rig)).toEqual([{ kind: 'summary', mode: 'background', outcome: 'ok' }]);
  });

  it.each(['export-for-import/start', 'export/split'])('presents a refusal whose remedy is %s, which is not its own, and starts nothing', async (remedy) => {
    const mounted = await mount(result('List'));
    const presented = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined as never);
    mounted.rig.api.respond('reports/export', () => {
      throw rowLimit(remedy);
    });
    await mounted.test.host().export();
    expect(presented).toHaveBeenCalledWith(expect.objectContaining({ kind: 'limit' }), { kind: 'action', entity: 'acme.Customer', mutation: false });
    expect(calls(mounted.rig).map((call) => call.route)).toEqual(['reports/export']);
  });

  it('presents a refusal without a remedy, and says nothing of a cancelled download', async () => {
    const mounted = await mount(result('List'));
    const presented = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined as never);
    mounted.rig.api.respond('reports/export', () => {
      throw rowLimit(null);
    });
    await mounted.test.host().export();
    expect(presented).toHaveBeenCalledWith(expect.objectContaining({ kind: 'limit' }), { kind: 'action', entity: 'acme.Customer', mutation: false });
    expect(calls(mounted.rig).map((call) => call.route)).toEqual(['reports/export']);

    // Cancel aborts the download, which ends silently.
    mounted.rig.api.respond('reports/export', () => new Promise(() => undefined));
    const exporting = mounted.test.host().export();
    await tmSettle();
    mounted.toasts.at(-1)!.cancel();
    await exporting;
    expect(presented).toHaveBeenCalledTimes(1);
    expect(exports(mounted.rig)).toEqual([
      { kind: 'list', mode: 'sync', outcome: 'error' },
      { kind: 'list', mode: 'sync', outcome: 'cancelled' },
    ]);
  });

  it.each([
    ['the download, which only reads', false, 'reports/export', false],
    ['the background start, which may have started its job', true, 'reports/export/start', true],
  ])('presents a gateway error by whether the call may have written: %s', async (_, capped, route, mutation) => {
    const mounted = await mount(result('List', capped));
    const presented = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined as never);
    const error = new TmApiError({ kind: 'server', status: 502, code: 'unexpected-response' });
    mounted.rig.api.respond(route, () => {
      throw error;
    });
    await mounted.test.host().export();
    expect(presented).toHaveBeenCalledWith(error, { kind: 'action', entity: 'acme.Customer', mutation });
  });

  it("downloads a coded report's own export even past the capped count, and presents its refusal over the row limit", async () => {
    const mounted = await mount(result('List', true), { key: 'acme-aging' }, coded('Custom'));
    const presented = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined as never);
    expect(mounted.test.host().ɵexportable()).toBe(true);
    mounted.rig.api.respond('reports/export', { fileName: 'Aging.xlsx', contentType: 'application/octet-stream', blob: new Blob(['x']) });
    await mounted.test.host().export();
    expect(mounted.saved).toEqual(['Aging.xlsx']);
    expect(mounted.rig.api.calls().find((call) => call.route === 'reports/export')?.body).toEqual({ key: 'acme-aging', arguments: {} });

    // The row limit's remedy is the platform's background export, which a report's own export has not.
    mounted.rig.api.respond('reports/export', () => {
      throw rowLimit('export/start');
    });
    await mounted.test.host().export();
    expect(presented).toHaveBeenCalledWith(expect.objectContaining({ kind: 'limit' }), { kind: 'action', entity: 'acme.Customer', mutation: false });
    expect(calls(mounted.rig)).toEqual([
      { kind: 'download', route: 'reports/export' },
      { kind: 'download', route: 'reports/export' },
    ]);
    expect(exports(mounted.rig)).toEqual([
      { kind: 'list', mode: 'sync', outcome: 'ok' },
      { kind: 'list', mode: 'sync', outcome: 'error' },
    ]);
  });

  for (const capped of [false, true]) {
    it(`exports nothing${capped ? ' in the background' : ''} once the user left while the export's code loaded`, async () => {
      const mounted = await mount(result('List', capped));
      const exported = mounted.test.host().export();
      mounted.leave();
      await exported;
      expect(calls(mounted.rig)).toEqual([]);
      expect(mounted.toasts).toEqual([]);
      expect(exports(mounted.rig)).toEqual([]);
    });
  }

  it('exports nothing for a coded report that exports nothing, nor while a run returned too much data', async () => {
    const none = await mount(result('List'), { key: 'acme-aging' }, coded('None'));
    expect(none.test.host().ɵexportable()).toBe(false);
    await none.test.host().export();
    expect(calls(none.rig)).toEqual([]);
    expect(exports(none.rig)).toEqual([]);
    TestBed.resetTestingModule();

    const tooMuch = await mount(result('List'));
    expect(tooMuch.test.host().ɵexportable()).toBe(true);
    tooMuch.rig.api.respond('reports/run', () =>
      Promise.reject(new TmApiError({ kind: 'limit', status: 413, code: 'limit-exceeded', problem: { code: 'limit-exceeded', instance: 't', status: 413, arguments: { limit: 'Report.TooManyRows' } } })),
    );
    tooMuch.test.host().run();
    await tmSettle();
    expect(tooMuch.test.host().result()).toBeDefined();
    expect(tooMuch.test.host().ɵexportable()).toBe(false);
    await tooMuch.test.host().export();
    expect(calls(tooMuch.rig)).toEqual([]);
  });
});
