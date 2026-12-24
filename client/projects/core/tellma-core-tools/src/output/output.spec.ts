// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { fakeEmitData } from '../../fixtures/fake-emit.js';
import type { TmEmittedCore, TmEmittedMetadata } from '../emit/emitted-metadata.js';
import { tmBootConfig, tmBuildBootScript } from './boot.js';
import { tmAddPreloads, tmFirstPaintFonts, tmReadInitialFiles, tmShellModulePreloads } from './preloads.js';
import { tmRefreshRootFiles, tmWriteRootFiles } from './root-files.js';
import { tmMoveSourceMaps } from './source-maps.js';
import { TmBuildGraph, tmCorePrimaryModules, tmEchartsModule, tmEntryPointChunk, tmEntryPointModule, tmEntryPointRoot } from './stats.js';
import { tmNavigationUrls, tmOnDemandChunks, tmWorkerConfig, tmWorkerGroups } from './worker-config.js';

let dir: string | undefined;
afterEach(() => {
  if (dir !== undefined) {
    rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  }
});

/** A scratch folder, removed after the case. */
function scratch(): string {
  dir = mkdtempSync(join(tmpdir(), 'tm-output-'));
  return dir;
}

/** The fake Migrator's metadata, with the string packs a case gives. */
function metadata(strings: Record<string, Record<string, string>> = fakeEmitData().strings): TmEmittedMetadata {
  return {
    core: { name: 'core-AAAAAAAAAAAA.json', value: fakeEmitData().core as unknown as TmEmittedCore },
    strings: new Map(Object.entries(strings).map(([code, value]) => [code, { name: `strings-${code}-AAAAAAAAAAAA.json`, value }])),
  } as unknown as TmEmittedMetadata;
}

