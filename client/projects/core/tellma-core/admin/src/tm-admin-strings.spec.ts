// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmEnglish, type TmStringTree } from '@tellma/core';
import { TM_ADMIN_STRINGS_AR } from '@tellma/locale-ar/admin-strings';

import { TM_ROLE_STRINGS_EN } from './roles/tm-role-strings';
import { TM_ADMIN_STRINGS_EN, TM_DIGITS_STRINGS_EN } from './tm-admin-strings';

// The stock admin pages' strings against the Arabic pack's part for them:
// the primary's eager `tm.admin` keys and the entry point's own, under
// `tm.admin` and `tm.digits`, with the role page's chunks' own under
// `tm.admin.roles`. A key the pack lacks falls back to English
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

describe("the stock admin pages' strings", () => {
  /**
   * The primary's eager `tm.admin` keys, from the platform's English table.
   *
   * @returns The keys' tree.
   */
  async function eager(): Promise<TmStringTree> {
    return ((await tmEnglish().strings()).tm as Readonly<Record<string, TmStringTree>>)['admin']!;
  }

  it('have their Arabic under the same keys, each message with the English arguments', async () => {
    const admin = { ...(await eager()), ...TM_ADMIN_STRINGS_EN, roles: { ...TM_ADMIN_STRINGS_EN.roles, ...TM_ROLE_STRINGS_EN } };
    const english = messages({ admin, digits: TM_DIGITS_STRINGS_EN });
    const arabic = messages(TM_ADMIN_STRINGS_AR);

    expect([...arabic.keys()].sort()).toEqual([...english.keys()].sort());
    for (const [path, message] of english) {
      expect({ path, names: argumentsOf(arabic.get(path)) }).toEqual({ path, names: argumentsOf(message) });
    }
  });

  it("keep the primary's eager keys and the entry point's own apart, so neither hides the other", async () => {
    expect(Object.keys(await eager()).filter((key) => key in TM_ADMIN_STRINGS_EN)).toEqual([]);
  });

  it("keep the role page's chunks' keys apart from the entry point's own under the same scope", () => {
    expect(Object.keys(TM_ROLE_STRINGS_EN).filter((key) => key in TM_ADMIN_STRINGS_EN.roles)).toEqual([]);
  });
});
