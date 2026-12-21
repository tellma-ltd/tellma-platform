// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TestBed } from '@angular/core/testing';
import { tmTestEntities } from '@tellma/core-testing';

import { tmFeature } from '../declarations/tm-feature';
import { tmEntity } from './tm-entity-declaration';
import { tmEntityDocs, tmEntityRig, tmNumberedSlots } from './tm-entity.testing.util';

// The entity registry over the server's recorded model: descriptors gated by
// the tenant's languages and labelled in the user's, named enums, and paths
// read against the model, and the declarations' lazy parts, before and
// after the Entities chunk loads.

describe('TmEntities', () => {
  afterEach(() => TestBed.resetTestingModule());

  describe('descriptors', () => {
    it.each([
      [1, ['Name'], ['Id', 'Name', 'Code', 'ImageId']],
      [2, ['Name', 'Name2'], ['Id', 'Name', 'Name2', 'Code', 'ImageId']],
      [3, ['Name', 'Name2', 'Name3'], ['Id', 'Name', 'Name2', 'Name3', 'Code', 'ImageId']],
    ] as const)('admit only the twins of the tenant’s %i languages', async (languages, twins, related) => {
      const { entities } = await tmEntityRig({ languages });
      const customer = entities.get('acme.Customer');

      expect(customer.slots).toBe(languages);
      expect(customer.properties.filter((property) => property.multilingual).map((property) => property.name)).toEqual(twins);
      expect(customer.relatedSelect).toEqual(related);
      expect(customer.property('Name3') === undefined).toBe(languages < 3);
    });

    it('label a twin with its language’s symbol once the tenant has two languages', async () => {
      const one = await tmEntityRig({ languages: 1 });
      expect(one.entities.get('acme.Customer').property('Name')?.label()).toBe('Name');
      TestBed.resetTestingModule();

      const three = await tmEntityRig({ languages: 3 });
      const customer = three.entities.get('acme.Customer');
      expect(['Name', 'Name2', 'Name3'].map((name) => customer.property(name)?.label())).toEqual(['Name (En)', 'Name (ع)', 'Name (Fr)']);
    });

    it('label members in the user’s language', async () => {
      const { entities } = await tmEntityRig({ languages: 2, language: 'ar' });
      const customer = entities.get('acme.Customer');

      expect(customer.pluralLabel()).toBe('العملاء');
      expect(customer.property('Name2')?.label()).toBe('الاسم (ع)');
      // A key no Arabic string holds falls back to English.
      expect(customer.label()).toBe('Customer');
    });

    it('give each twin its language’s direction, following the tenant’s settings', async () => {
      const rig = await tmEntityRig({ languages: 2 });
      const customer = rig.entities.get('acme.Customer');
      expect(customer.property('Name')?.contentDir).toBe('ltr');
      expect(customer.property('Name2')?.contentDir).toBe('rtl');
      expect(customer.property('Code')?.contentDir).toBeUndefined();

      // The tenant reorders its languages: Arabic first.
      const docs = tmEntityDocs({ languages: 2 });
      const [english, arabic] = docs.settings.languages;
      await rig.move({ ...docs, settings: { ...docs.settings, languages: [arabic!, english!] } });
      expect(customer.property('Name')?.contentDir).toBe('rtl');
      expect(customer.property('Name')?.label()).toBe('Name (ع)');
    });

    it.each([
      [1, ['name'], ['Name']],
      [2, ['name', 'name2'], ['Name (En)', 'Name (ع)']],
      [3, ['name', 'name2', 'name3'], ['Name (En)', 'Name (ع)', 'Name (Fr)']],
    ] as const)('admit and label an action’s twins as the properties’ under the tenant’s %i languages', async (languages, twins, labels) => {
      const { entities } = await tmEntityRig({ languages });
      const fields = entities.get('core.User').actions.find((action) => action.name === 'me/save')?.fields ?? [];
      const slotted = fields.filter((field) => field.multilingual);

      // Every twin reads its anchor's key; the client adds the language's symbol.
      expect(slotted.map((field) => field.name)).toEqual(twins);
      expect(new Set(slotted.map((field) => field.labelKey)).size).toBe(1);
      expect(slotted.map((field) => field.label())).toEqual(labels);
      expect(slotted.map((field) => field.contentDir)).toEqual(['ltr', 'rtl', 'ltr'].slice(0, languages));
      // A member of no group keeps its own label and no direction.
      expect(fields.find((field) => field.name === 'contactEmail')?.contentDir).toBeUndefined();
    });

    it('carry the merged declaration and each action’s entry in it', async () => {
      const { entities } = await tmEntityRig();
      const customer = entities.get('ACME.customer');

      expect(customer.name).toBe('acme.Customer');
      expect(customer.declaration['details']).toBeDefined();
      expect(customer.actions.find((action) => action.name === 'set-credit-limit')?.declaration).toEqual({ name: 'set-credit-limit', button: true });
      expect(customer.actions.find((action) => action.name === 'statement')?.declaration).toBeUndefined();
      expect(entities.get('acme.CustomerExtra').declaration).toEqual({ name: 'acme.CustomerExtra' });
      expect(customer.operations.has('details')).toBe(true);
      expect(customer.capabilities.has('activatable')).toBe(true);
      expect(customer.navigation('currency')?.target).toBe('acme.Currency');
      expect(customer.child('Contacts')?.entity).toBe('acme.CustomerContact');
    });

    it('are built once per entity and shape', async () => {
      const { entities } = await tmEntityRig({ languages: 2 });
      expect(entities.get('acme.Customer')).toBe(entities.get('acme.customer'));
    });

    it('refuse an entity the metadata does not list', async () => {
      const { entities } = await tmEntityRig();
      expect(() => entities.get('acme.Ghost')).toThrow("The metadata lists no entity 'acme.Ghost'.");
    });
  });

  describe('before the Entities chunk loads', () => {
    it('throw in development', async () => {
      const { entities } = await tmEntityRig({ load: false });

      expect(entities.loaded()).toBe(false);
      expect(() => entities.get('acme.Customer')).toThrow(/TmEntities\.get needs the Entities chunk/);
      expect(() => entities.enum('acme.CustomerType')).toThrow(/TmEntities\.enum needs the Entities chunk/);
      expect(() => entities.resolve('acme.Customer', 'Code')).toThrow(/TmEntities\.resolve needs the Entities chunk/);
      // The summary members need no load.
      expect(entities.bySegment('customers')?.name).toBe('acme.Customer');
    });

    it('give a production app a descriptor of the summary alone', async () => {
      const { entities } = await tmEntityRig({ load: false, devMode: false, languages: 2 });
      const customer = entities.get('acme.Customer');

      expect(customer.properties).toEqual([]);
      expect(customer.operations.has('save')).toBe(true);
      expect(customer.slots).toBe(2);
      expect(customer.label()).toBe('Customer');
      expect(customer.property('Code')).toBeUndefined();
      expect(entities.enum('acme.CustomerType')).toBeUndefined();
      expect(entities.resolve('acme.Customer', 'Code')).toBeNull();

      // The load replaces it with the full descriptor.
      await entities.load();
      expect(entities.loaded()).toBe(true);
      expect(entities.get('acme.Customer').property('Code')?.type).toBe('string');
    });

    it('give the eager declaration before the load, and the whole one, lazy parts included, after it', async () => {
      const lazyPart = tmEntity('acme.Customer', { orderBy: 'Code', columns: ['Code'] });
      const { entities } = await tmEntityRig({
        load: false,
        features: [tmFeature({ key: 'beta', overrides: [tmEntity('acme.Customer', { icon: 'users', lazy: () => Promise.resolve({ default: lazyPart }) })] })],
      });

      expect(entities.declaration('acme.Customer')?.['icon']).toBe('users');
      expect(entities.declaration('acme.Customer')?.['orderBy']).toBeUndefined();

      await entities.load();
      expect(entities.declaration('ACME.customer')).toEqual(expect.objectContaining({ icon: 'users', orderBy: 'Code', columns: ['Code'] }));
      expect(entities.declaration('acme.Customer')?.['lazy']).toBeUndefined();
      expect(entities.get('acme.Customer').declaration['orderBy']).toBe('Code');
    });

    it('fail the load when a lazy part fails, keeping the eager declaration, and try the part again on the next load', async () => {
      const lazyPart = tmEntity('acme.Customer', { orderBy: 'Code', columns: ['Code'] });
      let attempts = 0;
      // The part fails to load once (as an offline import would), then loads.
      const loader = (): Promise<{ readonly default: typeof lazyPart }> =>
        ++attempts === 1 ? Promise.reject(new Error('offline')) : Promise.resolve({ default: lazyPart });
      const { entities } = await tmEntityRig({
        load: false,
        features: [tmFeature({ key: 'beta', overrides: [tmEntity('acme.Customer', { icon: 'users', lazy: loader })] })],
      });

      await expect(entities.load()).rejects.toThrow('offline');
      expect(entities.loaded()).toBe(false);
      expect(entities.declaration('acme.Customer')?.['icon']).toBe('users');
      expect(entities.declaration('acme.Customer')?.['orderBy']).toBeUndefined();

      await entities.load();
      expect(attempts).toBe(2);
      expect(entities.loaded()).toBe(true);
      expect(entities.declaration('acme.Customer')).toEqual(expect.objectContaining({ icon: 'users', orderBy: 'Code', columns: ['Code'] }));
      expect(entities.get('acme.Customer').declaration['orderBy']).toBe('Code');
    });

    it('keep no model when the app ends while the chunk loads', async () => {
      const { entities } = await tmEntityRig({ load: false });
      const loading = entities.load();
      TestBed.resetTestingModule();

      await expect(loading).resolves.toBeUndefined();
      expect(entities.loaded()).toBe(false);
    });

    it('time the load once', async () => {
      const { entities, telemetry } = await tmEntityRig();
      await entities.load();
      expect(telemetry.recent().filter((item) => item.name === 'tm.entity.metadata-loaded')).toHaveLength(1);
    });
  });

  describe('enums', () => {
    it('label values by key, and a value set by its aliases', async () => {
      const { entities } = await tmEntityRig();
      const type = entities.enum('acme.CustomerType');
      const zones = entities.enum('core.TimeZone');
      const [alias, canonical] = Object.entries(zones?.aliases ?? {})[0] ?? [];

      expect(type?.label('Retail')()).toBe('Retail');
      expect(type?.label('unknown')()).toBe('unknown');
      expect(alias).toBeDefined();
      expect(zones?.label(alias!)()).toBe(zones?.label(canonical!)());
      expect(entities.enum('acme.Nothing')).toBeUndefined();
    });
  });

  describe('resolve', () => {
    it('reads a scalar, a twin, a group anchor and a navigation', async () => {
      const { entities } = await tmEntityRig({ languages: 2 });

      const code = entities.resolve('acme.Customer', 'code');
      expect(code?.end).toMatchObject({ kind: 'value', property: { name: 'Code' } });
      expect(code?.label()).toBe('Code');

      const twin = entities.resolve('acme.Customer', 'Name2');
      expect(twin?.end).toMatchObject({ kind: 'value', property: { name: 'Name2' } });
      expect(twin?.label()).toBe('Name (ع)');

      const group = entities.resolve('acme.Customer', 'Name');
      expect(group?.end.kind).toBe('text');
      expect(group?.end.kind === 'text' && group.end.slots.map((slot) => slot.name)).toEqual(['Name', 'Name2']);
      expect(group?.label()).toBe('Name');

      const currency = entities.resolve('acme.Customer', 'Currency');
      expect(currency?.end).toMatchObject({ kind: 'navigation', navigation: { target: 'acme.Currency' } });
      expect(currency?.fkPath).toBe('CurrencyId');
    });

    it('reads a group by its name when no property has that name, and each slot by its own', async () => {
      const { entities } = await tmEntityRig({ languages: 2, chunk: tmNumberedSlots(tmTestEntities().chunk) });

      for (const key of ['Name', 'name', 'CreatedBy.Name']) {
        const group = entities.resolve('acme.Customer', key)!;
        expect(group.end.kind === 'text' && group.end.slots.map((slot) => slot.name), key).toEqual(['Name1', 'Name2']);
      }
      expect(entities.resolve('acme.Customer', 'Name')!.label()).toBe('Name');
      expect(entities.resolve('acme.Customer', 'Name1')!.end.kind).toBe('value');
      expect(entities.resolve('acme.Customer', 'Name1')!.label()).toBe('Name (En)');
      expect(entities.resolve('acme.Customer', 'Name3')).toBeNull();
    });

    it('reads a path through navigations, with a slash label and the foreign key’s path', async () => {
      const { entities } = await tmEntityRig();

      const parent = entities.resolve('test.Center', 'Parent.Parent');
      expect(parent?.steps.map((step) => step.name)).toEqual(['Parent']);
      expect(parent?.entity).toBe('test.Center');
      expect(parent?.fkPath).toBe('Parent.ParentId');
      expect(parent?.label()).toBe('Parent / Parent');

      const code = entities.resolve('acme.Customer', 'Currency.Code');
      expect(code?.root).toBe('acme.Customer');
      expect(code?.entity).toBe('acme.Currency');
      expect(code?.label()).toBe('Currency / Code');
    });

    it('reads a blob navigation as an image or a file end', async () => {
      const { entities } = await tmEntityRig();

      const image = entities.resolve('acme.Customer', 'Image');
      expect(image?.end.kind).toBe('image');
      expect(image?.end.kind === 'image' && image.end.policy.image).not.toBeNull();
      expect(image?.fkPath).toBe('ImageId');

      const file = entities.resolve('core.OutgoingEmailAttachment', 'File');
      expect(file?.end.kind).toBe('file');
      expect(file?.end.kind === 'file' && file.end.policy.image).toBeNull();
    });

    it.each([
      ['acme.Customer', 'Nope'],
      ['acme.Customer', 'Code.Length'],
      ['acme.Customer', 'Currency.Nope'],
      ['acme.Customer', 'Name3'],
      ['acme.Customer', ''],
      ['acme.Ghost', 'Code'],
    ])('returns null for %s %s, which does not resolve', async (root, key) => {
      const { entities } = await tmEntityRig({ languages: 2 });
      expect(entities.resolve(root, key)).toBeNull();
    });
  });
});
