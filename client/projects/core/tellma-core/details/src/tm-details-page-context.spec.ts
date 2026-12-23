// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Component, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TmEntities, type TmJsonObject, tmPage } from '@tellma/core';
import { TmPageContextHarness } from '@tellma/core-testing';

import { tmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { injectTmDetails } from './tm-details-context';
import { ɵtmDetailsContextLoader } from './tm-details-controller';
import { TmDetailsPage } from './tm-details-page';
import { type TmDetailsSource, tmEntitySource } from './tm-details-source';

// The context a settings page publishes: a source page of kind `settings`
// publishes its category, mode and dirty state, and no entity; until the
// context's code lands, a minimal context of the page's own stands for it.
// A record's page keeps the same minimal context for as long as that code is
// late, and for good when it fails, so its identity and its visit's
// telemetry never depend on it.

/** A layout that shows the record's name. */
@Component({
  selector: 'tm-test-settings-layout',
  template: `<p class="tm-test-settings__name">{{ details.entity()?.['name1'] ?? '' }}</p>`,
})
class TmTestSettingsLayout {
  /** The record. */
  readonly details = injectTmDetails<TmJsonObject>();
}

/** A settings page over a customer's endpoints, in the general category. */
@Component({
  selector: 'tm-test-settings-page',
  imports: [TmDetailsPage],
  template: `<tm-details-page [source]="source" [layout]="layout" />`,
})
class TmTestSettingsPage {
  /** The record, read and written through the customer's endpoints, as a settings page's own. */
  readonly source: TmDetailsSource<unknown> = {
    ...tmEntitySource(inject(TmEntities).get('acme.Customer'), signal(5)),
    kind: 'settings',
    titleKey: 'Name',
    category: signal('general'),
  } as TmDetailsSource<unknown>;

  /** The layout. */
  readonly layout: typeof TmTestSettingsLayout = TmTestSettingsLayout;
}

/** The customer the settings page reads. */
const RECORD: TmJsonObject = {
  entities: [{ id: 5, code: 'C-005', name1: 'Customer 5', isActive: true, modifiedAt: '2026-11-20T08:00:00.0000000+00:00' }],
  related: {},
  extras: { permissions: [] },
};

/**
 * Sets up an app with the settings page.
 *
 * @returns The rig.
 */
function settingsRig(): ReturnType<typeof tmEntityRig> {
  return tmEntityRig({
    access: { isSystem: true },
    pages: [tmPage('test-settings', { component: () => Promise.resolve(TmTestSettingsPage), titleKey: 'Name' })],
  });
}

describe('the settings page context', () => {
  // This test runs first, before any page in this file has loaded the context's code, which then stays loaded.
  it("stands for the page with a minimal context of its own while the context's code loads, then the full one", async () => {
    // --- Hold the context's code, whose builder of the full context counts its calls, and the record's read ---
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const load = ɵtmDetailsContextLoader.load;
    const built = vi.fn();
    ɵtmDetailsContextLoader.load = async () => {
      await held;
      const chunk = await load();
      const counted: typeof chunk.ɵtmDetailsPageContext = (...args) => {
        built();
        return chunk.ɵtmDetailsPageContext(...args);
      };
      return { ...chunk, ɵtmDetailsPageContext: counted };
    };
    try {
      const rig = await settingsRig();
      let answer!: (value: TmJsonObject) => void;
      rig.api.respond('customers/get', () => new Promise<TmJsonObject>((resolve) => (answer = resolve)));
      const contexts = TestBed.inject(TmPageContextHarness);
      await rig.router.navigateByUrl('/17/test-settings');

      // --- While the record loads, the page's own context is current, and loading ---
      await tmSettleUntil(() => contexts.current()?.kind === 'settings', 'the page publishes its context');
      expect(contexts.current()).toMatchObject({ kind: 'settings', status: 'loading', state: { category: 'general', mode: 'view', dirty: false }, errors: [] });
      expect(built).not.toHaveBeenCalled();

      // --- It follows the record as it lands ---
      answer(RECORD);
      await tmSettleUntil(() => contexts.current()?.status === 'ready', 'the record lands');
      const title = contexts.current()?.title;

      // --- The full context replaces it once its code lands ---
      release();
      await tmSettleUntil(() => built.mock.calls.length > 0, 'the full context replaces the minimal one');
      expect(contexts.current()).toMatchObject({ kind: 'settings', title, status: 'ready', state: { category: 'general', mode: 'view', dirty: false } });
    } finally {
      ɵtmDetailsContextLoader.load = load;
      release();
    }
  });

  it('publishes kind settings with its category, mode and dirty state, and no entity', async () => {
    const rig = await settingsRig();
    rig.api.respond('customers/get', RECORD);
    await rig.router.navigateByUrl('/17/test-settings');
    await tmSettleUntil(() => document.querySelector('.tm-test-settings__name')?.textContent === 'Customer 5', 'the record lands');

    await tmSettleUntil(() => TestBed.inject(TmPageContextHarness).current()?.kind === 'settings', 'the page publishes its context');
    const context = TestBed.inject(TmPageContextHarness).current();
    expect(context).toMatchObject({ kind: 'settings', status: 'ready', state: { category: 'general', mode: 'view', dirty: false }, errors: [] });
    expect(context?.entity).toBeUndefined();
  });
});

describe("a record's page context while its code is not in", () => {
  /** What lands the held load of the context's code, and what fails it. */
  let held: { readonly land: () => void; readonly fail: () => void };

  beforeEach(() => {
    const { load } = ɵtmDetailsContextLoader;
    const gate = new Promise<void>((resolve, reject) => (held = { land: resolve, fail: () => reject(new Error('The chunk failed to load.')) }));
    // Each page asks for the load, and a rejection each one hears is no failure of the test's own.
    gate.catch(() => undefined);
    // The code stays loaded for the whole file once any page has loaded it: forgotten, the page waits for the held load.
    ɵtmDetailsContextLoader.forget();
    ɵtmDetailsContextLoader.load = () => gate.then(load);
    onTestFinished(() => {
      ɵtmDetailsContextLoader.load = load;
    });
  });

  it.each(['late', 'failed'] as const)('keeps the identity, title, status and visit of the page when the code is %s', async (how) => {
    const rig = await tmEntityRig({ access: { isSystem: true } });
    let answer!: (value: TmJsonObject) => void;
    rig.api.respond('customers/get', () => new Promise<TmJsonObject>((resolve) => (answer = resolve)));
    const contexts = TestBed.inject(TmPageContextHarness);
    const visits = (): readonly Readonly<Record<string, unknown>>[] =>
      rig.telemetry
        .recent()
        .filter((item) => item.name === 'tm.page.visit')
        .map((item) => item.props);
    await rig.router.navigateByUrl('/17/customers/5');
    await tmSettleUntil(() => contexts.current()?.entity === 'acme.Customer' && answer !== undefined, 'the page publishes its context');
    if (how === 'failed') {
      held.fail();
      await tmSettle();
    }

    // --- The page is named and followed from the minimal context, before the record lands and after ---
    const page = { kind: 'details', entity: 'acme.Customer', routeTemplate: '/:t/customers/:id' };
    expect(contexts.current()).toMatchObject({ ...page, status: 'loading', state: { id: 5, mode: 'view', dirty: false } });
    answer(RECORD);
    await tmSettleUntil(() => contexts.current()?.status === 'ready', 'the record lands');
    expect(contexts.current()).toMatchObject({ ...page, status: 'ready', title: 'C-005 - Customer 5', state: { id: 5, mode: 'view', dirty: false }, errors: [] });

    // --- Its visit ends ready, timed to the record ---
    const before = visits().length;
    await rig.router.navigateByUrl('/17/customers');
    await tmSettleUntil(() => visits().length > before, 'the visit is reported');
    expect(visits()[before]).toMatchObject({ entry: 'navigation', outcome: 'ready' });
    held.land();
  });
});
