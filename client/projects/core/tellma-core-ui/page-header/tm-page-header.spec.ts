// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { provideTellmaUi } from '@tellma/core-ui';
import { tmEmitCss, tmTokensDefault } from '@tellma/core-ui-tokens';

import { TmPageHeader } from './tm-page-header';

@Component({
  imports: [TmPageHeader],
  template: `
    <div [style.width.px]="width()" [attr.dir]="dir()">
      <tm-page-header>
        @if (back()) {
          <a tmPageBack href="/centers">Centers</a>
        }
        <h1 tmPageTitle>{{ title() }}</h1>
        @if (grow()) {
          <input tmPageHeaderEnd="grow" class="grow-end" style="flex: 1 1 0; min-inline-size: 40px" />
        }
        @if (showFirstEnd()) {
          <button type="button" tmPageHeaderEnd class="first-end">Share</button>
        }
        <button type="button" tmPageHeaderEnd class="last-end">More</button>
        @if (toolbar()) {
          <button type="button" tmPageToolbar>Edit</button>
        }
        @if (band()) {
          <span tmPageHeaderBand>Period: January</span>
        }
      </tm-page-header>
    </div>
  `,
})
class Host {
  readonly width = signal(900);
  readonly dir = signal<'ltr' | 'rtl'>('ltr');
  readonly back = signal(true);
  readonly title = signal('Jeddah sales');
  readonly grow = signal(false);
  readonly showFirstEnd = signal(true);
  readonly toolbar = signal(true);
  readonly band = signal(true);
}

/**
 * A header whose title row holds more than a phone's width: a crumb, a
 * long title, a wide badge and two wide end items, each item of a fixed
 * width so the geometry does not depend on the test machine's fonts.
 */
@Component({
  imports: [TmPageHeader],
  template: `
    <div [style.width.px]="width()">
      <tm-page-header>
        <a tmPageBack href="/centers">Centers</a>
        <h1 tmPageTitle>The quarterly sales of the Jeddah and Riyadh centres, by month</h1>
        <span tmPageTitleExtra class="tight-badge" style="display: inline-block; inline-size: 150px">Unsaved changes</span>
        <button type="button" tmPageHeaderEnd class="tight-save" style="inline-size: 100px">Save</button>
        <button type="button" tmPageHeaderEnd class="tight-more" style="inline-size: 100px">More</button>
      </tm-page-header>
    </div>
  `,
})
class TightHost {
  readonly width = signal(320);
}

/** The unit page loads no token stylesheet; the paddings need one. */
let tokenSheet: HTMLStyleElement;

beforeAll(() => {
  tokenSheet = document.createElement('style');
  tokenSheet.textContent = tmEmitCss(tmTokensDefault);
  document.head.appendChild(tokenSheet);
});

afterAll(() => tokenSheet.remove());

async function setup(configure: (host: Host) => void = () => undefined) {
  TestBed.configureTestingModule({ providers: [provideTellmaUi()] });
  const fixture = TestBed.createComponent(Host);
  configure(fixture.componentInstance);
  fixture.autoDetectChanges();
  await fixture.whenStable();
  const root = fixture.nativeElement as HTMLElement;
  const shown = (selector: string): boolean =>
    getComputedStyle(root.querySelector(selector)!).display !== 'none';
  return { fixture, host: fixture.componentInstance, root, shown };
}

/**
 * Renders the header whose title row holds more than a phone's width.
 *
 * @returns The fixture, its host and its root element.
 */
async function setupTight() {
  TestBed.configureTestingModule({ providers: [provideTellmaUi()] });
  const fixture = TestBed.createComponent(TightHost);
  fixture.autoDetectChanges();
  await fixture.whenStable();
  return { fixture, host: fixture.componentInstance, root: fixture.nativeElement as HTMLElement };
}

