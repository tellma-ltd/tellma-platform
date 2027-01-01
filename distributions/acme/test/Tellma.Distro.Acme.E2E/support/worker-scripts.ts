// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';

// The scripts the service worker answers from its caches. A Chromium bug
// (issue 587018903, fixed in Chrome 161) sometimes loses one of them on its
// way to the page, with net::ERR_ABORTED. The app reloads itself for it, but
// only online, and only once. A flow that cannot afford the loss stores the
// scripts afresh just before it opens a page.

/**
 * Stores every script in the worker's asset caches afresh, without the
 * compiled code the browser keeps beside it. The browser's bug loses only a
 * script that has some. A page that runs the scripts gives them some again,
 * so a flow calls this before each page it opens, not once.
 *
 * @param page - A page the worker controls; it may be offline.
 * @returns How many scripts were stored.
 */
export function storeScriptsAfresh(page: Page): Promise<number> {
  return page.evaluate(async () => {
    let stored = 0;
    for (const name of (await caches.keys()).filter((key) => key.includes(':assets:'))) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const answer = new URL(request.url).pathname.endsWith('.js')
          ? await cache.match(request)
          : undefined;
        if (answer) {
          // A response made from the bytes: the cached one, put back as it is, may keep its compiled code.
          const { status, statusText, headers } = answer;
          const body = await answer.arrayBuffer();
          await cache.put(request, new Response(body, { status, statusText, headers }));
          stored++;
        }
      }
    }
    return stored;
  });
}
