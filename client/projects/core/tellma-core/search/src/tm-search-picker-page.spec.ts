// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgComponentOutlet } from '@angular/common';
import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  type ComponentRef,
  computed,
  createComponent,
  DestroyRef,
  EnvironmentInjector,
  getDebugNode,
  signal,
  type Type,
  viewChildren,
} from '@angular/core';
import { type HarnessLoader, HarnessPredicate, TestKey } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { TmApiError, TmPageContexts, ɵTM_API_UPDATES, ɵTmChunkRecovery, type TmId, type TmJson, type TmJsonObject, type TmQueryRowSet } from '@tellma/core';
import { TmEntityFieldHarness, TmEntityMultiFieldHarness, TmPageContextHarness, TmSearchPageHarness, type TmFakeApiCall } from '@tellma/core-testing';
import { TmModalHarness } from '@tellma/core-ui-testing';
import type { TmEntityPick, TmEntityPickerPageData } from '@tellma/core-ui/entity-picker';
import { TmModal, type TmModalConfig, type TmModalRef } from '@tellma/core-ui/modal';
import type { TmEntityPickerContext } from '@tellma/core/entity';
import { tmEmitCss, tmTokensDefault } from '@tellma/core-ui-tokens';
import { ɵtmModalOpened, ɵtmModalsUnsaved } from '@tellma/core-ui/overlay';
import { TmToasts } from '@tellma/core-ui/toast';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { tmFakeSessionHostProvider, TmFakeSessionHost } from '../../src/session/tm-session.testing.util';
import { injectTmSearch } from './tm-search-context';
import { ɵTM_SEARCH_ERROR_VIEWS } from './tm-search-state';

// The entity picker's advanced search over a live customers' search page:
// the picker's own grid id beside the page's, its overlay context, the
// picker's text and fixed leaves in its reads, a single pick, a typed key
// with focus in its grid, a multi-picker's whole selection (a removal, an
// addition and an off-page id kept) and its maximum, a nested page's depth,
// the tiles of a single picker, and none of the page's own actions, row
// links, related rows' links or tree toggle; a filtered tree's context rows,
// never picked; the focused field with the page's tabs before it; and a
// chunk that did not load, whose Try again loads the document again only
// when nothing beneath the picker or in a dialog would be lost, and which
// reads again after the error views' failure whatever would be. The
// entity fields and the picker page load through
// import(), so the suite loads them so too.

/** One customer as the fake server holds it, by select term. */
type TmRow = Readonly<Record<string, TmJson>>;

/**
 * The customers the fake server holds: `count` of them, coded in order.
 *
 * @param count - How many.
 * @returns The rows.
 */
function customers(count: number): readonly TmRow[] {
  return Array.from({ length: count }, (_, index) => {
    const id = index + 1;
    return { Id: id, Code: `C-${String(id).padStart(3, '0')}`, Name1: `Customer ${id}`, 'Currency.Id': 'SAR', 'Currency.Code': 'SAR', IsActive: true };
  });
}

/**
 * The answer of a query over rows: the page the body's skip and take name,
 * each row's terms in the select's order, and the count. A search keeps the
 * rows whose name holds its text.
 *
 * @param all - The rows.
 * @returns The responder.
 */
function answer(all: readonly TmRow[]): (call: TmFakeApiCall) => TmJsonObject {
  return (call) => {
    const body = call.body as TmJsonObject;
    const terms = String(body['select']).split(',');
    const search = typeof body['search'] === 'string' ? body['search'] : '';
    const found = all.filter((row) => String(row['Name1']).includes(search));
    const skip = Number(body['skip'] ?? 0);
    const take = Number(body['take'] ?? found.length);
    const rows: TmQueryRowSet = {
      columns: terms.map((term) => ({ name: term, type: 'String', nullable: true, groupingKey: false, path: term.split('.') })),
      rows: found.slice(skip, skip + take).map((row) => terms.map((term) => row[term] ?? null)),
    };
    return { rows, count: found.length } as unknown as TmJsonObject;
  };
}

/** One center as the fake server holds it: West (1) with Jeddah (10), and East (2). */
const CENTERS: readonly TmRow[] = [
  { Id: 1, ParentId: null, Code: 'CC-1', Name1: 'West', Name2: 'West', SubtreeCount: 2, ActiveSubtreeCount: 2, IsActive: true },
  { Id: 2, ParentId: null, Code: 'CC-2', Name1: 'East', Name2: 'East', SubtreeCount: 1, ActiveSubtreeCount: 1, IsActive: true },
  { Id: 10, ParentId: 1, Code: 'CC-10', Name1: 'Jeddah', Name2: 'Jeddah', SubtreeCount: 1, ActiveSubtreeCount: 1, IsActive: true },
];

/**
 * The answer of a search of centers: the centers whose name holds the text,
 * with their ancestors when the body asks for them.
 *
 * @param call - The read.
 * @returns The answer.
 */