describe('the chunk graph', () => {
  it('reads the JavaScript outputs and their static and dynamic imports from the metafile', () => {
    const file = join(scratch(), 'stats.json');
    writeFileSync(
      file,
      JSON.stringify({
        inputs: {},
        outputs: {
          'main-A.js': {
            inputs: { 'src\\main.ts': { bytesInOutput: 120 }, 'src/empty.ts': { bytesInOutput: 0 } },
            imports: [
              { path: 'chunk-B.js', kind: 'import-statement' },
              { path: 'chunk-C.js', kind: 'dynamic-import' },
              { path: 'media/x.woff2', kind: 'url-token' },
              { path: 'https://example.com/x.js', kind: 'import-statement', external: true },
            ],
          },
          'main-A.js.map': { inputs: {}, imports: [] },
          'styles-D.css': { inputs: {}, imports: [{ path: 'media/x.woff2', kind: 'url-token' }] },
          'chunk-B.js': { inputs: {}, imports: [] },
          'chunk-C.js': { inputs: {}, imports: [{ path: 'chunk-B.js', kind: 'import-statement' }] },
        },
      }),
    );
    const graph = TmBuildGraph.read(file);
    expect([...graph.outputs.keys()]).toEqual(['main-A.js', 'chunk-B.js', 'chunk-C.js']);
    expect(graph.outputs.get('main-A.js')).toEqual({
      path: 'main-A.js',
      inputs: ['src/main.ts', 'src/empty.ts'],
      bytes: { 'src/main.ts': 120, 'src/empty.ts': 0 },
      imports: [
        { path: 'chunk-B.js', kind: 'static' },
        { path: 'chunk-C.js', kind: 'dynamic' },
      ],
    });
    expect([...graph.staticClosure(['main-A.js'])].sort()).toEqual(['chunk-B.js', 'main-A.js']);
    expect([...graph.reach(['main-A.js'])].sort()).toEqual(['chunk-B.js', 'chunk-C.js', 'main-A.js']);
    expect(() => TmBuildGraph.read(join(dir!, 'missing.json'))).toThrow(/does not exist/);
  });

  it('finds an entry point by its built bundle or its workspace sources', () => {
    const shell = tmEntryPointModule('tellma-core', 'shell');
    expect(shell('../../node_modules/@tellma/core/fesm2022/tellma-core-shell.mjs')).toBe(true);
    expect(shell('../../../tellma-core/shell/src/tm-shell.ts')).toBe(true);
    expect(shell('../../../tellma-core/src/shell.ts')).toBe(false);
    expect(shell('../../node_modules/@tellma/core/fesm2022/tellma-core-shell-extra.mjs')).toBe(false);
    const root = tmEntryPointRoot('tellma-core', 'shell');
    expect(root('../../node_modules/@tellma/core/fesm2022/tellma-core-shell.mjs')).toBe(true);
    expect(root('../../../tellma-core/shell/public-api.ts')).toBe(true);
    expect(root('../../../tellma-core/shell/src/tm-shell.ts')).toBe(false);
    expect(root('../../node_modules/@tellma/core/fesm2022/tellma-core-shell-tm-lazy-AB12CD34.mjs')).toBe(false);
    const chunk = tmEntryPointChunk('tellma-core', 'shell', 'tm-lazy');
    expect(chunk('../../node_modules/@tellma/core/fesm2022/tellma-core-shell-tm-lazy-AB_12-cd.mjs')).toBe(true);
    expect(chunk('../../../tellma-core/shell/src/lazy/tm-lazy.ts')).toBe(true);
    expect(chunk('../../node_modules/@tellma/core/fesm2022/tellma-core-shell.mjs')).toBe(false);
    expect(chunk('../../../tellma-core/shell/src/lazy/tm-lazy-strings.ts')).toBe(false);
    expect(tmEchartsModule('../node_modules/.pnpm/zrender@6.0.0/node_modules/zrender/lib/zrender.js')).toBe(true);
    expect(tmEchartsModule('src/echarts-like.ts')).toBe(false);
  });

  it('reads the source modules, each import marked relative or by package name, and dynamic when it is an import()', () => {
    const file = join(scratch(), 'stats.json');
    writeFileSync(
      file,
      JSON.stringify({
        inputs: {
          'src\\main.ts': {
            imports: [
              { path: 'src\\app.ts', kind: 'import-statement', original: './app' },
              { path: 'lib/x.ts', kind: 'dynamic-import', original: '../lib/x' },
              // A folder's index, named by the folder alone, is relative too.
              { path: 'src/index.ts', kind: 'import-statement', original: '.' },
              { path: 'index.ts', kind: 'import-statement', original: '..' },
              // A package whose name starts with dots is not.
              { path: 'node_modules/.hidden/x.js', kind: 'import-statement', original: '.hidden' },
              { path: 'node_modules/@angular/core/fesm2022/core.mjs', kind: 'import-statement', original: '@angular/core' },
              { path: '<runtime>', kind: 'import-statement' },
              { path: 'https://example.com/x.js', kind: 'import-statement', external: true, original: 'https://example.com/x.js' },
            ],
          },
          'src/app.ts': {},
        },
        outputs: {},
      }),
    );
    const graph = TmBuildGraph.read(file);
    expect([...graph.modules.keys()]).toEqual(['src/main.ts', 'src/app.ts']);
    expect(graph.modules.get('src/main.ts')!.imports).toEqual([
      { path: 'src/app.ts', relative: true },
      { path: 'lib/x.ts', relative: true, dynamic: true },
      { path: 'src/index.ts', relative: true },
      { path: 'index.ts', relative: true },
      { path: 'node_modules/.hidden/x.js', relative: false },
      { path: 'node_modules/@angular/core/fesm2022/core.mjs', relative: false },
      { path: '<runtime>', relative: false },
    ]);
    expect(graph.modules.get('src/app.ts')!.imports).toEqual([]);
  });

  it("finds the @tellma/core primary's modules through relative imports, from its sources or its built bundle", () => {
    const module = (path: string, imports: [string, boolean][] = []): { path: string; imports: { path: string; relative: boolean }[] } => ({
      path,
      imports: imports.map(([target, relative]) => ({ path: target, relative })),
    });
    // A workspace maps the package to its sources: the public API, its modules, a
    // lazily loaded module of its own, and a secondary entry point and another
    // package it reaches by name, which stay out.
    const core = '../../client/projects/core/tellma-core';
    const sources = new TmBuildGraph(
      [],
      [
        module(`${core}/public-api.ts`, [[`${core}/src/a.ts`, true]]),
        module(`${core}/src/a.ts`, [[`${core}/src/b.ts`, true], [`${core}/src/lazy.ts`, true], [`${core}/shell/public-api.ts`, false], ['../../client/projects/core/tellma-core-ui/x/public-api.ts', false]]),
        module(`${core}/src/b.ts`, [[`${core}/src/a.ts`, true]]),
        module(`${core}/src/lazy.ts`),
        module(`${core}/shell/public-api.ts`, [[`${core}/shell/src/shell.ts`, true], [`${core}/public-api.ts`, false]]),
        module(`${core}/shell/src/shell.ts`),
        module('src/main.ts', [[`${core}/public-api.ts`, false]]),
      ],
    );
    expect([...tmCorePrimaryModules(sources)].sort()).toEqual([`${core}/public-api.ts`, `${core}/src/a.ts`, `${core}/src/b.ts`, `${core}/src/lazy.ts`]);

    // An installed package: the bundle and the chunks it was split into, never
    // a secondary entry point's bundle beside them, however its name reads.
    const fesm = 'node_modules/.pnpm/@tellma+core@1.0.0/node_modules/@tellma/core/fesm2022';
    const bundle = new TmBuildGraph(
      [],
      [
        module(`${fesm}/tellma-core.mjs`, [[`${fesm}/tellma-core-tellma-core-AbCd1234.mjs`, true]]),
        module(`${fesm}/tellma-core-tellma-core-AbCd1234.mjs`, [[`${fesm}/tellma-core-tm-model-EfGh5678.mjs`, true], [`${fesm}/tellma-core-shell.mjs`, false]]),
        module(`${fesm}/tellma-core-tm-model-EfGh5678.mjs`, [[`${fesm}/tellma-core-tellma-core-AbCd1234.mjs`, true]]),
        module(`${fesm}/tellma-core-shell.mjs`, [[`${fesm}/tellma-core-shell-x-IjKl9012.mjs`, true], [`${fesm}/tellma-core.mjs`, false]]),
        module(`${fesm}/tellma-core-shell-x-IjKl9012.mjs`),
      ],
    );
    expect([...tmCorePrimaryModules(bundle)].sort()).toEqual([
      `${fesm}/tellma-core-tellma-core-AbCd1234.mjs`,
      `${fesm}/tellma-core-tm-model-EfGh5678.mjs`,
      `${fesm}/tellma-core.mjs`,
    ]);

    // A build without the package has no primary modules.
    expect(tmCorePrimaryModules(new TmBuildGraph([], [module('src/main.ts')])).size).toBe(0);
  });
});

