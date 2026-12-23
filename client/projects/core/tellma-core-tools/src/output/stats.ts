// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { existsSync, readFileSync } from 'node:fs';

import { TmBuildFailure } from '../common/problems.js';

// The chunk graph of a build, read from the esbuild metafile that
// `ng build --stats-json` writes: every output file with the source modules
// it holds and the files it imports, statically or dynamically. The preloads,
// the worker's groups and the budgets all walk this graph. Paths are relative
// to the deployable output, with forward slashes, as the metafile writes them.
// Beside it, the module graph: every source module with the modules it
// imports and whether it named each by a relative path, which tells a
// package's own modules from the packages it imports by name.

/** How one output file imports another. */
export type TmImportKind = 'static' | 'dynamic';

/** One output file of the build. */
export interface TmBuildOutput {
  /** The file's path relative to the deployable output, such as `chunk-ABCD1234.js`. */
  readonly path: string;
  /** The modules it holds, as paths relative to the project folder. */
  readonly inputs: readonly string[];
  /** The bytes each module it holds contributes to it, by the module's path; read from the metafile, absent where a graph is built without them. */
  readonly bytes?: Readonly<Record<string, number>>;
  /** The JavaScript files it imports, with how. */
  readonly imports: readonly { readonly path: string; readonly kind: TmImportKind }[];
  /** The module the file starts at when it is an entry point or a dynamic import's chunk, relative to the project folder with forward slashes. */
  readonly entryPoint?: string;
}

/** One import of a source module. */
export interface TmModuleImport {
  /** The imported module's path, relative to the project folder with forward slashes. */
  readonly path: string;
  /** Whether the importing module named it by a relative path (`.`, `..`, `./x`, `../x`) rather than by a package name. */
  readonly relative: boolean;
  /** Whether it is an `import()`; absent for a static import. */
  readonly dynamic?: boolean;
}

/** One source module of the build. */
export interface TmBuildModule {
  /** The module's path, relative to the project folder with forward slashes. */
  readonly path: string;
  /** The modules it imports, in any way, that the build bundles. */
  readonly imports: readonly TmModuleImport[];
}

/** The metafile's shape, as far as the build reads it. */
interface Metafile {
  /** Every source module by its path, with what it imports. */
  readonly inputs?: Readonly<Record<string, MetafileInput>>;
  /** Every output file by its path, with what it imports, the modules it holds and the module it starts at. */
  readonly outputs?: Readonly<Record<string, MetafileOutput>>;
}

/** One source module in the metafile. */
interface MetafileInput {
  /** The modules it imports: the resolved path, how, whether it is outside the build, and the specifier as written. */
  readonly imports?: readonly { readonly path: string; readonly kind?: string; readonly external?: boolean; readonly original?: string }[];
}

/** One output file in the metafile. */
interface MetafileOutput {
  /** The files and modules it imports, with how and whether they are outside the build. */
  readonly imports?: readonly { readonly path: string; readonly kind: string; readonly external?: boolean }[];
  /** The modules it holds, by path relative to the project folder, with the bytes each contributes. */
  readonly inputs?: Readonly<Record<string, { readonly bytesInOutput?: number }>>;
  /** The module it starts at, when it is an entry point or a dynamic import's chunk. */
  readonly entryPoint?: string;
}

/** A build's chunk graph. */
export class TmBuildGraph {
  /** Every JavaScript output, by path. */
  readonly outputs: ReadonlyMap<string, TmBuildOutput>;

  /** Every source module, by path. */
  readonly modules: ReadonlyMap<string, TmBuildModule>;

  /**
   * Creates the graph from the outputs and the source modules.
   *
   * @param outputs - The build's JavaScript outputs.
   * @param modules - The build's source modules; none by default.
   */
  constructor(outputs: readonly TmBuildOutput[], modules: readonly TmBuildModule[] = []) {
    this.outputs = new Map(outputs.map((output) => [output.path, output]));
    this.modules = new Map(modules.map((module) => [module.path, module]));
  }

