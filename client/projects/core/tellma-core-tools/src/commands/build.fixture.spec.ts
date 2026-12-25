// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { createHash } from 'node:crypto';
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { copyFixtureApp, fakeRunner, FIXTURES_DIR } from '../../fixtures/fake-emit.js';
import { TM_CLI_EXIT, tmRunCli } from '../cli/tellma-client.js';
import { tmNodeProcessRunner, type TmProcessOptions } from '../common/process.js';
import { tmListFiles } from '../common/files.js';
import { tmAttribute, tmElements, tmParseDocument } from '../common/html.js';
import { tmReadInitialFiles } from '../output/preloads.js';
import { tmCodeFromSources, tmReadSourceMap } from '../output/source-attribution.js';
import { TmBuildGraph, tmCorePrimaryModules, tmEntryPointChunk } from '../output/stats.js';

// The real build of the fixture app: one `ng build`, then the build's later
// steps on its output. The output checks then run again on copies of that
// one ng build's output with a fault injected, so each output problem is
// shown to fail the build without building again.

/** The fixture copy the spec builds. */
let app: string;
/** ng build's own output, kept before the build's later steps change it. */
const snapshot = join(FIXTURES_DIR, 'run-fixture-ng-output');
/** The first build's outcome. */
let first: { code: number; out: string; err: string };

const output = (): string => join(app, 'dist', 'fixture');
const browser = (): string => join(output(), 'browser');
const read = (file: string): string => readFileSync(join(browser(), ...file.split('/')), 'utf8');

/** Whether a Node program is ng build. */
const isNgBuild = (args: readonly string[]): boolean => /ng\.js$/.test(args[0] ?? '') && args[1] === 'build';

/**
 * Builds the copy again with ng build's output restored from the snapshot
 * and changed, and the config check answered with no problems.
 */
async function rebuild(change: (browserDir: string) => void): Promise<{ code: number; err: string }> {
  const runner = fakeRunner({
    node: (args, options: TmProcessOptions) => {
      if (isNgBuild(args)) {
        rmSync(output(), { recursive: true, force: true });
        cpSync(snapshot, output(), { recursive: true });
        change(browser());
        return 0;
      }
      if (/config-check-runner\.js$/.test(args[0] ?? '')) {
        const request = JSON.parse(readFileSync(args[1]!, 'utf8')) as { readonly result: string };
        writeFileSync(request.result, JSON.stringify({ problems: [] }));
        return 0;
      }
      return tmNodeProcessRunner.run(process.execPath, args, options);
    },
  });
  let err = '';
  const code = await tmRunCli(['build'], { out: () => undefined, err: (text) => (err += text) }, { cwd: app, runner });
  return { code, err };
}

beforeAll(async () => {
  app = copyFixtureApp('fixture');
  rmSync(snapshot, { recursive: true, force: true });
  const runner = fakeRunner({
    node: async (args, options) => {
      if (!isNgBuild(args)) {
        return undefined;
      }
      const code = await tmNodeProcessRunner.run(process.execPath, args, options);
      cpSync(output(), snapshot, { recursive: true });
      return code;
    },
  });
  let out = '';
  let err = '';
  const code = await tmRunCli(['build'], { out: (text) => (out += text), err: (text) => (err += text) }, { cwd: app, runner });
  first = { code, out, err };
  // A cold ng build of the fixture takes under a minute on a CI runner and
  // minutes on a busy machine. The lint:test config runs this file in a group
  // of its own after every other spec file, so no other file competes with
  // the build, and the limit covers only load from outside the suite.
}, 1_200_000);

afterAll(() => {
  rmSync(app, { recursive: true, force: true });
  rmSync(snapshot, { recursive: true, force: true });
});

