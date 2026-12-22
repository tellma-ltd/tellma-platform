// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Location } from '@angular/common';
import type { SpyLocation } from '@angular/common/testing';
import { computed, getDebugNode, signal, type WritableSignal } from '@angular/core';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import {
  TmApiError,
  TmPreferences,
  type TmColumnPreference,
  type TmEntityDeclarationInput,
  type TmJson,
  type TmJsonObject,
  type TmQueryRowSet,
} from '@tellma/core';
import {
  TmFakeDiscover,
  TmPageContextHarness,
  TmSearchPageHarness,
  type TmColumnEditorHarness,
  type TmExpressionEditorHarness,
  type TmFakeApi,
  type TmFakeApiCall,
} from '@tellma/core-testing';
import { TmBreakpoints, type TmBreakpoint } from '@tellma/core-ui';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { tmSearchColumnsKey } from './tm-search-preferences';
import { tmSearchTestPayload } from './tm-search.testing.util';

// The search page's column editor over the entity rig's customers, routed
// at /17/customers and read through the fake API: it opens from the
// Columns button over rows, over an empty result and over a calculation
// that failed; each change applies at once, an addition reading again and
// a removal or a move re-rendering the held rows, the URL replaced and the
// preference written, deleted when the columns are the default again; the
// limits; expression columns, checked by the fake discover, headed by
// their text and kept out of the URL; a declared expression column's label
// through a change; the drawer below sm; a drill-through list's editor;
// and `search.set-columns`. Then the edges: closing, the limit on every
// path and on open, a field and an expression of the same key, Reset over
// a preference that shows the default, a list over a declared expression,
// and the page action's refusals.

/** One customer as the fake server holds it, by select term. */
type TmCustomerRow = Readonly<Record<string, TmJson>>;

/** Customers' search members under test: three columns ordered by code. */
const CUSTOMER: Partial<TmEntityDeclarationInput<'acme.Customer'>> = { columns: ['Code', 'Name', 'Currency'], orderBy: 'Code' };

/** Customers whose default shows a declared expression column. */
const DOUBLED = {
  columns: ['Code', 'Name', { expression: 'CreditLimit * 2', labelKey: 'Acme_Customer_DoubleCredit', type: 'decimal' }],
  orderBy: 'Code',
} as unknown as Partial<TmEntityDeclarationInput<'acme.Customer'>>;

/** The declared expression column's label. */
const DOUBLE_CREDIT: TmEntityRigOptions['labels'] = { en: { Acme_Customer_DoubleCredit: 'Double credit' } };

/** The customers' entity name. */
const ENTITY = 'acme.Customer';

/** The breakpoints from the narrowest up. */
const WIDTHS: readonly TmBreakpoint[] = ['xs', 'sm', 'md', 'lg', 'xl', 'xxl'];

/**
 * The customers the fake server holds: `count` of them, coded in order.
 *
 * @param count - How many.
 * @returns The rows.
 */
function customers(count: number): readonly TmCustomerRow[] {
  return Array.from({ length: count }, (_, index) => {
    const id = index + 1;
    return {
      Id: id,
      Code: `C-${id}`,
      Name1: `Customer ${id}`,
      Name2: `عميل ${id}`,
      'Currency.Id': 'SAR',
      'Currency.Code': 'SAR',
      CreditLimit: '1000.00',
      IsActive: true,
    };
  });
}

/**
 * The answer of a query over rows: each row's terms in the select's order, and the count.
 *
 * @param all - The rows.
 * @returns The responder.
 */
function answer(all: readonly TmCustomerRow[]): (call: TmFakeApiCall) => TmJsonObject {
  return (call) => {
    const terms = String((call.body as TmJsonObject)['select']).split(',');
    const rows: TmQueryRowSet = {
      columns: terms.map((term) => ({ name: term, type: 'String', nullable: true, groupingKey: false, path: term.split('.') })),
      rows: all.map((row) => terms.map((term) => row[term] ?? null)),
    };
    return { rows, count: all.length } as unknown as TmJsonObject;
  };
}

