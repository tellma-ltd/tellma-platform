// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmJson, TmJsonObject } from '@tellma/core';

// Readers of the import endpoints' JSON (spec 0019 §2.3, §11.3), which the
// import dialog and its check step share: each takes a member as the wire
// may write it and answers a value of one type, never throwing.

/**
 * A text member, or `null` when it is missing or not a text. Internal.
 *
 * @param value - The value.
 * @returns The text.
 */
export function ɵtmImportText(value: TmJson | undefined): string | null {
  return typeof value === 'string' ? value : null;
}

/**
 * The objects of a JSON array member, or none when it is not an array. Internal.
 *
 * @param value - The value.
 * @returns The array's objects.
 */
export function ɵtmImportItems(value: TmJson | undefined): readonly TmJsonObject[] {
  return Array.isArray(value) ? value.filter((item): item is TmJsonObject => item !== null && typeof item === 'object' && !Array.isArray(item)) : [];
}

/**
 * The texts of a JSON array member. Internal.
 *
 * @param value - The value.
 * @returns The texts.
 */
export function ɵtmImportTexts(value: TmJson | undefined): readonly string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

/**
 * A count, which the wire may write as a number or, for a long, as its
 * decimal text. Internal.
 *
 * @param value - The value.
 * @returns The count; `0` when it is not one.
 */
export function ɵtmImportCount(value: TmJson | undefined): number {
  const count = Number(value);
  return Number.isFinite(count) ? count : 0;
}
