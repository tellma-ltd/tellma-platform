// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { describe, it } from 'node:test';

import {
  containerId,
  listenForReaper,
  parseReaperArgs,
  removal,
  REAPER_HOST,
  watchHost,
} from './container-reaper.mjs';

// The container reaper's decisions: it takes only a well-formed order and a
// full container id, it removes the container by its id, it waits exactly as
// long as the host holds its connection, settling however the host ends, a
// killed process included, and a watcher that connects after the host
// stopped waiting for it still finds the host alive.

/** A container id as `docker run -d` prints it. */
const ID = 'f3c1a9e0b2d44c55a6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d';

/**
 * Listens on a loopback port.
 *
 * @returns {Promise<{ server: import('node:net').Server, port: number }>} The server and its port.
 */
async function listening() {
  const server = createServer();
  await new Promise((settle) => server.listen(0, REAPER_HOST, () => settle(undefined)));
  const address = server.address();
  assert.ok(typeof address === 'object' && address);
  return { server, port: address.port };
}

/**
 * Whether a promise is still pending after a moment.
 *
 * @param {Promise<unknown>} promise The promise.
 * @returns {Promise<boolean>} True when it has not settled.
 */
async function pending(promise) {
  const marker = Symbol('pending');
  const winner = await Promise.race([
    promise,
    new Promise((settle) => setTimeout(() => settle(marker), 300)),
  ]);
  return winner === marker;
}

describe('the e2e container reaper', () => {
  it('takes a launch or a watch with a port, a container id and a log', () => {
    assert.deepEqual(parseReaperArgs(['launch', '5000', ID, 'reaper.log']), {
      mode: 'launch',
      port: 5000,
      container: ID,
      log: 'reaper.log',
    });
    assert.equal(parseReaperArgs(['watch', '5000', ID.slice(0, 12), 'r.log'])?.mode, 'watch');
  });

  it('refuses an order it cannot act on safely', () => {
    assert.equal(parseReaperArgs([]), null);
    assert.equal(parseReaperArgs(['remove', '5000', ID, 'r.log']), null);
    assert.equal(parseReaperArgs(['watch', '0', ID, 'r.log']), null);
    assert.equal(parseReaperArgs(['watch', '70000', ID, 'r.log']), null);
    // A name is not an id: the next run on the same port reuses the name.
    assert.equal(parseReaperArgs(['watch', '5000', 'tellma-e2e-acme-5000', 'r.log']), null);
    assert.equal(parseReaperArgs(['watch', '5000', ID]), null);
  });

  it('removes the container by its id, forced', () => {
    assert.deepEqual(removal(ID), ['docker', ['rm', '-f', ID]]);
  });

  it('takes the id docker run printed last, and nothing that is not a full id', () => {
    const pulled = `Unable to find image locally\nlatest: Pulling from mssql/server\n${ID}\n`;
    assert.equal(containerId(pulled), ID);
    assert.equal(containerId(`${ID}\r\n`), ID);
    // An empty output, or a last line that is a notice, has no id: the host then removes by name.
    assert.equal(containerId(''), null);
    assert.equal(containerId('\n'), null);
    assert.equal(containerId('WARNING: the platform does not match\n'), null);
    assert.equal(containerId(ID.slice(0, 12)), null);
  });

  it("keeps listening for a watcher that connects after the host stopped waiting, which then waits for the host's end", async () => {
    const listener = await listenForReaper(50);
    // The host's wait ends with no watcher, as on a loaded machine.
    assert.equal(await listener.connected, null);

    // The late watcher connects: it finds the host alive and waits, rather than removing the container.
    const gone = watchHost(listener.port);
    assert.equal(await pending(gone), true);
    listener.close();
    assert.equal(await gone, 'closed');
  });

  it('waits while the host holds the connection, and settles once the host closes it', async () => {
    const { server, port } = await listening();
    const accepted = new Promise((settle) => server.once('connection', settle));
    const gone = watchHost(port);
    const socket = /** @type {import('node:net').Socket} */ (await accepted);
    server.close();

    // The listener has closed; the held connection alone keeps the watcher waiting.
    assert.equal(await pending(gone), true);
    socket.destroy();
    assert.equal(await gone, 'closed');
  });

  it('settles when nothing listens: the host went before the watcher connected', async () => {
    const { server, port } = await listening();
    await new Promise((settle) => server.close(() => settle(undefined)));

    assert.equal(await watchHost(port), 'refused');
  });

  it('settles when the host process is killed outright, with no handler of its own running', async () => {
    // A stand-in host: a process that listens and never closes, killed as taskkill /F kills.
    const host = spawn(
      process.execPath,
      [
        '-e',
        `const s = require('node:net').createServer((c) => c.on('error', () => {})).listen(0, '${REAPER_HOST}', () => console.log(s.address().port));`,
      ],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const port = await new Promise((settle) =>
      host.stdout.once('data', (chunk) => settle(Number(String(chunk).trim()))),
    );
    const gone = watchHost(/** @type {number} */ (port));
    assert.equal(await pending(gone), true);

    host.kill('SIGKILL');
    assert.equal(await gone, 'closed');
  });
});
