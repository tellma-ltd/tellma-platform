// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmSchemeColors, TmTokens } from '../contract/tokens';

/**
 * tokens → CSS custom properties emitter.
 *
 * Pure and build-time only: the output is a static stylesheet. Every emitted
 * sheet begins with the canonical `@layer tm.base, tm.theme;` statement so
 * whichever sheet the browser sees first establishes the same layer order —
 * `tm.theme` (a distribution's delta) always beats `tm.base`, and inline
 * runtime `setProperty` writes beat both by the normal cascade.
 */

/**
 * camelCase to kebab-case. A digit run that follows a letter starts a word
 * of its own, as an upper-case letter does: `optionHeight2line` emits
 * `option-height-2line`.
 */
const KEBAB = (s: string) =>
  s
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([a-z])([0-9])/g, '$1-$2')
    .toLowerCase();

/**
 * Maps a token Ref path to its emitted variable name. Primitive paths map
 * mechanically ('teal.500' → '--teal-500'); semantic paths go through the
 * brand's canonical names ('action.primary' → '--color-primary',
 * 'status.error.fg' → '--error', 'border.divider' → '--divider',
 * 'font.size.sm' → '--text-sm',
 * 'categorical.3.onTint' → '--categorical-3-on-tint',
 * 'sequential.4' → '--sequential-4').
 */
export function tmRefToVarName(path: string): string {
  const parts = path.split('.');
  const [head] = parts;
  switch (head) {
    case 'white':
      return '--white';
    case 'ink':
    case 'teal':
    case 'grey':
      return `--${head}-${parts[1]}`;
    case 'radius':
    case 'space':
    case 'shadow':
      return `--${head}-${KEBAB(parts[1])}`;
    case 'font': {
      if (parts[1] === 'size') {
        return `--text-${parts[2]}`;
      }
      if (parts[1] === 'weight') {
        return `--weight-${parts[2]}`;
      }
      if (parts[1] === 'leading') {
        return `--leading-${parts[2]}`;
      }
      return `--font-${parts[1]}`;
    }
    case 'motion': {
      // durationFast → --duration-fast; easeInOut → --ease-in-out
      return `--${KEBAB(parts[1])}`;
    }
    case 'border':
      // The divider keeps the brand sheet's bare name.
      if (parts[1] === 'divider') {
        return '--divider';
      }
      return parts[1] === 'width' ? '--border-width' : `--border-${KEBAB(parts[1])}`;
    case 'text':
      return `--text-${KEBAB(parts[1])}`;
    case 'surface':
      return `--surface-${KEBAB(parts[1])}`;
    case 'action': {
      const key = parts[1];
      if (key === 'accent') {
        return '--accent';
      }
      if (key === 'onPrimary') {
        return '--color-on-primary';
      }
      return `--color-${KEBAB(key)}`; // primary | primaryHover | primaryActive
    }
    case 'status': {
      const status = parts[1];
      const part = parts[2];
      return part === 'fg' ? `--${status}` : `--${status}-${part}`;
    }
    case 'field':
      return `--field-${KEBAB(parts[1])}`;
    case 'focusRing':
      return `--focus-ring-${KEBAB(parts[1])}`;
    case 'formField':
      return `--field-${KEBAB(parts[1])}`;
    case 'categorical':
      // categorical.3.onTint → --categorical-3-on-tint
      return `--categorical-${parts[1]}-${KEBAB(parts[2])}`;
    case 'sequential':
      return `--sequential-${parts[1]}`;
    default:
      return `--${parts.map(KEBAB).join('-')}`;
  }
}

/** A token value: a `{ref}` becomes `var(--…)`; literals pass through. */
export function tmTokenValueToCss(value: string): string {
  const match = /^\{(.+)\}$/.exec(value.trim());
  return match ? `var(${tmRefToVarName(match[1])})` : value;
}

type VarMap = Map<string, string>;

