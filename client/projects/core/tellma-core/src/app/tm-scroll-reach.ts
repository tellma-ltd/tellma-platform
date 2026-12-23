// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// A scrolling region the keyboard can always reach (WCAG 2.1.1). A region
// whose content holds a control already gives the keyboard a way in, since
// Tab to the control scrolls the region; a region of text alone, or of a
// skeleton, gives none, so while it scrolls it joins the tab order itself.
// The shell's main and the details page's band both scroll, and each keeps
// itself reachable through this.

/** The elements the keyboard reaches with Tab while they show, which make a scrolled region reachable through them. */
const TABBABLE = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'summary',
  '[contenteditable=""]',
  '[contenteditable="true"]',
  '[tabindex]',
]
  .map((selector) => `${selector}:not([tabindex^="-"])`)
  .join(', ');

/**
 * Keeps a scrolling region reachable from the keyboard: a tab stop while it scrolls with nothing in it the
 * keyboard reaches, and otherwise at its resting tab index. It follows the region's size and its content, and
 * counts no control that is hidden, or inert within the region.
 *
 * @param region - The scrolling region.
 * @param rest - The region's tab index while it needs none of its own: `-1` to stay a target that script and
 * links may focus, or `null` for no tab index at all.
 * @returns A function that stops following the region, leaving its tab index as it is.
 */
export function tmScrollReach(region: HTMLElement, rest: -1 | null): () => void {
  // --- The tab index the region needs now ---
  const update = (): void => {
    const scrolls = region.scrollHeight > region.clientHeight || region.scrollWidth > region.clientWidth;
    // A control kept in the page out of sight, such as in a section shown before this one, is no way in. An overlay
    // that makes the whole region inert says nothing about its content: the region answers for when it lifts.
    const reached = (control: Element): boolean =>
      control.checkVisibility({ visibilityProperty: true }) && (control.closest('[inert]')?.contains(region) ?? true);
    const next = scrolls && ![...region.querySelectorAll(TABBABLE)].some(reached) ? 0 : rest;
    if (next === null) {
      region.removeAttribute('tabindex');
    } else if (region.getAttribute('tabindex') !== String(next)) {
      region.tabIndex = next;
    }
  };

  // --- Re-read when the region resizes, or its content changes, shows or hides ---
  const resized = new ResizeObserver(update);
  resized.observe(region);
  const changed = new MutationObserver(update);
  changed.observe(region, { childList: true, subtree: true, attributeFilter: ['hidden', 'inert'] });
  update();
  return () => {
    resized.disconnect();
    changed.disconnect();
  };
}