function centersFound(call: TmFakeApiCall): TmJsonObject {
  const body = call.body as TmJsonObject;
  const text = String(body['search'] ?? '');
  const matches = CENTERS.filter((row) => String(row['Name1']).includes(text));
  // Each match's parents up to its root, the matches themselves left out.
  const ancestors = CENTERS.filter((row) => !matches.includes(row) && matches.some((match) => match['ParentId'] === row['Id']));
  const terms = String(body['select']).split(',');
  const setOf = (rows: readonly TmRow[]): TmQueryRowSet => ({
    columns: terms.map((term) => ({ name: term, type: 'String', nullable: true, groupingKey: false, path: term.split('.') })),
    rows: rows.map((row) => terms.map((term) => row[term] ?? null)),
  });
  return { rows: setOf(matches), count: matches.length, ...(body['includeAncestors'] === true && { ancestors: setOf(ancestors) }) } as unknown as TmJsonObject;
}

/**
 * The answer of a read of centers by parent: the roots when the body asks
 * for them, then the children of the parents it names.
 *
 * @param call - The read.
 * @returns The answer.
 */
function centersByParent(call: TmFakeApiCall): TmJsonObject {
  const body = call.body as TmJsonObject;
  const parents = new Set((body['parentIds'] as readonly TmJson[] | undefined) ?? []);
  const rows = CENTERS.filter((row) => (row['ParentId'] === null ? body['includeRoots'] === true : parents.has(row['ParentId']!)));
  const terms = String(body['select']).split(',');
  const set: TmQueryRowSet = {
    columns: terms.map((term) => ({ name: term, type: 'String', nullable: true, groupingKey: false, path: term.split('.') })),
    rows: rows.map((row) => terms.map((term) => row[term] ?? null)),
  };
  return { rows: set } as unknown as TmJsonObject;
}

/** The entity fields' components, which the suite loads first. */
const fields: { single?: Type<unknown>; multi?: Type<unknown> } = {};

