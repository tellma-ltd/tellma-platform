// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * The e2e host's container reaper: a process of its own that removes the
 * run's SQL Server container once the host is gone, however the host ends.
 *
 * The host's own cleanups run only when the host gets to run them. On Linux,
 * Playwright stops its webServer with the configured signal, and the host
 * removes the container then. On Windows it cannot signal: it ends the
 * webServer's whole process tree with `taskkill /T /F`, which no handler
 * sees, so the container outlived every run until the next run's sweep. A
 * crashed runner, a second Ctrl+C or a closed terminal ends the host the same
 * way on either system.
 *
 * So the host starts a reaper that no stop of the host's tree reaches: a
 * short-lived launcher starts the watcher detached (its own process group,
 * no console, so no Ctrl+C either) and exits at once, which leaves the
 * watcher without a living parent, outside the tree `taskkill /T` walks and
 * outside the process group Playwright signals on Linux. The watcher holds a
 * loopback connection to the host; the system closes it when the host ends,
 * whichever way, and the watcher then removes the container by its id (never
 * by its name, which the next run on the same port reuses) and exits. The
 * host listens for the whole run, so a watcher that starts late still finds
 * it alive rather than mistaking a refused connection for a host that is
 * gone; and the removal is bounded, so a hung Docker never keeps a watcher.
 *
 * Usage (the host runs it):
 *   node host/container-reaper.mjs launch <host port> <container id> <log file>
 *   node host/container-reaper.mjs watch <host port> <container id> <log file>
 */
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

/** The loopback address the host listens on for its reaper. */
export const REAPER_HOST = '127.0.0.1';

/** How long the watcher lets `docker rm -f` run before it gives up on a hung Docker, in milliseconds. */
export const REMOVAL_TIMEOUT_MS = 120_000;

/**
 * @typedef {object} ReaperOrder
 * @property {'launch' | 'watch'} mode Whether this process launches the watcher or is it.
 * @property {number} port The host's loopback port the watcher connects to.
 * @property {string} container The id of the container to remove.
 * @property {string} log The file the watcher appends its lines to.
 */

/**
 * Reads the reaper's command line, or returns nothing when it is not one.
 *
 * @param {readonly string[]} args The arguments after the script's path.
 * @returns {ReaperOrder | null} The order, or null for arguments the reaper does not take.
 */
export function parseReaperArgs(args) {
  const [mode, port, container, log] = args;
  const number = Number(port);
  if (
    (mode !== 'launch' && mode !== 'watch') ||
    !Number.isInteger(number) ||
    number <= 0 ||
    number > 65_535 ||
    !container ||
    !/^[0-9a-f]{12,64}$/i.test(container) ||
    !log
  ) {
    return null;
  }
  return { mode, port: number, container, log };
}

/**
 * The container id `docker run -d` printed: the last line of its output that
 * is a full id. An image pull's progress may come first, and a line that is
 * not an id (a notice, or nothing at all) is never taken for one.
 *
 * @param {string} stdout What `docker run -d` wrote to its standard output.
 * @returns {string | null} The full id, or null when the output holds none.
 */
export function containerId(stdout) {
  const ids = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^[0-9a-f]{64}$/.test(line));
  return ids.at(-1) ?? null;
}

/**
 * The command that removes the container: by id, forced, so a running one goes too.
 *
 * @param {string} container The container's id.
 * @returns {[string, string[]]} The executable and its arguments.
 */
export function removal(container) {
  return ['docker', ['rm', '-f', container]];
}

/**
 * Connects to the host and settles once the host is gone: the connection
 * closed, failed, or was refused because nothing listens any more. It never
 * settles while the host holds the connection open.
 *
 * @param {number} port The host's loopback port.
 * @param {string} [host] The address, the loopback one by default.
 * @returns {Promise<'closed' | 'refused'>} How the host was found gone: its connection closed, or none could be made.
 */
export function watchHost(port, host = REAPER_HOST) {
  return new Promise((settle) => {
    let connected = false;
    const socket = connect({ port, host });
    socket.on('connect', () => {
      connected = true;
    });
    // The host never writes; reading keeps the socket flowing so its end is seen.
    socket.on('data', () => {});
    // An error (a reset when the host's process dies) is followed by close.
    socket.on('error', () => {});
    socket.on('close', () => settle(connected ? 'closed' : 'refused'));
  });
}

