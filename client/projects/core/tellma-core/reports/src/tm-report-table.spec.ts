// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TmApiError, TmUrls, type TmReportColumnRole, type TmReportRef, type TmReportResult, type TmReportRowIdentity } from '@tellma/core';
import { TmReportHostHarness, tmReportResultFixture } from '@tellma/core-testing';
import { tmIsApplePlatform } from '@tellma/core-ui/keys';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { TmReportHost } from './tm-report-host';

// The list and summary renderers, over a held result so nothing runs: the
// headers, the cells by kind with navigations linked by permission, a
// summary's totals row, and a list row opening its record by the table's
// identity, preloaded on hover and focus.

/** A one-pixel PNG, base64. */
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

/** The platform's Mod key, for a click that opens a new tab. */
const MOD: PointerEventInit = tmIsApplePlatform() ? { metaKey: true } : { ctrlKey: true };

/** A host showing a held result. */
@Component({
  selector: 'tm-report-table-test',
  imports: [TmReportHost],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: ':host { display: flex; flex-direction: column; block-size: 600px; inline-size: 900px; }',
  template: `<tm-report-host [report]="report()" [declarations]="[]" [held]="result()" />`,
})
class TmReportTableTest {
  /** The result. */
  readonly result = input.required<TmReportResult>();

  /** The report. */
  readonly report = input<TmReportRef>({ id: 42 });
}

/** A rendered result. */
interface TmRendered {
  /** The page's root element. */
  readonly root: HTMLElement;
  /** The host's harness. */
  readonly harness: TmReportHostHarness;
  /** The rig. */
  readonly rig: TmEntityRig;
}

/**
 * Renders a held result in the rig.
 *
 * @param result - The result.
 * @param setup - Scripts the rig's server.
 * @param options - The rig's options; a user who reads everything when absent.
 * @param report - The report; stored report 42 when absent.
 * @returns The page's root element, the host's harness and the rig.
 */
async function render(
  result: TmReportResult,
  setup: (rig: TmEntityRig) => void = () => undefined,
  options: TmEntityRigOptions = { access: { isSystem: true } },
  report?: TmReportRef,
): Promise<TmRendered> {
  const rig = await tmEntityRig(options);
  setup(rig);
  const fixture = TestBed.createComponent(TmReportTableTest);
  fixture.componentRef.setInput('result', result);
  if (report !== undefined) {
    fixture.componentRef.setInput('report', report);
  }
  await tmSettle();
  return { root: fixture.nativeElement as HTMLElement, harness: await TestbedHarnessEnvironment.loader(fixture).getHarness(TmReportHostHarness), rig };
}

/**
 * A grid cell by its row and column.
 *
 * @param root - The page's root element.
 * @param row - The row's position.
 * @param column - The column's position.
 * @returns The cell.
 */
function cellAt(root: HTMLElement, row: number, column: number): HTMLElement {
  return root.querySelector<HTMLElement>(`[data-tm-cell][data-row="${row}"][data-col="${column}"]`)!;
}

/**
 * Dispatches a pointer event on an element.
 *
 * @param target - The element.
 * @param type - The event's type.
 * @param init - More of the event's members.
 */
function pointer(target: Element, type: string, init: PointerEventInit = {}): void {
  const rect = target.getBoundingClientRect();
  target.dispatchEvent(
    new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, isPrimary: true, pointerType: 'mouse', clientX: rect.left + 8, clientY: rect.top + 8, ...init }),
  );
}

/**
 * Presses and releases the mouse on a row's first cell, which activates the row.
 *
 * @param root - The page's root element.
 * @param row - The row's position.
 * @param init - More of the events' members, such as Mod.
 */
async function activate(root: HTMLElement, row: number, init: PointerEventInit = {}): Promise<void> {
  pointer(cellAt(root, row, 0), 'pointerdown', init);
  pointer(cellAt(root, row, 0), 'pointerup', init);
  await tmSettle();
}

