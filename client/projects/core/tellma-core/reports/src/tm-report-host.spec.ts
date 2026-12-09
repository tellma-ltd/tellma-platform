// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, signal, viewChild, type Provider } from '@angular/core';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import {
  TmApiError,
  tmInlineReport,
  type TmJson,
  type TmJsonObject,
  type TmReadOptions,
  type TmReportArgs,
  type TmReportDocument,
  type TmReportParameter,
  type TmReportRef,
  type TmReportResult,
} from '@tellma/core';
import { ɵTM_DETAILS_CONTEXT } from '@tellma/core/details';
import { TmReportHostHarness, tmReportResultFixture, type TmFakeApiCall } from '@tellma/core-testing';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import type { TmReportHostMode, TmReportRefresh } from './tm-report-context';
import { TmReportHost } from './tm-report-host';

// The report host over a fake server: its transport for stored, inline and
// coded reports with their page sizes, priorities and background runs; one
// run per commit, superseded runs aborted; the output's states, the refresh
// modes, the reloading bar's hold, the calculation error's reasons, and the
// footer by mode.

/** A list's document. */
const LIST_DOCUMENT: TmReportDocument = { formatVersion: 1, list: { columns: [{ path: 'Name' }] } };

/** A summary's document, with a ratio measure the calculation errors name. */
const SUMMARY_DOCUMENT: TmReportDocument = {
  formatVersion: 1,
  parameters: [{ key: 'From', type: 'Date', label: 'From date', required: true }],
  summary: { columns: [{ path: 'Name' }, { expr: 'sum(Amount) / sum(Qty)', label: 'Unit price' }], totals: true },
};

/** A named inline summary. */
const SALES = tmInlineReport('acme.sales', { root: 'acme.Customer', kind: 'Summary', titleKey: 'Acme_Sales', document: SUMMARY_DOCUMENT });

/** A list result of two rows. */
const LIST = tmReportResultFixture('List', {
  id: 42,
  root: 'acme.Customer',
  columns: [{ path: 'Name', label: 'Name' }],
  rows: [['Acme'], ['Zeta']],
});

/** A list result of other rows. */
const LIST_2 = tmReportResultFixture('List', {
  id: 42,
  root: 'acme.Customer',
  columns: [{ path: 'Name', label: 'Name' }],
  rows: [['Beta']],
  executedAt: '2026-11-26T07:00:00Z',
});

/** A pending answer the spec settles. */
interface TmPending {
  /** The answer. */
  readonly promise: Promise<unknown>;
  /** Settles it with a result. */
  readonly resolve: (value: unknown) => void;
  /** Settles it with a failure. */
  readonly reject: (error: unknown) => void;
}

/**
 * An answer the spec settles.
 *
 * @returns The answer and its settlers.
 */
