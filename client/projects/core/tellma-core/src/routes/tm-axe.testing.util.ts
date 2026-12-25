// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmEmitCss, tmTokensDefault } from '@tellma/core-ui-tokens';
import axe from 'axe-core';

import { tmSettle } from './tm-app.testing.util';
import { tmAnimationsEnded } from './tm-layout.testing.util';

// The accessibility rules as the unit specs run them, in either theme. Three
// traps make a scan pass for the wrong reason. A page without the design
// tokens has no theme at all: every colour falls back to the browser's, so a
// "dark" scan reads the same black on white as a "light" one; a spec
// therefore installs the tokens, and the scan checks they are there. The
// app's start writes the theme the user's record names to <html
// data-theme>, over one a spec set before it, so a "dark" scan of a spec
// that set the theme first runs in light; a spec therefore puts the page in
// its theme once the app has started, and the scan checks the theme still
// holds. And an overlay that fades in reads, mid-fade, as a blend of its own
// colours with what lies beneath it, so the scan waits for every animation
// that ends, the frames' under the scanned element among them, and fails
// naming any still running after the wait's bound.

/** The rules every surface is held to: WCAG 2.1, levels A and AA. */
export const TM_WCAG_TAGS: readonly string[] = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** A theme a spec puts the page in. */
export type TmTestTheme = 'light' | 'dark';

/**
 * Installs the default design tokens, which colour both themes, in the
 * page's head.
 *
 * @returns Removes them again.
 */
export function tmUseTokens(): () => void {
  const style = document.createElement('style');
  style.textContent = tmEmitCss(tmTokensDefault);
  document.head.appendChild(style);
  return () => style.remove();
}

/**
 * Puts the page in a theme, as the theme service writes it. Call it once the
 * app has started, since its start writes the theme the user's record names.
 *
 * @param theme - The theme.
 */
export function tmUseTheme(theme: TmTestTheme): void {
  document.documentElement.setAttribute('data-theme', theme);
}

/**
 * Runs the accessibility rules over an element at rest: after the app
 * settles and every animation that ends has ended (a spinner or a
 * skeleton's shimmer never does), the page's and those of the same-origin
 * frames under the element, and only while the design tokens colour the
 * page and the page is still in the theme the test put it in.
 *
 * @param root - The element the rules run over.
 * @param theme - The theme the page must be in when the rules run.
 * @returns The violations, one line each: the rule, then each node with why it fails.
 * @throws An error naming each animation still running after five seconds.
 */
export async function tmAxeViolations(root: Element, theme: TmTestTheme): Promise<string[]> {
  await tmSettle();
  // --- At rest: every finite animation finished; one cancelled meanwhile no longer runs ---
  await tmAnimationsEnded(root);
  // --- Coloured by the tokens, in the test's theme, which nothing since has written over ---
  const html = document.documentElement;
  expect(getComputedStyle(html).getPropertyValue('--surface-page').trim(), 'the design tokens when the rules run').not.toBe('');
  expect(html.getAttribute('data-theme'), 'the theme when the rules run').toBe(theme);
  const results = await axe.run(root, { runOnly: { type: 'tag', values: [...TM_WCAG_TAGS] } });
  return results.violations.map(
    (violation) => `${violation.id}: ${violation.nodes.map((node) => `${node.target.join(' ')} (${node.failureSummary ?? ''})`).join(', ')}`,
  );
}
