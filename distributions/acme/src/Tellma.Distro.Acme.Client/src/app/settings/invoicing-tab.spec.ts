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
import { provideRouter } from '@angular/router';
import { provideTellma, TmEntities, tmEnglish, TmPermissions } from '@tellma/core';
import type { TmSettingsModel } from '@tellma/core/admin';
import {
  provideTellmaStateTesting,
  provideTellmaTesting,
  type TmFakeDetails,
  TmSettingFieldHarness,
  tmFakeSettingsDetails,
  tmTestEntities,
  tmTestMetadata,
} from '@tellma/core-testing';
import { TmCardHarness } from '@tellma/core-ui-testing';

import { acmeFeature } from '../acme.feature';
import InvoicingTab, { acmeNextInvoiceNumber } from './invoicing-tab';

// Acme's own Invoicing tab over a fake settings context and the platform's
// recorded settings keys: its declaration on the feature, the two keys in
// the Numbering card with the next invoice number their defaults make, and
// the number following the working copy in edit mode as the prefix and the
// padding change.

/** Renders a tab body in the fake context's injector, as the settings page's frame does. */
@Component({
  selector: 'acme-test-settings-host',
  imports: [NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-container *ngComponentOutlet="body(); injector: injector()" />`,
})
class AcmeTestSettingsHost {
  /** The tab's body. */
  readonly body = input.required<Type<unknown>>();

  /** The context's injector. */
  readonly injector = input.required<Injector>();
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

describe('the next invoice number', () => {
  it('pads the example serial number to the padding, after the prefix', () => {
    expect(acmeNextInvoiceNumber('INV-', 5)).toBe('INV-00042');
    expect(acmeNextInvoiceNumber('SI/', 1)).toBe('SI/42');
  });

  it('pads nothing for a padding still being typed, and at most to the padding key’s range', () => {
    expect(acmeNextInvoiceNumber('INV-', null)).toBe('INV-42');
    expect(acmeNextInvoiceNumber('INV-', 2.5)).toBe('INV-42');
    expect(acmeNextInvoiceNumber(null, 400)).toBe('000000000042');
  });
});

describe("Acme's Invoicing tab", () => {
  let details: TmFakeDetails<TmSettingsModel>;
  let host: HTMLElement;
  let loader: HarnessLoader;

  beforeEach(async () => {
    // --- A user who reads and saves every settings category ---
    vi.spyOn(TmPermissions.prototype, 'can').mockReturnValue(signal(true));

    // --- The platform's recorded metadata, its settings keys among it, with Acme's own feature and message ---
    const { summaries, chunk } = tmTestEntities();
    TestBed.configureTestingModule({
      providers: [
        provideTellma({
          metadata: {
            core: () => Promise.resolve(tmTestMetadata({ entities: summaries })),
            entities: () => Promise.resolve(chunk),
            contracts: () => Promise.resolve({ fingerprints: {}, long: [], idempotent: [] }),
            strings: { en: () => Promise.resolve({ Acme_Settings_Numbering: 'Numbering', Acme_Settings_NextNumber: 'Next invoice number: {number}' }) },
          },
          languages: [tmEnglish()],
          features: [acmeFeature],
        }),
        provideTellmaTesting(),
        provideTellmaStateTesting(),
        provideRouter([{ path: '**', children: [] }]),
        provideLocationMocks(),
      ],
    });
    await TestBed.inject(ApplicationInitStatus).donePromise;
    await TestBed.inject(TmEntities).load();

    // --- The tab over a settings context whose keys hold their defaults ---
    details = TestBed.runInInjectionContext(() => tmFakeSettingsDetails({ category: 'invoicing' }));
    details.status.set('ready');
    const fixture = TestBed.createComponent(AcmeTestSettingsHost);
    fixture.componentRef.setInput('body', InvoicingTab);
    fixture.componentRef.setInput('injector', Injector.create({ providers: details.providers, parent: TestBed.inject(Injector) }));
    host = fixture.nativeElement as HTMLElement;
    loader = TestbedHarnessEnvironment.loader(fixture);
    await settleUntil(() => host.querySelector('tm-setting-field') !== null, 'the fields render');
    await settle();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /**
   * The preview's line.
   *
   * @returns Its text.
   */
  function preview(): string {
    return host.querySelector('.acme-invoicing-tab__preview')?.textContent?.trim() ?? '';
  }

  it('is the body the feature declares for the Invoicing tab, loaded with the tab', async () => {
    const tab = acmeFeature.settingsTabs?.find((candidate) => candidate.category === 'invoicing');

    const loaded = (await tab!.component()) as { readonly default: unknown };
    expect(loaded.default).toBe(InvoicingTab);
  });

  it('shows the prefix and the padding in the Numbering card, with the number their defaults make', async () => {
    const card = await loader.getHarness(TmCardHarness);
    const fields = await loader.getAllHarnesses(TmSettingFieldHarness);

    expect(await card.getHeading()).toBe('Numbering');
    expect(await Promise.all(fields.map((field) => field.getKey()))).toEqual(['acme.invoicing.prefix', 'acme.invoicing.padding']);
    expect(preview()).toBe('Next invoice number: INV-00042');
  });

  it('follows the working copy in edit mode as the prefix and the padding change', async () => {
    details.edit();
    await settleUntil(() => host.querySelector('tm-field-editor') !== null, 'the editors load');

    details.update((model) => ({ ...model, entries: { ...model.entries, 'acme.invoicing.prefix': 'SI-', 'acme.invoicing.padding': 3 } }));
    await settle();
    expect(preview()).toBe('Next invoice number: SI-042');

    const prefix = await loader.getHarness(TmSettingFieldHarness.with({ key: 'acme.invoicing.prefix' }));
    await prefix.setText('AC/');
    await settle();
    expect(preview()).toBe('Next invoice number: AC/042');
  });
});
