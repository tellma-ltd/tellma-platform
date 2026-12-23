// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Component, computed, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { applyEach, form, required } from '@angular/forms/signals';

import type { TmCellEditor, TmRowId } from '@tellma/core-ui/contracts';
import { provideTellmaUi, TM_CELL_EDITOR_HOST } from '@tellma/core-ui';
import { tmIsApplePlatform } from '@tellma/core-ui/keys';
import { tmPushEscapeDismissal } from '@tellma/core-ui/overlay';
import { TmOption, TmSelect } from '@tellma/core-ui/select';
import { TmGridHarness } from '@tellma/core-ui-testing';

import { TmGrid } from './tm-grid';
import { TmGridColumn } from './tm-grid-column';
import { TmGridEditorDef } from './tm-grid-templates';

// Section: the fixture — a grant grid with a two-field Window column and a
// multi-line Filter column, both popup columns, and a plain User column.

interface GrantWindow {
  readonly startsAt: string | null;
  readonly endsAt: string | null;
}

interface Grant {
  readonly id: number;
  readonly user: string;
  readonly role: string;
  readonly window: GrantWindow;
  readonly filter: string | null;
}

const PERMANENT: GrantWindow = { startsAt: null, endsAt: null };

function makeGrants(): Grant[] {
  return [
    { id: 1, user: 'Ann', role: 'Clerk', window: PERMANENT, filter: 'A = 1' },
    { id: 2, user: 'Bob', role: 'Administrator', window: PERMANENT, filter: 'B = 2' },
    { id: 3, user: 'Cy', role: 'Clerk', window: PERMANENT, filter: null },
  ];
}

/** The window editors the panes created, the open pane's last, for a test to drive. */
const windowEditors: TestWindowEditor[] = [];

/**
 * A two-field sub-form editing one window value; its text channel stands
 * down. A window a test hands it in `held` reaches its value only at its
 * commit(), as a composite editor's pending choices do.
 */
@Component({
  selector: 'tm-test-window-editor',
  template: `
    <input
      class="starts"
      aria-label="Starts"
      [readOnly]="readonly()"
      [value]="value().startsAt ?? ''"
      (input)="write('startsAt', $event)"
    />
    <input
      class="ends"
      aria-label="Ends"
      [readOnly]="readonly()"
      [value]="value().endsAt ?? ''"
      (input)="write('endsAt', $event)"
    />
  `,
})
class TestWindowEditor implements TmCellEditor<GrantWindow> {
  readonly readonly = input(false);
  private readonly host = inject(ElementRef).nativeElement as HTMLElement;
  readonly value = signal<GrantWindow>(PERMANENT);
  readonly text = signal<string | null>(null);
  /** A window that reaches the value only when the grid commits the editor. */
  held: GrantWindow | null = null;
  /** How many times the grid committed the editor. */
  committed = 0;
  constructor() {
    inject(TM_CELL_EDITOR_HOST, { optional: true })?.register(this as TmCellEditor<unknown>);
    windowEditors.push(this);
  }
  commit(): void {
    this.committed++;
    if (this.held !== null) {
      this.value.set(this.held);
      this.held = null;
    }
  }
  cancel(): void {}
  focus(): void {
    this.host.querySelector<HTMLInputElement>('.starts')?.focus();
  }
  seed(text: string): void {
    this.value.update((window) => ({ ...window, startsAt: text }));
    this.host.querySelector<HTMLInputElement>('.starts')!.value = text;
  }
  protected write(field: keyof GrantWindow, event: Event): void {
    const text = (event.target as HTMLInputElement).value;
    this.value.update((window) => ({ ...window, [field]: text === '' ? null : text }));
  }
}

/** A multi-line editor: a textarea, plus a hint. */
@Component({
  selector: 'tm-test-filter-editor',
  template: `
    <textarea
      class="filter"
      aria-label="Filter"
      [readOnly]="readonly()"
      [value]="value() ?? ''"
      (input)="onInput($event)"
    ></textarea>
    <p class="hint">Leave empty for all records.</p>
    <button type="button" class="clear">Clear</button>
  `,
})
class TestFilterEditor implements TmCellEditor<string | null> {
  readonly readonly = input(false);
  private readonly host = inject(ElementRef).nativeElement as HTMLElement;
  readonly value = signal<string | null>(null);
  readonly text = computed(() => this.value() ?? '');
  constructor() {
    inject(TM_CELL_EDITOR_HOST, { optional: true })?.register(this as TmCellEditor<unknown>);
  }
  commit(): void {}
  cancel(): void {}
  focus(): void {
    this.host.querySelector<HTMLTextAreaElement>('.filter')?.focus();
  }
  seed(text: string): void {
    this.value.set(text);
    this.host.querySelector<HTMLTextAreaElement>('.filter')!.value = text;
  }
  protected onInput(event: Event): void {
    this.value.set((event.target as HTMLTextAreaElement).value);
  }
}

