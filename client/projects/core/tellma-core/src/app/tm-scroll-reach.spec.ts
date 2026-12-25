// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmScrollReach } from './tm-scroll-reach';

// A scrolling region kept reachable from the keyboard: a tab stop while it
// scrolls with nothing in it the keyboard reaches, and back at its resting
// tab index once it fits or a control lands in it. The shell frame's own
// spec covers a resting index of -1 on its main; this covers a region with
// none at rest, and the end of the following.

describe('tmScrollReach', () => {
  /** The region under test, 200 pixels tall, in the document. */
  let region: HTMLElement;

  beforeEach(() => {
    region = document.createElement('section');
    region.style.blockSize = '200px';
    region.style.overflow = 'auto';
    document.body.append(region);
  });

  afterEach(() => region.remove());

  it('makes a region with no resting index a tab stop while it scrolls with text alone, and none once a control lands', async () => {
    const stop = tmScrollReach(region, null);
    expect(region.hasAttribute('tabindex')).toBe(false);
    // A long text makes the region scroll, with nothing in it the keyboard reaches.
    const text = document.createElement('div');
    text.style.blockSize = '5000px';
    region.append(text);
    await vi.waitFor(() => expect(region.tabIndex, 'the region becomes a tab stop').toBe(0));
    // A control in the content is the keyboard's way in, so the region loses its tab index.
    const control = document.createElement('button');
    control.textContent = 'Go';
    text.append(control);
    await vi.waitFor(() => expect(region.hasAttribute('tabindex'), 'the region leaves the tab order').toBe(false));
    stop();
  });

  it.each(['hidden', 'inert'] as const)('counts no control in %s content, and follows the attribute as it comes and goes', async (attribute) => {
    const text = document.createElement('div');
    text.style.blockSize = '5000px';
    const section = document.createElement('div');
    section.innerHTML = '<a href="#there">Go</a>';
    region.append(section, text);
    const stop = tmScrollReach(region, null);
    // The link is the keyboard's way in.
    expect(region.hasAttribute('tabindex')).toBe(false);
    section.toggleAttribute(attribute, true);
    await vi.waitFor(() => expect(region.tabIndex, 'the region becomes a tab stop').toBe(0));
    section.toggleAttribute(attribute, false);
    await vi.waitFor(() => expect(region.hasAttribute('tabindex'), 'the region leaves the tab order').toBe(false));
    stop();
  });

  it('counts its controls while an overlay makes the whole region inert, so the overlay leaves no tab stop behind', async () => {
    const page = document.createElement('div');
    document.body.append(page);
    page.append(region);
    const text = document.createElement('div');
    text.style.blockSize = '5000px';
    region.innerHTML = '<button type="button">Go</button>';
    region.append(text);
    const stop = tmScrollReach(region, null);
    expect(region.hasAttribute('tabindex')).toBe(false);
    // The overlay blocks, and the content changes under it.
    page.inert = true;
    text.append(document.createElement('div'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(region.hasAttribute('tabindex')).toBe(false);
    // Its end changes nothing inside the region, so nothing reads it again.
    page.inert = false;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(region.hasAttribute('tabindex')).toBe(false);
    stop();
    page.remove();
  });

  it('counts no control its styles hide', () => {
    region.innerHTML = '<div style="block-size: 5000px"><button type="button" style="visibility: hidden">Go</button></div>';
    const stop = tmScrollReach(region, null);
    expect(region.tabIndex).toBe(0);
    stop();
  });

  it('takes the region out of the tab order once it fits, and follows it no more once stopped', async () => {
    const text = document.createElement('div');
    text.style.blockSize = '5000px';
    region.append(text);
    const stop = tmScrollReach(region, null);
    expect(region.tabIndex).toBe(0);
    // A taller region fits its content, so it needs no tab stop of its own.
    region.style.blockSize = '6000px';
    await vi.waitFor(() => expect(region.hasAttribute('tabindex'), 'the region leaves the tab order').toBe(false));
    stop();
    // Stopped, the region keeps its tab index whatever its content does.
    region.style.blockSize = '200px';
    text.append(document.createElement('div'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(region.hasAttribute('tabindex')).toBe(false);
  });
});
