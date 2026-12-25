// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject } from '@angular/core';
import { type TmJson, type TmJsonObject, type TmProblemError, TmServerText } from '@tellma/core';

// Readers of an import's errors and warnings (spec 0019 §2.3, §11.3), which
// the result view shares with the search page's import dialog and its check
// step: the same items, whether they come from an inspection, a refusal, an
// outcome or a background import's stored result.

/**
 * The objects of a JSON array member, or none when it is not an array.
 * Internal: the import dialog and its check step read their answers with it.
 *
 * @param value - The value.
 * @returns The array's objects.
 */
export function ɵtmImportItems(value: TmJson | undefined): readonly TmJsonObject[] {
  return Array.isArray(value) ? value.filter((item): item is TmJsonObject => item !== null && typeof item === 'object' && !Array.isArray(item)) : [];
}

/**
 * A column as a line names it: its letter with its header in brackets, or
 * the one of them there is. Internal: the import dialog's check step labels
 * its columns, and the paths they import into, with it.
 *
 * @param name - The column's letter, or the path it imports into.
 * @param detail - The column's header, or the path's language; empty or `null` for none.
 * @returns The text; empty when there is neither.
 */
export function ɵtmImportColumn(name: string, detail: string | null): string {
  return name && detail ? `${name} (${detail})` : name || (detail ?? '');
}

/**
 * What words an error or a warning: with the server's text when it rendered
 * one, else with its code's message from the server packs in the active
 * language. Internal: the import dialog's check step words its warnings
 * with it. Call it in an injection context.
 *
 * @returns A function of the error or the warning, and of the entity whose
 * own texts come first (none when omitted), that answers the message.
 */
export function ɵtmImportMessages(): (item: TmJsonObject, entity?: string) => string {
  const serverText = inject(TmServerText);
  return (item, entity) => {
    const { message } = item;
    if (typeof message === 'string' && message !== '') {
      return message;
    }
    const code = typeof item['code'] === 'string' ? item['code'] : '';
    return serverText.error({ ...item, code, message: code } as TmProblemError, entity)();
  };
}
