// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { Component, signal } from '@angular/core';
import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestKey } from '@angular/cdk/testing';
import { form, FormField, readonly } from '@angular/forms/signals';
import LayoutGrid from 'lucide/dist/esm/icons/layout-grid.mjs';
import Table2 from 'lucide/dist/esm/icons/table-2.mjs';

import { provideTellmaUi } from '@tellma/core-ui';
import { provideTellmaIcons } from '@tellma/core-ui/icon';
import { TmSegmentedHarness } from '@tellma/core-ui-testing';

import { TmSegment } from './tm-segment';
import { TmSegmented } from './tm-segmented';

/** A view toggle bound to a Signal Forms field, inside a sized query container. */
@Component({
  imports: [FormField, TmSegment, TmSegmented],
  template: `
    <div
      [dir]="dir()"
      [style.inline-size.px]="width()"
      style="container-type: inline-size; --tooltip-delay: 0ms"
    >
      <tm-segmented ariaLabel="View" [labels]="labels()" [formField]="prefs.view">
        <tm-segment value="grid" icon="table-2" label="Grid" />
        <tm-segment value="tiles" icon="layout-grid" label="Tiles" />
        <tm-segment value="list" label="List" disabled />
      </tm-segmented>
    </div>
  `,
})
class Host {
  readonly dir = signal<'ltr' | 'rtl'>('ltr');
  readonly width = signal(1300);
  readonly labels = signal<'always' | 'never' | 'xl'>('xl');
  readonly locked = signal(false);
  readonly model = signal({ view: 'grid' });
  readonly prefs = form(this.model, (path) => readonly(path.view, () => this.locked()));
}

/**
 * A view toggle a deferred block inserts, in a wrapper beside a stand-in that
 * holds its place, as a page swaps a control whose code loads apart.
 */
@Component({
  imports: [TmSegment, TmSegmented],
  template: `
    <div [style.inline-size.px]="width()" style="container-type: inline-size">
      <span class="swap" style="display: inline-flex; align-items: center">
        @defer (on immediate) {
          <tm-segmented ariaLabel="View" labels="xl">
            <tm-segment value="grid" icon="table-2" label="Grid" />
            <tm-segment value="tiles" icon="layout-grid" label="Tiles" />
          </tm-segmented>
        }
        <span
          class="stand-in"
          style="display: inline-block; inline-size: 120px; block-size: 30px"
        ></span>
      </span>
    </div>
  `,
})
class DeferredHost {
  /** The query container's width: the labels show from xl (1200 px). */
  readonly width = signal(1300);
}

async function setup() {
  TestBed.configureTestingModule({
    providers: [
      provideTellmaUi(),
      provideTellmaIcons({ 'table-2': Table2, 'layout-grid': LayoutGrid }),
    ],
  });
  const fixture = TestBed.createComponent(Host);
  await fixture.whenStable();
  const loader = TestbedHarnessEnvironment.loader(fixture);
  return { fixture, loader, segmented: await loader.getHarness(TmSegmentedHarness) };
}

/** Waits for a resize observation and the change detection it schedules. */
async function settle(fixture: { whenStable(): Promise<unknown> }): Promise<void> {
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  await fixture.whenStable();
}