/**
 * @typedef {object} ReaperListener
 * @property {number} port The loopback port the watcher connects to.
 * @property {Promise<import('node:net').Socket | null>} connected The watcher's connection, or null when none came in time.
 * @property {() => void} close Stops listening and drops every connection, as the host's end does.
 */

/**
 * Listens on a loopback port for the watcher, for as long as the host runs.
 * The listener is never closed when the wait times out: a watcher that starts
 * late still connects and watches, where a closed port would read to it as a
 * host that is already gone, and it would remove the live run's container.
 * Only the wait holds the event loop; the listener and its connections do
 * not, so they end with the host.
 *
 * @param {number} waitMs How long `connected` waits for the watcher before it settles null.
 * @returns {Promise<ReaperListener>} The listener.
 */
export async function listenForReaper(waitMs) {
  const server = createServer();
  /** @type {import('node:net').Socket[]} */
  const sockets = [];
  const connected = new Promise((settle) => {
    // The wait itself holds the event loop, so a host awaiting it is not taken for one with nothing left to do.
    const timer = setTimeout(() => settle(null), waitMs);
    server.on('connection', (socket) => {
      // The watcher never writes, and an error means it went, which changes nothing for the host.
      socket.on('error', () => {});
      socket.unref();
      sockets.push(socket);
      clearTimeout(timer);
      settle(socket);
    });
  });
  await new Promise((settle, reject) => {
    server.once('error', reject);
    server.listen(0, REAPER_HOST, () => settle(undefined));
  });
  server.unref();
  const address = server.address();
  return {
    port: typeof address === 'object' && address ? address.port : 0,
    connected,
    close: () => {
      server.close();
      for (const socket of sockets) {
        socket.destroy();
      }
    },
  };
}

/**
 * Starts the watcher detached and returns without waiting for it: its own
 * process group, no console and no inherited handles, so it outlives this
 * launcher and the host, and no stop of the host's process tree reaches it.
 *
 * @param {ReaperOrder} order The order, whose mode is ignored.
 */
function launchWatcher(order) {
  const watcher = spawn(
    process.execPath,
    [fileURLToPath(import.meta.url), 'watch', String(order.port), order.container, order.log],
    { detached: true, stdio: 'ignore', windowsHide: true },
  );
  watcher.unref();
}

/**
 * Waits for the host to go, then removes the container and records it.
 *
 * @param {ReaperOrder} order The order.
 */
async function watch(order) {
  const note = (/** @type {string} */ line) => {
    try {
      appendFileSync(order.log, `${new Date().toISOString()} ${line}\n`);
    } catch {
      // A log that cannot be written never keeps the container.
    }
  };
  note(`watching the host on port ${order.port} for container ${order.container}`);
  const how = await watchHost(order.port);
  const [command, args] = removal(order.container);
  const removed = spawnSync(command, args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: REMOVAL_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  // --- What came of it: a hung Docker is given up on, so the watcher never lingers ---
  if (/** @type {NodeJS.ErrnoException | undefined} */ (removed.error)?.code === 'ETIMEDOUT') {
    note(
      `the host is gone (${how}); docker rm -f did not answer within ${REMOVAL_TIMEOUT_MS / 1000} s and was stopped: the next run's sweep removes the container`,
    );
    return;
  }
  // A host that stopped cleanly removed the container first, so "no such container" is the usual answer then.
  note(
    `the host is gone (${how}); docker rm -f exited ${removed.status ?? removed.error?.message}: ${(removed.stdout || removed.stderr || '').trim()}`,
  );
}

// --- Run as a script: launch the watcher, or be it; imported, the module only exports ---
if (import.meta.main) {
  const order = parseReaperArgs(process.argv.slice(2));
  if (!order) {
    console.error('Usage: container-reaper.mjs launch|watch <host port> <container id> <log file>');
    process.exit(2);
  }
  if (order.mode === 'launch') {
    launchWatcher(order);
  } else {
    await watch(order);
  }
}
