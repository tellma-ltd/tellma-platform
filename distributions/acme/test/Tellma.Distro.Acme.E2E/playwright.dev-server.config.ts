// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { defineConfig } from '@playwright/test';

/** This package's directory, which every path below is relative to. */
const packageDir = dirname(fileURLToPath(import.meta.url));

/** The check's own output: its report and results. */
const checkDir = join(packageDir, '.artifacts', 'dev-server');

/**
 * The development server's port, which scripts/dev-server.mjs picks
 * (ACME_CLIENT_CHECK from .dev-ports.local, or one the OS assigns). Every
 * worker loads this file again, so the port comes from the environment.
 */
const port = Number(process.env['ACME_DEV_SERVER_PORT']);
if (!Number.isInteger(port) || port <= 0) {
  throw new Error('ACME_DEV_SERVER_PORT is not set. Run the check through scripts/dev-server.mjs.');
}
const origin = `https://localhost:${port}`;

export default defineConfig({
  testDir: './dev-server',
  // The flow reads every script file of the app's build, each one compiled by the server on its first request.
  timeout: 5 * 60_000,
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env['CI'],
  // The check runs once: a retry would only hide a flake.
  retries: 0,
  reporter: [
    ['html', { outputFolder: join(checkDir, 'report'), open: 'never' }],
    ['list', { printSteps: true }],
  ],
  outputDir: join(checkDir, 'results'),
  use: {
    baseURL: origin,
    // The server answers with the ASP.NET Core development certificate, which no runner trusts.
    ignoreHTTPSErrors: true,
  },
  webServer: {
    // The Acme client's development loop, as a developer starts it (`pnpm start`): the emit, the
    // boot script and brand files, then `ng serve` on the port given. No web host runs behind it,
    // so the server's own paths, which it proxies to one, go unanswered.
    command: `pnpm --dir ../../src/Tellma.Distro.Acme.Client start --port ${port}`,
    cwd: packageDir,
    url: `${origin}/`,
    ignoreHTTPSErrors: true,
    reuseExistingServer: false,
    // The emit builds the Migrator first and the first compile of the app takes a minute or two
    // (up to about five on a fresh clone); fifteen minutes stops a hung start in time.
    timeout: 15 * 60_000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