/**
 * A list over a customer's contacts and their phones, three id columns and a name.
 *
 * @param identity - How a row opens its record.
 * @returns The result.
 */
function contacts(identity: TmReportRowIdentity): TmReportResult {
  return tmReportResultFixture('List', {
    root: 'acme.Customer',
    columns: [
      { path: 'Id', label1: 'Id', type: 'Numeric' },
      { path: 'Customer.Id', label1: 'Customer', type: 'Numeric' },
      { path: 'Contact.Id', label1: 'Contact', type: 'Numeric' },
      { path: 'Name', label1: 'Name' },
    ],
    rows: [
      [3, 7, 11, 'Phone'],
      [5, 7, 12, 'Fax'],
      [null, 7, 11, 'Nothing'],
    ],
    identity,
  });
}

describe('the report table', () => {
  afterEach(() => TestBed.resetTestingModule());

  it("appends a summary's totals as an emphasized row, 'Total' in its first key column", async () => {
    const { root, harness } = await render(
      tmReportResultFixture('Summary', {
        root: 'acme.Customer',
        columns: [
          { path: 'Region', label1: 'Region' },
          { role: 'Measure', type: 'Numeric', scale: 2, label1: 'Amount' },
        ],
        rows: [
          ['East', '1200.50'],
          ['West', '80.00'],
        ],
        totals: [null, '1280.50'],
      }),
    );
    expect(await harness.getHeaders()).toEqual(['Region', 'Amount']);
    expect(await harness.getRows()).toEqual([
      ['East', '1,200.50'],
      ['West', '80.00'],
      ['Total', '1,280.50'],
    ]);
    expect(root.querySelectorAll('.tm-grid__row--emphasis').length).toBe(1);
    // Numbers are isolated left to right and sit at the right.
    expect(root.querySelector('.tm-report-cell--number bdi')?.getAttribute('dir')).toBe('ltr');
    expect(await harness.getFooter()).toEqual(expect.objectContaining({ totalsOmitted: null }));
  });

  it('heads a column named only by its expression with its text, marked as a formula', async () => {
    const { root, harness } = await render(
      tmReportResultFixture('Summary', {
        columns: [
          { path: 'Region', label1: 'Region' },
          { role: 'Measure', kind: 'Expression', type: 'Numeric', expression: 'sum(Amount) / sum(Qty)' },
        ],
        rows: [['East', '3']],
      }),
    );
    expect(await harness.getHeaders()).toEqual(['Region', 'ƒsum(Amount) / sum(Qty)']);
    expect(root.querySelector('.tm-report-table__expression bdi')?.getAttribute('dir')).toBe('ltr');
  });

  it("renders an image cell as its thumbnail when listed, named by its column's header, and an empty cell as nothing", async () => {
    const { root } = await render(
      tmReportResultFixture('List', {
        root: 'acme.Customer',
        columns: [
          { kind: 'Image', blobKind: 'image', label1: 'Logo' },
          { path: 'Name', label1: 'Name' },
        ],
        rows: [
          [51, 'thumb', 'Acme'],
          [52, null, 'Beta'],
          [null, null, 'Zeta'],
        ],
      }),
      (rig) => {
        const png = Uint8Array.from(atob(PNG), (char) => char.charCodeAt(0));
        for (const url of ['/17/blobs/image/51?variant=thumb', '/17/blobs/image/52']) {
          rig.api.respond(url, { status: 200, blob: new Blob([png], { type: 'image/png' }), etag: null });
        }
      },
    );
    expect(root.querySelectorAll('tm-report-cell tm-image').length).toBe(2);
    await tmSettleUntil(() => root.querySelectorAll('tm-report-cell img[alt="Logo"]').length === 2, 'both thumbnails load, named by the header');
  });

  it('asks for the primary rendition of an image whose blob lists no thumbnail, and shows a failed load as such', async () => {
    const { root, rig } = await render(
      tmReportResultFixture('List', {
        columns: [
          { kind: 'Image', blobKind: 'image', label1: 'Logo' },
          { path: 'Name', label1: 'Name' },
        ],
        rows: [
          [61, 'small', 'Beta'],
          [62, null, 'Gamma'],
        ],
      }),
      (rig) => {
        const png = Uint8Array.from(atob(PNG), (char) => char.charCodeAt(0));
        rig.api.respond('/17/blobs/image/61', { status: 200, blob: new Blob([png], { type: 'image/png' }), etag: null });
        rig.api.respond('/17/blobs/image/62', () => Promise.reject(new TmApiError({ kind: 'not-found', status: 404 })));
      },
    );
    await tmSettleUntil(() => root.querySelector('tm-report-cell img[alt="Logo"]') !== null, 'the primary rendition loads');
    await tmSettleUntil(() => root.querySelector('tm-report-cell .tm-image__glyph--error') !== null, 'the failed load shows its glyph');
    const routes = rig.api.calls().map((call) => call.route);
    expect(routes).toContain('/17/blobs/image/61');
    expect(routes.some((route) => route.includes('variant='))).toBe(false);
  });

  it("renders a coded report's image the same way, and a file cell as its name", async () => {
    const { root, harness } = await render(
      tmReportResultFixture('List', {
        columns: [
          { kind: 'Image', blobKind: 'image', label1: 'Logo' },
          { kind: 'File', label1: 'Attachment' },
        ],
        rows: [[63, 'thumb', 9, 'invoice.pdf']],
      }),
      (rig) => {
        const png = Uint8Array.from(atob(PNG), (char) => char.charCodeAt(0));
        rig.api.respond('/17/blobs/image/63?variant=thumb', { status: 200, blob: new Blob([png], { type: 'image/png' }), etag: null });
      },
      { access: { isSystem: true } },
      { key: 'acme-credit-exposure' },
    );
    await tmSettleUntil(() => root.querySelector('tm-report-cell img[alt="Logo"]') !== null, "the coded report's thumbnail loads");
    expect((await harness.getRows())[0]?.[1]).toBe('invoice.pdf');
  });

  describe('navigation cells', () => {
    /**
     * A result with a customer navigation.
     *
     * @param kind - A list's own column, or a summary's key.
     * @param role - The column's role, whatever the kind; the fixture's default when absent.
     * @returns The result.
     */
    function customers(kind: 'List' | 'Summary', role?: TmReportColumnRole): TmReportResult {
      return tmReportResultFixture(kind, {
        root: 'acme.Customer',
        columns: [{ kind: 'Navigation', entity: 'acme.Customer', path: 'Customer', label1: 'Customer', ...(role !== undefined && { role }) }],
        rows: [[1, 'Acme']],
      });
    }

    it("link a list's own column to its target when the viewer may open it", async () => {
      const { root } = await render(customers('List'));
      await tmSettleUntil(() => root.querySelector('tm-report-cell a.tm-report-cell__link') !== null, 'the cell links');
      expect(root.querySelector('tm-report-cell a')?.getAttribute('href')).toBe(TestBed.inject(TmUrls).details('acme.Customer', 1));
      expect(root.querySelector('tm-report-cell')?.textContent).toContain('Acme');
    });

    it('never link without the permission, nor as a summary\'s key, whichever role the key comes with', async () => {
      const denied = await render(customers('List'), undefined, {});
      expect(denied.root.querySelector('tm-report-cell a')).toBeNull();
      expect(denied.root.querySelector('tm-report-cell')?.textContent).toContain('Acme');
      TestBed.resetTestingModule();

      for (const role of ['Column', 'Dimension'] as const) {
        const key = await render(customers('Summary', role));
        expect(key.root.querySelector('tm-report-cell')?.textContent).toContain('Acme');
        expect(key.root.querySelector('tm-report-cell a')).toBeNull();
        TestBed.resetTestingModule();
      }
    });

    it("link a list's column whichever role it comes with, as a coded report's spec may set", async () => {
      const { root } = await render(customers('List', 'Dimension'));
      await tmSettleUntil(() => root.querySelector('tm-report-cell a.tm-report-cell__link') !== null, 'the cell links');
      expect(root.querySelector('tm-report-cell a')?.getAttribute('href')).toBe(TestBed.inject(TmUrls).details('acme.Customer', 1));
    });
  });

  describe('a list row', () => {
    it("opens a top-level root's record, in a new tab with Mod, and records it", async () => {
      const { root, rig } = await render(contacts({ idOrdinal: 0, entity: 'acme.Customer' }));
      const router = TestBed.inject(Router);
      const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
      const open = vi.spyOn(TestBed.inject(DOCUMENT).defaultView!, 'open').mockReturnValue(null);
      const urls = TestBed.inject(TmUrls);

      // Each press on a row of its own: a second press on one row is the grid's, not the table's.
      await activate(root, 0, MOD);
      await activate(root, 1);
      expect({ navigated: navigate.mock.calls, opened: open.mock.calls }).toEqual({
        navigated: [[urls.details('acme.Customer', 5)]],
        opened: [[urls.details('acme.Customer', 3), '_blank', 'noopener']],
      });
      expect(rig.telemetry.recent().filter((item) => item.name === 'tm.report.open-record').map((item) => item.props)).toEqual([{ child: false }, { child: false }]);

      // A row whose id is null opens nothing.
      await activate(root, 2);
      expect(navigate).toHaveBeenCalledTimes(1);
    });

    it("opens a child root's owner page on the child row, and a grandchild's on its parent child", async () => {
      const child = await render(contacts({ idOrdinal: 0, entity: 'acme.CustomerContact', ownerEntity: 'acme.Customer', ownerIdOrdinal: 1, collection: 'Contacts' }));
      let navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      await activate(child.root, 0);
      expect(navigate).toHaveBeenCalledWith(TestBed.inject(TmUrls).details('acme.Customer', 7, { collection: 'Contacts', id: 3 }));
      expect(child.rig.telemetry.recent().find((item) => item.name === 'tm.report.open-record')?.props).toEqual({ child: true });
      TestBed.resetTestingModule();

      const grandchild = await render(
        contacts({ idOrdinal: 0, entity: 'acme.ContactPhone', ownerEntity: 'acme.Customer', ownerIdOrdinal: 1, collection: 'Contacts', childIdOrdinal: 2 }),
      );
      navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      await activate(grandchild.root, 0);
      expect(navigate).toHaveBeenCalledWith(TestBed.inject(TmUrls).details('acme.Customer', 7, { collection: 'Contacts', id: 11 }));
    });

    it('preloads the record of a row under the pointer, once per row, and of the focused row', async () => {
      const { root } = await render(contacts({ idOrdinal: 0, entity: 'acme.Customer' }));
      const preload = vi.spyOn(TestBed.inject(TmUrls), 'preload').mockReturnValue(undefined);
      const url = TestBed.inject(TmUrls).details('acme.Customer', 3);

      pointer(cellAt(root, 0, 1), 'pointerover');
      pointer(cellAt(root, 0, 2), 'pointerover');
      expect(preload.mock.calls).toEqual([[url]]);

      preload.mockClear();
      pointer(cellAt(root, 0, 0), 'pointerdown');
      await tmSettle();
      expect(preload).toHaveBeenCalledWith(url);
    });

    it("never opens a summary's totals row", async () => {
      const { root } = await render(
        tmReportResultFixture('Summary', {
          columns: [{ path: 'Region', label1: 'Region' }, { role: 'Measure', type: 'Numeric', label1: 'Amount' }],
          rows: [['East', '1']],
          totals: [null, '1'],
          identity: { idOrdinal: 0, entity: 'acme.Customer' },
        }),
      );
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      await activate(root, 1);
      expect(navigate).not.toHaveBeenCalled();
    });
  });
});
