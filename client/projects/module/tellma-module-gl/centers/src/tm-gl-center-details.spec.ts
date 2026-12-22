// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgComponentOutlet } from '@angular/common';
import type { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { ChangeDetectionStrategy, Component, Injector, input, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { TmJsonObject } from '@tellma/core';
import { TmEntityFieldHarness, type TmFakeDetails, TmFieldHarness, tmFakeDetails } from '@tellma/core-testing';
import { TmCardHarness } from '@tellma/core-ui-testing';

import { tmGlSettle, tmGlSettleUntil, tmGlTestApp, type TmGlTestApp } from '../../src/tm-gl.testing.util';
import { TmGlCenterDetails } from './tm-gl-center-details';

// The Centers page's layout over a fake details context in the GL test
// app: the stock fields in view mode, the code's hint and the collapsed
// audit card, then, in edit mode, the parent's picker, which reads
// grouping centers only.

/** A center as `centers/get` returns it. */
const CENTER: TmJsonObject = {
  id: 10,
  code: 'CC-10',
  name1: 'Jeddah',
  centerType: 'Service',
  parentId: 1,
  isActive: true,
  createdAt: '2026-11-01T08:00:00.0000000+00:00',
  createdById: 42,
  modifiedAt: '2026-11-02T08:00:00.0000000+00:00',
  modifiedById: 42,
};

/** Renders a layout in a details record's injector, as the page's frame does. */
@Component({
  selector: 'tm-gl-test-layout-host',
  imports: [NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-container *ngComponentOutlet="layout(); injector: injector()" />`,
})
class TmGlTestLayoutHost {
  /** The layout. */
  readonly layout = input.required<Type<unknown>>();

  /** The record's injector. */
  readonly injector = input.required<Injector>();
}

describe('TmGlCenterDetails', () => {
  let app: TmGlTestApp;
  let details: TmFakeDetails<TmJsonObject>;
  let host: HTMLElement;
  let loader: HarnessLoader;

  beforeEach(async () => {
    app = await tmGlTestApp();
    details = TestBed.runInInjectionContext(() =>
      tmFakeDetails<TmJsonObject>({
        entity: 'gl.Center',
        record: { entity: CENTER, related: { 'gl.Center': [{ id: 1, code: 'CC-1', name1: 'West' }] }, extras: { permissions: [] } },
      }),
    );
    const fixture = TestBed.createComponent(TmGlTestLayoutHost);
    fixture.componentRef.setInput('layout', TmGlCenterDetails);
    fixture.componentRef.setInput('injector', Injector.create({ providers: details.providers, parent: TestBed.inject(Injector) }));
    host = fixture.nativeElement as HTMLElement;
    loader = TestbedHarnessEnvironment.loader(fixture);
    await tmGlSettle();
  });

  it('shows the stock fields in view mode, the code with its hint, then the collapsed audit card', async () => {
    const fields = await loader.getAllHarnesses(TmFieldHarness);
    const cards = await loader.getAllHarnesses(TmCardHarness);

    expect((await Promise.all(fields.map((field) => field.getPath()))).slice(0, 4)).toEqual(['Name', 'Code', 'CenterType', 'ParentId']);
    expect(await Promise.all(fields.map((field) => field.getMode()))).toEqual(fields.map(() => 'view'));
    expect(await (await loader.getHarness(TmFieldHarness.with({ path: 'Name' }))).getValueText()).toBe('Jeddah');
    expect(await (await loader.getHarness(TmFieldHarness.with({ path: 'Code' }))).getHint()).toBe('Used by import, export and the API. Must be unique.');
    expect(cards).toHaveLength(2);
    expect(await cards[1]!.isExpanded()).toBe(false);
  });

  it("reads the parent's options from grouping centers only", async () => {
    app.api.respond('centers/query', { rows: { columns: [], rows: [] } });
    details.edit();
    await tmGlSettleUntil(() => host.querySelector('[data-tm-field="ParentId"] tm-entity-field') !== null, "the parent's picker loads");
    const parent = await loader.getHarness(TmEntityFieldHarness);
    await parent.search('W');
    // The picker's search, not the display-name read of the stored parent.
    const searches = (): { readonly filters?: readonly string[]; readonly search?: string }[] =>
      app.api
        .calls()
        .filter((call) => call.route === 'centers/query')
        .map((call) => call.body as { readonly filters?: readonly string[]; readonly search?: string })
        .filter((body) => body.search !== undefined);
    await tmGlSettleUntil(() => searches().length > 0, "the picker's search");

    const read = searches()[0]!;
    expect(read.filters).toContain("CenterType in ('Abstract', 'BusinessUnit')");
  });
});
