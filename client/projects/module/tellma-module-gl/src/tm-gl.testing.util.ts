// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { provideLocationMocks } from '@angular/common/testing';
import { ApplicationInitStatus, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RouterTestingHarness } from '@angular/router/testing';
import {
  provideTellma,
  TmClientStore,
  TmEntities,
  tmEnglish,
  type TmLaunchDocs,
  ɵTM_API_UPDATES,
} from '@tellma/core';
import {
  provideTellmaStateTesting,
  provideTellmaTesting,
  TmFakeApi,
  tmTestEntities,
  tmTestMetadata,
  tmTestProfile,
  tmWarmTenant,
} from '@tellma/core-testing';
import { TmBreakpoints, type TmBreakpoint } from '@tellma/core-ui';
import { tmGlRecording } from '@tellma/module-gl/testing';

import { tmGlFeature } from './tm-gl-feature';

// The GL pack's test app, over the public test kits only: the server's
// recorded entity model with the module's own entities as the server writes
// them (never the test model's tree), the GL feature alone, and tenant 17
// warm in the store for a user who may do anything, routed at /17. A pack's
// specs run its declarations and layouts through the platform's own hosts,
// as a distribution would.

/** The GL module's strings the specs read, as the server's English resources hold them. */
export const TM_GL_TEST_STRINGS: Readonly<Record<string, string>> = {
  Gl_Center: 'Center',
  Gl_Center_Plural: 'Centers',
  Gl_Center_CodeHint: 'Used by import, export and the API. Must be unique.',
  Gl_Nav_Financials: 'Financials',
};

/** What a spec drives: the router harness the app renders in, and the fake API. */
export interface TmGlTestApp {
  /** The router harness, routed at `/17`. */
  readonly router: RouterTestingHarness;
  /** The fake API. */
  readonly api: TmFakeApi;
}

/** The breakpoints of a wide page, at `xl`. */
const WIDE: Partial<TmBreakpoints> = {
  current: signal<TmBreakpoint>('xl').asReadonly(),
  atLeast: (at) => computed(() => ['xs', 'sm', 'md', 'lg', 'xl'].includes(at)),
};

/** Tenant 17's launch documents: one content language, and a user who may do anything. */
const DOCS: TmLaunchDocs = {
  settings: {
    tenantId: 17,
    names: ['Acme', null],
    languages: [{ code: 'en', nativeName: 'English', symbol: 'En', isRightToLeft: false }],
    calendars: ['gc'],
    timeZone: 'Asia/Riyadh',
    entries: {},
  },
  me: {
    user: { id: 42, kind: 'Individual', state: 'Joined', name1: 'Farah', modifiedAt: '2026-11-01T00:00:00.0000000+00:00' },
    preferencesTag: 'P1',
    preferences: {},
    access: { tag: 'A1', formatVersion: 1, isSystem: true, securables: [], problems: [] },
    tags: { settings: 'S1', preferences: 'P1', permissions: 'A1', entities: 'E1' },
  },
  tenant: { id: 17, category: 'Live', state: 'Active', realtime: true },
};

/**
 * Starts the test app with the GL feature, routed into a warm tenant 17,
 * with the Entities chunk loaded.
 *
 * @returns What the spec drives.
 */
export async function tmGlTestApp(): Promise<TmGlTestApp> {
  const { summaries, chunk } = tmTestEntities({ recordings: [tmGlRecording()] });
  TestBed.configureTestingModule({
    providers: [
      provideTellma({
        metadata: {
          core: () => Promise.resolve(tmTestMetadata({ entities: summaries })),
          entities: () => Promise.resolve(chunk),
          contracts: () => Promise.resolve({ fingerprints: {}, long: [], idempotent: [] }),
          strings: { en: () => Promise.resolve({ Distribution_DisplayName: 'Acme', ...TM_GL_TEST_STRINGS }) },
        },
        languages: [tmEnglish()],
        features: [tmGlFeature()],
      }),
      provideTellmaTesting(),
      provideTellmaStateTesting(),
      provideLocationMocks(),
      // A wide page whatever the test browser's width, so a tree entity's rows show in the tree grid.
      { provide: TmBreakpoints, useValue: WIDE },
      // The worker's update check finds nothing, so no banner covers the page.
      { provide: ɵTM_API_UPDATES, useValue: { check: () => Promise.resolve('none') } },
    ],
  });
  await TestBed.inject(ApplicationInitStatus).donePromise;

  // --- Tenant 17, warm, and the calls its launch makes ---
  await tmWarmTenant(TestBed.inject(TmClientStore), { kind: 'tenant', sub: tmTestProfile().sub, tenantId: 17 }, DOCS);
  const api = TestBed.inject(TmFakeApi);
  api.respond('client/sync', { tenant: DOCS.tenant, tags: DOCS.me.tags, settings: DOCS.settings, me: DOCS.me, staleEntities: [] });
  api.respond('/bff/user', { tenants: [] });
  api.respond('/api/distribution-info', { support: { enabled: false, providerAccess: false } });
  const router = await RouterTestingHarness.create();
  await router.navigateByUrl('/17');
  await TestBed.inject(TmEntities).load();
  await tmGlSettle();
  return { router, api };
}

/** Runs the pending tasks and renders, so the loads a navigation started land. */
export async function tmGlSettle(): Promise<void> {
  for (let pass = 0; pass < 5; pass++) {
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
  }
}

/**
 * Waits, a task at a time, until a condition holds.
 *
 * @param condition - The condition.
 * @param description - What the wait is for, named in its failure.
 * @throws Error naming the wait when the condition does not hold within the deadline.
 */
export async function tmGlSettleUntil(condition: () => boolean, description: string): Promise<void> {
  const deadline = performance.now() + 4_000;
  await tmGlSettle();
  while (!condition()) {
    if (performance.now() > deadline) {
      throw new Error(`Timed out waiting until ${description}.`);
    }
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
  }
}
