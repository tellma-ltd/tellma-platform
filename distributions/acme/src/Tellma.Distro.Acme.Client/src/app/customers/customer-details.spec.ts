// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgComponentOutlet } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { ApplicationInitStatus, ChangeDetectionStrategy, Component, Injector, input, signal, type Type } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import type { FieldTree } from '@angular/forms/signals';
import { provideRouter, Router } from '@angular/router';
import { provideTellma, TmEntities, type TmEntityRules, tmEnglish, type TmJsonObject, TmPermissions } from '@tellma/core';
import {
  provideTellmaStateTesting,
  provideTellmaTesting,
  TmChildGridHarness,
  TmFakeApi,
  type TmFakeDetails,
  TmFieldHarness,
  tmFakeDetails,
  TmReportHostHarness,
  tmReportResultFixture,
  tmTestEntities,
  tmTestMetadata,
} from '@tellma/core-testing';
import { TmCardHarness } from '@tellma/core-ui-testing';

import { acmeFeature } from '../acme.feature';
import CustomerDetails from './customer-details';
import customerRules from './customer-rules';

// Acme's own customer layout and rules, rendered over a fake details
// context and the platform's recorded customer model: the layout in view
// mode with its picture, its contacts grid, its sales by month (an inline
// report bound to the record, shown only to a user who may read the
// invoice lines) and its collapsed audit card (whose users
// link to their pages in the routed tenant), then in edit
// mode, where the contacts grid edits, a touched empty field shows its
// message once, and a corporate customer needs a credit limit.

/** A customer as `customers/get` returns it. */
const CUSTOMER: TmJsonObject = {
  id: 5,
  code: 'C-005',
  name: 'Al Noor Trading',
  customerType: 'Corporate',
  creditLimit: '1500.0000',
  currencyId: 3,
  isActive: true,
  createdAt: '2026-11-01T08:00:00.0000000+00:00',
  createdById: 1,
  modifiedAt: '2026-11-02T08:00:00.0000000+00:00',
  modifiedById: 1,
  contacts: [{ id: 51, customerId: 5, name: 'Huda Saleh', email: 'huda@alnoor.example', mobile: '+971 50 123 4567' }],
};

/** The customer's sales by month, as `reports/run` answers the card's inline report. */
const SALES = tmReportResultFixture('Summary', {
  root: 'acme.SalesInvoiceLine',
  columns: [
    { expression: 'startOfMonth(Invoice.PostingDate)', type: 'Date', display: 'month' },
    { role: 'Measure', type: 'Numeric', expression: 'sum(Amount)', labelKey: 'Acme_Report_Sales', scale: 2 },
  ],
  rows: [
    ['2026-11-01', '4200.00'],
    ['2026-10-01', '1700.00'],
  ],
});