function schemeVars(scheme: TmSchemeColors): VarMap {
  const vars: VarMap = new Map();
  const set = (name: string, value: string) => vars.set(name, tmTokenValueToCss(value));

  for (const [key, value] of Object.entries(scheme.text)) {
    set(tmRefToVarName(`text.${key}`), value);
  }
  for (const [key, value] of Object.entries(scheme.surface)) {
    set(tmRefToVarName(`surface.${key}`), value);
  }
  for (const [key, value] of Object.entries(scheme.border)) {
    set(tmRefToVarName(`border.${key}`), value);
  }
  for (const [key, value] of Object.entries(scheme.selection)) {
    set(tmRefToVarName(`selection.${key}`), value);
  }
  for (const [key, value] of Object.entries(scheme.action)) {
    set(tmRefToVarName(`action.${key}`), value);
  }
  for (const [status, triple] of Object.entries(scheme.status)) {
    set(`--${status}`, triple.fg);
    set(`--${status}-bg`, triple.bg);
    set(`--${status}-border`, triple.border);
  }
  for (const [key, value] of Object.entries(scheme.field)) {
    set(tmRefToVarName(`field.${key}`), value);
  }
  for (const [slot, tone] of Object.entries(scheme.categorical)) {
    for (const [part, value] of Object.entries(tone)) {
      set(tmRefToVarName(`categorical.${slot}.${part}`), value);
    }
  }
  for (const [step, value] of Object.entries(scheme.sequential)) {
    set(tmRefToVarName(`sequential.${step}`), value);
  }
  vars.set('color-scheme', scheme.colorScheme);
  return vars;
}

function sharedVars(tokens: TmTokens): VarMap {
  const vars: VarMap = new Map();
  const set = (name: string, value: string) => vars.set(name, tmTokenValueToCss(value));
  const { color, radius, space, font, border, shadow, motion } = tokens.primitive;

  for (const [stop, value] of Object.entries(color.ink)) {
    set(`--ink-${stop}`, value);
  }
  for (const [stop, value] of Object.entries(color.teal)) {
    set(`--teal-${stop}`, value);
  }
  set('--white', color.white);
  for (const [stop, value] of Object.entries(color.grey)) {
    set(`--grey-${stop}`, value);
  }
  for (const [key, value] of Object.entries(radius)) {
    set(`--radius-${key}`, value);
  }
  for (const [key, value] of Object.entries(space)) {
    set(`--space-${key}`, value);
  }
  set('--font-sans', font.sans);
  set('--font-arabic', font.arabic);
  set('--font-mono', font.mono);
  // Adaptive UI aliases: components consume these. --font-ui is the single
  // multi-script stack — each glyph resolves to its script's face via the
  // faces' unicode-ranges, so mixed-script lines render every brand face at
  // once, independent of page language or direction. --leading-ui is a
  // line-box property that cannot adapt per glyph; the :lang() blocks
  // emitted by tmEmitCss re-point AND apply it by content language.
  vars.set('--font-ui', font.ui.join(', '));
  vars.set('--leading-ui', 'var(--leading-body)');
  for (const [key, value] of Object.entries(font.size)) {
    set(`--text-${key}`, value);
  }
  for (const [key, value] of Object.entries(font.weight)) {
    set(`--weight-${key}`, value);
  }
  for (const [key, value] of Object.entries(font.leading)) {
    set(`--leading-${key}`, value);
  }
  set('--border-width', border.width);
  for (const [key, value] of Object.entries(shadow)) {
    set(`--shadow-${key}`, value);
  }
  for (const [key, value] of Object.entries(motion)) {
    set(`--${KEBAB(key)}`, value);
  }

  const { focusRing, formField } = tokens.semantic;
  // Looped, not three hand-written lines: a hand-written list silently drops
  // any key added to the contract later, and a token that never reaches CSS
  // fails as an unresolvable var() at computed-value time — invisible to
  // both the schema gate and stylelint.
  for (const [key, value] of Object.entries(focusRing)) {
    set(tmRefToVarName(`focusRing.${key}`), value);
  }
  // The composite two-layer ring: an inner gap of --focus-ring-offset in the
  // page background, then the ring color.
  vars.set(
    '--focus-ring',
    '0 0 0 var(--focus-ring-offset) var(--surface-page), ' +
      '0 0 0 calc(var(--focus-ring-offset) + var(--focus-ring-width)) var(--focus-ring-color)',
  );
  for (const [key, value] of Object.entries(formField)) {
    set(tmRefToVarName(`formField.${key}`), value);
  }

  for (const [component, group] of Object.entries(tokens.component)) {
    for (const [key, value] of Object.entries(group)) {
      set(`--${KEBAB(component)}-${KEBAB(key)}`, value);
    }
  }
  return vars;
}

/**
 * The shared variables whose values reach a scheme variable, directly or
 * through other shared variables (`--badge-neutral-bg: var(--surface-sunken)`,
 * `--focus-ring`'s gap in `--surface-page`), in their emitted order. A custom
 * property resolves its `var()`s where it is declared and descendants
 * inherit the result, so one declared only on `:root` keeps the light
 * scheme's value inside a nested `[data-theme=dark]` scope; the dark block
 * declares these again so they resolve against the scope's own colours.
 */
