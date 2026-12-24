// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject } from '@angular/core';
import { type SchemaPath, validate, type ValidationError } from '@angular/forms/signals';

import type { TmStringTree } from '../app/tm-app-config';
import type { TmEntityRules } from '../entity/tm-entity-declaration';
import { TmLocalization } from '../l10n/tm-localization';

// The JSON text check behind `tmJsonTextSchema` (spec 0032 §9), in a chunk of
// its own so Signal Forms stays out of the primary's first load: the details
// page loads it with the record's form, after the platform's rules.

/** The rule's English, under `tm.admin.json`, which loads with the rule. Every other language's is in its shared table. */
export const TM_JSON_TEXT_STRINGS_EN = { invalid: "This isn't valid JSON." } as const satisfies TmStringTree;

/**
 * The rules that refuse a member's text when `JSON.parse` refuses it. Empty
 * text is no value; a member the read holds as parsed JSON is valid.
 *
 * @param member - The member's wire name.
 * @returns The rules, which run in the form's injection context.
 */
export function tmJsonTextRules<T>(member: string): TmEntityRules<T> {
  return (path) => {
    // The message follows the active language, since the error reads it as it renders.
    const message = inject(TmLocalization).ɵtext('tm.admin.json.invalid', undefined, TM_JSON_TEXT_STRINGS_EN.invalid);
    const node = (path as unknown as Readonly<Record<string, SchemaPath<unknown>>>)[member]!;
    validate(node, ({ value }): ValidationError.WithoutFieldTree | undefined => {
      const text = value();
      if (typeof text !== 'string' || text.trim() === '') {
        return undefined;
      }
      try {
        JSON.parse(text);
        return undefined;
      } catch {
        return { kind: 'json', message: message() } as ValidationError.WithoutFieldTree;
      }
    });
  };
}
