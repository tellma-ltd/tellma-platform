// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * Opens a page of the app in a Firefox of its own and reloads it, for
 * specs/firefox-process.spec.ts, which reads what the browser reported from
 * Playwright's protocol log. Playwright writes that log only for a process
 * started with DEBUG set, so the loads run here rather than in the spec.
 *
 * Before each load it writes a line `load: <name>` to stderr, among the log's
 * lines, and after it the document's opener policy, as `policy: <value>`.
 *
 * Usage: DEBUG=pw:protocol node scripts/firefox-load.mjs <url> <launch options as JSON>
 */
import { firefox } from '@playwright/test';

const [url, options] = process.argv.slice(2);
if (url === undefined || options === undefined) {
  throw new Error('Usage: node scripts/firefox-load.mjs <url> <launch options as JSON>');
}

const browser = await firefox.launch(JSON.parse(options));
try {
  // Only the documents matter: without scripts the signed-out app stays where it was opened.
  const context = await browser.newContext({ ignoreHTTPSErrors: true, javaScriptEnabled: false });
  const page = await context.newPage();

  // --- The two loads, each told apart in the log ---
  for (const [name, load] of /** @type {const} */ ([
    ['first', () => page.goto(url)],
    ['reload', () => page.reload()],
  ])) {
    console.error(`load: ${name}`);
    const response = await load();
    console.error(`policy: ${response?.headers()['cross-origin-opener-policy'] ?? 'none'}`);
  }
} finally {
  await browser.close();
}
