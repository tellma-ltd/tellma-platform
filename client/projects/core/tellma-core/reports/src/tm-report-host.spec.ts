// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, effect, signal, viewChild, type Provider } from '@angular/core';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { DeferBlockBehavior, DeferBlockState, TestBed, type ComponentFixture } from '@angular/core/testing';
import {
  TmApiError,
  tmCodedReport,
  tmFeature,
  tmInlineReport,
  TmLocalization,
  type TmCodedReportRun,
  type TmInlineReport,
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
import { ɵTM_CHART_ENGINE } from '@tellma/core-ui/chart';
import { tmEmitCss, tmTokensDefault } from '@tellma/core-ui-tokens';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil, tmSwitchLanguage } from '../../src/routes/tm-app.testing.util';
import { injectTmReportHost, type TmReportExpansion, type TmReportHostMode, type TmReportRefresh } from './tm-report-context';
import { TmReportHost } from './tm-report-host';

// The report host over a fake server: its transport for stored, inline and
// coded reports with their page sizes, priorities and background runs; one
// run per commit, superseded runs aborted; a report named anew starting
// clean, and an inline report's new document running again over what it
// had; argument keys ignoring case; an export of the shown arguments; a coded
// report's own run and component, told a background run; the output's states, the
// still-running strip centred in either direction, the refresh
// modes, the reloading bar's hold, the calculation error's reasons, the
// footer by mode and its fixed height, the room the parameter bar holds
// while its code loads, and each run's timing. The waits for
// Cancel and for the bar's hold run on a fake clock.

/** A list's document. */
const LIST_DOCUMENT: TmReportDocument = { formatVersion: 2, list: { columns: [{ path: 'Name' }] } };

/** A summary's document, with a ratio measure the calculation errors name. */
const SUMMARY_DOCUMENT: TmReportDocument = {
  formatVersion: 2,
  parameters: [{ key: 'From', type: 'Date', label1: 'From date', required: true }],
  summary: { columns: [{ path: 'Name' }, { expr: 'sum(Amount) / sum(Qty)', label1: 'Unit price' }], totals: true },
};

/** A named inline summary. */
const SALES = tmInlineReport('acme.sales', { root: 'acme.Customer', kind: 'Summary', titleKey: 'Acme_Sales', document: SUMMARY_DOCUMENT });

/** A list result of two rows. */
const LIST = tmReportResultFixture('List', {
  id: 42,
  root: 'acme.Customer',
  columns: [{ path: 'Name', label1: 'Name' }],
  rows: [['Acme'], ['Zeta']],
});

