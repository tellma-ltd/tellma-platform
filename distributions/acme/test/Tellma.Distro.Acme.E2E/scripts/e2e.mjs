// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * Runs the Acme browser suite. It picks the e2e host's port, ACME_WEB_E2E
 * from the worktree's .dev-ports.local or else one the OS assigns, so it
 * never collides with the development host on ACME_WEB nor with another
 * worktree, and hands it to playwright.config.ts as ACME_E2E_PORT. The
 * config's webServer then starts the e2e host (host/acme-e2e-host.mjs) on it.
 *
 * Every argument passes through to `playwright test` unchanged, which is how
 * the tiers select their tests: the pull-request tier runs
 * `--grep-invert "@nightly|@perf"` and the nightly tier `--grep "@nightly|@perf"`.
 *
 * Usage: pnpm --dir distributions/acme/test/Tellma.Distro.Acme.E2E run e2e [playwright args...]
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { hostPort } from './host-port.mjs';

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const playwrightCli = require.resolve('@playwright/test/cli', { paths: [packageDir] });

// --- The port: the worktree's, or the OS's ---
const port = await hostPort('ACME_WEB_E2E');

// --- The caller's paths: the host runs in this package's folder, so a relative webroot is made absolute here ---
const env = { ...process.env, ACME_E2E_PORT: String(port) };
if (env['TELLMA_E2E_WEBROOT']) {
  env['TELLMA_E2E_WEBROOT'] = resolve(process.cwd(), env['TELLMA_E2E_WEBROOT']);
}

// --- The run: Playwright in this package, its exit code the script's ---
// A run killed by a signal has no exit code and counts as a failure: a suite
// that did not finish must never read as green.
const child = spawn(process.execPath, [playwrightCli, 'test', ...process.argv.slice(2)], {
  cwd: packageDir,
  env,
  stdio: 'inherit',
});
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
