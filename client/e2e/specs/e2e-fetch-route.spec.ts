// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { createServer, type Server } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';

import { expect, test } from '@playwright/test';
import { tmFetchRoute } from '@tellma/core-testing/e2e';

/**
 * Self-check of the fetch the apps' browser suites answer intercepted
 * requests with: a request that dies with a connection the server had kept,
 * and closes as the request arrives, is sent again and answered.
 */

/** What the server saw. */
interface TmServedCalls {
  /** The calls it closed the connection on. */
  dropped: number;
  /** The calls it answered. */
  answered: number;
}

/**
 * Starts a server that answers every call but one: the first to arrive on a
 * connection an earlier call was answered on, which it closes unanswered.
 */
async function startServer(calls: TmServedCalls): Promise<Server> {
  const used = new WeakSet<Socket>();
  const server = createServer((request, response) => {
    if (request.url !== '/data') {
      response.end('a page');
      return;
    }
    if (used.has(request.socket) && calls.dropped === 0) {
      calls.dropped++;
      request.socket.destroy();
      return;
    }
    used.add(request.socket);
    calls.answered++;
    response.end(`answer ${calls.answered}`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
}

test('a fetched route is answered when the server closes the kept connection under it', async ({ page }) => {
  const calls: TmServedCalls = { dropped: 0, answered: 0 };
  const server = await startServer(calls);
  try {
    await page.route('**/data', async (route) => route.fulfill({ response: await tmFetchRoute(route) }));
    await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
    const read = () => page.evaluate(async () => (await fetch('/data')).text());

    // --- The first call leaves its connection kept; the second goes out on it, and is dropped ---
    expect(await read()).toBe('answer 1');
    expect(await read()).toBe('answer 2');
    expect(calls).toEqual({ dropped: 1, answered: 2 });
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