/** A list result of other rows. */
const LIST_2 = tmReportResultFixture('List', {
  id: 42,
  root: 'acme.Customer',
  columns: [{ path: 'Name', label1: 'Name' }],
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
      [showParameters]="showParameters()"
      [(expansion)]="expansion"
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
  readonly expansion = signal<TmReportExpansion | undefined>(undefined);
  readonly showParameters = signal<boolean | undefined>(undefined);
  readonly host = viewChild.required(TmReportHost);
}

/** The abort signals the self-fetching component below saw, in order. */
let seenSignals: AbortSignal[] = [];

/** A coded report's own component: it records the host's abort signal as it changes. */
@Component({
  selector: 'tm-report-host-test-own',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<p class="own">Own</p>',
})
class TmOwnReport {
  /** Records each abort signal the host hands it. */
  constructor() {
    const host = injectTmReportHost();
    effect(() => {
      const current = host.signal();
      if (seenSignals.at(-1) !== current) {
        seenSignals.push(current);
      }
    });
  }
}

/** A self-fetching coded report, with no route and no run: its component fetches its data. */
const OWN_REPORT = {
  key: 'acme-own',
  feature: 'acme',
  securable: ['acme.Customer', 'Read'],
  kind: 'List',
  titleKey: 'Acme_Report_CreditExposure',
  export: 'None',
  parameters: [],
} as const;

/**
 * The rig options that give coded reports a component: the self-fetching
 * report, and the credit exposure report's route under the same component.
 *
 * @returns The options.
 */
function ownComponent(): TmEntityRigOptions {
  return {
    metadata: { codedReports: [
      {
        key: 'acme-credit-exposure',
        feature: 'acme',
        route: 'acme-reports/credit-exposure',
        securable: ['acme.Customer', 'Read'],
        kind: 'Summary',
        titleKey: 'Acme_Report_CreditExposure',
        export: 'Platform',
        parameters: [{ key: 'AsOf', type: 'Date', required: true }],
      },
      OWN_REPORT,
    ] },
    features: [
      tmFeature({
        key: 'gl',
        reports: [
          tmCodedReport('acme-own', { component: () => Promise.resolve(TmOwnReport) }),
          tmCodedReport('acme-credit-exposure', { component: () => Promise.resolve(TmOwnReport) }),
        ],
      }),
    ],
  };
}

/**
 * An unnamed inline list over customers.
 *
 * @param path - The path of its one column.
 * @returns The reference; a new object, with a new document, each call.
 */
function inlineList(path: string): { readonly inline: TmInlineReport } {
  return { inline: { root: 'acme.Customer', kind: 'List', document: { formatVersion: 2, list: { columns: [{ path }] } } } };
}

/**
 * The rig options that give the credit exposure report its own run in
 * place of its route.
 *
 * @param run - The run.
 * @returns The options.
 */
function codedRun(run: TmCodedReportRun): TmEntityRigOptions {
  return {
    metadata: { codedReports: [
      {
        key: 'acme-credit-exposure',
        feature: 'acme',
        securable: ['acme.Customer', 'Read'],
        kind: 'Summary',
        titleKey: 'Acme_Report_CreditExposure',
        export: 'Platform',
        parameters: [{ key: 'AsOf', type: 'Date', required: true }],
      },
    ] },
    features: [tmFeature({ key: 'gl', reports: [tmCodedReport('acme-credit-exposure', { run })] })],
  };
}

/**
 * Fakes the page's timers and both its clocks: the progress bar's hold
 * reads `TM_NOW`, which is `Date.now()`, so a real `Date` beside fake
 * timers would let real time use up the hold.
 */
function fakeClock(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
}

/**
 * Moves the fake clock on and renders.
 *
 * @param ms - How far.
 */
async function step(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  TestBed.tick();
}

/** Lets pending work land and renders: by zero steps of the fake clock when it runs, else by real tasks. */
async function settle(): Promise<void> {
  if (!vi.isFakeTimers()) {
    await tmSettle();
    return;
  }
  for (let i = 0; i < 5; i++) {
    await step(0);
  }
}

/** Loads the default theme's tokens for the rest of the test, so heights and the bar's hold are the app's. */
function tokens(): void {
  const sheet = document.createElement('style');
  sheet.textContent = tmEmitCss(tmTokensDefault);
  document.head.appendChild(sheet);
  onTestFinished(() => sheet.remove());
}

/**
 * A CSS time in milliseconds, such as a token's `250ms` or `0.25s`.
 *
 * @param text - The time.
 * @returns The milliseconds.
 */
function cssMs(text: string): number {
  const match = /^\s*([\d.]+)(ms|s)\s*$/.exec(text);
  expect(match).not.toBeNull();
  return Number(match![1]) * (match![2] === 's' ? 1000 : 1);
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
  /** The output's box height, in pixels. */
  readonly outputHeight: number;
  /** The footer's box height, in pixels; `null` when it has none. */
  readonly footerHeight: number | null;
  /** The footer's rows text; `null` when it shows none. */
  readonly rows: string | null;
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
 * @param options - `clock` fakes the timers before the page renders; `rig` sets the rig up.
 * @returns The mounted page.
 */
async function mount(
  setup: (page: TmReportHostTest, rig: TmEntityRig) => void,
  providers: readonly Provider[] = [],
  options: { readonly clock?: boolean; readonly rig?: TmEntityRigOptions } = {},
): Promise<TmMounted> {
  const rig = await tmEntityRig({ ...options.rig, providers });
  if (options.clock === true) {
    fakeClock();
  }
  const fixture = TestBed.createComponent(TmReportHostTest);
  setup(fixture.componentInstance, rig);
  await settle();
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
        outputHeight: root.querySelector('.tm-report-host__output')?.getBoundingClientRect().height ?? 0,
        footerHeight: root.querySelector('.tm-report-host__footer')?.getBoundingClientRect().height ?? null,
        rows: root.querySelector('.tm-report-host__rows')?.textContent?.trim() ?? null,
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
 * The `tm.report.run` timings recorded so far, without their durations.
 *
 * @param rig - The rig.
 * @returns Each timing's properties.
 */
function runTimings(rig: TmEntityRig): Record<string, unknown>[] {
  return rig.telemetry
    .recent()
    .filter((item) => item.kind === 'timing' && item.name === 'tm.report.run')
    .map(({ props }) => {
      const { ms, ...rest } = props;
      expect(typeof ms).toBe('number');
      return rest;
    });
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
  afterEach(() => {
    vi.useRealTimers();
    seenSignals = [];
    TestBed.resetTestingModule();
  });

  describe('transport', () => {
    it('runs a stored list with its page of 200 and its count, and no long option', async () => {
      const { calls, harness: harnessOf } = await mount((_, rig) => rig.api.respond('reports/run', LIST));
      const harness = await harnessOf();
      expect(calls().length).toBe(1);
      expect(bodyOf(calls()[0])).toEqual({ id: 42, arguments: {}, take: 200, includeCount: true });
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
        take: 1000,
        includeCount: true,
      });
      page.host().setArgs({ From: '2025-01-01', Other: 3 });
      await tmSettle();
      expect(bodyOf(calls()[1])['arguments']).toEqual({ From: '2026-01-01', Other: 3 });
    });

    it("calls a coded report's route with its arguments in camelCase, and shows its one page whole with the count and no pager", async () => {
      const coded = tmReportResultFixture('List', { columns: [{ path: 'Name', label1: 'Name' }], rows: [['Acme'], ['Zeta']], count: 2 });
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

    it("runs a stored report whose kind is unknown with a summary's page and the count, so its totals show, then pages a list by its own size once an argument changes", async () => {
      const summary = tmReportResultFixture('Summary', {
        columns: [
          { path: 'Region', label1: 'Region' },
          { role: 'Measure', type: 'Numeric', scale: 0, label1: 'Amount' },
        ],
        rows: [
          ['East', '200'],
          ['West', '100'],
        ],
        totals: [null, '300'],
      });
      const { calls, page, rig, harness: harnessOf } = await mount((page, rig) => {
        rig.api.respond('reports/run', summary);
        page.document.set(undefined);
      });
      expect(bodyOf(calls()[0])).toEqual({ id: 42, arguments: {}, take: 1000, includeCount: true });
      const harness = await harnessOf();
      expect((await harness.getRows()).at(-1)).toEqual(['Total', '300']);
      expect((await harness.getFooter())?.rows).toBe('1–2 of 2 rows');

      // Another report, a list now known by its result: its next argument change pages by 200.
      rig.api.respond('reports/run', LIST);
      page.report.set({ id: 43 });
      await settle();
      expect(bodyOf(calls()[1])).toEqual({ id: 43, arguments: {}, take: 1000, includeCount: true });
      page.host().setArgs({ From: '2026-01-01' });
      await settle();
      expect(bodyOf(calls()[2])).toEqual({ id: 43, arguments: { From: '2026-01-01' }, take: 200, includeCount: true });
    });

    it("counts a list's first run of an unknown kind, shows its range and pages by the size it showed", async () => {
      const first = tmReportResultFixture('List', {
        columns: [{ path: 'Name', label1: 'Name' }],
        rows: Array.from({ length: 1000 }, (_, index): TmJson[] => [`Row ${index}`]),
        count: 1214,
      });
      const { calls, page, harness: harnessOf } = await mount((page, rig) => {
        rig.api.respond('reports/run', first);
        page.document.set(undefined);
      });
      const harness = await harnessOf();
      expect((await harness.getFooter())?.rows).toBe('1–1,000 of 1,214 rows');
      const pager = await harness.getPager();
      expect(pager).not.toBeNull();
      await pager!.next();
      await settle();
      expect(bodyOf(calls()[1])).toEqual({ id: 42, arguments: {}, skip: 1000, take: 1000, includeCount: true });

      // An argument change starts again from the first page, at the list's own size.
      page.host().setArgs({ From: '2026-01-01' });
      await settle();
      expect(bodyOf(calls()[2])).toEqual({ id: 42, arguments: { From: '2026-01-01' }, take: 200, includeCount: true });
    });

    it('refreshes a first run of an unknown kind at the page it shows, its size held until an argument changes', async () => {
      const first = tmReportResultFixture('List', { columns: [{ path: 'Name', label1: 'Name' }], rows: [['A'], ['B']], count: 1214 });
      const { calls, page, harness: harnessOf } = await mount((page, rig) => {
        rig.api.respond('reports/run', first);
        page.document.set(undefined);
      });
      expect(bodyOf(calls()[0])).toEqual({ id: 42, arguments: {}, take: 1000, includeCount: true });
      page.host().run();
      await settle();
      expect(bodyOf(calls()[1])).toEqual({ id: 42, arguments: {}, take: 1000, includeCount: true });

      // On the second page, a refresh asks for that page again.
      await (await (await harnessOf()).getPager())!.next();
      await settle();
      expect(bodyOf(calls()[2])).toEqual({ id: 42, arguments: {}, skip: 1000, take: 1000, includeCount: true });
      page.host().run();
      await settle();
      expect(bodyOf(calls()[3])).toEqual({ id: 42, arguments: {}, skip: 1000, take: 1000, includeCount: true });
    });

    it('matches argument keys ignoring case, as the server does: a bound value takes the parameter\'s spelling and wins over a supplied one', async () => {
      const { calls, page } = await mount((page, rig) => {
        rig.api.respond('reports/run', LIST);
        page.mode.set('card');
        page.declarations.set([{ key: 'CustomerId', type: 'Numeric', label1: 'Customer', required: true }]);
        page.parameters.set({ customerId: 7 });
      });
      expect(page.host().status()).toBe('ready');
      expect(bodyOf(calls()[0])).toEqual({ id: 42, arguments: { CustomerId: 7 }, take: 200, includeCount: true });
      page.host().setArgs({ CUSTOMERID: 8 });
      page.host().run();
      await tmSettle();
      expect(bodyOf(calls()[1])).toEqual({ id: 42, arguments: { CustomerId: 7 }, take: 200, includeCount: true });
    });

    it("exports the shown result's arguments, its defaults as that run evaluated them and a cleared one as null, while another run is pending", async () => {
      const shown = tmReportResultFixture('List', {
        id: 42,
        root: 'acme.Customer',
        columns: [{ path: 'Name', label1: 'Name' }],
        rows: [['Acme']],
        arguments: [
          { key: 'From', value: '2026-01-01', source: 'Supplied' },
          { key: 'To', value: '2026-12-09', source: 'Default' },
          { key: 'Region', source: 'Omitted' },
        ],
      });
      const next = pending();
      const { calls, page, rig } = await mount((_, rig) => {
        let call = 0;
        rig.api.respond('reports/run', () => (call++ === 0 ? Promise.resolve(shown) : next.promise));
      });
      page.host().setArgs({ From: '2026-02-01' });
      await tmSettle();
      expect(calls().length).toBe(2);

      rig.api.respond('reports/export', { fileName: 'r.xlsx', contentType: 'application/octet-stream', blob: new Blob(['x']) });
      await page.host().export();
      // The omitted Region is sent as null: an absent key would take its default on the server, which the screen's run did not.
      expect(bodyOf(calls('reports/export')[0])).toEqual({ id: 42, arguments: { From: '2026-01-01', To: '2026-12-09', Region: null } });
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
      const { calls, harness: harnessOf, peek } = await mount((_, rig) => rig.api.respond('reports/run', () => answer.promise), [], { clock: true });
      expect(peek().skeleton).toBe(true);
      await step(1999);
      expect(peek().cancel).toBeNull();
      await step(1);
      const cancel = peek().cancel;
      expect(cancel).not.toBeNull();
      cancel!.click();
      await settle();
      vi.useRealTimers();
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

    it('centres the still-running strip on the output, left to right and right to left', async () => {
      const answer = pending();
      const { fixture, peek } = await mount((_, rig) => rig.api.respond('reports/run', () => answer.promise), [], { clock: true });
      await step(2000);
      expect(peek().cancel).not.toBeNull();
      const root = fixture.nativeElement as HTMLElement;
      const centreOf = (selector: string): number => {
        const box = root.querySelector(selector)!.getBoundingClientRect();
        return box.left + box.width / 2;
      };
      const html = document.documentElement;
      const dir = html.getAttribute('dir');
      try {
        for (const direction of ['ltr', 'rtl']) {
          html.setAttribute('dir', direction);
          // Each direction's strip sits on the output's centre, at its own width, not a half of it.
          expect(Math.abs(centreOf('.tm-report-host__slow') - centreOf('.tm-report-host__output')), direction).toBeLessThanOrEqual(1);
          expect(root.querySelector('.tm-report-host__slow')!.getBoundingClientRect().width, direction).toBeLessThan(
            root.querySelector('.tm-report-host__output')!.getBoundingClientRect().width,
          );
        }
      } finally {
        if (dir === null) {
          html.removeAttribute('dir');
        } else {
          html.setAttribute('dir', dir);
        }
        answer.resolve(LIST);
      }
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
    it("reloads a spinner host in the foreground: dimmed under the bar, which holds across a supersede and stays its token's minimum", async () => {
      tokens();
      const answers = [pending(), pending()];
      const { fixture, page, harness: harnessOf, peek } = await mount(
        (page, rig) => {
          let call = 0;
          rig.api.respond('reports/run', () => answers[call++]!.promise);
          page.held.set(LIST);
        },
        [],
        { clock: true },
      );
      page.host().run();
      await settle();
      expect(peek()).toEqual(expect.objectContaining({ reloading: true, bar: true, busy: true }));
      const bar = (fixture.nativeElement as HTMLElement).querySelector('.tm-report-host__bar')!;
      const hold = cssMs(getComputedStyle(bar).getPropertyValue('--progress-min-visible'));

      // A newer run supersedes the first: the bar never blinks off.
      page.host().setArgs({ From: '2026-01-01' });
      await settle();
      expect(peek()).toEqual(expect.objectContaining({ reloading: true, bar: true }));

      // It lands at once: the output is current, and the bar holds for the token's minimum.
      answers[1]!.resolve(LIST_2);
      await settle();
      expect(peek()).toEqual(expect.objectContaining({ reloading: false, busy: false, bar: true }));
      await step(hold - 1);
      expect(peek().bar).toBe(true);
      await step(1);
      expect(peek().bar).toBe(false);
      vi.useRealTimers();
      expect(await (await harnessOf()).getRows()).toEqual([['Beta']]);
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

    it('clears a spinner host\'s held result on forbidden and not-found, as in every mode', async () => {
      let failure = new TmApiError({ kind: 'forbidden', status: 403 });
      const { page, harness: harnessOf } = await mount((page, rig) => {
        rig.api.respond('reports/run', () => Promise.reject(failure));
        page.held.set(LIST);
      });
      const harness = await harnessOf();
      page.host().run();
      await tmSettle();
      expect(page.host().result()).toBeUndefined();
      expect(await harness.getView()).toBe('error');

      page.held.set(LIST_2);
      failure = new TmApiError({ kind: 'not-found', status: 404 });
      page.host().run();
      await tmSettle();
      expect(page.host().result()).toBeUndefined();
    });

    it("keeps a silent host's held result on a failure and marks it stale, but clears it on forbidden", async () => {
      let failure: TmApiError = new TmApiError({ kind: 'unavailable', status: 503, traceId: '0af7651916cd43dd8448eb211c80319c' });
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
      // The marker's tooltip quotes the failed refresh's trace id for support.
      const marker = document.querySelector('.tm-report-host__stale')!;
      const described = marker.getAttribute('aria-describedby') ?? '';
      expect(document.getElementById(described)?.textContent).toBe(`Reference ${failure.traceId}`);

      failure = new TmApiError({ kind: 'forbidden', status: 403 });
      page.host().run();
      await tmSettle();
      expect(page.host().result()).toBeUndefined();
      expect(await harness.getView()).toBe('error');
    });
  });

  describe('a language switch', () => {
    const LOCALIZED: TmReportResult = { ...LIST, localized: true };
    const PAGED: TmReportResult = {
      ...tmReportResultFixture('List', {
        columns: [{ path: 'Name', label1: 'Name' }],
        rows: Array.from({ length: 200 }, (_, index): TmJson[] => [`Row ${index}`]),
        count: 500,
      }),
      localized: true,
    };
    const languages = { rig: { languages: 2 } } as const;

    it('runs nothing over a result that answers every language', async () => {
      const { calls } = await mount((page, rig) => rig.api.respond('reports/run', () => Promise.resolve(LIST)), [], languages);
      await tmSwitchLanguage('ar');
      expect(calls()).toHaveLength(1);
    });

    it('runs again in the foreground, over the same arguments and page, for a result that answers its own language', async () => {
      const answers: (() => void)[] = [];
      const { calls, page, peek, rig } = await mount(
        (page, rig) => {
          rig.api.respond('reports/run', () => new Promise<TmReportResult>((resolve) => answers.push(() => resolve({ ...LOCALIZED }))));
          page.refresh.set('silent');
        },
        [],
        languages,
      );
      answers[0]!();
      await tmSettle();
      expect(calls()).toHaveLength(1);

      await tmSwitchLanguage('ar');
      expect(calls()).toHaveLength(2);
      expect(bodyOf(calls()[1])).toEqual(bodyOf(calls()[0]));
      expect(optionsOf(calls()[1]).background).not.toBe(true);
      expect(peek().reloading).toBe(true);
      answers[1]!();
      await tmSettle();
      expect(calls()).toHaveLength(2);
      expect(page.host().status()).toBe('ready');
      expect(runTimings(rig).map((timing) => timing['trigger'])).toEqual(['open', 'language']);
    });

    it('runs again when the language moved while the run was on its way', async () => {
      const answers: (() => void)[] = [];
      const { calls } = await mount(
        (_, rig) => rig.api.respond('reports/run', () => new Promise<TmReportResult>((resolve) => answers.push(() => resolve({ ...LOCALIZED })))),
        [],
        languages,
      );
      await tmSwitchLanguage('ar');
      expect(calls()).toHaveLength(1);
      answers[0]!();
      await tmSettle();
      expect(calls()).toHaveLength(2);
    });

    it('starts at the first page, since another language orders the rows its own way', async () => {
      const { calls, harness: harnessOf } = await mount((_, rig) => rig.api.respond('reports/run', () => Promise.resolve({ ...PAGED })), [], languages);
      await (await (await harnessOf()).getPager())!.next();
      await tmSettle();
      expect(bodyOf(calls()[1])).toEqual(expect.objectContaining({ skip: 200, take: 200 }));

      await tmSwitchLanguage('ar');
      expect(calls()).toHaveLength(3);
      expect(bodyOf(calls()[2])).toEqual(bodyOf(calls()[0]));
    });

    it('never gives a run of new arguments the page of the result it replaces', async () => {
      const answer = pending();
      let held = false;
      const { calls, page, harness: harnessOf } = await mount(
        (_, rig) => rig.api.respond('reports/run', () => (held ? answer.promise : Promise.resolve({ ...PAGED }))),
        [],
        languages,
      );
      await (await (await harnessOf()).getPager())!.next();
      await tmSettle();

      // The new arguments are on their way, from the first page, over the second page's rows.
      held = true;
      page.host().setArgs({ From: '2026-01-01' });
      await tmSettle();
      const asked = bodyOf(calls()[2]);
      expect(asked).toEqual({ id: 42, arguments: { From: '2026-01-01' }, take: 200, includeCount: true });

      // A switch, and a refresh, ask for the same page of the same arguments.
      await tmSwitchLanguage('ar');
      expect(bodyOf(calls()[3])).toEqual(asked);
      page.host().run();
      await tmSettle();
      expect(bodyOf(calls()[4])).toEqual(asked);
    });

    it.each(['page', 'widget'] as const)('runs a chart again in a %s, and shows its points in the new order', async (mode) => {
      const chart = (names: readonly string[]): TmReportResult => ({
        ...tmReportResultFixture('Chart', {
          columns: [
            { path: 'Name', label1: 'Name' },
            { role: 'Measure', type: 'Numeric', label1: 'Count', scale: 0 },
          ],
          rows: names.map((name): TmJson[] => [name, '1']),
          chart: { type: 'column' },
        }),
        localized: true,
      });
      const { calls, page } = await mount(
        (page, rig) => {
          page.mode.set(mode);
          rig.api.respond('reports/run', () =>
            Promise.resolve(chart(TestBed.inject(TmLocalization).contentSlot() === 2 ? ['Beta', 'Alpha'] : ['Alpha', 'Beta'])),
          );
        },
        [],
        languages,
      );
      const names = (): unknown => page.host().result()?.table?.rows.rows.map((row) => row[0]);
      expect(names()).toEqual(['Alpha', 'Beta']);

      await tmSwitchLanguage('ar');
      expect(calls()).toHaveLength(2);
      expect(bodyOf(calls()[1])).toEqual(bodyOf(calls()[0]));
      expect(names()).toEqual(['Beta', 'Alpha']);
    });

    it('takes a result handed to it as one of the language it arrives in', async () => {
      const { calls } = await mount(
        (page, rig) => {
          rig.api.respond('reports/run', () => Promise.resolve({ ...LOCALIZED }));
          page.held.set({ ...LOCALIZED });
        },
        [],
        languages,
      );
      expect(calls()).toHaveLength(0);
      await tmSwitchLanguage('ar');
      expect(calls()).toHaveLength(1);
    });
  });

  describe("a chart's engine", () => {
    it.each([
      ['starts loading before the chart renders', false, 1],
      ['does not load for a host that is gone by the time its code arrives', true, 0],
    ] as const)('%s', async (_name, leaves, loads) => {
      const engine = vi.fn(() => new Promise<never>(() => undefined));
      await tmEntityRig({ providers: [{ provide: ɵTM_CHART_ENGINE, useValue: engine }] });
      const fixture = TestBed.createComponent(TmReportHostTest);
      fixture.componentInstance.held.set(
        tmReportResultFixture('Chart', {
          columns: [
            { path: 'Name', label1: 'Name' },
            { role: 'Measure', type: 'Numeric', label1: 'Count', scale: 0 },
          ],
          rows: [['Alpha', '1']],
          chart: { type: 'column' },
        }),
      );
      // The host asks for the chart's code as it renders, and the code never arrives before this call returns.
      fixture.detectChanges();
      // As its table, the chart never asks for the engine itself, so a load can only be the host's.
      fixture.componentInstance.host().asTable.set(true);
      if (leaves) {
        fixture.destroy();
      }
      await import('./tm-report-chart');
      await settle();
      expect(engine).toHaveBeenCalledTimes(loads);
    });
  });

  describe('states', () => {
    it('waits for a required parameter with neither a value nor a default, naming it, and sends no run', async () => {
      const { calls, page, harness: harnessOf } = await mount((page, rig) => {
        rig.api.respond('reports/run', LIST);
        page.declarations.set([{ key: 'From', type: 'Date', label1: 'From date', required: true }, { key: 'To', type: 'Date', required: true, default: 'today()' }]);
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
        page.declarations.set([{ key: 'From', type: 'Date', label1: 'From date' }]);
      });
      const harness = await harnessOf();
      expect(await harness.getState()).toBe('waiting');
      expect(await harness.getStateMessage()).toBe('Needed: From date');
    });

    it("drops a 422's waiting state as soon as a change of the bound arguments starts the run that may resolve it", async () => {
      const answer = pending();
      const { page, peek, harness: harnessOf } = await mount((page, rig) => {
        let call = 0;
        rig.api.respond('reports/run', () =>
          call++ === 0 ? Promise.reject(invalid({ code: 'Report.ArgumentInvalid', path: 'arguments.From' })) : answer.promise,
        );
        page.mode.set('widget');
        page.declarations.set([{ key: 'From', type: 'Date', label1: 'From date' }]);
        page.parameters.set({ From: 'soon' });
      });
      expect(await (await harnessOf()).getState()).toBe('waiting');

      page.parameters.set({ From: '2026-02-01' });
      await tmSettle();
      expect(page.host().status()).toBe('loading');
      expect(peek().skeleton).toBe(true);
      answer.resolve(LIST);
      await tmSettle();
      expect(page.host().status()).toBe('ready');
    });

    it("names a coded report's parameter its route's 422 names by its camelCase member alone", async () => {
      const { harness: harnessOf } = await mount((page, rig) => {
        rig.api.respond('acme-reports/credit-exposure', () => Promise.reject(invalid({ code: 'Report.ArgumentInvalid', path: 'asOf' })));
        page.report.set({ key: 'acme-credit-exposure' });
        page.document.set(undefined);
        page.declarations.set(undefined);
        page.parameters.set({ AsOf: 'soon' });
      });
      const harness = await harnessOf();
      expect(await harness.getState()).toBe('waiting');
      expect(await harness.getStateMessage()).toBe('Needed: AsOf');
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

  describe("the page's Edit and its own bar", () => {
    it('offers Edit in the too-much, needs-fixing and measure states while the page sets one, and runs it', async () => {
      const failures = [
        new TmApiError({ kind: 'limit', status: 413, code: 'limit', problem: { code: 'limit', status: 413, instance: 'trace-6', arguments: { limit: 'Report.TooManyRows' } } }),
        new TmApiError({ kind: 'query-invalid', status: 400, code: 'query-invalid' }),
        invalid({ code: 'Report.MeasureFailed', arguments: { reason: 'divide-by-zero', pointer: '/summary/columns/1' } }),
      ];
      for (const [index, failure] of failures.entries()) {
        TestBed.resetTestingModule();
        const edit = vi.fn();
        const { page, harness: harnessOf, fixture } = await mount((page, rig) => {
          rig.api.respond('reports/run', () => Promise.reject(failure));
          page.document.set(SUMMARY_DOCUMENT);
        });
        const harness = await harnessOf();
        expect(await harness.getState(), String(index)).toBe(['too-much', 'needs-fixing', 'measure'][index]);
        const button = (): HTMLButtonElement | null => (fixture.nativeElement as HTMLElement).querySelector('[data-tm-edit]');
        expect(button(), String(index)).toBeNull();

        page.host().ɵedit.set(edit);
        await tmSettle();
        expect(button()!.textContent.trim()).toBe('Edit');
        button()!.click();
        expect(edit).toHaveBeenCalledTimes(1);
      }
    });

    it("offers no Edit for a named inline report's document, which only a developer fixes", async () => {
      const { page, fixture, harness: harnessOf } = await mount((page, rig) => {
        rig.api.respond('reports/run', () => Promise.reject(invalid({ code: 'Report.PathUnknown', path: 'inline.document', arguments: { pointer: '/summary/columns/0' } })));
        page.report.set(SALES);
        page.parameters.set({ From: '2026-01-01' });
      });
      page.host().ɵedit.set(() => undefined);
      await tmSettle();
      expect(await (await harnessOf()).getState()).toBe('needs-fixing');
      expect((fixture.nativeElement as HTMLElement).querySelector('[data-tm-edit]')).toBeNull();
    });

    // The room the host holds while the bar's code loads is the bar's height at each width, so the output does not
    // move when the bar lands: below sm the compact bar, its sm button or a line of text when that is taller, even
    // with its summary still empty, from sm a line of sm fields with a label line over each, and in an assistant's
    // answer a line of sm fields with their labels inside. The bar's fields and its own rules are in the
    // components' styles, so the bar lands at the room's height here too; the button's stylesheet is the app's,
    // which a unit run does not load, so the sm size Reset and Parameters take is checked by their class.
    it('holds the room of the bar that replaces it while its code loads, below sm, from sm, and in an assistant', async () => {
      const initial = [window.innerWidth, window.innerHeight] as const;
      onTestFinished(() => browser.viewport(...initial));
      const cases = [
        { width: 390, mode: 'page', room: 'line' },
        { width: 1280, mode: 'page', room: 'label' },
        { width: 390, mode: 'assistant', room: 'line' },
        { width: 1280, mode: 'assistant', room: 'control' },
      ] as const;
      for (const { width, mode, room: expected } of cases) {
        TestBed.resetTestingModule();
        await browser.viewport(width, 900);
        tokens();
        const { fixture } = await mount(
          (page, rig) => {
            rig.api.respond('reports/run', LIST);
            page.mode.set(mode);
            page.declarations.set([{ key: 'From', type: 'Date', label1: 'From date' }]);
          },
          [],
          { rig: { deferBlocks: DeferBlockBehavior.Manual } },
        );
        const root = fixture.nativeElement as HTMLElement;
        // A line of text taller than the sm control, as a script with a tall leading sets.
        root.style.fontSize = '16px';
        root.style.lineHeight = '2';
        await tmSettle();

        // --- The bar's code still loading: its room, from the tokens the bar's parts take ---
        const token = (name: string): number => Number.parseFloat(getComputedStyle(root).getPropertyValue(name));
        const control = token('--field-height-sm') + token('--space-3');
        const heights = {
          line: 32 + token('--space-3'),
          label: token('--field-label-font-size') * token('--field-label-line-height') + token('--field-label-gap-sm') + control,
          control,
        };
        const room = root.querySelector('.tm-report-host__parameters');
        const shown = `${mode} at ${width}`;
        expect(room, shown).not.toBeNull();
        expect(room!.getBoundingClientRect().height, shown).toBeCloseTo(heights[expected], 1);

        const held = room!.getBoundingClientRect().height;

        // --- The bar lands in its place, as tall as its room; below sm its summary is still empty ---
        const [bar] = await fixture.getDeferBlocks();
        await bar!.render(DeferBlockState.Complete);
        await tmSettle();
        expect(root.querySelector('.tm-report-host__parameters'), shown).toBeNull();
        const landed = root.querySelector('tm-report-parameter-bar')!;
        if (expected === 'line') {
          expect(landed.querySelector('.tm-report-parameter-bar__summary')!.textContent!.trim(), shown).toBe('');
        }
        expect(landed.querySelector('button.tm-button')!.classList.contains('tm-button--sm'), shown).toBe(true);
        expect(landed.getBoundingClientRect().height, shown).toBeCloseTo(held, 1);
      }
    });

    it("offers Fill in that reaches a bar the page placed elsewhere, while the host shows none of its own", async () => {
      const fillIn = vi.fn();
      const { page, harness: harnessOf } = await mount((page, rig) => {
        rig.api.respond('reports/run', LIST);
        page.showParameters.set(false);
        page.declarations.set([{ key: 'From', type: 'Date', label1: 'From date', required: true }]);
      });
      const harness = await harnessOf();
      const action = (): string | null => document.querySelector('tm-report-host tm-empty-state[data-state] button')?.textContent.trim() ?? null;
      expect(await harness.getState()).toBe('waiting');
      expect(action()).toBeNull();

      page.host().ɵbar.set({ fillIn });
      await tmSettle();
      expect(action()).toBe('Fill in');
      await harness.clickStateAction();
      expect(fillIn).toHaveBeenCalledWith(['From']);
    });
  });

  describe('calculation errors', () => {
    /**
     * Mounts the named summary failing with a calculation error.
     *
     * @param args - The error's arguments.
     * @param report - The report; the named inline summary when absent.
     * @param document - The page's document, for a stored report.
     * @returns The harness.
     */
    async function failing(args: TmJsonObject, report: TmReportRef = SALES, document?: TmReportDocument): Promise<TmReportHostHarness> {
      const { harness: harnessOf } = await mount((page, rig) => {
        rig.api.respond('reports/run', () => Promise.reject(invalid({ code: 'Report.MeasureFailed', arguments: args })));
        page.report.set(report);
        page.document.set(document);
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

    it("labels a stored report's first run from the page's document", async () => {
      const harness = await failing({ reason: 'overflow', pointer: '/summary/columns/1', row: ['Riyadh'] }, { id: 42 }, SUMMARY_DOCUMENT);
      expect(await harness.getStateMessage()).toBe('Unit price is too large at Riyadh.');
    });

    it("labels a pivot's measure by its pointer into the document's measures", async () => {
      const pivot: TmReportDocument = {
        formatVersion: 2,
        pivot: { rows: [{ path: 'Name' }], columns: [], measures: [{ expr: 'sum(Amount)', label1: 'Sales' }, { expr: 'sum(Amount) / sum(Qty)', label1: 'Margin' }] },
      };
      const harness = await failing({ reason: 'divide-by-zero', pointer: '/pivot/measures/1', row: ['Riyadh'], column: [] }, { id: 42 }, pivot);
      expect(await harness.getStateMessage()).toBe('Margin divides by zero at Riyadh × Total. Guard it with if(…).');
    });

    it("labels a measure from the held result's columns when no document is at hand", async () => {
      const held = tmReportResultFixture('Summary', {
        columns: [{ path: 'Name', label1: 'Name' }, { role: 'Measure', type: 'Numeric', label1: 'Unit price' }],
        rows: [['Acme', '3']],
      });
      const { page, harness: harnessOf } = await mount((page, rig) => {
        rig.api.respond('reports/run', () => Promise.reject(invalid({ code: 'Report.MeasureFailed', arguments: { reason: 'overflow', pointer: '/summary/columns/1', row: [] } })));
        page.document.set(undefined);
        page.held.set(held);
      });
      page.host().run();
      await tmSettle();
      expect(await (await harnessOf()).getStateMessage()).toBe('Unit price is too large at Total.');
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
        columns: [{ path: 'Name', label1: 'Name' }],
        rows: Array.from({ length: 3 }, (_, index): TmJson[] => [`Row ${index}`]),
        count: 2500,
        totalsOmitted: true,
      });
      const { calls, harness: harnessOf, page } = await mount((page, rig) => {
        rig.api.respond('reports/run', big);
        page.document.set({ formatVersion: 2, summary: { columns: [{ path: 'Name' }], totals: true } });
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
      const capped = tmReportResultFixture('List', { columns: [{ path: 'Name', label1: 'Name' }], rows: [['A']], count: 10000, countCapped: true });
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

    it('keeps the output and the footer at one height through first load, an error, waiting and a result, in a page and a card', async () => {
      tokens();
      for (const mode of ['page', 'card'] as const) {
        const answers = [pending(), pending()];
        const { page, peek } = await mount((page, rig) => {
          let call = 0;
          rig.api.respond('reports/run', () => answers[call++]!.promise);
          page.mode.set(mode);
          page.document.set(undefined);
          // The page's bar shows one field throughout.
          page.declarations.set([{ key: 'From', type: 'Date' }]);
        });
        const first = peek();
        expect(first.skeleton).toBe(true);
        expect(first.footerHeight).toBeGreaterThan(0);

        answers[0]!.reject(new TmApiError({ kind: 'unavailable', status: 503 }));
        await tmSettle();
        const failed = peek();
        expect(failed.skeleton).toBe(false);

        answers[1]!.resolve(tmReportResultFixture('Summary', {
          columns: [{ path: 'Name', label1: 'Name' }],
          rows: [['A']],
          count: 2500,
          totalsOmitted: true,
        }));
        page.host().run();
        await tmSettle();
        const loaded = peek();
        expect(loaded.rows ?? 'card').toBe(mode === 'page' ? '1–1 of 2,500 rows' : 'card');

        page.declarations.set([{ key: 'From', type: 'Date', required: true }]);
        await tmSettle();
        const waiting = peek();

        for (const state of [failed, loaded, waiting]) {
          expect({ mode, output: state.outputHeight, footer: state.footerHeight }).toEqual({ mode, output: first.outputHeight, footer: first.footerHeight });
        }
        TestBed.resetTestingModule();
      }
    });

    it('returns the range and the pager to the page shown when a run to another page is cancelled', async () => {
      const next = pending();
      const { fixture, page, peek, calls, harness: harnessOf } = await mount((page, rig) => {
        let call = 0;
        rig.api.respond('reports/run', () => (call++ === 0 ? Promise.resolve(tmReportResultFixture('List', { columns: [{ path: 'Name', label1: 'Name' }], rows: [['A']], count: 500 })) : next.promise));
      });
      // A click, not the pager's harness, which would wait for the run in flight.
      (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.tm-pager__next')!.click();
      await tmSettle();
      expect(bodyOf(calls()[1])).toEqual(expect.objectContaining({ skip: 200, take: 200 }));
      expect(peek()).toEqual(expect.objectContaining({ reloading: true, rows: '1–1 of 500 rows' }));
      page.host().cancel();
      await tmSettle();
      const harness = await harnessOf();
      expect((await harness.getFooter())?.rows).toBe('1–1 of 500 rows');
      expect(await (await harness.getPager())!.isPreviousDisabled()).toBe(true);
    });
  });

  describe('another report', () => {
    it("starts clean: no supplied arguments, held result, problem, notice or expansion of the report before", async () => {
      const answer = pending();
      const { fixture, calls, page, peek } = await mount((page, rig) => {
        let call = 0;
        rig.api.respond('reports/run', () => (call++ < 2 ? Promise.resolve(LIST) : answer.promise));
      });
      page.host().setArgs({ From: '2026-01-01' });
      await tmSettle();
      page.host().ɵnotify('Notice');
      page.expansion.set({ rows: [1], columns: [] });
      await tmSettle();

      page.report.set({ id: 43 });
      await tmSettle();
      expect(bodyOf(calls()[2])).toEqual({ id: 43, arguments: {}, take: 200, includeCount: true });
      expect(page.host().args()).toEqual({});
      expect(page.host().result()).toBeUndefined();
      expect(peek()).toEqual(expect.objectContaining({ skeleton: true, reloading: false }));
      expect((fixture.nativeElement as HTMLElement).querySelector('.tm-report-host__notice')).toBeNull();
      expect(page.expansion()).toBeUndefined();
    });

    it("runs an unnamed inline report's new document over what it had: its arguments, held result, notice and expansion", async () => {
      const answer = pending();
      const { fixture, calls, page, peek, harness: harnessOf } = await mount((page, rig) => {
        let call = 0;
        rig.api.respond('reports/run', () => (call++ < 2 ? Promise.resolve(LIST) : answer.promise));
        page.report.set(inlineList('Name'));
      });
      page.host().setArgs({ From: '2026-01-01' });
      await tmSettle();
      page.host().ɵnotify('Preview is out of date');
      page.expansion.set({ rows: [1], columns: [] });
      await tmSettle();

      page.report.set(inlineList('Code'));
      await tmSettle();
      expect(calls().length).toBe(3);
      expect(bodyOf(calls()[2])).toEqual(
        expect.objectContaining({
          inline: expect.objectContaining({ document: { formatVersion: 2, list: { columns: [{ path: 'Code' }] } } }),
          arguments: { From: '2026-01-01' },
        }),
      );
      expect(page.host().args()).toEqual({ From: '2026-01-01' });
      expect(peek()).toEqual(expect.objectContaining({ skeleton: false, reloading: true }));
      expect((fixture.nativeElement as HTMLElement).querySelector('.tm-report-host__notice')).not.toBeNull();
      expect(page.expansion()).toEqual({ rows: [1], columns: [] });

      answer.resolve(LIST_2);
      await tmSettle();
      expect(await (await harnessOf()).getRows()).toEqual([['Beta']]);
    });

    it("runs an unnamed inline report's new document over a bound held result, which reloads", async () => {
      const answer = pending();
      const { calls, page, peek, harness: harnessOf } = await mount((page, rig) => {
        rig.api.respond('reports/run', () => answer.promise);
        page.report.set(inlineList('Name'));
        page.held.set(LIST);
      });
      expect(calls()).toEqual([]);

      page.report.set(inlineList('Code'));
      await tmSettle();
      expect(calls().length).toBe(1);
      expect(bodyOf(calls()[0])).toEqual(
        expect.objectContaining({ inline: expect.objectContaining({ document: { formatVersion: 2, list: { columns: [{ path: 'Code' }] } } }) }),
      );
      expect(peek()).toEqual(expect.objectContaining({ skeleton: false, reloading: true }));
      expect(page.host().result()).toBe(LIST);

      answer.resolve(LIST_2);
      await tmSettle();
      expect(await (await harnessOf()).getRows()).toEqual([['Beta']]);
    });

    it('keeps the arguments when the same report is named anew', async () => {
      const { calls, page } = await mount((_, rig) => rig.api.respond('reports/run', LIST));
      page.host().setArgs({ From: '2026-01-01' });
      await tmSettle();
      page.report.set({ id: 42 });
      await tmSettle();
      expect(calls().length).toBe(2);
      expect(page.host().args()).toEqual({ From: '2026-01-01' });
    });
  });

  describe("a coded report's own component", () => {
    it("hands a self-fetching component an abort signal that aborts on run(), on an argument change and on leaving", async () => {
      const { fixture, page, calls } = await mount(
        (page) => {
          page.report.set({ key: 'acme-own' });
          page.document.set(undefined);
          page.declarations.set(undefined);
        },
        [],
        { rig: ownComponent() },
      );
      await tmSettleUntil(() => (fixture.nativeElement as HTMLElement).querySelector('.own') !== null, 'the component shows');
      expect(calls()).toEqual([]);
      expect(seenSignals.length).toBe(1);
      expect(seenSignals[0]!.aborted).toBe(false);

      page.host().run();
      await tmSettle();
      expect(seenSignals.length).toBe(2);
      expect(seenSignals[0]!.aborted).toBe(true);
      expect(seenSignals[1]!.aborted).toBe(false);

      page.host().setArgs({ Customer: 1 });
      await tmSettle();
      expect(seenSignals.length).toBe(3);
      expect(seenSignals[1]!.aborted).toBe(true);

      fixture.destroy();
      expect(seenSignals[2]!.aborted).toBe(true);
    });

    it("tells a coded report's own run, and a component through its host, whether a run is a background one", async () => {
      const told: (boolean | undefined)[] = [];
      const { page } = await mount(
        (page) => {
          page.report.set({ key: 'acme-credit-exposure' });
          page.document.set(undefined);
          page.declarations.set(undefined);
          page.parameters.set({ AsOf: '2026-12-01' });
          page.refresh.set('silent');
        },
        [],
        {
          rig: codedRun((_api, _args, options) => {
            told.push(options.background);
            return Promise.resolve(LIST);
          }),
        },
      );
      expect(told).toEqual([undefined]);
      expect(page.host().background()).toBe(false);

      page.host().run();
      await tmSettle();
      expect(told).toEqual([undefined, true]);
      expect(page.host().background()).toBe(true);

      page.host().run({ background: false });
      await tmSettle();
      expect(told).toEqual([undefined, true, undefined]);
      expect(page.host().background()).toBe(false);
    });

    it("shows a route-backed report's component in place of its renderer, and the host's own skeleton and states around it", async () => {
      const answer = pending();
      const { fixture, page, harness: harnessOf, peek } = await mount(
        (page, rig) => {
          let call = 0;
          rig.api.respond('acme-reports/credit-exposure', () => (call++ === 0 ? answer.promise : Promise.reject(new TmApiError({ kind: 'limit', status: 413, code: 'limit-exceeded', problem: { code: 'limit-exceeded', instance: 't', status: 413, arguments: { limit: 'MaxTake' } } }))));
          page.report.set({ key: 'acme-credit-exposure' });
          page.document.set(undefined);
          page.declarations.set(undefined);
          page.parameters.set({ AsOf: '2026-10-20' });
        },
        [],
        { rig: ownComponent() },
      );
      const root = fixture.nativeElement as HTMLElement;
      expect(peek().skeleton).toBe(true);
      answer.resolve(tmReportResultFixture('Summary', { columns: [{ path: 'Name' }], rows: [['A']] }));
      await tmSettleUntil(() => root.querySelector('.own') !== null, 'the component shows the result');
      expect(root.querySelector('tm-report-table')).toBeNull();

      page.host().run();
      await tmSettle();
      const harness = await harnessOf();
      expect(await harness.getState()).toBe('too-much');
      expect(root.querySelector('.own')).toBeNull();
    });
  });

  describe('telemetry', () => {
    it('times each run by its kind, source, mode, trigger and outcome', async () => {
      const answer = pending();
      let failing = false;
      const { page, rig, peek } = await mount((page, rig) => {
        let call = 0;
        rig.api.respond('reports/run', () => {
          call++;
          if (failing) {
            return Promise.reject(invalid({ code: 'Report.ArgumentRequired', path: 'arguments.From' }));
          }
          return call === 3 ? answer.promise : Promise.resolve(call === 2 ? tmReportResultFixture('List', { columns: [{ path: 'Name' }], rows: [] }) : LIST);
        });
      });
      page.host().setArgs({ From: '2026-01-01' });
      await tmSettle();
      page.host().run();
      await tmSettle();
      expect(peek().reloading).toBe(true);
      page.host().cancel();
      await tmSettle();
      failing = true;
      page.host().run();
      await tmSettle();
      expect(runTimings(rig)).toEqual([
        { kind: 'list', source: 'stored', mode: 'page', trigger: 'open', outcome: 'ok' },
        { kind: 'list', source: 'stored', mode: 'page', trigger: 'arguments', outcome: 'empty' },
        { kind: 'list', source: 'stored', mode: 'page', trigger: 'refresh', outcome: 'cancelled' },
        { kind: 'list', source: 'stored', mode: 'page', trigger: 'refresh', outcome: 'waiting' },
      ]);
    });

    it("names a silent refresh's trigger, an inline report's source and a failure's outcome", async () => {
      const { page, rig } = await mount((page, rig) => {
        rig.api.respond('reports/run', () => Promise.reject(new TmApiError({ kind: 'unavailable', status: 503 })));
        page.report.set(SALES);
        page.parameters.set({ From: '2026-01-01' });
        page.mode.set('widget');
        page.refresh.set('silent');
        page.held.set(tmReportResultFixture('Summary', { columns: [{ path: 'Name' }], rows: [['A']] }));
      });
      page.host().run();
      await tmSettle();
      expect(runTimings(rig)).toEqual([{ kind: 'summary', source: 'inline', mode: 'widget', trigger: 'silent', outcome: 'error' }]);
    });
  });
});
