// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import {
  TmApiError,
  type TmEntityDeclarationInput,
  type TmJson,
  type TmJsonObject,
  type TmQueryRowSet,
  type TmSecurableMetadata,
  type TmUploadOptions,
} from '@tellma/core';
import { TmOutcomeToasts } from '@tellma/core/attention';
import { TmPageState } from '@tellma/core/memory';
import { TmImportDialogHarness, TmPageContextHarness, TmSearchPageHarness, type TmFakeApi, type TmFakeApiCall } from '@tellma/core-testing';
import { TmBreakpoints, type TmBreakpoint } from '@tellma/core-ui';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';

// The search page's import dialog over the entity rig's customers, routed
// at /17/customers and answered by the fake API: Import opens it on the
// file step; a dropped workbook uploads and is inspected; the check step
// shows the rows, the sheets, the columns with what each imports into, the
// mode and its row key and the warnings; an unmapped column blocks Import
// until it is chosen or ignored, and a choice inspects again; Import writes
// the file and shows the counts, marks the lists stale and reads the page
// again; a 422 shows its errors, with Back and Choose another file, and Import
// anyway when every error is a warning to confirm, sending the import again
// with their codes; a large file starts in the background and closes the
// dialog, as does a file the tab's import finds too large after all, sent
// once to the background; a stopped import names the rows it saved; a file
// too large or a first inspection that fails says why under the drop zone,
// a first inspection that asks for a step-up also presents it, and a later one
// keeps the check, while another file starts from nothing of the last
// one's; Import anyway over a refusal listing some of its warnings confirms
// every round's codes, and a refusal mixing a warning with an error offers
// none; the write may not be dismissed while it runs, nor the page left,
// which then closes the dialog; Cancel and Escape abort an upload; a
// sensitive save is noted on the file step; and the telemetry.

/** One customer as the fake server holds it, by select term. */
type TmCustomerRow = Readonly<Record<string, TmJson>>;

/** Customers' search members under test: two columns ordered by code. */
const CUSTOMER: Partial<TmEntityDeclarationInput<'acme.Customer'>> = { columns: ['Code', 'Name'], orderBy: 'Code' };

/** The workbook a spec drops. */
const FILE = new File(['xlsx'], 'customers.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

/** The plan `inspect-import` answers for a file whose columns all map, with a row key and a warning. */
const PLAN: TmJsonObject = {
  sheets: [
    {
      sheet: 'Customers',
      status: 'Parent',
      rows: 2,
      columns: [
        { column: 'A', header: 'Code', path: 'Code', status: 'Mapped', language: null, suggestions: [] },
        { column: 'B', header: 'Name', path: 'Name', status: 'Mapped', language: 'en', suggestions: [] },
        { column: 'C', header: 'Id', path: null, status: 'ServerOwned', language: null, suggestions: [] },
      ],
    },
    { sheet: 'Tellma', status: 'Manifest', rows: 0, columns: [] },
  ],
  rowKeyCandidates: ['Code'],
  defaultRowKey: 'Code',
  totalRows: '2',
  requiresBackground: false,
  atomicAllowed: false,
  warnings: [{ code: 'Excel.Import.Truncated', message: 'The name was cut to 255 characters.', sheet: 'Customers', row: 3 }],
};

/** The plan of a file whose column B maps to nothing, with two suggestions. */
const UNMAPPED: TmJsonObject = {
  ...PLAN,
  sheets: [
    {
      sheet: 'Customers',
      status: 'Parent',
      rows: 2,
      columns: [
        { column: 'A', header: 'Code', path: 'Code', status: 'Mapped', language: null, suggestions: [] },
        { column: 'B', header: 'Title', path: null, status: 'Unmapped', language: null, suggestions: ['Name', 'Name2'] },
      ],
    },
  ],
  warnings: [],
};

/** The plan of that file once column B is chosen to import into the name. */
const CHOSEN: TmJsonObject = {
  ...UNMAPPED,
  sheets: [
    {
      sheet: 'Customers',
      status: 'Parent',
      rows: 2,
      columns: [
        { column: 'A', header: 'Code', path: 'Code', status: 'Mapped', language: null, suggestions: [] },
        { column: 'B', header: 'Title', path: 'Name', status: 'Mapped', language: null, suggestions: [] },
      ],
    },
  ],
};

/**
 * The answer of a query over three customers.
 *
 * @returns The responder.
 */
function answer(): (call: TmFakeApiCall) => TmJsonObject {
  const all: readonly TmCustomerRow[] = [1, 2, 3].map((id) => ({ Id: id, Code: `C-00${id}`, Name1: `Customer ${id}`, IsActive: true }));
  return (call) => {
    const terms = String((call.body as TmJsonObject)['select']).split(',');
    const rows: TmQueryRowSet = {
      columns: terms.map((term) => ({ name: term, type: 'String', nullable: true, groupingKey: false, path: term.split('.') })),
      rows: all.map((row) => terms.map((term) => row[term] ?? null)),
    };
    return { rows, count: all.length } as unknown as TmJsonObject;
  };
}

/** What a spec drives. */
interface TmOpened {
  /** The rig. */
  readonly rig: TmEntityRig;
  /** The fake API. */
  readonly api: TmFakeApi;
  /** The page's harness. */
  readonly page: TmSearchPageHarness;
}

/**
 * Opens the customers' search page, with the upload and the inspection answered, and waits for its Import button.
 *
 * @param plan - What the inspection answers.
 * @param securables - Securables beside the rig's own, such as a sensitive save's; none when omitted.
 * @returns What the spec drives.
 */
async function open(plan: TmJsonObject | ((call: TmFakeApiCall) => unknown) = PLAN, securables: readonly TmSecurableMetadata[] = []): Promise<TmOpened> {
  // The page at xl, where Import shows in the toolbar.
  const breakpoints: Partial<TmBreakpoints> = { current: signal<TmBreakpoint>('xl').asReadonly(), atLeast: () => signal(true).asReadonly() };
  const rig = await tmEntityRig({ access: { isSystem: true }, customer: CUSTOMER, securables, providers: [{ provide: TmBreakpoints, useValue: breakpoints }] });
  rig.api.respond('customers/query', answer());
  rig.api.respond('blobs/import-file', { id: 71, kind: 'import-file', contentType: FILE.type, size: 4 });
  rig.api.respond('customers/inspect-import', plan);
  await rig.router.navigateByUrl('/17/customers');
  await tmSettleUntil(() => document.querySelector('tm-search-host [data-tm-import]') !== null, 'the Import button loads');
  const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSearchPageHarness);
  return { rig, api: rig.api, page };
}

