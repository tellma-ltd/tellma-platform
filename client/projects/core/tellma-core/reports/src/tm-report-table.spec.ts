// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import type { TmReportResult } from '@tellma/core';
import { TmReportHostHarness, tmReportResultFixture } from '@tellma/core-testing';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { TmReportHost } from './tm-report-host';

// The list and summary renderers, over a held result so nothing runs: the
// headers, the cells by kind, and a summary's totals row.

/** A one-pixel PNG, base64. */
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

/** A host showing a held result. */
@Component({
  selector: 'tm-report-table-test',
  imports: [TmReportHost],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: ':host { display: flex; flex-direction: column; block-size: 600px; inline-size: 900px; }',
  template: `<tm-report-host [report]="{ id: 42 }" [declarations]="[]" [held]="result()" />`,
})
class TmReportTableTest {
  /** The result. */
  readonly result = input.required<TmReportResult>();
}

/**
 * Renders a held result in the rig.
 *
 * @param result - The result.
 * @param setup - Scripts the rig's server.
 * @returns The page's root element and the host's harness.
 */
async function render(result: TmReportResult, setup: (rig: TmEntityRig) => void = () => undefined): Promise<{ root: HTMLElement; harness: TmReportHostHarness }> {
  setup(await tmEntityRig({ access: { isSystem: true } }));
  const fixture = TestBed.createComponent(TmReportTableTest);
  fixture.componentRef.setInput('result', result);
  await tmSettle();
  return { root: fixture.nativeElement as HTMLElement, harness: await TestbedHarnessEnvironment.loader(fixture).getHarness(TmReportHostHarness) };
}

describe('the report table', () => {
  afterEach(() => TestBed.resetTestingModule());

  it("appends a summary's totals as an emphasized row, 'Total' in its first key column", async () => {
    const { root, harness } = await render(
      tmReportResultFixture('Summary', {
        root: 'acme.Customer',
        columns: [
          { path: 'Region', label: 'Region' },
          { role: 'Measure', type: 'Numeric', scale: 2, label: 'Amount' },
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
          { path: 'Region', label: 'Region' },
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
          { kind: 'Image', blobKind: 'image', label: 'Logo' },
          { path: 'Name', label: 'Name' },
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
});