function pending(): TmPending {
  let resolve!: (value: unknown) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<unknown>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

/**
 * A validation failure with one item.
 *
 * @param item - The item: its code, path and arguments.
 * @returns The failure.
 */
function invalid(item: TmJsonObject): TmApiError {
  return new TmApiError({
    kind: 'validation',
    status: 422,
    code: 'validation',
    problem: { code: 'validation', instance: 'trace-1', status: 422, errors: [item] },
  });
}

/** The page under test: one host, and a second one when a scope is given. */
@Component({
  selector: 'tm-report-host-test',
  imports: [TmReportHost],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: ':host { display: flex; flex-direction: column; block-size: 600px; inline-size: 800px; }',
  template: `
    <tm-report-host
      [report]="report()"
      [mode]="mode()"
      [parameters]="parameters()"
      [declarations]="declarations()"
      [document]="document()"
      [held]="held()"
      [refresh]="refresh()"
      [stateScope]="scope()"
    />
    @if (second(); as other) {
      <tm-report-host [report]="report()" [mode]="mode()" [document]="document()" [stateScope]="other" />
    }
  `,
})
class TmReportHostTest {
  readonly report = signal<TmReportRef>({ id: 42 });
  readonly mode = signal<TmReportHostMode>('page');
  readonly parameters = signal<TmReportArgs | undefined>(undefined);
  readonly declarations = signal<readonly TmReportParameter[] | undefined>([]);
  readonly document = signal<TmReportDocument | undefined>(LIST_DOCUMENT);
  readonly held = signal<TmReportResult | undefined>(undefined);
  readonly refresh = signal<TmReportRefresh>('spinner');
  readonly scope = signal<string | undefined>(undefined);
  readonly second = signal<string | undefined>(undefined);
  readonly host = viewChild.required(TmReportHost);
}

/** The output's parts a spec reads while a run is in flight, when a harness would wait for it. */
interface TmPeek {
  /** Whether the first-load skeleton shows. */
  readonly skeleton: boolean;
  /** Whether the held output is dimmed. */
  readonly reloading: boolean;
  /** Whether the reloading bar shows. */
  readonly bar: boolean;
  /** Whether the output is marked busy. */
  readonly busy: boolean;
  /** Cancel, once it shows. */
  readonly cancel: HTMLButtonElement | null;
}

/** A mounted page. */
interface TmMounted {
  readonly rig: TmEntityRig;
  readonly fixture: ComponentFixture<TmReportHostTest>;
  readonly page: TmReportHostTest;
  /** The host's harness; it waits for the page to be stable, so a run in flight must land first. */
  readonly harness: () => Promise<TmReportHostHarness>;
  /** Reads the output as it is now, with a run in flight. */
  readonly peek: () => TmPeek;
  /** The calls to a route, oldest first. */
  readonly calls: (route?: string) => readonly TmFakeApiCall[];
}

/**
 * Mounts the page in the entity rig, its inputs set before the first render.
 *
 * @param setup - Sets the page's inputs and scripts the server.
 * @param providers - More providers.
 * @returns The mounted page.
 */
async function mount(setup: (page: TmReportHostTest, rig: TmEntityRig) => void, providers: readonly Provider[] = []): Promise<TmMounted> {
  const rig = await tmEntityRig({ providers });
  const fixture = TestBed.createComponent(TmReportHostTest);
  setup(fixture.componentInstance, rig);
  await tmSettle();
  const root = fixture.nativeElement as HTMLElement;
  return {
    rig,
    fixture,
    page: fixture.componentInstance,
    harness: () => TestbedHarnessEnvironment.loader(fixture).getHarness(TmReportHostHarness),
    peek: () => {
      TestBed.tick();
      return {
        skeleton: root.querySelector('.tm-report-host__skeleton') !== null,
        reloading: root.querySelector('.tm-report-host__body--reloading') !== null,
        bar: root.querySelector('.tm-report-host__bar[role="progressbar"]') !== null,
        busy: root.querySelector('.tm-report-host__output')?.getAttribute('aria-busy') === 'true',
        cancel: root.querySelector<HTMLButtonElement>('.tm-report-host__slow button'),
      };
    },
    calls: (route = 'reports/run') => rig.api.calls().filter((call) => call.route === route),
  };
}

/**
 * A call's body.
 *
 * @param call - The call.
 * @returns The body.
 */
function bodyOf(call: TmFakeApiCall | undefined): TmJsonObject {
  return call?.body as TmJsonObject;
}

/**
 * A call's read options.
 *
 * @param call - The call.
 * @returns The options.
 */
function optionsOf(call: TmFakeApiCall | undefined): TmReadOptions {
  return call?.options as TmReadOptions;
}

describe('TmReportHost', () => {
  afterEach(() => TestBed.resetTestingModule());

  describe('transport', () => {
    it('runs a stored list with its page of 200 and its count, and no long option', async () => {
      const { calls, harness: harnessOf } = await mount((_, rig) => rig.api.respond('reports/run', LIST));
      const harness = await harnessOf();
      expect(calls().length).toBe(1);
      expect(bodyOf(calls()[0])).toEqual({ id: 42, arguments: {}, skip: 0, take: 200, includeCount: true });
      expect(optionsOf(calls()[0]).long).toBeUndefined();
      expect(optionsOf(calls()[0]).priority).toBeUndefined();
      expect(optionsOf(calls()[0]).background).toBeUndefined();
      expect(await harness.getRows()).toEqual([['Acme'], ['Zeta']]);
    });

    it("runs a named inline summary with its page of 1,000, its key's title and the bound arguments over the supplied ones", async () => {
      const { calls, page } = await mount((page, rig) => {
        rig.api.respond('reports/run', tmReportResultFixture('Summary', { columns: [{ path: 'Name' }], rows: [] }));
        page.report.set(SALES);
        page.document.set(undefined);
        page.parameters.set({ From: '2026-01-01' });
      });
      expect(bodyOf(calls()[0])).toEqual({
        inline: { root: 'acme.Customer', kind: 'Summary', document: SUMMARY_DOCUMENT, name: 'acme.sales', title: 'Acme_Sales' },
        arguments: { From: '2026-01-01' },
        skip: 0,
        take: 1000,
        includeCount: true,
      });
      page.host().setArgs({ From: '2025-01-01', Other: 3 });
      await tmSettle();
      expect(bodyOf(calls()[1])['arguments']).toEqual({ From: '2026-01-01', Other: 3 });
    });

    it("calls a coded report's route with its arguments in camelCase, and shows its one page whole with the count and no pager", async () => {
      const coded = tmReportResultFixture('List', { columns: [{ path: 'Name', label: 'Name' }], rows: [['Acme'], ['Zeta']], count: 2 });
      const { calls, harness: harnessOf } = await mount(
        (page, rig) => {
          rig.api.respond('acme-reports/credit-exposure', coded);
          page.report.set({ key: 'acme-credit-exposure' });
          page.document.set(undefined);
          page.declarations.set(undefined);
          page.parameters.set({ AsOf: '2026-10-20', Customer: 1012 });
        },
        [],
      );
      const harness = await harnessOf();
      const call = calls('acme-reports/credit-exposure')[0];
      expect(bodyOf(call)).toEqual({ asOf: '2026-10-20', customer: 1012 });
      expect(optionsOf(call).long).toBeUndefined();
      expect(calls()).toEqual([]);
      expect((await harness.getFooter())?.rows).toBe('2 rows');
      expect(await harness.getPager()).toBeNull();
    });

    it('runs at the low priority in a widget, every run, and never on export', async () => {
      const { calls, page, rig } = await mount((page, rig) => {
        rig.api.respond('reports/run', LIST);
        page.mode.set('widget');
      });
      expect(optionsOf(calls()[0]).priority).toBe('low');
      page.host().run();
      await tmSettle();
      expect(optionsOf(calls()[1]).priority).toBe('low');

      rig.api.respond('reports/export', { fileName: 'r.xlsx', contentType: 'application/octet-stream', blob: new Blob(['x']) });
      await page.host().export();
      const download = calls('reports/export')[0];
      expect(download?.kind).toBe('download');
      expect(bodyOf(download)).toEqual({ id: 42, arguments: {} });
      expect(optionsOf(download).priority).toBeUndefined();
    });

    it('reads the stored report once beside the run when it shows the bar without declarations, and never in a widget', async () => {
      const { calls, page } = await mount((page, rig) => {
        rig.api.respond('reports/run', LIST);
        rig.api.respond('reports/get', { entities: [{ id: 42, kind: 'List', definitionJson: LIST_DOCUMENT }] });
        page.declarations.set(undefined);
      });
      expect(calls('reports/get').length).toBe(1);
      expect(calls().length).toBe(1);
      page.host().run();
      await tmSettle();
      expect(calls('reports/get').length).toBe(1);

      page.mode.set('widget');
      page.report.set({ id: 43 });
      await tmSettle();
      expect(calls('reports/get').length).toBe(1);
    });
  });

  describe('runs', () => {
    it('runs once per commit and aborts the run a newer one supersedes', async () => {
      const answers = [pending(), pending()];
      const { calls, page, harness: harnessOf } = await mount((_, rig) => {
        let call = 0;
        rig.api.respond('reports/run', () => answers[call++]!.promise);
      });
      page.host().setArgs({ From: '2026-01-01' });
      await tmSettle();
      expect(calls().length).toBe(2);
      expect(optionsOf(calls()[0]).signal.aborted).toBe(true);
      expect(optionsOf(calls()[1]).signal.aborted).toBe(false);
      answers[1]!.resolve(LIST_2);
      await tmSettle();
      expect(await (await harnessOf()).getRows()).toEqual([['Beta']]);
      expect(page.host().args()).toEqual({ From: '2026-01-01' });
      expect(calls().length).toBe(2);
    });

    it('shows a held result first and runs nothing until run() or an argument change', async () => {
      const { calls, page, harness: harnessOf } = await mount((page, rig) => {
        rig.api.respond('reports/run', LIST_2);
        page.held.set(LIST);
      });
      const harness = await harnessOf();
      expect(calls()).toEqual([]);
      expect(await harness.getRows()).toEqual([['Acme'], ['Zeta']]);
      page.host().run();
      await tmSettle();
      expect(calls().length).toBe(1);
      expect(await harness.getRows()).toEqual([['Beta']]);
      expect(page.host().generation()).toBe(1);
    });

    it('stops a run after Cancel, which shows after two seconds, and runs again from the stopped state', async () => {
      const answer = pending();
      const { calls, harness: harnessOf, peek } = await mount((_, rig) => rig.api.respond('reports/run', () => answer.promise));
      expect(peek().skeleton).toBe(true);
      expect(peek().cancel).toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 2100));
      const cancel = peek().cancel;
      expect(cancel).not.toBeNull();
      cancel!.click();
      await tmSettle();
      expect(optionsOf(calls()[0]).signal.aborted).toBe(true);
      const harness = await harnessOf();
      expect(await harness.getState()).toBe('cancelled');
      expect(await harness.getStateHeading()).toBe('The report was stopped');
      expect(await harness.getStatus()).toBe('error');

      answer.resolve(LIST);
      await harness.clickStateAction();
      await tmSettleUntil(() => calls().length === 2);
      expect(await harness.getRows()).toEqual([['Acme'], ['Zeta']]);
    });

    it('writes no URL in a card or a widget', async () => {
      const { calls, page } = await mount((page, rig) => {
        rig.api.respond('reports/run', LIST);
        page.mode.set('card');
      });
      const location = TestBed.inject(Location);
      const before = location.path();
      page.host().setArgs({ From: '2026-01-01' });
      await tmSettle();
      page.mode.set('widget');
      await tmSettle();
      page.host().run();
      await tmSettle();
      expect(location.path()).toBe(before);
      expect(calls().length).toBe(3);
    });

    it('renders two placements of one report on a page apart, each grid under its scope', async () => {
      const { fixture } = await mount((page, rig) => {
        rig.api.respond('reports/run', LIST);
        page.scope.set('a');
        page.second.set('b');
      });
      const harnesses = await TestbedHarnessEnvironment.loader(fixture).getAllHarnesses(TmReportHostHarness);
      expect(harnesses.length).toBe(2);
      expect(await harnesses[0]!.getRows()).toEqual([['Acme'], ['Zeta']]);
      expect(await harnesses[1]!.getRows()).toEqual([['Acme'], ['Zeta']]);
    });
  });

  describe('refresh modes', () => {
    it('reloads a spinner host in the foreground: dimmed under the bar, which holds across a supersede and stays at least 250 ms', async () => {
      const answers = [pending(), pending()];
      const { page, harness: harnessOf, peek } = await mount((page, rig) => {
        let call = 0;
        rig.api.respond('reports/run', () => answers[call++]!.promise);
        page.held.set(LIST);
      });
      page.host().run();
      await tmSettle();
      expect(peek()).toEqual(expect.objectContaining({ reloading: true, bar: true, busy: true }));

      // A newer run supersedes the first: the bar never blinks off.
      page.host().setArgs({ From: '2026-01-01' });
      await tmSettle();
      expect(peek()).toEqual(expect.objectContaining({ reloading: true, bar: true }));

      // It lands at once: the output is current, and the bar holds a while.
      answers[1]!.resolve(LIST_2);
      await tmSettle();
      expect(peek()).toEqual(expect.objectContaining({ reloading: false, busy: false, bar: true }));
      expect(await (await harnessOf()).getRows()).toEqual([['Beta']]);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(peek().bar).toBe(false);
    });

    it('refreshes a silent host in the background with its output unchanged, but reloads on an argument change', async () => {
      const answer = pending();
      const { calls, page, peek } = await mount((page, rig) => {
        rig.api.respond('reports/run', () => answer.promise);
        page.held.set(LIST);
        page.refresh.set('silent');
      });
      page.host().run();
      await tmSettle();
      expect(optionsOf(calls()[0]).background).toBe(true);
      expect(peek()).toEqual(expect.objectContaining({ reloading: false, bar: false }));

      page.host().run({ background: false });
      await tmSettle();
      expect(optionsOf(calls()[1]).background).toBeUndefined();

      page.host().setArgs({ From: '2026-01-01' });
      await tmSettle();
      expect(optionsOf(calls()[2]).background).toBeUndefined();
      expect(peek().reloading).toBe(true);
    });

    it('sends a spinner run in the foreground unless asked otherwise', async () => {
      const { calls, page } = await mount((page, rig) => {
        rig.api.respond('reports/run', LIST);
        page.held.set(LIST);
      });
      page.host().run();
      await tmSettle();
      page.host().run({ background: true });
      await tmSettle();
      expect(calls().map((call) => optionsOf(call).background)).toEqual([undefined, true]);
    });

    it('drops the held result for run({ clear: true }) and shows the skeleton at once', async () => {
      const answer = pending();
      const { page, peek } = await mount((page, rig) => {
        rig.api.respond('reports/run', () => answer.promise);
        page.held.set(LIST);
        page.refresh.set('silent');
      });
      page.host().run({ clear: true });
      await tmSettle();
      expect(peek().skeleton).toBe(true);
      expect(page.host().result()).toBeUndefined();
    });

    it("shows a spinner host's failure over its held result", async () => {
      const { page, harness: harnessOf } = await mount((page, rig) => {
        rig.api.respond('reports/run', () => Promise.reject(new TmApiError({ kind: 'limit', status: 413, code: 'limit-exceeded', problem: { code: 'limit-exceeded', instance: 't', status: 413, arguments: { limit: 'Report.TooManyRows' } } })));
        page.held.set(LIST);
      });
      const harness = await harnessOf();
      page.host().run();
      await tmSettle();
      expect(await harness.getState()).toBe('too-much');
      expect(await harness.getStateHeading()).toBe('This report returns too much data to show');
      expect(await harness.getStateMessage()).toBe('Add a filter or narrow the parameters.');
      expect(page.host().status()).toBe('error');
      expect(page.host().stale()).toBe(false);
    });

    it("keeps a silent host's held result on a failure and marks it stale, but clears it on forbidden", async () => {
      let failure: TmApiError = new TmApiError({ kind: 'unavailable', status: 503 });
      const { page, harness: harnessOf } = await mount((page, rig) => {
        rig.api.respond('reports/run', () => Promise.reject(failure));
        page.held.set(LIST);
        page.refresh.set('silent');
      });
      const harness = await harnessOf();
      page.host().run();
      await tmSettle();
      expect(await harness.getRows()).toEqual([['Acme'], ['Zeta']]);
      expect(page.host().stale()).toBe(true);
      expect((await harness.getFooter())?.stale).toMatch(/^Couldn't refresh\. Showing data from /);

      failure = new TmApiError({ kind: 'forbidden', status: 403 });
      page.host().run();
      await tmSettle();
      expect(page.host().result()).toBeUndefined();
      expect(await harness.getView()).toBe('error');
    });
  });

  describe('states', () => {
    it('waits for a required parameter with neither a value nor a default, naming it, and sends no run', async () => {
      const { calls, page, harness: harnessOf } = await mount((page, rig) => {
        rig.api.respond('reports/run', LIST);
        page.declarations.set([{ key: 'From', type: 'Date', label: 'From date', required: true }, { key: 'To', type: 'Date', required: true, default: 'today()' }]);
      });
      const harness = await harnessOf();
      expect(calls()).toEqual([]);
      expect(await harness.getState()).toBe('waiting');
      expect(await harness.getStateHeading()).toBe('Fill in the required parameters');
      expect(await harness.getStateMessage()).toBe('Needed: From date');
      expect(page.host().status()).toBe('waiting');

      page.mode.set('widget');
      await tmSettle();
      expect(await harness.getStateHeading()).toBe('This widget needs a value for From date.');

      page.host().setArgs({ From: '2026-01-01' });
      await tmSettle();
      expect(calls().length).toBe(1);
    });

    it('waits on a 422 Report.ArgumentRequired, naming the parameter', async () => {
      const { harness: harnessOf } = await mount((page, rig) => {
        rig.api.respond('reports/run', () => Promise.reject(invalid({ code: 'Report.ArgumentRequired', path: 'arguments.From' })));
        page.declarations.set([{ key: 'From', type: 'Date', label: 'From date' }]);
      });
      const harness = await harnessOf();
      expect(await harness.getState()).toBe('waiting');
      expect(await harness.getStateMessage()).toBe('Needed: From date');
    });

    it('shows "Available after saving" in a card on a details page in create mode for a bound null, and runs nothing', async () => {
      const details = { mode: signal('create') };
      const { calls, page, harness: harnessOf } = await mount(
        (page, rig) => {
          rig.api.respond('reports/run', LIST);
          page.mode.set('card');
          page.report.set(SALES);
          page.parameters.set({ From: null });
        },
        [{ provide: ɵTM_DETAILS_CONTEXT, useValue: details }],
      );
      const harness = await harnessOf();
      expect(calls()).toEqual([]);
      expect(await harness.getState()).toBe('not-saved');
      expect(await harness.getStateHeading()).toBe('Available after saving');

      // On a saved record a bound null is an ordinary omission.
      details.mode.set('view');
      page.declarations.set([]);
      await tmSettle();
      expect(calls().length).toBe(1);
    });

    it('shows "No data for these parameters" for an empty table', async () => {
      const { harness: harnessOf } = await mount((_, rig) => rig.api.respond('reports/run', tmReportResultFixture('List', { columns: [{ path: 'Name' }], rows: [] })));
      const harness = await harnessOf();
      expect(await harness.getState()).toBe('no-data');
      expect(await harness.getStateHeading()).toBe('No data for these parameters');
    });

    it('shows "This report no longer runs" for a query-invalid', async () => {
      const { harness: harnessOf } = await mount((_, rig) =>
        rig.api.respond('reports/run', () => Promise.reject(new TmApiError({ kind: 'query-invalid', status: 400, code: 'query-invalid' }))),
      );
      const harness = await harnessOf();
      expect(await harness.getState()).toBe('needs-fixing');
      expect(await harness.getStateMessage()).toBe('A field it uses has changed.');
    });

    it("shows a named inline report's 422 at its document as needing fixing, and reports it as a client error", async () => {
      const { harness: harnessOf, rig } = await mount((page, rig) => {
        rig.api.respond('reports/run', () => Promise.reject(invalid({ code: 'Report.PathUnknown', path: 'inline.document', arguments: { pointer: '/summary/columns/0' } })));
        page.report.set(SALES);
        page.parameters.set({ From: '2026-01-01' });
      });
      const harness = await harnessOf();
      expect(await harness.getState()).toBe('needs-fixing');
      expect(rig.telemetry.errors().length).toBe(1);
    });
  });

  describe('calculation errors', () => {
    /**
     * Mounts the named summary failing with a calculation error.
     *
     * @param args - The error's arguments.
     * @param document - The document the host knows; the inline report's when absent.
     * @returns The harness.
     */
    async function failing(args: TmJsonObject, report: TmReportRef = SALES): Promise<TmReportHostHarness> {
      const { harness: harnessOf } = await mount((page, rig) => {
        rig.api.respond('reports/run', () => Promise.reject(invalid({ code: 'Report.MeasureFailed', arguments: args })));
        page.report.set(report);
        page.parameters.set({ From: '2026-01-01' });
      });
      const harness = await harnessOf();
      expect(await harness.getState()).toBe('measure');
      expect(await harness.getStateHeading()).toBe("A measure couldn't be calculated");
      return harness;
    }

    it('names a pivot cell by its row captions, then its column captions', async () => {
      const harness = await failing({ reason: 'divide-by-zero', pointer: '/summary/columns/1', row: ['Riyadh', null], column: ['3'] });
      expect(await harness.getStateMessage()).toBe('Unit price divides by zero at Riyadh × (None) × 3. Guard it with if(…).');
    });

    it("names an outer subtotal by its shorter row, and an axis total as 'Total'", async () => {
      const harness = await failing({ reason: 'overflow', pointer: '/summary/columns/1', row: ['Jeddah'], column: [] });
      expect(await harness.getStateMessage()).toBe('Unit price is too large at Jeddah × Total.');
    });

    it("names a summary's totals row 'Total'", async () => {
      const harness = await failing({ reason: 'divide-by-zero', pointer: '/summary/columns/1', row: [] });
      expect(await harness.getStateMessage()).toBe('Unit price divides by zero at Total. Guard it with if(…).');
    });

    it('says "in some rows" for an error SQL raised, with the aggregate hint, and "A calculation" with an empty pointer', async () => {
      const harness = await failing({ reason: 'divide-by-zero', pointer: '' });
      expect(await harness.getStateMessage()).toBe(
        'A calculation divides by zero in some rows. Guard the division with if(…). If it is inside an aggregate, put the if inside: sum(if(Qty = 0, 0, Amount / Qty)).',
      );
    });
  });

  describe('footer', () => {
    it("reads the row range, the time and a summary's omitted totals in a page, and pages without history", async () => {
      const big = tmReportResultFixture('Summary', {
        columns: [{ path: 'Name', label: 'Name' }],
        rows: Array.from({ length: 3 }, (_, index): TmJson[] => [`Row ${index}`]),
        count: 2500,
        totalsOmitted: true,
      });
      const { calls, harness: harnessOf, page } = await mount((page, rig) => {
        rig.api.respond('reports/run', big);
        page.document.set({ formatVersion: 1, summary: { columns: [{ path: 'Name' }], totals: true } });
      });
      const harness = await harnessOf();
      const footer = await harness.getFooter();
      expect(footer?.rows).toBe('1–3 of 2,500 rows');
      expect(footer?.updated).toMatch(/^Updated /);
      expect(footer?.totalsOmitted).toBe('Totals show when all rows fit on one page. Export includes them.');
      const pager = await harness.getPager();
      expect(pager).not.toBeNull();
      const location = TestBed.inject(Location);
      const before = location.path();
      await pager!.next();
      await tmSettle();
      expect(bodyOf(calls()[1])).toEqual(expect.objectContaining({ skip: 1000, take: 1000 }));
      expect(location.path()).toBe(before);
      expect(page.host().status()).toBe('ready');
    });

    it("writes '{count}+' for a capped count, only the time in a card, and nothing in a widget", async () => {
      const capped = tmReportResultFixture('List', { columns: [{ path: 'Name', label: 'Name' }], rows: [['A']], count: 10000, countCapped: true });
      const { harness: harnessOf, page } = await mount((_, rig) => rig.api.respond('reports/run', capped));
      const harness = await harnessOf();
      expect((await harness.getFooter())?.rows).toBe('1–1 of 10,000+ rows');
      page.mode.set('card');
      await tmSettle();
      expect((await harness.getFooter())?.rows).toBeNull();
      page.mode.set('widget');
      await tmSettle();
      expect(await harness.getFooter()).toBeNull();
    });
  });
});