describe('tellma-client build on the fixture app', () => {
  it('exits 0 with no problem', () => {
    expect(first.err).toBe('');
    expect(first.code).toBe(TM_CLI_EXIT.success);
    expect(first.out).toContain('Built with 0 error(s) and 0 warning(s).');
    // The fixture's package.json sets its own warn line; the error line is the platform's.
    expect(first.out).toMatch(/^initialJs +\d+\.\d\d +\d+\.\d\d +244 +260 +\d+$/m);
    expect(first.out).toMatch(/^corePrimaryFirstFrame +\d+\.\d\d +\d+\.\d\d +- +56 +[1-9]\d*$/m);
    // The four interactions, each measured from the platform's own page.
    for (const [name, level] of Object.entries({ editableGrid: '165\\.5', reportStudio: '106', firstChart: '209', dashboardEditor: '19' })) {
      expect(first.out, name).toMatch(new RegExp(`^${name} +\\d+\\.\\d\\d +\\d+\\.\\d\\d +- +${level} +[1-9]\\d*$`, 'm'));
    }
    // The lazy page prints on a line of its own with no level, and so does a chunk a budget covers.
    expect(first.out).toMatch(/^lazy:\S*chart-engine\.ts +\d+\.\d\d +\d+\.\d\d +- +- +1$/m);
    expect(first.out).toMatch(/^lazy:src\/app\/review-page\.ts +\d+\.\d\d +\d+\.\d\d +- +- +\d+$/m);
  });

  it('writes the brand files, tm-boot.js and the localized manifest names', () => {
    for (const name of ['wordmark-on-dark.svg', 'wordmark-on-light.svg', 'mark-on-dark.svg', 'mark-on-light.svg']) {
      expect(existsSync(join(browser(), 'brand', name)), name).toBe(true);
    }
    const boot = read('tm-boot.js');
    expect(boot).toContain('"defaultLanguage":"en"');
    expect(boot).toContain('"Distribution_DisplayName":"فكسشر"');
    expect(boot).not.toContain('/*TM_BOOT*/');
    const manifest = JSON.parse(read('manifest.webmanifest')) as Record<string, unknown>;
    expect(manifest['name_localized']).toEqual({ ar: 'فكسشر' });
    expect(manifest['short_name_localized']).toEqual({ ar: 'فكسشر' });
    expect(manifest['name']).toBe('Fixture');
    // The brand files' ratios, defined for the app's code: the fixture's 120 by 24 wordmark and 24 px mark.
    const scripts = readdirSync(browser()).filter((file) => file.endsWith('.js') && file !== 'tm-boot.js');
    const defined = scripts.filter((file) => read(file).includes('{"wordmark-on-dark":5,"wordmark-on-light":5,"mark-on-dark":1,"mark-on-light":1}'));
    expect(defined).toHaveLength(1);
  });

  it('preloads the Latin text font, the Core chunk and the default string pack', () => {
    const html = read('index.html');
    const assets = readdirSync(join(browser(), 'tm-metadata'));
    const core = assets.find((name) => name.startsWith('core-'))!;
    const english = assets.find((name) => name.startsWith('strings-en-'))!;
    expect(html).toContain(`<link rel="preload" href="tm-metadata/${core}" as="fetch" crossorigin>`);
    expect(html).toContain(`<link rel="preload" href="tm-metadata/${english}" as="fetch" crossorigin>`);
    expect(html).not.toContain('strings-ar-');
    expect(html).toMatch(/<link rel="preload" href="media\/noto-sans-latin-wght-normal-[A-Z0-9]{8}\.woff2" as="font" type="font\/woff2" crossorigin>/);
    expect(html).not.toMatch(/href="media\/noto-sans-latin-ext-/);
    // Arabic's face is the locale stylesheet's to fetch, in a launch in Arabic.
    expect(html.match(/as="font"/g)).toHaveLength(1);
    const styles = readdirSync(browser()).filter((file) => file.endsWith('.css')).map(read).join('');
    expect(styles).toMatch(/tm-app:empty:lang\(ar\)::?before\{[^}]*font-family:"?Noto Sans Arabic/);
  });

  it('prefetches the tenantless pages beside the shell, outside the initial JavaScript', () => {
    const html = read('index.html');
    const graph = TmBuildGraph.read(join(output(), 'stats.json'));
    const [tenantless, ...others] = graph.outputsHolding(tmEntryPointChunk('tellma-core', 'shell', 'tm-tenantless'));
    expect(others).toEqual([]);
    expect(html).toContain(`<link rel="prefetch" href="${tenantless}">`);
    // Neither the scripts nor the module preloads reach it, so a tenant's first frame never waits on it.
    const initial = tmReadInitialFiles(html);
    expect(graph.staticClosure([...initial.scripts, ...initial.modulePreloads]).has(tenantless!)).toBe(false);
  });

  it('loads every URL of the built index.html from the root on a deep-link reload', () => {
    const elements = tmElements(tmParseDocument(read('index.html')));
    const base = elements.find((element) => element.tagName === 'base')!;
    // A reload of a tenant's page: the server answers it with this index.html.
    const page = new URL('https://acme.example/17/centers/5');
    const root = new URL(tmAttribute(base, 'href')!, page);
    const urls = elements
      .filter((element) => element !== base)
      .flatMap((element) => [tmAttribute(element, 'src'), tmAttribute(element, 'href')])
      .filter((url): url is string => url !== null);
    expect(urls).toContain('tm-boot.js');
    expect(urls.some((url) => /^main-[A-Z0-9]{8}\.js$/.test(url))).toBe(true);
    for (const url of urls) {
      const resolved = new URL(url, root);
      expect(resolved.origin, url).toBe(page.origin);
      expect(existsSync(join(browser(), ...decodeURIComponent(resolved.pathname).slice(1).split('/'))), url).toBe(true);
    }
  });

  it('copies the worker scripts, and ngsw.json hashes every file it caches as it is', () => {
    expect(existsSync(join(browser(), 'ngsw-worker.js'))).toBe(true);
    expect(existsSync(join(browser(), 'safety-worker.js'))).toBe(true);
    const ngsw = JSON.parse(read('ngsw.json')) as { hashTable: Record<string, string>; appData: unknown; assetGroups: { name: string; urls: string[] }[] };
    expect(Object.keys(ngsw.hashTable).length).toBeGreaterThan(10);
    for (const [url, hash] of Object.entries(ngsw.hashTable)) {
      const bytes = readFileSync(join(browser(), ...url.slice(1).split('/')));
      expect(createHash('sha1').update(bytes).digest('hex'), url).toBe(hash);
    }
    expect(ngsw.appData).toEqual({ version: '1.0.0+fixture', platformVersion: '1.0.0+fixture' });
    const [shell, onDemand] = ngsw.assetGroups;
    expect(shell!.name).toBe('shell');
    expect(shell!.urls).toContain('/index.html');
    expect(shell!.urls).toContain('/tm-boot.js');
    expect(shell!.urls.some((url) => url.startsWith('/tm-metadata/strings-ar-'))).toBe(true);
    expect(shell!.urls.some((url) => url.includes('latin-ext'))).toBe(false);
    expect(shell!.urls.some((url) => url.endsWith('.map') || url.includes('worker'))).toBe(false);
    expect(onDemand).toMatchObject({ name: 'on-demand' });
    // Besides the icons and the manifest, the on-demand group holds the chunks only an
    // on-demand entry point reaches (the support tools'), none of them in the shell group.
    const [chunks, files] = [onDemand!.urls.filter((url) => url.endsWith('.js')), onDemand!.urls.filter((url) => !url.endsWith('.js'))];
    expect(files).toEqual(['/icons/favicon.svg', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png', '/manifest.webmanifest']);
    expect(chunks.length).toBeGreaterThan(0);
    for (const chunk of chunks) {
      expect(chunk).toMatch(/^\/chunk-[A-Z0-9]{8}\.js$/);
      expect(shell!.urls).not.toContain(chunk);
    }
  });

  it("derives the navigation URLs from the routing words", () => {
    const ngsw = JSON.parse(read('ngsw.json')) as { navigationUrls: { positive: boolean; regex: string }[] };
    const navigates = (path: string): boolean =>
      ngsw.navigationUrls.some((url) => url.positive && new RegExp(url.regex).test(path)) &&
      !ngsw.navigationUrls.some((url) => !url.positive && new RegExp(url.regex).test(path));
    for (const path of ['/', '/tenants', '/signed-out', '/12/settings', '/12/list/centers', '/12/apiary']) {
      expect(navigates(path), path).toBe(true);
    }
    for (const path of ['/api', '/api/users', '/bff/login', '/.well-known/openid-configuration', '/signin-oidc', '/12/hub', '/12/blobs/x', '/main-A.js', '/a__b']) {
      expect(navigates(path), path).toBe(false);
    }
  });

  it('keeps the icons only lazy chunks draw out of the initial JavaScript', () => {
    const graph = TmBuildGraph.read(join(output(), 'stats.json'));
    // No module imports Lucide's index. The index re-exports every icon, so
    // once the first frame reaches it, the bundler marks every icon reachable
    // from the first frame and places each icon a lazy chunk draws in a chunk
    // the first frame loads.
    expect([...graph.modules.keys()].filter((path) => path.endsWith('/lucide/dist/esm/lucide.mjs'))).toEqual([]);
    // The session menu's icons, which only its lazy chunk draws, are in the
    // build but in none of the files the first frame loads.
    const initial = tmReadInitialFiles(read('index.html'));
    const initialJs = graph.staticClosure([...initial.scripts, ...initial.modulePreloads]);
    for (const icon of ['user-cog', 'keyboard', 'calendar-days']) {
      const holding = graph.outputsHolding((input) => input.endsWith(`/lucide/dist/esm/icons/${icon}.mjs`));
      expect(holding, icon).not.toEqual([]);
      expect(holding.filter((file) => initialJs.has(file)), icon).toEqual([]);
    }
  });

  it("attributes to the @tellma/core primary the bytes the bundler's stats give its modules in the initial files", () => {
    // The stats count each module's bytes in each file; the source maps cut
    // the same code out of the files. The two must agree, or the primary's
    // figure weighs something other than its code.
    const stats = JSON.parse(readFileSync(join(output(), 'stats.json'), 'utf8')) as {
      outputs: Record<string, { inputs: Record<string, { bytesInOutput: number }> }>;
    };
    const graph = TmBuildGraph.read(join(output(), 'stats.json'));
    const primary = tmCorePrimaryModules(graph);
    const initial = tmReadInitialFiles(read('index.html'));
    const initialJs = graph.staticClosure([...initial.scripts, ...initial.modulePreloads]);
    let counted = 0;
    let attributed = 0;
    for (const file of initialJs) {
      for (const [input, { bytesInOutput }] of Object.entries(stats.outputs[file]!.inputs)) {
        counted += primary.has(input.replace(/\\/g, '/')) ? bytesInOutput : 0;
      }
      const code = tmCodeFromSources(read(file), tmReadSourceMap(join(output(), 'sourcemaps', ...`${file}.map`.split('/'))), (source) => primary.has(source));
      attributed += Buffer.byteLength(code);
    }
    expect(counted).toBeGreaterThan(10_000);
    // The build's own band: code hoisted with no mapping comes with the run before it, a little over.
    expect(attributed).toBeGreaterThanOrEqual(counted * 0.995 - 16);
    expect(attributed).toBeLessThanOrEqual(counted * 1.01 + 16);
  });

  it("names the chunk optimizer's chunks by their content, and leaves none that no import reaches", () => {
    // Angular's chunk optimizer ran: its Rollup chunks import the main entry they share code with.
    const graph = TmBuildGraph.read(join(output(), 'stats.json'));
    const initial = tmReadInitialFiles(read('index.html'));
    const main = initial.scripts.find((file) => file.startsWith('main-'))!;
    expect([...graph.outputs.values()].some((chunk) => chunk.imports.some((edge) => edge.kind === 'static' && edge.path === main))).toBe(true);
    // The optimizer can add back esbuild outputs Rollup did not use; the build deletes those orphans and
    // lists them, and the checks below show that none is left and the app reaches every chunk.
    expect(first.out).toMatch(
      /^\[tellma-client\] Named [1-9]\d* chunks by their content(?:; deleted [1-9]\d* that no import reaches \((?:chunk-[0-9A-Z]+\.js)(?:, chunk-[0-9A-Z]+\.js)*\))?$/m,
    );
    // The stats list exactly the chunks the output holds, and the app reaches every one of them.
    const chunks = tmListFiles(browser()).filter((file) => file.endsWith('.js') && !['tm-boot.js', 'ngsw-worker.js', 'safety-worker.js'].includes(file));
    expect([...graph.outputs.keys()].sort()).toEqual(chunks);
    expect([...graph.reach(initial.scripts)].sort()).toEqual(chunks);
    for (const chunk of chunks) {
      expect(chunk).toMatch(/^(?:main|chunk)-[0-9A-HJKMNP-TV-Z]{8}\.js$/);
      // Each chunk's text names exactly the chunks the stats say it imports. The text is read once:
      // reading it again for every other chunk is quadratic in file reads.
      const text = read(chunk);
      const named = chunks.filter((other) => text.includes(`'./${other}'`) || text.includes(`"./${other}"`));
      expect(named, chunk).toEqual([...new Set(graph.outputs.get(chunk)!.imports.map((edge) => edge.path))].sort());
    }
  });

  it('moves the source maps out of the deployable output', () => {
    expect(tmListFiles(browser()).filter((file) => file.endsWith('.map'))).toEqual([]);
    expect(tmListFiles(join(output(), 'sourcemaps')).some((file) => /^main-[A-Z0-9]{8}\.js\.map$/.test(file))).toBe(true);
  });
});

describe('the output checks on the fixture app', () => {
  it('fail an event-handler attribute in the built index.html', { timeout: 300_000 }, async () => {
    const run = await rebuild((dir) => {
      const file = join(dir, 'index.html');
      writeFileSync(file, readFileSync(file, 'utf8').replace('<body>', '<body onload="start()">'));
    });
    expect(run.code).toBe(TM_CLI_EXIT.problem);
    expect(run.err).toBe(
      'index-html-invalid dist/fixture/browser/index.html fixture - No element may carry an event handler attribute (on*), which the Content Security Policy refuses.\n',
    );
  });

  it('cache a file whose name holds regular expression characters', { timeout: 300_000 }, async () => {
    const name = 'icon(1) [2026].png';
    const run = await rebuild((dir) => cpSync(join(dir, 'icons', 'icon-192.png'), join(dir, 'icons', name)));
    expect(run.err).toBe('');
    expect(run.code).toBe(TM_CLI_EXIT.success);
    const ngsw = JSON.parse(read('ngsw.json')) as { hashTable: Record<string, string>; assetGroups: { name: string; urls: string[] }[] };
    expect(ngsw.assetGroups[1]!.urls).toContain(`/icons/${name}`);
    expect(ngsw.hashTable).toHaveProperty([`/icons/${name}`]);
  });

  it('fail a script without a hashed name', { timeout: 300_000 }, async () => {
    const run = await rebuild((dir) => writeFileSync(join(dir, 'legacy.js'), 'void 0;'));
    expect(run.code).toBe(TM_CLI_EXIT.problem);
    expect(run.err).toMatch(/^unhashed-asset legacy\.js fixture - /);
  });

  it('fail a figure over its error level, and pass one over its warn level', { timeout: 300_000 }, async () => {
    const file = join(app, 'package.json');
    const own = (JSON.parse(readFileSync(file, 'utf8')) as { tellma: Record<string, unknown> }).tellma['budgets'] as Record<string, unknown>;
    // Each case's levels go over the fixture's own, so its own warn line holds for the figures a case leaves alone.
    const budgets = (value: Record<string, unknown> | undefined): void => {
      const manifest = JSON.parse(readFileSync(file, 'utf8')) as { tellma: Record<string, unknown> };
      manifest.tellma['budgets'] = { ...own, ...value };
      writeFileSync(file, JSON.stringify(manifest, null, 2));
    };
    try {
      budgets({ initialCss: { error: 0.1 } });
      const exceeded = await rebuild(() => undefined);
      expect(exceeded.code).toBe(TM_CLI_EXIT.problem);
      expect(exceeded.err).toMatch(/^budget-exceeded budget:initialCss fixture - [\d.]+ KB gzip is over the budget's error level of 0\.1 KB\.\n$/);

      // The primary's line fails the same way; a lowered level needs no note.
      budgets({ corePrimaryFirstFrame: { error: 0.1 } });
      const primary = await rebuild(() => undefined);
      expect(primary.code).toBe(TM_CLI_EXIT.problem);
      expect(primary.err).toMatch(/^budget-exceeded budget:corePrimaryFirstFrame fixture - [\d.]+ KB gzip is over the budget's error level of 0\.1 KB\.\n$/);

      budgets({ initialJs: { warn: 1 } });
      const warned = await rebuild(() => undefined);
      expect(warned.code).toBe(TM_CLI_EXIT.success);
      expect(warned.err).toMatch(/^budget-warning budget:initialJs fixture - /);
    } finally {
      budgets(undefined);
    }
  });
});
