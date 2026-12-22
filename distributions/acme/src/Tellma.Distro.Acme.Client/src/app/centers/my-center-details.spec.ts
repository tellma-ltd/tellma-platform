// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgComponentOutlet } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import type { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { ApplicationInitStatus, ChangeDetectionStrategy, Component, Injector, input, signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import {
  provideTellma,
  TmEntities,
  type TmEntitiesChunk,
  tmEnglish,
  type TmJsonObject,
  type TmNavigationMetadata,
  TmPermissions,
  type TmPropertyMetadata,
} from '@tellma/core';
import {
  provideTellmaStateTesting,
  provideTellmaTesting,
  type TmFakeDetails,
  TmFieldHarness,
  tmFakeDetails,
  tmTestEntities,
  tmTestMetadata,
} from '@tellma/core-testing';
import { TmCardHarness } from '@tellma/core-ui-testing';
import { tmGlFeature } from '@tellma/module-gl';
import { tmGlRecording } from '@tellma/module-gl/testing';

import { acmeFeature } from '../acme.feature';
import MyCenterDetails from './my-center-details';

// Acme's centers override over the GL module's declaration, and its layout
// over a fake details context and the GL module's recorded center, which
// gains Acme's manager as Acme's own center extension adds it: the
// declaration's columns and layout as the app merges them, then the module's
// stock fields with the manager beside them and the collapsed audit card.

/** A center as `centers/get` returns it, with its manager. */
const CENTER: TmJsonObject = {
  id: 10,
  code: 'CC-10',
  name1: 'Jeddah',
  centerType: 'Sale',
  parentId: 1,
  managerId: 42,
  isActive: true,
  createdAt: '2026-11-01T08:00:00.0000000+00:00',
  createdById: 42,
  modifiedAt: '2026-11-02T08:00:00.0000000+00:00',
  modifiedById: 42,
};

/** Renders a layout in a details record's injector, as the page's frame does. */
@Component({
  selector: 'acme-test-center-host',
  imports: [NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-container *ngComponentOutlet="layout(); injector: injector()" />`,
})
class AcmeTestCenterHost {
  /** The layout. */
  readonly layout = input.required<Type<unknown>>();

  /** The record's injector. */
  readonly injector = input.required<Injector>();
}

/**
 * The recorded model with the GL module's center, which gains the manager
 * Acme's center extension adds: its key and its reference to the user.
 *
 * @param chunk - The recorded Entities chunk, the module's center among its entities.
 * @returns The chunk, with the center replaced by one that has the manager.
 */
function withAcmeManager(chunk: TmEntitiesChunk): TmEntitiesChunk {
  const labelKey = 'Gl_Center_ManagerId';
  const managerId: TmPropertyMetadata = {
    name: 'ManagerId',
    json: 'managerId',
    type: 'integer',
    queryable: true,
    nullable: true,
    labelKey,
    excel: true,
    ownership: 'editable',
    foreignKeyOf: 'Manager',
  };
  const manager: TmNavigationMetadata = { name: 'Manager', json: 'manager', foreignKey: 'ManagerId', target: 'core.User', kind: 'reference', nullable: true, labelKey };
  return {
    ...chunk,
    entities: chunk.entities.map((entity) =>
      entity.name === 'gl.Center' ? { ...entity, properties: [...entity.properties, managerId], navigations: [...entity.navigations, manager] } : entity,
    ),
  };
}

/** Lets the app's timers, microtasks and renders run. */
async function settle(): Promise<void> {
  for (let pass = 0; pass < 5; pass++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await TestBed.inject(ApplicationInitStatus).donePromise;
  }
}

describe("Acme's centers override", () => {
  let host: HTMLElement;
  let loader: HarnessLoader;

  beforeEach(async () => {
    // --- A user who reads everything, unfiltered ---
    vi.spyOn(TmPermissions.prototype, 'can').mockReturnValue(signal(true));
    vi.spyOn(TmPermissions.prototype, 'filtered').mockReturnValue(signal(false));

    // --- The recorded model with the GL module's center and Acme's manager, the GL feature before Acme's, as the app composes them ---
    const { summaries, chunk: recorded } = tmTestEntities({ recordings: [tmGlRecording()] });
    const chunk = withAcmeManager(recorded);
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
          features: [tmGlFeature(), acmeFeature],
        }),
        provideTellmaTesting(),
        provideTellmaStateTesting(),
        provideRouter([{ path: '**', children: [] }]),
        provideLocationMocks(),
      ],
    });
    await TestBed.inject(ApplicationInitStatus).donePromise;
    await TestBed.inject(TmEntities).load();
    await TestBed.inject(Router).navigateByUrl('/17/centers/10');

    // --- The center, its parent and its manager among the related rows ---
    const details: TmFakeDetails<TmJsonObject> = TestBed.runInInjectionContext(() =>
      tmFakeDetails<TmJsonObject>({
        entity: 'gl.Center',
        record: {
          entity: CENTER,
          related: { 'gl.Center': [{ id: 1, code: 'CC-1', name1: 'West' }], 'core.User': [{ id: 42, name1: 'Farah Haddad' }] },
          extras: { permissions: [] },
        },
      }),
    );
    const fixture = TestBed.createComponent(AcmeTestCenterHost);
    fixture.componentRef.setInput('layout', MyCenterDetails);
    fixture.componentRef.setInput('injector', Injector.create({ providers: details.providers, parent: TestBed.inject(Injector) }));
    host = fixture.nativeElement as HTMLElement;
    loader = TestbedHarnessEnvironment.loader(fixture);
    await settle();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("patches the GL module's centers with the manager column and Acme's layout, keeping the module's other members", async () => {
    const centers = TestBed.inject(TmEntities).declaration('gl.Center');

    expect(centers?.['columns']).toEqual(['Name', 'Code', 'CenterType', 'Manager', 'IsActive']);
    expect(centers?.['orderBy']).toBe('Code');
    const loaded = (await (centers?.['details'] as () => Promise<{ readonly default: unknown }>)()).default;
    expect(loaded).toBe(MyCenterDetails);
  });

  it("shows the module's stock fields with the manager beside them, then the collapsed audit card", async () => {
    const fields = await loader.getAllHarnesses(TmFieldHarness);
    const cards = await loader.getAllHarnesses(TmCardHarness);

    expect((await Promise.all(fields.map((field) => field.getPath()))).slice(0, 5)).toEqual(['Name', 'Code', 'CenterType', 'ParentId', 'ManagerId']);
    // The user's chip draws the initials before the name.
    expect(await (await loader.getHarness(TmFieldHarness.with({ path: 'ManagerId' }))).getValueText()).toContain('Farah Haddad');
    expect(host.querySelector('tm-gl-center-fields')).not.toBeNull();
    expect(cards).toHaveLength(2);
    expect(await cards[1]!.isExpanded()).toBe(false);
  });
});