@Component({
  imports: [TmGrid, TmGridColumn, TmGridEditorDef, TestWindowEditor, TestFilterEditor],
  template: `
    <tm-grid
      gridId="popup-editor-spec"
      [field]="f"
      [rowId]="rowId"
      [readonly]="readonly()"
      [searchable]="searchable()"
      [(activeRowId)]="active"
      style="block-size: 300px"
    >
      @if (marked()) {
        <tm-grid-column header="Mark" [value]="mark" [readonly]="true" [width]="40" />
      }
      <tm-grid-column key="user" header="User" [width]="120" />
      <tm-grid-column
        key="window"
        header="Window"
        [width]="140"
        [format]="windowText"
        [editorPopup]="{ minWidth: 360 }"
      >
        <tm-test-window-editor *tmGridEditor="let readonly = readonly" [readonly]="readonly" />
      </tm-grid-column>
      <tm-grid-column
        key="filter"
        header="Filter"
        [width]="140"
        [readonly]="takesNoFilter"
        [editorPopup]="{}"
      >
        <tm-test-filter-editor *tmGridEditor="let readonly = readonly" [readonly]="readonly" />
      </tm-grid-column>
    </tm-grid>
    <input id="outside-input" />
  `,
})
class PopupHost {
  readonly model = signal<Grant[]>(makeGrants());
  readonly withRequiredFilter = signal(false);
  readonly f = form(this.model, (grants) => {
    applyEach(grants, (grant) => {
      required(grant.filter, { when: () => this.withRequiredFilter() });
    });
  });
  readonly readonly = signal(false);
  readonly searchable = signal(false);
  readonly active = signal<TmRowId | null>(null);
  /** Whether a marker column stands before the others. */
  readonly marked = signal(false);
  /** The marker column's value. */
  readonly mark = (): string => '!';
  readonly rowId = (grant: Grant): number => grant.id;
  readonly windowText = (window: GrantWindow | null): string =>
    window === null || (window.startsAt === null && window.endsAt === null)
      ? 'Permanent'
      : `${window.startsAt ?? 'Now'} to ${window.endsAt ?? 'Open'}`;
  readonly takesNoFilter = (grant: Grant): boolean => grant.role === 'Administrator';
}

// Section: helpers.

async function stable(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await fixture.whenStable();
}

function keydown(target: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

function cellAt(scroller: HTMLElement, row: number, col: number): HTMLElement | null {
  return scroller.querySelector<HTMLElement>(
    `[data-tm-cell][data-row="${row}"][data-col="${col}"]`,
  );
}

function pointerPress(target: Element): void {
  const init: PointerEventInit = {
    bubbles: true,
    cancelable: true,
    button: 0,
    pointerType: 'mouse',
  };
  target.dispatchEvent(new PointerEvent('pointerdown', init));
  target.dispatchEvent(new PointerEvent('pointerup', init));
}

function pane(scroller: HTMLElement): HTMLElement | null {
  return scroller.querySelector<HTMLElement>('[data-tm-popup]');
}

function typeInto(field: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

async function setup(): Promise<{
  fixture: ComponentFixture<PopupHost>;
  host: PopupHost;
  scroller: HTMLElement;
}> {
  TestBed.configureTestingModule({ providers: [provideTellmaUi()] });
  const fixture = TestBed.createComponent(PopupHost);
  await stable(fixture);
  const scroller = (fixture.nativeElement as HTMLElement).querySelector(
    '.tm-grid__scroller',
  ) as HTMLElement;
  return { fixture, host: fixture.componentInstance, scroller };
}

/**
 * Runs `act` with every render held back, then lets the held render run and
 * the fixture settle: the zoneless scheduler renders from a timeout raced
 * against an animation frame, and under fake timers neither fires until
 * released, so `act` stands for input a busy page dispatches before its next
 * scheduled render.
 */
async function holdRenders(fixture: ComponentFixture<unknown>, act: () => void): Promise<void> {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'Date'],
  });
  try {
    act();
    // Microtasks run, but no render: it waits on the faked timers.
    await Promise.resolve();
    vi.runOnlyPendingTimers();
  } finally {
    vi.useRealTimers();
  }
  await stable(fixture);
}

/** Activates a cell by pressing it, as a user would. */
async function activate(
  fixture: ComponentFixture<unknown>,
  scroller: HTMLElement,
  row: number,
  col: number,
): Promise<void> {
  pointerPress(cellAt(scroller, row, col)!);
  await stable(fixture);
}

// Section: the tests.