describe('the worker config', () => {
  it('derives the navigation URLs from the routing words', () => {
    expect(tmNavigationUrls({ serverFirstSegments: ['api', '.well-known'], serverTenantSegments: ['hub'] })).toEqual([
      '/**',
      '!/**/*.*',
      '!/**/*__*',
      '!/**/*__*/**',
      '!/api',
      '!/api/**',
      '!/.well-known',
      '!/.well-known/**',
      '!/*/hub',
      '!/*/hub/**',
    ]);
  });

  it('puts only what the on-demand entry points alone reach in the on-demand group', () => {
    const graph = new TmBuildGraph([
      { path: 'main.js', inputs: ['src/main.ts'], imports: [{ path: 'page.js', kind: 'dynamic' }, { path: 'chart.js', kind: 'dynamic' }, { path: 'studio.js', kind: 'dynamic' }] },
      { path: 'page.js', inputs: ['src/page.ts'], imports: [{ path: 'shared.js', kind: 'static' }] },
      { path: 'chart.js', inputs: ['node_modules/echarts/index.js'], imports: [{ path: 'shared.js', kind: 'static' }, { path: 'theme.js', kind: 'static' }] },
      { path: 'studio.js', inputs: ['node_modules/@tellma/core/fesm2022/tellma-core-report-studio.mjs'], imports: [{ path: 'studio-lazy.js', kind: 'dynamic' }] },
      { path: 'studio-lazy.js', inputs: ['x.ts'], imports: [] },
      { path: 'shared.js', inputs: ['y.ts'], imports: [] },
      { path: 'theme.js', inputs: ['z.ts'], imports: [] },
      { path: 'orphan.js', inputs: ['w.ts'], imports: [] },
    ]);
    const onDemand = tmOnDemandChunks(graph, ['main.js']);
    expect([...onDemand].sort()).toEqual(['chart.js', 'studio-lazy.js', 'studio.js', 'theme.js']);
    // Without the on-demand entry points there is nothing on demand.
    expect(tmOnDemandChunks(new TmBuildGraph([{ path: 'main.js', inputs: [], imports: [] }]), ['main.js']).size).toBe(0);

    const files = [
      'chart.js',
      'chart.js.map',
      'icons/icon-192.png',
      'index.html',
      'main.js',
      'manifest.webmanifest',
      'media/noto-sans-arabic-arabic-wght-normal-AAAAAAAA.woff2',
      'media/noto-sans-cyrillic-wght-normal-AAAAAAAA.woff2',
      'media/noto-sans-latin-ext-wght-normal-AAAAAAAA.woff2',
      'media/noto-sans-latin-wght-normal-AAAAAAAA.woff2',
      'ngsw-worker.js',
      'ngsw.json',
      'orphan.js',
      'safety-worker.js',
      'tm-boot.js',
      'tm-metadata/core-AAAAAAAAAAAA.json',
    ];
    expect(tmWorkerGroups(files, onDemand, ['latin', 'arabic'])).toEqual({
      shell: [
        'index.html',
        'main.js',
        'media/noto-sans-arabic-arabic-wght-normal-AAAAAAAA.woff2',
        'media/noto-sans-latin-wght-normal-AAAAAAAA.woff2',
        'orphan.js',
        'tm-boot.js',
        'tm-metadata/core-AAAAAAAAAAAA.json',
      ],
      onDemand: ['chart.js', 'icons/icon-192.png', 'manifest.webmanifest'],
    });
  });

  it('writes the versions, the strategy, the navigation URLs and the two groups', () => {
    const core = fakeEmitData().core as unknown as TmEmittedCore;
    const config = tmWorkerConfig(core, { shell: ['index.html', 'main-A.js'], onDemand: ['manifest.webmanifest'] });
    expect(config).toEqual({
      index: '/index.html',
      appData: { version: '1.0.0+fixture', platformVersion: '1.0.0+fixture' },
      navigationRequestStrategy: 'performance',
      navigationUrls: tmNavigationUrls(core.routing),
      assetGroups: [
        { name: 'shell', installMode: 'prefetch', updateMode: 'prefetch', resources: { files: ['/index.html', '/main-A.js'] } },
        { name: 'on-demand', installMode: 'lazy', updateMode: 'lazy', resources: { files: ['/manifest.webmanifest'] } },
      ],
    });
    expect(config).not.toHaveProperty('dataGroups');
  });

  it("escapes the regular expression's own characters in a file name, which ngsw-config passes through", () => {
    const core = fakeEmitData().core as unknown as TmEmittedCore;
    const config = tmWorkerConfig(core, { shell: ['legal/terms [2026] (v1).pdf', 'a{b}^$|.js'], onDemand: [] }) as {
      assetGroups: { resources: { files: string[] } }[];
    };
    expect(config.assetGroups[0]!.resources.files).toEqual(['/legal/terms \\[2026\\] \\(v1\\).pdf', '/a\\{b\\}\\^\\$\\|.js']);
  });
});

