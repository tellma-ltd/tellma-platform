// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { computed, signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  TmApiError,
  type TmDownloadOptions,
  type TmEntityDeclarationInput,
  type TmJson,
  type TmJsonObject,
  type TmQueryRowSet,
} from '@tellma/core';
import { TmOutcomeToasts } from '@tellma/core/attention';
import { TmPageContextHarness, TmSearchPageHarness, tmTestEntities, type TmFakeApi, type TmFakeApiCall } from '@tellma/core-testing';
import { TM_DEVICE_TIME_ZONE, TmBreakpoints, type TmBreakpoint } from '@tellma/core-ui';
import { TM_SEARCH_STRINGS_AR } from '@tellma/locale-ar/search-strings';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { tmUseTokens } from '../../src/routes/tm-axe.testing.util';
import { tmGapOf, tmLayoutContainer, tmLayoutItems, tmSpaceBetween } from '../../src/routes/tm-layout.testing.util';
import { TM_TEST_CUSTOMERS } from './tm-search.testing.util';
import { ɵTM_IMPORT_CHECK_STRINGS_EN } from './tm-import-check-strings';
import { ɵTM_IMPORT_DIALOG_STRINGS_EN } from './tm-import-dialog-strings';
import { ɵTM_SEARCH_TRANSFER_STRINGS_EN } from './tm-search-transfer-strings';

// The search page's Export controls over the entity rig's customers, routed
// at /17/customers and answered by the fake API: the Export menu's three
// files and the Import button beside it, their place in More below sm and
// their absence while rows are selected, and their stand-in before their
// code lands; the grid's export with the columns on screen (an image column
// left out, a user's expression headed by itself, a zoned column headed
// without the zone) and the query's clauses (the leaves and the named
// filters) without paging; the export for import and
// the template; the selection's exports from the Actions menu, with the ids
// and the order; a capped count straight to the background, and a row
// limit's 413 retried there when the server names it the remedy, and
// presented when it names none; the Exporting… toast's progress, Cancel,
// leaving the page and a failure; an export the user may not run; an entity with one export; the
// telemetry; and the Arabic of the controls and the import dialog.

/** One customer as the fake server holds it, by select term. */
type TmCustomerRow = Readonly<Record<string, TmJson>>;

/** Customers' search members under test: three columns and the image, ordered by code. */
const CUSTOMER: Partial<TmEntityDeclarationInput<'acme.Customer'>> = { columns: ['Code', 'Name', 'Image'], orderBy: 'Code' };

/** The breakpoints from the narrowest up. */
const WIDTHS: readonly TmBreakpoint[] = ['xs', 'sm', 'md', 'lg', 'xl', 'xxl'];

