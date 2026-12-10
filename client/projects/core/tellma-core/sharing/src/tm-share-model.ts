// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmId, TmJson } from '@tellma/core';

import type { TmPublishArguments, TmShareAccess, TmShareArguments, TmShareList } from './tm-sharing-wire';

// The share dialog's staged grants and the two calls a save sends (spec
// 0034 §10.4): the grants as the server holds them and as the dialog
// stages them, each a map by grantee, and the difference between the two as
// at most one `share`, when the user grants changed, and at most one
// `publish`, when the role grants or the Everyone grant changed.

/** A row's grants by grantee: the users', the roles', and the Everyone grant. */
export interface TmShareGrants {
  /** The user grants, by user id. */
  readonly users: ReadonlyMap<number, TmShareAccess>;
  /** The role grants, by role id. */
  readonly roles: ReadonlyMap<number, TmShareAccess>;
  /** Whether the Everyone grant is on. */
  readonly everyone: boolean;
}

/** No grants. */
export const TM_NO_GRANTS: TmShareGrants = { users: new Map(), roles: new Map(), everyone: false };

/**
 * A row's entry of the `shares` extra; a row it has no entry for holds no
 * grants the caller may see.
 *
 * @param extras - The read's extras.
 * @param id - The row's id.
 * @returns The entry, or `undefined`.
 */
export function tmShareListOf(extras: Readonly<Record<string, TmJson>> | undefined, id: TmId): TmShareList | undefined {
  const lists = extras?.['shares'];
  return Array.isArray(lists) ? (lists as unknown as readonly TmShareList[]).find((list) => String(list?.id) === String(id)) : undefined;
}

/**
 * The grants of a `shares` entry, by grantee.
 *
 * @param list - The entry; none holds no grants.
 * @returns The grants.
 */
export function tmShareGrantsOf(list: TmShareList | undefined): TmShareGrants {
  const users = new Map<number, TmShareAccess>();
  const roles = new Map<number, TmShareAccess>();
  let everyone = false;
  for (const grant of list?.grants ?? []) {
    if (grant.userId !== undefined && grant.userId !== null) {
      users.set(grant.userId, grant.access);
    } else if (grant.roleId !== undefined && grant.roleId !== null) {
      roles.set(grant.roleId, grant.access);
    } else {
      // The share row that names neither a user nor a role.
      everyone = true;
    }
  }
  return { users, roles, everyone };
}

/**
 * The grants that differ between two maps: those set anew or to another
 * access, and those removed.
 *
 * @param from - The grants as the server holds them.
 * @param to - The grants as the dialog stages them.
 * @returns What to set and what to remove, each empty when nothing differs.
 */
function changes(from: ReadonlyMap<number, TmShareAccess>, to: ReadonlyMap<number, TmShareAccess>): { readonly set: [number, TmShareAccess][]; readonly remove: number[] } {
  return {
    set: [...to].filter(([id, access]) => from.get(id) !== access),
    remove: [...from.keys()].filter((id) => !to.has(id)),
  };
}

/**
 * The `share` call a save sends: the user grants set anew or to another
 * access, and the users whose grants go.
 *
 * @param from - The grants as the server holds them.
 * @param to - The grants as the dialog stages them.
 * @returns The arguments; `null` when the user grants did not change.
 */
export function tmShareArguments(from: TmShareGrants, to: TmShareGrants): TmShareArguments | null {
  const { set, remove } = changes(from.users, to.users);
  if (set.length === 0 && remove.length === 0) {
    return null;
  }
  return {
    ...(set.length > 0 && { set: set.map(([userId, access]) => ({ userId, access })) }),
    ...(remove.length > 0 && { remove }),
  };
}

/**
 * The `publish` call a save sends: the role grants set anew or to another
 * access, the roles whose grants go, and the Everyone grant when it was
 * switched.
 *
 * @param from - The grants as the server holds them.
 * @param to - The grants as the dialog stages them.
 * @returns The arguments; `null` when neither the role grants nor the Everyone grant changed.
 */
export function tmPublishArguments(from: TmShareGrants, to: TmShareGrants): TmPublishArguments | null {
  const { set, remove } = changes(from.roles, to.roles);
  const everyone = from.everyone !== to.everyone;
  if (set.length === 0 && remove.length === 0 && !everyone) {
    return null;
  }
  return {
    ...(set.length > 0 && { set: set.map(([roleId, access]) => ({ roleId, access })) }),
    ...(remove.length > 0 && { remove }),
    ...(everyone && { everyone: to.everyone }),
  };
}

/**
 * A count's bucket as the telemetry reports it.
 *
 * @param count - The count.
 * @returns `0`, `1`, `2-5` or `6+`.
 */
export function tmShareBucket(count: number): string {
  return count <= 1 ? String(count) : count <= 5 ? '2-5' : '6+';
}
