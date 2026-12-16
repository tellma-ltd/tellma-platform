// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * The dangling-var gate: every `var(--…)` a library stylesheet, or a
 * component's inline styles and bindings, reads must be a variable the token
 * layer actually emits.
 *
 * This is the one failure in the whole styling stack that nothing else
 * catches. A name that misses is not a fallback — CSS drops the entire
 * declaration at computed-value time — so a mis-spelled token does not
 * error, it just silently stops applying, and the component renders with
 * `padding: 0` or no height and looks merely a bit off. Neither stylelint
 * nor the compiler has any idea the name was supposed to mean something.
 *
 * A read that carries a fallback is checked too: a name nothing declares
 * makes the fallback the only value that ever applies, which hides the miss
 * rather than surviving it (error text read from a borrowed
 * `--text-danger` with the body colour as its fallback renders in the body
 * colour). A component-private `--tm-` local that some sheet declares or
 * some component binds passes either way, as below.
 *
 * The trap that keeps producing them: the emitter kebab-cases a token key,
 * and two ADJACENT capitals do not split — `cellPaddingXPlain` becomes
 * `--grid-cell-padding-xplain`, not `-x-plain`. The other is a name borrowed
 * from another design system (`--text-primary`, `--surface-default`), which
 * reads naturally and was never emitted.
 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

/** A `var()` read found in a stylesheet or a component's source. */
export interface TmCssVarRef {
  /** The custom-property name, including the leading `--`; a prefix's start alone when `prefix` is set. */
  readonly name: string;
  /** The file it was read in. */
  readonly file: string;
  /** Whether the read supplied a fallback, which a miss makes the only value that ever applies. */
  readonly hasFallback: boolean;
  /**
   * Whether the source builds the rest of the name at runtime, as in
   * `'var(--categorical-' + tone + '-tint)'`, so only its start is known.
   */
  readonly prefix: boolean;
}

/** The custom properties a component writes on an element at runtime, rather than declaring them in a sheet. */
export interface TmBoundVars {
  /** The names written whole, such as the `--tm-child-grid-rows` of `[style.--tm-child-grid-rows]`. */
  readonly names: Set<string>;
  /** The starts of names built at runtime, such as the `--tm-brand-` of ``setProperty(`--tm-brand-${file}`, …)``. */
  readonly prefixes: Set<string>;
}

/**
 * Names a stylesheet may read without the token layer emitting them:
 *
 * - `--tm-*` are component-PRIVATE locals, declared by a component sheet —
 *   usually the reading one, but not always: the size-ladder locals are
 *   declared by tm-form-field's sheet and read by the global input sheet
 *   and the pickers'. So a `--tm-` read passes only when SOME scanned
 *   sheet declares the name (never unconditionally: a typo'd `--tm-` read
 *   is exactly the silent-drop failure this gate exists to catch).
 * - a name a scanned component binds at runtime (`tmBoundVars`) passes in
 *   any file, since the binding sits on the element the sheet styles.
 * - the rest are written onto the element by a component at runtime in a
 *   form the binding scan cannot see, so no static sheet declares them: the
 *   grid's template and level, and a dashboard tile's placement, which the
 *   tile and the home skeleton bind for the global dashboard sheet's cell
 *   rules.
 */
const RUNTIME_SET = new Set([
  '--grid-template',
  '--grid-level',
  '--tm-col',
  '--tm-span',
  '--tm-row',
  '--tm-rows',
  '--tm-row-narrow',
]);

/**
 * Every custom property the sheet declares. Anchored on a block opener or a
 * statement end rather than the line start, so two declarations sharing a
 * line both count.
 */