/** A customer field and a customer multi-field, over the routed page. */
@Component({
  selector: 'tm-test-picker-fields',
  imports: [NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="tm-test-single">
      <ng-container *ngComponentOutlet="single; inputs: { entity: 'acme.Customer', 'aria-label': 'Customer', filter: 'CreditLimit > 0' }" />
    </div>
    <div class="tm-test-multi">
      <ng-container *ngComponentOutlet="multi; inputs: { entity: 'acme.Customer', 'aria-label': 'Customers', value: ids(), maxItems: maxItems() }" />
    </div>
    <div class="tm-test-center">
      <ng-container *ngComponentOutlet="single; inputs: { entity: 'test.Center', 'aria-label': 'Center' }" />
    </div>
    <div class="tm-test-centers">
      <ng-container *ngComponentOutlet="multi; inputs: { entity: 'test.Center', 'aria-label': 'Centers' }" />
    </div>
  `,
})
class TmTestPickerFields {
  /** The single field's component. */
  protected readonly single = fields.single!;

  /** The multi-field's component. */
  protected readonly multi = fields.multi!;

  /** The multi-field's starting ids. */
  readonly ids = signal<readonly TmId[]>([]);

  /** The multi-field's maximum. */
  readonly maxItems = signal<number | undefined>(undefined);

  /** The two fields. */
  private readonly outlets = viewChildren(NgComponentOutlet);

  /** The single field's value, as it holds it. */
  value(): TmId | null {
    return (this.outlets()[0]!.componentInstance as { value(): TmId | null }).value();
  }

  /** The multi-field's value, as it holds it. */
  values(): readonly TmId[] {
    return (this.outlets()[1]!.componentInstance as { value(): readonly TmId[] }).value();
  }

  /** The center field's value, as it holds it. */
  center(): TmId | null {
    return (this.outlets()[2]!.componentInstance as { value(): TmId | null }).value();
  }

  /** The centers multi-field's value, as it holds it. */
  centers(): readonly TmId[] {
    return (this.outlets()[3]!.componentInstance as { value(): readonly TmId[] }).value();
  }
}

/** A declared results component: each row's code as a button that opens the row through the page's context. */
@Component({
  selector: 'tm-test-results',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (row of search.rows(); track row.id) {
      <button type="button" [attr.data-test-row]="row.id" (click)="search.open(row.id)">{{ row.get('Code') }}</button>
    }
  `,
})
class TmTestResults {
  /** The page's context. */
  protected readonly search = injectTmSearch();
}

/** The token stylesheet the modal's and the grid's geometry need. */
let tokenSheet: HTMLStyleElement;

beforeAll(async () => {
  // The route's code, the chunks a first read loads, the picker page's and the fields' load once up front: each
  // test waits on its page with a deadline, which a cold fetch of that code from the test server must not spend.
  const [editing] = await Promise.all([
    import('@tellma/core/entity-editing'),
    import('@tellma/core/search' as string),
    import('./tm-search-picker-page'),
    import('./tm-search-return'),
    import('./tm-search-bulk-bar'),
    import('./tm-search-tiles'),
    import('./tm-search-tree-model'),
    import('./tm-search-tree-grid'),
  ]);
  fields.single = editing.TmEntityField;
  fields.multi = editing.TmEntityMultiField;
  tokenSheet = document.createElement('style');
  tokenSheet.textContent = tmEmitCss(tmTokensDefault);
  document.head.appendChild(tokenSheet);
});

afterAll(() => tokenSheet.remove());

describe('the search picker page', () => {
  let rig: TmEntityRig;
  /** The fields, rendered beside the routed page rather than in a fixture, which would take the routed page off the document. */
  let fieldsRef: ComponentRef<TmTestPickerFields> | null = null;

  /** The viewport the suite widened from, restored after each test. */
  let widened: readonly [number, number];

  beforeEach(async () => {
    // Wide and tall, so the large modal and its grid show without scrolling.
    widened = [window.innerWidth, window.innerHeight];
    await browser.viewport(1280, 900);
  });

  afterEach(async () => {
    fieldsRef?.location.nativeElement.remove();
    fieldsRef?.destroy();
    fieldsRef = null;
    await browser.viewport(...widened);
  });

  /** The fields' component. */
  function testFields(): TmTestPickerFields {
    return fieldsRef!.instance;
  }

  /** A loader over the document, the routed page, the fields and the modal included. */
  function root(): HarnessLoader {
    return TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture);
  }

  /**
   * Opens the customers' search page, then renders the fields over it.
   *
   * @param options - The rig's options.
   * @param rows - The customers the server holds.
   */
  async function start(options: TmEntityRigOptions = {}, rows: readonly TmRow[] = customers(3)): Promise<void> {
    rig = await tmEntityRig({ access: { isSystem: true }, customer: { columns: ['Code', 'Name', 'Currency'], orderBy: 'Code' }, ...options });
    rig.api.respond('customers/query', answer(rows));
    await rig.router.navigateByUrl('/17/customers');
    await tmSettleUntil(() => routedHost()?.querySelector('[role="rowgroup"] [role="row"], [data-test-row]') != null, 'the search page settles');
    const element = document.body.appendChild(document.createElement('tm-test-picker-fields'));
    fieldsRef = createComponent(TmTestPickerFields, { environmentInjector: TestBed.inject(EnvironmentInjector), hostElement: element });
    TestBed.inject(ApplicationRef).attachView(fieldsRef.hostView);
    await tmSettle();
  }

  /** The routed page's host. */
  function routedHost(): HTMLElement | null {
    return document.querySelector('tm-search-host:not(tm-search-picker-page tm-search-host)');
  }

  /** The picker page's host, the topmost one. */
  function pickerHost(): HTMLElement | null {
    return [...document.querySelectorAll<HTMLElement>('tm-search-picker-page tm-search-host')].at(-1) ?? null;
  }

  /** Whether the picker page shows its rows, its read settled. */
  function pickerSettled(): boolean {
    const region = pickerHost()?.querySelector('.tm-search-host__region');
    return region != null && region.getAttribute('aria-busy') !== 'true' && region.querySelector('[role="rowgroup"] [role="row"]') !== null;
  }

  /** The picker page's harness. */
  async function picker(): Promise<TmSearchPageHarness> {
    return root().getHarness(new HarnessPredicate(TmSearchPageHarness, { ancestor: 'tm-search-picker-page' }));
  }

  /** The picker's search field. */
  function pickerField(): HTMLInputElement {
    return pickerHost()!.querySelector<HTMLInputElement>('[data-tm-search]')!;
  }

  /**
   * The grid id of each search grid on screen, in document order.
   *
   * @returns The ids.
   */
  function gridIds(): string[] {
    return [...document.querySelectorAll('tm-search-host tm-grid')].map((element) => (getDebugNode(element)!.componentInstance as { gridId(): string }).gridId());
  }

  /** The bodies of the customers' reads. */
  function reads(): TmJsonObject[] {
    return rig.api
      .calls()
      .filter((call) => call.route === 'customers/query')
      .map((call) => call.body as TmJsonObject);
  }

  /**
   * The text of each picker row's data cells.
   *
   * @returns The texts, row by row.
   */
  function pickerRows(): string[][] {
    return [...(pickerHost()?.querySelectorAll('[role="rowgroup"] [role="row"]') ?? [])].map((row) =>
      [...row.querySelectorAll('[role="gridcell"][data-tm-cell]')].map((cell) => (cell.textContent ?? '').trim()),
    );
  }

  /**
   * Whether a picker row shows checked.
   *
   * @param index - The row's index.
   * @returns Whether it does.
   */
  function checked(index: number): boolean {
    return pickerHost()!.querySelector(`[data-tm-checkcell][data-row="${index}"] [role="checkbox"]`)?.getAttribute('aria-checked') === 'true';
  }

  /**
   * Opens a field's advanced search and waits for its rows.
   *
   * @param which - The field.
   * @param text - The text the picker holds first; none when omitted.
   */
  async function openAdvanced(which: 'single' | 'multi' | 'center' | 'centers', text?: string): Promise<void> {
    const field =
      which === 'multi' || which === 'centers'
        ? await (await (await multiField(which === 'multi' ? '.tm-test-multi' : '.tm-test-centers')).getPicker()).getPicker()
        : await (await root().getHarness(new HarnessPredicate(TmEntityFieldHarness, { ancestor: which === 'single' ? '.tm-test-single' : '.tm-test-center' }))).getPicker();
    if (text !== undefined) {
      await field.typeQuery(text);
      await tmSettle();
    }
    // A picker opened over another mounts a frame or more after the click; until then the one
    // below is the topmost and already settled, so the wait also needs one more picker page.
    const opened = document.querySelectorAll('tm-search-picker-page').length;
    await field.clickMagnifier();
    await tmSettleUntil(() => document.querySelectorAll('tm-search-picker-page').length > opened && pickerSettled(), 'the picker page opens and settles');
  }

  /** The routed page's customer field. */
  function singleField(): Promise<TmEntityFieldHarness> {
    return root().getHarness(new HarnessPredicate(TmEntityFieldHarness, { ancestor: '.tm-test-single' }));
  }

  /**
   * A multi-field over the routed page.
   *
   * @param ancestor - The field's wrapper; the customers' when omitted.
   * @returns The field's harness.
   */
  function multiField(ancestor = '.tm-test-multi'): Promise<TmEntityMultiFieldHarness> {
    return root().getHarness(new HarnessPredicate(TmEntityMultiFieldHarness, { ancestor }));
  }

  /**
   * The index of the picker row whose first data cell starts with a word.
   *
   * @param word - The word, such as a code.
   * @returns The row's index.
   */
  function rowOf(word: string): number {
    const cell = [...pickerHost()!.querySelectorAll('[role="gridcell"][data-tm-cell]')].find((each) => (each.textContent ?? '').trim().split(' ')[0] === word);
    return Number(cell!.getAttribute('data-row'));
  }

  /**
   * Clicks a picker row's first data cell with the mouse, a press and a
   * release in place, which activates the row.
   *
   * @param index - The row's index.
   */
  async function clickRow(index: number): Promise<void> {
    const cell = pickerHost()!.querySelector(`[role="gridcell"][data-tm-cell][data-row="${index}"]`)!;
    const box = cell.getBoundingClientRect();
    const init: PointerEventInit = { bubbles: true, cancelable: true, button: 0, isPrimary: true, pointerType: 'mouse', clientX: box.left + 8, clientY: box.top + 8 };
    cell.dispatchEvent(new PointerEvent('pointerdown', init));
    cell.dispatchEvent(new PointerEvent('pointerup', init));
    await tmSettle();
  }

  /** Whether the picker's modal is open. */
  function modalOpen(): boolean {
    return document.querySelector('tm-search-picker-page') !== null;
  }

  /**
   * Answers the Create page a picker's New opens as its Save would, with a
   * saved record; every other modal opens as it does.
   *
   * @param pick - The saved record's pick.
   * @returns The configs the Create page opened with, as it opens.
   */
  function saveOnCreate(pick: TmEntityPick<TmId, TmJsonObject>): TmModalConfig[] {
    const modal = TestBed.inject(TmModal);
    const open = modal.open.bind(modal);
    const opened: TmModalConfig[] = [];
    vi.spyOn(modal, 'open').mockImplementation(((content: Type<unknown>, config: TmModalConfig = {}) => {
      const context = (config.data as TmEntityPickerPageData | undefined)?.context as TmEntityPickerContext | undefined;
      if (context?.kind !== 'create') {
        return open(content, config);
      }
      opened.push(config);
      return { closed: Promise.resolve({ via: 'api', value: pick }) } as unknown as TmModalRef<unknown>;
    }) as typeof modal.open);
    return opened;
  }

  /** The record the Create page saves in the New tests. */
  const zed: TmEntityPick<TmId, TmJsonObject> = { id: 99, label: 'C-099 - Zed', item: { id: 99, code: 'C-099', name1: 'Zed' } };

  it('registers its own grid id beside the page’s, and shows the title, the pager and the views alone', async () => {
    await start();
    await openAdvanced('single');

    expect(gridIds()).toEqual(['search.acme.Customer', 'picker.search.acme.Customer']);
    expect(await (await root().getHarness(TmModalHarness)).getTitle()).toBe('Customers');
    const host = pickerHost()!;
    // The modal's title stands for the page's, and describes the search field.
    expect(host.querySelector('h1')).toBeNull();
    const title = document.querySelector('.tm-modal-panel--lg [role="dialog"], [role="dialog"]')!.getAttribute('aria-labelledby')!;
    expect(pickerField().getAttribute('aria-describedby') ?? '').toContain(title);
    // No Refresh, no column editor, no checkboxes; the pager and the view toggle stay, and New stands for Create.
    expect(host.querySelector('[data-tm-refresh]')).toBeNull();
    expect(host.querySelector('[data-tm-create]')?.textContent?.trim()).toBe('New customer');
    expect(host.querySelector('[data-tm-columns]')).toBeNull();
    expect(host.querySelector('[data-tm-checkcell]')).toBeNull();
    expect(host.querySelector('tm-pager')).not.toBeNull();
    expect(await (await picker()).getView()).not.toBeNull();
    // The grid has a definite height inside the modal, and shows its rows.
    const grid = host.querySelector('tm-grid')!.getBoundingClientRect();
    const pane = document.querySelector('.cdk-overlay-pane .tm-modal-panel--lg, .cdk-overlay-pane')!.getBoundingClientRect();
    expect(grid.height).toBeGreaterThan(0);
    expect([grid.top >= pane.top, grid.bottom <= pane.bottom + 1]).toEqual([true, true]);
    expect(pickerRows()).toHaveLength(3);
  });

  it('runs the picker’s Create as its New, over the page with the search text, and a single picker picks the saved record', async () => {
    await start();
    await openAdvanced('single', 'Customer 1');
    const opened = saveOnCreate(zed);

    pickerHost()!.querySelector<HTMLButtonElement>('[data-tm-create]')!.click();
    await tmSettleUntil(() => !modalOpen(), 'the modal closes with the pick');
    // The Create page opens as the picker's own Create does: the field's filter, the search text, a flush body.
    expect(opened).toEqual([
      expect.objectContaining({
        size: 'lg',
        panelClass: 'tm-modal-panel--flush',
        data: { query: 'Customer 1', context: { entity: 'acme.Customer', filter: 'CreditLimit > 0', kind: 'create' } },
      }),
    ]);
    expect(testFields().value()).toBe(99);
    expect(await (await (await singleField()).getPicker()).getQueryText()).toBe('C-099 - Zed');
  });

  it('adds the record a multi-picker’s New saves to its selection, which Done closes with', async () => {
    await start();
    await openAdvanced('multi');
    saveOnCreate(zed);
    // The saved record's name, as the server answers the field's read of it.
    rig.names.remember('acme.Customer', [zed.item!]);
    const done = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('.tm-search-picker-page__done')!;

    pickerHost()!.querySelector<HTMLButtonElement>('[data-tm-create]')!.click();
    await tmSettleUntil(() => done().textContent?.trim() === 'Done (1)', 'the selection gains the saved record');
    expect(modalOpen()).toBe(true);

    done().click();
    await tmSettleUntil(() => !modalOpen(), 'the modal closes');
    expect(testFields().values()).toEqual([99]);
    expect(await (await multiField()).getChipLabels()).toEqual(['C-099 - Zed']);
  });

  it('publishes an overlay search context above the routed page’s', async () => {
    await start();
    await openAdvanced('single');
    const contexts = TestBed.inject(TmPageContextHarness);
    expect(contexts.current()).toMatchObject({ kind: 'search', routeTemplate: '/:t/customers', overlay: false });
    expect(contexts.overlays().find((context) => context.routeTemplate === 'picker:search')).toMatchObject({
      kind: 'search',
      entity: 'acme.Customer',
      overlay: true,
    });
  });

  it('reads over the picker’s text, with the declared and the field’s filters as fixed leaves, and closes with a pick', async () => {
    await start({ pickers: { 'acme.Customer': { filter: 'IsActive = true' } } }, customers(12));
    await openAdvanced('single', 'Customer 1');

    // The picker's text opens the page, selected in its focused field.
    const input = pickerField();
    expect([input.value, document.activeElement, input.selectionStart, input.selectionEnd]).toEqual(['Customer 1', input, 0, 10]);
    expect(reads().at(-1)).toEqual(expect.objectContaining({ search: 'Customer 1', filters: ['IsActive = true', 'CreditLimit > 0'] }));
    // The fixed leaves are not shown and not counted.
    expect(await (await picker()).getFilterCount()).toBe('');

    expect(pickerRows().map((row) => row[0])).toEqual(['C-001', 'C-010', 'C-011', 'C-012']);
    await clickRow(1);
    await tmSettleUntil(() => !modalOpen(), 'the modal closes');
    expect(testFields().value()).toBe(10);
    // The pick's label is the display name, which the field now shows.
    expect(await (await (await singleField()).getPicker()).getQueryText()).toBe('C-010 - Customer 10');
    // The routed page beneath is untouched.
    expect(TestBed.inject(TmPageContextHarness).current()?.routeTemplate).toBe('/:t/customers');
  });

  it('takes a typed key with focus in its grid into its own field', async () => {
    await start();
    await openAdvanced('single');
    await (await (await picker()).getGrid())!.pressKeys(TestKey.DOWN_ARROW);
    const cell = document.activeElement!;
    expect(cell.closest('tm-search-picker-page')).not.toBeNull();
    expect(cell.getAttribute('role')).toBe('gridcell');

    const keydown = new KeyboardEvent('keydown', { key: '2', bubbles: true, cancelable: true });
    cell.dispatchEvent(keydown);
    cell.dispatchEvent(new KeyboardEvent('keyup', { key: '2', bubbles: true }));
    expect(document.activeElement).toBe(pickerField());
    expect(pickerField().value).toBe('2');
    // The routed page beneath takes nothing.
    expect(routedHost()!.querySelector<HTMLInputElement>('[data-tm-search]')!.value).toBe('');
    await tmSettleUntil(() => reads().at(-1)?.['search'] === '2' && pickerSettled(), 'the typed key searches');
    expect(pickerRows()).toHaveLength(1);
  });

  it('edits a multi-picker’s whole selection: its ids show checked, and Done closes with a removal, an addition and an off-page id kept', async () => {
    await start({}, customers(60));
    rig.names.remember('acme.Customer', [
      { id: 1, code: 'C-001', name1: 'Customer 1' },
      { id: 50, code: 'C-050', name1: 'Customer 50' },
    ]);
    testFields().ids.set([1, 50]);
    await tmSettle();
    await openAdvanced('multi');

    expect([checked(0), checked(1), checked(2)]).toEqual([true, false, false]);
    const done = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('.tm-search-picker-page__done')!;
    expect(done().textContent?.trim()).toBe('Done (2)');

    // An activation toggles its row, and the page stays open.
    await clickRow(0);
    await clickRow(2);
    expect([checked(0), checked(1), checked(2), modalOpen()]).toEqual([false, false, true, true]);
    expect(done().textContent?.trim()).toBe('Done (2)');

    done().click();
    await tmSettleUntil(() => !modalOpen(), 'the modal closes');
    // The kept id in the field's order, then the added one; the added one is labelled by its pick.
    expect(testFields().values()).toEqual([50, 3]);
    expect(await (await multiField()).getChipLabels()).toEqual([
      'C-050 - Customer 50',
      'C-003 - Customer 3',
    ]);
  });

  it('keeps Done disabled above the multi-picker’s maximum, saying why', async () => {
    await start();
    testFields().ids.set([1]);
    testFields().maxItems.set(1);
    await tmSettle();
    await openAdvanced('multi');

    await clickRow(1);
    const done = document.querySelector<HTMLButtonElement>('.tm-search-picker-page__done')!;
    expect(done.textContent?.trim()).toBe('Done (2)');
    expect(done.getAttribute('aria-disabled')).toBe('true');
    done.click();
    await tmSettle();
    expect(modalOpen()).toBe(true);
  });

  it('runs a declared results component in picker mode, whose opening a row is the pick', async () => {
    await start({ customer: { columns: ['Code', 'Name', 'Currency'], orderBy: 'Code', search: () => Promise.resolve(TmTestResults) } as never });
    const field = await (await singleField()).getPicker();
    await field.clickMagnifier();
    await tmSettleUntil(() => pickerHost()?.querySelector('[data-test-row="2"]') != null, 'the component renders the rows');
    expect(pickerHost()!.querySelector('tm-grid')).toBeNull();
    expect(testFields().value()).toBeNull();

    pickerHost()!.querySelector<HTMLButtonElement>('[data-test-row="2"]')!.click();
    await tmSettleUntil(() => !modalOpen(), 'the modal closes');
    expect(testFields().value()).toBe(2);
  });

  it('names a picker modal’s grid by its depth, one opened over another taking the second level', async () => {
    await start();
    await openAdvanced('single');
    // The multi-field's picker opens a second picker modal above the first.
    await openAdvanced('multi');

    expect(gridIds()).toEqual(['search.acme.Customer', 'picker.search.acme.Customer', 'picker.2.search.acme.Customer']);
  });

  it('shows a single picker’s rows as tiles with no checkboxes, a tile’s activation picking, and offers none of the page’s actions or row links', async () => {
    await start({
      customer: { columns: ['Code', 'Name', 'Currency'], orderBy: 'Code', pageActions: [{ id: 'acme.customer.export', labelKey: 'Acme_Export', group: 'menu', run: () => Promise.resolve() }] },
      labels: { en: { Acme_Export: 'Export' } },
    });
    // The routed page offers its menu action from More; the picker's page does not.
    await tmSettleUntil(() => routedHost()?.querySelector('[data-tm-more]') != null, 'the routed page’s More loads');
    await openAdvanced('single');
    expect(pickerHost()!.querySelector('[data-tm-more]')).toBeNull();

    // A row's menu holds the grid's own items, with no Open in new tab or Copy link: a picker's rows link nowhere.
    const grid = (await (await picker()).getGrid())!;
    await grid.pressKeys(TestKey.DOWN_ARROW);
    const menu = await grid.openContextMenu();
    expect(await menu.getItemLabels()).not.toEqual(expect.arrayContaining(['Open in new tab']));
    expect(await menu.getItemLabels()).not.toEqual(expect.arrayContaining(['Copy link']));
    await (await menu.host()).sendKeys(TestKey.ESCAPE);
    await tmSettle();

    await (await picker()).setView('Tiles');
    await tmSettleUntil(() => pickerHost()?.querySelector('tm-tiles .tm-tiles__item[data-index]') != null, 'the tiles show');
    const tiles = pickerHost()!.querySelector('tm-tiles')!;
    expect(tiles.querySelector('[data-tm-check]')).toBeNull();
    expect(tiles.querySelector('a[href]')).toBeNull();
    tiles.querySelector<HTMLElement>('.tm-tiles__item[data-index="1"]')!.click();
    await tmSettleUntil(() => !modalOpen(), 'the modal closes');
    expect(testFields().value()).toBe(2);
  });

  it('shows a multi-picker’s selection on its tiles: its ids checked, and a tile’s activation or its check toggling it', async () => {
    await start();
    rig.names.remember('acme.Customer', [{ id: 1, code: 'C-001', name1: 'Customer 1' }]);
    testFields().ids.set([1]);
    await tmSettle();
    await openAdvanced('multi');
    await (await picker()).setView('Tiles');
    await tmSettleUntil(() => pickerHost()?.querySelector('tm-tiles .tm-tiles__item[data-index]') != null, 'the tiles show');
    const tile = (index: number): HTMLElement => pickerHost()!.querySelector<HTMLElement>(`tm-tiles .tm-tiles__item[data-index="${index}"]`)!;
    const selected = (): (string | null)[] => [0, 1, 2].map((index) => tile(index).getAttribute('aria-selected'));
    const done = (): string | undefined => document.querySelector('.tm-search-picker-page__done')?.textContent?.trim();

    // The field's id shows checked, each tile with its checkbox.
    expect(selected()).toEqual(['true', 'false', 'false']);
    expect(tile(0).classList).toContain('tm-tiles__item--selected');
    expect(tile(1).querySelector('[data-tm-check]')).not.toBeNull();

    // An activation toggles its tile in, and the page stays open; a changed selection is input a reload would lose.
    expect(ɵtmModalsUnsaved()).toEqual([false]);
    tile(2).click();
    await tmSettle();
    expect(ɵtmModalsUnsaved()).toEqual([true]);
    expect(selected()).toEqual(['true', 'false', 'true']);
    expect(done()).toBe('Done (2)');
    // A tile's check toggles it too.
    tile(0).querySelector<HTMLElement>('[data-tm-check]')!.click();
    await tmSettle();
    expect(selected()).toEqual(['false', 'false', 'true']);
    expect([done(), modalOpen()]).toEqual(['Done (1)', true]);
  });

  it('leaves the keys pressed on the page alone: neither its results nor the routed page’s under its modal move', async () => {
    await start();
    await openAdvanced('single');
    // The highlighted row of each page's results, by its key.
    const active = (): (string | null | undefined)[] =>
      [pickerHost()!, routedHost()!].map((host) => host.querySelector('.tm-grid__row--active')?.getAttribute('data-tm-key'));
    const before = active();
    // A render removed the picker's focused element: focus falls to the body under the modal.
    (document.activeElement as HTMLElement | null)?.blur();
    for (const key of ['ArrowDown', 'PageDown', 'Enter']) {
      expect(document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })), key).toBe(true);
    }
    await tmSettle();
    expect(active()).toEqual(before);
    expect([modalOpen(), testFields().value()]).toEqual([true, null]);
  });

  it('shows a tree entity’s rows in its tree, with no Tree/List toggle', async () => {
    await start();
    rig.api.respond('centers/get-by-parent-ids', centersByParent);
    await openAdvanced('center');

    // The tree grid shows the roots, with no grid of the list beside it.
    expect(pickerHost()!.querySelector('tm-search-tree-grid')).not.toBeNull();
    expect(pickerHost()!.querySelector('tm-grid')).toBeNull();
    expect(pickerHost()!.querySelectorAll('tm-search-tree-grid [role="rowgroup"] [role="row"]')).toHaveLength(2);
    expect(await (await picker()).getList()).toBeNull();
  });

  it('never picks a filtered tree’s context row: its activation does nothing, and a single picker picks a match', async () => {
    // The declared filter refuses West, which shows only as Jeddah's ancestor.
    await start({ pickers: { 'test.Center': { filter: "Code <> 'CC-1'" } } });
    rig.api.respond('centers/get-by-parent-ids', centersByParent);
    rig.api.respond('centers/query', centersFound);
    await openAdvanced('center', 'Jed');
    expect(pickerRows().map((row) => row[0])).toEqual(['CC-1 (ancestor of a match)', 'CC-10']);

    await clickRow(rowOf('CC-1'));
    expect([modalOpen(), testFields().center()]).toEqual([true, null]);
    await clickRow(rowOf('CC-10'));
    await tmSettleUntil(() => !modalOpen(), 'the modal closes');
    expect(testFields().center()).toBe(10);
  });

  it('takes back a check on a filtered tree’s context row, and Done closes without it', async () => {
    await start({ pickers: { 'test.Center': { filter: "Code <> 'CC-1'" } } });
    rig.api.respond('centers/get-by-parent-ids', centersByParent);
    rig.api.respond('centers/query', centersFound);
    await openAdvanced('centers', 'Jed');
    const box = (text: string): HTMLElement => pickerHost()!.querySelector<HTMLElement>(`[data-tm-checkcell][data-row="${rowOf(text)}"] [role="checkbox"]`)!;

    // A click on the context row's checkbox is taken back, and one on the match's stays.
    box('CC-1').click();
    await tmSettle();
    box('CC-10').click();
    await tmSettle();
    expect([checked(rowOf('CC-1')), checked(rowOf('CC-10'))]).toEqual([false, true]);
    const done = document.querySelector<HTMLButtonElement>('.tm-search-picker-page__done')!;
    expect(done.textContent?.trim()).toBe('Done (1)');
    done.click();
    await tmSettleUntil(() => !modalOpen(), 'the modal closes');
    expect(testFields().centers()).toEqual([10]);
  });

  it('renders no link in its rows, a related row’s value included, where the routed page links it', async () => {
    await start({ currencyDetails: true });
    // The routed page links each row's currency to its details page.
    expect(routedHost()!.querySelector('[role="gridcell"] tm-value a[href]')?.getAttribute('href')).toBe('/17/currencies/SAR');
    await openAdvanced('single');

    expect(pickerRows()[0]).toEqual(['C-001', 'Customer 1', 'SAR']);
    expect(pickerHost()!.querySelectorAll('a[href]')).toHaveLength(0);
  });

  it('focuses its search field, the text selected, with the page’s tabs before it', async () => {
    await start({
      customer: {
        columns: ['Code', 'Name', 'Currency'],
        orderBy: 'Code',
        tabs: [
          { key: 'all', labelKey: 'Acme_Customer_TabAll' },
          { key: 'open', labelKey: 'Acme_Customer_TabOpen', queryex: 'CreditLimit > 0' },
        ],
      },
      labels: { en: { Acme_Customer_TabAll: 'All', Acme_Customer_TabOpen: 'Open' } },
    });
    // The routed page has loaded the tabs' control, which a later page renders in its first pass.
    await tmSettleUntil(() => routedHost()?.querySelector('tm-segmented input') != null, 'the routed page’s tabs show');
    await openAdvanced('single', 'Customer 1');

    // The tabs' radios come before the field.
    expect(pickerHost()!.querySelector('input')).not.toBe(pickerField());
    const input = pickerField();
    expect([document.activeElement, input.value, input.selectionStart, input.selectionEnd]).toEqual([input, 'Customer 1', 0, 10]);
  });

  it('shows offline when its results component does not load, whose Try again loads the document again only when the page beneath would lose nothing, else says why', async () => {
    const browser = new TmFakeSessionHost();
    // The routed page's component loads; the picker's, after a deploy removed its chunk, does not.
    let loads = 0;
    const search = (): Promise<typeof TmTestResults> =>
      loads++ === 0 ? Promise.resolve(TmTestResults) : Promise.reject(new TypeError('Failed to fetch dynamically imported module: /chunk-results.js'));
    await start({
      customer: { columns: ['Code', 'Name', 'Currency'], orderBy: 'Code', search } as never,
      // The worker has an update, which would make a routed page's view client-outdated, with its Reload.
      providers: [{ provide: ɵTM_API_UPDATES, useValue: { check: () => Promise.resolve('ready') } }, tmFakeSessionHostProvider(browser)],
    });
    const show = vi.spyOn(TestBed.inject(TmToasts), 'show');
    onTestFinished(() => show.mockRestore());
    await (await (await singleField()).getPicker()).clickMagnifier();
    await tmSettleUntil(() => pickerHost()?.querySelector('.tm-search-host__region tm-route-error') != null, 'the error view shows');
    const view = pickerHost()!.querySelector('.tm-search-host__region tm-route-error')!;
    expect(view.textContent).toContain("You're offline");
    expect(view.textContent).not.toContain('was updated');

    // --- The page beneath holds changes: the view stays, and a toast says why ---
    const dirty = signal(true);
    TestBed.inject(TmPageContexts).register(
      {
        kind: 'custom',
        routeTemplate: '/:t/credit-review',
        title: signal('Credit review'),
        status: signal('ready' as const),
        state: computed(() => ({ dirty: dirty() })),
        errors: signal([]),
        actions: signal([]),
      },
      TestBed.inject(DestroyRef),
    );
    view.querySelector<HTMLButtonElement>('button')!.click();
    await tmSettle();
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringContaining('This needs a reload, which could lose unsaved work.') as string }));
    expect(browser.reloads).toBe(0);
    expect(modalOpen()).toBe(true);
    expect(pickerHost()!.querySelector('.tm-search-host__region tm-route-error')).not.toBeNull();

    // --- Once nothing would be lost, the document loads again ---
    dirty.set(false);
    view.querySelector<HTMLButtonElement>('button')!.click();
    await tmSettle();
    expect(browser.reloads).toBe(1);
  });

  it("reads again on its line's Try again once the error views' module failed to load, whatever the page beneath holds, and never asks the recovery reload", async () => {
    const browser = new TmFakeSessionHost();
    const failed = new TypeError('Failed to fetch dynamically imported module: /chunk-errors.js');
    // A recovery that would decline, recording whether it was asked.
    const reload = vi.fn(() => false);
    await start({
      providers: [
        { provide: ɵTM_SEARCH_ERROR_VIEWS, useValue: () => Promise.reject(failed) },
        tmFakeSessionHostProvider(browser),
        { provide: ɵTmChunkRecovery, useValue: { reload, ɵlanded: () => undefined } },
      ],
    });
    // The routed page has its rows; the picker's read fails, so its error view would show.
    rig.api.respond('customers/query', () => {
      throw new TmApiError({ kind: 'server', status: 500, code: 'server', traceId: 'trace-9' });
    });
    await (await (await singleField()).getPicker()).clickMagnifier();
    await tmSettleUntil(() => pickerHost()?.querySelector('.tm-search-state__failed') != null, 'the fallback line shows');
    await tmSettle();
    // Unasked, a lost chunk in the picker never reloads the page beneath it.
    expect(reload).not.toHaveBeenCalled();
    // A dialog that doesn't say whether it holds input keeps the document on Try again.
    onTestFinished(ɵtmModalOpened(document.createElement('div')));
    const before = reads().length;

    // --- While the read still fails, the line stays ---
    pickerHost()!.querySelector<HTMLElement>('.tm-search-state__failed button')!.click();
    await tmSettleUntil(() => reads().length === before + 1 && pickerHost()?.querySelector('.tm-search-state__failed') != null, 'Try again reads again');
    expect(browser.reloads).toBe(0);
    expect(modalOpen()).toBe(true);

    // --- Once it does not, the rows show ---
    rig.api.respond('customers/query', answer(customers(3)));
    pickerHost()!.querySelector<HTMLElement>('.tm-search-state__failed button')!.click();
    await tmSettleUntil(() => pickerSettled(), 'the rows show');
    expect(browser.reloads).toBe(0);
  });

  it('closes with nothing when dismissed, leaving the field as it was', async () => {
    await start();
    await openAdvanced('single');
    await (await root().getHarness(TmModalHarness)).close();
    await tmSettleUntil(() => !modalOpen(), 'the modal closes');
    expect(testFields().value()).toBeNull();
  });
});
