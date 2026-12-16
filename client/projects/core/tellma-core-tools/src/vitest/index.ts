/**
 * The Vitest preset of a Tellma client workspace: the unit runner's reporters, with a watchdog
 * that ends a run which stops making progress and writes what was pending; the restore of every
 * spy and stub before each test; and the browser server's port, outside every operating system's
 * range of ephemeral ports.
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

import { isAgent } from 'std-env';
import type { ViteUserConfig } from 'vitest/config';

import { TmVitestWatchdog, type TmVitestWatchdogOptions } from './watchdog.js';

export { TM_VITEST_EXIT_MS, TM_VITEST_STALL_MS, TmVitestWatchdog, type TmVitestWatchdogOptions } from './watchdog.js';

/**
 * The port the browser server of a browser-mode run listens on first; when another run holds it,
 * the server takes the next free one.
 *
 * Vitest's own default, 63315, lies in the range Windows hands out as ephemeral ports (49152 to
 * 65535), from which Windows also reserves blocks for Hyper-V, WSL and Docker. A reserved block
 * that covers it fails the run before any test with `listen EACCES`, since the server moves on only
 * from a port in use; and a listening port in that range shares its numbers with the outgoing
 * connections the browser opens to the server. This port lies below the ephemeral ranges of
 * Windows, macOS (49152 and up) and Linux (32768 and up), so the blocks Windows reserves from its
 * ephemeral range never cover it.
 */
export const TM_VITEST_BROWSER_PORT = 31315;

/** What the Vitest preset is configured with. */
export interface TmVitestConfigOptions {
  /** The watchdog's limits and where its report goes. */
  readonly watchdog?: TmVitestWatchdogOptions;
}

/**
 * The Vitest preset: Vitest's default reporters, then the watchdog; and before each test, the
 * restore of every spy made with `vi.spyOn` and of every global and environment variable stubbed
 * with `vi.stubGlobal` or `vi.stubEnv`.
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
 * The browser server listens on {@link TM_VITEST_BROWSER_PORT}, or the next free port when another
 * run holds it, so runs in parallel worktrees each find their own.
 *
 * @param options - The watchdog's limits.
 * @returns The configuration, for the unit-test builder's `runnerConfig`.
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
      // The browser server's first port, clear of every ephemeral range; a port in use moves it on.
      browser: { api: { port: TM_VITEST_BROWSER_PORT, strictPort: false } },
    },
  };
}

/** The preset with the watchdog's default limits. */
const preset: ViteUserConfig = tmVitestConfig();

export default preset;