describe('the preloads', () => {
  const BUILT = `<!doctype html><html><head><script src="tm-boot.js"></script><link rel="stylesheet" href="styles-A.css"></head>
<body><tm-app></tm-app><link rel="modulepreload" href="chunk-B.js"><script src="./main-C.js" type="module"></script><script src="https://cdn.example.com/x.js"></script></body></html>`;

  it('read the scripts, module preloads and stylesheets of the built index.html', () => {
    expect(tmReadInitialFiles(BUILT)).toEqual({ scripts: ['main-C.js'], modulePreloads: ['chunk-B.js'], stylesheets: ['styles-A.css'] });
  });

  it("preload Latin's text faces only: no other script's, no extended subset and no monospaced face", () => {
    const latin = 'media/noto-sans-latin-wght-normal-EBRFDBOD.woff2';
    const others = [
      'media/noto-sans-arabic-arabic-wght-normal-EZSVSFPT.woff2',
      'media/noto-sans-latin-ext-wght-normal-CW6O4BDT.woff2',
      'media/noto-sans-mono-latin-400-normal-VWJXAL7K.woff2',
    ];
    expect(tmFirstPaintFonts([latin, ...others])).toEqual([latin]);
  });

  it('go before the end of the head: fonts, fetches with crossorigin, modules, then prefetches', () => {
    const html = tmAddPreloads(BUILT, {
      fonts: ['media/a-AAAAAAAA.woff2'],
      fetches: ['tm-metadata/core-X.json'],
      modules: ['chunk-D.js'],
      prefetches: ['chunk-E.js'],
    });
    expect(html).toContain(
      '<link rel="preload" href="media/a-AAAAAAAA.woff2" as="font" type="font/woff2" crossorigin>' +
        '<link rel="preload" href="tm-metadata/core-X.json" as="fetch" crossorigin>' +
        '<link rel="modulepreload" href="chunk-D.js">' +
        '<link rel="prefetch" href="chunk-E.js"></head>',
    );
  });

  it('modulepreload the /shell and /attention chunks with their static imports, beyond what index.html loads, and none of their lazy chunks', () => {
    const graph = new TmBuildGraph([
      { path: 'main.js', inputs: ['src/main.ts'], imports: [{ path: 'common.js', kind: 'static' }, { path: 'shell.js', kind: 'dynamic' }, { path: 'attention.js', kind: 'dynamic' }] },
      { path: 'common.js', inputs: ['node_modules/@angular/core/fesm2022/core.mjs'], imports: [] },
      { path: 'preloaded.js', inputs: ['p.ts'], imports: [] },
      {
        path: 'shell.js',
        inputs: ['node_modules/@tellma/core/fesm2022/tellma-core-shell.mjs'],
        imports: [
          { path: 'common.js', kind: 'static' },
          { path: 'nav.js', kind: 'static' },
          { path: 'menu.js', kind: 'dynamic' },
          { path: 'tenantless.js', kind: 'dynamic' },
        ],
      },
      // The tenantless pages' chunk, whose static imports reach a chunk of its own and the initial ones.
      {
        path: 'tenantless.js',
        inputs: ['node_modules/@tellma/core/fesm2022/tellma-core-shell-tm-tenantless-AB12CD34.mjs'],
        imports: [{ path: 'common.js', kind: 'static' }, { path: 'search.js', kind: 'static' }],
      },
      { path: 'search.js', inputs: ['s.ts'], imports: [] },
      { path: 'nav.js', inputs: ['n.ts'], imports: [{ path: 'preloaded.js', kind: 'static' }] },
      { path: 'menu.js', inputs: ['m.ts'], imports: [] },
      {
        path: 'attention.js',
        inputs: ['../tellma-core/attention/public-api.ts', '../tellma-core/attention/src/x.ts'],
        imports: [{ path: 'attention-lazy.js', kind: 'dynamic' }],
      },
      // A lazy chunk of a workspace entry point holds its sources, but not its public API.
      { path: 'attention-lazy.js', inputs: ['../tellma-core/attention/src/lazy.ts'], imports: [] },
    ]);
    const { modules, initialJs, prefetches } = tmShellModulePreloads(graph, { scripts: ['main.js'], modulePreloads: ['preloaded.js'], stylesheets: [] });
    // Already loaded files are not preloaded again, and a dynamic import of the shell's stays lazy.
    expect(modules).toEqual(['attention.js', 'nav.js', 'shell.js']);
    expect([...initialJs].sort()).toEqual(['attention.js', 'common.js', 'main.js', 'nav.js', 'preloaded.js', 'shell.js']);
    // The tenantless pages are fetched beside the shell, never in series after it, outside the initial JavaScript.
    expect(prefetches).toEqual(['search.js', 'tenantless.js']);
    // Without those entry points there is nothing to preload.
    expect(tmShellModulePreloads(new TmBuildGraph([{ path: 'main.js', inputs: [], imports: [] }]), { scripts: ['main.js'], modulePreloads: [], stylesheets: [] })).toEqual({
      modules: [],
      initialJs: new Set(['main.js']),
      prefetches: [],
    });
  });
});

