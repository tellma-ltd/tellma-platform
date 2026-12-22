// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import type { TmJson, TmJsonObject, TmQueryRowSet } from '@tellma/core';
import { type TmFakeApiCall, TmDetailsPageHarness, TmFieldHarness, TmSearchPageHarness } from '@tellma/core-testing';
import { TmConfirmHarness } from '@tellma/core-ui-testing';

import { tmGlSettleUntil, tmGlTestApp, type TmGlTestApp } from './tm-gl.testing.util';

// The Centers pages the GL feature declares, routed in the test app over
// the fake API: the search page opens as a tree of the roots, and a
// center's page shows the pack's layout, whose Actions menu offers Delete
// with descendants beside Delete.

/** One center as the fake server holds it, by select term. */
type TmCenterRow = Readonly<Record<string, TmJson>>;

/**
 * A center.
 *
 * @param id - Its id.
 * @param parent - Its parent's id; `null` for a root.
 * @param name - Its name.
 * @param subtree - How many centers its subtree counts, itself included.
 * @returns The row.
 */
function center(id: number, parent: number | null, name: string, subtree = 1): TmCenterRow {
  return {
    Id: id,
    ParentId: parent,
    Code: `CC-${id}`,
    Name1: name,
    CenterType: subtree > 1 ? 'Abstract' : 'Service',
    SubtreeCount: subtree,
    ActiveSubtreeCount: subtree,
    IsActive: true,
  };
}

// The centers: West (1) with Jeddah (10) and Riyadh (11), and East (2) with Dammam (20).
const CENTERS: readonly TmCenterRow[] = [
  center(1, null, 'West', 3),
  center(2, null, 'East', 2),
  center(10, 1, 'Jeddah'),
  center(11, 1, 'Riyadh'),
  center(20, 2, 'Dammam'),
];

/**
 * The answer of a read by parent: the roots when the body asks for them,
 * then the children of the parents it names.
 *
 * @param call - The call.
 * @returns The answer.
 */
function byParents(call: TmFakeApiCall): TmJsonObject {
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

/**
 * The calls the fake API received on a route.
 *
 * @param app - The test app.
 * @param route - The route.
 * @returns Their bodies, oldest first.
 */
function bodies(app: TmGlTestApp, route: string): unknown[] {
  return app.api
    .calls()
    .filter((call) => call.route === route)
    .map((call) => call.body);
}

describe("the GL feature's Centers pages", () => {
  let app: TmGlTestApp;

  beforeEach(async () => {
    app = await tmGlTestApp();
    app.api.respond('centers/get-by-parent-ids', byParents);
  });

  it('opens the search page as a tree of the roots, in one read by parent', async () => {
    await app.router.navigateByUrl('/17/centers');
    await tmGlSettleUntil(
      () => document.querySelector('tm-search-host tm-tree-grid [aria-rowcount="3"]') !== null,
      'the tree shows the two roots',
    );
    const page = await TestbedHarnessEnvironment.loader(app.router.fixture).getHarness(TmSearchPageHarness);

    expect(await page.getTitle()).toBe('Centers');
    expect(await page.getTreeGrid()).not.toBeNull();
    expect(await page.getList()).toBe('Tree');
    expect(bodies(app, 'centers/get-by-parent-ids')).toEqual([expect.objectContaining({ parentIds: [], includeRoots: true })]);
  });

  it("shows a center in the pack's layout, and deletes it with its descendants once asked", async () => {
    app.api.respond('centers/get', (call: TmFakeApiCall) => ({
      entities: [
        {
          id: (call.body as { readonly id: number }).id,
          code: 'CC-1',
          name1: 'West',
          centerType: 'Abstract',
          parentId: null,
          isActive: true,
          createdAt: '2026-11-01T08:00:00.0000000+00:00',
          createdById: 42,
          modifiedAt: '2026-11-02T08:00:00.0000000+00:00',
          modifiedById: 42,
        },
      ],
      related: {},
      extras: { permissions: [] },
    }));
    app.api.respond('centers/delete-with-descendants', null);
    await app.router.navigateByUrl('/17/centers/1');
    await tmGlSettleUntil(() => document.querySelector('tm-gl-center-details tm-field') !== null, "the pack's layout renders");
    await tmGlSettleUntil(() => document.querySelector('tm-details-actions') !== null, "the record's actions load");
    const loader = TestbedHarnessEnvironment.loader(app.router.fixture);
    const fields = await loader.getAllHarnesses(TmFieldHarness);

    expect(await Promise.all(fields.map((field) => field.getPath()))).toEqual(expect.arrayContaining(['Name', 'Code', 'CenterType', 'ParentId']));

    // --- The Actions menu ends with both deletes; the descendants' one asks first ---
    const page = await loader.getHarness(TmDetailsPageHarness);
    const menu = await page.openActions();
    const groups = await menu.getGroups();
    expect(await groups.at(-1)!.getItemLabels()).toEqual(['Delete', 'Delete with descendants']);
    await menu.clickItem('Delete with descendants');
    await tmGlSettleUntil(() => document.querySelector('tm-modal-shell tm-confirm-content') !== null, 'the question opens');
    const confirm = await TestbedHarnessEnvironment.documentRootLoader(app.router.fixture).getHarness(TmConfirmHarness);
    await confirm.choose('Delete with descendants');
    await tmGlSettleUntil(() => TestBed.inject(Router).url === '/17/centers', 'the list replaces the page');

    expect(bodies(app, 'centers/delete-with-descendants')).toEqual([{ ids: [1] }]);
    expect(bodies(app, 'centers/delete')).toEqual([]);
  });
});
