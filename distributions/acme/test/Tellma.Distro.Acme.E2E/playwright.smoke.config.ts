// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { defineConfig, devices } from '@playwright/test';

import { SMOKE_TENANT } from './smoke/smoke-tenant';

/** This package's directory, which every path below is relative to. */
const packageDir = dirname(fileURLToPath(import.meta.url));

/** The smoke's own output: the host's log, mail drop and blob root, the kept sign-in, the report. */
const smokeDir = join(packageDir, '.artifacts', 'smoke');

/**
 * The e2e host's port, which scripts/smoke.mjs picks (ACME_WEB_SMOKE from
 * .dev-ports.local, or one the OS assigns). Every worker loads this file
 * again, so the facts below come from the environment or are fixed paths.
 */
const port = Number(process.env['ACME_E2E_PORT']);
if (!Number.isInteger(port) || port <= 0) {
  throw new Error(
    'ACME_E2E_PORT is not set. Run the smoke through `pnpm run smoke` (scripts/smoke.mjs).',
  );
}

// --- The host's facts and inputs, published to the host and to the flow's helpers ---
// The smoke runs the Acme e2e host over databases of its own, Tellma.smoke.<DB_SUFFIX>.acme.*, so
// the tenant it provisions never reaches the browser suite's databases, whose flows count the
// seeded tenants; and it keeps its output apart from the suite's.
const origin = `https://localhost:${port}`;
process.env['TELLMA_E2E_ORIGIN'] = origin;
process.env['TELLMA_E2E_MAIL_DROP'] = join(smokeDir, 'host', 'mail');
process.env['TELLMA_E2E_STATE_DIR'] = join(smokeDir, 'state');
process.env['TELLMA_E2E_HOST_DIR'] = join(smokeDir, 'host');
process.env['TELLMA_E2E_DATABASES'] = 'smoke';
process.env['TELLMA_E2E_PROVISION'] = `${SMOKE_TENANT.id}=${SMOKE_TENANT.name}`;

export default defineConfig({
  testDir: './smoke',
  // The flow signs in, which waits for an emailed code the first time, and
  // then opens five pages, each one's code loading cold.
  timeout: 3 * 60_000,
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env['CI'],
  // A smoke runs once: a failure keeps its trace, and a retry would only hide a flake.
  retries: 0,
  reporter: [
    ['html', { outputFolder: join(smokeDir, 'report'), open: 'never' }],
    ['list', { printSteps: true }],
  ],
  outputDir: join(smokeDir, 'results'),
  use: {
    baseURL: origin,
    // As in the browser suite's configuration: no runner's browser trusts the host's development
    // certificate, and Chromium registers no service worker past a certificate error without the
    // switch.
    ignoreHTTPSErrors: true,
    launchOptions: { args: ['--ignore-certificate-errors'] },
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], locale: 'en-US' } }],
  webServer: {
    // The host migrates, provisions the smoke's tenant, builds the client and
    // starts the web host; its readiness is the web host's liveness probe.
    command: 'node host/acme-e2e-host.mjs',
    cwd: packageDir,
    url: `${origin}/health/live`,
    ignoreHTTPSErrors: true,
    reuseExistingServer: false,
    // A cold client build takes about five minutes and a fresh database's
    // migration and provisioning a few more; twenty minutes stops a hung start in time.
    timeout: 20 * 60_000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
