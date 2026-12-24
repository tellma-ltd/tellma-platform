// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmEnglish, type TmStringTree } from '@tellma/core';
import { TM_ADMIN_STRINGS_AR } from '@tellma/locale-ar/admin-strings';
import { TM_SHELL_STRINGS_AR } from '@tellma/locale-ar/shell-strings';

import { TM_ACCESS_PAGE_STRINGS_EN } from './access/tm-access-page-strings';
import { TM_USER_ACCESS_STRINGS_EN } from './access/tm-user-access-strings';
import { TM_EMAIL_STRINGS_EN } from './emails/tm-email-strings';
import { TM_FILTER_REVIEW_STRINGS_EN } from './roles/tm-filter-review';
import { TM_ROLE_MEMBERS_STRINGS_EN } from './roles/tm-role-members';
import { TM_ROLE_STRINGS_EN } from './roles/tm-role-strings';
import { TM_ME_STRINGS_EN } from './me/tm-me-strings';
import { TM_SCHEDULE_STRINGS_EN } from './schedules/tm-schedule-strings';
import { TM_ADMIN_STRINGS_EN, TM_DIGITS_STRINGS_EN } from './tm-admin-strings';
import { TM_EXPORT_STRINGS_EN, TM_IMPORT_STRINGS_EN, TM_TRANSFER_STRINGS_EN } from './transfers/tm-transfer-strings';
import { TM_USER_PREFERENCES_STRINGS_EN } from './users/tm-user-preferences-strings';

// The stock admin pages' strings against the Arabic pack's part for them:
// the primary's eager `tm.admin` keys and the entry point's own, under
// `tm.admin` and `tm.digits`, with the role page's chunks' own under
// `tm.admin.roles`, the Access tab's under `tm.admin.userAccess`, the
// access page's tabs' under `tm.admin.access`, the Preferences dialog's
// under `tm.admin.preferences`, the My settings hub's under
// `tm.admin.me`, the Exports and Imports pages' under
// `tm.admin.transfers`, `tm.admin.exports` and `tm.admin.imports`, the
// schedule page's under `tm.admin.schedules`, and the outgoing email
// page's under `tm.admin.emails`, beside the attention filter's label, and the
// JSON text rule's under `tm.admin.json`. A key the pack lacks falls back to English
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
    return ((await tmEnglish().strings!()).tm as Readonly<Record<string, TmStringTree>>)['admin']!;
  }

  it('have their Arabic under the same keys, each message with the English arguments', async () => {
    const primary = await eager();
    const admin = {
      ...primary,
      ...TM_ADMIN_STRINGS_EN,
      roles: { ...TM_ADMIN_STRINGS_EN.roles, ...TM_ROLE_STRINGS_EN, memberList: TM_ROLE_MEMBERS_STRINGS_EN, confirmation: TM_FILTER_REVIEW_STRINGS_EN },
      access: { ...(primary['access'] as TmStringTree), ...TM_ACCESS_PAGE_STRINGS_EN },
      me: { ...(primary['me'] as TmStringTree), ...TM_ME_STRINGS_EN },
      userAccess: TM_USER_ACCESS_STRINGS_EN,
      preferences: TM_USER_PREFERENCES_STRINGS_EN,
      transfers: TM_TRANSFER_STRINGS_EN,
      exports: TM_EXPORT_STRINGS_EN,
      imports: TM_IMPORT_STRINGS_EN,
      schedules: TM_SCHEDULE_STRINGS_EN,
      emails: { ...(primary['emails'] as TmStringTree), ...TM_EMAIL_STRINGS_EN },
      // The core's JSON text rule holds this one, in a chunk no other entry point can import.
      json: { invalid: "This isn't valid JSON." },
    };
    const english = messages({ admin, digits: TM_DIGITS_STRINGS_EN });
    // The titles and the other texts that show before the admin pages load are in the shell's table.
    const arabic = new Map([...messages({ admin: TM_SHELL_STRINGS_AR['admin']! }), ...messages(TM_ADMIN_STRINGS_AR)]);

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
    expect(['memberList', 'confirmation'].filter((scope) => scope in TM_ADMIN_STRINGS_EN.roles || scope in TM_ROLE_STRINGS_EN)).toEqual([]);
  });

  it("keep the access page's tabs' keys apart from the primary's page title, and the chunks' scopes off the entry point's own", async () => {
    const title = (await eager())['access'] as TmStringTree;
    expect(Object.keys(TM_ACCESS_PAGE_STRINGS_EN).filter((key) => key in title)).toEqual([]);
    expect(['access', 'userAccess', 'preferences'].filter((scope) => scope in TM_ADMIN_STRINGS_EN)).toEqual([]);
  });

  it("keep the Exports and Imports pages' scopes off the primary's and the entry point's own", async () => {
    const primary = await eager();
    expect(['transfers', 'exports', 'imports'].filter((scope) => scope in primary || scope in TM_ADMIN_STRINGS_EN || scope in TM_TRANSFER_STRINGS_EN)).toEqual([]);
  });

  it("keep the schedule and outgoing email pages' scopes off the entry point's own, and the email page's keys apart from the primary's filter label", async () => {
    const primary = await eager();
    expect(['schedules', 'emails'].filter((scope) => scope in TM_ADMIN_STRINGS_EN)).toEqual([]);
    expect('schedules' in primary).toBe(false);
    expect(Object.keys(TM_EMAIL_STRINGS_EN).filter((key) => key in (primary['emails'] as TmStringTree))).toEqual([]);
  });

  it("keep the hub's keys apart from the primary's title, and its scope off the entry point's own", async () => {
    const title = (await eager())['me'] as TmStringTree;
    expect(Object.keys(TM_ME_STRINGS_EN).filter((key) => key in title)).toEqual([]);
    expect('me' in TM_ADMIN_STRINGS_EN).toBe(false);
  });
});
