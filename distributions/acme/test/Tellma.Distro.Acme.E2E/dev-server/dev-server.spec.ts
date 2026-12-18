// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type APIRequestContext, expect, type Page, test } from '@playwright/test';

// The development server's check: the Acme client served as a developer
// serves it (`pnpm start`, the unbuilt app on the development server), its
// signed-out page loaded in the browser and every script file of its build
// read, lazy ones included. The server rewrites each package a file imports
// to a file it serves from its dependency cache, and answers an error instead
// when it cannot resolve one, which shows the error overlay on every page; a
// package it serves may also lack an export the app imports, which only the
// browser's evaluation of the modules finds. A production build resolves
// packages its own way, so only serving the app this way finds such a break.

/** The most script files the walk reads before it stops as runaway. */
const MOST_FILES = 5_000;

/** How many files the walk reads at once. */
const AT_ONCE = 16;

/**
 * The paths of the server's own files and of the packages it serves from its
 * dependency cache: each must load, but the walk reads no imports in them,
 * since a package's comments can show imports that it never makes.
 */
const OPAQUE = /^\/@vite\/|\/\.?vite\/deps(?:_temp_[^/]*)?\//u;

/** The console's words for a module the browser could not fetch, link or evaluate. */
const MODULE_ERROR =
  /does not provide an export named|Failed to fetch dynamically imported module|Failed to resolve module specifier|Importing a module script failed|error loading dynamically imported module/u;

/** The signed-out page's heading and its button, in English, the browser's language here. */
const SIGNED_OUT = { heading: 'You signed out', button: 'Sign in' } as const;

/** A script file that did not load, and why. */
interface Unloaded {
  /** The file's path on the server, or the import that names it. */
  readonly file: string;
  /** What went wrong: the status and the start of the answer, or the import left unresolved. */
  readonly why: string;
}

/**
 * The imports a script file names: its static imports and re-exports, each
 * at the start of a line as the build writes them, and its dynamic imports
 * of a quoted path. Text that only looks like an import, inside a string or
 * a call, never matches.
 *
 * @param source - The file's text.
 * @returns The specifiers, each once.
 */
