// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * The size gate's view of an entry point's chunks: the files its FESM loads
 * at once, and those it loads later with import() (a `@defer` block's among
 * them). Every chunk loaded later has a ceiling on its own code, declared in
 * its library's "tellma".lazyChunkBudgetsInKb, so none grows unseen inside
 * its entry point's figure. A chunk the build splits out only because others
 * share its code is not one of them: it counts in the chunks that import it
 * statically, unless the library gives it a ceiling of its own too.
 */
import { readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';

// Every file of a library's build is a flat `.mjs` sibling, so a specifier
// with a folder or without the extension, as a documentation comment's
// `import('./orders/order-details')`, names no chunk.

/** `from './x.mjs'` and a bare `import './x.mjs'`; `import('./x.mjs')` has a parenthesis before the quote, so it does not match. */
const STATIC_IMPORT = /\b(?:from|import)\s*['"](\.\/[^'"/]+\.mjs)['"]/g;

/** `import('./x.mjs')`, a `@defer` block's compiled dependencies included. */
const DYNAMIC_IMPORT = /\bimport\s*\(\s*['"](\.\/[^'"/]+\.mjs)['"]\s*\)/g;

/**
 * The sibling files a built module names in one kind of import.
 *
 * @param {string} file absolute path of a built module
 * @param {RegExp} pattern the kind of import, its specifier captured
 * @returns {string[]} the siblings' absolute paths
 */
function imported(file, pattern) {
  return [...readFileSync(file, 'utf8').matchAll(pattern)].map(([, specifier]) => resolve(dirname(file), specifier));
}

/**
 * The built files a module reaches through static imports of its siblings,
 * itself included: what an app has loaded once it has loaded the module.
 * Dynamic `import()` calls are the boundary and are not followed.
 *
 * @param {string} file absolute path of a built module
 * @returns {string[]} absolute paths of the module and its static sibling imports
 */
export function staticClosure(file) {
  const seen = new Set([resolve(file)]);
  for (const current of seen) {
    for (const target of imported(current, STATIC_IMPORT)) {
      seen.add(target);
    }
  }
  return [...seen];
}

/**
 * The chunks an entry point loads with import(): its own and, in turn, those
 * its lazy chunks load. A chunk the entry point also loads statically is
 * there at once, so it is not one of them.
 *
 * @param {string} fesm absolute path of the entry point's built module
 * @returns {string[]} the chunks' absolute paths, sorted
 */
export function lazyChunks(fesm) {
  const eager = new Set(staticClosure(fesm));
  const lazy = new Set();
  // --- Each file the entry point can reach, by either import, is read once ---
  const reached = new Set(eager);
  for (const file of reached) {
    for (const target of imported(file, STATIC_IMPORT)) {
      reached.add(target);
    }
    for (const target of imported(file, DYNAMIC_IMPORT)) {
      reached.add(target);
      if (!eager.has(target)) {
        lazy.add(target);
      }
    }
  }
  return [...lazy].sort();
}

/**
 * Checks that every chunk an entry point loads with import() has a ceiling,
 * and that no chunk it loads at once has one.
 *
 * @param {string} name the library's package name
 * @param {string} id the entry point's id, such as './image'
 * @param {string} fesm absolute path of its built module
 * @param {readonly { module: string, path: string }[]} budgeted the chunks
 *   with a ceiling, by the module each is named after
 * @returns {string[]} one failure line per chunk loaded with import() that
 *   has no ceiling, and per chunk with one that the entry point loads at once:
 *   its code would be missing from the entry point's own figure
 */
export function lazyChunkProblems(name, id, fesm, budgeted) {
  const eager = new Set(staticClosure(fesm));
  const paths = new Set(budgeted.map((chunk) => resolve(chunk.path)));
  const member = `"tellma".lazyChunkBudgetsInKb['${id}']`;
  // The build names a chunk `<entry>-<module>-<hash>.mjs`.
  const moduleOf = (path) =>
    basename(path, '.mjs')
      .replace(`${basename(fesm, '.mjs')}-`, '')
      .replace(/-[A-Za-z0-9_-]{8}$/, '');
  return [
    ...lazyChunks(fesm)
      .filter((path) => !paths.has(path))
      .map((path) => `${name}: '${id}' loads its chunk '${moduleOf(path)}' with import(), and ${member} gives it no ceiling.`),
    ...budgeted
      .filter((chunk) => eager.has(resolve(chunk.path)))
      .map((chunk) => `${name}: ${member} names '${chunk.module}', which '${id}' loads at once, so its own ceiling counts it.`),
  ];
}