describe('tm-grid (popup editors)', () => {
  it('a typed seed opens the pane in edit mode, inside its gridcell, the arrows staying in the editor', async () => {
    const { fixture, scroller } = await setup();
    await activate(fixture, scroller, 0, 2);

    const opening = keydown(cellAt(scroller, 0, 2)!, 'C');
    expect(opening.defaultPrevented).toBe(true);
    const body = pane(scroller)!;
    expect(body).not.toBeNull();
    // Hosted by the gridcell: focus inside the pane is focus inside the grid.
    expect(cellAt(scroller, 0, 2)!.contains(body)).toBe(true);
    const textarea = body.querySelector('textarea')!;
    expect(textarea.value).toBe('C');
    expect(document.activeElement).toBe(textarea);

    // Always edit mode: arrows and F2 neither commit nor toggle.
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageDown', 'F2']) {
      expect(keydown(textarea, key).defaultPrevented, key).toBe(false);
      await stable(fixture);
      expect(pane(scroller), key).not.toBeNull();
    }
  });

  it('Tab moves among the pane controls natively and commits from the last one', async () => {
    const { fixture, host, scroller } = await setup();
    await activate(fixture, scroller, 0, 1);
    keydown(cellAt(scroller, 0, 1)!, 'F2');
    const body = pane(scroller)!;
    const starts = body.querySelector<HTMLInputElement>('.starts')!;
    const ends = body.querySelector<HTMLInputElement>('.ends')!;
    expect(document.activeElement).toBe(starts);
    typeInto(starts, '2026-01-01');

    // From the first control, Tab is the browser's: the pane stays open.
    expect(keydown(starts, 'Tab').defaultPrevented).toBe(false);
    await stable(fixture);
    expect(pane(scroller)).not.toBeNull();

    ends.focus();
    typeInto(ends, '2026-02-01');
    expect(keydown(ends, 'Tab').defaultPrevented).toBe(true);
    await stable(fixture);
    expect(pane(scroller)).toBeNull();
    expect(host.model()[0].window).toEqual({ startsAt: '2026-01-01', endsAt: '2026-02-01' });
    // Committed and moved to the next editable cell, with no editor opened there.
    expect(document.activeElement).toBe(cellAt(scroller, 0, 2));
  });

  it('Shift+Tab from the first control commits and moves back', async () => {
    const { fixture, host, scroller } = await setup();
    await activate(fixture, scroller, 0, 1);
    keydown(cellAt(scroller, 0, 1)!, 'F2');
    const starts = pane(scroller)!.querySelector<HTMLInputElement>('.starts')!;
    typeInto(starts, '2026-03-01');
    expect(keydown(starts, 'Tab', { shiftKey: true }).defaultPrevented).toBe(true);
    await stable(fixture);
    expect(host.model()[0].window.startsAt).toBe('2026-03-01');
    expect(document.activeElement).toBe(cellAt(scroller, 0, 0));
  });

  it('Enter inserts a line in a multi-line editor; Mod+Enter commits and keeps the cell', async () => {
    const { fixture, host, scroller } = await setup();
    await activate(fixture, scroller, 0, 2);
    keydown(cellAt(scroller, 0, 2)!, 'F2');
    const textarea = pane(scroller)!.querySelector('textarea')!;
    typeInto(textarea, 'A = 1\nAND B = 2');

    expect(keydown(textarea, 'Enter').defaultPrevented).toBe(false);
    await stable(fixture);
    expect(pane(scroller)).not.toBeNull();

    expect(keydown(textarea, 'Enter', { ctrlKey: true }).defaultPrevented).toBe(true);
    await stable(fixture);
    expect(pane(scroller)).toBeNull();
    expect(host.model()[0].filter).toBe('A = 1\nAND B = 2');
    expect(document.activeElement).toBe(cellAt(scroller, 0, 2));
  });

  it('Enter in a single-line control commits and moves down', async () => {
    const { fixture, host, scroller } = await setup();
    await activate(fixture, scroller, 0, 1);
    keydown(cellAt(scroller, 0, 1)!, 'F2');
    const ends = pane(scroller)!.querySelector<HTMLInputElement>('.ends')!;
    ends.focus();
    typeInto(ends, '2026-04-01');
    expect(keydown(ends, 'Enter').defaultPrevented).toBe(true);
    await stable(fixture);
    expect(host.model()[0].window.endsAt).toBe('2026-04-01');
    expect(document.activeElement).toBe(cellAt(scroller, 1, 1));
  });

  it('Enter on a button inside the pane belongs to the button: the pane stays open', async () => {
    const { fixture, scroller } = await setup();
    await activate(fixture, scroller, 0, 2);
    keydown(cellAt(scroller, 0, 2)!, 'F2');
    const button = pane(scroller)!.querySelector<HTMLButtonElement>('.clear')!;
    button.focus();
    expect(keydown(button, 'Enter').defaultPrevented).toBe(false);
    await stable(fixture);
    expect(pane(scroller)).not.toBeNull();
  });

  it('a press on the pane outside its controls keeps the editor focused', async () => {
    const { fixture, scroller } = await setup();
    await activate(fixture, scroller, 0, 2);
    keydown(cellAt(scroller, 0, 2)!, 'F2');
    await stable(fixture);
    const body = pane(scroller)!;
    const press = (target: Element): MouseEvent => {
      const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
      target.dispatchEvent(event);
      return event;
    };
    // The hint and the pane's own padding: the browser would focus the gridcell.
    expect(press(body.querySelector('.hint')!).defaultPrevented).toBe(true);
    expect(press(body).defaultPrevented).toBe(true);
    // A control, and a button, take the press (and the focus) as usual.
    expect(press(body.querySelector('textarea')!).defaultPrevented).toBe(false);
    expect(press(body.querySelector('.clear')!).defaultPrevented).toBe(false);
  });

  it('Escape works in stages: the editor layer first, then the pane cancels', async () => {
    const { fixture, host, scroller } = await setup();
    await activate(fixture, scroller, 0, 2);
    keydown(cellAt(scroller, 0, 2)!, 'F2');
    const textarea = pane(scroller)!.querySelector('textarea')!;
    typeInto(textarea, 'changed');

    // An editor's own layer sits on the shared Escape stack.
    let layerClosed = false;
    const release = tmPushEscapeDismissal(() => {
      layerClosed = true;
      release();
    });
    keydown(textarea, 'Escape');
    await stable(fixture);
    expect(layerClosed).toBe(true);
    expect(pane(scroller)).not.toBeNull();

    keydown(textarea, 'Escape');
    await stable(fixture);
    expect(pane(scroller)).toBeNull();
    expect(host.model()[0].filter).toBe('A = 1');
    expect(document.activeElement).toBe(cellAt(scroller, 0, 2));
  });

  it('an open pane stays on its own cell, with its text, while a column before it comes and goes', async () => {
    const { fixture, host, scroller } = await setup();
    await activate(fixture, scroller, 0, 2);
    keydown(cellAt(scroller, 0, 2)!, 'F2');
    await stable(fixture);
    const textarea = pane(scroller)!.querySelector('textarea')!;
    typeInto(textarea, 'C = 3');
    host.marked.set(true);
    await stable(fixture);
    expect(document.activeElement).toBe(textarea);
    expect(textarea.closest('[data-tm-cell]')).toBe(cellAt(scroller, 0, 3));
    keydown(textarea, 'Enter', tmIsApplePlatform() ? { metaKey: true } : { ctrlKey: true });
    await stable(fixture);
    expect(host.model()[0]).toMatchObject({ user: 'Ann', window: PERMANENT, filter: 'C = 3' });
    expect(document.activeElement).toBe(cellAt(scroller, 0, 3));
  });

  it('a commit is one undo step', async () => {
    const { fixture, host, scroller } = await setup();
    await activate(fixture, scroller, 0, 1);
    keydown(cellAt(scroller, 0, 1)!, 'F2');
    const body = pane(scroller)!;
    typeInto(body.querySelector<HTMLInputElement>('.starts')!, '2026-05-01');
    typeInto(body.querySelector<HTMLInputElement>('.ends')!, '2026-06-01');
    keydown(body.querySelector('.starts')!, 'Enter', { ctrlKey: true });
    await stable(fixture);
    expect(host.model()[0].window).toEqual({ startsAt: '2026-05-01', endsAt: '2026-06-01' });

    keydown(cellAt(scroller, 0, 1)!, 'z', { ctrlKey: true });
    await stable(fixture);
    expect(host.model()[0].window).toEqual(PERMANENT);
  });

  it("runs a template editor's commit() before reading its value, and never on a cancel", async () => {
    const { fixture, host, scroller } = await setup();
    await activate(fixture, scroller, 0, 1);

    // Escape cancels: the editor is never committed, and nothing is written.
    keydown(cellAt(scroller, 0, 1)!, 'F2');
    const cancelled = windowEditors.at(-1)!;
    cancelled.held = { startsAt: '2026-05-01', endsAt: null };
    keydown(pane(scroller)!.querySelector('.starts')!, 'Escape');
    await stable(fixture);
    expect(pane(scroller)).toBeNull();
    expect(cancelled.committed).toBe(0);
    expect(host.model()[0].window).toEqual(PERMANENT);

    // Mod+Enter commits: the editor flushes what it holds, and the cell takes it.
    keydown(cellAt(scroller, 0, 1)!, 'F2');
    const committed = windowEditors.at(-1)!;
    expect(committed).not.toBe(cancelled);
    committed.held = { startsAt: '2026-05-01', endsAt: null };
    keydown(pane(scroller)!.querySelector('.starts')!, 'Enter', { ctrlKey: true });
    await stable(fixture);
    expect(committed.committed).toBe(1);
    expect(host.model()[0].window).toEqual({ startsAt: '2026-05-01', endsAt: null });
  });

  it('a press on another cell commits the open pane', async () => {
    const { fixture, host, scroller } = await setup();
    await activate(fixture, scroller, 0, 2);
    keydown(cellAt(scroller, 0, 2)!, 'F2');
    typeInto(pane(scroller)!.querySelector('textarea')!, 'pressed');
    pointerPress(cellAt(scroller, 2, 0)!);
    await stable(fixture);
    expect(pane(scroller)).toBeNull();
    expect(host.model()[0].filter).toBe('pressed');
  });

  it('labels a pane with more than one control by its header, as a group', async () => {
    const { fixture, scroller } = await setup();
    const harness = await TestbedHarnessEnvironment.harnessForFixture(fixture, TmGridHarness);

    await activate(fixture, scroller, 0, 1);
    keydown(cellAt(scroller, 0, 1)!, 'F2');
    await stable(fixture);
    const windowPane = (await harness.getEditorPopup())!;
    expect(await windowPane.isGroup()).toBe(true);
    expect(await windowPane.getLabel()).toBe('Window');
    expect(await windowPane.isReadonly()).toBe(false);
    keydown(pane(scroller)!.querySelector('.starts')!, 'Escape');
    await stable(fixture);

    await activate(fixture, scroller, 0, 2);
    keydown(cellAt(scroller, 0, 2)!, 'F2');
    await stable(fixture);
    const filterPane = (await harness.getEditorPopup())!;
    expect(await filterPane.isGroup()).toBe(false);
    expect(await filterPane.getLabel()).toBeNull();
  });

  it('sizes the pane to at least the column least width and caps its height', async () => {
    // The placement over the cell in both directions, and the rows keeping
    // their boxes, are asserted end to end on the real layout.
    const { fixture, scroller } = await setup();
    await activate(fixture, scroller, 0, 1);
    keydown(cellAt(scroller, 0, 1)!, 'F2');
    await stable(fixture);
    const body = pane(scroller)!;
    expect(body.getBoundingClientRect().width).toBeGreaterThanOrEqual(360);
    expect(body.style.maxBlockSize).toContain('360px');
  });

  it('keeps the cell error popover closed while the pane is open', async () => {
    // The unit runner loads no token sheet, so the bubble's own in-view
    // measurement cannot be relied on for a cell past the first column; the
    // cell's error state and the bubble's absence while the pane is open are.
    const { fixture, host, scroller } = await setup();
    host.withRequiredFilter.set(true);
    await stable(fixture);
    scroller.focus();
    keydown(scroller, 'ArrowDown');
    keydown(scroller, 'ArrowRight');
    keydown(scroller, 'ArrowRight');
    await stable(fixture);
    // Clearing the required filter leaves it invalid and dirty.
    keydown(cellAt(scroller, 0, 2)!, 'Delete');
    await stable(fixture);
    expect(host.model()[0].filter).toBeNull();
    expect(cellAt(scroller, 0, 2)!.classList.contains('tm-grid__cell--error')).toBe(true);

    keydown(cellAt(scroller, 0, 2)!, 'F2');
    await stable(fixture);
    expect(pane(scroller)).not.toBeNull();
    expect(document.querySelector('.tm-grid__error-msg')).toBeNull();
    expect(cellAt(scroller, 0, 2)!.getAttribute('aria-describedby')).toBeNull();

    keydown(pane(scroller)!.querySelector('textarea')!, 'Escape');
    await stable(fixture);
    expect(pane(scroller)).toBeNull();
    expect(cellAt(scroller, 0, 2)!.classList.contains('tm-grid__cell--error')).toBe(true);
  });

  it('a column without editorPopup keeps the in-cell editor', async () => {
    const { fixture, scroller } = await setup();
    await activate(fixture, scroller, 0, 0);
    keydown(cellAt(scroller, 0, 0)!, 'F2');
    expect(pane(scroller)).toBeNull();
    expect(cellAt(scroller, 0, 0)!.querySelector('.tm-grid__editor input')).not.toBeNull();
  });

  it('keeps an arrow in an open pane while a write to activeRowId waits for the render', async () => {
    const { fixture, host, scroller } = await setup();
    await activate(fixture, scroller, 0, 2);
    keydown(cellAt(scroller, 0, 2)!, 'C');
    await stable(fixture);
    const textarea = pane(scroller)!.querySelector('textarea')!;
    await holdRenders(fixture, () => {
      // The page moves the active row while the editor is open: the arrow
      // stays the editor's, and nothing renders the write ahead of it.
      host.active.set(3);
      expect(keydown(textarea, 'ArrowDown').defaultPrevented).toBe(false);
      expect(pane(scroller)).not.toBeNull();
      expect(textarea.value).toBe('C');
    });
  });

  describe('the find shortcut', () => {
    const mod: KeyboardEventInit = tmIsApplePlatform() ? { metaKey: true } : { ctrlKey: true };

    it('Mod+F in an editing pane commits it and opens the grid find, not the browser find', async () => {
      const { fixture, host, scroller } = await setup();
      host.searchable.set(true);
      await stable(fixture);
      await activate(fixture, scroller, 0, 2);
      keydown(cellAt(scroller, 0, 2)!, 'F2');
      const textarea = pane(scroller)!.querySelector('textarea')!;
      typeInto(textarea, 'C = 3');

      expect(keydown(textarea, 'f', mod).defaultPrevented).toBe(true);
      await stable(fixture);
      expect(pane(scroller)).toBeNull();
      expect(host.model()[0].filter).toBe('C = 3');
      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelector('[data-tm-find-input]')).not.toBeNull();
    });

    it('Mod+F in a read-only view closes it, commits nothing and opens the grid find', async () => {
      const { fixture, host, scroller } = await setup();
      const before = host.model();
      host.searchable.set(true);
      await stable(fixture);
      await activate(fixture, scroller, 1, 2);
      keydown(cellAt(scroller, 1, 2)!, 'F2');
      await stable(fixture);
      const textarea = pane(scroller)!.querySelector('textarea')!;
      expect(textarea.readOnly).toBe(true);

      expect(keydown(textarea, 'f', mod).defaultPrevented).toBe(true);
      await stable(fixture);
      expect(pane(scroller)).toBeNull();
      expect(host.model()).toBe(before);
      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelector('[data-tm-find-input]')).not.toBeNull();
    });

    it('Mod+F in a pane of a grid that is not searchable stays with the browser', async () => {
      const { fixture, scroller } = await setup();
      await activate(fixture, scroller, 0, 2);
      keydown(cellAt(scroller, 0, 2)!, 'F2');
      const textarea = pane(scroller)!.querySelector('textarea')!;

      expect(keydown(textarea, 'f', mod).defaultPrevented).toBe(false);
      await stable(fixture);
      expect(pane(scroller)).not.toBeNull();
      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelector('[data-tm-find-input]')).toBeNull();
    });
  });

  describe('read-only open', () => {
    it('F2 on a readonly row opens the pane read-only; Escape closes it and nothing commits', async () => {
      const { fixture, host, scroller } = await setup();
      const harness = await TestbedHarnessEnvironment.harnessForFixture(fixture, TmGridHarness);
      await activate(fixture, scroller, 1, 2);

      expect(keydown(cellAt(scroller, 1, 2)!, 'F2').defaultPrevented).toBe(true);
      await stable(fixture);
      const popup = (await harness.getEditorPopup())!;
      expect(await popup.isReadonly()).toBe(true);
      const textarea = pane(scroller)!.querySelector('textarea')!;
      expect(textarea.readOnly).toBe(true);
      expect(document.activeElement).toBe(textarea);

      expect(keydown(textarea, 'Escape').defaultPrevented).toBe(true);
      await stable(fixture);
      expect(pane(scroller)).toBeNull();
      expect(host.model()[1].filter).toBe('B = 2');
      expect(document.activeElement).toBe(cellAt(scroller, 1, 2));
    });

    it('stays open on its own cell while a column before it comes and goes', async () => {
      const { fixture, host, scroller } = await setup();
      await activate(fixture, scroller, 1, 2);
      keydown(cellAt(scroller, 1, 2)!, 'F2');
      await stable(fixture);
      const textarea = pane(scroller)!.querySelector('textarea')!;
      for (const marked of [true, false]) {
        host.marked.set(marked);
        await stable(fixture);
        expect(document.activeElement).toBe(textarea);
        expect(textarea.closest('[data-tm-cell]')).toBe(cellAt(scroller, 1, marked ? 3 : 2));
      }
      keydown(textarea, 'Escape');
      await stable(fixture);
      expect(pane(scroller)).toBeNull();
      expect(document.activeElement).toBe(cellAt(scroller, 1, 2));
    });

    it('typing on a readonly popup cell opens nothing', async () => {
      const { fixture, scroller } = await setup();
      await activate(fixture, scroller, 1, 2);
      keydown(cellAt(scroller, 1, 2)!, 'C');
      await stable(fixture);
      expect(pane(scroller)).toBeNull();
    });

    it('in a readonly grid, F2 opens the view and Tab out of it closes it, leaving the key to the browser', async () => {
      const { fixture, host, scroller } = await setup();
      host.readonly.set(true);
      await stable(fixture);
      await activate(fixture, scroller, 0, 1);

      keydown(cellAt(scroller, 0, 1)!, 'F2');
      await stable(fixture);
      const body = pane(scroller)!;
      expect(body.hasAttribute('data-tm-readonly')).toBe(true);
      const ends = body.querySelector<HTMLInputElement>('.ends')!;
      ends.focus();
      // A readonly grid is one tab stop: the browser's Tab moves on from the cell.
      expect(keydown(ends, 'Tab').defaultPrevented).toBe(false);
      await stable(fixture);
      expect(pane(scroller)).toBeNull();
      expect(document.activeElement).toBe(cellAt(scroller, 0, 1));
    });

    it('Enter closes the view and keeps its readonly meaning: the active cell moves down', async () => {
      const { fixture, host, scroller } = await setup();
      host.readonly.set(true);
      await stable(fixture);
      await activate(fixture, scroller, 0, 1);
      keydown(cellAt(scroller, 0, 1)!, 'F2');
      await stable(fixture);
      keydown(pane(scroller)!.querySelector('.starts')!, 'Enter');
      await stable(fixture);
      expect(pane(scroller)).toBeNull();
      expect(document.activeElement).toBe(cellAt(scroller, 1, 1));
    });

    it('leaves an arrow in the view to the view while a write to activeRowId waits for the render', async () => {
      const { fixture, host, scroller } = await setup();
      host.readonly.set(true);
      await stable(fixture);
      await activate(fixture, scroller, 0, 1);
      keydown(cellAt(scroller, 0, 1)!, 'F2');
      await stable(fixture);
      const starts = pane(scroller)!.querySelector<HTMLInputElement>('.starts')!;
      await holdRenders(fixture, () => {
        // A render ahead of the arrow would move the active cell to the
        // written row and close the view under the key.
        host.active.set(3);
        keydown(starts, 'ArrowDown');
        expect(pane(scroller)).not.toBeNull();
      });
      // The render that follows moves the active cell, and the view, which
      // belongs to its cell, closes.
      expect(host.active()).toBe(3);
      expect(pane(scroller)).toBeNull();
    });

    it('a press elsewhere, or focus leaving the grid, closes the view', async () => {
      const { fixture, host, scroller } = await setup();
      const before = host.model();
      host.readonly.set(true);
      await stable(fixture);
      await activate(fixture, scroller, 0, 2);
      keydown(cellAt(scroller, 0, 2)!, 'F2');
      await stable(fixture);
      pointerPress(cellAt(scroller, 2, 0)!);
      await stable(fixture);
      expect(pane(scroller)).toBeNull();

      keydown(cellAt(scroller, 2, 0)!, 'ArrowRight');
      keydown(cellAt(scroller, 2, 1)!, 'F2');
      await stable(fixture);
      expect(pane(scroller)).not.toBeNull();
      (fixture.nativeElement as HTMLElement)
        .querySelector<HTMLInputElement>('#outside-input')!
        .focus();
      await stable(fixture);
      expect(pane(scroller)).toBeNull();
      // Nothing wrote: the model is the very array it started as.
      expect(host.model()).toBe(before);
    });
  });
});

