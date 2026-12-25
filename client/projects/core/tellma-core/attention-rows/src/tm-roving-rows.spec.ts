// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Directionality } from '@angular/cdk/bidi';
import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';

import { TmRovingRows } from './tm-roving-rows';

// The attention lists' roving rows: one tab stop, the arrows, Home and End
// between rows, Left and Right between a row's controls (mirrored in a
// right-to-left page), Delete handed to the owner, and focus kept in the
// list when the focused row leaves, wherever rows inserted meanwhile; and no
// click on a row the pointer was not pressed on.

/** A list of rows with a link and a Clear each. */
@Component({
  imports: [TmRovingRows],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 #heading tabindex="-1">Rows</h2>
    <ul tmRovingRows [fallback]="heading" (rowDelete)="deleted($event)">
      @for (id of ids(); track id) {
        <li data-tm-row [attr.data-tm-id]="id">
          <a data-tm-row-control [attr.href]="linked() ? '#' + id : null">Row {{ id }}</a>
          <button type="button" data-tm-row-control>Clear {{ id }}</button>
        </li>
      }
    </ul>
  `,
})
class Host {
  /** The rows' ids. */
  readonly ids = signal([1, 2, 3]);
  /** Whether the rows' links have a target, as rows whose target has no page do not. */
  readonly linked = signal(true);
  /** The ids whose Delete key was pressed. */
  readonly deletes: string[] = [];

  /** Records a row's Delete key. */
  deleted(row: HTMLElement): void {
    this.deletes.push(row.dataset['tmId'] ?? '');
  }
}

/** Renders the host in a direction, its rows' links with or without a target. */
async function setup(dir: 'ltr' | 'rtl' = 'ltr', linked = true): Promise<ComponentFixture<Host>> {
  TestBed.configureTestingModule({ providers: [{ provide: Directionality, useValue: { value: dir, change: { subscribe: () => ({}) } } }] });
  const fixture = TestBed.createComponent(Host);
  fixture.componentInstance.linked.set(linked);
  document.body.appendChild(fixture.nativeElement as HTMLElement);
  await fixture.whenStable();
  return fixture;
}

/** A control by its text. */
function control(fixture: ComponentFixture<Host>, text: string): HTMLElement {
  return [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[data-tm-row-control]')].find(
    (candidate) => candidate.textContent?.trim() === text,
  )!;
}

/** Presses a key on the focused element. */
function press(key: string): void {
  document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

/** The controls that take Tab. */
function stops(fixture: ComponentFixture<Host>): string[] {
  return [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[data-tm-row-control]')]
    .filter((candidate) => candidate.tabIndex === 0)
    .map((candidate) => candidate.textContent?.trim() ?? '');
}

describe('tmRovingRows', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('is one tab stop, the first row first, then wherever focus last rested', async () => {
    const fixture = await setup();
    expect(stops(fixture)).toEqual(['Row 1']);
    control(fixture, 'Clear 2').focus();
    expect(stops(fixture)).toEqual(['Clear 2']);
  });

  it('makes rows whose links have no target one tab stop the arrows move through', async () => {
    const fixture = await setup('ltr', false);
    const first = control(fixture, 'Row 1');
    expect(first.hasAttribute('href')).toBe(false);
    expect(first.getAttribute('tabindex')).toBe('0');

    // Focusable as the stop, and the arrows reach the other rows' links.
    first.focus();
    expect(document.activeElement).toBe(first);
    press('ArrowDown');
    expect(document.activeElement?.textContent?.trim()).toBe('Row 2');
    expect(control(fixture, 'Row 2').getAttribute('tabindex')).toBe('0');
    expect(first.getAttribute('tabindex')).toBe('-1');
  });

  it('moves between rows by the arrows, Home and End, stopping at the ends', async () => {
    const fixture = await setup();
    control(fixture, 'Row 1').focus();
    press('ArrowDown');
    expect(document.activeElement?.textContent?.trim()).toBe('Row 2');
    press('End');
    expect(document.activeElement?.textContent?.trim()).toBe('Row 3');
    press('ArrowDown');
    expect(document.activeElement?.textContent?.trim()).toBe('Row 3');
    press('Home');
    expect(document.activeElement?.textContent?.trim()).toBe('Row 1');
    press('ArrowUp');
    expect(document.activeElement?.textContent?.trim()).toBe('Row 1');
  });

  it("moves between a row's controls by Left and Right, mirrored right to left", async () => {
    const ltr = await setup();
    control(ltr, 'Row 2').focus();
    press('ArrowRight');
    expect(document.activeElement?.textContent?.trim()).toBe('Clear 2');
    press('ArrowLeft');
    expect(document.activeElement?.textContent?.trim()).toBe('Row 2');
    TestBed.resetTestingModule();

    const rtl = await setup('rtl');
    control(rtl, 'Row 2').focus();
    press('ArrowLeft');
    expect(document.activeElement?.textContent?.trim()).toBe('Clear 2');
  });

  it("hands a row's Delete to its owner, and keeps focus in the list as the row leaves", async () => {
    const fixture = await setup();
    control(fixture, 'Row 2').focus();
    press('Delete');
    expect(fixture.componentInstance.deletes).toEqual(['2']);

    fixture.componentInstance.ids.set([1, 3]);
    await fixture.whenStable();
    expect(document.activeElement?.textContent?.trim()).toBe('Row 3');

    // The last row leaving moves focus to the fallback.
    fixture.componentInstance.ids.set([]);
    await fixture.whenStable();
    expect(document.activeElement?.tagName).toBe('H2');
  });

  it('moves focus to the row in its place when rows inserted above the focused row before it left', async () => {
    const fixture = await setup();
    fixture.componentInstance.ids.set([1, 2, 3, 4]);
    await fixture.whenStable();
    control(fixture, 'Row 3').focus();

    // A row arrives at the top, then the focused row leaves: focus moves to the row now in its place.
    fixture.componentInstance.ids.set([5, 1, 2, 3, 4]);
    await fixture.whenStable();
    fixture.componentInstance.ids.set([5, 1, 2, 4]);
    await fixture.whenStable();
    expect(document.activeElement?.textContent?.trim()).toBe('Row 4');
  });

  it('keeps focus on a control whose row moves, and takes none back once the user left the list', async () => {
    const fixture = await setup();
    const clear = control(fixture, 'Clear 2');
    clear.focus();
    for (const ids of [[2, 1, 3], [1, 3, 2], [4, 2, 3, 1]]) {
      fixture.componentInstance.ids.set(ids);
      await fixture.whenStable();
      expect(document.activeElement).toBe(clear);
      expect(stops(fixture)).toEqual(['Clear 2']);
    }

    // The user leaves for the page itself; a row that moves later pulls focus nowhere.
    clear.blur();
    await fixture.whenStable();
    fixture.componentInstance.ids.set([1, 3, 2]);
    await fixture.whenStable();
    expect(document.activeElement).toBe(document.body);
  });

  it('keeps focus on a control whose row moves after the user left the list and came back to it', async () => {
    const fixture = await setup();
    const clear = control(fixture, 'Clear 2');
    clear.focus();
    clear.blur();
    await fixture.whenStable();
    clear.focus();

    fixture.componentInstance.ids.set([2, 1, 3]);
    await fixture.whenStable();
    expect(document.activeElement).toBe(clear);
  });

  /** Records the clicks the rows' controls take, by their text, following no link. */
  function recordClicks(fixture: ComponentFixture<Host>): string[] {
    const clicked: string[] = [];
    for (const text of ['Row 1', 'Clear 1', 'Row 2']) {
      control(fixture, text).addEventListener('click', (event) => {
        event.preventDefault();
        clicked.push(text);
      });
    }
    return clicked;
  }

  /** Sends a pointer's event to an element, a click as one that counts a press; returns whether its default stands. */
  function send(target: Element, type: 'pointerdown' | 'pointerup' | 'pointercancel' | 'click'): boolean {
    return target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, detail: type === 'click' ? 1 : 0 }));
  }

  it('drops a click whose press began outside the list, or before the list was there', async () => {
    const fixture = await setup();
    const clicked = recordClicks(fixture);
    const heading = (fixture.nativeElement as HTMLElement).querySelector('h2')!;
    const row = control(fixture, 'Row 2');

    // The finger went down beside the list, and a row lies under it as it lifts.
    send(heading, 'pointerdown');
    send(heading, 'pointerup');
    send(row, 'click');
    expect(clicked).toEqual([]);

    // It went down before the list was drawn, which heard only its release.
    send(row, 'pointerup');
    send(row, 'click');
    expect(clicked).toEqual([]);

    // A press outside that clicked outside is over: a later click with no press is the row's own.
    send(heading, 'pointerdown');
    send(heading, 'pointerup');
    expect(send(heading, 'click')).toBe(true);
    send(row, 'click');
    expect(clicked).toEqual(['Row 2']);
  });

  it('forgets a press that turned into a scroll, so a later click with no press is taken on any row', async () => {
    const fixture = await setup();
    const clicked = recordClicks(fixture);
    send(control(fixture, 'Row 1'), 'pointerdown');
    send(control(fixture, 'Row 1'), 'pointercancel');
    send(control(fixture, 'Row 2'), 'click');
    expect(clicked).toEqual(['Row 2']);
  });

  it('drops a click on another row than the one pressed, and takes every other', async () => {
    const fixture = await setup();
    const clicked = recordClicks(fixture);
    const pointer = (text: string, type: 'pointerdown' | 'click'): boolean => send(control(fixture, text), type);

    // The rows moved under the finger: its click, whose default is following the link, does nothing.
    pointer('Row 1', 'pointerdown');
    expect(pointer('Row 2', 'click')).toBe(false);
    expect(clicked).toEqual([]);

    // The same press on the row it lands on, on any of its controls, is taken.
    pointer('Row 1', 'pointerdown');
    pointer('Clear 1', 'click');
    // A click by a key or by code counts no press, whatever was pressed before.
    pointer('Row 1', 'pointerdown');
    control(fixture, 'Row 2').click();
    // Neither does a press outlive its click.
    pointer('Row 2', 'click');
    expect(clicked).toEqual(['Clear 1', 'Row 2', 'Row 2']);
  });
});
