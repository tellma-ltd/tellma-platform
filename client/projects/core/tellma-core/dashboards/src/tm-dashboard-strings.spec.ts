// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmEnglish, type TmStringTree } from '@tellma/core';
import { TM_DASHBOARD_EDITOR_STRINGS_AR } from '@tellma/locale-ar/dashboard-editor-strings';
import { TM_DASHBOARDS_STRINGS_AR } from '@tellma/locale-ar/dashboards-strings';
import { TM_SHELL_STRINGS_AR } from '@tellma/locale-ar/shell-strings';

import { TM_DASHBOARD_EDITOR_STRINGS_EN } from './tm-dashboard-editor-strings';
import { TM_DASHBOARD_PAGE_STRINGS_EN } from './tm-dashboard-page-strings';
import { TM_DASHBOARD_STRINGS_EN, TM_HOME_STRINGS_EN } from './tm-dashboard-strings';

// The home page's, the dashboard grid's and the dashboard page's strings
// against the Arabic pack's part for them: a key the pack lacks falls back
// to English mid-page, and an argument it drops or invents deletes a value
// from the sentence or renders empty text. The pack's `home` scope holds the
// home page's title too, since the shallow merge under `tm` replaces the
// scope. The dashboard editor's strings are checked against their own part
// the same way.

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

describe("the home page's, the dashboard grid's and the dashboard page's strings", () => {
  it("have their Arabic under the same keys, the home page's title included, each message with the English arguments", async () => {
    const platform = (await tmEnglish().strings!())['tm'] as { readonly home: TmStringTree };
    const english = messages({
      home: { ...platform.home, ...TM_HOME_STRINGS_EN },
      dashboard: TM_DASHBOARD_STRINGS_EN,
      dashboardPage: TM_DASHBOARD_PAGE_STRINGS_EN,
    });
    // The page's title, which shows before the page loads, is in the shell's table.
    const arabic = messages({
      home: { ...(TM_SHELL_STRINGS_AR['home'] as TmStringTree), ...(TM_DASHBOARDS_STRINGS_AR['home'] as TmStringTree) },
      dashboard: TM_DASHBOARDS_STRINGS_AR['dashboard'] as TmStringTree,
      dashboardPage: TM_DASHBOARDS_STRINGS_AR['dashboardPage'] as TmStringTree,
    });

    expect([...arabic.keys()].sort()).toEqual([...english.keys()].sort());
    for (const [path, message] of english) {
      expect({ path, names: argumentsOf(arabic.get(path)) }).toEqual({ path, names: argumentsOf(message) });
    }
  });
});

describe("the dashboard editor's strings", () => {
  it('have their Arabic under the same keys, each message with the English arguments', () => {
    // A plural's or a select's case text is no argument: only a name that a comma or a brace closes counts, once.
    const names = (message: string | undefined): string[] => [...new Set([...(message ?? '').matchAll(/\{(\w+)\s*[,}]/g)].map(([, name]) => name!))].sort();
    const english = messages(TM_DASHBOARD_EDITOR_STRINGS_EN);
    const arabic = messages(TM_DASHBOARD_EDITOR_STRINGS_AR['dashboardEditor'] as TmStringTree);

    expect([...arabic.keys()].sort()).toEqual([...english.keys()].sort());
    for (const [path, message] of english) {
      expect({ path, names: names(arabic.get(path)) }).toEqual({ path, names: names(message) });
    }
  });
});