describe('tm-page-header', () => {
  it('projects each slot into its row, the separator hidden from assistive technology', async () => {
    const { root } = await setup();
    expect(root.querySelector('.tm-page-header__back [tmPageBack]')).not.toBeNull();
    expect(root.querySelector('.tm-page-header__separator')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
    expect(root.querySelector('.tm-page-header__title-row > h1')).not.toBeNull();
    expect(
      root.querySelector('.tm-page-header__title-row .tm-page-header__end .last-end'),
    ).not.toBeNull();
    expect(root.querySelector('.tm-page-header__toolbar-start [tmPageToolbar]')).not.toBeNull();
    expect(root.querySelector('.tm-page-header__band [tmPageHeaderBand]')).not.toBeNull();
    // No roles are imposed.
    expect(root.querySelector('tm-page-header [role]')).toBeNull();
  });

  it('leaves out the crumb, the toolbar row and the band while they are empty', async () => {
    const { shown } = await setup((h) => {
      h.back.set(false);
      h.toolbar.set(false);
      h.band.set(false);
    });
    expect(shown('.tm-page-header__back')).toBe(false);
    expect(shown('.tm-page-header__toolbar')).toBe(false);
    expect(shown('.tm-page-header__band')).toBe(false);
    expect(shown('.tm-page-header__title-row')).toBe(true);
  });

  it('pads 12x14 px, and 10 px while narrower than 576 px', async () => {
    const { fixture, host, root } = await setup();
    const inner = root.querySelector('.tm-page-header__inner')!;
    expect(getComputedStyle(inner).paddingBlockStart).toBe('12px');
    expect(getComputedStyle(inner).paddingInlineStart).toBe('14px');
    host.width.set(500);
    await fixture.whenStable();
    expect(getComputedStyle(inner).paddingBlockStart).toBe('10px');
    expect(getComputedStyle(inner).paddingInlineStart).toBe('10px');
  });

  it('wraps the end slot onto a line of its own rather than overflow the title row, the title still shown', async () => {
    const { root } = await setupTight();
    const row = root.querySelector('.tm-page-header__title-row')!.getBoundingClientRect();
    for (const part of Array.from(root.querySelectorAll('.tm-page-header__title-row > *'))) {
      const box = part.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) {
        continue; // a slot left out while empty
      }
      expect(box.left, part.className).toBeGreaterThanOrEqual(row.left - 0.5);
      expect(box.right, part.className).toBeLessThanOrEqual(row.right + 0.5);
    }
    const title = root.querySelector('h1')!.getBoundingClientRect();
    const end = root.querySelector('.tm-page-header__title-row > .tm-page-header__end')!;
    expect(title.width).toBeGreaterThanOrEqual(96 - 0.5);
    expect(end.getBoundingClientRect().top).toBeGreaterThanOrEqual(title.bottom);
    // The end slot still packs its items against the inline end of its line.
    expect(root.querySelector('.tight-more')!.getBoundingClientRect().right).toBeCloseTo(
      row.right,
      0,
    );
  });

  it('keeps every part inside the title row and the title at a readable width, at every width from 300 to 600 px', async () => {
    const { fixture, host, root } = await setupTight();
    // The floor the stylesheet gives the title: 96 px, or the title's whole text when shorter.
    const floor = 96;
    const title = root.querySelector('h1')!;
    for (let width = 300; width <= 600; width += 10) {
      host.width.set(width);
      await fixture.whenStable();
      const row = root.querySelector('.tm-page-header__title-row')!.getBoundingClientRect();
      for (const part of Array.from(root.querySelectorAll('.tm-page-header__title-row > *'))) {
        const box = part.getBoundingClientRect();
        if (box.width === 0 && box.height === 0) {
          continue; // a slot left out while empty
        }
        expect(box.left, `${part.className} at ${width} px`).toBeGreaterThanOrEqual(row.left - 0.5);
        expect(box.right, `${part.className} at ${width} px`).toBeLessThanOrEqual(row.right + 0.5);
      }
      expect(title.getBoundingClientRect().width, `the title at ${width} px`).toBeGreaterThanOrEqual(
        Math.min(floor, title.scrollWidth) - 0.5,
      );
    }
  });

  it('keeps the title row on one line while its parts fit, the title ellipsized first', async () => {
    const { fixture, host, root } = await setupTight();
    host.width.set(600);
    await fixture.whenStable();
    const title = root.querySelector('h1')!;
    const extra = root.querySelector('.tight-badge')!.getBoundingClientRect();
    const end = root.querySelector('.tight-more')!.getBoundingClientRect();
    const crumb = root.querySelector('[tmPageBack]')!;
    // One line: every part shares the row's centre.
    const centre = (box: DOMRect): number => box.top + box.height / 2;
    expect(centre(extra)).toBeCloseTo(centre(title.getBoundingClientRect()), 0);
    expect(centre(end)).toBeCloseTo(centre(title.getBoundingClientRect()), 0);
    // The title gives way before the crumb does.
    expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);
    expect(crumb.scrollWidth).toBeLessThanOrEqual(crumb.clientWidth);
  });

  it('packs the end slot against the inline end: hiding its first item moves nothing', async () => {
    const { fixture, host, root } = await setup();
    const last = (): number => root.querySelector('.last-end')!.getBoundingClientRect().left;
    const before = last();
    host.showFirstEnd.set(false);
    await fixture.whenStable();
    expect(last()).toBe(before);
  });

  it("keeps the title row's end slot at its content's width at the row's end, so the title's width never moves it", async () => {
    const { fixture, host, root } = await setup();
    const end = (): DOMRect => root.querySelector('.tm-page-header__title-row > .tm-page-header__end')!.getBoundingClientRect();
    const row = root.querySelector('.tm-page-header__title-row')!.getBoundingClientRect();
    const before = end();
    expect(before.right).toBeCloseTo(row.right, 0);
    // The slot is as wide as its two items and the gap between them.
    const first = root.querySelector('.first-end')!.getBoundingClientRect();
    expect(before.left).toBeCloseTo(first.left, 0);
    host.title.set('Jeddah and Riyadh sales');
    await fixture.whenStable();
    expect(end().left).toBe(before.left);
    expect(end().width).toBe(before.width);
  });

  for (const dir of ['ltr', 'rtl'] as const) {
    it(`runs the title row's end slot against the page's direction (${dir}), so an arriving item leaves its start where it was, its items in order at the row's end`, async () => {
      const { fixture, host, root } = await setup((page) => {
        page.dir.set(dir);
        page.showFirstEnd.set(false);
      });
      const slot = root.querySelector<HTMLElement>('.tm-page-header__title-row > .tm-page-header__end')!;
      const row = root.querySelector('.tm-page-header__title-row')!.getBoundingClientRect();
      // The slot's own start: its right edge while it runs right to left, else its left.
      const start = (): number => (getComputedStyle(slot).direction === 'rtl' ? slot.getBoundingClientRect().right : slot.getBoundingClientRect().left);
      expect(getComputedStyle(slot).direction).toBe(dir === 'ltr' ? 'rtl' : 'ltr');
      const before = start();
      expect(before).toBeCloseTo(dir === 'ltr' ? row.right : row.left, 0);

      host.showFirstEnd.set(true);
      await fixture.whenStable();
      expect(start()).toBe(before);
      // The items read in the page's direction, in their order, the last against the row's end.
      const first = root.querySelector<HTMLElement>('.first-end')!;
      const last = root.querySelector<HTMLElement>('.last-end')!;
      expect(getComputedStyle(first).direction).toBe(dir);
      if (dir === 'ltr') {
        expect(first.getBoundingClientRect().right).toBeLessThan(last.getBoundingClientRect().left);
        expect(last.getBoundingClientRect().right).toBeCloseTo(row.right, 0);
      } else {
        expect(first.getBoundingClientRect().left).toBeGreaterThan(last.getBoundingClientRect().right);
        expect(last.getBoundingClientRect().left).toBeCloseTo(row.left, 0);
      }
    });
  }

  it('lets the end slot take the free room while it holds an item meant to grow, which fills the room the title leaves', async () => {
    const { fixture, host, root } = await setup();
    host.grow.set(true);
    await fixture.whenStable();
    const title = root.querySelector('h1')!.getBoundingClientRect();
    const field = root.querySelector('.grow-end')!.getBoundingClientRect();
    const end = root.querySelector('.tm-page-header__title-row > .tm-page-header__end')!.getBoundingClientRect();
    // The slot starts one gap after the title, and its growing item takes what its other items leave.
    expect(end.left - title.right).toBeCloseTo(8, 0);
    expect(field.left).toBeCloseTo(end.left, 0);
    expect(root.querySelector('.last-end')!.getBoundingClientRect().right).toBeCloseTo(end.right, 0);
  });
});
