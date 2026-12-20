// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// Where a control sits in the flex row or column that holds it, measured the
// way a reader sees it: from the container's content edge, past its padding
// and border, in the container's own direction, so one check holds in
// left-to-right and right-to-left alike. The unit-test app loads no theme,
// so a spec that measures a gap first installs the design tokens
// (tmUseTokens): without them every gap is none, and an extra item in a row
// would move nothing.

/** The axis a measure runs along: the inline axis of a row, or the block axis of a column. */
export type TmLayoutAxis = 'inline' | 'block';

/**
 * The content box of an element: its border box less its borders and its
 * padding.
 *
 * @param element - The element.
 * @returns The content box's edges, in CSS pixels.
 */
function contentBox(element: Element): { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number } {
  const box = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  const px = (value: string): number => Number.parseFloat(value) || 0;
  return {
    left: box.left + px(style.borderLeftWidth) + px(style.paddingLeft),
    right: box.right - px(style.borderRightWidth) - px(style.paddingRight),
    top: box.top + px(style.borderTopWidth) + px(style.paddingTop),
    bottom: box.bottom - px(style.borderBottomWidth) - px(style.paddingBottom),
  };
}

/**
 * How far an element's box starts after its container's content edge, along
 * an axis: from the container's inline start in its direction, or from its
 * block start.
 *
 * @param element - The element.
 * @param container - The container whose content edge the inset is measured from.
 * @param axis - The axis; inline by default.
 * @returns The inset, in CSS pixels; 0 where the element starts flush.
 */
export function tmStartInset(element: Element, container: Element, axis: TmLayoutAxis = 'inline'): number {
  const box = element.getBoundingClientRect();
  const content = contentBox(container);
  if (axis === 'block') {
    return box.top - content.top;
  }
  return getComputedStyle(container).direction === 'rtl' ? content.right - box.right : box.left - content.left;
}

/**
 * How far an element's box ends before its container's content edge, along
 * an axis: from the container's inline end in its direction, or from its
 * block end.
 *
 * @param element - The element.
 * @param container - The container whose content edge the inset is measured from.
 * @param axis - The axis; inline by default.
 * @returns The inset, in CSS pixels; 0 where the element ends flush.
 */
export function tmEndInset(element: Element, container: Element, axis: TmLayoutAxis = 'inline'): number {
  const box = element.getBoundingClientRect();
  const content = contentBox(container);
  if (axis === 'block') {
    return content.bottom - box.bottom;
  }
  return getComputedStyle(container).direction === 'rtl' ? box.left - content.left : content.right - box.right;
}

/**
 * The element whose box lays out another's: its nearest ancestor that
 * generates a box, past any that generates none (`display: contents`).
 *
 * @param element - The element.
 * @returns Its layout container; `null` for the root.
 */
export function tmLayoutContainer(element: Element): Element | null {
  let parent = element.parentElement;
  while (parent !== null && getComputedStyle(parent).display === 'contents') {
    parent = parent.parentElement;
  }
  return parent;
}

/**
 * The space between two neighbouring boxes along an axis, in the direction
 * of the element that lays them out (the first box's layout container):
 * from the end of the first to the start of the second.
 *
 * @param first - The box that comes first in reading order.
 * @param second - The box that comes after it.
 * @param axis - The axis; inline by default.
 * @returns The space, in CSS pixels.
 */
export function tmSpaceBetween(first: Element, second: Element, axis: TmLayoutAxis = 'inline'): number {
  const before = first.getBoundingClientRect();
  const after = second.getBoundingClientRect();
  if (axis === 'block') {
    return after.top - before.bottom;
  }
  // The row's direction, not the item's: an item may set its own (dir="auto" on a name, say).
  const container = tmLayoutContainer(first) ?? first;
  return getComputedStyle(container).direction === 'rtl' ? before.left - after.right : after.left - before.right;
}

/**
 * The gap a flex or grid container leaves between its items along an axis,
 * as its style computes it.
 *
 * @param container - The container.
 * @param axis - The axis its items run along; inline by default.
 * @returns The gap, in CSS pixels; 0 when the style sets none.
 */
