// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { BrowserContext, Page } from '@playwright/test';
import { holdNetwork, signInAs, tmIsServerPath, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { pinnedBar, sessionButton } from '../support/shell';

// The store's boot (spec 0025 §2.6, §3.2, §15): a warm launch reads the
// client store in one readonly transaction over its one object store, and
// renders the chrome from the documents it read, before the app sends any
// request to the server; with every server request held, the chrome still
// renders, so no sync is awaited.

/** What the app did before its chrome rendered, and after. */
interface BootStep {
  /** A transaction's object stores, or a request's path. */
  readonly what: readonly string[] | string;
  /** A transaction's mode; absent for a request. */
  readonly mode?: string;
  /** Whether the chrome, the app bar's session button and the pinned bar, was in the page at the call. */
  readonly afterShell: boolean;
}

/** The window members the recording keeps its steps in. */
interface BootWindow {
  /** The client store's transactions, in the order the app opened them. */
  __acmeTransactions?: BootStep[];
  /** The app's requests, in the order it sent them. */
  __acmeFetches?: BootStep[];
}

/**
 * Records, in every document of the context, each IndexedDB transaction and
 * each `fetch` the app makes, and whether the chrome was in the page at the
 * call. The DOM is read in the call itself, so no clock comes between the
 * render and the step.
 *
 * @param context - The context.
 * @returns A promise that settles once the recording is installed.
 */
async function recordBoot(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const shell = (): boolean =>
      document.querySelector('tm-app-bar .tm-app-bar__session') !== null &&
      document.querySelector('nav.tm-pinned-bar') !== null;
    const transactions: BootStep[] = [];
    const fetches: BootStep[] = [];
    (window as BootWindow).__acmeTransactions = transactions;
    (window as BootWindow).__acmeFetches = fetches;

    // --- Every transaction, with its stores and mode ---
    const transaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (
      this: IDBDatabase,
      ...args: Parameters<IDBDatabase['transaction']>
    ): IDBTransaction {
      const [stores, mode] = args;
      transactions.push({
        what: typeof stores === 'string' ? [stores] : [...stores],
        mode: mode ?? 'readonly',
        afterShell: shell(),
      });
      return transaction.apply(this, args);
    };

    // --- Every request, by its path ---
    const fetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      fetches.push({ what: url.pathname, afterShell: shell() });
      return fetch(input, init);
    };
  });
}

/**
 * The steps {@link recordBoot} saw the page's current document take.
 *
 * @param page - The page.
 * @returns Its transactions and its requests.
 */
function bootSteps(
  page: Page,
): Promise<{ readonly transactions: readonly BootStep[]; readonly fetches: readonly BootStep[] }> {
  return page.evaluate(() => ({
    transactions: (window as BootWindow).__acmeTransactions ?? [],
    fetches: (window as BootWindow).__acmeFetches ?? [],
  }));
}

test.describe('store boot', () => {
  test('a warm launch reads the store in one readonly transaction and renders the chrome with no server request answered', async ({
    page,
    cast,
    lang,
  }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/1');
    await recordBoot(page.context());
    const hold = await holdNetwork(page);
    try {
      // --- The chrome renders with every server request held ---
      await page.goto('/1', { waitUntil: 'commit' });
      await expect(sessionButton(page, lang)).toBeVisible();
      await expect(pinnedBar(page)).toBeVisible();

      // --- Before it rendered: one readonly transaction over the documents, and no request ---
      const { transactions, fetches } = await bootSteps(page);
      expect(
        transactions.filter((step) => !step.afterShell),
        'the transactions before the chrome rendered',
      ).toEqual([{ what: ['docs'], mode: 'readonly', afterShell: false }]);
      expect(
        fetches.filter((step) => !step.afterShell && tmIsServerPath(step.what as string)),
        'the server requests before the chrome rendered',
      ).toEqual([]);
    } finally {
      await hold.release();
    }
  });
});