/**
 * Opens the import dialog with Import.
 *
 * @param opened - The page.
 * @returns The dialog's harness.
 */
async function openDialog(opened: TmOpened): Promise<TmImportDialogHarness> {
  await (await opened.page.getImport())!.click();
  await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-import-dialog') !== null, 'the dialog opens');
  return TestbedHarnessEnvironment.documentRootLoader(opened.rig.router.fixture).getHarness(TmImportDialogHarness);
}

/**
 * Drops the workbook and waits for the check step.
 *
 * @param dialog - The dialog.
 */
async function check(dialog: TmImportDialogHarness): Promise<void> {
  await dialog.chooseFile(FILE);
  await tmSettleUntil(() => document.querySelector('tm-import-dialog')?.getAttribute('data-step') === 'check', 'the check shows');
}

/**
 * Waits for the result step to show what the import came to.
 */
async function result(): Promise<void> {
  await tmSettleUntil(
    () => document.querySelector('tm-import-dialog')?.getAttribute('data-step') === 'result' && document.querySelector('tm-import-result-view tm-progress-bar') === null,
    'the result shows',
  );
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

/**
 * Whether an import dialog is open.
 *
 * @returns Whether one is.
 */
function dialogOpen(): boolean {
  return document.querySelector('tm-modal-shell tm-import-dialog') !== null;
}

/** Presses Escape where focus is, as a user dismissing the dialog does. */
function pressEscape(): void {
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
}

/** An import's refusal at the file's cells, as an `ImportException`'s 422 carries it. */
function refusal(errors: readonly TmJsonObject[], totalErrors = errors.length): TmApiError {
  return new TmApiError({
    kind: 'validation',
    status: 422,
    code: 'validation',
    problem: { code: 'validation', errors: errors as TmJson, errorDetails: { totalErrors, committedRowRanges: [] } } as never,
  });
}

/**
 * An `import` answered as too large to run while the user waits, by a
 * server that did not count the rows.
 *
 * @returns Never: it throws the refusal.
 */
function tooLarge(): never {
  return refuseLarge({});
}

/**
 * An `import` answered as too large to run while the user waits.
 *
 * @param counted - What the refusal says of the rows it counted; nothing when they were not.
 * @returns Never: it throws the refusal.
 */
function refuseLarge(counted: { readonly atomicAllowed?: boolean }): never {
  throw refusal([{ code: 'Excel.Import.TooLargeForSynchronous', arguments: { rows: '30000', maxRows: '10000', bytes: '4', maxBytes: '16777216', ...counted } }]);
}

/**
 * A customers' securable marked sensitive.
 *
 * @param action - Its action.
 * @returns The securable.
 */
function marked(action: 'Read' | 'Save'): TmSecurableMetadata {
  return { resource: 'acme.Customer', action, isSensitive: true, feature: 'acme', featureLabelKey: 'Feature', resourceLabelKey: 'Acme_Customer_Plural', actionLabelKey: `Action_${action}` };
}

describe('the search page’s import dialog', () => {
  it('uploads a dropped workbook, shows its plan, imports it and shows the counts', async () => {
    const opened = await open();
    const { api, rig } = opened;
    const stale = vi.spyOn(TestBed.inject(TmPageState), 'markStale');
    api.respond('customers/import', { inserted: 2, updated: 0, warnings: [] });
    const dialog = await openDialog(opened);
    expect(await dialog.getStep()).toBe('file');
    expect(await dialog.getLead()).toBe('Choose an Excel workbook (.xlsx) to import.');
    expect(await dialog.isSensitive()).toBe(false);

    await check(dialog);
    expect(calls(api, 'blobs/import-file')).toHaveLength(1);
    expect(calls(api, 'customers/inspect-import').map((call) => call.body)).toEqual([{ fileId: 71, sheetMappings: [], columnMappings: [] }]);
    expect(await dialog.getLead()).toBe('2 rows to import');
    expect(await dialog.getSheets()).toEqual(['Customers · Main sheet · 2 rows', 'Tellma · Import details']);
    expect(await dialog.getColumns()).toEqual([
      { column: 'A', label: 'A (Code)', into: 'Code', choice: false },
      { column: 'B', label: 'B (Name)', into: 'Name (en)', choice: false },
      { column: 'C', label: 'C (Id)', into: 'Set by the system, not imported', choice: false },
    ]);
    expect(await dialog.getMode()).toBe('Add new rows');
    expect(await dialog.getEnabledModes()).toEqual(['Add new rows', 'Update existing rows', 'Add and update']);
    expect(await dialog.getWarnings()).toEqual(['Customers, row 3: The name was cut to 255 characters.']);
    expect(await dialog.isBackground()).toBe(false);
    expect(await dialog.getImportDisabledReason()).toBeNull();

    const reads = calls(api, 'customers/query').length;
    await dialog.import();
    await result();
    expect(calls(api, 'customers/import').map((call) => call.body)).toEqual([
      { fileId: 71, mode: 'Insert', sheetMappings: [], columnMappings: [], ignoreUnmappedColumns: false, ignoreSheetStamps: false },
    ]);
    expect(await (await dialog.getResult()).getCounts()).toBe('2 added, 0 updated');
    expect(stale).toHaveBeenCalledWith({ tenantId: 17, entity: 'acme.Customer' });
    await tmSettleUntil(() => calls(api, 'customers/query').length > reads, 'the page reads again');

    await dialog.done();
    await tmSettleUntil(() => !dialogOpen(), 'the dialog closes');
    expect(events(rig, 'tm.search.import')).toEqual([
      { stage: 'inspected', mode: 'insert', rows: '0-100' },
      { stage: 'imported', mode: 'insert', rows: '0-100' },
    ]);
  });

  it('matches an update by the row key the user chooses', async () => {
    const opened = await open();
    opened.api.respond('customers/import', { inserted: 0, updated: 2, warnings: [] });
    const dialog = await openDialog(opened);
    await check(dialog);
    expect(await dialog.getRowKey()).toBeNull();

    await dialog.setMode('Update existing rows');
    await tmSettle();
    expect(await dialog.getRowKey()).toBe('Code');
    await dialog.import();
    await result();
    expect((calls(opened.api, 'customers/import')[0]!.body as TmJsonObject)['mode']).toBe('Update');
    expect((calls(opened.api, 'customers/import')[0]!.body as TmJsonObject)['rowKey']).toBe('Code');
  });

  it('starts the entity’s next import from the mode and row key its last one ran with', async () => {
    const opened = await open();
    opened.api.respond('customers/import', { inserted: 0, updated: 2, warnings: [] });
    const dialog = await openDialog(opened);
    await check(dialog);
    await dialog.setMode('Add and update');
    await tmSettle();
    await dialog.import();
    await result();
    await dialog.done();
    await tmSettleUntil(() => document.querySelector('tm-import-dialog') === null, 'the dialog closes');

    const again = await openDialog(opened);
    await check(again);
    expect(await again.getMode()).toBe('Add and update');
    expect(await again.getRowKey()).toBe('Code');
  });

  it('blocks Import while a column maps to nothing, and inspects again with the choice made', async () => {
    const opened = await open((call: TmFakeApiCall) => {
      const mappings = (call.body as TmJsonObject)['columnMappings'] as readonly TmJsonObject[];
      return mappings.length === 0 ? UNMAPPED : CHOSEN;
    });
    opened.api.respond('customers/import', { inserted: 2, updated: 0, warnings: [] });
    const dialog = await openDialog(opened);
    await check(dialog);
    expect(await dialog.getImportDisabledReason()).toBe('Choose what each unmapped column holds, or ignore it.');
    expect(await dialog.hasIgnoreUnmapped()).toBe(true);

    await dialog.chooseColumn('B', 'Name');
    await tmSettleUntil(() => calls(opened.api, 'customers/inspect-import').length === 2, 'the file is inspected again');
    await tmSettle();
    expect((calls(opened.api, 'customers/inspect-import')[1]!.body as TmJsonObject)['columnMappings']).toEqual([{ sheet: 'Customers', column: 'B', path: 'Name' }]);
    expect(await dialog.getImportDisabledReason()).toBeNull();
    expect(await dialog.hasIgnoreUnmapped()).toBe(false);

    await dialog.import();
    await result();
    expect((calls(opened.api, 'customers/import')[0]!.body as TmJsonObject)['columnMappings']).toEqual([{ sheet: 'Customers', column: 'B', path: 'Name' }]);
  });

  it('keeps the row key while a new inspection offers it, takes the default once it does not, and adds rows once none is left', async () => {
    // Each choice of column B inspects again: the first answer offers Code and Name as keys, the next Code alone, the last none.
    const answers: readonly TmJsonObject[] = [
      { ...UNMAPPED, rowKeyCandidates: ['Code', 'Name'], defaultRowKey: 'Code' },
      { ...UNMAPPED, rowKeyCandidates: ['Code'], defaultRowKey: 'Code' },
      { ...UNMAPPED, rowKeyCandidates: [], defaultRowKey: null },
    ];
    let inspections = 0;
    const opened = await open(() => answers[Math.min(++inspections, answers.length) - 1]);
    const dialog = await openDialog(opened);
    await check(dialog);
    await dialog.setMode('Update existing rows');
    await tmSettle();
    await dialog.setRowKey('Name');
    await tmSettle();
    expect(await dialog.getRowKey()).toBe('Name');

    // --- Name is no longer offered: the key is the answer's default ---
    await dialog.chooseColumn('B', 'Name');
    await tmSettleUntil(() => calls(opened.api, 'customers/inspect-import').length === 2, 'the file is inspected again');
    await tmSettle();
    expect(await dialog.getMode()).toBe('Update existing rows');
    expect(await dialog.getRowKey()).toBe('Code');

    // --- No key at all: the update modes are disabled, and the mode adds rows again ---
    await dialog.chooseColumn('B', 'Name2');
    await tmSettleUntil(() => calls(opened.api, 'customers/inspect-import').length === 3, 'the file is inspected a third time');
    await tmSettle();
    expect(await dialog.getEnabledModes()).toEqual(['Add new rows']);
    expect(await dialog.getMode()).toBe('Add new rows');
    expect(await dialog.getRowKey()).toBeNull();
  });

  it('lets Ignore every unmapped column unblock Import', async () => {
    const opened = await open(UNMAPPED);
    opened.api.respond('customers/import', { inserted: 2, updated: 0, warnings: [] });
    const dialog = await openDialog(opened);
    await check(dialog);
    await dialog.toggleIgnoreUnmapped();
    await tmSettle();
    expect(await dialog.getImportDisabledReason()).toBeNull();
    await dialog.import();
    await result();
    expect((calls(opened.api, 'customers/import')[0]!.body as TmJsonObject)['ignoreUnmappedColumns']).toBe(true);
  });

  it('shows a refusal’s errors, with Back to the check and Choose another file', async () => {
    const opened = await open();
    opened.api.respond('customers/import', () => {
      throw refusal([{ code: 'Required', message: 'Name is required.', sheet: 'Customers', row: 3, column: 'B', header: 'Name', arguments: {} }], 120);
    });
    const dialog = await openDialog(opened);
    await check(dialog);
    await dialog.import();
    await result();

    const view = await dialog.getResult();
    expect(await view.getErrors()).toBe('120 errors');
    expect(await view.getLines()).toEqual([{ sheet: 'Customers', row: '3', column: 'B (Name)', message: 'Name is required.' }]);
    expect(await view.getMore()).toBe('and 119 more');
    expect(await dialog.hasImportAnyway()).toBe(false);
    expect(events(opened.rig, 'tm.search.import').at(-1)).toEqual({ stage: 'failed', mode: 'insert', rows: '0-100' });

    await dialog.back();
    await tmSettle();
    expect(await dialog.getStep()).toBe('check');
    expect(await dialog.getLead()).toBe('2 rows to import');

    await dialog.chooseAnother();
    await tmSettle();
    expect(await dialog.getStep()).toBe('file');
  });

  it('imports anyway with the warnings’ codes confirmed when every error is one', async () => {
    const opened = await open();
    let first = true;
    opened.api.respond('customers/import', () => {
      if (first) {
        first = false;
        throw refusal([
          { code: 'Excel.Import.Duplicate', message: 'Row 3 repeats row 2.', sheet: 'Customers', row: 3, arguments: { confirmable: true } },
          { code: 'Excel.Import.Duplicate', message: 'Row 4 repeats row 2.', sheet: 'Customers', row: 4, arguments: { confirmable: true } },
        ]);
      }
      return { inserted: 2, updated: 0, warnings: [] };
    });
    const dialog = await openDialog(opened);
    await check(dialog);
    await dialog.import();
    await result();
    expect(await dialog.hasImportAnyway()).toBe(true);

    await dialog.importAnyway();
    await result();
    const sent = calls(opened.api, 'customers/import');
    expect(sent.map((call) => (call.options as { readonly confirmations?: readonly string[] }).confirmations)).toEqual([[], ['Excel.Import.Duplicate']]);
    expect(await (await dialog.getResult()).getCounts()).toBe('2 added, 0 updated');
  });

  it('imports anyway over a refusal that lists only some of its warnings, confirming every round’s codes together', async () => {
    // A warning on 150 rows lists the first 100; the resend confirms it and meets a second warning past them.
    const warning = (code: string, row: number): TmJsonObject => ({ code, message: `Row ${row} is a duplicate.`, sheet: 'Customers', row, arguments: { confirmable: true } });
    const opened = await open();
    opened.api.respond('customers/import', (call: TmFakeApiCall) => {
      const confirmed = (call.options as { readonly confirmations?: readonly string[] }).confirmations ?? [];
      if (confirmed.length === 0) {
        throw refusal(
          Array.from({ length: 100 }, (_, index) => warning('Acme.Customer.SameName', index + 2)),
          150,
        );
      }
      if (confirmed.length === 1) {
        throw refusal([warning('Acme.Customer.SameCode', 160)]);
      }
      return { inserted: 2, updated: 0, warnings: [] };
    });
    const dialog = await openDialog(opened);
    await check(dialog);
    await dialog.import();
    await result();
    expect(await dialog.hasImportAnyway()).toBe(true);

    await dialog.importAnyway();
    await result();
    expect(await dialog.hasImportAnyway()).toBe(true);
    await dialog.importAnyway();
    await result();
    const sent = calls(opened.api, 'customers/import');
    expect(sent.map((call) => (call.options as { readonly confirmations?: readonly string[] }).confirmations)).toEqual([
      [],
      ['Acme.Customer.SameName'],
      ['Acme.Customer.SameName', 'Acme.Customer.SameCode'],
    ]);
    expect(await (await dialog.getResult()).getCounts()).toBe('2 added, 0 updated');
  });

  it('offers no Import anyway when a refusal mixes a warning with an error', async () => {
    const opened = await open();
    opened.api.respond('customers/import', () => {
      throw refusal([
        { code: 'Excel.Import.Duplicate', message: 'Row 3 repeats row 2.', sheet: 'Customers', row: 3, arguments: { confirmable: true } },
        { code: 'Required', message: 'Name is required.', sheet: 'Customers', row: 4, column: 'B', header: 'Name', arguments: {} },
      ]);
    });
    const dialog = await openDialog(opened);
    await check(dialog);
    await dialog.import();
    await result();
    expect(await dialog.hasImportAnyway()).toBe(false);
  });

  it('starts a large file in the background, all or nothing when asked, and closes', async () => {
    const opened = await open({ ...PLAN, requiresBackground: true, atomicAllowed: true, totalRows: 25_000 });
    const started = vi.spyOn(TestBed.inject(TmOutcomeToasts), 'jobStarted').mockReturnValue(undefined as never);
    opened.api.respond('customers/import/start', { jobId: 91, resourceId: null });
    const dialog = await openDialog(opened);
    await check(dialog);
    expect(await dialog.isBackground()).toBe(true);
    await dialog.toggleAtomic();
    await tmSettle();

    await dialog.import();
    await tmSettleUntil(() => !dialogOpen(), 'the dialog closes');
    expect((calls(opened.api, 'customers/import/start')[0]!.body as TmJsonObject)['atomic']).toBe(true);
    expect(started).toHaveBeenCalledWith(91);
    expect(events(opened.rig, 'tm.search.import').at(-1)).toEqual({ stage: 'started', mode: 'insert', rows: '10001+' });
  });

  it('sends a file the tab’s import finds too large to the background once, all or nothing, and closes', async () => {
    const opened = await open({ ...PLAN, atomicAllowed: true });
    const started = vi.spyOn(TestBed.inject(TmOutcomeToasts), 'jobStarted').mockReturnValue(undefined as never);
    opened.api.respond('customers/import', tooLarge);
    opened.api.respond('customers/import/start', { jobId: 92, resourceId: 5 });
    const dialog = await openDialog(opened);
    await check(dialog);

    await dialog.import();
    await tmSettleUntil(() => !dialogOpen(), 'the dialog closes');
    const sent = calls(opened.api, 'customers/import');
    const background = calls(opened.api, 'customers/import/start');
    expect([sent.length, background.length]).toEqual([1, 1]);
    expect(background[0]!.body).toEqual({ ...(sent[0]!.body as TmJsonObject), atomic: true });
    expect(started).toHaveBeenCalledWith(92);
    expect(events(opened.rig, 'tm.search.import').at(-1)).toEqual({ stage: 'started', mode: 'insert', rows: '0-100' });
  });

  it('returns to the check when the tab’s import finds a file too large to run whole, and starts it in parts only as the user asks', async () => {
    const opened = await open();
    vi.spyOn(TestBed.inject(TmOutcomeToasts), 'jobStarted').mockReturnValue(undefined as never);
    opened.api.respond('customers/import', tooLarge);
    opened.api.respond('customers/import/start', { jobId: 93, resourceId: 6 });
    const dialog = await openDialog(opened);
    await check(dialog);
    expect([await dialog.isBackground(), await dialog.isSavedInParts()]).toEqual([false, false]);

    // --- The import is refused: the check says the background saves the file in parts, and nothing started ---
    await dialog.import();
    await tmSettleUntil(() => document.querySelector('[data-tm-import-large=parts]') !== null, 'the check says so');
    expect(await dialog.getStep()).toBe('check');
    expect([await dialog.isBackground(), await dialog.hasAtomic(), await dialog.getSplit()]).toEqual([true, false, null]);
    expect(calls(opened.api, 'customers/import/start')).toHaveLength(0);

    // --- Import again starts it, in parts, without trying the tab a second time ---
    await dialog.import();
    await tmSettleUntil(() => !dialogOpen(), 'the dialog closes');
    expect(calls(opened.api, 'customers/import')).toHaveLength(1);
    expect(calls(opened.api, 'customers/import/start').map((call) => (call.body as TmJsonObject)['atomic'])).toEqual([false]);
  });

  it('goes by what the refusal says of the rows it counted, not by the plan: one too large to run whole returns to the check', async () => {
    const opened = await open({ ...PLAN, atomicAllowed: true });
    vi.spyOn(TestBed.inject(TmOutcomeToasts), 'jobStarted').mockReturnValue(undefined as never);
    opened.api.respond('customers/import', () => refuseLarge({ atomicAllowed: false }));
    opened.api.respond('customers/import/start', { jobId: 94, resourceId: 7 });
    const dialog = await openDialog(opened);
    await check(dialog);

    // --- The plan would have allowed one transaction; nothing starts, and the check says what Import now does ---
    await dialog.import();
    await tmSettleUntil(() => document.querySelector('[data-tm-import-large=parts]') !== null, 'the check says so');
    expect([await dialog.getStep(), await dialog.hasAtomic()]).toEqual(['check', false]);
    expect(calls(opened.api, 'customers/import/start')).toHaveLength(0);

    await dialog.import();
    await tmSettleUntil(() => !dialogOpen(), 'the dialog closes');
    expect(calls(opened.api, 'customers/import/start').map((call) => (call.body as TmJsonObject)['atomic'])).toEqual([false]);
  });

  it('sends a file on whole when the refusal says its rows may import in one transaction, though the plan did not', async () => {
    const opened = await open();
    vi.spyOn(TestBed.inject(TmOutcomeToasts), 'jobStarted').mockReturnValue(undefined as never);
    opened.api.respond('customers/import', () => refuseLarge({ atomicAllowed: true }));
    opened.api.respond('customers/import/start', { jobId: 95, resourceId: 8 });
    const dialog = await openDialog(opened);
    await check(dialog);

    await dialog.import();
    await tmSettleUntil(() => !dialogOpen(), 'the dialog closes');
    expect(calls(opened.api, 'customers/import/start').map((call) => (call.body as TmJsonObject)['atomic'])).toEqual([true]);
  });

  it('describes the lead that takes focus by the note of a large file, so the return to the check is read out', async () => {
    const opened = await open();
    opened.api.respond('customers/import', tooLarge);
    const dialog = await openDialog(opened);
    await check(dialog);
    const lead = (): HTMLElement => document.querySelector<HTMLElement>('tm-import-check [data-tm-import-lead]')!;
    expect(lead().getAttribute('aria-describedby')).toBeNull();

    await dialog.import();
    await tmSettleUntil(() => document.querySelector('[data-tm-import-large=parts]') !== null, 'the check says so');
    await tmSettleUntil(() => document.activeElement === lead(), 'the lead has focus');
    const described = document.getElementById(lead().getAttribute('aria-describedby') ?? '');
    expect(described?.textContent).toBe('This file is large. Nothing is imported yet: Import saves its rows in parts, in the background.');
  });

  it('asks to split a large file when the save is sensitive, and never starts a background import of it', async () => {
    // --- The check finds it: the file must be split, and Import is disabled ---
    const found = await open({ ...PLAN, requiresBackground: true, atomicAllowed: true, totalRows: 25_000 }, [marked('Save')]);
    const refused = await openDialog(found);
    await check(refused);
    expect(await refused.getSplit()).toContain('Split it into smaller files');
    expect([await refused.isBackground(), await refused.hasAtomic()]).toEqual([false, false]);
    document.querySelector<HTMLButtonElement>('tm-import-dialog [data-tm-import-run]')!.click();
    await tmSettle();
    expect(calls(found.api, 'customers/import/start')).toHaveLength(0);
    expect(calls(found.api, 'customers/import')).toHaveLength(0);
  });

  it('asks to split a file the import finds too large when the save is sensitive, starting nothing', async () => {
    const opened = await open({ ...PLAN, atomicAllowed: true }, [marked('Save')]);
    opened.api.respond('customers/import', tooLarge);
    const dialog = await openDialog(opened);
    await check(dialog);
    expect(await dialog.getSplit()).toBeNull();

    await dialog.import();
    await tmSettleUntil(() => document.querySelector('[data-tm-import-large=split]') !== null, 'the check says so');
    expect(await dialog.getStep()).toBe('check');
    expect(calls(opened.api, 'customers/import/start')).toHaveLength(0);
  });

  it('asks to split a large file only for the update modes when the read alone is sensitive', async () => {
    const opened = await open({ ...PLAN, requiresBackground: true, totalRows: 25_000 }, [marked('Read')]);
    const dialog = await openDialog(opened);
    await check(dialog);
    expect([await dialog.isBackground(), await dialog.getSplit()]).toEqual([true, null]);
    await dialog.setMode('Update existing rows');
    await tmSettle();
    expect(await dialog.isBackground()).toBe(false);
    expect(await dialog.getSplit()).toContain('Split it into smaller files');
  });

  it.each([
    ['in the tab', 'customers/import', PLAN],
    ['in the background', 'customers/import/start', { ...PLAN, requiresBackground: true, totalRows: 25_000 }],
  ] as const)('closes on an import %s that committed and lost its answer, so it is never sent again, and shows it over the page', async (_, route, plan) => {
    const opened = await open(plan);
    opened.api.respond(route, () => {
      throw new TmApiError({ kind: 'server', status: 500, code: 'committed-result-lost' });
    });
    const { TmErrorPresenter } = await import('@tellma/core/errors');
    const presented = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined as never);
    const dialog = await openDialog(opened);
    await check(dialog);
    const reads = calls(opened.api, 'customers/query').length;

    await dialog.import();
    await tmSettleUntil(() => presented.mock.calls.length === 1, 'the failure is presented');

    // --- The dialog is gone, the page read the rows the import saved, and nothing sent the file twice ---
    expect(dialogOpen()).toBe(false);
    expect(presented.mock.calls[0]![0].code).toBe('committed-result-lost');
    await tmSettleUntil(() => calls(opened.api, 'customers/query').length > reads, 'the page reads again');
    expect(calls(opened.api, route).length).toBe(1);
  });

  it.each([
    ["a gateway's page", new TmApiError({ kind: 'server', status: 502, code: 'unexpected-response' })],
    ['an unreadable success', new TmApiError({ kind: 'server', status: 200, code: 'unexpected-response' })],
    ['a commit the server could not tell', new TmApiError({ kind: 'unavailable', status: 503, code: 'commit-unknown' })],
    ['a lost connection', new TmApiError({ kind: 'offline', code: 'outcome-unknown' })],
  ])('closes on an import that may have gone through, reads the page again and says to check the list first, with no Try again: %s', async (_, error) => {
    const opened = await open();
    opened.api.respond('customers/import', () => {
      throw error;
    });
    const dialog = await openDialog(opened);
    await check(dialog);
    const reads = calls(opened.api, 'customers/query').length;

    // The real presenter shows its dialog.
    await dialog.import();
    const shown = (): string => document.querySelector('tm-modal-shell')?.textContent ?? '';
    await tmSettleUntil(() => shown().includes("We couldn't confirm this"), 'the error dialog opens');
    expect(shown()).toContain('Check the Customers list before trying to save again.');
    expect(shown()).not.toContain('Try again');
    expect(dialogOpen()).toBe(false);
    await tmSettleUntil(() => calls(opened.api, 'customers/query').length > reads, 'the page reads again');
    expect(calls(opened.api, 'customers/import').length).toBe(1);
  });

  it('stays on the check after an import that provably saved nothing, ready to try again', async () => {
    const opened = await open();
    opened.api.respond('customers/import', () => {
      throw new TmApiError({ kind: 'unavailable', status: 503, code: 'dependency-unavailable' });
    });
    const { TmErrorPresenter } = await import('@tellma/core/errors');
    const presented = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined as never);
    const dialog = await openDialog(opened);
    await check(dialog);

    await dialog.import();
    await tmSettleUntil(() => presented.mock.calls.length === 1, 'the failure is presented');
    expect(presented.mock.calls[0]![1].kind).toBe('action');
    expect(await dialog.getStep()).toBe('check');
    opened.api.respond('customers/import', { inserted: 2, updated: 0, warnings: [] });
    await dialog.import();
    await result();
    expect(await (await dialog.getResult()).getCounts()).toBe('2 added, 0 updated');
  });

  it.each([
    ['the dialog sent on whole', true],
    ['the user started in parts', false],
  ])('closes when a file the tab found too large may have started in the background, by the start %s, and never sends it again', async (_, atomicAllowed) => {
    const opened = await open();
    opened.api.respond('customers/import', () => refuseLarge({ atomicAllowed }));
    opened.api.respond('customers/import/start', () => {
      throw new TmApiError({ kind: 'offline', code: 'outcome-unknown' });
    });
    const dialog = await openDialog(opened);
    await check(dialog);
    const reads = calls(opened.api, 'customers/query').length;

    await dialog.import();
    if (!atomicAllowed) {
      await tmSettleUntil(() => document.querySelector('[data-tm-import-large=parts]') !== null, 'the check says so');
      await dialog.import();
    }

    // --- The page says to check the list first, and reads it again ---
    const shown = (): string => document.querySelector('tm-modal-shell')?.textContent ?? '';
    await tmSettleUntil(() => shown().includes("We couldn't confirm this"), 'the error dialog opens');
    expect(shown()).toContain('Check the Customers list before trying to save again.');
    expect(shown()).not.toContain('Try again');
    expect(dialogOpen()).toBe(false);
    await tmSettleUntil(() => calls(opened.api, 'customers/query').length > reads, 'the page reads again');
    expect(calls(opened.api, 'customers/import')).toHaveLength(1);
    expect(calls(opened.api, 'customers/import/start').map((call) => (call.body as TmJsonObject)['atomic'])).toEqual([atomicAllowed]);
  });

  it('stays on the check as a large file when the background start provably saved nothing, and starts it whole again', async () => {
    const opened = await open();
    vi.spyOn(TestBed.inject(TmOutcomeToasts), 'jobStarted').mockReturnValue(undefined as never);
    opened.api.respond('customers/import', () => refuseLarge({ atomicAllowed: true }));
    opened.api.respond('customers/import/start', () => {
      throw new TmApiError({ kind: 'unavailable', status: 503, code: 'dependency-unavailable' });
    });
    const { TmErrorPresenter } = await import('@tellma/core/errors');
    const presented = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined as never);
    const dialog = await openDialog(opened);
    await check(dialog);

    await dialog.import();
    await tmSettleUntil(() => presented.mock.calls.length === 1, 'the failure is presented');
    await tmSettle();
    expect(presented.mock.calls[0]![1].kind).toBe('action');
    expect([await dialog.getStep(), await dialog.isBackground(), await dialog.hasAtomic()]).toEqual(['check', true, true]);

    // --- Import again goes straight to the background, all or nothing still ---
    opened.api.respond('customers/import/start', { jobId: 96, resourceId: 9 });
    await dialog.import();
    await tmSettleUntil(() => !dialogOpen(), 'the dialog closes');
    expect(calls(opened.api, 'customers/import')).toHaveLength(1);
    expect(calls(opened.api, 'customers/import/start').map((call) => (call.body as TmJsonObject)['atomic'])).toEqual([true, true]);
  });

  it('shows why the background start refused a file sent on from the tab, with Back to the check as a large file', async () => {
    const opened = await open();
    opened.api.respond('customers/import', () => refuseLarge({ atomicAllowed: true }));
    opened.api.respond('customers/import/start', () => {
      throw refusal([{ code: 'Jobs.InteractiveRequired', message: 'This needs a recent sign-in.', arguments: {} }]);
    });
    const dialog = await openDialog(opened);
    await check(dialog);

    await dialog.import();
    await result();
    expect(await (await dialog.getResult()).getErrors()).toBe('1 error');
    await dialog.back();
    await tmSettle();
    expect([await dialog.getStep(), await dialog.isBackground()]).toEqual(['check', true]);
  });

  it('names the rows a stopped import saved', async () => {
    const opened = await open();
    opened.api.respond('customers/import', { inserted: 40, updated: 0, warnings: [], stopped: true, committedRowRanges: [{ from: 2, to: 41 }] });
    const dialog = await openDialog(opened);
    await check(dialog);
    await dialog.import();
    await result();
    expect(await (await dialog.getResult()).getCommitted()).toEqual(['Rows 2–41 were saved before the import stopped.']);
  });

  it('says why under the drop zone when the inspection fails, and keeps the file step', async () => {
    const opened = await open(() => {
      throw new TmApiError({ kind: 'offline', code: 'network' });
    });
    const { TmErrorPresenter } = await import('@tellma/core/errors');
    const presented = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined as never);
    const dialog = await openDialog(opened);
    await dialog.chooseFile(FILE);
    await tmSettleUntil(() => document.querySelector('[data-tm-import-problem]') !== null, 'the problem shows');
    expect(await dialog.getStep()).toBe('file');
    expect(await dialog.getProblem()).not.toBeNull();
    expect(presented).not.toHaveBeenCalled();
  });

  it('says a first inspection answered by a gateway error failed, never that an import may have gone through', async () => {
    const opened = await open(() => {
      throw new TmApiError({ kind: 'server', status: 502, code: 'unexpected-response' });
    });
    const dialog = await openDialog(opened);
    await dialog.chooseFile(FILE);
    await tmSettleUntil(() => document.querySelector('[data-tm-import-problem]') !== null, 'the problem shows');
    expect(await dialog.getProblem()).toContain("couldn't finish this. Try again.");
    expect(await dialog.getStep()).toBe('file');
  });

  it('presents the step-up a first inspection asks for, so Continue signs in again, and keeps the file step', async () => {
    const opened = await open(() => {
      throw new TmApiError({ kind: 'step-up', status: 401, code: 'step-up-required' });
    });
    const { TmErrorPresenter } = await import('@tellma/core/errors');
    const presented = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined as never);
    const dialog = await openDialog(opened);

    await dialog.chooseFile(FILE);
    await tmSettleUntil(() => presented.mock.calls.length === 1, 'the step-up is presented');
    expect(presented.mock.calls[0]![0].kind).toBe('step-up');
    expect(await dialog.getStep()).toBe('file');
    expect(await dialog.getProblem()).not.toBeNull();
  });

  it('may not be dismissed while the import writes, which nothing aborts, and closes on Escape once it ends', async () => {
    const opened = await open();
    let release!: () => void;
    opened.api.respond('customers/import', () => new Promise((resolve) => (release = () => resolve({ inserted: 2, updated: 0, warnings: [] }))));
    const dialog = await openDialog(opened);
    await check(dialog);
    await dialog.import();
    await tmSettleUntil(() => calls(opened.api, 'customers/import').length === 1, 'the import is sent');

    // --- Escape while the write runs: the dialog stays, and the write carries no signal to abort it ---
    pressEscape();
    await tmSettle();
    expect(dialogOpen()).toBe(true);
    expect('signal' in calls(opened.api, 'customers/import')[0]!.options).toBe(false);

    // --- Once it ends, the counts show, and Escape closes the dialog ---
    release();
    await result();
    expect(await (await dialog.getResult()).getCounts()).toBe('2 added, 0 updated');
    pressEscape();
    await tmSettleUntil(() => !dialogOpen(), 'the dialog closes');
  });

  it('stays while the import writes as the page is left, shows its outcome, and closes as the page is left after it', async () => {
    const opened = await open();
    let release!: () => void;
    opened.api.respond('customers/import', () => new Promise((resolve) => (release = () => resolve({ inserted: 2, updated: 0, warnings: [] }))));
    const dialog = await openDialog(opened);
    await check(dialog);
    await dialog.import();
    await tmSettleUntil(() => calls(opened.api, 'customers/import').length === 1, 'the import is sent');

    // --- Leaving while the write runs: refused, so the page and the dialog stay ---
    expect(await TestBed.inject(Router).navigateByUrl('/17/customers/1')).toBe(false);
    await tmSettle();
    expect(dialogOpen()).toBe(true);
    expect(document.querySelector('tm-search-host')).not.toBeNull();

    // --- The write ends: its counts show; leaving now closes the dialog with the page ---
    release();
    await result();
    expect(await (await dialog.getResult()).getCounts()).toBe('2 added, 0 updated');
    expect(await TestBed.inject(Router).navigateByUrl('/17/customers/1')).toBe(true);
    await tmSettleUntil(() => !dialogOpen(), 'the dialog closes');
  });

  it('keeps the check when an inspection again fails, and inspects another file with nothing of the last one’s', async () => {
    let inspections = 0;
    const opened = await open(() => {
      inspections++;
      if (inspections === 2) {
        throw new TmApiError({ kind: 'offline', code: 'network' });
      }
      return UNMAPPED;
    });
    const { TmErrorPresenter } = await import('@tellma/core/errors');
    const presented = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined as never);
    const dialog = await openDialog(opened);
    await check(dialog);
    await dialog.setMode('Update existing rows');
    await tmSettle();

    // --- The choice's inspection fails: the check stays, and the failure is presented ---
    await dialog.chooseColumn('B', 'Name');
    await tmSettleUntil(() => presented.mock.calls.length === 1, 'the failure is presented');
    expect(await dialog.getStep()).toBe('check');

    // --- Another file: inspected with no choices, and the mode adds rows again ---
    await dialog.chooseAnother();
    await tmSettle();
    await check(dialog);
    expect((calls(opened.api, 'customers/inspect-import')[2]!.body as TmJsonObject)['columnMappings']).toEqual([]);
    expect(await dialog.getMode()).toBe('Add new rows');
  });

  it('closes on Escape while a file uploads, aborting the upload', async () => {
    const opened = await open();
    opened.api.respond('blobs/import-file', () => new Promise(() => undefined));
    const dialog = await openDialog(opened);
    await dialog.chooseFile(FILE);
    await tmSettleUntil(() => calls(opened.api, 'blobs/import-file').length === 1, 'the upload starts');
    const signal = (calls(opened.api, 'blobs/import-file')[0]!.options as TmUploadOptions).signal!;

    pressEscape();
    await tmSettleUntil(() => !dialogOpen(), 'the dialog closes');
    expect(signal.aborted).toBe(true);
    expect(calls(opened.api, 'customers/inspect-import')).toEqual([]);
  });

  it('aborts the upload on Cancel, and closes', async () => {
    const opened = await open();
    opened.api.respond('blobs/import-file', () => new Promise(() => undefined));
    const dialog = await openDialog(opened);
    await dialog.chooseFile(FILE);
    await tmSettleUntil(() => calls(opened.api, 'blobs/import-file').length === 1, 'the upload starts');
    const signal = (calls(opened.api, 'blobs/import-file')[0]!.options as TmUploadOptions).signal!;
    expect(signal.aborted).toBe(false);

    await dialog.cancel();
    await tmSettleUntil(() => !dialogOpen(), 'the dialog closes');
    expect(signal.aborted).toBe(true);
    expect(calls(opened.api, 'customers/inspect-import')).toEqual([]);
  });

  it('notes on the file step that a sensitive save asks the user to confirm it is them', async () => {
    // The first spec's page, whose save is not sensitive, has no note.
    const sensitive = await open(PLAN, [marked('Save')]);
    expect(await (await openDialog(sensitive)).isSensitive()).toBe(true);
  });

  it('opens with the dispatcher’s search.import, which ends as the dialog closes', async () => {
    await open();
    const running = TestBed.inject(TmPageContextHarness).invoke('search.import');
    await tmSettleUntil(dialogOpen, 'the dialog opens');
    document.querySelector<HTMLButtonElement>('tm-import-dialog [data-tm-import-cancel]')!.click();
    expect(await running).toEqual({ outcome: 'done' });
  });
});
