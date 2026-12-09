// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { Location } from '@angular/common';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TmApiError, TmUrls, type TmEntityDeclarationInput, type TmJson, type TmJsonObject, type TmQueryRowSet } from '@tellma/core';
import { TmOutcomeToasts } from '@tellma/core/attention';
import { TmPageContextHarness, TmSearchPageHarness, type TmFakeApiCall } from '@tellma/core-testing';
import { TmBreakpoints, type TmBreakpoint } from '@tellma/core-ui';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { injectTmSearch } from './tm-search-context';
import { ɵtmSearchOwnerLoader } from './tm-search-host';
import { tmSearchTestPayload } from './tm-search.testing.util';

// The search host as a report's drill-through list, /17/list/{segment}
// with its `#d=` payload: the fixed leaf, sent with inactive rows, and no
// Active only switch; a malformed payload; the crumb back to the page the
// drill came from, kept across the list's own changes; the way to the
// entity's own search page, which a selection or a refused filter hides;
// a child entity's rows, which read once the owner's code has landed
// and open their owner on the row, or read without their owner's links when
// that code fails to load, and its export at its own route; a list imports
// nothing, so it offers a plain Export. Then the `search` hatch: a declared component in place
// of the results region, which drives the page through its context.

/** One row as the fake server holds it, by select term. */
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
    return { Id: id, Code: `C-${String(id).padStart(3, '0')}`, Name: `Customer ${id}`, 'Currency.Id': 'SAR', 'Currency.Code': 'SAR', IsActive: true };
  });
}

/**
 * The answer of a query over rows: the page the body's skip and take name,
 * each row's terms in the select's order, and the count.
 *
 * @param all - The rows.
 * @returns The responder.
 */
function answer(all: readonly TmRow[]): (call: TmFakeApiCall) => TmJsonObject {
  return (call) => {
    const body = call.body as TmJsonObject;
    const terms = String(body['select']).split(',');
    const skip = Number(body['skip'] ?? 0);
    const take = Number(body['take'] ?? all.length);
    const rows: TmQueryRowSet = {
      columns: terms.map((term) => ({ name: term, type: 'String', nullable: true, groupingKey: false, path: term.split('.') })),
      rows: all.slice(skip, skip + take).map((row) => terms.map((term) => row[term] ?? null)),
    };
    return { rows, count: all.length } as unknown as TmJsonObject;
  };
}

/** Customers' search members under test: three columns ordered by code. */
const CUSTOMER: Partial<TmEntityDeclarationInput<'acme.Customer'>> = { columns: ['Code', 'Name', 'Currency'], orderBy: 'Code' };