// Section: a grid that itself sits in an overlay pane, as a grid in a modal
// does. Its own pane is the page to it, while a popup editor's pane inside
// it is still an overlay above the grid.

describe('tm-grid (popup editors) in an overlay pane of its own', () => {
  /**
   * Moves the fixture into a `.cdk-overlay-pane`, where a modal's content sits.
   *
   * @param fixture - The fixture.
   */
  function inPane(fixture: ComponentFixture<unknown>): void {
    const modal = document.body.appendChild(document.createElement('div'));
    modal.className = 'cdk-overlay-pane';
    onTestFinished(() => modal.remove());
    modal.appendChild(fixture.nativeElement as HTMLElement);
  }

  it('keeps a popup editor an overlay: a press in it is no click-away, and its keys are the editor’s', async () => {
    const { fixture, host, scroller } = await setup();
    inPane(fixture);
    await activate(fixture, scroller, 0, 2);
    keydown(cellAt(scroller, 0, 2)!, 'F2');
    await stable(fixture);
    const body = pane(scroller)!;
    const textarea = body.querySelector('textarea')!;
    typeInto(textarea, 'kept');

    // A press inside the editor's pane leaves it open.
    pointerPress(body.querySelector('.hint')!);
    await stable(fixture);
    expect(pane(scroller)).not.toBeNull();

    // Enter inserts a line, and Mod+Enter commits: the keys reach the popup editor, not the grid's navigation.
    expect(keydown(textarea, 'Enter').defaultPrevented).toBe(false);
    await stable(fixture);
    expect(pane(scroller)).not.toBeNull();
    expect(keydown(textarea, 'Enter', { ctrlKey: true }).defaultPrevented).toBe(true);
    await stable(fixture);
    expect(pane(scroller)).toBeNull();
    expect(host.model()[0].filter).toBe('kept');
  });

  it('commits an open editor when the focus moves to a control beside the grid in the same pane', async () => {
    const { fixture, host, scroller } = await setup();
    inPane(fixture);
    await activate(fixture, scroller, 0, 2);
    keydown(cellAt(scroller, 0, 2)!, 'F2');
    await stable(fixture);
    typeInto(pane(scroller)!.querySelector('textarea')!, 'left');

    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLInputElement>('#outside-input')!
      .focus();
    await stable(fixture);
    expect(pane(scroller)).toBeNull();
    expect(host.model()[0].filter).toBe('left');
  });
});