/** A downloaded workbook, as the fake API answers an export. */
const WORKBOOK = { fileName: 'Customers.xlsx', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', blob: new Blob(['xlsx']) };

/**
 * The customers the fake server holds: `count` of them, coded in order.
 *
 * @param count - How many.
 * @returns The rows.
 */
function customers(count: number): readonly TmCustomerRow[] {
  return Array.from({ length: count }, (_, index) => ({ Id: index + 1, Code: `C-${String(index + 1).padStart(3, '0')}`, Name1: `Customer ${index + 1}`, IsActive: true }));
}

/**
 * The answer of a query over rows: the page the body's skip and take name, each row's terms in the select's order, and the count.
 *
 * @param all - The rows.
 * @param extra - Members beside the rows and the count, such as a capped count.
 * @returns The responder.
 */
function answer(all: readonly TmCustomerRow[], extra: TmJsonObject = {}): (call: TmFakeApiCall) => TmJsonObject {
  return (call) => {
    const body = call.body as TmJsonObject;
    const terms = String(body['select']).split(',');
    const skip = Number(body['skip'] ?? 0);
    const take = Number(body['take'] ?? all.length);
    const rows: TmQueryRowSet = {
      columns: terms.map((term) => ({ name: term, type: 'String', nullable: true, groupingKey: false, path: term.split('.') })),
      rows: all.slice(skip, skip + take).map((row) => terms.map((term) => row[term] ?? null)),
    };
    return { rows, count: all.length, ...extra } as unknown as TmJsonObject;
  };
}

/** What a spec opens the page with. */
interface TmOpenOptions extends TmEntityRigOptions {
  /** The address; the customers' search page when omitted. */
  readonly url?: string;
  /** The query's answer; three customers when omitted. */
  readonly respond?: (call: TmFakeApiCall) => TmJsonObject;
  /** The width the page opens at; `xl` when omitted. */
  readonly width?: TmBreakpoint;
}

/** What a spec drives. */
interface TmOpened {
  /** The rig. */
  readonly rig: TmEntityRig;
  /** The fake API. */
  readonly api: TmFakeApi;
  /** The page's harness. */
  readonly page: TmSearchPageHarness;
  /** The width the breakpoints report, which a spec sets as a resize would. */
  readonly width: WritableSignal<TmBreakpoint>;
}

/**
 * Whether the page is settled: rendered, and no read runs.
 *
 * @returns Whether it is.
 */
function settled(): boolean {
  const region = document.querySelector('tm-search-host .tm-search-host__region');
  return region !== null && region.getAttribute('aria-busy') !== 'true';
}

/**
 * Opens the customers' search page and waits for its first read, its Export controls' code and its selection bar's.
 *
 * @param options - The rig's options, the address, the answer and the width.
 * @returns What the spec drives.
 */
async function open(options: TmOpenOptions = {}): Promise<TmOpened> {
  const width = signal<TmBreakpoint>(options.width ?? 'xl');
  const breakpoints: Partial<TmBreakpoints> = {
    current: width.asReadonly(),
    atLeast: (at) => computed(() => WIDTHS.indexOf(width()) >= WIDTHS.indexOf(at)),
  };
  const providers = [{ provide: TmBreakpoints, useValue: breakpoints }, ...(options.providers ?? [])];
  const rig = await tmEntityRig({ access: { isSystem: true }, customer: CUSTOMER, ...options, providers });
  rig.api.respond('customers/query', options.respond ?? answer(customers(3)));
  await rig.router.navigateByUrl(options.url ?? '/17/customers');
  await tmSettleUntil(settled, 'the search page settles');
  await tmSettleUntil(() => document.querySelector('tm-search-host tm-search-transfer') !== null, 'the Export controls load');
  await tmSettleUntil(() => document.querySelector('tm-search-host tm-search-bulk') !== null, 'the selection bar loads');
  const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSearchPageHarness);
  return { rig, api: rig.api, page, width };
}

/**
 * The calls the fake API received on a route.
 *
 * @param api - The fake API.
 * @param route - The route.
 * @returns The calls, oldest first.
 */
function calls(api: TmFakeApi, route: string): TmFakeApiCall[] {
  return api.calls().filter((call) => call.route === route);
}

/**
 * The events of a name the page reported, by their properties.
 *
 * @param rig - The rig.
 * @param name - The event's name.
 * @returns Each event's properties, oldest first.
 */
function events(rig: TmEntityRig, name: string): unknown[] {
  return rig.telemetry
    .recent()
    .filter((item) => item.kind === 'event' && item.name === name)
    .map((item) => item.props);
}

/** The page context harness, whose invocations go through the dispatcher. */
function contexts(): TmPageContextHarness {
  return TestBed.inject(TmPageContextHarness);
}

/**
 * Watches the file saves: each object URL made and each link clicked, the link's download name recorded.
 *
 * @returns The names of the files saved, in order.
 */
function saves(): string[] {
  const names: string[] = [];
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:export');
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
  return names;
}

/**
 * The server's refusal of a download over its row limit.
 *
 * @param remedy - The route the server names as the remedy, the background export's start; `null` for none.
 * @returns The refusal.
 */
function rowLimit(remedy: string | null): TmApiError {
  const args = { limit: 'Excel.Export.RowLimitExceeded', actual: 70_000, maximum: 50_000, ...(remedy !== null && { remedy }) };
  return new TmApiError({ kind: 'limit', status: 413, code: 'limit', problem: { code: 'limit', arguments: args } as never });
}

/** The Exporting… toast as a spy sees it: its Cancel, its updates and whether it closed. */
interface TmExportingToast {
  /** Cancels the export, as the toast's Cancel does. */
  readonly cancel: () => void;
  /** The details the toast was updated with, oldest first. */
  readonly details: string[];
  /** Whether it closed. */
  closed: boolean;
}

/**
 * Watches the Exporting… toast in place of the real one.
 *
 * @returns The toasts shown, oldest first.
 */
