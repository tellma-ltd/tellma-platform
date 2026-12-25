// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';
import { TM_REPORTS_STRINGS_AR } from '@tellma/locale-ar/reports-strings';

import { TM_REPORT_OUTPUT_STRINGS_EN } from './tm-report-output-strings';
import { TM_REPORT_PAGE_STRINGS_EN } from './tm-report-page-strings';
import { TM_REPORT_STRINGS_EN } from './tm-report-strings';
import { TM_REPORTS_PAGE_STRINGS_EN } from './tm-reports-page-strings';

// The report host's and the report pages' strings against the Arabic pack's part for them: a key
// the pack lacks falls back to English mid-page, and an argument it drops
// or invents deletes a value from the sentence or renders empty text.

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

describe("the report host's strings", () => {
  it.each([
    ['report', TM_REPORT_STRINGS_EN],
    ['reportOutput', TM_REPORT_OUTPUT_STRINGS_EN],
    ['reportPage', TM_REPORT_PAGE_STRINGS_EN],
    ['reportList', TM_REPORTS_PAGE_STRINGS_EN],
  ] as const)('have their Arabic under the same keys in %s, each message with the English arguments', (scope, strings) => {
    const english = messages(strings);
    const arabic = messages(TM_REPORTS_STRINGS_AR[scope] as TmStringTree);

    expect([...arabic.keys()].sort()).toEqual([...english.keys()].sort());
    for (const [path, message] of english) {
      expect({ path, names: argumentsOf(arabic.get(path)) }).toEqual({ path, names: argumentsOf(message) });
    }
  });
});
