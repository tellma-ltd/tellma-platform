// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgComponentOutlet, NgTemplateOutlet } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { ApplicationInitStatus, ChangeDetectionStrategy, Component, Injector, input, signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { provideRouter, Router } from '@angular/router';
import { provideTellma, TmEntities, type TmEntitiesChunk, type TmEntitySummary, tmEnglish, type TmJsonObject, TmPermissions } from '@tellma/core';
import { ɵTM_DETAILS_RECORD, type ɵTmDetailsRecordState } from '@tellma/core/details';
import {
  provideTellmaStateTesting,
  provideTellmaTesting,
  TmChildGridHarness,
  type TmFakeDetails,
  TmFieldHarness,
  tmFakeDetails,
  tmTestEntities,
  tmTestMetadata,
} from '@tellma/core-testing';
import { TmCardHarness, TmTabGroupHarness } from '@tellma/core-ui-testing';
import { tmGlRecording } from '@tellma/module-gl/testing';

import { acmeFeature } from '../acme.feature';
import { acmeSalesInvoicesPart } from '../acme.parts';
import SalesInvoiceDetails from './sales-invoice-details';

// Acme's own sales invoice layout, rendered over a fake details context and
// the platform's recorded entity model, patched with Acme's invoice, its
// lines and its attachments as the server's model describes them: the header
// card, the Lines and Attachments tabs, the customer's other invoices in the
// aside (each a link to its page in the routed tenant), and the declaration
// that loads the layout and promotes Close to the toolbar.

/** The English labels the layout shows, as the server's strings carry them. */
const LABELS: Readonly<Record<string, string>> = {
  Acme_SalesInvoice: 'Sales invoice',
  Acme_SalesInvoice_Plural: 'Sales invoices',
  Acme_SalesInvoice_SerialNumber: 'Serial number',
  Acme_SalesInvoice_PostingDate: 'Posting date',
  Acme_SalesInvoice_CustomerId: 'Customer',
  Acme_SalesInvoice_IsClosed: 'Closed',
  Acme_SalesInvoice_IsPosted: 'Posted',
  Acme_SalesInvoice_Lines: 'Lines',
  Acme_SalesInvoice_Attachments: 'Attachments',
  Acme_SalesInvoice_RelatedDocuments: 'Related documents',
  Acme_SalesInvoice_RelatedDocuments_None: 'This customer has no other invoices.',
  Acme_SalesInvoiceLine_CenterId: 'Center',
  Acme_SalesInvoiceLine_Description: 'Description',
  Acme_SalesInvoiceLine_Amount: 'Amount',
  Acme_SalesInvoiceAttachment_FileId: 'File',
};

/** An invoice as `sales-invoices/get` returns it: two lines and one attachment. */
const INVOICE: TmJsonObject = {
  id: 9,
  serialNumber: 9,
  postingDate: '2026-03-09',
  customerId: 1,
  isClosed: false,
  isPosted: false,
  createdAt: '2026-03-09T08:00:00.0000000+00:00',
  createdById: 1,
  modifiedAt: '2026-03-10T08:00:00.0000000+00:00',
  modifiedById: 1,
  lines: [
    { id: 91, invoiceId: 9, centerId: 4, description: 'Consulting', amount: '1000.0000' },
    { id: 92, invoiceId: 9, centerId: 4, description: 'Travel', amount: '250.5000' },
  ],
  attachments: [{ id: 93, invoiceId: 9, fileId: 501 }],
};

/** The rows the read relates to the invoice: its customer, the lines' center and the attachment's blob. */
const RELATED: Readonly<Record<string, readonly TmJsonObject[]>> = {
  'acme.Customer': [{ id: 1, code: 'C-001', name1: 'Al Noor Trading', isActive: true }],
  'gl.Center': [{ id: 4, code: 'C-4', name1: 'Sales', isActive: true }],
  'core.Blob': [{ id: 501, kind: 'invoice-attachment', fileName: 'signed-copy.pdf', contentType: 'application/pdf', size: '2048', variants: '' }],
};

