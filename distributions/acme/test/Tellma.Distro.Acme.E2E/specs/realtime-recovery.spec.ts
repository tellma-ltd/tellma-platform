// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page, Route } from '@playwright/test';
import { signInAs, tmFetchRoute } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { attentionButton, attentionPanel } from '../support/attention';
import { watchHub } from '../support/tabs';

// The loads no press asks for recover by themselves (spec 0025 §7.2, §8.1):
// the leader's entry point, which the app loads after its first page, and the
// realtime connection's, which the leader loads. Each flow loses one built
// file, by a text only that file holds, long enough that the browser has kept
// the module as failed more than once, then gives it back: the tab connects in
// the same document, with no press and no navigation. Every engine keeps a
// failed module for the life of its document, each in its own way, so the
// flows run in all three. While the connection's file is lost, the bell's
// panel says that live updates are paused.

/** The window with the mark the test sets on its document. */
interface AcmeLiveWindow {
  /** Set on the document that lost the file; a document loaded since has none. */
  __acmeLive?: boolean;
}

/** The path of a JavaScript chunk the build emits. */
const CHUNK = /^\/chunk-[^/]+\.js$/;

/** A telemetry event only the leader election's entry point records. */
const LEADER_MARKER = 'tm.realtime.leader-acquired';

/** A telemetry event only the realtime connection's entry point records. */
const REALTIME_MARKER = 'tm.realtime.refused';

/** A built file the tab cannot load. */
interface LostFile {
  /** How many of the tab's requests for the file failed. */
  failures(): number;
  /** Lets the file load from now on. */
  find(): void;
}

/**
 * Fails every request for the chunk that holds a text, as a dropped
 * connection would.
 *
 * @param page - The page, before its first navigation.
 * @param marker - The text.
 * @returns The lost file.
 */
async function loseFile(page: Page, marker: string): Promise<LostFile> {
  let lost = true;
  let failures = 0;
  await page.route(
    (url) => CHUNK.test(url.pathname),
    async (route: Route) => {
      const response = await tmFetchRoute(route);
      const body = await response.text();
      if (lost && body.includes(marker)) {
        failures++;
        await route.abort('connectionreset');
      } else {
        await route.fulfill({ response, body });
      }
    },
  );
  return { failures: () => failures, find: () => (lost = false) };
}

test.describe('a lost realtime file', () => {
  // The worker would answer the chunks from its cache, past the page's
  // route: the failure needs it blocked.
  test.use({ serviceWorkers: 'block' });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  for (const [name, marker] of [
    ["the leader election's", LEADER_MARKER],
    ["the realtime connection's", REALTIME_MARKER],
  ] as const) {
    test(`${name} file loads by itself once it can, and the tab connects in the same document @cross-engine`, async ({
      page,
      cast,
      text,
    }) => {
      // The two waits for the file alone may take longer than the usual minute.
      test.setTimeout(150_000);
      await signInAs(page, cast.user);
      const hub = watchHub(page);
      const file = await loseFile(page, marker);
      await page.goto('/1/customers');
      // Every chunk passes through this process, so a busy machine takes longer than the usual wait.
      await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible({
        timeout: 20_000,
      });
      // A mark on this document, which a new document does not carry.
      await page.evaluate(() => ((window as AcmeLiveWindow).__acmeLive = true));

      // --- The tab goes on asking for the file, which the browser has kept as failed since the first time ---
      await expect.poll(() => file.failures(), { timeout: 30_000 }).toBeGreaterThan(3);
      expect(hub.opened()).toBe(0);
      if (marker === REALTIME_MARKER) {
        // The leader leads with no connection, which counts as one that is down.
        await attentionButton(page, 'bell').click();
        await expect(
          attentionPanel(page, 'bell').locator('.tm-attention-panel__status'),
        ).toBeVisible();
      }

      // --- The file is back: the next attempt loads it, and the tab connects ---
      file.find();
      await expect.poll(() => hub.connected(), { timeout: 45_000 }).toBe(true);
      expect(await page.evaluate(() => (window as AcmeLiveWindow).__acmeLive)).toBe(true);
      if (marker === REALTIME_MARKER) {
        await expect(
          attentionPanel(page, 'bell').locator('.tm-attention-panel__status'),
        ).toHaveCount(0);
      }
    });
  }
});
