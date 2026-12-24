// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';
import { TM_SHELL_STRINGS_AR } from '@tellma/locale-ar/shell-strings';
import { TM_STUDIO_STRINGS_AR } from '@tellma/locale-ar/studio-strings';

import { TM_STUDIO_STRINGS_EN } from './tm-report-studio-strings';

// The studio's strings against the Arabic pack's part for them: a key the
// pack lacks falls back to English mid-studio, and an argument it drops or
// invents deletes a value from the sentence or renders empty text. The
// page's title, which the primary carries for the route, is the scope's too.

/**
 * Each message of a string tree by its dotted key path.
 *
 * @param tree - The tree.
 * @param prefix - The path so far.
 * @returns The messages, by path.
 */
function messages(tree: TmStringTree, prefix = ''): Map<string, string> {
  const found = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = `${prefix}${key}`;
    if (typeof value === 'string') {
      found.set(path, value);
    } else {
      for (const [inner, message] of messages(value, `${path}.`)) {
        found.set(inner, message);
      }
    }
  }
  return found;
}

/**
 * The arguments a message names, sorted and without repeats.
 *
 * @param message - The message.
 * @returns The names.
 */
function argumentsOf(message: string | undefined): string[] {
  // An argument opens a placeholder or a plural: a case's text, such as "{No new values…}", is no argument.
  return [...new Set([...(message ?? '').matchAll(/\{(\w+)\s*[,}]/g)].map(([, name]) => name!))].sort();
}

describe("the report studio's strings", () => {
  it('have their Arabic under the same keys, each message with the English arguments', () => {
    const english = messages(TM_STUDIO_STRINGS_EN);
    // The page's title and the Preview action, which show before the studio loads, are in the shell's table.
    const arabic = messages({ ...(TM_SHELL_STRINGS_AR['studio'] as TmStringTree), ...(TM_STUDIO_STRINGS_AR['studio'] as TmStringTree) });

    expect([...arabic.keys()].sort()).toEqual([...english.keys()].sort());
    for (const [path, message] of english) {
      expect({ path, names: argumentsOf(arabic.get(path)) }).toEqual({ path, names: argumentsOf(message) });
    }
  });
});