function exportingToasts(): TmExportingToast[] {
  const shown: TmExportingToast[] = [];
  vi.spyOn(TestBed.inject(TmOutcomeToasts), 'exporting').mockImplementation((cancel) => {
    const toast: TmExportingToast = { cancel, details: [], closed: false };
    shown.push(toast);
    return {
      update: ({ detail }: { readonly detail?: string }) => void toast.details.push(detail ?? ''),
      close: () => void (toast.closed = true),
    } as unknown as ReturnType<TmOutcomeToasts['exporting']>;
  });
  return shown;
}

describe('the search page’s Export controls', () => {
  describe('in the toolbar', () => {
    it('offer Export grid and Export for import in the Export menu, and Import beside it, but not the template the Import dialog offers', async () => {
      const { page } = await open();
      const menu = await page.openExportMenu();
      expect(await menu.getItemLabels()).toEqual(['Export grid', 'Export for import']);
      expect(await (await page.getImport())!.getText()).toBe('Import');
    });

    it('move into More below sm, and give the selection bar their place while rows are selected', async () => {
      const { page, width } = await open({ width: 'xs' });
      expect(await page.getExport()).toBeNull();
      expect(await page.getImport()).toBeNull();
      expect((await (await page.openMore()).getItemLabels()).slice(0, 3)).toEqual(['Export grid', 'Export for import', 'Import']);

      width.set('xl');
      await tmSettle();
      await page.toggleRowSelected(0);
      await tmSettle();
      expect(await page.getExport()).toBeNull();
      expect(await page.getImport()).toBeNull();
      await page.clearSelection();
      await tmSettle();
      expect(await page.getExport()).not.toBeNull();
    });

    it('set Import one gap after Export, the Export menu taking no place between them', async () => {
      // The theme's tokens, so the toolbar's slot has its gap: without it it is none, and an extra item between the
      // two buttons would move nothing.
      onTestFinished(tmUseTokens());
      // A page wide enough to hold the toolbar, whose slot clips what it cannot hold.
      const viewport = [window.innerWidth, window.innerHeight] as const;
      await browser.viewport(1280, 900);
      onTestFinished(() => browser.viewport(...viewport));
      await open();

      // The Export menu's element sits between the two buttons, and the row they are items of is the toolbar's slot.
      const exportButton = document.querySelector('tm-search-host tm-search-transfer [data-tm-export]')!;
      const importButton = document.querySelector('tm-search-host tm-search-transfer [data-tm-import]')!;
      expect(exportButton.nextElementSibling?.tagName).toBe('TM-MENU');
      const row = tmLayoutContainer(exportButton)!;
      expect(tmLayoutItems(row)).toContain(importButton);
      expect(tmGapOf(row)).toBe(8);
      expect(tmSpaceBetween(exportButton, importButton)).toBeCloseTo(8, 1);
    });

    it('hold their place from the first frame with a stand-in of the same buttons, inert', async () => {
      // The stand-in sits outside the controls' deferred block, so it renders with the route's first frame; its
      // data-transfer says which controls show, and the global styles show it to match until the controls render.
      const { page, width } = await open();
      const standin = (): HTMLElement => document.querySelector('tm-search-host .tm-search-transfer-standin')!;
      expect(standin().hasAttribute('inert')).toBe(true);
      expect(standin().getAttribute('data-transfer')).toBe('import');
      expect([...standin().querySelectorAll('button')].map((button) => button.textContent!.trim())).toEqual(['Export', 'Import']);

      // --- None below sm, nor while rows are selected: the controls show there neither ---
      width.set('xs');
      await tmSettle();
      expect(standin().getAttribute('data-transfer')).toBeNull();
      width.set('xl');
      await tmSettle();
      await page.toggleRowSelected(0);
      await tmSettle();
      expect(standin().getAttribute('data-transfer')).toBeNull();
    });

    it('disable each file with its reason while the user may not export it', async () => {
      const { page } = await open({ access: { isSystem: false } });
      const exports = await page.getExport();
      expect(exports).not.toBeNull();
      const items = await (await page.openExportMenu()).getItems();
      expect(await Promise.all(items.map((item) => item.isDisabled()))).toEqual([true, true]);
      expect(await (await page.getImport())!.getDisabledReason()).not.toBeNull();
      expect(await contexts().invoke('search.export', { kind: 'grid' })).toEqual(expect.objectContaining({ outcome: 'refused' }));
    });

    it('show a plain Export button, and no Import, for an entity that offers the grid export only', async () => {
      // The customers offered export alone, as a child surface over an exporting owner is.
      const { chunk } = tmTestEntities();
      const entities = chunk.entities.map((entity) =>
        entity.name === 'acme.Customer' ? { ...entity, operations: entity.operations.filter((operation) => operation !== 'import') } : entity,
      );
      const { api, page } = await open({ chunk: { ...chunk, entities } });
      saves();
      exportingToasts();
      api.respond('customers/export', WORKBOOK);
      const button = (await page.getExport())!;
      expect(await (await button.host()).getAttribute('aria-haspopup')).toBeNull();
      expect(await page.getImport()).toBeNull();
      // Its stand-in is the one plain button too.
      expect(document.querySelector('tm-search-host .tm-search-transfer-standin')!.getAttribute('data-transfer')).toBe('export');

      await button.click();
      await tmSettleUntil(() => calls(api, 'customers/export').length === 1, 'the grid exports');
    });
  });

  describe('exporting the grid', () => {
    it('sends the columns on screen without the image, and the query’s clauses without paging, and saves the file', async () => {
      const { api, rig, page } = await open({ url: '/17/customers?q=acme' });
      const names = saves();
      const toasts = exportingToasts();
      api.respond('customers/export', (call: TmFakeApiCall) => {
        (call.options as TmDownloadOptions).onProgress?.(2048);
        return WORKBOOK;
      });

      await (await page.openExportMenu()).clickItem('Export grid');
      await tmSettleUntil(() => names.length === 1, 'the file saves');

      expect(calls(api, 'customers/export').map((call) => call.body)).toEqual([
        {
          columns: [
            { expression: 'Code', header: 'Code' },
            { expression: 'Name', header: 'Name' },
          ],
          search: 'acme',
          orderBy: 'Code',
        },
      ]);
      expect(names).toEqual(['Customers.xlsx']);
      expect(toasts).toHaveLength(1);
      expect(toasts[0]!.details).toEqual(['2 kB received']);
      expect(toasts[0]!.closed).toBe(true);
      expect(events(rig, 'tm.search.export')).toEqual([{ kind: 'grid', scope: 'query', mode: 'sync', outcome: 'ok' }]);
    });

    it('sends the leaves and the named filters the read sends, and heads a zoned column without the grid’s zone', async () => {
      // The device in UTC and the tenant in Riyadh, so the grid heads the instant column with the tenant's zone.
      const { api, page } = await open({
        url: '/17/customers?f.Code=eq:A1&x.mine=1&x.shared=1',
        customer: { columns: ['Code', 'Name', 'CreatedAt'], orderBy: 'Code', filters: TM_TEST_CUSTOMERS.filters },
        providers: [{ provide: TM_DEVICE_TIME_ZONE, useValue: signal('UTC') }],
      });
      saves();
      exportingToasts();
      api.respond('customers/export', WORKBOOK);
      const read = calls(api, 'customers/query').at(-1)!.body as TmJsonObject;
      // A custom filter's leaf and a column filter's, and the named switch.
      expect(read['filters']).toEqual([expect.stringContaining('CreatedById = me()'), expect.stringContaining('Code')]);
      expect(read['namedFilters']).toEqual(['shared-with-me']);

      await (await page.openExportMenu()).clickItem('Export grid');
      await tmSettleUntil(() => calls(api, 'customers/export').length === 1, 'the export is sent');
      const body = calls(api, 'customers/export')[0]!.body as TmJsonObject;
      expect(body['filters']).toEqual(read['filters']);
      expect(body['namedFilters']).toEqual(['shared-with-me']);
      const gridHeader = document.querySelector('tm-search-host [role="columnheader"][data-key="CreatedAt"]')!.textContent!.trim();
      expect(gridHeader).toContain('(GMT+3)');
      const createdAt = (body['columns'] as TmJsonObject[]).find((column) => column['expression'] === 'CreatedAt')!;
      expect(createdAt['header']).toBe(gridHeader.replace('(GMT+3)', '').trim());
    });

    it('heads a user’s expression column with the expression itself', async () => {
      const { api, page } = await open();
      saves();
      exportingToasts();
      api.respond('customers/export', WORKBOOK);
      await contexts().invoke('search.set-columns', { columns: ['Code', { expression: 'CreditLimit * 2' }] });
      await tmSettleUntil(settled, 'the columns read');

      await (await page.openExportMenu()).clickItem('Export grid');
      await tmSettleUntil(() => calls(api, 'customers/export').length === 1, 'the export is sent');
      expect((calls(api, 'customers/export')[0]!.body as TmJsonObject)['columns']).toEqual([
        { expression: 'Code', header: 'Code' },
        { expression: 'CreditLimit * 2', header: 'CreditLimit * 2' },
      ]);
    });

    it('starts a capped count in the background at once, and toasts the job', async () => {
      const { api, rig, page } = await open({ respond: answer(customers(60), { count: 10_000, countCapped: true }) });
      const started = vi.spyOn(TestBed.inject(TmOutcomeToasts), 'jobStarted').mockReturnValue(undefined as never);
      api.respond('customers/export/start', { jobId: 81, resourceId: null });

      expect(await contexts().invoke('search.export', { kind: 'grid' })).toEqual({ outcome: 'done', data: { jobId: 81 } });
      expect(calls(api, 'customers/export')).toEqual([]);
      expect(calls(api, 'customers/export/start')).toHaveLength(1);
      expect(started).toHaveBeenCalledWith(81);
      expect(events(rig, 'tm.search.export')).toEqual([{ kind: 'grid', scope: 'query', mode: 'background', outcome: 'ok' }]);
      void page;
    });

    it('starts the same body in the background when the download is over the row limit the background export takes', async () => {
      const { api, rig } = await open();
      exportingToasts();
      const started = vi.spyOn(TestBed.inject(TmOutcomeToasts), 'jobStarted').mockReturnValue(undefined as never);
      api.respond('customers/export', () => {
        throw rowLimit('export/start');
      });
      api.respond('customers/export/start', { jobId: 82, resourceId: null });

      expect(await contexts().invoke('search.export', { kind: 'grid' })).toEqual({ outcome: 'done', data: { jobId: 82 } });
      expect(calls(api, 'customers/export/start').map((call) => call.body)).toEqual(calls(api, 'customers/export').map((call) => call.body));
      expect(started).toHaveBeenCalledWith(82);
      expect(events(rig, 'tm.search.export')).toEqual([{ kind: 'grid', scope: 'query', mode: 'background', outcome: 'ok' }]);
    });

    it('starts an export for import in the background on its own remedy', async () => {
      const { api } = await open();
      exportingToasts();
      vi.spyOn(TestBed.inject(TmOutcomeToasts), 'jobStarted').mockReturnValue(undefined as never);
      api.respond('customers/export-for-import', () => {
        throw rowLimit('export-for-import/start');
      });
      api.respond('customers/export-for-import/start', { jobId: 83, resourceId: null });

      expect(await contexts().invoke('search.export', { kind: 'for-import' })).toEqual({ outcome: 'done', data: { jobId: 83 } });
      expect(calls(api, 'customers/export-for-import/start')).toHaveLength(1);
    });

    it.each([
      ['grid', 'customers/export', 'export-for-import/start'],
      ['grid', 'customers/export', 'export/split'],
      ['for-import', 'customers/export-for-import', 'export/start'],
      ['for-import', 'customers/export-for-import', 'export/split'],
    ] as const)('presents a row limit of the %s export (%s) whose remedy is %s, which is not its own, and starts nothing', async (kind, route, remedy) => {
      const { api } = await open();
      exportingToasts();
      const { TmErrorPresenter } = await import('@tellma/core/errors');
      const presented = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined as never);
      api.respond(route, () => {
        throw rowLimit(remedy);
      });

      expect(await contexts().invoke('search.export', { kind })).toEqual({ outcome: 'failed', error: expect.any(TmApiError) });
      await tmSettleUntil(() => presented.mock.calls.length === 1, 'the refusal is presented');
      expect(api.calls().filter((call) => call.route.endsWith('/start'))).toEqual([]);
    });

    it('presents a row limit the server names no remedy for, a child sheet’s, and starts nothing', async () => {
      const { api, rig } = await open();
      exportingToasts();
      const { TmErrorPresenter } = await import('@tellma/core/errors');
      const presented = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined as never);
      api.respond('customers/export', () => {
        throw rowLimit(null);
      });

      expect(await contexts().invoke('search.export', { kind: 'grid' })).toEqual({ outcome: 'failed', error: expect.any(TmApiError) });
      expect(calls(api, 'customers/export/start')).toEqual([]);
      await tmSettleUntil(() => presented.mock.calls.length === 1, 'the refusal is presented');
      expect(events(rig, 'tm.search.export')).toEqual([{ kind: 'grid', scope: 'query', mode: 'sync', outcome: 'error' }]);
    });

    it("presents a download's gateway error as a call that only read, which offers Try again", async () => {
      const { api } = await open();
      exportingToasts();
      const { TmErrorPresenter } = await import('@tellma/core/errors');
      const presented = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined as never);
      const error = new TmApiError({ kind: 'server', status: 502, code: 'unexpected-response' });
      api.respond('customers/export', () => {
        throw error;
      });

      await contexts().invoke('search.export', { kind: 'grid' });
      await tmSettleUntil(() => presented.mock.calls.length === 1, 'the failure is presented');
      expect(presented).toHaveBeenCalledWith(error, { kind: 'action', entity: 'acme.Customer', mutation: false });
    });

    it("presents a background start's gateway error as one that may have started its job", async () => {
      const { api } = await open();
      exportingToasts();
      const { TmErrorPresenter } = await import('@tellma/core/errors');
      const presented = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined as never);
      const error = new TmApiError({ kind: 'server', status: 502, code: 'unexpected-response' });
      // Over the row limit, so the export goes on to its background start.
      api.respond('customers/export', () => {
        throw rowLimit('export/start');
      });
      api.respond('customers/export/start', () => {
        throw error;
      });

      await contexts().invoke('search.export', { kind: 'grid' });
      await tmSettleUntil(() => presented.mock.calls.length === 1, 'the failure is presented');
      expect(presented).toHaveBeenCalledWith(error, { kind: 'action', entity: 'acme.Customer', mutation: true });
    });

    it('stops when the page is left, saving nothing', async () => {
      const { api, rig } = await open();
      const names = saves();
      const toasts = exportingToasts();
      let release!: () => void;
      api.respond('customers/export', () => new Promise((resolve) => (release = () => resolve(WORKBOOK))));

      const running = contexts().invoke('search.export', { kind: 'grid' });
      await tmSettleUntil(() => toasts.length === 1, 'the toast shows');
      const signal = (calls(api, 'customers/export')[0]!.options as TmDownloadOptions).signal!;
      expect(signal.aborted).toBe(false);

      // --- A customer's details page: the search host ends, and its end aborts the download ---
      await rig.router.navigateByUrl('/17/customers/1');
      await tmSettleUntil(() => document.querySelector('tm-search-host') === null, 'the page is left');
      expect(signal.aborted).toBe(true);
      expect(await running).toEqual({ outcome: 'cancelled' });
      release();
      await tmSettle();
      expect(names).toEqual([]);
      expect(toasts[0]!.closed).toBe(true);
      expect(events(rig, 'tm.search.export')).toEqual([{ kind: 'grid', scope: 'query', mode: 'sync', outcome: 'cancelled' }]);
    });

    it('stops on Cancel, saving nothing', async () => {
      const { api, rig } = await open();
      const names = saves();
      const toasts = exportingToasts();
      let release!: () => void;
      api.respond('customers/export', () => new Promise((resolve) => (release = () => resolve(WORKBOOK))));

      const running = contexts().invoke('search.export', { kind: 'grid' });
      await tmSettleUntil(() => toasts.length === 1, 'the toast shows');
      toasts[0]!.cancel();
      expect(await running).toEqual({ outcome: 'cancelled' });
      release();
      await tmSettle();
      expect(names).toEqual([]);
      expect(toasts[0]!.closed).toBe(true);
      expect(events(rig, 'tm.search.export')).toEqual([{ kind: 'grid', scope: 'query', mode: 'sync', outcome: 'cancelled' }]);
    });
  });

  describe('exporting for import', () => {
    it('sends the query’s rows with no columns, and the template no rows at all', async () => {
      const { api, rig } = await open({ url: '/17/customers?inactive=1' });
      saves();
      exportingToasts();
      api.respond('customers/export-for-import', WORKBOOK);

      await contexts().invoke('search.export', { kind: 'for-import' });
      await contexts().invoke('search.export', { kind: 'template' });
      expect(calls(api, 'customers/export-for-import').map((call) => call.body)).toEqual([{ orderBy: 'Code', includeInactive: true }, { ids: [] }]);
      expect(events(rig, 'tm.search.export')).toEqual([
        { kind: 'for-import', scope: 'query', mode: 'sync', outcome: 'ok' },
        { kind: 'template', scope: 'query', mode: 'sync', outcome: 'ok' },
      ]);
    });

    it('never starts the template in the background, whatever the count', async () => {
      const { api } = await open({ respond: answer(customers(60), { count: 10_000, countCapped: true }) });
      saves();
      exportingToasts();
      api.respond('customers/export-for-import', WORKBOOK);
      expect(await contexts().invoke('search.export', { kind: 'template' })).toEqual({ outcome: 'done' });
      expect(calls(api, 'customers/export-for-import/start')).toEqual([]);
    });
  });

  describe('exporting the selection', () => {
    it('sends the selected ids with the order from the Actions menu', async () => {
      const { api, rig, page } = await open();
      saves();
      exportingToasts();
      api.respond('customers/export', WORKBOOK);
      api.respond('customers/export-for-import', WORKBOOK);
      await page.toggleRowSelected(0);
      await page.toggleRowSelected(2);
      await tmSettle();

      await (await page.openSelectionActions()).clickItem('Export');
      await tmSettleUntil(() => calls(api, 'customers/export').length === 1, 'the grid exports');
      await tmSettle();
      await (await page.openSelectionActions()).clickItem('Export for import');
      await tmSettleUntil(() => calls(api, 'customers/export-for-import').length === 1, 'the rows export for import');

      expect(calls(api, 'customers/export')[0]!.body).toEqual({
        columns: [
          { expression: 'Code', header: 'Code' },
          { expression: 'Name', header: 'Name' },
        ],
        ids: [1, 3],
        orderBy: 'Code',
      });
      expect(calls(api, 'customers/export-for-import')[0]!.body).toEqual({ ids: [1, 3], orderBy: 'Code' });
      expect(events(rig, 'tm.search.export')).toEqual([
        { kind: 'grid', scope: 'selection', mode: 'sync', outcome: 'ok' },
        { kind: 'for-import', scope: 'selection', mode: 'sync', outcome: 'ok' },
      ]);
    });

    it('refuses an export of no selection', async () => {
      await open();
      expect(await contexts().invoke('search.export', { kind: 'grid', scope: 'selection' })).toEqual({ outcome: 'refused', reason: 'disabled' });
    });
  });
});

