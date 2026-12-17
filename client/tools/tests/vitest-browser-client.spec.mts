// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BROWSER_PROVIDERS, discoverUnitTestWorkspaces, resolvePackageDir } from '../vitest-instances.mjs';

// The browser client of @vitest/browser, as each unit-test workspace installs
// it, keeps every page waiting for its connection until a socket opens, the
// first one or a reconnect. The repository patches it (pnpm-workspace.yaml's
// patchedDependencies): unpatched, a tester whose first WebSocket closed
// waited on the closed socket's promise, which only rejects after 60 s, and
// its test file never ran. The client is loaded here as the module it is,
// over a stand-in for the browser it expects.

/** The repository root, which holds pnpm-workspace.yaml. */
const repoRoot = resolve(import.meta.dirname, '..', '..', '..');

/** The client's wait for a reconnect, in milliseconds. */
const RECONNECT_MS = 2_000;

/** The client's limit on a connection wait, in milliseconds. */
const CONNECT_TIMEOUT_MS = 60_000;

/** The browser client's file in each workspace's `@vitest/browser`, by workspace name. */
const clients: [string, string][] = discoverUnitTestWorkspaces(repoRoot).flatMap((workspace) => {
  // The provider the workspace installs, and the @vitest/browser it brings.
  const provider = BROWSER_PROVIDERS.map((name) => resolvePackageDir(workspace.dir, name)).find((dir) => dir !== null);
  const browser = provider ? resolvePackageDir(provider, '@vitest/browser') : null;
  return browser ? [[workspace.name, join(browser, 'dist', 'client.js')] as [string, string]] : [];
});

/** A stand-in for the browser's WebSocket: it never connects by itself, and the test opens or closes it. */
class FakeSocket extends EventTarget {
  /** The state constant of an open socket. */
  static readonly OPEN = 1;
  /** Every socket made, oldest first. */
  static readonly made: FakeSocket[] = [];
  /** The state constant of an open socket, on the instance as in the DOM. */
  readonly OPEN = 1;
  /** The socket's state: connecting until the test opens or closes it. */
  readyState = 0;

  /**
   * Records the socket.
   *
   * @param url - The address the client connects to.
   */
  constructor(readonly url: string) {
    super();
    FakeSocket.made.push(this);
  }

  /** Opens the socket, as a server that accepted it would. */
  open(): void {
    this.readyState = FakeSocket.OPEN;
    this.dispatchEvent(new Event('open'));
  }

  /** Closes the socket before it opened, as a refused first connect does. */
  fail(): void {
    this.readyState = 3;
    this.dispatchEvent(new Event('close'));
  }

  /** Accepts a message and drops it. */
  send(): void {}
}

/** A stand-in for BroadcastChannel, which the client opens at load and the test never uses. */
class FakeChannel extends EventTarget {
  /** Accepts a message and drops it. */
  postMessage(): void {}
  /** Does nothing. */
  close(): void {}
}

/** What the client module exports that the test uses. */
interface TmVitestClientModule {
  /** The client: its socket and its connection wait. */
  readonly client: { readonly waitForConnection: () => Promise<void> };
}

/** A counter that gives each load of the client a fresh module instance. */
let loads = 0;

/**
 * Loads a fresh instance of the client module over the stand-in browser.
 *
 * @param file - The client's file.
 * @returns The module.
 */
async function loadClient(file: string): Promise<TmVitestClientModule> {
  loads += 1;
  return (await import(`${pathToFileURL(file).href}?load=${loads}`)) as TmVitestClientModule;
}

describe('the vitest browser client', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeSocket.made.length = 0;
    // The globals the client reads at load: the runner's state, the page's address, its sockets and channels.
    vi.stubGlobal('window', {
      __vitest_browser_runner__: { type: 'tester', sessionId: 'session', testerId: 'tester', method: 'run', config: { name: 'unit' } },
      VITEST_API_TOKEN: 'token',
    });
    vi.stubGlobal('location', { protocol: 'http:', hostname: 'localhost', port: '31315' });
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('BroadcastChannel', FakeChannel);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('finds the client in every workspace that runs unit tests', () => {
    // A provider moved out of reach would leave the cases below nothing to check.
    expect(clients.map(([name]) => name)).toContain('client');
  });

  it.each(clients)(
    'in %s, lets a wait that began on a socket that failed end when a reconnect opens',
    async (_name, file) => {
      const { client } = await loadClient(file);
      const settled = vi.fn();

      // --- The first socket: the tester starts waiting, and the socket closes unopened ---
      const waiting = client.waitForConnection().then(
        () => settled('opened'),
        (error: Error) => settled(error.message),
      );
      expect(FakeSocket.made).toHaveLength(1);
      FakeSocket.made[0]!.fail();

      // --- The reconnect opens: the earlier wait ends with it ---
      await vi.advanceTimersByTimeAsync(RECONNECT_MS);
      expect(FakeSocket.made).toHaveLength(2);
      FakeSocket.made[1]!.open();
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toHaveBeenCalledExactlyOnceWith('opened');

      // A wait on the open socket ends at once, and nothing fires at the old limit.
      await expect(client.waitForConnection()).resolves.toBeUndefined();
      await vi.advanceTimersByTimeAsync(CONNECT_TIMEOUT_MS);
      await waiting;
      expect(settled).toHaveBeenCalledOnce();
    },
  );

  it.each(clients)('in %s, still fails a wait that no socket answers within the limit', async (_name, file) => {
    const { client } = await loadClient(file);
    const waiting = client.waitForConnection();
    const failed = expect(waiting).rejects.toThrow('Cannot connect to the server in 60 seconds');
    await vi.advanceTimersByTimeAsync(CONNECT_TIMEOUT_MS);
    await failed;
  });
});