// Section: a popup column whose pane hosts a built-in editor with a dropdown
// panel: the select, whose trigger leaves Alt+ArrowDown to the grid.

interface Packing {
  readonly id: number;
  readonly unit: string | null;
}

@Component({
  imports: [TmGrid, TmGridColumn],
  template: `
    <tm-grid
      gridId="popup-dropdown-spec"
      [field]="f"
      [rowId]="rowId"
      [readonly]="readonly()"
      style="block-size: 300px"
    >
      <tm-grid-column
        key="unit"
        type="enum"
        header="Unit"
        [options]="units"
        [width]="140"
        [editorPopup]="{}"
      />
    </tm-grid>
  `,
})
class DropdownPopupHost {
  readonly model = signal<Packing[]>([{ id: 1, unit: 'kg' }]);
  readonly f = form(this.model, () => {});
  readonly readonly = signal(false);
  readonly units = ['kg', 'pcs', 'ltr'];
  readonly rowId = (row: Packing): number => row.id;
}

describe('tm-grid (a popup pane with a dropdown editor)', () => {
  async function setupDropdown(): Promise<{
    fixture: ComponentFixture<DropdownPopupHost>;
    host: DropdownPopupHost;
    scroller: HTMLElement;
  }> {
    TestBed.configureTestingModule({ providers: [provideTellmaUi()] });
    const fixture = TestBed.createComponent(DropdownPopupHost);
    await stable(fixture);
    const scroller = (fixture.nativeElement as HTMLElement).querySelector(
      '.tm-grid__scroller',
    ) as HTMLElement;
    return { fixture, host: fixture.componentInstance, scroller };
  }

  it('Alt+ArrowDown in an editing pane opens the editor dropdown and consumes the key', async () => {
    const { fixture, scroller } = await setupDropdown();
    await activate(fixture, scroller, 0, 0);
    keydown(cellAt(scroller, 0, 0)!, 'F2');
    await stable(fixture);
    const body = pane(scroller)!;
    const focused = document.activeElement!;
    expect(body.contains(focused)).toBe(true);
    // The pane opens with the select's panel open; its first Escape closes
    // only the panel, leaving the pane in edit mode with the panel closed.
    keydown(focused, 'Escape');
    await stable(fixture);
    expect(pane(scroller)).not.toBeNull();
    expect(focused.getAttribute('aria-expanded')).toBe('false');

    expect(keydown(focused, 'ArrowDown', { altKey: true }).defaultPrevented).toBe(true);
    await stable(fixture);
    expect(focused.getAttribute('aria-expanded')).toBe('true');
    expect(pane(scroller)).not.toBeNull();
  });

  it('Alt+ArrowDown in a read-only view opens nothing and leaves the key alone', async () => {
    const { fixture, host, scroller } = await setupDropdown();
    host.readonly.set(true);
    await stable(fixture);
    await activate(fixture, scroller, 0, 0);
    keydown(cellAt(scroller, 0, 0)!, 'F2');
    await stable(fixture);
    const body = pane(scroller)!;
    expect(body.hasAttribute('data-tm-readonly')).toBe(true);
    const focused = document.activeElement!;
    expect(body.contains(focused)).toBe(true);

    expect(focused.getAttribute('aria-expanded')).toBe('false');

    expect(keydown(focused, 'ArrowDown', { altKey: true }).defaultPrevented).toBe(false);
    await stable(fixture);
    expect(focused.getAttribute('aria-expanded')).toBe('false');
    expect(pane(scroller)).not.toBeNull();
    expect(host.model()[0].unit).toBe('kg');
  });
});

