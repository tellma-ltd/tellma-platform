// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * The e2e host's port for a run: the one the worktree's .dev-ports.local pins
 * under a key, or else one the OS assigns, so a run never collides with the
 * development host on ACME_WEB nor with another worktree's run.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

/** The repository's root, four folders above this package. */
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');

/**
 * The port pinned under a key of the worktree's .dev-ports.local, else one the
 * OS reports free on the loopback interface.
 *
 * @param {string} key The file's key, such as ACME_WEB_E2E.
 * @returns {Promise<number>} The port.
 */
export async function hostPort(key) {
  const portsFile = join(repoRoot, '.dev-ports.local');
  const pinned = existsSync(portsFile) ? parseEnv(readFileSync(portsFile, 'utf8'))[key] : undefined;
  return pinned !== undefined && /^\d+$/.test(pinned) ? Number(pinned) : osAssignedPort();
}

/**
 * A port the OS reports free on the loopback interface.
 *
 * @returns {Promise<number>} The port.
 */
function osAssignedPort() {
  return new Promise((settle, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() =>
        settle(typeof address === 'object' && address !== null ? address.port : 0),
      );
    });
  });
}
