// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { Location } from '@angular/common';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TmApiError, TmLocalization, TmUrls, type TmEntityDeclarationInput, type TmJson, type TmJsonObject, type TmQueryRowSet } from '@tellma/core';
import { TmOutcomeToasts } from '@tellma/core/attention';
import { TmFormats } from '@tellma/core/entity';
import { TmPageContextHarness, TmSearchPageHarness, type TmFakeApiCall } from '@tellma/core-testing';
import { TmBreakpoints, type TmBreakpoint } from '@tellma/core-ui';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { tmFakeSessionHostProvider, TmFakeSessionHost } from '../../src/session/tm-session.testing.util';
import { injectTmSearch } from './tm-search-context';
import { ɵtmSearchOwnerLoader } from './tm-search-host';
import { tmSearchTestPayload } from './tm-search.testing.util';

// The search host as a report's drill-through list, /17/list/{segment}
// with its `#d=` payload: the fixed leaf, sent with inactive rows, and no
// Active only switch; a malformed payload; the crumb back to the page the
// drill came from, kept across the list's own changes, or to the reports
// for a bare link, in the current language; the chips that say what the
// list is filtered by, the drill's own or the server's parse of a bare
// link's filter, asked for once across a selection; the way to the
// entity's own search page, which a selection or a refused filter hides;
// a child entity's rows, which read once the owner's code has landed
// and open their owner on the row, or read without their owner's links when
// that code fails to load, and its export at its own route; a list imports
// nothing, so it offers a plain Export. Then the `search` hatch: a declared component in place
// of the results region, which drives the page through its context, and the offline view in
// its place when its chunk does not load.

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
    return { Id: id, Code: `C-${String(id).padStart(3, '0')}`, Name1: `Customer ${id}`, 'Currency.Id': 'SAR', 'Currency.Code': 'SAR', IsActive: true };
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

/**
 * Makes the tab say whether it can go back, as the browser's own history
 * would for these entries: the router's are the test's, so the browser knows
 * none of them.
 *
 * @param can - Whether an entry sits before the current one.
 */
function tabGoesBack(can: boolean): void {
  const spy = vi.spyOn(window.navigation, 'canGoBack', 'get').mockReturnValue(can);
  onTestFinished(() => spy.mockRestore());
}

/** The rendered search host. */
function host(): HTMLElement | null {
  return document.querySelector('tm-search-host');
}

/**
 * The drill row's chips, as their accessible labels read.
 *
 * @returns Each chip's text, in order.
 */