export function tmGapOf(container: Element, axis: TmLayoutAxis = 'inline'): number {
  const style = getComputedStyle(container);
  return Number.parseFloat(axis === 'inline' ? style.columnGap : style.rowGap) || 0;
}

/**
 * How long {@link tmAnimationsEnded} waits for the animations to end before
 * it fails, in milliseconds. The longest the code runs is a little over a
 * second, so one still running past this is paused, repeats far too often,
 * or has a duration set in the wrong unit.
 */
export const TM_ANIMATIONS_TIMEOUT_MS = 5_000;

/**
 * Waits until every animation that ends has ended (a spinner or a
 * skeleton's shimmer never does), so a surface that fades or slides in is
 * measured where it comes to rest: the page's own, and those of every
 * same-origin frame under `within`, at any depth.
 *
 * @param within - Where the frames whose animations count lie; the whole page by default.
 * @throws An error naming each animation still running after {@link TM_ANIMATIONS_TIMEOUT_MS}.
 */
export async function tmAnimationsEnded(within: ParentNode = document): Promise<void> {
  // --- The documents: the page's, then each same-origin frame's (a cross-origin frame has no document to read) ---
  const documents: Document[] = [document];
  const scopes: ParentNode[] = [within];
  for (let index = 0; index < scopes.length; index++) {
    for (const frame of Array.from(scopes[index]!.querySelectorAll('iframe'))) {
      const inner = frame.contentDocument;
      if (inner !== null) {
        documents.push(inner);
        scopes.push(inner);
      }
    }
  }
  const ending = documents
    .flatMap((owner) => owner.getAnimations())
    .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity);
  // --- The race: every animation's end, which a cancelled one reaches by rejecting, against the bound ---
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, TM_ANIMATIONS_TIMEOUT_MS);
  });
  await Promise.race([Promise.all(ending.map((animation) => animation.finished.catch(() => undefined))), expired]);
  clearTimeout(timer);
  const running = ending.filter((animation) => animation.playState === 'running' || animation.playState === 'paused');
  if (running.length > 0) {
    throw new Error(`These animations did not end within ${TM_ANIMATIONS_TIMEOUT_MS} ms: ${running.map(describeAnimation).join('; ')}.`);
  }
}

/** One running animation as {@link tmAnimationsEnded}'s error names it: the animation or the transition, then its target. */
function describeAnimation(animation: Animation): string {
  const name =
    'animationName' in animation
      ? `animation ${String(animation.animationName)}`
      : 'transitionProperty' in animation
        ? `transition of ${String(animation.transitionProperty)}`
        : `script animation ${animation.id || '(no id)'}`;
  const effect = animation.effect as KeyframeEffect | null;
  const target = effect?.target ?? null;
  const element =
    target === null
      ? 'no element'
      : `<${target.localName}${target.hasAttribute('class') ? ` class="${target.getAttribute('class') ?? ''}"` : ''}>${effect?.pseudoElement ?? ''}`;
  return `${name} on ${element}${animation.playState === 'paused' ? ', paused' : ''}`;
}

/**
 * The items a flex or grid container lays out, in document order: its
 * children, with the children of any child that generates no box of its own
 * (`display: contents`) in that child's place, at any depth. A child that is
 * not displayed is no item, nor is one taken out of flow
 * (`position: absolute` or `fixed`), which takes no gap. An item may still be
 * empty: an element of zero size is an item all the same, and takes a gap on
 * either side.
 *
 * @param container - The container.
 * @returns Its items.
 */
export function tmLayoutItems(container: Element): Element[] {
  const items: Element[] = [];
  for (const child of container.children) {
    const { display, position } = getComputedStyle(child);
    if (display === 'contents') {
      items.push(...tmLayoutItems(child));
    } else if (display !== 'none' && position !== 'absolute' && position !== 'fixed') {
      items.push(child);
    }
  }
  return items;
}