describe('the boot script', () => {
  it('embeds English always, each offered language with boot strings, and fills the display name', () => {
    const config = tmBootConfig(metadata());
    expect(config.languages).toEqual([
      { code: 'en', dir: 'ltr' },
      { code: 'ar', dir: 'rtl' },
    ]);
    expect(config.defaultLanguage).toBe('en');
    expect(config.strings['en']!['Distribution_DisplayName']).toBe('Fixture');
    expect(config.strings['en']).not.toHaveProperty('Fixture_Review');
    expect(config.strings['ar']!['Distribution_DisplayName']).toBe('فكسشر');
    expect(Object.keys(config.strings['ar']!)).not.toContain('Distribution_ShortName');
  });

  it('leaves out a language with no boot string of its own, and a pack for a language not offered', () => {
    const { en } = fakeEmitData().strings;
    const config = tmBootConfig(metadata({ en: en!, ar: { Fixture_Review: 'مراجعة' }, fr: { Boot_TryAgain: 'Réessayer' } }));
    expect(Object.keys(config.strings)).toEqual(['en']);
  });

  it("fills another language's missing display name with the configured one only where English's differs", () => {
    const { en, ar } = fakeEmitData().strings;
    const arabic = { ...ar! };
    delete arabic['Distribution_DisplayName'];
    // English's own name differs from the configured 'Fixture': Arabic would otherwise fall back to it.
    const named = tmBootConfig(metadata({ en: { ...en!, Distribution_DisplayName: 'Fixture Accounting' }, ar: arabic }));
    expect(named.strings['en']!['Distribution_DisplayName']).toBe('Fixture Accounting');
    expect(named.strings['ar']!['Distribution_DisplayName']).toBe('Fixture');
    // English's is the configured name: the fallback already says it.
    expect(tmBootConfig(metadata({ en: en!, ar: arabic })).strings['ar']).not.toHaveProperty('Distribution_DisplayName');
    expect(Object.keys(tmBootConfig(metadata({ en: { ...en!, Distribution_DisplayName: 'Fixture Accounting' }, ar: {} })).strings)).toEqual(['en', 'ar']);
  });

  it('fails when the English pack lacks a boot string, the fallback of every language', () => {
    const en = { ...fakeEmitData().strings['en']! };
    delete en['Boot_Cookies'];
    expect(() => tmBootConfig(metadata({ en }))).toThrow(/English string pack lacks Boot_Cookies/);
  });

  it("renders @tellma/core's template, and fails without it", () => {
    const core = scratch();
    expect(() => tmBuildBootScript(core, tmBootConfig(metadata()))).toThrow(/tm-boot\.template\.js does not exist/);
    mkdirSync(join(core, 'boot'));
    writeFileSync(join(core, 'boot', 'tm-boot.template.js'), 'var TM_BOOT=/*TM_BOOT*/null;run(TM_BOOT);');
    expect(tmBuildBootScript(core, tmBootConfig(metadata()))).toMatch(/^var TM_BOOT=\{"v":1,"languages":\[\{"code":"en"/);
    writeFileSync(join(core, 'boot', 'tm-boot.template.js'), 'no marker');
    expect(() => tmBuildBootScript(core, tmBootConfig(metadata()))).toThrow(/could not be written/);
  });
});

describe('the root files', () => {
  it('hold the boot script and the brand files; the generated folder leaves the overrides to public/', () => {
    const root = scratch();
    mkdirSync(join(root, 'sources'));
    writeFileSync(join(root, 'sources', 'default.svg'), 'default');
    writeFileSync(join(root, 'sources', 'override.svg'), 'override');
    const brand = [
      { name: 'mark-on-dark.svg', source: join(root, 'sources', 'default.svg'), override: false },
      { name: 'mark-on-light.svg', source: join(root, 'sources', 'override.svg'), override: true },
      { name: 'wordmark-on-dark.svg', source: null, override: false },
    ];
    tmWriteRootFiles(join(root, 'out'), 'boot();', brand);
    expect(readFileSync(join(root, 'out', 'tm-boot.js'), 'utf8')).toBe('boot();');
    expect(readFileSync(join(root, 'out', 'brand', 'mark-on-light.svg'), 'utf8')).toBe('override');
    expect(existsSync(join(root, 'out', 'brand', 'wordmark-on-dark.svg'))).toBe(false);

    const generated = join(root, 'generated', 'root');
    mkdirSync(join(generated, 'brand'), { recursive: true });
    writeFileSync(join(generated, 'stale.txt'), 'x');
    tmRefreshRootFiles(generated, 'boot();', brand);
    expect(existsSync(join(generated, 'stale.txt'))).toBe(false);
    expect(readFileSync(join(generated, 'brand', 'mark-on-dark.svg'), 'utf8')).toBe('default');
    expect(existsSync(join(generated, 'brand', 'mark-on-light.svg'))).toBe(false);
    expect(existsSync(join(generated, 'tm-boot.js'))).toBe(true);

    // In place: unchanged bytes are not rewritten, under a dev server watching the folder.
    const past = new Date('2020-01-01T00:00:00Z');
    utimesSync(join(generated, 'tm-boot.js'), past, past);
    tmRefreshRootFiles(generated, 'boot();', brand);
    expect(statSync(join(generated, 'tm-boot.js')).mtimeMs).toBe(past.getTime());
    tmRefreshRootFiles(generated, 'boot2();', brand);
    expect(readFileSync(join(generated, 'tm-boot.js'), 'utf8')).toBe('boot2();');
  });
});

describe('the source maps', () => {
  it('move out of the deployable output, keeping their paths', () => {
    const root = scratch();
    const browser = join(root, 'browser');
    mkdirSync(join(browser, 'media'), { recursive: true });
    for (const file of ['main-A.js', 'main-A.js.map', join('media', 'x.css.map')]) {
      writeFileSync(join(browser, file), 'x');
    }
    expect(tmMoveSourceMaps(browser, join(root, 'sourcemaps'))).toEqual(['main-A.js.map', 'media/x.css.map']);
    expect(existsSync(join(browser, 'main-A.js.map'))).toBe(false);
    expect(readFileSync(join(root, 'sourcemaps', 'media', 'x.css.map'), 'utf8')).toBe('x');
    expect(existsSync(join(browser, 'main-A.js'))).toBe(true);
  });
});