/** What a spec opens the page with. */
interface TmOpenOptions extends TmEntityRigOptions {
  /** The rows the server holds; three when omitted. */
  readonly rows?: readonly TmCustomerRow[];
  /** The server's answer, in place of the rows'. */
  readonly respond?: (call: TmFakeApiCall) => unknown;
  /** The width the page opens at; `xl` when omitted. */
  readonly width?: TmBreakpoint;
  /** The columns preference the user holds as the page opens; none when omitted. */
  readonly preference?: readonly TmColumnPreference[];
}

/** What a spec drives. */
interface TmOpened {
  /** The rig. */
  readonly rig: TmEntityRig;
  /** The fake API. */
  readonly api: TmFakeApi;
  /** The page's harness. */
  readonly page: TmSearchPageHarness;
  /** The router's mock location, whose changes tell a push from a replace. */
  readonly location: SpyLocation;
}

/**
 * The rendered search host.
 *
 * @returns Its element.
 */
function host(): HTMLElement {
  return document.querySelector<HTMLElement>('tm-search-host')!;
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
 * Opens the customers' search page at a URL and waits for its first read to settle.
 *
 * @param url - The URL, or a function that prints it once the rig's providers are in place.
 * @param options - The rig's options, the rows, the answer, the width and the preference.
 * @returns What the spec drives.
 */
async function open(url: string | (() => string) = '/17/customers', options: TmOpenOptions = {}): Promise<TmOpened> {
  const width: WritableSignal<TmBreakpoint> = signal(options.width ?? 'xl');
  const breakpoints: Partial<TmBreakpoints> = {
    current: width.asReadonly(),
    atLeast: (at) => computed(() => WIDTHS.indexOf(width()) >= WIDTHS.indexOf(at)),
  };
  const providers = [{ provide: TmBreakpoints, useValue: breakpoints }, ...(options.providers ?? [])];
  const labels = { ...options.labels, en: { Acme_Customer_CreditLimit: 'Credit limit', ...options.labels?.en } };
  const rig = await tmEntityRig({ access: { isSystem: true }, customer: CUSTOMER, ...options, labels, providers });
  rig.api.respond('customers/query', options.respond ?? answer(options.rows ?? customers(3)));
  // The expression form's checks answer with no problem unless a spec says otherwise.
  TestBed.inject(TmFakeDiscover);
  if (options.preference !== undefined) {
    TestBed.inject(TmPreferences).set(tmSearchColumnsKey(ENTITY), options.preference);
  }
  await rig.router.navigateByUrl(typeof url === 'string' ? url : url());
  await tmSettleUntil(settled, 'the search page settles');
  const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSearchPageHarness);
  return { rig, api: rig.api, page, location: TestBed.inject(Location) as SpyLocation };
}

/**
 * The query reads the fake API received.
 *
 * @param api - The fake API.
 * @returns Their bodies, oldest first.
 */
function reads(api: TmFakeApi): TmJsonObject[] {
  return api
    .calls()
    .filter((call) => call.route === 'customers/query')
    .map((call) => call.body as TmJsonObject);
}

/**
 * The address the mock location holds.
 *
 * @returns The path with its query.
 */
function address(): string {
  return TestBed.inject(Location).path(true);
}

/**
 * The columns preference the user holds now.
 *
 * @returns The stored columns, or `null` for the code default.
 */
function preference(): readonly TmColumnPreference[] | null {
  return TestBed.inject(TmPreferences).get(tmSearchColumnsKey(ENTITY))();
}

/**
 * The grid's header texts, in order.
 *
 * @param page - The page's harness.
 * @returns The texts.
 */
async function headers(page: TmSearchPageHarness): Promise<string[]> {
  return (await page.getGrid())!.getHeaderTexts();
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

/** Waits until the page settles again after a change. */
async function resettle(): Promise<void> {
  await tmSettleUntil(settled, 'the search page settles again');
}

/**
 * The expression form's editor: the open form's, else a new one's.
 *
 * @param editor - The column editor.
 * @returns The form's editor.
 */
async function expressionForm(editor: TmColumnEditorHarness): Promise<TmExpressionEditorHarness> {
  return (await editor.getExpressionEditor()) ?? editor.addExpression();
}

/**
 * Drags a field from the editor's tree and drops it at the top of the Shown pane, as the user does.
 *
 * @param key - The field's column key.
 */
async function dropField(key: string): Promise<void> {
  const field = document.querySelector<HTMLElement>(`tm-search-columns-form .tm-tree__item[data-key="${key}"] [draggable="true"]`)!;
  const frame = document.querySelector<HTMLElement>('tm-search-columns-form .tm-reorder-list__frame')!;
  const at = frame.querySelector('.tm-reorder-list__row')!.getBoundingClientRect().top + 2;
  const data = new DataTransfer();
  const drag = (type: string, clientY = 0): DragEvent => new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientY });
  field.dispatchEvent(drag('dragstart'));
  frame.dispatchEvent(drag('dragenter', at));
  frame.dispatchEvent(drag('dragover', at));
  await tmSettle();
  frame.dispatchEvent(drag('drop', at));
  field.dispatchEvent(drag('dragend'));
}

