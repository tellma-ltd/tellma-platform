// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, Injector, input, type Type } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { TmEntitySummary, TmJsonObject } from '@tellma/core';
import { tmFakeDetails } from '@tellma/core-testing';
import { TM_NOW } from '@tellma/core-ui';

import { tmEntityRig } from '../../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../../src/routes/tm-app.testing.util';
import { TmEntityNameCell } from './tm-entity-name-cell';
import { TmExportDetails } from './tm-export-details';

// The export page's layout over a fake details record in a test app routed
// into tenant 17: Download first, over the exported file; the resource as
// the entity's plural label linked to its search page, or as stored for an
// entity the app does not know, and as the label alone for a child surface,
// which has no search page; the expiry as how long is left beside the
// date; the File field's own download link; and the request, collapsed,
// indented and cut to six lines until Show all. Then the Resource column's
// cell, which renders the same label.

/** 08:00 UTC on 9 Dec 2026: the exports expire a week after. */
const NOW = Date.parse('2026-12-09T08:00:00.000Z');

/** A request longer than the six lines the field shows before Show all. */
const REQUEST = JSON.stringify({ kind: 'Excel', select: ['Code', 'Name', 'CreditLimit'], filter: 'IsActive', orderBy: 'Code', take: 100 });

/** A child surface's summary: a segment, but only as a drill-through list. */
const LINES: TmEntitySummary = {
  name: 'acme.SalesInvoiceLine',
  segment: 'sales-invoice-lines',
  labelKey: 'Acme_SalesInvoiceLine',
  pluralLabelKey: 'Acme_SalesInvoiceLine_Plural',
  newLabelKey: 'Acme_SalesInvoiceLine_New',
  labelFallback: 'acme.SalesInvoiceLine',
  operations: ['query'],
  capabilities: [],
  displayName: { source: 'Name', multilingual: false },
  kind: 'child',
};

