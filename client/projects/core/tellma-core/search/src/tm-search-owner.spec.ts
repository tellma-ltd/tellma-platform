// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmEntities, TmEntityDescriptor, TmPlanRow, TmTenantUrls } from '@tellma/core';

import { tmSearchOwnerOf, tmSearchOwnerPaths, tmSearchOwnerTarget } from './tm-search-owner';

// How a drill-through list's child rows reach their top-level owner, over
// a sales invoice, its lines and the lines' allocations: a child opens its
// invoice on itself, a grandchild opens the invoice on the line it sits
// under, and metadata that does not close leaves the rows without a target.

/** An entity in the fake model: its owner, through which navigation and into which collection. */
interface TmFakeEntity {
  /** The owner, or none for a top-level entity. */
  readonly owner?: { readonly entity: string; readonly navigation: string; readonly collection: string };
  /** The navigations, by name, with their foreign keys. */
  readonly navigations?: Readonly<Record<string, string>>;
}

/** The fake model: an invoice, its lines, the lines' allocations, and an orphan whose owner is not described. */
const MODEL: Readonly<Record<string, TmFakeEntity>> = {
  'sales.Invoice': {},
  'sales.InvoiceLine': { owner: { entity: 'sales.Invoice', navigation: 'Invoice', collection: 'Lines' }, navigations: { Invoice: 'InvoiceId' } },
  'sales.LineAllocation': { owner: { entity: 'sales.InvoiceLine', navigation: 'Line', collection: 'Allocations' }, navigations: { Line: 'LineId' } },
  'sales.Orphan': { owner: { entity: 'sales.Gone', navigation: 'Gone', collection: 'Orphans' }, navigations: { Gone: 'GoneId' } },
};

/**
 * The fake model's descriptor of an entity.
 *
 * @param name - The entity's name.
 * @returns The descriptor, as far as the owner chain reads it.
 */
function descriptor(name: string): TmEntityDescriptor {
  const entity = MODEL[name]!;
  return {
    name,
    owner: entity.owner,
    navigation: (navigation: string) => {
      const foreignKey = entity.navigations?.[navigation];
      return foreignKey === undefined ? undefined : { name: navigation, foreignKey };
    },
  } as unknown as TmEntityDescriptor;
}

/** The fake model's entities. */
const ENTITIES = {
  summary: (name: string) => (name in MODEL ? { name } : undefined),
  get: (name: string) => descriptor(name),
} as unknown as TmEntities;

/**
 * A row with an id and the values at its paths.
 *
 * @param id - The row's id.
 * @param values - The values, by path.
 * @returns The row.
 */
function row(id: number, values: Readonly<Record<string, unknown>>): TmPlanRow {
  return { id, get: (path: string) => values[path] } as unknown as TmPlanRow;
}

/** Tenant URLs that print a details URL with its child. */
const URLS = {
  details: (entity: string, id: unknown, child?: { readonly collection: string; readonly id: unknown }) =>
    `/17/${entity}/${String(id)}${child ? `?child=${child.collection}:${String(child.id)}` : ''}`,
} as unknown as TmTenantUrls;

describe('the owner of a drill-through list’s child rows', () => {
  it('opens a child’s owner on the row itself', () => {
    const owner = tmSearchOwnerOf(descriptor('sales.InvoiceLine'), ENTITIES)!;
    expect(owner).toEqual({ entity: 'sales.Invoice', collection: 'Lines', ownerKey: 'InvoiceId', childKey: null });
    expect(tmSearchOwnerPaths(descriptor('sales.InvoiceLine'), ENTITIES)).toEqual(['InvoiceId']);
    expect(tmSearchOwnerTarget(owner, row(42, { InvoiceId: 7 }), URLS)).toBe('/17/sales.Invoice/7?child=Lines:42');
  });

  it('opens a grandchild’s top-level owner on the line it sits under', () => {
    const owner = tmSearchOwnerOf(descriptor('sales.LineAllocation'), ENTITIES)!;
    expect(owner).toEqual({ entity: 'sales.Invoice', collection: 'Lines', ownerKey: 'Line.InvoiceId', childKey: 'LineId' });
    expect(tmSearchOwnerPaths(descriptor('sales.LineAllocation'), ENTITIES)).toEqual(['Line.InvoiceId', 'LineId']);
    expect(tmSearchOwnerTarget(owner, row(900, { 'Line.InvoiceId': 7, LineId: 42 }), URLS)).toBe('/17/sales.Invoice/7?child=Lines:42');
  });

  it('gives no way up for a top-level entity or an owner the model does not describe, and no target without the keys', () => {
    expect(tmSearchOwnerOf(descriptor('sales.Invoice'), ENTITIES)).toBeNull();
    expect(tmSearchOwnerPaths(descriptor('sales.Invoice'), ENTITIES)).toEqual([]);
    expect(tmSearchOwnerOf(descriptor('sales.Orphan'), ENTITIES)).toBeNull();
    const owner = tmSearchOwnerOf(descriptor('sales.LineAllocation'), ENTITIES)!;
    expect(tmSearchOwnerTarget(owner, row(900, { 'Line.InvoiceId': null, LineId: 42 }), URLS)).toBeNull();
  });
});
