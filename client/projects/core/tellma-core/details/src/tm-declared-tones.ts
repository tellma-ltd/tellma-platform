// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmBadgeTones, TmEntities, TmEntityDeclarationInput } from '@tellma/core';

// An enum shows as text unless the entity's declaration lists it under
// `badges`, as a state or a status is: a details page's field then shows it
// as a badge in its tone, as the search page's grids and tiles do. The declaration's paths match in any case, as the search page
// matches its columns' keys.

/**
 * The badge tones the entity's declaration gives a path, matched in any case.
 *
 * @param entities - The entity registry.
 * @param entity - The entity's name.
 * @param path - The path, as a field or a column names it.
 * @returns The tones by value, or `null` when the path shows as text.
 *
 * @example
 * ```ts
 * ɵtmDeclaredTones(entities, 'core.User', 'State'); // { New: 'neutral', Invited: 'info', Joined: 'success' }
 * ```
 */
export function ɵtmDeclaredTones(entities: TmEntities, entity: string, path: string): TmBadgeTones | null {
  // The registry keeps the merged declaration untyped; the members read here are the declaration input's.
  const declaration = (entities.declaration(entity) ?? {}) as Partial<TmEntityDeclarationInput<string>>;
  const badges: Readonly<Record<string, TmBadgeTones | undefined>> = declaration.badges ?? {};
  const folded = path.toLowerCase();
  const declared = Object.keys(badges).find((key) => key.toLowerCase() === folded);
  return declared === undefined ? null : (badges[declared] ?? null);
}