/** Renders a layout in a details record's injector, as the page's frame does. */
@Component({
  selector: 'acme-test-layout-host',
  imports: [NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-container *ngComponentOutlet="layout(); injector: injector()" />`,
})
class AcmeTestLayoutHost {
  /** The layout. */
  readonly layout = input.required<Type<unknown>>();

  /** The record's injector. */
  readonly injector = input.required<Injector>();
}

/** Lets the app's timers, microtasks and renders run. */
async function settle(): Promise<void> {
  for (let pass = 0; pass < 5; pass++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await TestBed.inject(ApplicationInitStatus).donePromise;
  }
}

/**
 * Waits until a condition holds.
 *
 * @param condition - The condition.
 * @param what - What the wait is for, named in its failure.
 */
async function settleUntil(condition: () => boolean, what: string): Promise<void> {
  for (let pass = 0; pass < 200; pass++) {
    if (condition()) {
      return;
    }
    await settle();
  }
  throw new Error(`Timed out waiting for ${what}.`);
}

describe("Acme's customer details layout", () => {
  let details: TmFakeDetails<TmJsonObject>;
  let host: HTMLElement;
  let loader: HarnessLoader;
  let shown: ComponentFixture<AcmeTestLayoutHost>;

  beforeEach(async () => {
    // --- A user who reads everything, unfiltered: the test app signs no one in, and a grid shows only the columns its user may read ---
    vi.spyOn(TmPermissions.prototype, 'can').mockReturnValue(signal(true));
    vi.spyOn(TmPermissions.prototype, 'filtered').mockReturnValue(signal(false));

    // --- The platform's recorded customer model, with Acme's own feature ---
    const { summaries, chunk } = tmTestEntities();
    // The recorded contact predates Acme's mobile number; Acme's own model has it.
    const contact = (chunk.entities as unknown as { name: string; properties: Record<string, unknown>[] }[]).find((entity) => entity.name === 'acme.CustomerContact')!;
    const email = contact.properties.find((property) => property['name'] === 'Email')!;
    contact.properties.push({ ...email, name: 'Mobile', json: 'mobile', labelKey: 'Acme_CustomerContact_Mobile', labelFallback: 'Mobile', maxLength: 50 });
    TestBed.configureTestingModule({
      providers: [
        provideTellma({
          metadata: {
            core: () => Promise.resolve(tmTestMetadata({ entities: summaries })),
            entities: () => Promise.resolve(chunk),
            contracts: () => Promise.resolve({ fingerprints: {}, long: [], idempotent: [] }),
            strings: { en: () => Promise.resolve({}) },
          },
          languages: [tmEnglish()],
          features: [acmeFeature],
        }),
        provideTellmaTesting(),
        provideTellmaStateTesting(),
        // Any URL routes, so the test app can stand on the customer's page.
        provideRouter([{ path: '**', children: [] }]),
        provideLocationMocks(),
      ],
    });
    await TestBed.inject(ApplicationInitStatus).donePromise;
    await TestBed.inject(TmEntities).load();
    // The sales card's runs: the customer's months.
    TestBed.inject(TmFakeApi).respond('reports/run', SALES);

    // --- On the customer's page in tenant 17, as the page's frame is: links to related rows' pages build into the routed tenant ---
    await TestBed.inject(Router).navigateByUrl('/17/customers/5');

    // --- The customer, with Acme's own rules after the platform's ---
    details = TestBed.runInInjectionContext(() =>
      tmFakeDetails<TmJsonObject>({
        entity: 'acme.Customer',
        record: { entity: CUSTOMER, related: { 'acme.Currency': [{ id: 3, code: 'AED', name: 'UAE Dirham' }] }, extras: { permissions: [] } },
        rules: customerRules as unknown as TmEntityRules<TmJsonObject>,
      }),
    );
    shown = TestBed.createComponent(AcmeTestLayoutHost);
    shown.componentRef.setInput('layout', CustomerDetails);
    shown.componentRef.setInput('injector', Injector.create({ providers: details.providers, parent: TestBed.inject(Injector) }));
    host = shown.nativeElement as HTMLElement;
    loader = TestbedHarnessEnvironment.loader(shown);
    await settle();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /**
   * The form's node of a member.
   *
   * @param json - The member's json name.
   * @returns The node.
   */
  function node(json: string): FieldTree<unknown> {
    return (details.form as unknown as Readonly<Record<string, FieldTree<unknown>>>)[json]!;
  }

  it("declares its rules to load with the layout, as the page applies them", async () => {
    const customer = acmeFeature.entities?.find((entity) => entity.name === 'acme.Customer');
    const load = customer?.['validate'] as (() => Promise<{ readonly default: unknown }>) | undefined;

    expect((await load!()).default).toBe(customerRules);
  });

  it('renders its fields in view mode, with the collapsed audit card', async () => {
    const fields = await loader.getAllHarnesses(TmFieldHarness);
    const cards = await loader.getAllHarnesses(TmCardHarness);

    expect((await Promise.all(fields.map((field) => field.getPath()))).slice(0, 6)).toEqual(['Name', 'Code', 'CustomerType', 'CurrencyId', 'CreditLimit', 'ImageId']);
    expect(await Promise.all(fields.map((field) => field.getMode()))).toEqual(fields.map(() => 'view'));
    expect(await (await loader.getHarness(TmFieldHarness.with({ path: 'Code' }))).getValueText()).toBe('C-005');
    expect(cards).toHaveLength(4);
    expect(await cards[3]!.isExpanded()).toBe(false);
  });

  it("shows the customer's sales by month in a card, an inline report bound to the record", async () => {
    await settleUntil(() => host.querySelector('tm-report-host tm-report-table [role="row"]') !== null, 'the sales card renders');
    const runs = TestBed.inject(TmFakeApi)
      .calls()
      .filter((call) => call.route === 'reports/run');
    const card = (await loader.getAllHarnesses(TmCardHarness))[2]!;
    const report = await loader.getHarness(TmReportHostHarness);

    // One run of the named inline document, bound to the customer the page shows.
    expect(runs).toHaveLength(1);
    expect(runs[0]!.body).toEqual(
      expect.objectContaining({
        inline: expect.objectContaining({ root: 'acme.SalesInvoiceLine', kind: 'Summary', name: 'acme.customer-sales' }),
        arguments: { Customer: 5 },
      }),
    );
    expect(await card.getHeading()).toBe('Acme_Customer_SalesByMonth');
    expect(await report.getState()).toBeNull();
    expect((await report.getRows()).length).toBe(2);
  });

  it('shows "Available after saving" in the sales card of a new customer, and runs nothing', async () => {
    // --- The saved customer's page leaves, as a navigation would, so its grids' ids are free ---
    shown.destroy();

    // --- A second page, for a customer being created, which has no id yet ---
    const api = TestBed.inject(TmFakeApi);
    const before = api.calls().length;
    const created = TestBed.runInInjectionContext(() =>
      tmFakeDetails<TmJsonObject>({ entity: 'acme.Customer', mode: 'create', rules: customerRules as unknown as TmEntityRules<TmJsonObject> }),
    );
    const fixture = TestBed.createComponent(AcmeTestLayoutHost);
    fixture.componentRef.setInput('layout', CustomerDetails);
    fixture.componentRef.setInput('injector', Injector.create({ providers: created.providers, parent: TestBed.inject(Injector) }));
    const page = fixture.nativeElement as HTMLElement;
    await settleUntil(() => page.querySelector('tm-report-host tm-empty-state[data-state]') !== null, 'the sales card waits');
    const report = await TestbedHarnessEnvironment.loader(fixture).getHarness(TmReportHostHarness);

    expect(await report.getState()).toBe('not-saved');
    expect(api.calls().slice(before).filter((call) => call.route === 'reports/run')).toEqual([]);
  });

  it('shows no sales card to a user who may not read the invoice lines, and runs nothing', async () => {
    // --- The saved customer's page leaves, as a navigation would, so its grids' ids are free ---
    shown.destroy();

    // --- A user who reads customers but not the invoice lines the card sums ---
    vi.spyOn(TmPermissions.prototype, 'can').mockImplementation((resource) => signal(resource !== 'acme.SalesInvoiceLine'));
    const api = TestBed.inject(TmFakeApi);
    const before = api.calls().length;
    const fixture = TestBed.createComponent(AcmeTestLayoutHost);
    fixture.componentRef.setInput('layout', CustomerDetails);
    fixture.componentRef.setInput('injector', Injector.create({ providers: details.providers, parent: TestBed.inject(Injector) }));
    const page = fixture.nativeElement as HTMLElement;
    await settleUntil(() => page.querySelector('tm-details-audit') !== null, 'the layout renders');
    await settle();
    const cards = await TestbedHarnessEnvironment.loader(fixture).getAllHarnesses(TmCardHarness);

    // The customer, its contacts and the audit card, with neither the sales card nor its run.
    expect(cards).toHaveLength(3);
    expect(page.querySelector('tm-report-host')).toBeNull();
    expect(api.calls().slice(before).filter((call) => call.route === 'reports/run')).toEqual([]);
  });

  it('lists the contacts in a grid, read-only in view mode and edited in place in edit mode', async () => {
    await settleUntil(() => host.querySelector('tm-child-grid tm-grid [role="row"]') !== null, 'the contacts grid renders');
    const contacts = await loader.getHarness(TmChildGridHarness.with({ collection: 'Contacts' }));
    const grid = await contacts.getGrid();

    expect(await contacts.isEditable()).toBe(false);
    expect(await grid.getHeaderTexts()).toEqual(['Name', 'Email', 'Mobile']);
    expect([await grid.getCellText(0, 0), await grid.getCellText(0, 1), await grid.getCellText(0, 2)]).toEqual(['Huda Saleh', 'huda@alnoor.example', '+971 50 123 4567']);

    details.edit();
    await settleUntil(() => host.querySelector('tm-child-grid .tm-grid__row--placeholder') !== null, 'the contacts grid edits');
    await settle();
    expect(await contacts.isEditable()).toBe(true);
    await grid.openEditor(1, 0, 'type', 'Omar Haddad');
    await grid.commitEditor('enter');
    await settle();
    expect(details.model()['contacts']).toEqual([
      expect.objectContaining({ id: 51, name: 'Huda Saleh' }),
      expect.objectContaining({ id: -1, name: 'Omar Haddad' }),
    ]);
  });

  it('shows a touched empty field’s message once in edit mode, and asks a corporate customer for a credit limit', async () => {
    details.edit();
    await settleUntil(() => host.querySelector('[data-tm-field="Code"] tm-form-field') !== null, 'the edit controls load');

    // The platform's rule: a code is required, shown once the field is touched.
    const code = await loader.getHarness(TmFieldHarness.with({ path: 'Code' }));
    node('code')().value.set('');
    await settle();
    expect(await code.getErrors()).toEqual([]);
    await code.blur();
    await settle();
    expect(await code.getErrors()).toEqual(['This field is required']);

    // Acme's rule: a corporate customer's credit limit is required, beside the platform's rule on it.
    node('creditLimit')().value.set(null);
    node('creditLimit')().markAsTouched();
    await settle();
    expect(node('creditLimit')().errors().map((error) => error.kind)).toEqual(['required', 'required']);
    expect(await (await loader.getHarness(TmFieldHarness.with({ path: 'CreditLimit' }))).getErrors()).toEqual(['This field is required']);

    // A retail customer's credit limit keeps the platform's rule alone.
    node('customerType')().value.set('Retail');
    await settle();
    expect(node('creditLimit')().errors().map((error) => error.kind)).toEqual(['required']);
  });
});
