// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * The development server's check, in one command: it serves the Acme client
 * as a developer does (`pnpm start`: the emit, then `ng serve` over HTTPS)
 * and runs `playwright.dev-server.config.ts`, which loads the app's
 * signed-out page in Chromium and reads every script file of its build, lazy
 * ones included, so a package the development server cannot resolve, or
 * serves without an export the app imports, fails the check, as it would
 * break every page. No web host or database runs behind it.
 *
 * The server's port is ACME_CLIENT_CHECK from the worktree's .dev-ports.local,
 * else one the OS assigns, so the check never collides with a development
 * server on ACME_CLIENT. Every argument passes through to `playwright test`.
 *
 * Usage: node distributions/acme/test/Tellma.Distro.Acme.E2E/scripts/dev-server.mjs [playwright args...]
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { hostPort } from './host-port.mjs';

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const playwrightCli = require.resolve('@playwright/test/cli', { paths: [packageDir] });

// --- The run: Playwright in this package, its exit code the script's ---
const port = await hostPort('ACME_CLIENT_CHECK');
const env = { ...process.env, ACME_DEV_SERVER_PORT: String(port) };
console.log(
  `[dev-server] serving the Acme client on https://localhost:${port} (the emit and the first compile first), then loading its page and reading its script files`,
);
const child = spawn(
  process.execPath,
  [playwrightCli, 'test', '--config', 'playwright.dev-server.config.ts', ...process.argv.slice(2)],
  { cwd: packageDir, env, stdio: 'inherit' },
);

// A run killed by a signal has no exit code and counts as a failure: a check that did not finish
// must never read as passed.
child.on('exit', (code, signal) => {
  const status = code ?? (signal ? 1 : 0);
  if (status === 0) {
    console.log('[dev-server] passed.');
  } else {
    const report = relative(process.cwd(), join(packageDir, '.artifacts', 'dev-server', 'report'));
    console.error(
      `[dev-server] failed. The report is ${report} (open it with \`pnpm --dir ${relative(process.cwd(), packageDir) || '.'} exec playwright show-report .artifacts/dev-server/report\`).`,
    );
  }
  process.exit(status);
});
