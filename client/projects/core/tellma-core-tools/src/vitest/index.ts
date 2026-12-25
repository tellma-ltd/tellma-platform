/**
 * The Vitest preset of a Tellma client workspace: the unit runner's reporters, with a watchdog
 * that ends a run which stops making progress and writes what was pending; the restore of every
 * spy and stub before each test; the release of focus after each test, before the TestBed's reset;
 * and the browser server's port, outside every operating system's
 * default range of ephemeral ports, which an environment variable can move.
 *
 * The Angular unit-test builder reads it as its runner configuration. A workspace's
 * `vitest-base.config.mjs` re-exports the preset, and each test target names that file:
 *
 * ```js
 * // vitest-base.config.mjs
 * export { default } from '@tellma/core-tools/vitest';
 * ```
 *
 * ```json
 * "test": { "builder": "@angular/build:unit-test", "options": { "runnerConfig": "vitest-base.config.mjs" } }
 * ```
 *
 * @packageDocumentation
 */

// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { fileURLToPath } from 'node:url';

import { isAgent } from 'std-env';
import type { ViteUserConfig } from 'vitest/config';

import { TmVitestWatchdog, type TmVitestWatchdogOptions } from './watchdog.js';

export { TM_VITEST_EXIT_MS, TM_VITEST_STALL_MS, TmVitestWatchdog, type TmVitestWatchdogOptions } from './watchdog.js';

/**
 * The port the browser server of a browser-mode run listens on first, unless the
 * `TELLMA_VITEST_BROWSER_PORT` environment variable names another; when another run holds it, the
 * server takes the next free one.
 *
 * Vitest's own default, 63315, lies in the range Windows hands out as ephemeral ports by default
 * (49152 to 65535), from which Windows also reserves blocks for Hyper-V, WSL and Docker. A reserved
 * block that covers it fails the run before any test with `listen EACCES`, since the server moves
 * on only from a port in use. This port lies below the default ephemeral ranges of Windows, macOS
 * (49152 and up) and Linux (32768 and up), so with Windows' default range the blocks it reserves
 * do not cover it. A machine whose range was moved lower, or an administrator's exclusion, can
 * still reserve it: setting `TELLMA_VITEST_BROWSER_PORT` to a free port then moves the server.
 */
export const TM_VITEST_BROWSER_PORT = 31315;

/** The environment variable that, set to a port number, moves the browser server's first port. */
const PORT_VARIABLE = 'TELLMA_VITEST_BROWSER_PORT';

/**
 * The browser server's first port: the environment variable's, when set, else the preset's own.
 *
 * @returns The port.
 * @throws Error naming the variable when it is set to anything but a port number from 1 to 65535.
 */
function browserPort(): number {
  const value = process.env[PORT_VARIABLE]?.trim();
  if (value === undefined || value === '') {
    return TM_VITEST_BROWSER_PORT;
  }
  // A typo must not quietly fall back to the port the variable was set to avoid.
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65_535) {
    throw new Error(`${PORT_VARIABLE} must be a port number from 1 to 65535, not '${value}'.`);
  }
  return port;
}

/** What the Vitest preset is configured with. */
export interface TmVitestConfigOptions {
  /** The watchdog's limits and where its report goes. */
  readonly watchdog?: TmVitestWatchdogOptions;
}

/**
 * The Vitest preset: Vitest's default reporters, then the watchdog; and before each test, the
 * restore of every spy made with `vi.spyOn` and of every global and environment variable stubbed
 * with `vi.stubGlobal` or `vi.stubEnv`; and after each test, the release of the focus it left in a
 * field, before the TestBed is reset.
 *
 * Naming any reporter replaces Vitest's defaults, so the preset names them again as Vitest picks
 * them itself: the agent reporter under a coding agent (as `std-env` detects one), else the default
 * reporter, then on GitHub Actions the annotations reporter.
 *
 * The unit-test builder runs a browser project's files one after another in one page per worker
 * (`isolate: false`), and Vitest's browser tester, unlike its Node runner, restores no mock between
 * files. A spy one file leaves on a prototype, such as a mocked `HTMLAnchorElement.prototype.click`,
 * would otherwise stay in force for whichever files follow it in the same page, which depends on
 * how the run splits the files between its workers. A test therefore starts from the real
 * implementations, whatever ran before it in its page or its file.
 *
 * A field that acts as focus leaves it, such as an entity picker with text typed in it, would
 * otherwise act during the TestBed's reset, when Chromium fires `focusout` on the element being
 * removed: its handler then reads an injector that is gone, and the error fails the whole run
 * outside any test. A spec's own `afterEach` runs before the preset's, so a spec leaves the reset
 * to the unit-test builder, which resets the TestBed after every test.
 *
 * The browser server listens on {@link TM_VITEST_BROWSER_PORT}, or on the port the
 * `TELLMA_VITEST_BROWSER_PORT` environment variable names, or the next free port when another run
 * holds it, so runs in parallel worktrees each find their own.
 *
 * @param options - The watchdog's limits.
 * @returns The configuration, for the unit-test builder's `runnerConfig`.
 * @throws Error when `TELLMA_VITEST_BROWSER_PORT` is set to anything but a port number.
 *
 * @example
 * ```js
 * // vitest-base.config.mjs: a two-minute stall limit
 * import { tmVitestConfig } from '@tellma/core-tools/vitest';
 *
 * export default tmVitestConfig({ watchdog: { stallMs: 120_000 } });
 * ```
 */
export function tmVitestConfig(options: TmVitestConfigOptions = {}): ViteUserConfig {
  // Vitest's own choice when no reporter is named, read from the same detection it uses.
  const defaults = [isAgent ? 'agent' : 'default'];
  if (process.env['GITHUB_ACTIONS'] === 'true') {
    defaults.push('github-actions');
  }
  return {
    test: {
      reporters: [...defaults, new TmVitestWatchdog(options.watchdog)],
      // Before each test: what an earlier test, or an earlier file in the same page, patched with
      // vi.spyOn, vi.stubGlobal or vi.stubEnv is put back, so no test inherits another's mocks.
      restoreMocks: true,
      unstubGlobals: true,
      unstubEnvs: true,
      // After each test: focus leaves the field the test left it in, before the TestBed's reset. The
      // builder's own setup files come first in the merged list, so their hooks run after this one's.
      setupFiles: [fileURLToPath(new URL('./release-focus.js', import.meta.url))],
      // The browser server's first port, clear of the default ephemeral ranges unless the environment
      // moves it; a port in use moves it on.
      browser: { api: { port: browserPort(), strictPort: false } },
    },
  };
}

/** The preset with the watchdog's default limits. */
const preset: ViteUserConfig = tmVitestConfig();

export default preset;
