// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';
import { TM_ATTENTION_STRINGS_AR } from '@tellma/locale-ar/attention-strings';

import { TM_ATTENTION_CELLS_STRINGS_EN } from './tm-attention-cells-strings';
import { TM_JOB_DETAILS_STRINGS_EN } from './tm-job-details-strings';

// The attention cells' and the job details page's strings against the
// Arabic pack's parts for them: a key the pack lacks falls back to English
// mid-page, and an argument it drops or invents deletes a value from the
// sentence or renders empty text.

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
 * The arguments a message names, sorted.
 *
 * @param message - The message.
 * @returns The names.
 */
function argumentsOf(message: string | undefined): string[] {
  return [...(message ?? '').matchAll(/\{(\w+)/g)].map(([, name]) => name!).sort();
}

describe("the attention cells' and the job details page's strings", () => {
  for (const [scope, english] of [
    ['attentionCells', TM_ATTENTION_CELLS_STRINGS_EN],
    ['attentionJob', TM_JOB_DETAILS_STRINGS_EN],
  ] as const) {
    it(`have their Arabic under the same keys in ${scope}, each message with the English arguments`, () => {
      const en = messages({ [scope]: english });
      const ar = new Map([...messages(TM_ATTENTION_STRINGS_AR)].filter(([path]) => path.startsWith(`${scope}.`)));

      expect([...ar.keys()].sort()).toEqual([...en.keys()].sort());
      for (const [path, message] of en) {
        const names = argumentsOf(ar.get(path)).filter((name) => name !== 'gender');
        expect({ path, names }).toEqual({ path, names: argumentsOf(message) });
      }
    });
  }
});