function importsOf(source: string): readonly string[] {
  const specifiers = new Set<string>();
  const patterns = [
    /^\s*(?:import|export)\b[^;'"`]*?\bfrom\s*["']([^"'\s]+)["']/gmu,
    /^\s*import\s*["']([^"'\s]+)["']/gmu,
    /\bimport\(\s*["']([^"'\s]+)["']\s*\)/gu,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      specifiers.add(match[1]!);
    }
  }
  return [...specifiers];
}

/**
 * Reads every script file the page's scripts reach, through their imports,
 * and reports those that did not load: an error answer, or a package import
 * the server left as it was, which no browser can resolve.
 *
 * @param request - The request context, on the server's origin.
 * @param origin - The server's origin.
 * @param entries - The page's own scripts, by URL.
 * @returns The files that did not load, and how many were read.
 */
async function walk(
  request: APIRequestContext,
  origin: string,
  entries: readonly string[],
): Promise<{ readonly unloaded: readonly Unloaded[]; readonly read: number }> {
  const seen = new Set<string>(entries);
  const queue = [...entries];
  const unloaded: Unloaded[] = [];
  while (queue.length > 0 && seen.size <= MOST_FILES) {
    // --- A batch of files, read at once ---
    const batch = queue.splice(0, AT_ONCE);
    await Promise.all(
      batch.map(async (url) => {
        const path = url.slice(origin.length);
        const response = await request.get(url);
        const body = await response.text();
        if (response.status() !== 200) {
          unloaded.push({ file: path, why: `${response.status()}: ${body.slice(0, 300)}` });
          return;
        }
        if (OPAQUE.test(path)) {
          return;
        }
        // --- Its imports: a path is read in turn; a package name means the server left it unresolved ---
        for (const specifier of importsOf(body)) {
          if (/^(?:data|blob|node):/u.test(specifier)) {
            continue;
          }
          if (!/^(?:\.{0,2}\/|https?:)/u.test(specifier)) {
            unloaded.push({
              file: path,
              why: `imports "${specifier}", which the server did not resolve`,
            });
            continue;
          }
          const next = new URL(specifier, url);
          if (next.origin !== origin) {
            continue;
          }
          next.hash = '';
          if (!seen.has(next.href)) {
            seen.add(next.href);
            queue.push(next.href);
          }
        }
      }),
    );
  }
  expect(seen.size, 'the walk ended before it ran away').toBeLessThanOrEqual(MOST_FILES);
  return { unloaded, read: seen.size };
}

/**
 * Watches a page for the ways a script fails in the browser: an uncaught
 * error, a module the console reports it could not fetch, link or evaluate,
 * and a script request that failed or was answered with an error.
 *
 * @param page - The page, before it loads anything.
 * @returns The failures seen so far, each described in a line.
 */
function scriptFailures(page: Page): readonly string[] {
  const failures: string[] = [];
  const pathOf = (url: string): string => {
    const { pathname, search } = new URL(url);
    return pathname + search;
  };
  page.on('pageerror', (error) => failures.push(`uncaught: ${error.name}: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' && MODULE_ERROR.test(message.text())) {
      failures.push(`console: ${message.text()}`);
    }
  });
  page.on('requestfailed', (request) => {
    if (request.resourceType() === 'script') {
      failures.push(`${pathOf(request.url())}: ${request.failure()?.errorText ?? 'failed'}`);
    }
  });
  page.on('response', (response) => {
    if (response.request().resourceType() === 'script' && response.status() >= 400) {
      failures.push(`${pathOf(response.url())}: ${response.status()}`);
    }
  });
  return failures;
}

test('the app runs in the browser: its signed-out page renders, every script evaluated', async ({
  page,
}) => {
  const failures = scriptFailures(page);

  // --- The signed-out page: it needs no session and makes no server request, so it renders with no
  // web host behind the server, after the main bundle and the page's own chunks have evaluated ---
  await page.goto('/signed-out');
  const rendered = await page
    .getByRole('heading', { level: 1, name: SIGNED_OUT.heading })
    .waitFor({ timeout: 60_000 })
    .then(
      () => true,
      () => false,
    );
  if (rendered) {
    // The scripts the page loads after it renders, such as the ones it fetches at idle.
    await page.waitForLoadState('networkidle');
  }

  // --- The scripts that failed come first, by name: a page that never renders is their symptom ---
  expect(failures, 'the scripts that failed in the browser').toEqual([]);
  expect(rendered, 'the signed-out page rendered').toBe(true);
  await expect(page.getByRole('button', { name: SIGNED_OUT.button })).toBeVisible();
});

test('the development server serves the app, and every script file of its build loads', async ({
  request,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;

  // --- The page: the app's shell, with its boot script and its module entry points ---
  const shell = await request.get('/');
  expect(shell.status()).toBe(200);
  const html = await shell.text();
  const scripts = [
    ...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/gu),
    ...html.matchAll(/<link\b[^>]*\brel="modulepreload"[^>]*\bhref="([^"]+)"/gu),
  ].map((match) => match[1]!);
  expect(scripts, "the shell's scripts").toContainEqual(expect.stringMatching(/tm-boot\.js$/u));
  expect(html, "the shell's module scripts").toMatch(/<script\b[^>]*\btype="module"/u);

  // --- Every script file the entry points reach, lazy ones included ---
  const entries = [...new Set(scripts)].map((src) => new URL(src, `${origin}/`).href);
  const { unloaded, read } = await walk(request, origin, entries);
  test.info().annotations.push({ type: 'files', description: `${read} script files read` });
  expect(
    unloaded.map((file) => `${file.file}: ${file.why}`),
    'the script files that did not load',
  ).toEqual([]);
});
