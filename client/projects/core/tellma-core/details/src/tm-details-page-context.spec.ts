// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Component, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TmEntities, type TmJsonObject, tmPage } from '@tellma/core';
import { TmPageContextHarness } from '@tellma/core-testing';

import { tmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { injectTmDetails } from './tm-details-context';
import { TmDetailsPage } from './tm-details-page';
import { type TmDetailsSource, tmEntitySource } from './tm-details-source';

// The context a settings page publishes: a source page of kind `settings`
// publishes its category, mode and dirty state, and no entity.

/** A layout that shows the record's name. */
@Component({
  selector: 'tm-test-settings-layout',
  template: `<p class="tm-test-settings__name">{{ details.entity()?.['name'] ?? '' }}</p>`,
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

describe('the settings page context', () => {
  it('publishes kind settings with its category, mode and dirty state, and no entity', async () => {
    const rig = await tmEntityRig({
      access: { isSystem: true },
      pages: [tmPage('test-settings', { component: () => Promise.resolve(TmTestSettingsPage), titleKey: 'Name' })],
    });
    rig.api.respond('customers/get', {
      entities: [{ id: 5, code: 'C-005', name: 'Customer 5', isActive: true, modifiedAt: '2026-11-20T08:00:00.0000000+00:00' }],
      related: {},
      extras: { permissions: [] },
    });
    await rig.router.navigateByUrl('/17/test-settings');
    await tmSettleUntil(() => document.querySelector('.tm-test-settings__name')?.textContent === 'Customer 5', 'the record lands');

    await tmSettleUntil(() => TestBed.inject(TmPageContextHarness).current()?.kind === 'settings', 'the page publishes its context');
    const context = TestBed.inject(TmPageContextHarness).current();
    expect(context).toMatchObject({ kind: 'settings', status: 'ready', state: { category: 'general', mode: 'view', dirty: false }, errors: [] });
    expect(context?.entity).toBeUndefined();
  });
});