describe('the Excel strings', () => {
  /**
   * The key paths of a string tree.
   *
   * @param tree - The tree.
   * @param prefix - The path so far.
   * @returns The paths, sorted.
   */
  function keyPaths(tree: Readonly<Record<string, unknown>>, prefix = ''): string[] {
    return Object.entries(tree)
      .flatMap(([key, value]) => (typeof value === 'string' ? [`${prefix}${key}`] : keyPaths(value as Record<string, unknown>, `${prefix}${key}.`)))
      .sort();
  }

  /** The search page's Excel tables, each with the scope its Arabic sits under. */
  const tables = [
    ['searchTransfer', ɵTM_SEARCH_TRANSFER_STRINGS_EN],
    ['searchImport', ɵTM_IMPORT_DIALOG_STRINGS_EN],
    ['searchImportCheck', ɵTM_IMPORT_CHECK_STRINGS_EN],
  ] as const;

  it.each(tables)('have an Arabic for every English key under %s, and no other', (scope, english) => {
    expect(keyPaths(TM_SEARCH_STRINGS_AR[scope] as Record<string, unknown>)).toEqual(keyPaths(english));
  });

  it.each(tables)("take the English messages' arguments in Arabic under %s", (scope, english) => {
    const argumentsOf = (message: string): string[] => [...new Set([...message.matchAll(/\{(\w+)/g)].map((match) => match[1]!))].sort();
    const arabic = TM_SEARCH_STRINGS_AR[scope] as Record<string, string>;
    for (const [key, message] of Object.entries(english)) {
      expect([key, argumentsOf(arabic[key]!)]).toEqual([key, argumentsOf(message)]);
    }
  });
});
