// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { tmBoundVars, tmCheckCssRefs, tmDeclaredVars, tmVarRefs } from '../tokens/css-refs.mjs';

const EMITTED = `
@layer tm.base {
  :root {
    --field-height: 30px;
    --grid-plain-cell-padding-x: 11px;
  }
}
`;

/** Writes one stylesheet, or a component's source under another file name, to a scratch dir and returns its path. */
function sheet(css: string, name = 'component.css'): string {
  const dir = mkdtempSync(join(tmpdir(), 'tm-css-refs-'));
  const file = join(dir, name);
  writeFileSync(file, css);
  return file;
}

describe('tmDeclaredVars', () => {
  it('collects the custom properties a sheet declares', () => {
    expect(tmDeclaredVars(EMITTED)).toEqual(
      new Set(['--field-height', '--grid-plain-cell-padding-x']),
    );
  });
});

describe('tmVarRefs', () => {
  it('records whether each read supplied a fallback', () => {
    const refs = tmVarRefs('a { x: var(--one); y: var(--two, 4px); }', 'f.css');
    expect(refs).toEqual([
      { name: '--one', file: 'f.css', hasFallback: false, prefix: false },
      { name: '--two', file: 'f.css', hasFallback: true, prefix: false },
    ]);
  });

  it('marks a read whose name the source finishes at runtime as a prefix', () => {
    const refs = tmVarRefs("tint = 'var(--categorical-' + tone + '-tint)'; mark = `var(--chart-${n})`;", 'f.ts');
    expect(refs).toEqual([
      { name: '--categorical-', file: 'f.ts', hasFallback: false, prefix: true },
      { name: '--chart-', file: 'f.ts', hasFallback: false, prefix: true },
    ]);
  });
});

describe('tmBoundVars', () => {
  it('collects the names a component binds and the prefixes it builds names on', () => {
    const bound = tmBoundVars(
      "host: { '[style.--tm-rows]': 'rows()' }, style.setProperty('--tm-ratio', r); style.setProperty(`--tm-brand-${file}`, r);",
    );
    expect(bound).toEqual({
      names: new Set(['--tm-rows', '--tm-ratio']),
      prefixes: new Set(['--tm-brand-']),
    });
  });

  it('collects a name bound with a unit', () => {
    expect(tmBoundVars('<div [style.--tm-cap.px]="cap()"></div>').names).toEqual(new Set(['--tm-cap']));
  });
});