export function tmDeclaredVars(css: string): Set<string> {
  const declared = new Set<string>();
  for (const match of css.matchAll(/(?:^|[{;])\s*(--[\w-]+)\s*:/gm)) {
    declared.add(match[1]);
  }
  return declared;
}

/**
 * Every `var()` read in a stylesheet or a component's source, with whether
 * it carried a fallback and whether the source builds the rest of its name:
 * a name followed at once by a quote or a template's `${` is only a start.
 */
export function tmVarRefs(css: string, file: string): TmCssVarRef[] {
  const refs: TmCssVarRef[] = [];
  for (const match of css.matchAll(/var\(\s*(--[\w-]+)(\$\{|['"`])?\s*(,)?/g)) {
    refs.push({ name: match[1], file, hasFallback: match[3] === ',', prefix: match[2] !== undefined });
  }
  return refs;
}

/**
 * The custom properties a component's source writes on an element at
 * runtime: an Angular style binding (`[style.--name]`, or with a unit as
 * `[style.--name.px]`, in a template or a `host` map) and a
 * `style.setProperty('--name', …)` call, whose name a template literal may
 * finish at runtime.
 */
export function tmBoundVars(source: string): TmBoundVars {
  const names = new Set<string>();
  const prefixes = new Set<string>();
  for (const match of source.matchAll(/\[style\.(--[\w-]+)(?:\.[a-z%]+)?\]/g)) {
    names.add(match[1]);
  }
  for (const match of source.matchAll(/setProperty\(\s*['"`](--[\w-]+)(\$\{)?/g)) {
    (match[2] === undefined ? names : prefixes).add(match[1]);
  }
  return { names, prefixes };
}

/**
 * Checks each file's reads against the emitted sheet. The files are
 * stylesheets and component sources (`.ts`), whose inline `styles` and
 * style bindings read tokens just as a sheet does. Returns one message per
 * dangling reference; empty means clean.
 */
export function tmCheckCssRefs(emittedCss: string, files: readonly string[]): string[] {
  const declared = tmDeclaredVars(emittedCss);
  const problems: string[] = [];
  const seen = new Set<string>();

  // First pass: the reference set for the private `--tm-` prefix is the
  // UNION of every scanned file's declarations, because those locals are
  // legitimately declared in one sheet and read in another (see
  // RUNTIME_SET's comment), and so is every name a component binds at
  // runtime. Non-private declared names stay same-file-only — a cross-file
  // read of one of those is a coupling the gate should surface.
  const contents = new Map<string, string>();
  const tmLocals = new Set<string>();
  const boundNames = new Set<string>();
  const boundPrefixes = new Set<string>();
  for (const file of files) {
    const css = readFileSync(file, 'utf8');
    contents.set(file, css);
    for (const name of tmDeclaredVars(css)) {
      if (name.startsWith('--tm-')) {
        tmLocals.add(name);
      }
    }
    const bound = tmBoundVars(css);
    bound.names.forEach((name) => boundNames.add(name));
    bound.prefixes.forEach((prefix) => boundPrefixes.add(prefix));
  }

  // A name is known when the tokens emit it, the file declares it, any file
  // declares it as a private local, a component binds it, or a component
  // builds it on a bound prefix.
  const known = (name: string, local: Set<string>): boolean =>
    declared.has(name) ||
    local.has(name) ||
    tmLocals.has(name) ||
    boundNames.has(name) ||
    RUNTIME_SET.has(name) ||
    [...boundPrefixes].some((prefix) => name.startsWith(prefix));
  // A prefix read is known when a known name or a bound prefix starts with
  // it, or when it extends a bound prefix.
  const knownPrefix = (start: string, local: Set<string>): boolean =>
    [declared, local, tmLocals, boundNames, RUNTIME_SET, boundPrefixes].some((names) =>
      [...names].some((name) => name.startsWith(start)),
    ) || [...boundPrefixes].some((prefix) => start.startsWith(prefix));

  for (const [file, css] of contents) {
    // A file's own locals count as declared for the rest of that file.
    const local = tmDeclaredVars(css);
    for (const ref of tmVarRefs(css, file)) {
      if (ref.prefix ? knownPrefix(ref.name, local) : known(ref.name, local)) {
        continue;
      }
      const key = `${ref.name}@${file}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      // A fallback hides the miss rather than surviving it: say so, as the fallback is all that renders.
      const fallback = ref.hasFallback ? ', so only its fallback ever applies' : '';
      problems.push(
        ref.prefix
          ? `${basename(file)} reads names starting ${ref.name}, which no token emits and no component binds${fallback}`
          : ref.name.startsWith('--tm-')
            ? `${basename(file)} reads ${ref.name}, which no scanned stylesheet declares and no component binds${fallback}`
            : `${basename(file)} reads ${ref.name}, which no token emits${fallback}`,
      );
    }
  }
  return problems;
}