/** The related-documents extra as the server writes it: a row set of the customer's other invoices, latest first. */
const RELATED_DOCUMENTS: TmJsonObject = {
  columns: [
    { name: 'Id', type: 'numeric', scale: 0, nullable: false, path: ['Id'], groupingKey: false },
    { name: 'SerialNumber', type: 'numeric', scale: 0, nullable: false, path: ['SerialNumber'], groupingKey: false },
    { name: 'PostingDate', type: 'date', nullable: false, path: ['PostingDate'], groupingKey: false },
    { name: 'CustomerId', type: 'numeric', scale: 0, nullable: false, path: ['CustomerId'], groupingKey: false },
  ],
  rows: [
    [17, 17, '2026-05-17', 1],
    [1, 1, '2026-01-01', 1],
  ],
};

/**
 * A scalar property, as the server's model describes one.
 *
 * @param label - The label key's entity part, such as `SalesInvoiceLine`.
 * @param name - The property's name.
 * @param type - Its type.
 * @param extra - Its other members.
 * @returns The property's metadata.
 */
function property(label: string, name: string, type: string, extra: Readonly<Record<string, unknown>> = {}): Readonly<Record<string, unknown>> {
  return {
    name,
    json: name[0]!.toLowerCase() + name.slice(1),
    type,
    queryable: true,
    nullable: false,
    labelKey: `Acme_${label}_${name}`,
    excel: true,
    ownership: 'editable',
    ...extra,
  };
}

/**
 * The recorded entity model with the GL module's center, which the lines
 * name, and Acme's invoice, its lines and its attachments.
 *
 * @returns The Core chunk's summaries and the Entities chunk.
 */