/** A declared results component: each row's code as a button that opens the row through the page's context. */
@Component({
  selector: 'tm-test-results',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="tm-test-results">
      @for (row of search.rows(); track row.id) {
        <li>
          <button type="button" [attr.data-test-row]="row.id" (click)="search.open(row.id)">{{ row.get('Code') }}</button>
        </li>
      }
    </ul>
  `,
})
class TmTestResults {
  /** The page's context. */
  protected readonly search = injectTmSearch();
}

/** The rendered search host. */
function host(): HTMLElement | null {
  return document.querySelector('tm-search-host');
}

/** The router's address. */
function address(): string {
  return TestBed.inject(Router).url;
}

/**
 * Whether the page is settled: rendered, and no read runs.
 *
 * @returns Whether it is.
 */
function settled(): boolean {
  const region = host()?.querySelector('.tm-search-host__region');
  return region != null && region.getAttribute('aria-busy') !== 'true';
}

/**
 * The query reads the fake API received on a route.
 *
 * @param rig - The rig.
 * @param route - The route.
 * @returns Their bodies, oldest first.
 */
function reads(rig: TmEntityRig, route = 'customers/query'): TmJsonObject[] {
  return rig.api
    .calls()
    .filter((call) => call.route === route)
    .map((call) => call.body as TmJsonObject);
}

/**
 * Starts the rig over the customers and their contacts, and opens a URL.
 *
 * @param url - The URL, printed once the rig's providers are in place.
 * @param options - The rig's options.
 * @param state - The history state the page opens with.
 * @returns The rig and the page's harness.
 */
async function open(
  url: () => string,
  options: TmEntityRigOptions = {},
  state?: TmJsonObject,
): Promise<{ readonly rig: TmEntityRig; readonly page: TmSearchPageHarness }> {
  // Wide, at `xl`, where the grid shows.
  const wide: Partial<TmBreakpoints> = { current: signal<TmBreakpoint>('xl').asReadonly(), atLeast: () => signal(true).asReadonly() };
  const providers = [{ provide: TmBreakpoints, useValue: wide }, ...(options.providers ?? [])];
  const rig = await tmEntityRig({ access: { isSystem: true }, customer: CUSTOMER, ...options, providers });
  rig.api.respond('customers/query', answer(customers(3)));
  rig.api.respond(
    'customer-contacts/query',
    answer([
      { Id: 101, Name: 'Huda', Email: 'huda@example.com', CustomerId: 5 },
      { Id: 102, Name: 'Omar', Email: 'omar@example.com', CustomerId: 7 },
    ]),
  );
  await TestBed.inject(Router).navigateByUrl(url(), state === undefined ? {} : { state });
  await tmSettleUntil(settled, 'the page settles');
  return { rig, page: await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSearchPageHarness) };
}

describe('the drill-through list and the search hatch', () => {
  // The route's code and the chunks a first read loads load once up front: each test waits on its page with a
  // deadline, which a cold fetch of that code from the test server must not spend.
  beforeAll(async () => {
    await Promise.all([
      import('@tellma/core/search' as string),
      import('./tm-search-return'),
      import('./tm-search-bulk-bar'),
      import('./tm-search-owner'),
      import('./tm-search-transfer'),
      import('./tm-search-export-run'),
    ]);
  });

  describe('the drill-through list', () => {
    it('reads its fixed leaf with inactive rows, offers no Active only switch, and leads to the entity’s search page', async () => {
      const { rig, page } = await open(() => `/17/list/customers${tmSearchTestPayload({ filter: 'CreditLimit > 0' })}`);
      expect(reads(rig).at(-1)).toEqual(expect.objectContaining({ filters: ['CreditLimit > 0'], includeInactive: true }));
      expect(await page.getTitle()).toBe('Customers');
      expect(await page.getCreate()).toBeNull();
      // The fixed leaf is not counted, and the popup has no Active only switch.
      expect(await page.getFilterCount()).toBe('');
      const filters = await page.openFilters();
      expect(await filters.getActiveOnly()).toBeNull();
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await tmSettleUntil(() => document.querySelector('tm-search-filters-form') === null, 'the popup closes');

      // "Open in Customers": the entity's own search page over the same filter.
      const link = host()!.querySelector<HTMLAnchorElement>('[data-tm-open-in]')!;
      const target = TestBed.inject(TmUrls).search('acme.Customer', { filter: 'CreditLimit > 0' });
      expect([link.textContent?.trim(), link.getAttribute('href')]).toEqual(['Open in Customers', target]);
      link.click();
      await tmSettleUntil(() => address() === target && settled(), 'the search page opens');
      expect(reads(rig).at(-1)).toEqual(expect.objectContaining({ filters: ['CreditLimit > 0'] }));
      expect(reads(rig).at(-1)!['includeInactive']).toBeUndefined();
    });

    it('offers no way to the search page while rows are selected, or once the server refuses the link’s filter', async () => {
      const { rig, page } = await open(() => `/17/list/customers${tmSearchTestPayload({ filter: 'CreditLimit > 0' })}`);
      const openIn = (): Element | null => host()!.querySelector('[data-tm-open-in]');
      expect(openIn()).not.toBeNull();
      // The selection bar takes the leading group's place.
      await page.toggleRowSelected(0);
      await tmSettleUntil(() => openIn() === null, 'the selection hides Open in');
      await page.clearSelection();
      await tmSettleUntil(() => openIn() !== null, 'Open in returns with no selection');

      // A refused fixed leaf is the link's invalid filter, which the search page would refuse too.
      rig.api.respond('customers/query', () => {
        throw new TmApiError({
          kind: 'query-invalid',
          status: 400,
          code: 'query-invalid',
          problem: {
            code: 'query-invalid',
            instance: 'trace-1',
            status: 400,
            errors: [{ code: 'Queryex.UnknownProperty', message: 'Unknown property CreditLimit.', path: 'filters[0]' }],
            errorDetails: { diagnostics: [{ clause: 'filters[0]', code: 'Queryex.UnknownProperty', start: 0, length: 11, location: null, arguments: {} }] },
          },
        });
      });
      await page.refresh();
      await tmSettleUntil(() => settled() && openIn() === null, 'the refusal lands');
      expect(await page.getStateHeading()).toBe("This link's filter is not valid");
    });

    it('says a malformed payload’s filter is not valid, and reads nothing', async () => {
      const { rig, page } = await open(() => '/17/list/customers#d=%E2%9C%97not-a-payload');
      expect(await page.getStateHeading()).toBe("This link's filter is not valid");
      expect(await page.getStateActions()).toEqual([]);
      expect(reads(rig)).toEqual([]);
      expect(host()!.querySelector('[data-tm-open-in]')).toBeNull();
    });

    it('shows the crumb of the page the drill came from, keeps it across its own changes, and steps back to it', async () => {
      // The source page first, then the drill from it, as a report's drill-through opens the list.
      const { rig } = await open(() => '/17/customers?q=Customer');
      // The router follows the mock location's pops, as the app's does once it starts.
      TestBed.inject(Router).setUpLocationChangeListener();
      const list = `/17/list/customers${tmSearchTestPayload({ filter: 'CreditLimit > 0' })}`;
      await TestBed.inject(Router).navigateByUrl(list, { state: { tmDrill: { fromUrl: '/17/customers?q=Customer', fromTitle: 'Sales by customer' } } });
      await tmSettleUntil(() => address() === list && settled(), 'the list settles');
      const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSearchPageHarness);
      const crumb = (): HTMLAnchorElement | null => host()!.querySelector<HTMLAnchorElement>('[data-tm-crumb]');
      expect([crumb()?.textContent?.trim(), crumb()?.getAttribute('href')]).toEqual(['Sales by customer', '/17/customers?q=Customer']);
      // The crumb sits before the title, in the header's back slot.
      expect(crumb()!.hasAttribute('tmPageBack')).toBe(true);

      // A change of the list replaces its entry, which keeps the drill.
      await (await page.getGrid())!.sortBy('Name', 'desc');
      await tmSettleUntil(() => address().includes('order=') && settled(), 'the order lands');
      expect((TestBed.inject(Location).getState() as { readonly tmDrill?: unknown }).tmDrill).toEqual({
        fromUrl: '/17/customers?q=Customer',
        fromTitle: 'Sales by customer',
      });

      // Back through history, to the source page's own entry.
      const back = vi.spyOn(TestBed.inject(Location), 'back');
      crumb()!.click();
      await tmSettleUntil(() => address() === '/17/customers?q=Customer' && settled(), 'the crumb steps back');
      expect(back).toHaveBeenCalledTimes(1);
      expect((TestBed.inject(Location).getState() as { readonly tmDrill?: unknown } | null)?.tmDrill).toBeUndefined();
    });

    it('shows no crumb without a drill, or for a drill from another origin', async () => {
      await open(() => `/17/list/customers${tmSearchTestPayload({ filter: 'CreditLimit > 0' })}`);
      expect(host()!.querySelector('[data-tm-crumb]')).toBeNull();
      // Each URL either names another origin or becomes one once a browser reads it: a backslash is read as
      // "/", and a tab, a newline or a carriage return is dropped.
      const away = ['//elsewhere.example/x', '/\\elsewhere.example/x', '/\t/elsewhere.example/x', '/\n/elsewhere.example/x', '/\r/elsewhere.example/x', '/17/\\x', 'https://elsewhere.example/x', 'javascript:alert(1)', '17/list'];
      for (const fromUrl of away) {
        TestBed.resetTestingModule();
        await open(() => `/17/list/customers${tmSearchTestPayload({ filter: 'CreditLimit > 0' })}`, {}, { tmDrill: { fromUrl, fromTitle: 'Elsewhere' } });
        expect(host()!.querySelector('[data-tm-crumb]'), fromUrl).toBeNull();
      }
      // A plain app path, the control, still shows its crumb.
      TestBed.resetTestingModule();
      await open(() => `/17/list/customers${tmSearchTestPayload({ filter: 'CreditLimit > 0' })}`, {}, { tmDrill: { fromUrl: '/17/list/customers?x=1#y', fromTitle: 'Back' } });
      expect(host()!.querySelector('[data-tm-crumb]')).not.toBeNull();
    });

    it('opens a child entity’s row on its owner, with the row as the child in view', async () => {
      const { rig, page } = await open(() => TestBed.inject(TmUrls).list('customer-contacts', { filter: "Name <> ''" }));
      // One read, held until the owner's code has landed, with the owner's key beside the shown columns.
      expect(reads(rig, 'customer-contacts/query')).toHaveLength(1);
      const read = reads(rig, 'customer-contacts/query').at(-1)!;
      expect(String(read['select']).split(',')).toContain('CustomerId');
      expect(read).toEqual(expect.objectContaining({ filters: ["Name <> ''"], includeInactive: true }));
      // A child entity has no search page of its own to open in.
      expect(host()!.querySelector('[data-tm-open-in]')).toBeNull();

      const links = [...host()!.querySelectorAll<HTMLAnchorElement>('a.tm-search-host__link')].map((link) => link.getAttribute('href'));
      expect(links).toEqual(['/17/customers/5?child=Contacts:101', '/17/customers/7?child=Contacts:102']);
      await (await page.getGrid())!.activateRow(1);
      await tmSettleUntil(() => address() === '/17/customers/7?child=Contacts:102', 'the owner opens on the row');
    });

    it('exports a child entity’s list at the child’s own route, with the fixed leaf and the inactive rows', async () => {
      const { rig, page } = await open(() => TestBed.inject(TmUrls).list('customer-contacts', { filter: "Name <> ''" }));
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:export');
      vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
      vi.spyOn(TestBed.inject(TmOutcomeToasts), 'exporting').mockReturnValue({ update: () => undefined, close: () => undefined } as unknown as ReturnType<TmOutcomeToasts['exporting']>);
      rig.api.respond('customer-contacts/export', { fileName: 'Contacts.xlsx', contentType: 'application/octet-stream', blob: new Blob(['xlsx']) });
      await tmSettleUntil(() => host()!.querySelector('tm-search-transfer [data-tm-export]') !== null, 'the Export controls load');

      // A child surface offers the grid export alone: one plain Export button, and no Import.
      expect(await page.getImport()).toBeNull();
      await (await page.getExport())!.click();
      await tmSettleUntil(() => reads(rig, 'customer-contacts/export').length === 1, 'the list exports');
      expect(reads(rig, 'customers/export')).toEqual([]);
      const body = reads(rig, 'customer-contacts/export')[0]!;
      expect(body).toEqual(expect.objectContaining({ filters: ["Name <> ''"], includeInactive: true, columns: expect.any(Array) }));
      expect([body['select'], body['skip'], body['take']]).toEqual([undefined, undefined, undefined]);
    });

    it('offers a plain Export over a list of an entity that imports, without Import, its file or its template', async () => {
      const { page } = await open(() => TestBed.inject(TmUrls).list('customers', { filter: 'CreditLimit > 0' }));
      await tmSettleUntil(() => host()!.querySelector('tm-search-transfer [data-tm-export]') !== null, 'the Export controls load');

      // The stand-in drew the same plain Export from the first frame.
      expect(host()!.querySelector('.tm-search-transfer-standin')!.getAttribute('data-transfer')).toBe('export');
      expect(await page.getImport()).toBeNull();
      expect(host()!.querySelector('tm-search-transfer [data-tm-export]')!.hasAttribute('aria-haspopup')).toBe(false);
      expect(TestBed.inject(TmPageContextHarness).action('search.import')).toBeUndefined();
      expect(await TestBed.inject(TmPageContextHarness).invoke('search.export', { kind: 'for-import' })).toEqual({ outcome: 'refused', reason: 'disabled' });

      // --- Over the selection, the Actions menu's Export, and no Export for import ---
      await tmSettleUntil(() => host()!.querySelector('tm-search-bulk') !== null, 'the selection bar loads');
      await page.toggleRowSelected(0);
      const items = await (await page.openSelectionActions()).getItems();
      const labels = await Promise.all(items.map((item) => item.getText()));
      expect(labels).toContain('Export');
      expect(labels).not.toContain('Export for import');
    });

    it('reads a child entity’s rows without their owner’s links when the owner’s code fails to load, and reports it', async () => {
      // The tab's first child list, whose owner's chunk fails to load, as offline or after a deploy removed it.
      const loader = { ...ɵtmSearchOwnerLoader };
      onTestFinished(() => {
        Object.assign(ɵtmSearchOwnerLoader, loader);
      });
      ɵtmSearchOwnerLoader.module = null;
      ɵtmSearchOwnerLoader.load = () => Promise.reject(new Error('The chunk failed to load.'));
      const { rig } = await open(() => TestBed.inject(TmUrls).list('customer-contacts', { filter: "Name <> ''" }));
      await tmSettleUntil(() => host()!.querySelectorAll('tm-grid [role="rowgroup"] [role="row"]').length === 2, 'the rows show');

      // One read, which the failure released, without the owner's key.
      expect(reads(rig, 'customer-contacts/query')).toHaveLength(1);
      const read = reads(rig, 'customer-contacts/query').at(-1)!;
      expect(read).toEqual(expect.objectContaining({ filters: ["Name <> ''"], includeInactive: true }));
      expect(String(read['select']).split(',')).not.toContain('CustomerId');
      // The rows have no owner to open on.
      expect(host()!.querySelectorAll('a.tm-search-host__link')).toHaveLength(0);
      // The failure is reported once.
      const reported = rig.telemetry.recent().filter((item) => item.name === 'tm.error.captured' && item.props['area'] === 'tm.search');
      expect(reported).toHaveLength(1);
      expect(ɵtmSearchOwnerLoader.module).toBeNull();
    });
  });

  describe('the search hatch', () => {
    it('puts the declared component in the results region, without the views or Columns, and opens rows through the context', async () => {
      const { page } = await open(() => '/17/customers', { customer: { ...CUSTOMER, search: () => Promise.resolve(TmTestResults) } as never });
      await tmSettleUntil(() => host()!.querySelector('.tm-test-results li') !== null, 'the component renders the rows');
      expect([...host()!.querySelectorAll('.tm-search-host__region [data-test-row]')].map((button) => button.textContent?.trim())).toEqual([
        'C-001',
        'C-002',
        'C-003',
      ]);
      // The host keeps rows 1 and 2; only the view toggle and the grid's Columns go away.
      expect(await page.getTitle()).toBe('Customers');
      expect(host()!.querySelector('tm-pager')).not.toBeNull();
      expect(host()!.querySelector('[data-tm-view]')).toBeNull();
      expect(await page.hasColumnsButton()).toBe(false);
      expect(host()!.querySelector('tm-grid')).toBeNull();

      host()!.querySelector<HTMLButtonElement>('[data-test-row="2"]')!.click();
      await tmSettleUntil(() => address() === '/17/customers/2', 'the row opens');
    });
  });
});