// Section: a template editor with a panel of choices — a composite around a
// tm-select that exposes its panel through the editor contract and commits
// on a pick through the template context.

/** The host the choice editor gives its select: it keeps none of them. */
const KEEP_NONE = { register: (): void => undefined };

/** A composite cell editor around a select: the grid sees the panel through the contract. */
@Component({
  selector: 'tm-test-choice-editor',
  imports: [TmSelect, TmOption],
  providers: [{ provide: TM_CELL_EDITOR_HOST, useValue: KEEP_NONE }],
  template: `
    <tm-select
      aria-label="Unit"
      [readonly]="readonly()"
      [value]="value() ?? undefined"
      (valueChange)="value.set($event ?? null)"
      (selectionChange)="done()()"
      (opened)="open.set(true)"
      (closed)="open.set(false)"
    >
      @for (unit of units; track unit) {
        <tm-option [value]="unit" [label]="unit">{{ unit }}</tm-option>
      }
    </tm-select>
  `,
})
class TestChoiceEditor implements TmCellEditor<string | null> {
  readonly readonly = input(false);
  readonly done = input<() => void>(() => undefined);
  readonly units = ['kg', 'pcs', 'ltr'];
  readonly value = signal<string | null>(null);
  readonly text = signal<string | null>(null).asReadonly();
  readonly open = signal(false);
  private readonly select = viewChild.required<TmSelect<string>>(TmSelect);
  constructor() {
    inject(TM_CELL_EDITOR_HOST, { skipSelf: true, optional: true })?.register(this as TmCellEditor<unknown>);
  }
  commit(): void {}
  cancel(): void {}
  focus(): void {
    this.select().focus();
  }
  isDropdownOpen(): boolean {
    return this.open();
  }
  openDropdown(): void {
    this.select().open();
  }
  seed(text: string): void {
    this.select().seed(text);
  }
}