function schemeDependentVars(shared: VarMap, scheme: VarMap): VarMap {
  const references = (value: string): string[] =>
    [...value.matchAll(/var\((--[a-z0-9-]+)/g)].map((match) => match[1]);
  const dependent = new Set<string>();
  // A fixed point: each pass adds the variables that reach one found so far.
  let grew = true;
  while (grew) {
    grew = false;
    for (const [name, value] of shared) {
      if (
        !dependent.has(name) &&
        references(value).some((ref) => scheme.has(ref) || dependent.has(ref))
      ) {
        dependent.add(name);
        grew = true;
      }
    }
  }
  return new Map([...shared].filter(([name]) => dependent.has(name)));
}

function block(selector: string, vars: VarMap, indent: string): string {
  const lines = [...vars.entries()].map(([name, value]) => `${indent}  ${name}: ${value};`);
  return `${indent}${selector} {\n${lines.join('\n')}\n${indent}}`;
}

/**
 * Emits the full static stylesheet for a preset: shared + light under
 * `:root`, dark under `[data-theme=dark]`, both inside `@layer tm.base`.
 * The dark block also restates every shared variable that reaches a scheme
 * colour, so a `[data-theme=dark]` scope inside a light page (the report
 * studio's panel) paints its components in dark too.
 */
export function tmEmitCss(tokens: TmTokens): string {
  const shared = sharedVars(tokens);
  const rootVars = new Map([...shared, ...schemeVars(tokens.semantic.colorScheme.light)]);
  const dark = schemeVars(tokens.semantic.colorScheme.dark);
  const darkVars = new Map([...schemeDependentVars(shared, dark), ...dark]);

  const langBlocks = Object.entries(tokens.semantic.leadingByLang).map(([lang, value]) =>
    block(
      // [lang]:lang(x): only elements EXPLICITLY marked with a lang
      // attribute (the root, island roots) — descendants inherit. A bare
      // :lang(x) would match every element via language inheritance and
      // pin each one to the tm.base value, silently defeating the standard
      // inheritance-based app override (body { line-height: 1.5 } would
      // win on body alone while every descendant snapped back).
      `[lang]:lang(${lang})`,
      new Map([
        ['--leading-ui', tmTokenValueToCss(value)],
        // Re-pointing the variable alone is not enough below the root:
        // line-height inherits by COMPUTED value, so a lang island would
        // keep its parent's leading unless the property is applied at the
        // island root where the variable changed.
        ['line-height', 'var(--leading-ui)'],
      ]),
      '  ',
    ),
  );

  return [
    '/* GENERATED by @tellma/core-ui-tokens — do not edit by hand. */',
    '',
    '/* Canonical layer order: first statement of EVERY emitted sheet, so any',
    '   load order establishes tm.theme > tm.base. */',
    '@layer tm.base, tm.theme;',
    '',
    '@layer tm.base {',
    block(':root', rootVars, '  '),
    '',
    block('[data-theme=dark]', darkVars, '  '),
    '',
    '  /* Language-adaptive leading, applied at EXPLICITLY marked lang roots',
    '     only ([lang]) and inherited below — so an app line-height override',
    '     flows through its subtree, while every marked island (lang="en" in',
    '     an Arabic page) re-leads at any depth. Each block re-points',
    '     --leading-ui AND applies line-height (which inherits by computed',
    '     value — without the application, an island would keep its parent',
    '     leading). Emitted after :root so source order beats the tie on',
    '     <html>. */',
    ...langBlocks,
    '',
    '  /* Text selection paints the brand teal. Flat color only: the CSS',
    '     highlight pseudo-elements ignore background-image, so no gradient',
    '     can apply here. */',
    '  ::selection {',
    '    background-color: var(--selection-bg);',
    '    color: var(--selection-text);',
    '  }',
    '}',
    '',
  ].join('\n');
}

/**
 * The flat variable map of a scheme as emitted (light = shared + light;
 * dark = light map overlaid with the dark block) — the input the
 * missing-ref gate scans. Exported for the validator and tests.
 */
export function tmEmittedSchemeVars(tokens: TmTokens, scheme: 'light' | 'dark'): Map<string, string> {
  const base = new Map([
    ...sharedVars(tokens),
    ...schemeVars(tokens.semantic.colorScheme.light),
  ]);
  if (scheme === 'light') {
    return base;
  }
  return new Map([...base, ...schemeVars(tokens.semantic.colorScheme.dark)]);
}
