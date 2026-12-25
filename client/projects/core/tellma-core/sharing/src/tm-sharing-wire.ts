// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmJsonObject } from '@tellma/core';

// The sharing wire shapes the dialogs read and send (spec 0033 §5, §6), in
// camelCase as the server writes them: a shareable row's `shares` extra, its
// audience, and the arguments of its `share`, `publish` and `transfer`
// actions. They are the dialogs' own: no page outside this entry point reads
// them.

/** What a grant lets its grantees do. */
export type TmShareAccess = 'View' | 'Edit';

/** One grant of a shareable row, as its `shares` extra lists it; neither a user nor a role is the Everyone grant. */
export interface TmShareGrantView {
  /** The grant's id. */
  readonly id: number;
  /** The user a user grant names. */
  readonly userId?: number | null;
  /** The role a role grant names. */
  readonly roleId?: number | null;
  /** What the grant lets its grantees do. */
  readonly access: TmShareAccess;
  /** Who made the grant. */
  readonly sharedById: number;
  /** When the grant was made, an instant. */
  readonly sharedAt: string;
}

/** A shareable row's grants, one entry of its `shares` extra. */
export interface TmShareList {
  /** The row's id. */
  readonly id: number;
  /** Its grants: the user grants, then the role grants, then the Everyone grant. */
  readonly grants: readonly TmShareGrantView[];
}

/** What brings an audience user to a row, or what a grant is. */
export type TmAudienceReasonKind = 'Owner' | 'UserShare' | 'RoleShare' | 'Everyone' | 'Permission' | 'Through';

/** What a reason lets an audience user do. */
export type TmAudienceAccess = 'View' | 'Edit' | 'Owner';

/** One grant that can reach the row, with the audience users it reaches. */
export interface TmAudienceGrant {
  /** What the grant is. */
  readonly kind: TmAudienceReasonKind;
  /** The owner, or the user of a user grant. */
  readonly userId?: number | null;
  /** The role of a role grant or of a stored permission. */
  readonly roleId?: number | null;
  /** The stored permission. */
  readonly permissionId?: number | null;
  /** The row seen through. */
  readonly throughId?: number | null;
  /** What the grant lets its users do. */
  readonly access: TmAudienceAccess;
  /** The audience users it reaches: none for a deactivated user's grant or an inactive role's. */
  readonly members: number;
  /** Per data securable of the audience query, how many of those users lack it. */
  readonly cannotRead: readonly number[];
  /**
   * Whether the grant's filter reads the current user, or, for a row seen
   * through, one of that row's own grants' does. Such a grant confirms no
   * one, so its zero says nothing about who has access. Never set beside a
   * grant that reaches everyone, whose count leaves nobody out.
   */
  readonly dependsOnViewer: boolean;
}

/** One reason an audience user can see the row. */
export interface TmAudienceReason {
  /** What brings the user. */
  readonly kind: TmAudienceReasonKind;
  /** What it lets the user do. */
  readonly access: TmAudienceAccess;
  /** The role of a role grant or of a stored permission. */
  readonly roleId?: number | null;
  /** Who made a user, role or Everyone grant. */
  readonly sharedById?: number | null;
  /** When a user, role or Everyone grant was made. */
  readonly sharedAt?: string | null;
  /** The stored permission of a permission reason. */
  readonly permissionId?: number | null;
  /** Whether the stored permission carries a filter, which the row satisfies. */
  readonly filtered: boolean;
  /** The row seen through. */
  readonly throughId?: number | null;
}

/** One audience user, with every reason and the highest access. */
export interface TmAudienceMember {
  /** The user. */
  readonly userId: number;
  /** The highest access. */
  readonly access: TmAudienceAccess;
  /** Every reason. */
  readonly reasons: readonly TmAudienceReason[];
  /** The indexes of the data securables the user lacks. */
  readonly cannotRead: readonly number[];
}

/** Who can see a shareable row, and why, as its `audience` action answers. */
export interface TmShareAudience {
  /** The distinct audience users, exact. */
  readonly total: number;
  /** Whether `members` was cut short of `total`. */
  readonly capped: boolean;
  /** Per data securable, the audience users who lack it. */
  readonly cannotRead: readonly number[];
  /**
   * The data securables `cannotRead` and each member's and grant's indexes
   * point at, in order, so a reader names each count by its securable;
   * absent from a server that predates it.
   */
  readonly data?: readonly { readonly resource: string; readonly action: string }[];
  /** Each audience user; `null` unless the caller may read the roles. */
  readonly members?: readonly TmAudienceMember[] | null;
  /** One row per grant that can reach the row. */
  readonly grants: readonly TmAudienceGrant[];
  /** The users (with their kind) and roles the grants and members name, and the rows seen through, by entity. */
  readonly related: Readonly<Record<string, readonly TmJsonObject[]>>;
}

/** A user grant the `share` action sets. */
export interface TmUserGrant {
  /** The user. */
  readonly userId: number;
  /** The access. */
  readonly access: TmShareAccess;
}

/** A role grant the `publish` action sets. */
export interface TmRoleGrant {
  /** The role. */
  readonly roleId: number;
  /** The access. */
  readonly access: TmShareAccess;
}

/** The `share` action's arguments. */
export interface TmShareArguments {
  /** The user grants to add or change. */
  readonly set?: readonly TmUserGrant[];
  /** The users whose grants to remove. */
  readonly remove?: readonly number[];
}

/** The `publish` action's arguments. */
export interface TmPublishArguments {
  /** The role grants to add or change. */
  readonly set?: readonly TmRoleGrant[];
  /** The roles whose grants to remove. */
  readonly remove?: readonly number[];
  /** `true` adds the Everyone grant, `false` removes it; absent leaves it. */
  readonly everyone?: boolean;
}

/** The `transfer` action's arguments. */
export interface TmTransferArguments {
  /** The new owner. */
  readonly ownerId: number;
}