function chipTexts(): string[] {
  return [...host()!.querySelectorAll('[data-tm-drill-row] tm-chip')].map((chip) => (chip.textContent ?? '').replace(/\s+/g, ' ').trim());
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
 * @param setup - Scripts the rig's server further, before the page opens.
 * @returns The rig and the page's harness.
 */
async function open(
  url: () => string,
  options: TmEntityRigOptions = {},
  state?: TmJsonObject,
  setup: (rig: TmEntityRig) => void = () => undefined,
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
  setup(rig);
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
      import('./tm-search-drill-row'),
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

      // "Open in Customers": the entity's own search page over the same filter, with the row's code right after the first render.
      await tmSettleUntil(() => host()!.querySelector('[data-tm-open-in]') !== null, 'Open in shows');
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
      await tmSettleUntil(() => openIn() !== null, 'Open in shows');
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
      tabGoesBack(true);
      // The source page first, then the drill from it, as a report's drill-through opens the list.
      const { rig } = await open(() => '/17/customers?q=Customer');
      // The router follows the mock location's pops, as the app's does once it starts.
      TestBed.inject(Router).setUpLocationChangeListener();
      const list = `/17/list/customers${tmSearchTestPayload({ filter: 'CreditLimit > 0' })}`;
      await TestBed.inject(Router).navigateByUrl(list, { state: { tmDrill: { from: 42, fromUrl: '/17/customers?q=Customer', fromTitle: 'Sales by customer' } } });
      await tmSettleUntil(() => address() === list && settled(), 'the list settles');
      // The page context names the report the drill came from.
      expect(TestBed.inject(TmPageContextHarness).current()!.state).toEqual(expect.objectContaining({ from: 42 }));
      const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSearchPageHarness);
      const crumb = (): HTMLAnchorElement | null => host()!.querySelector<HTMLAnchorElement>('[data-tm-crumb]');
      expect([crumb()?.textContent?.trim(), crumb()?.getAttribute('href')]).toEqual(['Sales by customer', '/17/customers?q=Customer']);
      // The crumb sits before the title, in the header's back slot.
      expect(crumb()!.hasAttribute('tmPageBack')).toBe(true);

      // A change of the list replaces its entry, which keeps the drill.
      await (await page.getGrid())!.sortBy('Name', 'desc');
      await tmSettleUntil(() => address().includes('order=') && settled(), 'the order lands');
      expect((TestBed.inject(Location).getState() as { readonly tmDrill?: unknown }).tmDrill).toEqual({
        from: 42,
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

    describe('after a change that pushed an entry', () => {
      const SOURCE = '/17/customers?q=Customer';
      const DRILL = { from: 42, fromUrl: SOURCE, fromTitle: 'Sales by customer', chips: [{ label: 'Currency', value: 'SAR' }] };
      const crumb = (): HTMLAnchorElement => host()!.querySelector<HTMLAnchorElement>('[data-tm-crumb]')!;
      const drill = (): unknown => (TestBed.inject(Location).getState() as { readonly tmDrill?: unknown }).tmDrill;

      /**
       * Opens the source page, drills from it into a list of two pages, and shows the second.
       *
       * @returns The rig, the list's first URL and its harness.
       */
      async function paged(): Promise<{ readonly rig: TmEntityRig; readonly list: string; readonly page: TmSearchPageHarness }> {
        tabGoesBack(true);
        const { rig } = await open(() => SOURCE, {}, undefined, (rig) => rig.api.respond('customers/query', answer(customers(60))));
        TestBed.inject(Router).setUpLocationChangeListener();
        const list = `/17/list/customers${tmSearchTestPayload({ filter: 'CreditLimit > 0' })}`;
        await TestBed.inject(Router).navigateByUrl(list, { state: { tmDrill: DRILL } });
        await tmSettleUntil(() => address() === list && settled(), 'the list settles');
        const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSearchPageHarness);
        await (await page.getPager()).next();
        await tmSettleUntil(() => address().includes('page=2') && settled(), 'the second page shows');
        return { rig, list, page };
      }

      it('keeps the drill through a reload, whose crumb and chips stay and whose crumb opens the source page', async () => {
        await paged();
        const [url, state] = [address(), TestBed.inject(Location).getState() as TmJsonObject];
        expect(state['tmDrill']).toEqual({ ...DRILL, back: false });

        // A reload opens the same entry, with its state, in a new document.
        TestBed.resetTestingModule();
        const { rig } = await open(() => url, {}, state, (rig) => rig.api.respond('customers/query', answer(customers(60))));
        expect([crumb().textContent?.trim(), crumb().getAttribute('href')]).toEqual(['Sales by customer', SOURCE]);
        await tmSettleUntil(() => chipTexts().length === 1, 'the chips show');
        expect(chipTexts()).toEqual(['Currency: SAR']);
        expect(rig.api.calls().filter((call) => call.route === 'queryex/discover')).toEqual([]);

        const back = vi.spyOn(TestBed.inject(Location), 'back');
        crumb().click();
        await tmSettleUntil(() => address() === SOURCE && settled(), 'the crumb opens the source page');
        expect(back).not.toHaveBeenCalled();
      });

      it('opens the source page from the crumb, after a change that replaces the pushed entry too', async () => {
        const { page } = await paged();
        await (await page.getGrid())!.sortBy('Name', 'desc');
        await tmSettleUntil(() => address().includes('order=') && settled(), 'the order lands');
        expect(drill()).toEqual({ ...DRILL, back: false });

        const back = vi.spyOn(TestBed.inject(Location), 'back');
        crumb().click();
        await tmSettleUntil(() => address() === SOURCE && settled(), 'the crumb opens the source page');
        expect(back).not.toHaveBeenCalled();
      });

      it("steps through the list's pages on the browser's Back, and back to the source page from the first one's crumb", async () => {
        const { list } = await paged();
        const location = TestBed.inject(Location);
        location.back();
        await tmSettleUntil(() => address() === list && settled(), "the browser's Back shows the first page");
        expect(drill()).toEqual(DRILL);

        const back = vi.spyOn(location, 'back');
        crumb().click();
        await tmSettleUntil(() => address() === SOURCE && settled(), 'the crumb steps back');
        expect(back).toHaveBeenCalledTimes(1);
      });
    });

    it('opens the source page from the crumb of a list that is the first entry of its tab, though entries follow it', async () => {
      // A tab that duplicates the list without its history, then a second page and back: entries after, and none before.
      tabGoesBack(false);
      await open(() => `/17/list/customers${tmSearchTestPayload({ filter: 'CreditLimit > 0' })}`, {}, { tmDrill: { fromUrl: '/17/customers?q=Customer', fromTitle: 'Sales' } });
      const back = vi.spyOn(TestBed.inject(Location), 'back');
      host()!.querySelector<HTMLAnchorElement>('[data-tm-crumb]')!.click();
      await tmSettleUntil(() => address() === '/17/customers?q=Customer' && settled(), 'the crumb opens the source page');
      expect(back).not.toHaveBeenCalled();
    });

    it.each([
      ['steps back once from the entry the drill opened', undefined, 2, 1],
      ['opens the source page from an entry the list pushed', false, 2, 0],
      ['opens the source page from the only entry of a tab', undefined, 1, 0],
    ])('goes by the length of the history in a browser without the Navigation API: the crumb %s', async (_, pushed, length, steps) => {
      const spies = [vi.spyOn(window, 'navigation', 'get').mockReturnValue(undefined as never), vi.spyOn(window.history, 'length', 'get').mockReturnValue(length)];
      onTestFinished(() => spies.forEach((spy) => spy.mockRestore()));
      const source = '/17/customers?q=Customer';
      await open(() => source);
      TestBed.inject(Router).setUpLocationChangeListener();
      const list = `/17/list/customers${tmSearchTestPayload({ filter: 'CreditLimit > 0' })}`;
      const state = { tmDrill: { fromUrl: source, fromTitle: 'Sales', ...(pushed === undefined ? {} : { back: pushed }) } };
      await TestBed.inject(Router).navigateByUrl(list, { state });
      await tmSettleUntil(() => address() === list && settled(), 'the list settles');

      const back = vi.spyOn(TestBed.inject(Location), 'back');
      host()!.querySelector<HTMLAnchorElement>('[data-tm-crumb]')!.click();
      await tmSettleUntil(() => address() === source && settled(), 'the crumb leads to the source page');
      expect(back).toHaveBeenCalledTimes(steps);
    });

    it('leads a bare link, or a drill from another origin, to the reports', async () => {
      const { rig } = await open(() => `/17/list/customers${tmSearchTestPayload({ filter: 'CreditLimit > 0' })}`);
      const crumb = (): HTMLAnchorElement | null => host()!.querySelector<HTMLAnchorElement>('[data-tm-crumb]');
      const reports = TestBed.inject(TmUrls).search('core.Report');
      expect([crumb()?.textContent?.trim(), crumb()?.getAttribute('href')]).toEqual([rig.entities.label('core.Report', true)(), reports]);
      // A bare link names no report in the page context.
      expect(TestBed.inject(TmPageContextHarness).current()!.state).toEqual(expect.objectContaining({ from: null }));
      crumb()!.click();
      await tmSettleUntil(() => address() === reports, 'the crumb opens the reports');

      // Each URL either names another origin or becomes one once a browser reads it: a backslash is read as
      // "/", and a tab, a newline or a carriage return is dropped.
      const away = ['//elsewhere.example/x', '/\\elsewhere.example/x', '/\t/elsewhere.example/x', '/\n/elsewhere.example/x', '/\r/elsewhere.example/x', '/17/\\x', 'https://elsewhere.example/x', 'javascript:alert(1)', '17/list'];
      for (const fromUrl of away) {
        TestBed.resetTestingModule();
        await open(() => `/17/list/customers${tmSearchTestPayload({ filter: 'CreditLimit > 0' })}`, {}, { tmDrill: { fromUrl, fromTitle: 'Elsewhere' } });
        expect(crumb()?.getAttribute('href'), fromUrl).toBe(TestBed.inject(TmUrls).search('core.Report'));
      }
      // A plain app path, the control, still shows its own crumb.
      TestBed.resetTestingModule();
      await open(() => `/17/list/customers${tmSearchTestPayload({ filter: 'CreditLimit > 0' })}`, {}, { tmDrill: { fromUrl: '/17/list/customers?x=1#y', fromTitle: 'Back' } });
      expect([crumb()?.textContent?.trim(), crumb()?.getAttribute('href')]).toEqual(['Back', '/17/list/customers?x=1#y']);
    });

    it("names a bare link's crumb in the current language", async () => {
      await open(() => `/17/list/customers${tmSearchTestPayload({ filter: 'CreditLimit > 0' })}`, { languages: 2, labels: { ar: { Core_Report_Plural: 'التقارير' } } });
      const crumb = (): string | undefined => host()!.querySelector('[data-tm-crumb]')?.textContent?.trim();
      const english = crumb();
      TestBed.inject(TmLocalization).setLanguage('ar');
      await tmSettleUntil(() => crumb() === 'التقارير', 'the crumb follows the language');
      expect(english).not.toBe('التقارير');
    });

    it("shows the drill's own chips, as plain text, and asks the server for none", async () => {
      const chips = [
        { label: 'Currency', value: 'SAR\u202e' },
        { label: 'Measure', value: 'Amount' },
      ];
      const { rig } = await open(() => `/17/list/customers${tmSearchTestPayload({ filter: 'CreditLimit > 0' })}`, {}, {
        tmDrill: { fromUrl: '/17/customers', fromTitle: 'Sales', chips },
      });
      await tmSettleUntil(() => host()!.querySelectorAll('[data-tm-drill-row] tm-chip').length === 2, 'the chips show');
      expect(chipTexts()).toEqual(['Currency: SAR', 'Measure: Amount']);
      expect(rig.api.calls().filter((call) => call.route === 'queryex/discover')).toEqual([]);
    });

    it("reads a bare link's chips from the server's parse of its filter, each value as the viewer reads it", async () => {
      const long = `${'x'.repeat(90)}\u202e`;
      const { rig } = await open(
        () => `/17/list/customers${tmSearchTestPayload({ filter: 'IsActive = true' })}`,
        {},
        undefined,
        (rig) =>
          rig.api.respond('queryex/discover', {
            diagnostics: [],
            parameters: [],
            usesAggregation: false,
            paths: [
              { segments: ['CurrencyId'], site: { clause: 'filters[0]', start: 0, length: 10 }, entity: 'acme.Customer', reachable: true },
              { segments: ['Name'], site: { clause: 'filters[0]', start: 0, length: 4 }, entity: 'acme.Customer', reachable: true },
            ],
            conjuncts: [
              { filter: 0, path: 'CurrencyId', op: '=', value: 7, type: 'Numeric' },
              { filter: 0, path: 'Currency.Id', op: 'descendantOf', value: 7, type: 'Numeric' },
              { filter: 0, path: 'CreditLimit', op: '>=', value: '1000', type: 'Numeric' },
              { filter: 0, path: 'Code', op: '!=', value: long, type: 'String' },
              { filter: 0, path: 'Rank', op: '=', type: 'String' },
              { filter: 0, expression: 'year(CreatedAt)', op: '=', value: '2026', type: 'Numeric' },
            ],
          }),
      );
      await tmSettleUntil(() => host()!.querySelectorAll('[data-tm-drill-row] tm-chip').length === 7, 'the chips show');
      expect(chipTexts()).toEqual([
        'Currency: #7',
        'Currency: #7 and below',
        expect.stringMatching(/: ≥ 1,000(\.0+)?$/),
        `Code: ≠ ${'x'.repeat(79)}…`,
        expect.stringMatching(/: \(None\)$/),
        'year(CreatedAt): 2,026',
        'Name',
      ]);
      expect(host()!.querySelector('.tm-search-drill-row__lead')?.textContent?.trim()).toBe('Filtered by');
      expect(rig.api.calls().filter((call) => call.route === 'queryex/discover').map((call) => call.body)).toEqual([
        { root: 'acme.Customer', filters: ['IsActive = true'], conjuncts: true },
      ]);
    });

    it("names a key by its record, formats a date and strips verbatim text's bidi controls, and parses once across a selection", async () => {
      const { rig, page } = await open(
        () => `/17/list/customers${tmSearchTestPayload({ filter: 'CurrencyId = 7' })}`,
        {},
        undefined,
        (rig) => {
          rig.names.remember('acme.Currency', [{ id: 7, code: 'SAR' }]);
          rig.api.respond('queryex/discover', {
            diagnostics: [],
            parameters: [],
            usesAggregation: false,
            paths: [],
            conjuncts: [
              { filter: 0, path: 'CurrencyId', op: '=', value: 7, type: 'Numeric' },
              { filter: 0, expression: 'date(CreatedAt)', op: '>=', value: '2026-03-01', type: 'Date' },
              { filter: 0, path: 'Code', op: '=', value: 'C-‮001', type: 'String' },
            ],
          });
        },
      );
      const date = TestBed.inject(TmFormats).text('2026-03-01', { type: 'date', nullable: true });
      await tmSettleUntil(() => chipTexts().length === 3, 'the chips show');
      expect(chipTexts()).toEqual(['Currency: SAR', `date(CreatedAt): ≥ ${date}`, 'Code: C-001']);
      expect(date).not.toBe('2026-03-01');

      // A selection takes the row's place; with none, the row comes back without asking again.
      await page.toggleRowSelected(0);
      await tmSettleUntil(() => chipTexts().length === 0, 'the selection hides the chips');
      await page.clearSelection();
      await tmSettleUntil(() => chipTexts().length === 3, 'the chips return');
      expect(rig.api.calls().filter((call) => call.route === 'queryex/discover')).toHaveLength(1);
    });

    it('opens a child entity’s row on its owner, with the row as the child in view', async () => {
      const { rig, page } = await open(() => TestBed.inject(TmUrls).list('customer-contacts', { filter: "Name <> ''" }));
      // One read, held until the owner's code has landed, with the owner's key beside the shown columns.
      expect(reads(rig, 'customer-contacts/query')).toHaveLength(1);
      const read = reads(rig, 'customer-contacts/query').at(-1)!;
      expect(String(read['select']).split(',')).toContain('CustomerId');
      expect(read).toEqual(expect.objectContaining({ filters: ["Name <> ''"], includeInactive: true }));
      // A child entity has no search page of its own to open in.
      await tmSettleUntil(() => host()!.querySelector('[data-tm-drill-row]') !== null, 'the drill row loads');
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

    it("shows the offline view in the results region when the component's module fails to load, whose Try again loads the document again, or keeps the view while the browser is offline", async () => {
      const browser = new TmFakeSessionHost();
      let loads = 0;
      const failed = new TypeError('Failed to fetch dynamically imported module: /chunk-results.js');
      await open(() => '/17/customers', {
        customer: { ...CUSTOMER, search: () => (++loads, Promise.reject(failed)) } as never,
        providers: [tmFakeSessionHostProvider(browser)],
      });
      await tmSettleUntil(() => host()!.querySelector('.tm-search-host__region tm-route-error button') !== null, 'the error view shows');
      const region = host()!.querySelector('.tm-search-host__region')!;
      expect(region.textContent).toContain("You're offline");
      // The bar no longer runs for the component that will not come, once its minimum time on screen is over.
      await tmSettleUntil(
        () => host()!.querySelector('tm-progress-bar')!.classList.contains('tm-progress-bar--hidden'),
        'the bar goes',
      );
      expect(host()!.querySelector('.tm-test-results')).toBeNull();
      const said = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');

      // --- Offline: the view stays, and the app says it is offline ---
      const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      try {
        region.querySelector<HTMLButtonElement>('tm-route-error button')!.click();
        await tmSettle();
      } finally {
        offline.mockRestore();
      }
      expect([browser.reloads, loads]).toEqual([0, 1]);
      expect(region.querySelector('tm-route-error')).not.toBeNull();
      expect(said).toHaveBeenCalledWith("You're offline");

      // --- Online: the document loads again, and the module is not imported again in this one ---
      region.querySelector<HTMLButtonElement>('tm-route-error button')!.click();
      await tmSettle();
      expect([browser.reloads, loads]).toEqual([1, 1]);
    });

    it("loads the component again in place on Try again after a failure that was no module's", async () => {
      let loads = 0;
      await open(() => '/17/customers', {
        customer: {
          ...CUSTOMER,
          // The first load fails as a loader's own fault would; the next one lands.
          search: () => (++loads === 1 ? Promise.reject(new Error('the loader failed')) : Promise.resolve(TmTestResults)),
        } as never,
      });
      await tmSettleUntil(() => host()!.querySelector('.tm-search-host__region tm-route-error button') !== null, 'the error view shows');

      host()!.querySelector<HTMLButtonElement>('.tm-search-host__region tm-route-error button')!.click();
      await tmSettleUntil(() => host()!.querySelector('.tm-test-results li') !== null, 'the component renders the rows');
      expect(loads).toBe(2);
      expect(host()!.querySelector('tm-route-error')).toBeNull();
    });
  });
});
