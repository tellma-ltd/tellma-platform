// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgComponentOutlet } from '@angular/common';
import type { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { ChangeDetectionStrategy, Component, Injector, input, type Type } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { FieldTree } from '@angular/forms/signals';
import type { TmSettingKeyMetadata } from '@tellma/core';
import { type TmFakeDetails, type TmFakeSettingsDetailsOptions, TmSettingFieldHarness, tmFakeSettingsDetails, tmTestMetadata } from '@tellma/core-testing';

import { tmEntityRig } from '../../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../../src/routes/tm-app.testing.util';
import { TmSettingField } from './tm-setting-field';
import { TmSettingsCategory } from './tm-settings-category';
import type { TmSettingsModel } from './tm-settings-diff';

// One category's generic body over a fake settings context, the fixture's
// Sales keys and two more (a list of codes edited as lines, and a JSON
// routing table): each key's view (chips of enum labels, an empty
// reference, JSON collapsed past six lines), the Default chip on the
// stored row in both modes, the lock without Save, Reset to default with
// its accessible name, a feature's own tab body whose keys take input by
// their own categories' Save, and the text areas' writes, an unreadable
// text kept as typed and refused by the client checks, and the default's
// text shown again after Reset to default.

/** A list of strings, edited one per line. */
const CODES: TmSettingKeyMetadata = {
  name: 'acme.sales.blockedCodes',
  category: 'sales',
  group: 'limits',
  visibility: 'Server',
  valueType: 'String',
  isNullable: false,
  isArray: true,
  defaultJson: [],
  labelKey: 'Setting_acme_sales_blockedCodes',
};

/** A JSON value with its own contract. */
const ROUTING: TmSettingKeyMetadata = {
  name: 'acme.sales.routing',
  category: 'sales',
  group: 'limits',
  visibility: 'Server',
  valueType: 'Json',
  isNullable: true,
  isArray: false,
  defaultJson: null,
  labelKey: 'Setting_acme_sales_routing',
};

/** A feature's own Sales tab body: a key of its own category, and one of Invoicing's. */
@Component({
  selector: 'tm-test-sales-tab',
  imports: [TmSettingField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<tm-setting-field key="acme.sales.defaultCurrencyId" /><tm-setting-field key="acme.invoicing.prefix" />`,
})
class TmTestSalesTab {
  /** The tab's category, which the page hands every body. */
  readonly category = input<string>();
}

/** Renders a component in the fake context's injector, as the page's frame does. */
@Component({
  selector: 'tm-test-settings-host',
  imports: [NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-container *ngComponentOutlet="body(); injector: injector(); inputs: { category: 'sales' }" />`,
})
class TmTestSettingsHost {
  /** The body. */
  readonly body = input.required<Type<unknown>>();

  /** The context's injector. */
  readonly injector = input.required<Injector>();
}

/** What a spec drives once the body renders. */
interface TmTestRendered {
  /** The fake context. */
  readonly details: TmFakeDetails<TmSettingsModel>;
  /** The fixture. */
  readonly fixture: ComponentFixture<TmTestSettingsHost>;
  /** The fixture's harness loader. */
  readonly loader: HarnessLoader;
}

describe('the settings fields', () => {
  // The edit side and the keys' own edit controls load once, so a test that waits for the editors does not time
  // their cold load.
  beforeAll(async () => {
    await Promise.all([import('@tellma/core/entity-editing'), import('./tm-setting-field-edit')]);
  }, 60_000);

  /**
   * Starts the app with Read on Sales, and Save when asked.
   *
   * @param save - Whether the user may save Sales.
   */
  async function start(save = true): Promise<void> {
    await tmEntityRig({
      access: { securables: ['Read', ...(save ? ['Save'] : [])].map((action) => ({ resource: 'core.Settings.sales', action, hasFilter: false, hasDirectGrant: true })) },
      metadata: { settingKeys: [...tmTestMetadata().settingKeys, CODES, ROUTING] },
    });
  }

  /**
   * Renders the Sales category, or a feature's own body for it, over a fake context.
   *
   * @param options - The fake's options.
   * @param body - The tab's body: the generic one by default.
   * @returns What the spec drives.
   */
  async function render(options: TmFakeSettingsDetailsOptions = {}, body: Type<unknown> = TmSettingsCategory): Promise<TmTestRendered> {
    const details = TestBed.runInInjectionContext(() => tmFakeSettingsDetails({ category: 'sales', ...options }));
    details.status.set('ready');
    const injector = Injector.create({ providers: details.providers, parent: TestBed.inject(Injector) });
    const fixture = TestBed.createComponent(TmTestSettingsHost);
    fixture.componentRef.setInput('body', body);
    fixture.componentRef.setInput('injector', injector);
    await tmSettleUntil(() => fixture.nativeElement.querySelector('tm-setting-field') !== null, 'the fields render');
    await tmSettle();
    return { details, fixture, loader: TestbedHarnessEnvironment.loader(fixture) };
  }

  /**
   * A key's field.
   *
   * @param rendered - The rendering.
   * @param key - The key's name.
   * @returns Its harness.
   */
  function field(rendered: TmTestRendered, key: string): Promise<TmSettingFieldHarness> {
    return rendered.loader.getHarness(TmSettingFieldHarness.with({ key }));
  }

  /**
   * Switches the fake to edit mode, and waits for the editors to load.
   *
   * @param rendered - The rendering.
   */
  async function edit(rendered: TmTestRendered): Promise<void> {
    rendered.details.edit();
    await tmSettleUntil(() => rendered.fixture.nativeElement.querySelector('tm-field-editor') !== null, 'the editors load');
    await tmSettle();
  }

  it('shows each key in view mode with the Default chip on the keys with no stored row', async () => {
    await start();
    const long = Object.fromEntries(Array.from({ length: 8 }, (_, index) => [`route${index}`, index]));
    const rendered = await render({
      details: { values: { 'acme.sales.allowedCustomerTypes': ['Retail', 'Government'], 'acme.sales.routing': long }, setKeys: ['acme.sales.allowedCustomerTypes', 'acme.sales.routing'] },
    });

    const types = await field(rendered, 'acme.sales.allowedCustomerTypes');
    expect([await types.getLabel(), await types.getValueText(), await types.isDefault()]).toEqual(['Allowed customer types', 'Retail and Government', false]);
    const currency = await field(rendered, 'acme.sales.defaultCurrencyId');
    expect([await currency.getLabel(), await currency.isDefault(), await currency.canReset()]).toEqual(['Default currency id', true, false]);

    // JSON past six lines shows six until Show all.
    const json = (rendered.fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[data-tm-setting="acme.sales.routing"] pre')!;
    expect(json.getAttribute('dir')).toBe('ltr');
    expect(json.classList).toContain('tm-setting-field__json--collapsed');
    const host = rendered.fixture.nativeElement as HTMLElement;
    const more = [...host.querySelectorAll<HTMLButtonElement>('[data-tm-setting="acme.sales.routing"] button')].find(
      (button) => button.textContent?.trim() === 'Show all',
    )!;
    more.click();
    await tmSettle();
    expect(json.classList).not.toContain('tm-setting-field__json--collapsed');

    // The cards: the untitled one first, then the group, titled by its name.
    expect([...host.querySelectorAll('.tm-card__heading')].map((heading) => heading.textContent!.trim())).toEqual(['Limits']);
  });

  it('keeps the Default chip on the stored row in edit mode, and offers Reset to default off the default', async () => {
    await start();
    const rendered = await render({ details: { values: { 'acme.sales.defaultCurrencyId': 3 }, setKeys: ['acme.sales.defaultCurrencyId'] } });
    await edit(rendered);

    const types = await field(rendered, 'acme.sales.allowedCustomerTypes');
    expect([await types.isEditing(), await types.isDefault(), await types.canReset()]).toEqual([true, true, false]);
    rendered.details.update((model) => ({ ...model, entries: { ...model.entries, 'acme.sales.allowedCustomerTypes': ['Retail'] } }));
    await tmSettle();
    // No row is stored until the save: the chip stays.
    expect([await types.isDefault(), await types.canReset(), await types.getResetLabel()]).toEqual([true, true, 'Reset Allowed customer types to default']);

    await types.reset();
    await tmSettle();
    expect(rendered.details.model().entries['acme.sales.allowedCustomerTypes']).toEqual(['Retail', 'Corporate', 'Government']);
    expect([await types.isDefault(), await types.canReset()]).toEqual([true, false]);

    // A stored row at its default value keeps the chip off until the save removes it.
    const currency = await field(rendered, 'acme.sales.defaultCurrencyId');
    expect([await currency.isDefault(), await currency.canReset()]).toEqual([false, true]);
    await currency.reset();
    await tmSettle();
    expect([await currency.isDefault(), await currency.canReset()]).toEqual([false, false]);
  });

  it('locks every key of a category the user may not save', async () => {
    await start(false);
    const rendered = await render({ mode: 'edit' });
    await tmSettle();

    const types = await field(rendered, 'acme.sales.allowedCustomerTypes');
    expect([await types.isEditing(), await types.isLocked(), await types.canReset()]).toEqual([false, true, false]);
  });

  it("renders a feature's own tab body over the fake context in edit mode, each key taking input by its own category's Save", async () => {
    await tmEntityRig({
      access: {
        securables: [
          { resource: 'core.Settings.sales', action: 'Read', hasFilter: false, hasDirectGrant: true },
          { resource: 'core.Settings.invoicing', action: 'Read', hasFilter: false, hasDirectGrant: true },
          { resource: 'core.Settings.invoicing', action: 'Save', hasFilter: false, hasDirectGrant: true },
        ],
      },
    });
    const rendered = await render({ mode: 'edit' }, TmTestSalesTab);
    await tmSettleUntil(() => rendered.fixture.nativeElement.querySelector('tm-field-editor') !== null, 'the editors load');
    await tmSettle();

    const prefix = await field(rendered, 'acme.invoicing.prefix');
    expect([await prefix.isEditing(), await prefix.isLocked()]).toEqual([true, false]);
    const currency = await field(rendered, 'acme.sales.defaultCurrencyId');
    expect([await currency.isEditing(), await currency.isLocked()]).toEqual([false, true]);
    const entries = (rendered.details.form as unknown as { readonly entries: Readonly<Record<string, FieldTree<unknown>>> }).entries;
    expect([entries['acme.invoicing.prefix']!().readonly(), entries['acme.sales.defaultCurrencyId']!().readonly()]).toEqual([false, true]);
  });

  it('reads a list one value per line and JSON as typed, keeping unreadable text and refusing it', async () => {
    await start();
    const rendered = await render();
    await edit(rendered);

    await (await field(rendered, 'acme.sales.blockedCodes')).setText('A1\n\nB2');
    await tmSettle();
    expect(rendered.details.model().entries['acme.sales.blockedCodes']).toEqual(['A1', 'B2']);

    const routing = await field(rendered, 'acme.sales.routing');
    await routing.setText('{"north": ');
    await tmSettle();
    expect(rendered.details.model().entries['acme.sales.routing']).toEqual({ $invalid: '{"north": ' });
    expect(await (await routing.getControl())!.getProperty('value')).toBe('{"north": ');
    expect(await rendered.details.source.validate?.(rendered.details.model())).toEqual([{ path: 'entries.acme.sales.routing', code: 'Settings.EntryTypeMismatch' }]);

    await routing.setText('{"north": 1}');
    await tmSettle();
    expect(rendered.details.model().entries['acme.sales.routing']).toEqual({ north: 1 });
  });

  it("sizes the view's value box as the edit side's form field sizes its control", async () => {
    // The specs load no theme, so the field ladder's heights are set here, each one distinct.
    const root = document.documentElement.style;
    const ladder = { '--field-height': '38px', '--field-height-sm': '30px', '--field-height-lg': '48px' };
    for (const [name, value] of Object.entries(ladder)) {
      root.setProperty(name, value);
    }
    try {
      await start();
      const rendered = await render();
      const host = rendered.fixture.nativeElement as HTMLElement;
      const height = (selector: string): number =>
        host.querySelector<HTMLElement>(`[data-tm-setting="acme.sales.defaultCurrencyId"] ${selector}`)!.getBoundingClientRect().height;
      const viewed = height('.tm-setting-field__box');
      await edit(rendered);
      expect(viewed).toBe(height('.tm-form-field__box'));
      expect(viewed).not.toBe(38);
    } finally {
      for (const name of Object.keys(ladder)) {
        root.removeProperty(name);
      }
    }
  });

  it("shows the default's text again once Reset to default undoes typed text", async () => {
    await start();
    const rendered = await render();
    await edit(rendered);
    const routing = await field(rendered, 'acme.sales.routing');
    const control = async (): Promise<unknown> => (await routing.getControl())!.getProperty('value');
    const before = await control();

    await routing.setText('{"north": 1}');
    await tmSettle();
    expect(await control()).toBe('{"north": 1}');
    await routing.reset();
    await tmSettle();
    expect(await control()).toBe(before);

    const codes = await field(rendered, 'acme.sales.blockedCodes');
    const lines = await (await codes.getControl())!.getProperty('value');
    await codes.setText('Z9');
    await tmSettle();
    await codes.reset();
    await tmSettle();
    expect(await (await codes.getControl())!.getProperty('value')).toBe(lines);
  });
});