@Component({
  imports: [TmGrid, TmGridColumn, TmGridEditorDef, TestChoiceEditor, TestFilterEditor],
  template: `
    <tm-grid gridId="template-dropdown-spec" [field]="f" [rowId]="rowId" [newRow]="makeRow" style="block-size: 300px">
      <tm-grid-column key="unit" header="Unit" [width]="140">
        <tm-test-choice-editor *tmGridEditor="let readonly = readonly; commit as commit" [readonly]="readonly" [done]="commit" />
      </tm-grid-column>
      <tm-grid-column key="note" header="Note" [width]="140" [readonly]="locked" [editorPopup]="{}">
        <ng-container *tmGridEditor="let readonly = readonly; commit as commit">
          <tm-test-filter-editor [readonly]="readonly" />
          <button type="button" data-done (click)="commit()">Done</button>
        </ng-container>
      </tm-grid-column>
    </tm-grid>
  `,
})
class TemplateDropdownHost {
  readonly model = signal<{ readonly id: number; readonly unit: string | null; readonly note: string | null }[]>([
    { id: 1, unit: 'kg', note: 'A' },
    { id: 2, unit: 'pcs', note: 'B' },
  ]);
  readonly f = form(this.model, () => {});
  readonly rowId = (row: { readonly id: number }): number => row.id;
  readonly locked = (row: { readonly id: number }): boolean => row.id === 2;
  readonly makeRow = (): { readonly id: number; readonly unit: string | null; readonly note: string | null } => ({ id: 100, unit: null, note: null });
  readonly grid = viewChild.required(TmGrid);
}