  /**
   * Reads the graph from the metafile, keeping the JavaScript outputs the
   * build wrote; source maps and the stylesheets' records are left out.
   *
   * @param file - The metafile `ng build --stats-json` wrote.
   * @returns The graph.
   * @throws TmBuildFailure when the file is missing or malformed.
   */
  static read(file: string): TmBuildGraph {
    if (!existsSync(file)) {
      throw new TmBuildFailure(`${file} does not exist; ng build --stats-json writes it.`);
    }
    let metafile: Metafile;
    try {
      metafile = JSON.parse(readFileSync(file, 'utf8')) as Metafile;
    } catch (error) {
      throw new TmBuildFailure(`${file} is not valid JSON.`, { cause: error });
    }
    const outputs: TmBuildOutput[] = [];
    for (const [path, output] of Object.entries(metafile.outputs ?? {})) {
      if (!/\.m?js$/.test(path)) {
        continue;
      }
      outputs.push({
        path,
        inputs: Object.keys(output.inputs ?? {}).map((input) => input.replace(/\\/g, '/')),
        bytes: Object.fromEntries(Object.entries(output.inputs ?? {}).map(([input, held]) => [input.replace(/\\/g, '/'), held.bytesInOutput ?? 0])),
        imports: (output.imports ?? [])
          .filter((edge) => edge.external !== true && /\.m?js$/.test(edge.path))
          .filter((edge) => edge.kind === 'import-statement' || edge.kind === 'dynamic-import')
          .map((edge) => ({ path: edge.path, kind: edge.kind === 'dynamic-import' ? 'dynamic' : 'static' })),
        ...(output.entryPoint === undefined ? {} : { entryPoint: output.entryPoint.replace(/\\/g, '/') }),
      });
    }
    // --- The source modules, each import marked relative or by package name ---
    const modules: TmBuildModule[] = [];
    for (const [path, input] of Object.entries(metafile.inputs ?? {})) {
      modules.push({
        path: path.replace(/\\/g, '/'),
        imports: (input.imports ?? [])
          .filter((edge) => edge.external !== true)
                    .map((edge) => ({
            path: edge.path.replace(/\\/g, '/'),
            relative: /^\.\.?(?:[\\/]|$)/.test(edge.original ?? ''),
            ...(edge.kind === 'dynamic-import' && { dynamic: true }),
          })),
      });
    }
    return new TmBuildGraph(outputs, modules);
  }

  /**
   * Walks the graph from some files.
   *
   * @param from - The files to start at.
   * @param follow - Which edges to take, by the edge's kind and target; all by default.
   * @returns Every file reached, the starting files included.
   */
  reach(from: Iterable<string>, follow: (kind: TmImportKind, target: string) => boolean = () => true): Set<string> {
    const reached = new Set<string>();
    const pending = [...from].filter((path) => this.outputs.has(path));
    while (pending.length > 0) {
      const path = pending.pop()!;
      if (reached.has(path)) {
        continue;
      }
      reached.add(path);
      for (const edge of this.outputs.get(path)?.imports ?? []) {
        if (!reached.has(edge.path) && follow(edge.kind, edge.path)) {
          pending.push(edge.path);
        }
      }
    }
    return reached;
  }

  /** The targets of every dynamic import, in ordinal order. */
  dynamicTargets(): string[] {
    const targets = new Set<string>();
    for (const output of this.outputs.values()) {
      for (const edge of output.imports) {
        if (edge.kind === 'dynamic' && this.outputs.has(edge.path)) {
          targets.add(edge.path);
        }
      }
    }
    return [...targets].sort();
  }

  /** The files a set of files loads before it runs: the set and every static import, transitively. */
  staticClosure(from: Iterable<string>): Set<string> {
    return this.reach(from, (kind) => kind === 'static');
  }

  /**
   * The files holding any module the test accepts.
   *
   * @param test - Tests a module's path, relative to the project folder with forward slashes.
   * @returns The files' paths, in ordinal order.
   */
  outputsHolding(test: (input: string) => boolean): string[] {
    return [...this.outputs.values()]
      .filter((output) => output.inputs.some(test))
      .map((output) => output.path)
      .sort();
  }
}

/** Escapes a string for use in a regular expression. */
function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The pattern of an entry point's own bundle in a published package: the
 * module its name exports (`fesm2022/tellma-core-shell.mjs`), and, when the
 * entry point loads chunks of its own, the one that module takes its code
 * from (`fesm2022/tellma-core-shell-tellma-core-shell-<hash>.mjs`). A build
 * keeps no trace of the first in its files when all it does is export the
 * second.
 *
 * @param folder - The package's folder name, such as `tellma-core`.
 * @param entryPoint - The secondary entry point, such as `shell`.
 * @returns The pattern, tested against a module's path.
 */
function entryPointBundle(folder: string, entryPoint: string): RegExp {
  const name = `${escape(folder)}-${escape(entryPoint)}`;
  return new RegExp(`(?:^|/)${name}(?:-${name}-[A-Za-z0-9_-]{8})?\\.mjs$`);
}

/**
 * A test of a module path for an entry point of a Tellma package, matching
 * both its built bundle (`fesm2022/tellma-core-shell.mjs`) and its sources
 * in a workspace (`tellma-core/shell/…`).
 *
 * @param folder - The package's folder name, such as `tellma-core`.
 * @param entryPoint - The secondary entry point, such as `shell`.
 * @returns The test.
 */
