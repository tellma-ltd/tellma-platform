// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmEntityDescriptor, TmId, TmJsonObject, TmPropertyDescriptor } from '@tellma/core';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmDetailsAt, tmDetailsBlobPaths, tmDetailsKept, type TmDetailsUnkeptCell, tmDetailsWithout } from './tm-details-draft';
import { tmDetailsDraftNotice, tmDetailsReconcile } from './tm-details-resume';

// A restored draft's pure rules over the recorded entity model: the
// reconcile that carries a draft over a changed write contract, the notice
// it shows, the blob paths whose staged uploads come back with it, and the
// secrets a draft leaves out.

/**
 * A descriptor whose properties are rewritten.
 *
 * @param descriptor - The descriptor.
 * @param rewrite - Rewrites one property, or drops it with `null`.
 * @returns The descriptor, its properties rewritten.
 */
function rewriting(descriptor: TmEntityDescriptor, rewrite: (property: TmPropertyDescriptor) => TmPropertyDescriptor | null): TmEntityDescriptor {
  const properties = descriptor.properties.map(rewrite).filter((property) => property !== null);
  return Object.create(descriptor, { properties: { value: properties } }) as TmEntityDescriptor;
}

/** The server's copy of a customer, as the fresh read returns it. */
function fresh(): TmJsonObject {
  return {
    id: 5,
    code: 'C-005',
    name1: 'Al Noor Trading',
    customerType: 'Retail',
    creditLimit: '1500.00',
    imageId: null,
    isActive: true,
    modifiedAt: '2026-11-03T08:00:00.0000000+00:00',
    contacts: [
      { id: 11, customerId: 5, name: 'Huda', email: 'huda@example.com' },
      { id: 12, customerId: 5, name: 'Omar', email: null },
    ],
  };
}

/** A draft of the customer: renamed, a contact edited and one added, under an older stamp. */
function draft(): TmJsonObject {
  return {
    ...fresh(),
    name1: 'Al Noor Trading LLC',
    isActive: false,
    modifiedAt: '2026-11-02T08:00:00.0000000+00:00',
    contacts: [
      { id: 11, customerId: 5, name: 'Huda Saleh', email: 'huda@example.com' },
      { id: 12, customerId: 5, name: 'Omar', email: null },
      { id: -1, name: 'Sara', email: null },
    ],
  };
}

