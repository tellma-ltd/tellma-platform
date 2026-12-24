// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { lazyChunkProblems, lazyChunks, staticClosure } from '../lazy-chunks.mjs';

// The size gate's rule that every chunk an entry point loads with import()
// has a ceiling of its own, over a built library's files: the entry point's
// FESM, the chunks it and its chunks load later, and those the build splits
// out because others share their code.

describe('the chunks an entry point loads later', () => {
  /** The built library's folder. */
  let dir: string;

  /** The entry point's FESM. */
  let fesm: string;

  /** The path of a chunk the build named after a module. */
  const chunk = (module: string): string => join(dir, `lib-image-${module}-DVbGRaZ-.mjs`);

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'tm-lazy-chunks-'));
    fesm = join(dir, 'lib-image.mjs');
    writeFileSync(
      fesm,
      [
        "import { signal } from '@angular/core';",
        "import { wire } from './lib-image-wire-DVbGRaZ-.mjs';",
        // A @defer block's dependencies as the partial compiler writes them, and a plain import().
        "ɵɵngDeclareClassMetadataAsync({ resolveDeferredDeps: () => [import('./lib-image-edit-pane-DVbGRaZ-.mjs').then((m) => m.Pane)] });",
        "const engine = () => import('./lib-image-engine-DVbGRaZ-.mjs');",
        "const wired = () => import('./lib-image-wire-DVbGRaZ-.mjs');",
        "const other = () => import('@lib/other');",
        // A documentation comment's example, which names no file of the build.
        "/** component: () => import('./orders/order-details') */",
      ].join('\n'),
    );
    writeFileSync(chunk('wire'), 'export const wire = 1;');
    // The pane shares code with the engine, and loads a chunk of its own later.
    writeFileSync(chunk('edit-pane'), "import { shared } from './lib-image-shared-DVbGRaZ-.mjs';\nconst crop = () => import(\"./lib-image-crop-DVbGRaZ-.mjs\");");
    writeFileSync(chunk('engine'), "import { shared } from './lib-image-shared-DVbGRaZ-.mjs';\nimport { Image } from './lib-image.mjs';");
    writeFileSync(chunk('shared'), 'export const shared = 1;');
    writeFileSync(chunk('crop'), 'export const crop = 1;');
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('are those import() reaches, through its chunks too, and never one shared or loaded at once', () => {
    expect(staticClosure(fesm).map((path) => basename(path))).toEqual(['lib-image.mjs', 'lib-image-wire-DVbGRaZ-.mjs']);
    expect(lazyChunks(fesm)).toEqual([chunk('crop'), chunk('edit-pane'), chunk('engine')]);
  });

  it('each need a ceiling, named by the module when one has none', () => {
    const budgeted = ['edit-pane', 'engine', 'crop'].map((module) => ({ module, path: chunk(module) }));
    expect(lazyChunkProblems('@lib/ui', './image', fesm, budgeted)).toEqual([]);
    expect(lazyChunkProblems('@lib/ui', './image', fesm, budgeted.slice(1, 2))).toEqual([
      `@lib/ui: './image' loads its chunk 'crop' with import(), and "tellma".lazyChunkBudgetsInKb['./image'] gives it no ceiling.`,
      `@lib/ui: './image' loads its chunk 'edit-pane' with import(), and "tellma".lazyChunkBudgetsInKb['./image'] gives it no ceiling.`,
    ]);
  });

  it('may share a chunk with a ceiling of its own, but one the entry point loads at once counts in its figure', () => {
    const budgeted = ['edit-pane', 'engine', 'crop', 'shared', 'wire'].map((module) => ({ module, path: chunk(module) }));
    expect(lazyChunkProblems('@lib/ui', './image', fesm, budgeted)).toEqual([
      `@lib/ui: "tellma".lazyChunkBudgetsInKb['./image'] names 'wire', which './image' loads at once, so its own ceiling counts it.`,
    ]);
  });
});