describe('tm-grid (a template editor with a dropdown)', () => {
  async function setupTemplate(): Promise<{
    fixture: ComponentFixture<TemplateDropdownHost>;
    host: TemplateDropdownHost;
    scroller: HTMLElement;
  }> {
    TestBed.configureTestingModule({ providers: [provideTellmaUi()] });
    const fixture = TestBed.createComponent(TemplateDropdownHost);
    await stable(fixture);
    const scroller = (fixture.nativeElement as HTMLElement).querySelector('.tm-grid__scroller') as HTMLElement;
    return { fixture, host: fixture.componentInstance, scroller };
  }

  /** The options of the open select panel. */
  function options(): HTMLElement[] {
    return [...document.querySelectorAll<HTMLElement>('.tm-select__listbox [role="option"]')];
  }

  it('opens with its choices showing, and a pick commits and closes the cell', async () => {
    const { fixture, host, scroller } = await setupTemplate();
    await activate(fixture, scroller, 0, 0);
    keydown(cellAt(scroller, 0, 0)!, 'Enter');
    await stable(fixture);
    expect(options().map((option) => option.textContent?.trim())).toEqual(['kg', 'pcs', 'ltr']);

    options()[2]!.click();
    await stable(fixture);
    expect(host.model()[0].unit).toBe('ltr');
    expect(cellAt(scroller, 0, 0)!.querySelector('tm-test-choice-editor')).toBeNull();
    expect(document.activeElement).toBe(cellAt(scroller, 0, 0));
  });

  it('opened on the NEW-ROW placeholder and left without a pick, materializes nothing', async () => {
    // The editor's text is null, so its commit takes the value channel — on
    // the placeholder an untouched session must cancel, not insert a row.
    const { fixture, host, scroller } = await setupTemplate();
    await activate(fixture, scroller, 2, 0); // the placeholder row
    keydown(cellAt(scroller, 2, 0)!, 'Enter');
    await stable(fixture);
    expect(options()).toHaveLength(3);

    pointerPress(cellAt(scroller, 0, 1)!);
    await stable(fixture);
    expect(cellAt(scroller, 2, 0)!.querySelector('tm-test-choice-editor')).toBeNull();
    expect(host.model()).toHaveLength(2);
  });

  it('leaves Escape to the open panel, then cancels; Alt+ArrowDown reopens the panel', async () => {
    const { fixture, host, scroller } = await setupTemplate();
    await activate(fixture, scroller, 0, 0);
    keydown(cellAt(scroller, 0, 0)!, 'F2');
    await stable(fixture);
    const trigger = document.activeElement!;
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    keydown(trigger, 'Escape');
    await stable(fixture);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(cellAt(scroller, 0, 0)!.querySelector('tm-test-choice-editor')).not.toBeNull();

    expect(keydown(trigger, 'ArrowDown', { altKey: true }).defaultPrevented).toBe(true);
    await stable(fixture);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    keydown(trigger, 'Escape');
    await stable(fixture);
    keydown(trigger, 'Escape');
    await stable(fixture);
    expect(cellAt(scroller, 0, 0)!.querySelector('tm-test-choice-editor')).toBeNull();
    expect(host.model()[0].unit).toBe('kg');
  });

  it("seeds a type-to-edit open with the cell's value first", async () => {
    const { fixture, scroller } = await setupTemplate();
    await activate(fixture, scroller, 1, 0);
    keydown(cellAt(scroller, 1, 0)!, 'l');
    await stable(fixture);
    const trigger = document.activeElement!;
    expect(trigger.textContent?.trim()).toBe('pcs');
  });

  it("editActiveCell opens the active cell's editor as F2 does, and a locked popup cell's pane read-only", async () => {
    const { fixture, host, scroller } = await setupTemplate();
    await activate(fixture, scroller, 0, 1);
    expect(host.grid().editActiveCell()).toBe(true);
    await stable(fixture);
    expect(pane(scroller)!.hasAttribute('data-tm-readonly')).toBe(false);
    const textarea = pane(scroller)!.querySelector('textarea')!;
    expect(document.activeElement).toBe(textarea);
    textarea.value = 'A2';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await stable(fixture);

    // Another cell's open commits the editor still open on the first.
    host.grid().scrollToRow(2, { column: 'note' });
    expect(host.grid().editActiveCell()).toBe(true);
    await stable(fixture);
    expect(pane(scroller)!.hasAttribute('data-tm-readonly')).toBe(true);
    expect(host.model()[0].note).toBe('A2');
  });

  it("closes a read-only view on the template's commit, which writes nothing, with focus back on the cell", async () => {
    const { fixture, host, scroller } = await setupTemplate();
    await activate(fixture, scroller, 1, 1);
    keydown(cellAt(scroller, 1, 1)!, 'F2');
    await stable(fixture);
    expect(pane(scroller)!.hasAttribute('data-tm-readonly')).toBe(true);
    const before = host.model();
    const done = pane(scroller)!.querySelector<HTMLButtonElement>('[data-done]')!;
    done.focus();
    done.click();
    await stable(fixture);
    expect(pane(scroller)).toBeNull();
    expect(host.model()).toBe(before);
    expect(document.activeElement).toBe(cellAt(scroller, 1, 1));
  });
});