describe('tm-segmented', () => {
  it('binds to a Signal Forms field both ways', async () => {
    const { fixture, segmented } = await setup();
    expect(await segmented.getCheckedLabel()).toBe('Grid');
    await segmented.check('Tiles');
    expect(fixture.componentInstance.model().view).toBe('tiles');
    fixture.componentInstance.model.set({ view: 'grid' });
    await fixture.whenStable();
    expect(await segmented.getCheckedLabel()).toBe('Grid');
  });

  it('is one tab stop on the checked segment, and the arrows check and move, skipping disabled ones', async () => {
    const { fixture, segmented } = await setup();
    expect(await segmented.isTabStop('Grid')).toBe(true);
    expect(await segmented.isTabStop('Tiles')).toBe(false);
    await segmented.focus('Grid');
    await segmented.press('Grid', TestKey.RIGHT_ARROW);
    expect(fixture.componentInstance.model().view).toBe('tiles');
    expect(await segmented.getFocusedLabel()).toBe('Tiles');
    // "List" is disabled: the next one round is "Grid".
    await segmented.press('Tiles', TestKey.RIGHT_ARROW);
    expect(fixture.componentInstance.model().view).toBe('grid');
    expect(await segmented.isDisabled('List')).toBe(true);
  });

  it('maps Left and Right to the live direction', async () => {
    const { fixture, segmented } = await setup();
    fixture.componentInstance.dir.set('rtl');
    await fixture.whenStable();
    await segmented.focus('Grid');
    await segmented.press('Grid', TestKey.LEFT_ARROW);
    expect(fixture.componentInstance.model().view).toBe('tiles');
  });

  it('keeps the value while readonly', async () => {
    const { fixture, segmented } = await setup();
    fixture.componentInstance.locked.set(true);
    await fixture.whenStable();
    await segmented.check('Tiles');
    expect(fixture.componentInstance.model().view).toBe('grid');
    expect(await segmented.getCheckedLabel()).toBe('Grid');
  });

  it('names the control and keeps an icon segment’s label as its name', async () => {
    const { segmented } = await setup();
    expect(await segmented.getAriaLabel()).toBe('View');
    expect(await segmented.getSegmentAriaLabel('Grid')).toBe('Grid');
    expect(await segmented.getSegmentAriaLabel('List')).toBeNull();
  });

  it('drops icon labels below the breakpoint, with the label as a tooltip', async () => {
    const { fixture } = await setup();
    const labelOf = (index: number) =>
      fixture.nativeElement.querySelectorAll('.tm-segmented__label')[index] as HTMLElement;
    const native = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    /** Hovers the first segment and reports the tooltip text that shows, if any. */
    const hoverTooltip = async (): Promise<string | null> => {
      native.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
      await new Promise((resolve) => setTimeout(resolve, 20));
      await fixture.whenStable();
      const text = document.querySelector('.tm-tooltip__panel')?.textContent?.trim() ?? null;
      native.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
      native.dispatchEvent(new FocusEvent('blur'));
      await fixture.whenStable();
      return text;
    };
    expect(getComputedStyle(labelOf(0)).display).not.toBe('none');
    expect(await hoverTooltip()).toBeNull();
    fixture.componentInstance.width.set(1000);
    await settle(fixture);
    expect(getComputedStyle(labelOf(0)).display).toBe('none');
    expect(getComputedStyle(labelOf(1)).display).toBe('none');
    // A segment without an icon always shows its label.
    expect(getComputedStyle(labelOf(2)).display).not.toBe('none');
    expect(await hoverTooltip()).toBe('Grid');
    fixture.componentInstance.width.set(1300);
    await settle(fixture);
    expect(getComputedStyle(labelOf(0)).display).not.toBe('none');
    expect(await hoverTooltip()).toBeNull();
  });

  for (const [name, width] of [
    ['labelled', 1300],
    ['icons only', 1000],
  ] as const) {
    it(`takes no room from its insertion by a deferred block until its first update pass (${name})`, async () => {
      TestBed.configureTestingModule({
        providers: [
          provideTellmaUi(),
          provideTellmaIcons({ 'table-2': Table2, 'layout-grid': LayoutGrid }),
        ],
        deferBlockBehavior: DeferBlockBehavior.Manual,
      });
      const fixture = TestBed.createComponent(DeferredHost);
      fixture.componentInstance.width.set(width);
      await fixture.whenStable();
      const swap = fixture.nativeElement.querySelector('.swap') as HTMLElement;
      const box = (element: Element) => element.getBoundingClientRect().toJSON() as DOMRect;
      const before = box(swap);

      // The control and the wrapper's box at each insertion of the control: the block inserts its nodes
      // before their bindings, and the control's segments, are applied, and in a browser a frame may paint
      // before the later task that applies them.
      const inserted: { laidOut: boolean; swap: DOMRect }[] = [];
      const record = (node: Node): void => {
        if (node instanceof HTMLElement && node.localName === 'tm-segmented' && node.isConnected) {
          inserted.push({ laidOut: node.getClientRects().length > 0, swap: box(swap) });
        }
      };
      const insertBefore = Node.prototype.insertBefore;
      const appendChild = Node.prototype.appendChild;
      const inserts = vi.spyOn(Node.prototype, 'insertBefore').mockImplementation(function <
        T extends Node,
      >(this: Node, node: T, child: Node | null): T {
        const result = insertBefore.call(this, node, child) as T;
        record(node);
        return result;
      });
      const appends = vi.spyOn(Node.prototype, 'appendChild').mockImplementation(function <
        T extends Node,
      >(this: Node, node: T): T {
        const result = appendChild.call(this, node) as T;
        record(node);
        return result;
      });
      const [block] = await fixture.getDeferBlocks();
      try {
        await block!.render(DeferBlockState.Complete);
      } finally {
        inserts.mockRestore();
        appends.mockRestore();
      }
      await settle(fixture);

      // Inserted out of layout, so the stand-in alone still gives the wrapper its box.
      expect(inserted).toEqual([{ laidOut: false, swap: before }]);
      // Whole once its first update pass ran: laid out, with its segments, and its labels by the width.
      const segmented = swap.querySelector('tm-segmented') as HTMLElement;
      expect(segmented.getClientRects().length).toBe(1);
      expect(box(segmented).width).toBeGreaterThan(0);
      const labels = [...segmented.querySelectorAll<HTMLElement>('.tm-segmented__label')];
      expect(labels.map((label) => getComputedStyle(label).display !== 'none')).toEqual(
        width >= 1200 ? [true, true] : [false, false],
      );
    });
  }

  it('honours always and never', async () => {
    const { fixture } = await setup();
    const label = () => fixture.nativeElement.querySelector('.tm-segmented__label') as HTMLElement;
    fixture.componentInstance.width.set(400);
    fixture.componentInstance.labels.set('always');
    await settle(fixture);
    expect(getComputedStyle(label()).display).not.toBe('none');
    fixture.componentInstance.width.set(1300);
    fixture.componentInstance.labels.set('never');
    await settle(fixture);
    expect(getComputedStyle(label()).display).toBe('none');
  });
});