/** Renders a layout in a details record's injector, as the page's frame does. */
@Component({
  selector: 'tm-test-export-host',
  imports: [NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-container *ngComponentOutlet="layout(); injector: injector()" />`,
})
class TmTestExportHost {
  /** The layout. */
  readonly layout = input.required<Type<unknown>>();

  /** The record's injector. */
  readonly injector = input.required<Injector>();
}

/**
 * An export row.
 *
 * @param members - Its members over an export of customers, its file stored.
 * @returns The row.
 */
function anExport(members: Readonly<Record<string, unknown>> = {}): TmJsonObject {
  return {
    id: 3,
    jobId: 4,
    resource: 'acme.Customer',
    kind: 'Excel',
    requestJson: REQUEST,
    fileName: 'Customers.xlsx',
    fileId: 51,
    rowCount: 1200,
    expiresAt: '2026-12-15T08:00:00.000Z',
    createdAt: '2026-12-08T08:00:00.000Z',
    createdById: 42,
    ...members,
  } as TmJsonObject;
}

/**
 * Renders the layout over an export.
 *
 * @param row - The export.
 * @returns The fixture.
 */
async function render(row: TmJsonObject): Promise<ComponentFixture<TmTestExportHost>> {
  await tmEntityRig({
    providers: [{ provide: TM_NOW, useValue: () => NOW }],
    summaries: [LINES],
    labels: { en: { Acme_SalesInvoiceLine_Plural: 'Sales invoice lines' } },
  });
  const details = TestBed.runInInjectionContext(() =>
    tmFakeDetails<TmJsonObject>({
      entity: 'core.Export',
      record: {
        entity: row,
        related: {
          'core.Blob': [{ id: 51, kind: 'export-file', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', fileName: 'Customers.xlsx', size: 20_480 }],
          'core.User': [{ id: 42, name1: 'Farah', name2: null, name3: null }],
        },
        extras: {},
      },
    }),
  );
  const injector = Injector.create({ providers: details.providers, parent: TestBed.inject(Injector) });
  const fixture = TestBed.createComponent(TmTestExportHost);
  fixture.componentRef.setInput('layout', TmExportDetails);
  fixture.componentRef.setInput('injector', injector);
  await tmSettleUntil(() => element(fixture).querySelector('tm-transfer-resource a, tm-transfer-resource span') !== null, 'the layout renders');
  await tmSettle();
  return fixture;
}

/** The host's element. */
function element(fixture: ComponentFixture<unknown>): HTMLElement {
  return fixture.nativeElement as HTMLElement;
}

describe('tm-export-details', () => {
  it('leads with Download over the exported file, which the File field also downloads', async () => {
    const fixture = await render(anExport());

    const download = element(fixture).querySelector<HTMLAnchorElement>('[data-tm-export-download]')!;
    expect(download.textContent?.trim()).toBe('Download');
    expect(download.getAttribute('href')).toBe('/17/blobs/export-file/51?download=true');
    expect(download.hasAttribute('download')).toBe(true);
    const links = [...element(fixture).querySelectorAll<HTMLAnchorElement>('a[href="/17/blobs/export-file/51?download=true"]')];
    expect(links.length).toBe(2);
  });

  it('offers no Download once the export owns no file', async () => {
    const fixture = await render(anExport({ fileId: null }));

    expect(element(fixture).querySelector('[data-tm-export-download]')).toBeNull();
  });

  it("shows the resource as the entity's plural label, opening its search page", async () => {
    const fixture = await render(anExport());

    const link = element(fixture).querySelector<HTMLAnchorElement>('tm-transfer-resource a')!;
    expect(link.textContent?.trim()).toBe('Customers');
    expect(link.getAttribute('href')).toBe('/17/customers');
  });

  it('shows a resource the app does not know as stored, left to right', async () => {
    const fixture = await render(anExport({ resource: 'acme.Gone' }));

    expect(element(fixture).querySelector('tm-transfer-resource a')).toBeNull();
    const text = element(fixture).querySelector('tm-transfer-resource span[dir="ltr"]');
    expect(text?.textContent?.trim()).toBe('acme.Gone');
  });

  it("shows a child surface's resource as its plural label with no link, since no route opens it alone", async () => {
    const fixture = await render(anExport({ resource: 'acme.SalesInvoiceLine' }));

    expect(element(fixture).querySelector('tm-transfer-resource a')).toBeNull();
    const text = element(fixture).querySelector('tm-transfer-resource span');
    expect(text?.textContent?.trim()).toBe('Sales invoice lines');
    expect(text?.hasAttribute('dir')).toBe(false);
  });

  it('says how long the export has left beside its date', async () => {
    const fixture = await render(anExport());

    expect(element(fixture).querySelector('tm-transfer-expiry tm-relative-time')?.textContent?.trim()).toBe('in 6 days');
    expect(element(fixture).querySelector('.tm-transfer-expiry__date')?.textContent?.trim()).not.toBe('');
  });

  it('keeps the request in a collapsed card, indented, left to right and cut to six lines until Show all', async () => {
    const fixture = await render(anExport());
    const card = element(fixture).querySelector<HTMLElement>('tm-details-card[id="request"]')!;
    // Collapsed, its body rendered and hidden.
    expect(card.querySelector('[aria-expanded]')?.getAttribute('aria-expanded')).toBe('false');

    const pre = card.querySelector<HTMLElement>('pre')!;
    expect(pre.getAttribute('dir')).toBe('ltr');
    expect(pre.textContent).toBe(JSON.stringify(JSON.parse(REQUEST), null, 2));
    expect(pre.classList.contains('tm-json-field__text--collapsed')).toBe(true);
    const toggle = card.querySelector<HTMLButtonElement>('.tm-json-field__toggle')!;
    expect(toggle.textContent?.trim()).toBe('Show all');

    toggle.click();
    await tmSettle();
    expect(pre.classList.contains('tm-json-field__text--collapsed')).toBe(false);
    expect(toggle.textContent?.trim()).toBe('Show less');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });
});

/** Renders the Resource cell over a value. */
@Component({
  selector: 'tm-test-name-cell-host',
  imports: [TmEntityNameCell],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<tm-entity-name-cell [value]="value()" [row]="$any(null)" />`,
})
class TmTestNameCellHost {
  /** The cell's value. */
  readonly value = input<unknown>(null);
}

describe('tm-entity-name-cell', () => {
  /**
   * Renders the cell over a value.
   *
   * @param value - The stored entity name.
   * @returns The cell's text.
   */
  async function cell(value: unknown): Promise<string | undefined> {
    const fixture = TestBed.createComponent(TmTestNameCellHost);
    fixture.componentRef.setInput('value', value);
    await tmSettle();
    return element(fixture).querySelector('tm-entity-name-cell')?.textContent?.trim();
  }

  it("shows a known entity's plural label, an unknown one's name as stored, and nothing for none", async () => {
    await tmEntityRig();

    expect(await cell('acme.Customer')).toBe('Customers');
    expect(await cell('acme.Gone')).toBe('acme.Gone');
    expect(await cell(null)).toBe('');
  });
});