describe('the draft rules', () => {
  let rig: TmEntityRig;
  let customer: TmEntityDescriptor;
  const child = (name: string): TmEntityDescriptor | undefined => rig.entities.get(name);
  const values = (name: string): readonly string[] | undefined => (name === 'acme.CustomerType' ? ['Retail', 'Wholesale'] : undefined);

  beforeEach(async () => {
    rig = await tmEntityRig();
    customer = rig.entities.get('acme.Customer');
  });

  describe('the reconcile', () => {
    it("carries the client's changes over a contract of the same shape, and takes the server's members from the fresh read", () => {
      const { model, dropped } = tmDetailsReconcile(draft(), fresh(), customer, child, values);

      expect(dropped).toBe(0);
      expect(model).toMatchObject({ name1: 'Al Noor Trading LLC', code: 'C-005', isActive: true, modifiedAt: '2026-11-03T08:00:00.0000000+00:00' });
      expect(model['contacts']).toEqual([
        { id: 11, customerId: 5, name: 'Huda Saleh', email: 'huda@example.com' },
        { id: 12, customerId: 5, name: 'Omar', email: null },
        { id: -1, name: 'Sara', email: null },
      ]);
    });

    it('takes a member a draft does not carry from the fill, counting nothing dropped', () => {
      const partial = Object.fromEntries(Object.entries(draft()).filter(([member]) => member !== 'name1'));

      const { model, dropped } = tmDetailsReconcile(partial, { ...fresh(), name1: 'Al Noor Holdings' }, customer, child, values);

      expect([model['name1'], model['code'], dropped]).toEqual(['Al Noor Holdings', 'C-005', 0]);
    });

    it('drops a member the running build renamed, and takes the new one from the fill', () => {
      const renamed = rewriting(customer, (property) => (property.json === 'code' ? { ...property, json: 'reference' } : property));
      const stored = { ...draft(), code: 'C-005-X' };

      const { model, dropped } = tmDetailsReconcile(stored, { ...fresh(), reference: 'C-005' }, renamed, child, values);

      expect(model['reference']).toBe('C-005');
      expect(model).not.toHaveProperty('code');
      expect(dropped).toBe(1);
    });

    it("drops a value whose member changed kind, keeping the fill's", () => {
      const changed = rewriting(customer, (property) => (property.json === 'creditLimit' ? { ...property, type: 'float' } : property));
      const stored = { ...draft(), creditLimit: '2000.00' };

      const { model, dropped } = tmDetailsReconcile(stored, { ...fresh(), creditLimit: 1500 }, changed, child, values);

      expect(model['creditLimit']).toBe(1500);
      expect(dropped).toBe(1);
    });

    it('drops an enum value the running build no longer has', () => {
      const stored = { ...draft(), customerType: 'Corporate' };

      const { model, dropped } = tmDetailsReconcile(stored, fresh(), customer, child, values);

      expect(model['customerType']).toBe('Retail');
      expect(dropped).toBe(1);
    });

    it('counts nothing for a value that did not fit but equals the fill, or an empty value the fill leaves empty', () => {
      const stored = { ...draft(), customerType: 'Retail', imageId: null };
      const strict = rewriting(customer, (property) => (property.json === 'imageId' ? { ...property, nullable: false } : property));

      expect(tmDetailsReconcile(stored, fresh(), strict, child, () => [])).toMatchObject({ dropped: 0 });
    });

    it('drops every row of a collection the running build renamed, and fills the new one from the fresh read', () => {
      const [contacts] = customer.children;
      const renamed = Object.create(customer, { children: { value: [{ ...contacts!, json: 'people' }] } }) as TmEntityDescriptor;
      const people = fresh()['contacts'];

      const { model, dropped } = tmDetailsReconcile(draft(), { ...fresh(), people }, renamed, child, values);

      expect(model['people']).toEqual(people);
      expect(model).not.toHaveProperty('contacts');
      expect(dropped).toBe(3);
    });

    it('drops an edited row the server deleted since, and keeps a new row under its own id', () => {
      const server = { ...fresh(), contacts: [{ id: 12, customerId: 5, name: 'Omar', email: null }] };

      const { model, dropped } = tmDetailsReconcile(draft(), server, customer, child, values);

      expect(model['contacts']).toEqual([
        { id: 12, customerId: 5, name: 'Omar', email: null },
        { id: -1, name: 'Sara', email: null },
      ]);
      expect(dropped).toBe(1);
    });
  });

  describe('the notice', () => {
    it('says first that a save may have finished, then what a reconcile dropped, then that the server changed the record', () => {
      expect(tmDetailsDraftNotice({ saving: true, reconciled: true, dropped: 2, changed: true })).toEqual([{ key: 'saving' }]);
      expect(tmDetailsDraftNotice({ saving: false, reconciled: true, dropped: 2, changed: true })).toEqual([
        { key: 'updated' },
        { key: 'dropped', args: { count: 2 } },
      ]);
      expect(tmDetailsDraftNotice({ saving: false, reconciled: true, dropped: 0, changed: true })).toEqual([{ key: 'updated' }]);
      expect(tmDetailsDraftNotice({ saving: false, reconciled: false, dropped: 0, changed: true })).toEqual([{ key: 'changed' }]);
      expect(tmDetailsDraftNotice({ saving: false, reconciled: false, dropped: 0, changed: false })).toEqual([{ key: 'restored' }]);
    });

    it('adds after any version that the secrets the edit changed must be entered again', () => {
      expect(tmDetailsDraftNotice({ saving: false, reconciled: false, dropped: 0, changed: false, withheld: true })).toEqual([{ key: 'restored' }, { key: 'withheld' }]);
      expect(tmDetailsDraftNotice({ saving: true, reconciled: false, dropped: 0, changed: false, withheld: true })).toEqual([{ key: 'saving' }, { key: 'withheld' }]);
      expect(tmDetailsDraftNotice({ saving: false, reconciled: true, dropped: 1, changed: false, withheld: true })).toEqual([
        { key: 'updated' },
        { key: 'dropped', args: { count: 1 } },
        { key: 'withheld' },
      ]);
      expect(tmDetailsDraftNotice({ saving: false, reconciled: false, dropped: 0, changed: true, withheld: false })).toEqual([{ key: 'changed' }]);
    });
  });

  it('says after any version how many cells held text the draft did not keep, counted with what a reconcile dropped', () => {
    const facts = { saving: false, reconciled: false, dropped: 0, changed: false };
    expect(tmDetailsDraftNotice({ ...facts, unkept: 1 })).toEqual([{ key: 'restored' }, { key: 'dropped', args: { count: 1 } }]);
    expect(tmDetailsDraftNotice({ ...facts, saving: true, unkept: 2, withheld: true })).toEqual([{ key: 'saving' }, { key: 'dropped', args: { count: 2 } }, { key: 'withheld' }]);
    expect(tmDetailsDraftNotice({ ...facts, reconciled: true, dropped: 2, unkept: 1 })).toEqual([{ key: 'updated' }, { key: 'dropped', args: { count: 3 } }]);
  });

  describe('the cells whose text is not kept', () => {
    const base: TmJsonObject = { id: 5, contacts: [{ id: 105, amount: '12.50' }, { id: 106 }] };
    const cell = (rowId: number | string): TmDetailsUnkeptCell => ({ json: 'contacts', rowId: rowId as TmId, column: 'amount' });

    it("take their base values back in a stored row; a new row's stay as they are, and every other value too", () => {
      const model: TmJsonObject = { id: 5, name1: 'Renamed', contacts: [{ id: 'new-1', amount: null }, { id: 105, amount: null, name: 'Huda' }, { id: 106, amount: null }] };
      expect(tmDetailsKept(model, base, ['new-1', 105, 106].map(cell))).toEqual({
        id: 5,
        name1: 'Renamed',
        contacts: [{ id: 'new-1', amount: null }, { id: 105, amount: '12.50', name: 'Huda' }, { id: 106, amount: null }],
      });
    });

    it('stay as they are where nothing is stored: a new record, or a row that was removed since', () => {
      const model: TmJsonObject = { contacts: [{ id: 'new-1', amount: null }] };
      expect(tmDetailsKept(model, null, [cell('new-1')])).toEqual(model);
      expect(tmDetailsKept(model, base, [cell(105)])).toEqual(model);
    });
  });

  describe('the blob paths', () => {
    it("lists the record's blob members that hold an id, as text", () => {
      expect(tmDetailsBlobPaths({ ...fresh(), imageId: 71 }, customer, child)).toEqual([{ path: 'imageId', id: '71' }]);
      expect(tmDetailsBlobPaths(fresh(), customer, child)).toEqual([]);
    });
  });

  describe('the values a draft leaves out', () => {
    it('drops a member by its dotted path, a member whose name holds dots whole, and leaves the rest as it was', () => {
      const model = { name1: 'Acme', entries: { 'acme.integration.marminApiKey': 'sk-new', 'acme.invoicing.prefix': 'SI-' }, contact: { token: 't' } };
      expect(tmDetailsWithout(model, ['entries.acme.integration.marminApiKey', 'contact.token'])).toEqual({
        name1: 'Acme',
        entries: { 'acme.invoicing.prefix': 'SI-' },
        contact: {},
      });
      expect(tmDetailsWithout(model, ['entries.acme.sales.missing', 'name1.first', 'absent'])).toBe(model);
      expect(model.entries['acme.integration.marminApiKey']).toBe('sk-new');
    });

    it('reads a member by the same paths', () => {
      const model = { name1: 'Acme', entries: { 'acme.integration.marminApiKey': 'sk-new' }, contact: { token: 't' } };
      expect(tmDetailsAt(model, 'entries.acme.integration.marminApiKey')).toBe('sk-new');
      expect(tmDetailsAt(model, 'contact.token')).toBe('t');
      expect(tmDetailsAt(model, 'entries.acme.sales.missing')).toBeUndefined();
      expect(tmDetailsAt(model, 'name1.first')).toBeUndefined();
    });
  });
});