export function tmEntryPointModule(folder: string, entryPoint: string): (input: string) => boolean {
  const bundle = entryPointBundle(folder, entryPoint);
  const source = new RegExp(`(?:^|/)${escape(folder)}/${escape(entryPoint)}/`);
  return (input) => bundle.test(input) || source.test(input);
}

/**
 * A test of a module path for a named lazy chunk of an entry point of a
 * Tellma package: the module the entry point loads with `import()`, both as
 * the package's built chunk (`fesm2022/tellma-core-shell-tm-tenantless-<hash>.mjs`)
 * and as its source in a workspace (`tellma-core/shell/…/tm-tenantless.ts`).
 *
 * @param folder - The package's folder name, such as `tellma-core`.
 * @param entryPoint - The secondary entry point, such as `shell`.
 * @param chunk - The lazy chunk's module name, such as `tm-tenantless`.
 * @returns The test.
 */
export function tmEntryPointChunk(folder: string, entryPoint: string, chunk: string): (input: string) => boolean {
  const bundle = new RegExp(`(?:^|/)${escape(folder)}-${escape(entryPoint)}-${escape(chunk)}-[A-Za-z0-9_-]+\\.mjs$`);
  const source = new RegExp(`(?:^|/)${escape(folder)}/${escape(entryPoint)}/(?:.+/)?${escape(chunk)}\\.ts$`);
  return (input) => bundle.test(input) || source.test(input);
}

/**
 * A test of a module path for the module an entry point of a Tellma package
 * starts at: its built bundle (`fesm2022/tellma-core-shell.mjs`) or, in a
 * workspace, its public API (`tellma-core/shell/public-api.ts`). Unlike
 * {@link tmEntryPointModule}, it leaves out the entry point's own lazy
 * chunks: a workspace build splits the sources an entry point loads with
 * `import()` into chunks that hold none of its starting module.
 *
 * @param folder - The package's folder name, such as `tellma-core`.
 * @param entryPoint - The secondary entry point, such as `shell`.
 * @returns The test.
 */
export function tmEntryPointRoot(folder: string, entryPoint: string): (input: string) => boolean {
  const bundle = entryPointBundle(folder, entryPoint);
  const source = new RegExp(`(?:^|/)${escape(folder)}/${escape(entryPoint)}/public-api\\.ts$`);
  return (input) => bundle.test(input) || source.test(input);
}

/** A module of a published Tellma package: the package's name after `@tellma/`, then the module's file name. */
const PACKAGE_MODULE = /(?:^|\/)@tellma\/([a-z0-9-]+)\/fesm2022\/([^/]+)\.mjs$/;

/** A module of a Tellma package's sources in a workspace: the package's folder, then its path from there. */
const SOURCE_MODULE = /(?:^|\/)(tellma-(?:core|locale|module)(?:-[a-z0-9]+)*)\/(.+)\.[cm]?tsx?$/;

/** The hash that ends a published package's chunk's name: a dash and eight characters. */
const PACKAGE_CHUNK_HASH = /-[A-Za-z0-9_-]{8}$/;

/** Where a module of a Tellma package belongs. */
interface PackagePlace {
  /** The package's folder name, such as `tellma-core`. */
  readonly folder: string;
  /** The entry point; empty for the primary. */
  readonly entryPoint: string;
  /** The module the entry point loads with `import()` that this one is, without its extension or hash; empty for the entry point's own code. */
  readonly chunk: string;
  /** Whether it is the module the entry point itself starts at. */
  readonly root: boolean;
}

/**
 * Names the files of a build by what they are in the Tellma packages, alike
 * in an app built on the published packages and in one built on their
 * sources: an entry point's own code by the entry point, such as
 * `tellma-core/details`, and code it loads with `import()` by the entry
 * point and the module that code starts at, such as
 * `tellma-core/details/tm-child-grid-view`. No name carries a hash, so one
 * outlives a build of the app and of the packages. A file of other packages
 * is named by its module, from `node_modules` on.
 *
 * @param graph - The build's graph, with its source modules.
 * @returns The name of a file of the build, by the file's path; the path itself when the file holds no module.
 */