function invoiceModel(): { readonly summaries: readonly TmEntitySummary[]; readonly chunk: TmEntitiesChunk } {
  const { summaries, chunk } = tmTestEntities({ recordings: [tmGlRecording()] });
  const entities = chunk.entities as unknown as Record<string, unknown>[];
  const customer = entities.find((entity) => entity['name'] === 'acme.Customer')!;
  const contact = entities.find((entity) => entity['name'] === 'acme.CustomerContact')!;
  const audit = (customer['properties'] as Readonly<Record<string, unknown>>[]).filter((member) => ['Id', 'CreatedAt', 'CreatedById', 'ModifiedAt', 'ModifiedById'].includes(member['name'] as string));
  const auditNavigations = (customer['navigations'] as Readonly<Record<string, unknown>>[]).filter((member) => ['CreatedBy', 'ModifiedBy'].includes(member['name'] as string));

  // --- The invoice: its header members, its two collections, its extras and its Close action ---
  const invoice = {
    ...structuredClone(customer),
    name: 'acme.SalesInvoice',
    segment: 'sales-invoices',
    labelKey: 'Acme_SalesInvoice',
    pluralLabelKey: 'Acme_SalesInvoice_Plural',
    newLabelKey: 'Entity_New',
    capabilities: ['assignable', 'blobs', 'excel'],
    displayName: { source: 'SerialNumber', multilingual: false },
    naturalKeys: ['SerialNumber'],
    searchable: [],
    prefixSearchable: [],
    relatedSelect: ['Id', 'SerialNumber'],
    extras: ['related-documents', 'permissions'],
    actions: [
      { name: 'close', action: 'Close', kind: 'entity', labelKey: 'Acme_SalesInvoice_Action_Close', mutation: true, idempotent: false, destructive: false, builtIn: false, result: 'entities', singleTarget: false, supportsFilter: true },
    ],
    properties: [
      ...audit,
      property('SalesInvoice', 'SerialNumber', 'integer', { unique: true }),
      property('SalesInvoice', 'PostingDate', 'date'),
      property('SalesInvoice', 'CustomerId', 'integer', { foreignKeyOf: 'Customer' }),
      property('SalesInvoice', 'IsClosed', 'bool', { ownership: 'server-owned' }),
      property('SalesInvoice', 'IsPosted', 'bool', { ownership: 'server-owned' }),
    ],
    navigations: [
      ...auditNavigations,
      { name: 'Customer', json: 'customer', foreignKey: 'CustomerId', target: 'acme.Customer', kind: 'reference', nullable: false, labelKey: 'Acme_SalesInvoice_CustomerId' },
    ],
    children: [
      { name: 'Lines', json: 'lines', entity: 'acme.SalesInvoiceLine', parentKey: 'InvoiceId', maxCount: 10000, labelKey: 'Acme_SalesInvoice_Lines' },
      { name: 'Attachments', json: 'attachments', entity: 'acme.SalesInvoiceAttachment', parentKey: 'InvoiceId', maxCount: 10000, labelKey: 'Acme_SalesInvoice_Attachments' },
    ],
  };

  // --- A child of the invoice: the recorded contact's shape, with its own members ---
  const child = (name: string, collection: string, members: Readonly<Record<string, unknown>>[], navigation: Readonly<Record<string, unknown>>): Record<string, unknown> => ({
    ...structuredClone(contact),
    name: `acme.${name}`,
    segment: `sales-invoice-${collection.toLowerCase()}`,
    labelKey: `Acme_${name}`,
    pluralLabelKey: `Acme_${name}_Plural`,
    owner: { entity: 'acme.SalesInvoice', navigation: 'Invoice', collection },
    actions: [],
    properties: [
      property(name, 'Id', 'integer', { unique: true, ownership: 'server-owned' }),
      property(name, 'InvoiceId', 'integer', { foreignKeyOf: 'Invoice' }),
      ...members,
    ],
    navigations: [{ name: 'Invoice', json: 'invoice', foreignKey: 'InvoiceId', target: 'acme.SalesInvoice', kind: 'owner', nullable: false, labelKey: `Acme_${name}_InvoiceId` }, navigation],
  });
  const line = child(
    'SalesInvoiceLine',
    'Lines',
    [
      property('SalesInvoiceLine', 'CenterId', 'integer', { foreignKeyOf: 'Center' }),
      property('SalesInvoiceLine', 'Description', 'string', { nullable: true, maxLength: 255 }),
      property('SalesInvoiceLine', 'Amount', 'decimal', { precision: 19, scale: 4 }),
    ],
    { name: 'Center', json: 'center', foreignKey: 'CenterId', target: 'gl.Center', kind: 'reference', nullable: false, labelKey: 'Acme_SalesInvoiceLine_CenterId' },
  );
  const attachment = child(
    'SalesInvoiceAttachment',
    'Attachments',
    [
      property('SalesInvoiceAttachment', 'FileId', 'integer', {
        nullable: true,
        unique: true,
        foreignKeyOf: 'File',
        blob: { kind: 'invoice-attachment', accept: ['application/pdf', 'image/png', 'text/plain'], maxSize: 104857600, image: null, thumbnail: true, readAccess: 'owner-read' },
      }),
    ],
    { name: 'File', json: 'file', foreignKey: 'FileId', target: 'core.Blob', kind: 'reference', nullable: true, labelKey: 'Acme_SalesInvoiceAttachment_FileId' },
  );
  entities.push(invoice, line, attachment);

  // --- The Core chunk's summaries of the three ---
  const summary = (name: string, segment: string, kind: string, operations: readonly string[], source: string): TmEntitySummary =>
    ({
      name: `acme.${name}`,
      segment,
      labelKey: `Acme_${name}`,
      pluralLabelKey: `Acme_${name}_Plural`,
      newLabelKey: 'Entity_New',
      operations,
      capabilities: [],
      displayName: { source, multilingual: false },
      kind,
    }) as unknown as TmEntitySummary;
  return {
    summaries: [
      ...summaries,
      summary('SalesInvoice', 'sales-invoices', 'stack', ['query', 'details', 'save', 'delete', 'import', 'export'], 'SerialNumber'),
      summary('SalesInvoiceLine', 'sales-invoice-lines', 'child', ['query', 'export'], 'Id'),
      summary('SalesInvoiceAttachment', 'sales-invoice-attachments', 'child', ['query', 'export'], 'Id'),
    ],
    chunk,
  };
}