describe('tmCheckCssRefs', () => {
  it('passes a sheet that only reads emitted names', () => {
    const file = sheet('.tm-x { block-size: var(--field-height); }');
    expect(tmCheckCssRefs(EMITTED, [file])).toEqual([]);
  });

  it('catches the kebab trap this gate exists for', () => {
    // `cellPaddingXPlain` emits `--grid-cell-padding-xplain`: two adjacent
    // capitals do not split. A rule reading `-x-plain` silently applies
    // nothing at all, which is exactly what nothing else notices.
    const file = sheet('.tm-x { padding-inline: var(--grid-cell-padding-x-plain); }');
    expect(tmCheckCssRefs(EMITTED, [file])).toEqual([
      'component.css reads --grid-cell-padding-x-plain, which no token emits',
    ]);
  });

  it('flags a read whose name nothing declares even when it carries a fallback, which then always applies', () => {
    // A borrowed name behind a fallback never errors: the fallback is all that
    // ever renders, as error text read from `--text-danger` with the body
    // colour as its fallback rendered in the body colour.
    const file = sheet('.tm-x { color: var(--text-danger, var(--field-height)); block-size: var(--field-height, 10px); }');
    expect(tmCheckCssRefs(EMITTED, [file])).toEqual([
      'component.css reads --text-danger, which no token emits, so only its fallback ever applies',
    ]);
  });

  it('allows a --tm- local behind a fallback that a component binds, and flags one that none declares or binds', () => {
    const binding = sheet('<div [style.--tm-x-cap.px]="cap()"></div>', 'tm-x.ts');
    const reading = sheet('.tm-x { max-inline-size: var(--tm-x-cap, 100%); inline-size: var(--tm-x-width, 100%); }');
    expect(tmCheckCssRefs(EMITTED, [binding, reading])).toEqual([
      'component.css reads --tm-x-width, which no scanned stylesheet declares and no component binds, so only its fallback ever applies',
    ]);
  });

  it('allows a --tm- private local and a sheet reading its own declaration', () => {
    const file = sheet(
      '.tm-x { --tm-local: 4px; --mine: 2px; padding: var(--tm-local) var(--mine); }',
    );
    expect(tmCheckCssRefs(EMITTED, [file])).toEqual([]);
  });

  it('allows a --tm- local declared by a DIFFERENT scanned sheet (the size-ladder pattern)', () => {
    // tm-form-field's sheet declares the ladder locals; the global input
    // sheet and the pickers' sheets read them without re-declaring.
    const declaring = sheet(':host { --tm-field-block-size: 30px; }');
    const reading = sheet('.tm-x { block-size: var(--tm-field-block-size); }');
    expect(tmCheckCssRefs(EMITTED, [declaring, reading])).toEqual([]);
  });

  it('flags a --tm- read that no scanned sheet declares', () => {
    // The private prefix must not be a blanket pass: a typo'd --tm- read is
    // the same silent-drop failure the gate exists for.
    const file = sheet('.tm-x { block-size: var(--tm-field-blok-size); }');
    expect(tmCheckCssRefs(EMITTED, [file])).toEqual([
      'component.css reads --tm-field-blok-size, which no scanned stylesheet declares and no component binds',
    ]);
  });

  it('allows the custom properties components write as inline styles', () => {
    const file = sheet('.tm-grid__row { grid-template-columns: var(--grid-template); }');
    expect(tmCheckCssRefs(EMITTED, [file])).toEqual([]);
  });

  it("catches a name borrowed from another design system in a component's inline styles", () => {
    // A component's `styles` read tokens as a sheet does; `--text-primary`
    // reads naturally and was never emitted, so the colour silently fell back
    // to the inherited one.
    const file = sheet("@Component({ styles: `.tm-x { color: var(--text-primary); }` })", 'tm-x.ts');
    expect(tmCheckCssRefs(EMITTED, [file])).toEqual(['tm-x.ts reads --text-primary, which no token emits']);
  });

  it('allows a name a component binds, read in another file', () => {
    const binding = sheet("host: { '[style.--tm-x-rows]': 'rows()' }", 'tm-x.ts');
    const reading = sheet('.tm-x { grid-template-rows: repeat(var(--tm-x-rows), 1fr); }');
    expect(tmCheckCssRefs(EMITTED, [binding, reading])).toEqual([]);
  });

  it('allows a name built on a bound prefix, whole or as a prefix', () => {
    const binding = sheet('style.setProperty(`--tm-brand-${file}`, String(ratio));', 'frame.ts');
    const whole = sheet('.tm-x { inline-size: calc(14px * var(--tm-brand-wordmark)); }');
    const prefix = sheet(`[style.--tm-y]="'var(--tm-brand-' + name() + ')'"`, 'tm-y.ts');
    expect(tmCheckCssRefs(EMITTED, [binding, whole, prefix])).toEqual([]);
  });

  it('allows a prefix read that an emitted name starts with, and flags one that none does', () => {
    const known = sheet("tone = 'var(--grid-plain-' + slot + ')';", 'known.ts');
    const unknown = sheet("tone = 'var(--categorical-' + slot + ')';", 'unknown.ts');
    expect(tmCheckCssRefs(EMITTED, [known, unknown])).toEqual([
      'unknown.ts reads names starting --categorical-, which no token emits and no component binds',
    ]);
  });
});