/**
 * A columns preference of the code and the user's expressions.
 *
 * @param count - How many columns; 50 when omitted.
 * @returns The preference.
 */
function preferenceOf(count = 50): TmColumnPreference[] {
  return ['Code', ...Array.from({ length: count - 1 }, (_, index) => ({ expression: `${index + 1}` }))];
}

/**
 * Whether the column editor is open.
 *
 * @returns Whether it is.
 */
function editorOpen(): boolean {
  return document.querySelector('tm-search-columns-form') !== null;
}

/** Waits until the expression form's check finds no problem, which enables its Add (or Save). */
async function checkedClean(): Promise<void> {
  await tmSettleUntil(() => document.querySelector<HTMLButtonElement>('[data-tm-columns-commit]')?.disabled === false, 'the check finds no problem');
}

describe('the column editor', () => {
  // The route's code and the chunks a first read loads (its return, the column editor's, and the selection bar, which
  // a settled page waits for) load once up front: each file's first test waits on its page with a 4 s deadline, which
  // a cold fetch of that code from the test server must not spend.
  beforeAll(async () => {
    await Promise.all([import('@tellma/core/search' as string), import('./tm-search-return'), import('./tm-search-columns'), import('./tm-search-bulk-bar')]);
  });

  it('opens from the Columns button over the shown columns, which the tree checks', async () => {
    const { page } = await open();
    const editor = await page.openColumns();
    expect(await editor.getCount()).toBe('3 shown');
    expect(await editor.getShownLabels()).toEqual(['Code', 'Name', 'Currency']);
    const picker = (await editor.getPicker())!;
    expect(await (await picker.getNode('Code')).isSelected()).toBe(true);
    expect(await (await picker.getNode('CreditLimit')).isSelected()).toBe(false);
    expect(await editor.canAddExpression()).toBe(true);
    expect(await editor.getPanes()).toBeNull();
    await editor.done();
    await tmSettleUntil(() => document.querySelector('tm-search-columns-form') === null, 'the editor closes');
    expect(document.activeElement).toBe(host().querySelector('[data-tm-columns]'));
  });

  it('adds a checked field at the end: the URL replaced, the preference written and the rows read again', async () => {
    const { api, page, location, rig } = await open();
    const before = reads(api).length;
    const editor = await page.openColumns();
    await editor.toggleField('CreditLimit');
    await resettle();
    expect(await editor.getShownLabels()).toEqual(['Code', 'Name', 'Currency', 'Credit limit']);
    expect(await editor.getCount()).toBe('4 shown');
    expect(location.urlChanges.at(-1)).toBe('replace: /17/customers?cols=Code,Name,Currency,CreditLimit');
    expect(preference()).toEqual(['Code', 'Name', 'Currency', 'CreditLimit']);
    expect(reads(api)).toHaveLength(before + 1);
    expect(String(reads(api).at(-1)!['select'])).toContain('CreditLimit');
    expect(await headers(page)).toEqual(['Code', 'Name', 'Currency', 'Credit limit']);
    expect(events(rig, 'tm.search.columns-changed')).toEqual([{ count: '1-5', expressions: 0 }]);
  });

  it('removes a column with no request, and its tree field comes unchecked', async () => {
    const { api, page, location } = await open();
    const before = reads(api).length;
    const editor = await page.openColumns();
    await editor.removeAt(1);
    await tmSettle();
    expect(await editor.getShownLabels()).toEqual(['Code', 'Currency']);
    expect(await (await (await editor.getPicker())!.getNode('Name')).isSelected()).toBe(false);
    expect(await headers(page)).toEqual(['Code', 'Currency']);
    expect(location.urlChanges.at(-1)).toBe('replace: /17/customers?cols=Code,Currency');
    expect(preference()).toEqual(['Code', 'Currency']);
    expect(reads(api)).toHaveLength(before);
  });

  it('moves a column by keyboard with no request', async () => {
    const { api, page } = await open();
    const before = reads(api).length;
    const shown = (await (await page.openColumns()).getShown())!;
    await shown.press(0, 'ArrowDown', { alt: true });
    await tmSettle();
    expect(await headers(page)).toEqual(['Name', 'Code', 'Currency']);
    expect(preference()).toEqual(['Name', 'Code', 'Currency']);
    expect(reads(api)).toHaveLength(before);
  });

  it('takes a field dropped from the tree at the drop index', async () => {
    const { page } = await open();
    const editor = await page.openColumns();
    await dropField('CreditLimit');
    await resettle();
    expect(await editor.getShownLabels()).toEqual(['Credit limit', 'Code', 'Name', 'Currency']);
    expect(address()).toBe('/17/customers?cols=CreditLimit,Code,Name,Currency');
  });

  it('deletes the preference when the columns are the code default again, and Reset to default goes back to it', async () => {
    const { page } = await open();
    const editor = await page.openColumns();
    await editor.removeAt(2);
    await tmSettle();
    expect(preference()).toEqual(['Code', 'Name']);
    await editor.toggleField('Currency');
    await resettle();
    expect(await editor.getShownLabels()).toEqual(['Code', 'Name', 'Currency']);
    expect(preference()).toBeNull();
    expect(address()).toBe('/17/customers');

    await editor.toggleField('CreditLimit');
    await editor.removeAt(0);
    await resettle();
    expect(address()).toBe('/17/customers?cols=Name,Currency,CreditLimit');
    await editor.reset();
    await resettle();
    expect(await editor.getShownLabels()).toEqual(['Code', 'Name', 'Currency']);
    expect(preference()).toBeNull();
    expect(address()).toBe('/17/customers');
  });

  it('keeps the last column: its checkbox is disabled and its field cannot be unchecked', async () => {
    const { page } = await open('/17/customers?cols=Code');
    const editor = await page.openColumns();
    expect(await editor.isRemovable(0)).toBe(false);
    await editor.toggleField('Code');
    await tmSettle();
    expect(await editor.getShownLabels()).toEqual(['Code']);
    expect(await (await (await editor.getPicker())!.getNode('Code')).isSelected()).toBe(true);
    expect(address()).toBe('/17/customers?cols=Code');
  });

  it('refuses a 51st column, saying so politely', async () => {
    const announce = vi.spyOn(LiveAnnouncer.prototype, 'announce').mockResolvedValue(undefined);
    onTestFinished(() => announce.mockRestore());
    // Fifty columns: the code and 49 expressions of the user's.
    const fifty = preferenceOf();
    const { page } = await open('/17/customers', { preference: fifty });
    const editor = await page.openColumns();
    expect(await editor.getCount()).toBe('50 shown');
    await editor.toggleField('Name');
    await tmSettle();
    expect(await editor.getCount()).toBe('50 shown');
    expect(await editor.getNotice()).toBe('You can show up to 50 columns');
    expect(announce).toHaveBeenCalledWith('You can show up to 50 columns', 'polite');
    expect(await (await (await editor.getPicker())!.getNode('Name')).isSelected()).toBe(false);
    expect(preference()).toEqual(fifty);
  });

  it('adds an expression once its check finds no problem, headed by its text and kept out of the URL', async () => {
    const { api, page } = await open('/17/customers?cols=Code,Name');
    const discover = TestBed.inject(TmFakeDiscover);
    discover.respond((request) => ({
      diagnostics: request.select?.startsWith('Nope') === true ? [{ clause: 'select', code: 'QX2001', start: 0, length: 4, arguments: { name: 'Nope' } }] : [],
      parameters: [],
      paths: [],
      usesAggregation: false,
    }));
    const before = reads(api).length;
    const editor = await page.openColumns();

    // Two values, or a parameter, are refused before any check.
    await (await expressionForm(editor)).setValue('Code, Name');
    expect(await editor.getRefusal()).toBe('An expression column shows one value, with no parameters.');
    await (await expressionForm(editor)).setValue('CreditLimit * @factor');
    expect(await editor.getRefusal()).toBe('An expression column shows one value, with no parameters.');
    expect(await editor.canCommit()).toBe(false);
    // A problem the check finds keeps Add disabled.
    await (await expressionForm(editor)).setValue('Nope * 2');
    expect(await editor.getRefusal()).toBeNull();
    await tmSettleUntil(() => discover.requests().some((request) => request.select === 'Nope * 2'), 'the check runs');
    await tmSettle();
    expect(await editor.canCommit()).toBe(false);
    // A clean check enables it.
    await (await expressionForm(editor)).setValue('CreditLimit * 3');
    await checkedClean();
    await editor.commit();
    await resettle();

    expect(await editor.getShownLabels()).toEqual(['Code', 'Name', 'ƒCreditLimit * 3']);
    const shown = host().querySelector<HTMLElement>('[role="columnheader"][data-key="CreditLimit * 3"]')!;
    expect(shown.querySelector('bdi[dir="ltr"]')!.textContent).toBe('CreditLimit * 3');
    expect(shown.querySelector('[title]')!.getAttribute('title')).toBe('CreditLimit * 3');
    expect(address()).toBe('/17/customers');
    expect(preference()).toEqual(['Code', 'Name', { expression: 'CreditLimit * 3' }]);
    expect(reads(api)).toHaveLength(before + 1);
    expect(reads(api).at(-1)!['select']).toContain('CreditLimit * 3');
    expect(await editor.canAddExpression()).toBe(true);
  });

  it("edits a user's expression column in place", async () => {
    const { page } = await open('/17/customers', { preference: ['Code', { expression: 'CreditLimit * 3' }, 'Name'] });
    const editor = await page.openColumns();
    const form = await editor.editExpression(0);
    expect(await form.getValue()).toBe('CreditLimit * 3');
    await form.setValue('CreditLimit * 4');
    await checkedClean();
    await editor.commit();
    await resettle();
    expect(await editor.getShownLabels()).toEqual(['Code', 'ƒCreditLimit * 4', 'Name']);
    expect(preference()).toEqual(['Code', { expression: 'CreditLimit * 4' }, 'Name']);
  });

  it('keeps a declared expression column’s label across a change', async () => {
    const { page } = await open('/17/customers', { customer: DOUBLED, labels: DOUBLE_CREDIT });
    expect(await headers(page)).toEqual(['Code', 'Name', 'Double credit']);
    const editor = await page.openColumns();
    // A declared expression column is not the user's to edit.
    expect(await editor.getShownLabels()).toEqual(['Code', 'Name', 'Double credit']);
    expect(document.querySelector('[data-tm-columns-edit]')).toBeNull();
    await editor.removeAt(1);
    await tmSettle();
    expect(preference()).toEqual(['Code', { expression: 'CreditLimit * 2' }]);
    expect(await headers(page)).toEqual(['Code', 'Double credit']);
    expect(address()).toBe('/17/customers');
  });

  it('reads a stored declared expression back with its label, and a stored key no longer readable drops', async () => {
    const { page } = await open('/17/customers', {
      customer: DOUBLED,
      labels: DOUBLE_CREDIT,
      preference: ['Code', 'Bogus', { expression: 'CreditLimit * 2' }],
    });
    expect(await headers(page)).toEqual(['Code', 'Double credit']);
    // The preference is rewritten on the next change only.
    expect(preference()).toEqual(['Code', 'Bogus', { expression: 'CreditLimit * 2' }]);
    expect(address()).toBe('/17/customers');
  });

  it('stays reachable over an empty result', async () => {
    const { page } = await open('/17/customers', { rows: [] });
    expect(await page.getStateHeading()).toBe('Nothing here yet');
    expect(await (await page.openColumns()).getCount()).toBe('3 shown');
  });

  it("stays reachable over a failed calculation, whose Columns opens it", async () => {
    const failed = await open('/17/customers', {
      respond: () => {
        throw new TmApiError({
          kind: 'validation',
          status: 422,
          code: 'Query.ArithmeticFailed',
          problem: {
            code: 'Query.ArithmeticFailed',
            instance: 'trace-1',
            status: 422,
            errors: [{ code: 'Query.ArithmeticFailed', arguments: { reason: 'divide-by-zero' } }],
          },
        });
      },
    });
    expect(await failed.page.getStateActions()).toEqual(['Columns', 'Edit filter']);
    await failed.page.clickStateAction('Columns');
    await tmSettleUntil(() => document.querySelector('tm-search-columns-form') !== null, 'the editor opens');
    expect(await (await failed.page.getColumnEditor())!.getCount()).toBe('3 shown');
  });

  it('opens as an end drawer below sm, its panes as tabs', async () => {
    const { page } = await open('/17/customers?view=grid', { width: 'xs' });
    const editor = await page.openColumns();
    const panes = (await editor.getPanes())!;
    expect(await panes.getLabels()).toEqual(['Available', 'Shown']);
    expect(await editor.getPicker()).not.toBeNull();
    expect(await editor.getShown()).toBeNull();
    await panes.check('Shown');
    expect(await editor.getPicker()).toBeNull();
    expect(await editor.getShownLabels()).toEqual(['Code', 'Name', 'Currency']);
    expect(document.querySelector('.tm-modal__footer [data-tm-columns-done]')).not.toBeNull();
  });

  it("rewrites a drill-through list's columns in its link, with no expression and no preference", async () => {
    const { page } = await open(() => `/17/list/customers${tmSearchTestPayload({ filter: 'CreditLimit > 0' })}`);
    const editor = await page.openColumns();
    expect(await editor.canAddExpression()).toBe(false);
    await editor.toggleField('CreditLimit');
    await resettle();
    expect(address()).toBe(`/17/list/customers${tmSearchTestPayload({ filter: 'CreditLimit > 0', cols: ['Code', 'Name', 'Currency', 'CreditLimit'] })}`);
    expect(preference()).toBeNull();
  });

  it('applies `search.set-columns`, a declared expression keeping its label', async () => {
    const { page, rig } = await open('/17/customers', { customer: DOUBLED, labels: DOUBLE_CREDIT });
    await TestBed.inject(TmPageContextHarness).invoke('search.set-columns', { columns: ['Name', { expression: 'CreditLimit * 2' }] });
    await tmSettle();
    expect(await headers(page)).toEqual(['Name', 'Double credit']);
    expect(preference()).toEqual(['Name', { expression: 'CreditLimit * 2' }]);
    expect(events(rig, 'tm.search.columns-changed')).toEqual([{ count: '1-5', expressions: 1 }]);
    // Arguments that name no column change nothing.
    await TestBed.inject(TmPageContextHarness).invoke('search.set-columns', { columns: [] });
    expect(preference()).toEqual(['Name', { expression: 'CreditLimit * 2' }]);
  });

  it('closes on Escape, focus back on the Columns button, and on an outside click', async () => {
    const { page } = await open();
    await page.openColumns();
    const button = host().querySelector<HTMLElement>('[data-tm-columns]')!;
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await tmSettleUntil(() => !editorOpen(), 'Escape closes the editor');
    expect(document.activeElement).toBe(button);

    // An outside click closes it, and the next press opens it again.
    await page.openColumns();
    host().querySelector<HTMLElement>('.tm-search-host__region')!.click();
    await tmSettleUntil(() => !editorOpen(), 'an outside click closes the editor');
    expect(await (await page.openColumns()).getCount()).toBe('3 shown');
  });

  it('closes the drawer on Done, focus back on the Columns button', async () => {
    const { page } = await open('/17/customers?view=grid', { width: 'xs' });
    await (await page.openColumns()).done();
    await tmSettleUntil(() => !editorOpen(), 'the drawer closes');
    expect(document.activeElement).toBe(host().querySelector('[data-tm-columns]'));
  });

  it('refuses a 51st column dropped from the tree or added as an expression', async () => {
    const announce = vi.spyOn(LiveAnnouncer.prototype, 'announce').mockResolvedValue(undefined);
    onTestFinished(() => announce.mockRestore());
    const fifty = preferenceOf();
    const { page } = await open('/17/customers', { preference: fifty });
    const editor = await page.openColumns();
    await dropField('Name');
    await tmSettle();
    expect(await editor.getCount()).toBe('50 shown');
    expect(await editor.getNotice()).toBe('You can show up to 50 columns');

    await (await expressionForm(editor)).setValue('CreditLimit * 3');
    await checkedClean();
    await editor.commit();
    await tmSettle();
    expect(await editor.getCount()).toBe('50 shown');
    expect(await editor.getNotice()).toBe('You can show up to 50 columns');
    expect(announce.mock.calls.filter(([message]) => message === 'You can show up to 50 columns')).toHaveLength(2);
    expect(preference()).toEqual(fifty);
  });

  it('shows the first 50 of more columns stored, says so, and a move keeps all 50', async () => {
    const { page } = await open('/17/customers', { preference: preferenceOf(60) });
    const editor = await page.openColumns();
    expect(await editor.getCount()).toBe('50 shown');
    expect(await editor.getNotice()).toBe('You can show up to 50 columns');
    await (await editor.getShown())!.press(0, 'ArrowDown', { alt: true });
    await tmSettle();
    expect(await editor.getCount()).toBe('50 shown');
    expect(await editor.getNotice()).toBeNull();
    expect(preference()).toEqual([{ expression: '1' }, 'Code', ...preferenceOf().slice(2)]);
  });

  it('refuses a field shown as an expression, and an expression that is a shown field', async () => {
    const { page } = await open('/17/customers', { preference: ['Code', { expression: 'Name' }] });
    const editor = await page.openColumns();
    await editor.toggleField('Name');
    await tmSettle();
    expect(await editor.getShownLabels()).toEqual(['Code', 'ƒName']);
    expect(await editor.getNotice()).toBe('Name is already shown as an expression column.');
    expect(await (await (await editor.getPicker())!.getNode('Name')).isSelected()).toBe(false);

    await (await expressionForm(editor)).setValue('code');
    expect(await editor.getRefusal()).toBe('This field is already shown: it is checked under Available.');
    expect(await editor.canCommit()).toBe(false);
  });

  it('ends a stored preference that shows the code default on Reset to default', async () => {
    const { page } = await open('/17/customers', { preference: ['Code', 'Bogus', 'Name', 'Currency'] });
    const editor = await page.openColumns();
    expect(await editor.getShownLabels()).toEqual(['Code', 'Name', 'Currency']);
    await editor.reset();
    await tmSettle();
    expect(preference()).toBeNull();
    expect(address()).toBe('/17/customers');
  });

  it("undoes the user's column resizes on Reset to default", async () => {
    const { page } = await open();
    const grid = getDebugNode(document.querySelector('tm-search-host tm-grid'))!.componentInstance as { resetColumnWidths(): void };
    const reset = vi.spyOn(grid, 'resetColumnWidths');
    const editor = await page.openColumns();
    expect(reset).not.toHaveBeenCalled();
    await editor.reset();
    await tmSettle();
    expect(reset).toHaveBeenCalledOnce();
  });

  it("keeps a drill-through list's columns in its link over a declared expression column", async () => {
    const list = (): string => `/17/list/customers${tmSearchTestPayload({ filter: 'CreditLimit > 0' })}`;
    const { page } = await open(list, { customer: DOUBLED, labels: DOUBLE_CREDIT });
    const editor = await page.openColumns();
    expect(await editor.getShownLabels()).toEqual(['Code', 'Name', 'Double credit']);
    await editor.removeAt(1);
    await resettle();
    // The link carries paths only, so the declaration's expression leaves with the change.
    expect(await editor.getShownLabels()).toEqual(['Code']);
    expect(await headers(page)).toEqual(['Code']);
    expect(address()).toBe(`/17/list/customers${tmSearchTestPayload({ filter: 'CreditLimit > 0', cols: ['Code'] })}`);
    expect(preference()).toBeNull();
  });

  it('leaves out an expression of `search.set-columns` that is more than one value or has a parameter', async () => {
    await open();
    await TestBed.inject(TmPageContextHarness).invoke('search.set-columns', {
      columns: ['Code', { expression: 'Code, Name' }, { expression: 'CreditLimit * @x' }, { expression: 'CreditLimit * 3' }],
    });
    await tmSettle();
    await resettle();
    expect(preference()).toEqual(['Code', { expression: 'CreditLimit * 3' }]);
  });
});
