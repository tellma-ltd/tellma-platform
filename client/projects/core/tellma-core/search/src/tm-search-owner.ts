// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TmEntities, type TmEntityDescriptor, type TmId, type TmPlanRow, type TmTenantUrls } from '@tellma/core';

// Where a drill-through list's child row opens (spec 0030 §17, spec 0034
// §8.3): a child entity has no details page of its own, so its row opens
// its top-level owner on the row. A child row opens its owner with the row
// as the child in view; a grandchild row opens its top-level owner on the
// intermediate child it sits under. The list reads each owner's key beside
// the shown columns, so a row knows the records it opens.

/** How a child entity's rows reach their top-level owner. */
export interface TmSearchOwner {
  /** The top-level owner's entity, such as `sales.Invoice`. */
  readonly entity: string;
  /** The owner's collection the level-one child sits in, such as `Lines`. */
  readonly collection: string;
  /** The path of the top-level owner's key, such as `InvoiceId` or `Line.InvoiceId`. */
  readonly ownerKey: string;
  /** The path of the level-one child's id, such as `LineId`; `null` when the row is that child itself. */
  readonly childKey: string | null;
}

/** The deepest chain of owners followed, which guards against metadata that loops. */
const MAX_DEPTH = 8;

/**
 * How a child entity's rows reach their top-level owner: up the chain of
 * owners, each level's key read through the navigations below it.
 *
 * @param descriptor - The entity's descriptor.
 * @param entities - The entities, which describe each owner.
 * @returns The way up, or `null` for an entity that is no child, or a chain the metadata does not close.
 */
export function tmSearchOwnerOf(descriptor: TmEntityDescriptor, entities: TmEntities): TmSearchOwner | null {
  let current = descriptor;
  let prefix = '';
  let childKey: string | null = null;
  for (let depth = 0; depth < MAX_DEPTH && current.owner !== undefined; depth++) {
    const owner = current.owner;
    const navigation = current.navigation(owner.navigation);
    if (navigation === undefined || entities.summary(owner.entity) === undefined) {
      return null;
    }
    const key = `${prefix}${navigation.foreignKey}`;
    const above = entities.get(owner.entity);
    if (above.owner === undefined) {
      return { entity: above.name, collection: owner.collection, ownerKey: key, childKey };
    }
    // One level up: the owner's own id is the next level's child id.
    childKey = key;
    prefix = `${prefix}${navigation.name}.`;
    current = above;
  }
  return null;
}

/**
 * The paths a drill-through list reads beside its shown columns so its
 * child rows can open their top-level owner: the owner's key, and for a
 * grandchild the intermediate child's.
 *
 * @param descriptor - The entity's descriptor.
 * @param entities - The entities.
 * @returns The paths; none for an entity that is no child.
 */
export function tmSearchOwnerPaths(descriptor: TmEntityDescriptor, entities: TmEntities): readonly string[] {
  const owner = descriptor.owner === undefined ? null : tmSearchOwnerOf(descriptor, entities);
  return owner === null ? [] : owner.childKey === null ? [owner.ownerKey] : [owner.ownerKey, owner.childKey];
}

/**
 * The details URL a child row opens: its top-level owner's, with the
 * level-one child in view.
 *
 * @param owner - The way up.
 * @param row - The row.
 * @param urls - The page's tenant's URLs.
 * @returns The URL, or `null` when the row does not carry its owner's key.
 */
export function tmSearchOwnerTarget(owner: TmSearchOwner, row: TmPlanRow, urls: TmTenantUrls): string | null {
  const ownerId = row.get(owner.ownerKey);
  const childId = owner.childKey === null ? row.id : row.get(owner.childKey);
  const id = (value: unknown): value is TmId => typeof value === 'number' || (typeof value === 'string' && value !== '');
  return id(ownerId) && id(childId) ? urls.details(owner.entity, ownerId, { collection: owner.collection, id: childId }) : null;
}
