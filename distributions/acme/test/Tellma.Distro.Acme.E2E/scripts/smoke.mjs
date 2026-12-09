// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * The smoke of a clean clone, in one command: it checks the machine, installs
 * Chromium for Playwright when it is missing, and runs the smoke's flow
 * (playwright.smoke.config.ts) on the Acme e2e host. The host brings up SQL
 * Server, migrates the catalog, the identity store and the seed's tenants,
 * provisions a tenant of the smoke's own, builds the client app and starts
 * the web host with the in-process identity engine; the flow signs the
 * development administrator in and opens the tenant's home, a search page,
 * a record's details and the stock admin pages.
 *
 * The host's port is ACME_WEB_SMOKE from the worktree's .dev-ports.local, else
 * one the OS assigns. The host's own inputs (TELLMA_E2E_SQL,
 * TELLMA_E2E_WEBROOT, TELLMA_E2E_CONFIGURATION and the rest) apply as they do
 * to the browser suite. Every argument passes through to `playwright test`.
 *
 * Usage: pnpm run smoke   (from the repository root)
 *        node distributions/acme/test/Tellma.Distro.Acme.E2E/scripts/smoke.mjs [playwright args...]
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { hostPort } from './host-port.mjs';

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const smokeDir = join(packageDir, '.artifacts', 'smoke');
const windows = process.platform === 'win32';
const require = createRequire(import.meta.url);

// --- The machine: what the host needs, checked before a five-minute build can fail on it ---
const problems = [];
const nodeMajor = Number(process.versions.node.split('.')[0]);
if (nodeMajor < 24) {
  problems.push(`Node.js 24 or later runs the smoke; this is ${process.versions.node}.`);
}
if (spawnSync('dotnet', ['--version'], { stdio: 'ignore' }).status !== 0) {
  problems.push(
    "The .NET SDK is not on the PATH: install the version the repository's global.json names.",
  );
}
const sql =
  process.env['TELLMA_E2E_SQL'] ||
  process.env['TELLMA_TEST_SQL'] ||
  (windows ? 'localdb' : 'container');
if (sql === 'localdb' && spawnSync('sqllocaldb', ['info'], { stdio: 'ignore' }).status !== 0) {
  problems.push(
    'SQL Server Express LocalDB is not installed (sqllocaldb did not run). Install it, or set TELLMA_E2E_SQL to `container` (Docker) or to a SQL Server connection string.',
  );
} else if (sql === 'localdb') {
  // The platform's date and calendar queries need SQL Server 2022 (version 16). An older default
  // instance still runs most of the flow, so it warns rather than stops.
  const info = spawnSync('sqllocaldb', ['info', 'MSSQLLocalDB'], { encoding: 'utf8' });
  const major = /Version:\s*(\d+)\./.exec(info.stdout ?? '')?.[1];
  if (major !== undefined && Number(major) < 16) {
    console.warn(
      `[smoke] LocalDB's MSSQLLocalDB instance is version ${major}; the platform needs SQL Server 2022 (16), and some date and calendar queries fail on older versions. Create a 2022 instance beside it (sqllocaldb create MSSQLLocalDB16 16.0 -s) and set TELLMA_E2E_SQL to "Server=(localdb)\\MSSQLLocalDB16;Integrated Security=True;TrustServerCertificate=True".`,
    );
  }
}
if (sql === 'container' && spawnSync('docker', ['info'], { stdio: 'ignore' }).status !== 0) {
  problems.push(
    'Docker is not running (docker info failed), and the smoke runs SQL Server in a container. Start Docker, or set TELLMA_E2E_SQL to a SQL Server connection string.',
  );
}
/** @type {{ chromium: import('@playwright/test').BrowserType } | undefined} */
let playwright;
try {
  playwright = await import('@playwright/test');
} catch {
  problems.push('The packages are not installed: run `pnpm install` at the repository root.');
}
if (problems.length > 0) {
  for (const problem of problems) {
    console.error(`[smoke] ${problem}`);
  }
  process.exit(1);
}

// The web host's sign-in calls its own HTTPS origin, so .NET must trust the development
// certificate. The host trusts it itself on Linux; on Windows trusting asks, so it is the user's
// step. A certificate trusted through the machine's store (as on CI) may not pass this check, so
// a miss warns rather than stops.
if (
  windows &&
  spawnSync('dotnet', ['dev-certs', 'https', '--check', '--trust'], { stdio: 'ignore' }).status !==
    0
) {
  console.warn(
    '[smoke] The ASP.NET development certificate is not trusted for this user, and the sign-in will fail without it. Run `dotnet dev-certs https --trust` once and accept the prompt.',
  );
}

// --- Chromium, installed once ---
const playwrightCli = require.resolve('@playwright/test/cli', { paths: [packageDir] });
if (!existsSync(playwright.chromium.executablePath())) {
  console.log('[smoke] installing Chromium for Playwright (once)');
  const installed = spawnSync(process.execPath, [playwrightCli, 'install', 'chromium'], {
    cwd: packageDir,
    stdio: 'inherit',
  });
  if (installed.status !== 0) {
    console.error(
      '[smoke] Chromium did not install. On Linux, `pnpm --dir distributions/acme/test/Tellma.Distro.Acme.E2E exec playwright install --with-deps chromium` also installs the system libraries it needs.',
    );
    process.exit(1);
  }
}

// On a minimal Linux the download succeeds but the browser cannot start for missing system
// libraries, which the flow would only find after the host's minutes of setup. A launch now
// finds it in a second and names the one-time fix.
try {
  const browser = await playwright.chromium.launch();
  await browser.close();
} catch (error) {
  const reason = error instanceof Error ? error.message.split('\n')[0] : String(error);
  console.error(`[smoke] Chromium does not start: ${reason}`);
  if (!windows) {
    console.error(
      '[smoke] Install its system libraries once: `sudo pnpm --dir distributions/acme/test/Tellma.Distro.Acme.E2E exec playwright install-deps chromium`.',
    );
  }
  process.exit(1);
}

// --- The run: Playwright in this package, its exit code the script's ---
const port = await hostPort('ACME_WEB_SMOKE');
const env = { ...process.env, ACME_E2E_PORT: String(port) };
if (env['TELLMA_E2E_WEBROOT']) {
  // The host runs in this package's folder, so a relative webroot is made absolute here.
  env['TELLMA_E2E_WEBROOT'] = resolve(process.cwd(), env['TELLMA_E2E_WEBROOT']);
}
console.log(
  `[smoke] running on https://localhost:${port}: SQL Server, migrate, provision, the client build and the web host first, then the flow`,
);
const child = spawn(
  process.execPath,
  [playwrightCli, 'test', '--config', 'playwright.smoke.config.ts', ...process.argv.slice(2)],
  { cwd: packageDir, env, stdio: 'inherit' },
);

// A run killed by a signal has no exit code and counts as a failure: a smoke that did not finish
// must never read as passed.
child.on('exit', (code, signal) => {
  const status = code ?? (signal ? 1 : 0);
  const where = (path) => relative(process.cwd(), path) || '.';
  if (status === 0) {
    console.log('[smoke] passed.');
  } else {
    console.error(
      `[smoke] failed. The host's log is ${where(join(smokeDir, 'host', 'host.log'))}, and the report with the failure's trace is ${where(join(smokeDir, 'report'))} (open it with \`pnpm --dir ${where(packageDir)} exec playwright show-report .artifacts/smoke/report\`).`,
    );
  }
  process.exit(status);
});