/** Renders a layout in a details record's injector, as the page's frame does, with the aside it registers after it. */
@Component({
  selector: 'acme-test-invoice-host',
  imports: [NgComponentOutlet, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *ngComponentOutlet="layout(); injector: injector()" />
    <!-- The aside's heading and content, which the page's band renders in its aside column. -->
    @if (record().aside(); as aside) {
      <aside class="acme-test-aside">
        <h2>{{ aside.title() }}</h2>
        <ng-container [ngTemplateOutlet]="aside.template" />
      </aside>
    }
  `,
})
class AcmeTestInvoiceHost {
  /** The layout. */
  readonly layout = input.required<Type<unknown>>();

  /** The record's injector. */
  readonly injector = input.required<Injector>();

  /** The record, whose aside the host renders. */
  readonly record = input.required<ɵTmDetailsRecordState<unknown>>();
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

describe("Acme's sales invoice details layout", () => {
  let details: TmFakeDetails<TmJsonObject>;
  let host: HTMLElement;
  let loader: HarnessLoader;

  beforeEach(async () => {
    // --- A user who reads everything, unfiltered: the test app signs no one in, and a grid shows only the columns its user may read ---
    vi.spyOn(TmPermissions.prototype, 'can').mockReturnValue(signal(true));
    vi.spyOn(TmPermissions.prototype, 'filtered').mockReturnValue(signal(false));

    // --- The recorded model with Acme's invoice, and Acme's own feature ---
    const { summaries, chunk } = invoiceModel();
    TestBed.configureTestingModule({
      providers: [
        provideTellma({
          metadata: {
            core: () => Promise.resolve(tmTestMetadata({ entities: summaries })),
            entities: () => Promise.resolve(chunk),
            contracts: () => Promise.resolve({ fingerprints: {}, long: [], idempotent: [] }),
            strings: { en: () => Promise.resolve(LABELS) },
          },
          languages: [tmEnglish()],
          features: [acmeFeature],
        }),
        provideTellmaTesting(),
        provideTellmaStateTesting(),
        // Any URL routes, so the test app can stand on the invoice's page.
        provideRouter([{ path: '**', children: [] }]),
        provideLocationMocks(),
      ],
    });
    await TestBed.inject(ApplicationInitStatus).donePromise;
    await TestBed.inject(TmEntities).load();

    // --- On the invoice's page in tenant 17, as the page's frame is: links to other invoices build into the routed tenant ---
    await TestBed.inject(Router).navigateByUrl('/17/sales-invoices/9');

    // --- The invoice, with the customer's other invoices in its extra ---
    details = TestBed.runInInjectionContext(() =>
      tmFakeDetails<TmJsonObject>({
        entity: 'acme.SalesInvoice',
        record: { entity: INVOICE, related: RELATED, extras: { permissions: [], 'related-documents': RELATED_DOCUMENTS } },
      }),
    );
    const injector = Injector.create({ providers: details.providers, parent: TestBed.inject(Injector) });
    const fixture = TestBed.createComponent(AcmeTestInvoiceHost);
    fixture.componentRef.setInput('layout', SalesInvoiceDetails);
    fixture.componentRef.setInput('injector', injector);
    fixture.componentRef.setInput('record', injector.get(ɵTM_DETAILS_RECORD));
    host = fixture.nativeElement as HTMLElement;
    loader = TestbedHarnessEnvironment.loader(fixture);
    await settle();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is declared to load with the first invoice’s page, with Close on its toolbar in its lazy part', async () => {
    const invoice = acmeFeature.entities?.find((entity) => entity.name === 'acme.SalesInvoice');
    const load = invoice?.['details'] as (() => Promise<{ readonly default: unknown }>) | undefined;

    expect((await load!()).default).toBe(SalesInvoiceDetails);
    expect(acmeSalesInvoicesPart['actions']).toEqual([{ name: 'close', button: true, icon: 'circle-check' }]);
  });

  it('renders the header fields in view mode, then the tabs card and the collapsed audit card', async () => {
    const fields = await loader.getAllHarnesses(TmFieldHarness);
    const cards = await loader.getAllHarnesses(TmCardHarness);

    expect((await Promise.all(fields.map((field) => field.getPath()))).slice(0, 5)).toEqual(['SerialNumber', 'PostingDate', 'CustomerId', 'IsClosed', 'IsPosted']);
    expect(await Promise.all(fields.map((field) => field.getMode()))).toEqual(fields.map(() => 'view'));
    expect(await (await loader.getHarness(TmFieldHarness.with({ path: 'SerialNumber' }))).getValueText()).toBe('9');
    expect(cards).toHaveLength(3);
    expect(await cards[2]!.isExpanded()).toBe(false);
  });

  it('shows the lines with their total in the first tab, and the attached files in the second', async () => {
    const tabs = await loader.getHarness(TmTabGroupHarness);
    const labels = await Promise.all((await tabs.getTabs()).map((tab) => tab.getLabel()));

    expect(labels.map((label) => label.replace(/\d+$/, '').trim())).toEqual(['Lines', 'Attachments']);

    // The lines: the center, the description and the amount, with the amounts' total under them.
    await settleUntil(() => host.querySelector('tm-child-grid tm-grid [role="row"]') !== null, 'the lines grid renders');
    const lines = await loader.getHarness(TmChildGridHarness.with({ collection: 'Lines' }));
    const grid = await lines.getGrid();
    expect(await grid.getHeaderTexts()).toEqual(['Center', 'Description', 'Amount']);
    expect(await grid.getCellText(1, 1)).toBe('Travel');
    expect(Object.values(await lines.getTotals())).toEqual([expect.stringContaining('1,250.5')]);

    // The attachments: the file's name, once its tab is chosen.
    await tabs.selectTab((await (await tabs.getTabs())[1]!.getLabel()).trim());
    await settleUntil(() => host.querySelector('tm-child-files')?.textContent?.includes('signed-copy.pdf') ?? false, 'the attachments render');
  });

  it("lists the customer's other invoices in the aside, each a link to its page", async () => {
    await settleUntil(() => host.querySelector('.acme-related-documents__list') !== null, 'the related documents render');
    const aside = host.querySelector('.acme-test-aside')!;
    const links = [...aside.querySelectorAll<HTMLAnchorElement>('.acme-related-documents__item a')];

    expect(aside.querySelector('h2')?.textContent).toBe('Related documents');
    expect(links.map((link) => link.textContent?.trim())).toEqual(['17', '1']);
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/17/sales-invoices/17', '/17/sales-invoices/1']);
    expect(aside.querySelectorAll('.acme-related-documents__item > tm-value')).toHaveLength(2);
    expect(aside.querySelector('.acme-related-documents__item > tm-value')?.textContent?.trim()).not.toBe('');
  });

  it('says so when the customer has no other invoice', async () => {
    details.land({ entity: INVOICE, related: RELATED, extras: { permissions: [], 'related-documents': { columns: RELATED_DOCUMENTS['columns']!, rows: [] } } });
    await settleUntil(() => host.querySelector('.acme-related-documents__none') !== null, 'the empty list renders');

    expect(host.querySelector('.acme-related-documents__none')?.textContent?.trim()).toBe('This customer has no other invoices.');
    expect(host.querySelector('.acme-related-documents__list')).toBeNull();
  });
});