export function tmPackageFileNames(graph: TmBuildGraph): (file: string) => string {
  // --- What an entry point loads of its own, by relative path; all else is imported by package name ---
  const relative = [...graph.modules.values()].flatMap((module) => module.imports.filter((edge) => edge.relative));
  const lazy = new Set(relative.filter((edge) => edge.dynamic === true).map((edge) => edge.path));
  const pieces = new Set(relative.map((edge) => edge.path).filter((path) => PACKAGE_MODULE.test(path)));
  // The entry points of the published packages in the build, longest first: `grid-editing` before `grid`.
  const entryPoints = [...graph.modules.keys()]
    .filter((path) => !pieces.has(path))
    .flatMap((path) => PACKAGE_MODULE.exec(path)?.[2] ?? [])
    .sort((a, b) => b.length - a.length);

  const placeOf = (module: string): PackagePlace | null => {
    // --- A published package's module, whose file name joins the names of its place with dashes ---
    const [, packageName, name] = PACKAGE_MODULE.exec(module) ?? [];
    if (packageName !== undefined && name !== undefined) {
      const folder = `tellma-${packageName}`;
      const body = pieces.has(module) ? name.replace(PACKAGE_CHUNK_HASH, '') : name;
      const owner = (pieces.has(module) ? entryPoints.find((entryPoint) => body.startsWith(`${entryPoint}-`)) : name) ?? folder;
      // An entry point with pieces keeps its own code in one named after itself twice.
      const piece = body.slice(owner.length + 1);
      const own = piece === '' || piece === owner;
      return { folder, entryPoint: owner.slice(folder.length + 1), chunk: own ? '' : piece, root: own };
    }
    // --- A module of a package's sources, any of which may be the entry point's own code ---
    const [, folder, path] = /(?:^|\/)node_modules\//.test(module) ? [] : (SOURCE_MODULE.exec(module) ?? []);
    if (folder === undefined || path === undefined) {
      return null;
    }
    const [first, ...rest] = path.split('/');
    const base = path.slice(path.lastIndexOf('/') + 1);
    return { folder, entryPoint: rest.length === 0 || first === 'src' ? '' : first!, chunk: lazy.has(module) ? base : '', root: base === 'public-api' };
  };

  return (file) => {
    const output = graph.outputs.get(file);
    const held = tmHeldModules(output);
    // The build doesn't always say that a file starts at a module loaded with import(): the file
    // then holds the module without the entry point's own code, which would load it at once.
    const start = held.find((module) => {
      const place = lazy.has(module) ? placeOf(module) : null;
      return place !== null && !held.map(placeOf).some((other) => other?.root === true && other.folder === place.folder && other.entryPoint === place.entryPoint);
    });
    const module = output?.entryPoint ?? start ?? held[0];
    if (module === undefined) {
      return file;
    }
    const place = placeOf(module);
    return place === null
      ? module.replace(/^(?:.*\/)?node_modules\//, '')
      : [place.folder, place.entryPoint, place.chunk].filter((part) => part !== '').join('/');
  };
}

/**
 * The modules a file of the build holds, largest first.
 *
 * @param output - The file; undefined when the build has none.
 * @returns The modules' paths.
 */
export function tmHeldModules(output: TmBuildOutput | undefined): string[] {
  const bytes = output?.bytes ?? {};
  return [...(output?.inputs ?? [])].sort((a, b) => (bytes[b] ?? 0) - (bytes[a] ?? 0) || (a < b ? -1 : 1));
}

/** A test of a module path for the ECharts engine: ECharts itself and its renderer, ZRender. */
export function tmEchartsModule(input: string): boolean {
  return /(?:^|\/)node_modules\/(?:echarts|zrender)\//.test(input);
}

/** The module `@tellma/core`'s primary entry point starts at: its built bundle, or its public API in a workspace. */
const CORE_PRIMARY_ROOT = /(?:^|\/)(?:@tellma\/core\/fesm2022\/tellma-core\.mjs|tellma-core\/public-api\.ts)$/;

/**
 * The modules of `@tellma/core`'s primary entry point in a build: the module
 * it starts at and every module reached from it through relative imports,
 * statically or with import(). Its secondary entry points and other packages
 * are imported by package name, so they stay out. That holds for the built
 * package, whose bundle imports the chunks it was split into by relative
 * paths, and for the sources a workspace maps the package to alike.
 *
 * @param graph - The build's graph, with its source modules.
 * @returns The modules' paths, relative to the project folder with forward slashes.
 */
export function tmCorePrimaryModules(graph: TmBuildGraph): Set<string> {
  const reached = new Set<string>();
  const pending = [...graph.modules.keys()].filter((path) => CORE_PRIMARY_ROOT.test(path));
  while (pending.length > 0) {
    const path = pending.pop()!;
    if (reached.has(path)) {
      continue;
    }
    reached.add(path);
    for (const edge of graph.modules.get(path)?.imports ?? []) {
      if (edge.relative && !reached.has(edge.path)) {
        pending.push(edge.path);
      }
    }
  }
  return reached;
}
