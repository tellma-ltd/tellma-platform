// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Component, inject, signal, type Type } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { form, FormField, required } from '@angular/forms/signals';
import { TranslocoService } from '@jsverse/transloco';
import { page } from 'vitest/browser';

import { provideTellmaUi, TM_CELL_EDITOR_HOST } from '@tellma/core-ui';
import type { TmCellEditor, TmCellEditorHost } from '@tellma/core-ui/contracts';
import { TmFormField } from '@tellma/core-ui/form-field';
import { TM_MODAL_DATA, TmModalRef } from '@tellma/core-ui/modal';
import { TmEntityPickerHarness } from '@tellma/core-ui-testing';

import { TmEntityPicker } from './tm-entity-picker';
import type {
  TmEntityMultiPick,
  TmEntityPick,
  TmEntityPicked,
  TmEntityPickerPageData,
  TmEntitySearchFn,
  TmEntitySearchResult,
} from './tm-entity-picker-types';

/** The test directory: a deliberate duplicate label makes 'Adam Brown' ambiguous. */
interface Agent {
  readonly id: number;
  readonly name: string;
}
const DIRECTORY: readonly Agent[] = [
  { id: 1, name: 'Adam Brown' },
  { id: 2, name: 'Adam Brown' },
  { id: 3, name: 'Alice Green' },
  { id: 4, name: 'Alan Grey' },
  { id: 5, name: 'Bob Stone' },
  { id: 6, name: 'Carol White' },
];

/** Case-insensitive substring filter over the directory. */
function filterAgents(query: string): readonly Agent[] {
  const q = query.trim().toLowerCase();
  return q === '' ? DIRECTORY : DIRECTORY.filter((a) => a.name.toLowerCase().includes(q));
}

/** A manually-resolved promise. */
interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason?: unknown) => void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** A recorded search call. */
interface SearchCall {
  readonly query: string;
  readonly signal: AbortSignal;
}

/** A synchronous directory search that records its calls. */
function syncSearch(): { fn: TmEntitySearchFn<Agent>; calls: SearchCall[] } {
  const calls: SearchCall[] = [];
  return {
    calls,
    fn: (query, signal) => {
      calls.push({ query, signal });
      return filterAgents(query);
    },
  };
}

/** An async search whose responses are resolved manually per call. */
function manualSearch(): {
  fn: TmEntitySearchFn<Agent>;
  calls: SearchCall[];
  responders: Deferred<TmEntitySearchResult<Agent>>[];
  /** Resolves call `index` (default: last) with the directory filter of its query. */
  answer: (index?: number) => void;
} {
  const calls: SearchCall[] = [];
  const responders: Deferred<TmEntitySearchResult<Agent>>[] = [];
  return {
    calls,
    responders,
    answer(index?: number) {
      const i = index ?? calls.length - 1;
      responders[i].resolve(filterAgents(calls[i].query));
    },
    fn: (query, signal) => {
      calls.push({ query, signal });
      const d = deferred<TmEntitySearchResult<Agent>>();
      responders.push(d);
      return d.promise;
    },
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** The zoneless settle idiom: render, flush the macrotask re-measure, render. */
async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  await sleep(0);
  await fixture.whenStable();
}

// ---- Form-path host ----
@Component({
  imports: [TmEntityPicker, TmFormField, FormField],
  template: `
    <tm-form-field label="Agent" data-testid="ff">
      <tm-entity-picker
        [formField]="f.agentId"
        [search]="search()"
        [itemId]="itemId"
        [itemLabel]="itemLabel()"
        [itemDescription]="itemDescription()"
        [itemLabelParts]="itemLabelParts()"
        [displayWith]="displayWith()"
        [advancedSearch]="advancedPage()"
        [create]="createPage()"
        [edit]="editPage()"
        [searchDebounce]="debounce()"
        (picked)="picks.push($event)"
      />
    </tm-form-field>
    <input data-testid="outside" aria-label="Outside" />
  `,
})
class Host {
  readonly model = signal<{ agentId: number | null }>({ agentId: null });
  readonly f = form(this.model);
  readonly search = signal<TmEntitySearchFn<Agent>>(() => []);
  readonly itemId = (item: Agent): number => item.id;
  readonly itemLabel = signal<(item: Agent) => string>((item) => item.name);
  readonly itemDescription = signal<((item: Agent) => string | null) | undefined>(undefined);
  readonly itemLabelParts = signal<((item: Agent) => readonly string[] | null) | undefined>(
    undefined,
  );
  readonly displayWith = signal<((id: number) => string | null) | undefined>(undefined);
  readonly advancedPage = signal<ReturnType<typeof pageOf> | undefined>(undefined);
  readonly createPage = signal<ReturnType<typeof pageOf> | undefined>(undefined);
  readonly editPage = signal<ReturnType<typeof pageOf> | undefined>(undefined);
  readonly debounce = signal(50);
  readonly picks: TmEntityPicked<Agent, number>[] = [];
}

/**
 * A standalone variant for the disabled/readonly matrix — Signal Forms owns
 * those states on a `[formField]`-bound control, so they are driven directly
 * here.
 */
@Component({
  imports: [TmEntityPicker],
  template: `
    <tm-entity-picker
      aria-label="Agent"
      [search]="search"
      [itemId]="id"
      [itemLabel]="label"
      [advancedSearch]="advancedPage"
      [disabled]="disabled()"
      [readonly]="readonly()"
    />
  `,
})
class StateHost {
  readonly calls: string[] = [];
  readonly search: TmEntitySearchFn<Agent> = (q) => {
    this.calls.push(q);
    return filterAgents(q);
  };
  readonly id = (item: Agent): number => item.id;
  readonly label = (item: Agent): string => item.name;
  readonly advancedPage = FakePage as never;
  readonly disabled = signal(false);
  readonly readonly = signal(false);
}

/** A required-field variant for the required-on-null case. */
@Component({
  imports: [TmEntityPicker, TmFormField, FormField],
  template: `
    <tm-form-field label="Agent">
      <tm-entity-picker [formField]="f.agentId" [search]="search" [itemId]="id" [itemLabel]="label" />
    </tm-form-field>
  `,
})
class RequiredHost {
  readonly model = signal<{ agentId: number | null }>({ agentId: null });
  readonly f = form(this.model, (p) => {
    required(p.agentId);
  });
  readonly search: TmEntitySearchFn<Agent> = (q) => filterAgents(q);
  readonly id = (item: Agent): number => item.id;
  readonly label = (item: Agent): string => item.name;
}

/**
 * The form-path host in emit mode: the picker hands every commit to its host
 * (as a multi-picker composes it) instead of keeping it, against the host's
 * chosen ids.
 */
@Component({
  imports: [TmEntityPicker, TmFormField, FormField],
  template: `
    <tm-form-field label="Agent" data-testid="ff">
      <tm-entity-picker
        [formField]="f.agentId"
        [ɵcommitMode]="'emit'"
        [ɵchosenIds]="chosen()"
        [ɵmaxItems]="maxItems()"
        [ɵnotice]="notice()"
        [search]="search()"
        [itemId]="itemId"
        [itemLabel]="itemLabel()"
        [itemDescription]="itemDescription()"
        [itemLabelParts]="itemLabelParts()"
        [displayWith]="displayWith()"
        [advancedSearch]="advancedPage()"
        [create]="createPage()"
        [edit]="editPage()"
        [searchDebounce]="debounce()"
        (picked)="picks.push($event)"
        (ɵdeselect)="deselects.push($event)"
        (ɵmultiPick)="multiPicks.push($event)"
      />
    </tm-form-field>
    <input data-testid="outside" aria-label="Outside" />
  `,
})
class EmitHost extends Host {
  readonly chosen = signal<readonly number[]>([]);
  readonly maxItems = signal<number | undefined>(undefined);
  readonly notice = signal<string | null>(null);
  readonly deselects: number[] = [];
  readonly multiPicks: TmEntityMultiPick<number, Agent>[] = [];
}

/** Identity helper so the host signals can hold page configs of any shape. */
function pageOf(component: unknown): { component: never } | never {
  return component as never;
}

/** The last TM_MODAL_DATA payload a fake page received. */
let lastPageData: TmEntityPickerPageData<number> | null = null;

/** A fake modal page with buttons for every close path. */
@Component({
  template: `
    <button data-testid="page-pick" (click)="pick()">pick</button>
    <button data-testid="page-rename" (click)="rename()">rename</button>
    <button data-testid="page-null" (click)="clear()">null</button>
    <button data-testid="page-close" (click)="ref.close()">close</button>
  `,
})
class FakePage {
  readonly ref = inject(TmModalRef) as TmModalRef<TmEntityPick<number, Agent> | null>;
  readonly data = inject(TM_MODAL_DATA) as TmEntityPickerPageData<number>;
  constructor() {
    lastPageData = this.data;
  }
  pick(): void {
    this.ref.close({ id: 3, label: 'Alice Green', item: DIRECTORY[2] });
  }
  rename(): void {
    this.ref.close({ id: 3, label: 'Alice G. (renamed)' });
  }
  clear(): void {
    this.ref.close(null);
  }
}

/** A fake whole-selection page, as a multi-picker's advanced search closes. */
@Component({
  template: `
    <button data-testid="page-set" (click)="set()">set</button>
    <button data-testid="page-close" (click)="ref.close()">close</button>
  `,
})
class FakeMultiPage {
  readonly ref = inject(TmModalRef) as TmModalRef<TmEntityMultiPick<number, Agent> | null>;
  readonly data = inject(TM_MODAL_DATA) as TmEntityPickerPageData<number>;
  constructor() {
    lastPageData = this.data;
  }
  set(): void {
    this.ref.close({ ids: [5, 3], picks: [{ id: 3, label: 'Alice Green' }] });
  }
}

async function setup<H extends Host = Host>(
  hostType: Type<H> = Host as Type<H>,
): Promise<{
  fixture: ComponentFixture<H>;
  host: H;
  input: HTMLInputElement;
  outside: HTMLInputElement;
}> {
  TestBed.configureTestingModule({
    providers: [provideTellmaUi({ availableLangs: ['en', 'ar'] })],
  });
  const fixture = TestBed.createComponent(hostType);
  await settle(fixture);
  const input = fixture.nativeElement.querySelector(
    '.tm-entity-picker__input',
  ) as HTMLInputElement;
  const outside = fixture.nativeElement.querySelector(
    '[data-testid="outside"]',
  ) as HTMLInputElement;
  return { fixture, host: fixture.componentInstance, input, outside };
}

async function setupState(): Promise<{
  fixture: ComponentFixture<StateHost>;
  host: StateHost;
  input: HTMLInputElement;
}> {
  TestBed.configureTestingModule({
    providers: [provideTellmaUi({ availableLangs: ['en', 'ar'] })],
  });
  const fixture = TestBed.createComponent(StateHost);
  await settle(fixture);
  const input = fixture.nativeElement.querySelector(
    '.tm-entity-picker__input',
  ) as HTMLInputElement;
  return { fixture, host: fixture.componentInstance, input };
}

/** Types `text` into the focused input (replacing the content) and settles. */
async function type(
  fixture: ComponentFixture<unknown>,
  input: HTMLInputElement,
  text: string,
): Promise<void> {
  input.focus();
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await settle(fixture);
}

/** Presses a key on the input and settles (twice — aria relays after render). */
async function press(
  fixture: ComponentFixture<unknown>,
  input: HTMLInputElement,
  key: string,
  init?: KeyboardEventInit,
): Promise<{ defaultPrevented: boolean }> {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  input.dispatchEvent(event);
  await settle(fixture);
  await settle(fixture);
  return { defaultPrevented: event.defaultPrevented };
}

/**
 * Types `text` (replacing the content) and dispatches `key` in the SAME
 * task, with no render, effect or timer between them. This is how a barcode
 * scanner, a text expander, or a main thread that fell behind delivers
 * input: the commit key arrives while the DOM still shows the state before
 * the keystroke. Returns the key's event, to read its consumption.
 */
function typeAndPressAtOnce(input: HTMLInputElement, text: string, key: string): KeyboardEvent {
  input.focus();
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  input.dispatchEvent(event);
  return event;
}

/**
 * Types `text` (replacing the content) at once, with no settle before or
 * after: the keystroke of a burst that further keys follow in the same task.
 */
function typeNow(input: HTMLInputElement, text: string): void {
  input.focus();
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Dispatches `key` on the input at once, with no settle before or after. */
function pressNow(input: HTMLInputElement, key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  input.dispatchEvent(event);
  return event;
}

/**
 * Runs pending promise continuations (a released response reaching the
 * picker) without yielding to a task. Renders are scheduled as tasks, so
 * none can run here: the answer is in the picker's state but not on screen.
 */
async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
  }
}

/** The portaled panel, if open. */
function panel(): HTMLElement | null {
  return document.querySelector('.tm-entity-picker__panel');
}

/** The rendered entity option rows (footer rows excluded). */
function optionRows(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll('.tm-entity-picker__option:not(.tm-entity-picker__action)'),
  );
}

/** The rendered footer rows. */
function actionRows(): HTMLElement[] {
  return Array.from(document.querySelectorAll('.tm-entity-picker__action'));
}

/** The active (highlighted) option row, if any. */
function activeRow(): HTMLElement | null {
  return document.querySelector('[ngoption][data-active="true"], [data-active="true"]');
}

/** The field's error element text (empty string when no error shows). */
function errorText(fixture: ComponentFixture<unknown>): string {
  const el = fixture.nativeElement.querySelector('.tm-form-field__error') as HTMLElement | null;
  return el?.textContent?.trim() ?? '';
}

/** The picker's live-region text. */
function liveText(fixture: ComponentFixture<unknown>): string {
  const el = fixture.nativeElement.querySelector('.tm-entity-picker__live') as HTMLElement;
  return el.textContent?.trim() ?? '';
}

describe('tm-entity-picker', () => {
  afterEach(() => {
    lastPageData = null;
  });

  describe('anatomy & form-field integration', () => {
    it('renders an editable combobox input with list autocomplete and label-for wiring', async () => {
      const { fixture, host, input } = await setup();
      expect(input.getAttribute('role')).toBe('combobox');
      expect(input.getAttribute('aria-expanded')).toBe('false');
      expect(input.getAttribute('autocomplete')).toBe('off');
      expect(input.getAttribute('spellcheck')).toBe('false');
      // The app's direction, whatever the language of the text.
      expect(input.hasAttribute('dir')).toBe(false);
      const label = fixture.nativeElement.querySelector('label') as HTMLLabelElement;
      expect(label.htmlFor).toBe(input.id);
      // aria derives list autocomplete from the registered listbox popup —
      // the popup template lives in the overlay, so the attribute
      // materializes once the dropdown opens.
      // aria derives the attribute from the LIVE popup, so it would read
      // "none" on the closed control it describes; the picker states it.
      expect(input.getAttribute('aria-autocomplete')).toBe('list');
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'Al');
      expect(input.getAttribute('aria-autocomplete')).toBe('list');
      expect(input.getAttribute('aria-controls')).toBeTruthy();
    });

    it('disabled: no dropdown, no search, a disabled magnifier — and it announces disabled', async () => {
      const { fixture, host, input } = await setupState();
      host.disabled.set(true);
      await settle(fixture);
      expect(input.disabled).toBe(true);
      expect(input.getAttribute('aria-disabled')).toBe('true');
      const magnifier = fixture.nativeElement.querySelector(
        '.tm-entity-picker__magnifier',
      ) as HTMLButtonElement;
      expect(magnifier.disabled).toBe(true); // present, so the box never changes size
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await press(fixture, input, 'ArrowDown', { altKey: true });
      expect(panel()).toBeNull();
      expect(host.calls).toHaveLength(0);
    });

    it('readonly: focusable and non-typable, no dropdown — and it never announces disabled', async () => {
      const { fixture, host, input } = await setupState();
      host.readonly.set(true);
      await settle(fixture);
      // A read-only control still conveys its value: it is reachable, and it
      // is read-only — NOT disabled, which would tell assistive tech the
      // value is unavailable.
      expect(input.disabled).toBe(false);
      expect(input.readOnly).toBe(true);
      expect(input.tabIndex).toBe(0);
      expect(input.getAttribute('aria-disabled')).toBe('false');
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await press(fixture, input, 'ArrowDown', { altKey: true });
      // PLAIN arrows too: aria opens the collapsed popup on ArrowDown with
      // no opt-out input, and this control does not use aria's `disabled`
      // to stand that down — so the keyboard layer has to.
      await press(fixture, input, 'ArrowDown');
      await press(fixture, input, 'ArrowUp');
      expect(panel()).toBeNull();
      expect(host.calls).toHaveLength(0);
    });

    it('readonly holds from the FIRST render, not only after a flip', async () => {
      // The native read-only attribute is ours; aria host-binds the same
      // attribute (to null, since its own `disabled` input is false here)
      // and its host bindings run AFTER every template binding. If that
      // removal ever won, a read-only picker would be freely typable.
      TestBed.configureTestingModule({
        providers: [provideTellmaUi({ availableLangs: ['en', 'ar'] })],
      });
      const fixture = TestBed.createComponent(StateHost);
      fixture.componentInstance.readonly.set(true); // before the first render
      await settle(fixture);
      const input = fixture.nativeElement.querySelector(
        '.tm-entity-picker__input',
      ) as HTMLInputElement;
      expect(input.readOnly).toBe(true);
      expect(input.getAttribute('readonly')).not.toBeNull();
      expect(await (await TestbedHarnessEnvironment.loader(fixture).getHarness(TmEntityPickerHarness)).isReadonly()).toBe(true);
    });

    it('going disabled with the dropdown open closes it', async () => {
      const { fixture, host, input } = await setupState();
      await type(fixture, input, 'Al');
      expect(panel()).not.toBeNull();
      host.disabled.set(true);
      await settle(fixture);
      expect(panel()).toBeNull();
    });

    it('shows the magnifier only when advancedSearch is configured, and never as a tab stop', async () => {
      const { fixture, host } = await setup();
      expect(fixture.nativeElement.querySelector('.tm-entity-picker__magnifier')).toBeNull();
      host.advancedPage.set(pageOf(FakePage));
      await settle(fixture);
      const magnifier = fixture.nativeElement.querySelector(
        '.tm-entity-picker__magnifier',
      ) as HTMLButtonElement;
      expect(magnifier).not.toBeNull();
      expect(magnifier.tabIndex).toBe(-1);
      expect(magnifier.getAttribute('aria-label')).toBe('Advanced search');
    });

    it('required-on-null surfaces through the field once touched', async () => {
      TestBed.configureTestingModule({
        providers: [provideTellmaUi({ availableLangs: ['en', 'ar'] })],
      });
      const fixture = TestBed.createComponent(RequiredHost);
      await settle(fixture);
      const input = fixture.nativeElement.querySelector(
        '.tm-entity-picker__input',
      ) as HTMLInputElement;
      expect(fixture.componentInstance.f.agentId().invalid()).toBe(true);
      input.focus();
      input.blur();
      await settle(fixture);
      expect(fixture.componentInstance.f.agentId().touched()).toBe(true);
      const error = fixture.nativeElement.querySelector('.tm-form-field__error') as HTMLElement;
      expect(error.textContent).toContain('This field is required');
    });
  });

  // The search lifecycle runs before any commit, so emit mode — whose only
  // difference is the post-commit step — must pass it unchanged.
  for (const [title, hostType] of [
    ['search lifecycle', Host],
    ['search lifecycle in emit mode', EmitHost],
  ] as const) {
    describe(title, () => {
      it('re-opening on unchanged text re-uses the answer instead of re-fetching', async () => {
        const { fixture, host, input, outside } = await setup(hostType);
        const search = syncSearch();
        host.search.set(search.fn);
        await settle(fixture);
        await type(fixture, input, 'Adam');
        expect(optionRows()).toHaveLength(2);
        outside.focus(); // the departure fails: 'Adam' names two
        await settle(fixture);
        expect(errorText(fixture)).toContain('matches more than one');
        const settledCalls = search.calls.length;

        input.focus();
        input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await settle(fixture);
        expect(optionRows()).toHaveLength(2); // the rows are back…
        expect(search.calls).toHaveLength(settledCalls); // …at no cost
      });

      it('a departure that CONSUMES the response still records it', async () => {
        // Leaving before the response lands is the case that matters most:
        // there is no row to commit, so the resolution takes the answer for
        // itself and nothing ever renders it. That is exactly the state the
        // user re-opens from — to look at the rows the error is about.
        const { fixture, host, input, outside } = await setup(hostType);
        const search = manualSearch();
        host.search.set(search.fn);
        await settle(fixture);
        await type(fixture, input, 'Adam');
        outside.focus(); // departs while the request is still in flight
        await settle(fixture);
        search.responders[0].resolve(filterAgents('Adam'));
        await settle(fixture);
        expect(errorText(fixture)).toContain('matches more than one');
        const settledCalls = search.calls.length;

        input.focus();
        input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await settle(fixture);
        expect(optionRows()).toHaveLength(2); // the rows the error is about
        expect(search.calls).toHaveLength(settledCalls); // fetched once, in total
      });

      it('ANY change to the text retires the answer — Adam, Ada, Adam re-asks', async () => {
        // Keyed on more than the query string. The middle keystroke retires
        // the answer stored for the FIRST 'Adam', so returning to that text
        // asks again — and it has to, because the intermediate search never
        // came back and nothing since has spoken for what is on screen.
        const { fixture, host, input, outside } = await setup(hostType);
        const search = manualSearch();
        host.search.set(search.fn);
        host.debounce.set(0); // every keystroke is its own request
        await settle(fixture);
        await type(fixture, input, 'Adam');
        search.responders[0].resolve(filterAgents('Adam')); // the only one that lands
        await settle(fixture);
        await type(fixture, input, 'Ada');
        await type(fixture, input, 'Adam');
        outside.focus();
        await settle(fixture);
        const before = search.calls.length;

        input.focus();
        input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await settle(fixture);
        expect(search.calls.length).toBe(before + 1);
        expect(search.calls[search.calls.length - 1].query).toBe('Adam');
        expect(optionRows()).toHaveLength(0); // and the OLD rows are not shown
      });

      it('a different search function retires the answer — it is a different question', async () => {
        const { fixture, host, input, outside } = await setup(hostType);
        const first = syncSearch();
        host.search.set(first.fn);
        await settle(fixture);
        await type(fixture, input, 'Adam');
        outside.focus();
        await settle(fixture);

        const second = syncSearch();
        host.search.set(second.fn); // a new source: a tenant, a filter, a scope
        await settle(fixture);
        input.focus();
        input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await settle(fixture);
        expect(second.calls.map((c) => c.query)).toEqual(['Adam']);
      });

      it('typing opens the dropdown and renders sync results in the same settle with no spinner', async () => {
        const { fixture, host, input } = await setup(hostType);
        const search = syncSearch();
        host.search.set(search.fn);
        await settle(fixture);
        await type(fixture, input, 'Al');
        expect(input.getAttribute('aria-expanded')).toBe('true');
        expect(panel()).not.toBeNull();
        expect(optionRows().map((r) => r.textContent?.trim())).toEqual(['Alice Green', 'Alan Grey']);
        expect(document.querySelector('.tm-entity-picker__status')).toBeNull();
        expect(search.calls.map((c) => c.query)).toEqual(['Al']);
      });

      it('an async search shows the immediate spinner, then results, and announces the count', async () => {
        const { fixture, host, input } = await setup(hostType);
        const search = manualSearch();
        host.search.set(search.fn);
        await settle(fixture);
        await type(fixture, input, 'Al');
        expect(document.querySelector('.tm-entity-picker__status tm-spinner')).not.toBeNull();
        expect(optionRows()).toHaveLength(0);
        search.answer();
        await settle(fixture);
        expect(optionRows()).toHaveLength(2);
        expect(document.querySelector('.tm-entity-picker__status')).toBeNull();
        expect(liveText(fixture)).toBe('2 results');
      });

      it('every async text change clears stale rows immediately and discards superseded responses', async () => {
        const { fixture, host, input } = await setup(hostType);
        const search = manualSearch();
        host.search.set(search.fn);
        host.debounce.set(0);
        await settle(fixture);
        await type(fixture, input, 'Al');
        // Supersede while the first request is still in flight.
        await type(fixture, input, 'Bob');
        expect(optionRows()).toHaveLength(0);
        expect(document.querySelector('.tm-entity-picker__status tm-spinner')).not.toBeNull();
        expect(search.calls[0].signal.aborted).toBe(true);
        // A consumer ignoring the signal answers anyway — discarded on arrival.
        search.responders[0].resolve(filterAgents('Al'));
        await settle(fixture);
        expect(optionRows()).toHaveLength(0);
        search.answer(1);
        await settle(fixture);
        expect(optionRows().map((r) => r.textContent?.trim())).toEqual(['Bob Stone']);
      });

      it('coalesces a simultaneous burst into two requests (leading + trailing)', async () => {
        const { fixture, host, input } = await setup(hostType);
        const search = manualSearch();
        host.search.set(search.fn);
        await settle(fixture);
        input.focus();
        for (const text of ['A', 'Ad', 'Ada', 'Adam']) {
          input.value = text;
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        await sleep(120); // past the 50ms window
        await settle(fixture);
        expect(search.calls.map((c) => c.query)).toEqual(['A', 'Adam']);
      });

      it('a held key costs ONE trailing request however long it repeats', async () => {
        const { fixture, host, input } = await setup(hostType); // the default 50ms window
        const search = manualSearch();
        host.search.set(search.fn);
        await settle(fixture);
        input.focus();
        // Autorepeat: each keystroke lands well inside the window, but the
        // burst runs across SEVERAL windows' worth of time. A fixed window
        // fires once per window here; a sliding one fires once, at the end.
        for (let i = 1; i <= 16; i++) {
          input.value = 'a'.repeat(i);
          input.dispatchEvent(new Event('input', { bubbles: true }));
          await sleep(15);
        }
        await sleep(140);
        await settle(fixture);
        expect(search.calls.length).toBeLessThanOrEqual(3);
        expect(search.calls[0].query).toBe('a');
        expect(search.calls.at(-1)?.query).toBe('a'.repeat(16));
      });

      it('a known-synchronous source skips the window: every keystroke searches instantly', async () => {
        const { fixture, host, input } = await setup(hostType);
        const search = syncSearch();
        host.search.set(search.fn);
        await settle(fixture);
        input.focus();
        for (const text of ['A', 'Ad', 'Ada']) {
          input.value = text;
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        await settle(fixture);
        expect(search.calls.map((c) => c.query)).toEqual(['A', 'Ad', 'Ada']);
      });

      it('a fresh empty result set shows the reserved-height "No results" status', async () => {
        // The tokens stylesheet is not part of the unit environment — pin the
        // shared option-height token so the reserved-height calc resolves.
        document.documentElement.style.setProperty('--field-option-height', '36px');
        try {
          const { fixture, host, input } = await setup(hostType);
          host.search.set(syncSearch().fn);
          await settle(fixture);
          await type(fixture, input, 'zzz');
          const status = document.querySelector('.tm-entity-picker__status') as HTMLElement;
          expect(status.textContent?.trim()).toBe('No results');
          const height = parseFloat(getComputedStyle(status).blockSize);
          expect(height).toBe(72); // 2 × the 36px option-height token
          expect(liveText(fixture)).toBe('No results');
        } finally {
          document.documentElement.style.removeProperty('--field-option-height');
        }
      });

      it('a rejected search shows the failure status, keeps footer rows, and the next change retries', async () => {
        const { fixture, host, input } = await setup(hostType);
        host.createPage.set(pageOf(FakePage));
        const search = manualSearch();
        host.search.set(search.fn);
        host.debounce.set(0); // retry timing is under test, not coalescing
        await settle(fixture);
        await type(fixture, input, 'Al');
        search.responders[0].reject(new Error('boom'));
        await settle(fixture);
        const status = document.querySelector('.tm-entity-picker__status') as HTMLElement;
        expect(status.textContent?.trim()).toBe('Search failed');
        expect(liveText(fixture)).toBe('Search failed'); // announced on completion
        expect(actionRows().length).toBeGreaterThan(0);
        await type(fixture, input, 'Ali');
        expect(search.calls).toHaveLength(2);
      });

      it('announcements fire on fetch completion only — never per keystroke', async () => {
        const { fixture, host, input } = await setup(hostType);
        const search = manualSearch();
        host.search.set(search.fn);
        await settle(fixture);
        await type(fixture, input, 'Al');
        expect(liveText(fixture)).toBe(''); // nothing announced while loading
        search.answer();
        await settle(fixture);
        expect(liveText(fixture)).toBe('2 results');
      });

      it('warns in dev mode when a search returns more than 200 results', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        try {
          const { fixture, host, input } = await setup(hostType);
          host.search.set(() =>
            Array.from({ length: 201 }, (_, i) => ({ id: i + 1000, name: `Agent ${i}` })),
          );
          await settle(fixture);
          await type(fixture, input, 'A');
          expect(warn).toHaveBeenCalledWith(expect.stringContaining('201 results'));
        } finally {
          warn.mockRestore();
        }
      });

      it('the hasMore object form renders the truncation hint and the open-ended announcement', async () => {
        const { fixture, host, input } = await setup(hostType);
        host.search.set((q) => ({ items: [...filterAgents(q)], hasMore: true }));
        await settle(fixture);
        await type(fixture, input, 'Al');
        const hint = document.querySelector('.tm-entity-picker__hint') as HTMLElement;
        // The hint names how many results are on screen and stays out of the
        // accessibility tree (the count announcement carries it for AT).
        expect(hint.textContent?.trim()).toBe('Showing 2 matches. Type to refine.');
        expect(hint.getAttribute('aria-hidden')).toBe('true');
        expect(liveText(fixture)).toBe('2+ results — more available');
      });

      it('pointer click on the input opens a pristine browse list via search("")', async () => {
        const { fixture, host, input } = await setup(hostType);
        const search = syncSearch();
        host.search.set(search.fn);
        await settle(fixture);
        input.focus();
        input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await settle(fixture);
        expect(panel()).not.toBeNull();
        expect(search.calls.map((c) => c.query)).toEqual(['']);
        expect(optionRows()).toHaveLength(DIRECTORY.length);
      });
    });
  }

  describe('keyboard model', () => {
    it('a reopened dropdown never re-applies the previous open highlight request', async () => {
      const { fixture, host, input } = await setup();
      const search = manualSearch();
      host.search.set(search.fn);
      host.createPage.set(pageOf(FakePage));
      host.debounce.set(0);
      await settle(fixture);
      await type(fixture, input, 'Al');
      search.answer();
      await settle(fixture);
      expect(activeRow()?.textContent?.trim()).toBe('Alice Green');
      await press(fixture, input, 'Enter'); // pick — the popup closes
      expect(panel()).toBeNull();
      // Reopen as a pristine browse. While the fresh search is in flight,
      // only footer rows exist — the LAST open's typed-query highlight
      // request must not re-apply against the new listbox.
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      await settle(fixture);
      expect(panel()).not.toBeNull();
      expect(activeRow()).toBeNull();
      search.answer();
      await settle(fixture);
      expect(activeRow()).toBeNull(); // pristine browse highlights nothing
    });

    it('a typed query auto-highlights the first result; Enter commits it', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'Alice');
      await settle(fixture);
      expect(activeRow()?.textContent?.trim()).toBe('Alice Green');
      expect(input.getAttribute('aria-activedescendant')).toBeTruthy();
      await press(fixture, input, 'Enter');
      expect(host.model().agentId).toBe(3);
      expect(input.value).toBe('Alice Green');
      expect(panel()).toBeNull();
      expect(host.picks.at(-1)?.source).toBe('list');
    });

    it('a pristine browse list highlights nothing and open-then-Tab changes nothing', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.displayWith.set((id) => DIRECTORY.find((a) => a.id === id)?.name ?? null);
      host.model.set({ agentId: 5 });
      await settle(fixture);
      expect(input.value).toBe('Bob Stone');
      input.focus();
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      await settle(fixture);
      expect(optionRows()).toHaveLength(DIRECTORY.length);
      expect(activeRow()).toBeNull();
      expect(input.getAttribute('aria-activedescendant')).toBeFalsy();
      // The committed row still shows selected (check glyph mirror).
      const selected = document.querySelector('[aria-selected="true"]') as HTMLElement;
      expect(selected.textContent?.trim()).toBe('Bob Stone');
      await press(fixture, input, 'Tab');
      expect(host.model().agentId).toBe(5);
      expect(panel()).toBeNull();
    });

    it('arrows move the highlight off a typed query auto-highlight (no re-clamp)', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.createPage.set(pageOf(FakePage));
      await settle(fixture);
      await type(fixture, input, 'Al');
      await settle(fixture);
      expect(activeRow()?.textContent?.trim()).toBe('Alice Green');
      // The auto-highlight is a one-shot per result set — arrows own the
      // highlight afterwards (a re-clamping highlight effect would snap
      // this back to the first result).
      await press(fixture, input, 'ArrowDown');
      expect(activeRow()?.textContent?.trim()).toBe('Alan Grey');
      await press(fixture, input, 'ArrowDown');
      expect(activeRow()?.classList.contains('tm-entity-picker__action')).toBe(true);
    });

    it('ArrowUp with nothing highlighted wraps to the LAST option, not the one before it', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.advancedPage.set(pageOf(FakePage));
      host.createPage.set(pageOf(FakePage));
      await settle(fixture);
      input.focus();
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      await settle(fixture);
      expect(activeRow()).toBeNull(); // a pristine browse highlights nothing
      await press(fixture, input, 'ArrowUp');
      // Create… is last; aria's own prev() would have skipped it and landed
      // on Advanced search….
      expect(activeRow()?.textContent?.trim()).toBe('Create…');
    });

    it('the command rows stand down while the spinner is up, and return when it settles', async () => {
      const { fixture, host, input } = await setup();
      const search = manualSearch();
      host.search.set(search.fn);
      host.advancedPage.set(pageOf(FakePage));
      host.createPage.set(pageOf(FakePage));
      await settle(fixture);
      await type(fixture, input, 'Al');
      expect(document.querySelector('.tm-entity-picker__status tm-spinner')).not.toBeNull();
      expect(actionRows()).toHaveLength(0);
      expect(document.querySelector('.tm-entity-picker__separator')).toBeNull();
      search.answer();
      await settle(fixture);
      expect(actionRows().map((r) => r.textContent?.trim())).toEqual([
        'Advanced search…',
        'Create…',
      ]);
    });

    it('arrows highlight explicitly in a browse list and reach the footer rows', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.createPage.set(pageOf(FakePage));
      await settle(fixture);
      input.focus();
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      await press(fixture, input, 'ArrowDown');
      expect(activeRow()?.textContent?.trim()).toBe('Adam Brown');
      // ArrowUp from the first row wraps to the LAST option — the Create… footer row.
      await press(fixture, input, 'ArrowUp');
      expect(activeRow()?.classList.contains('tm-entity-picker__action')).toBe(true);
    });

    it('Tab commits the highlighted entity row without being consumed', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'Alice');
      await settle(fixture);
      const { defaultPrevented } = await press(fixture, input, 'Tab');
      expect(defaultPrevented).toBe(false);
      expect(host.model().agentId).toBe(3);
      expect(input.value).toBe('Alice Green');
      expect(panel()).toBeNull();
    });

    it('Space never activates an option — it stays a printable character', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'Alice');
      await settle(fixture);
      expect(activeRow()).not.toBeNull();
      const { defaultPrevented } = await press(fixture, input, ' ');
      expect(defaultPrevented).toBe(false); // aria did not consume it
      expect(host.model().agentId).toBeNull();
      expect(panel()).not.toBeNull();
    });

    it('Esc closes the popup with the text intact; Enter is consumed while open, not while closed', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'Alice');
      // Enter on the highlighted row is aria's to consume, so it never
      // reaches a surrounding form's submit.
      const openEnter = await press(fixture, input, 'Enter');
      expect(openEnter.defaultPrevented).toBe(true);
      expect(host.model().agentId).toBe(3);

      await type(fixture, input, 'Alice');
      const escape = await press(fixture, input, 'Escape');
      expect(escape.defaultPrevented).toBe(true);
      expect(panel()).toBeNull();
      expect(input.value).toBe('Alice');
      // Closed: Enter is left to the platform (native submit applies).
      const closedEnter = await press(fixture, input, 'Enter');
      expect(closedEnter.defaultPrevented).toBe(false);
    });

    it('a Tab commit writes the id, the label, and exactly one picked', async () => {
      // That the commit survives the blur Tab triggers is pinned by e2e,
      // which is where the two text sources can actually diverge: this
      // fixture settles between the keydown and the departure, so aria has
      // already mirrored the label into the native input by then.
      const { fixture, host, input, outside } = await setup();
      host.search.set(syncSearch().fn);
      host.displayWith.set((id) => DIRECTORY.find((a) => a.id === id)?.name ?? null);
      await settle(fixture);
      await type(fixture, input, 'Adam');
      expect(optionRows()).toHaveLength(2);
      await press(fixture, input, 'Tab');
      // The real focus move Tab's default action would have performed.
      outside.focus();
      await settle(fixture);
      expect(host.model().agentId).toBe(1);
      expect(input.value).toBe('Adam Brown');
      expect(errorText(fixture)).toBe('');
      expect(host.picks).toHaveLength(1); // ONE gesture, ONE picked
    });

    it('a focus visit that types nothing never resolves — even if the label changed meanwhile', async () => {
      // The display context can move while the field is focused (an entity
      // cache warming, a rename); the reformat deliberately stands down
      // there, so the older rendering stays on screen. Searching for it on
      // the way out would find nothing and null a value the user never
      // touched.
      const { fixture, host, input, outside } = await setup();
      const search = syncSearch();
      host.search.set(search.fn);
      host.displayWith.set(() => null); // cold: displayFor falls back to String(id)
      await settle(fixture);
      host.model.set({ agentId: 3 });
      await settle(fixture);
      expect(input.value).toBe('3');

      input.focus();
      await settle(fixture);
      host.displayWith.set((id) => DIRECTORY.find((a) => a.id === id)?.name ?? null);
      await settle(fixture);
      expect(input.value).toBe('3'); // the focused field is not rewritten under the user

      outside.focus();
      await settle(fixture);
      expect(host.model().agentId).toBe(3); // survived
      expect(errorText(fixture)).toBe('');
      expect(search.calls).toHaveLength(0); // and cost no request
      expect(input.value).toBe('Alice Green'); // the deferred reformat lands on the way out
    });

    it('Alt+ArrowDown opens the browse dropdown; plain ArrowUp opens it standalone', async () => {
      const { fixture, host, input } = await setup();
      const search = syncSearch();
      host.search.set(search.fn);
      await settle(fixture);
      input.focus();
      await press(fixture, input, 'ArrowDown', { altKey: true });
      expect(panel()).not.toBeNull();
      expect(search.calls.map((c) => c.query)).toEqual(['']);
      await press(fixture, input, 'Escape');
      expect(panel()).toBeNull();
      await press(fixture, input, 'ArrowUp');
      expect(panel()).not.toBeNull();
    });

    it('Home/End while open move the caret, not the highlight (the aria relay is suppressed)', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'Alice');
      await settle(fixture);
      const before = activeRow()?.textContent?.trim();
      expect(before).toBe('Alice Green');
      const home = await press(fixture, input, 'Home');
      // Not consumed by the relay: the native caret motion runs.
      expect(home.defaultPrevented).toBe(false);
      expect(activeRow()?.textContent?.trim()).toBe(before);
    });
  });

  // Keystrokes and the commit key delivered back to back, with no render
  // between them. Each test asserts what the SAME keys commit when paced
  // (the keyboard-model tests above), so the outcome cannot depend on
  // whether the page found time to paint in between.
  describe('input delivered faster than the page renders', () => {
    it('Enter in the same task as the first keystroke commits the first result', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      // The popup has not even mounted yet: no listbox exists to relay to.
      const enter = typeAndPressAtOnce(input, 'Al', 'Enter');
      expect(enter.defaultPrevented).toBe(true); // consumed: never a form submit
      await settle(fixture);
      expect(host.model().agentId).toBe(3);
      expect(input.value).toBe('Alice Green');
      expect(panel()).toBeNull();
      expect(host.picks.map((p) => p.source)).toEqual(['list']);
      // The popup opened and closed with no render in between, and nothing
      // of that open may linger: aria reads closed, so the next Enter is the
      // platform's again (a form submit)…
      expect(input.getAttribute('aria-expanded')).toBe('false');
      expect((await press(fixture, input, 'Enter')).defaultPrevented).toBe(false);
      // …and the next open is a fresh pristine browse, not the stale 'Al'
      // rows with their highlight.
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      await settle(fixture);
      expect(optionRows()).toHaveLength(DIRECTORY.length);
      expect(activeRow()).toBeNull();
    });

    it('Tab in the same task as the first keystroke commits and leaves nothing of the open behind', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      const tab = typeAndPressAtOnce(input, 'Al', 'Tab');
      expect(tab.defaultPrevented).toBe(false);
      await settle(fixture);
      expect(host.model().agentId).toBe(3);
      expect(input.getAttribute('aria-expanded')).toBe('false');
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      await settle(fixture);
      expect(optionRows()).toHaveLength(DIRECTORY.length); // a fresh pristine browse
      expect(activeRow()).toBeNull();
    });

    it('a held Enter is consumed on every repeat but activates only on the first press', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.createPage.set(pageOf(FakePage));
      await settle(fixture);
      await type(fixture, input, 'Zebra'); // a fresh empty set: Enter would fail fast
      const repeat = await press(fixture, input, 'Enter', { repeat: true });
      expect(repeat.defaultPrevented).toBe(true); // never a form submit
      expect(errorText(fixture)).toBe(''); // …and no fail-fast either
      await press(fixture, input, 'ArrowDown');
      expect(activeRow()?.textContent?.trim()).toBe('Create…');
      const onFooter = await press(fixture, input, 'Enter', { repeat: true });
      expect(onFooter.defaultPrevented).toBe(true);
      expect(document.querySelector('[data-testid="page-pick"]')).toBeNull(); // no modal launch
      expect(panel()).not.toBeNull();
      expect(host.model().agentId).toBeNull();
      expect(host.picks).toHaveLength(0);
    });

    it('the Enter that confirms an IME composition picks nothing and is left to the IME', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'Al');
      expect(activeRow()?.textContent?.trim()).toBe('Alice Green');
      const confirm = await press(fixture, input, 'Enter', { isComposing: true });
      expect(confirm.defaultPrevented).toBe(false);
      expect(host.model().agentId).toBeNull();
      expect(host.picks).toHaveLength(0);
      expect(panel()).not.toBeNull();
      // The next, plain Enter is the user's: it commits the highlight.
      await press(fixture, input, 'Enter');
      expect(host.model().agentId).toBe(3);
    });

    it('Enter in the same task as a narrowing keystroke commits the NEW first result', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'A');
      expect(activeRow()?.textContent?.trim()).toBe('Adam Brown'); // the previous highlight
      typeAndPressAtOnce(input, 'Al', 'Enter');
      await settle(fixture);
      expect(host.model().agentId).toBe(3);
      expect(host.picks.map((p) => p.source)).toEqual(['list']);
    });

    it('Tab in the same task as a keystroke commits the first result without consuming the key', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'A');
      const tab = typeAndPressAtOnce(input, 'Al', 'Tab');
      expect(tab.defaultPrevented).toBe(false);
      await settle(fixture);
      expect(host.model().agentId).toBe(3);
      expect(input.value).toBe('Alice Green');
      expect(panel()).toBeNull();
    });

    it('Enter in the same task as a keystroke that finds nothing fails fast, popup open', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.createPage.set(pageOf(FakePage));
      await settle(fixture);
      const enter = typeAndPressAtOnce(input, 'Zebra', 'Enter');
      expect(enter.defaultPrevented).toBe(true);
      await settle(fixture);
      expect(host.model().agentId).toBeNull();
      expect(panel()).not.toBeNull();
      expect(errorText(fixture)).toBe('No match for ‘Zebra’');
    });

    it('Enter right after an async answer lands, before it renders, commits its first result', async () => {
      const { fixture, host, input } = await setup();
      const search = manualSearch();
      host.search.set(search.fn);
      host.debounce.set(0);
      await settle(fixture);
      await type(fixture, input, 'A');
      search.answer();
      await settle(fixture);
      expect(activeRow()?.textContent?.trim()).toBe('Adam Brown');
      await type(fixture, input, 'Al'); // the spinner replaces the rows
      search.answer();
      await flushMicrotasks(); // the answer is in, nothing has rendered it
      const enter = pressNow(input, 'Enter');
      expect(enter.defaultPrevented).toBe(true);
      await settle(fixture);
      expect(host.model().agentId).toBe(3);
      expect(host.picks.map((p) => p.source)).toEqual(['list']);
    });

    it('Enter in the same task as a keystroke an async search has not answered resolves the text', async () => {
      const { fixture, host, input } = await setup();
      const search = manualSearch();
      host.search.set(search.fn);
      await settle(fixture);
      const enter = typeAndPressAtOnce(input, 'Alice Gr', 'Enter');
      expect(enter.defaultPrevented).toBe(true);
      await settle(fixture);
      expect(document.activeElement).toBe(input); // focus retained while resolving
      search.answer();
      await settle(fixture);
      expect(host.model().agentId).toBe(3);
      expect(input.value).toBe('Alice Green');
      expect(panel()).toBeNull();
      expect(host.picks.map((p) => p.source)).toEqual(['auto']);
    });
  });

  // Arrow keys in the same burst: every arrow moves the highlight the
  // moment it arrives, over the rows the picker's state has already
  // decided, so the commit key that follows picks what the same keys pick
  // when paced (the keyboard-model tests above).
  describe('arrow keys delivered faster than the page renders', () => {
    it('a keystroke, ArrowDown and Enter in one task commit the SECOND result', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'A');
      expect(activeRow()?.textContent?.trim()).toBe('Adam Brown'); // the previous highlight
      typeNow(input, 'Al');
      const arrow = pressNow(input, 'ArrowDown');
      expect(arrow.defaultPrevented).toBe(true); // the caret stays put
      const enter = pressNow(input, 'Enter');
      expect(enter.defaultPrevented).toBe(true);
      await settle(fixture);
      expect(host.model().agentId).toBe(4);
      expect(input.value).toBe('Alan Grey');
      expect(panel()).toBeNull();
      expect(host.picks.map((p) => p.source)).toEqual(['list']);
    });

    it('the first keystroke, ArrowDown and Enter in one task commit the second result', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      // The popup has not mounted: no listbox exists for the arrow to move in.
      typeNow(input, 'Al');
      pressNow(input, 'ArrowDown');
      pressNow(input, 'Enter');
      await settle(fixture);
      expect(host.model().agentId).toBe(4);
      expect(input.getAttribute('aria-expanded')).toBe('false');
    });

    it('a keystroke, ArrowDown and Tab in one task commit the second result, unconsumed', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'A');
      typeNow(input, 'Al');
      pressNow(input, 'ArrowDown');
      const tab = pressNow(input, 'Tab');
      expect(tab.defaultPrevented).toBe(false);
      await settle(fixture);
      expect(host.model().agentId).toBe(4);
      expect(input.value).toBe('Alan Grey');
      expect(panel()).toBeNull();
    });

    it('every arrow in one task moves the highlight, and Enter commits where they stopped', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'A'); // five rows, the first highlighted
      expect(optionRows()).toHaveLength(5);
      pressNow(input, 'ArrowDown');
      pressNow(input, 'ArrowDown');
      pressNow(input, 'ArrowDown');
      pressNow(input, 'ArrowUp');
      pressNow(input, 'Enter');
      await settle(fixture);
      expect(host.model().agentId).toBe(3); // the third row: down, down, down, up
    });

    it('arrows in one task paint the highlight the same keys reach when paced', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.createPage.set(pageOf(FakePage));
      await settle(fixture);
      await type(fixture, input, 'Al');
      pressNow(input, 'ArrowDown');
      pressNow(input, 'ArrowDown');
      await settle(fixture);
      await settle(fixture);
      // Alice Green, Alan Grey, then the footer row.
      expect(activeRow()?.textContent?.trim()).toBe('Create…');
      expect(input.getAttribute('aria-activedescendant')).toBe(activeRow()?.id);
      // A further, paced arrow continues from there: it wraps to the top.
      await press(fixture, input, 'ArrowDown');
      expect(activeRow()?.textContent?.trim()).toBe('Alice Green');
    });

    it('a held arrow key moves the highlight on every repeat', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'A');
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
      );
      for (let i = 0; i < 2; i++) {
        input.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'ArrowDown',
            bubbles: true,
            cancelable: true,
            repeat: true,
          }),
        );
      }
      await settle(fixture);
      await settle(fixture);
      expect(activeRow()?.textContent?.trim()).toBe('Alan Grey'); // the fourth row
    });

    it('arrows wrap in one task as they do paced: down past the last row, up past the first', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'Al'); // Alice Green (highlighted), Alan Grey
      pressNow(input, 'ArrowDown');
      pressNow(input, 'ArrowDown'); // past the last row: back to the first
      await settle(fixture);
      await settle(fixture);
      expect(activeRow()?.textContent?.trim()).toBe('Alice Green');
      pressNow(input, 'ArrowUp'); // past the first row: on to the last
      pressNow(input, 'Enter');
      await settle(fixture);
      expect(host.model().agentId).toBe(4);
    });

    it('ArrowUp from no highlight reaches the last option within the burst', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.advancedPage.set(pageOf(FakePage));
      host.createPage.set(pageOf(FakePage));
      await settle(fixture);
      input.focus();
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      await settle(fixture);
      expect(activeRow()).toBeNull(); // a pristine browse highlights nothing
      pressNow(input, 'ArrowUp'); // Create…, the last option
      pressNow(input, 'ArrowUp'); // Advanced search…
      pressNow(input, 'ArrowUp'); // Carol White, the last entity row
      pressNow(input, 'Enter');
      await settle(fixture);
      expect(host.model().agentId).toBe(6);
    });

    it('an arrow onto a footer row and Enter in one task open its page', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.createPage.set(pageOf(FakePage));
      await settle(fixture);
      // A fresh empty set: Create… is one arrow and Enter away.
      typeNow(input, 'Zebra');
      pressNow(input, 'ArrowDown');
      pressNow(input, 'Enter');
      await settle(fixture);
      expect(document.querySelector('[data-testid="page-pick"]')).not.toBeNull();
      expect(lastPageData?.query).toBe('Zebra');
      expect(errorText(fixture)).toBe(''); // never the fail-fast of an unhighlighted Enter
      (document.querySelector('[data-testid="page-close"]') as HTMLElement).click();
      await settle(fixture);
    });

    it('a keystroke after an arrow in the same task resets the highlight to the fresh first result', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'A');
      pressNow(input, 'ArrowDown'); // the second 'A' row…
      typeNow(input, 'Al'); // …which the next keystroke's result set replaces
      pressNow(input, 'Enter');
      await settle(fixture);
      expect(host.model().agentId).toBe(3);
    });

    it('an arrow right after an async answer lands, before it renders, moves among its rows', async () => {
      const { fixture, host, input } = await setup();
      const search = manualSearch();
      host.search.set(search.fn);
      host.debounce.set(0);
      await settle(fixture);
      await type(fixture, input, 'A');
      search.answer();
      await settle(fixture);
      expect(activeRow()?.textContent?.trim()).toBe('Adam Brown');
      await type(fixture, input, 'Al'); // the spinner replaces the rows
      search.answer();
      await flushMicrotasks(); // the answer is in, nothing has rendered it
      pressNow(input, 'ArrowDown');
      pressNow(input, 'Enter');
      await settle(fixture);
      expect(host.model().agentId).toBe(4);
      expect(host.picks.map((p) => p.source)).toEqual(['list']);
    });

    it('an arrow while an async search is unanswered moves nothing: Enter still resolves the text', async () => {
      const { fixture, host, input } = await setup();
      const search = manualSearch();
      host.search.set(search.fn);
      host.createPage.set(pageOf(FakePage));
      host.debounce.set(0);
      await settle(fixture);
      await type(fixture, input, 'A');
      search.answer();
      await settle(fixture);
      // The rows on screen answer 'A'. The keystroke below supersedes them,
      // and while the spinner is up the popup has no option at all.
      typeNow(input, 'Alice Gr');
      const arrow = pressNow(input, 'ArrowDown');
      expect(arrow.defaultPrevented).toBe(true);
      pressNow(input, 'Enter');
      await settle(fixture);
      expect(host.model().agentId).toBeNull();
      // No footer row was there to land on: no page opened.
      expect(document.querySelector('[data-testid="page-pick"]')).toBeNull();
      search.answer();
      await settle(fixture);
      expect(host.model().agentId).toBe(3);
      expect(host.picks.map((p) => p.source)).toEqual(['auto']);
    });

    it('ArrowDown that opens the popup, a second ArrowDown and Enter in one task pick the first row', async () => {
      const { fixture, host, input } = await setup();
      const search = syncSearch();
      host.search.set(search.fn);
      await settle(fixture);
      input.focus();
      // Paced: the first arrow opens the browse list with no highlight, the
      // second highlights its first row, Enter commits it.
      pressNow(input, 'ArrowDown');
      pressNow(input, 'ArrowDown');
      pressNow(input, 'Enter');
      await settle(fixture);
      expect(host.model().agentId).toBe(1);
      expect(search.calls.map((c) => c.query)).toEqual(['']); // one browse search, not two
      expect(input.getAttribute('aria-expanded')).toBe('false');
    });

    it('Enter in the same task as the key that reopens the popup commits its fresh highlight', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'Al');
      await press(fixture, input, 'Escape'); // closed, the typed text kept
      expect(panel()).toBeNull();
      // Paced: reopening on typed text highlights its first result again.
      pressNow(input, 'ArrowDown');
      pressNow(input, 'Enter');
      await settle(fixture);
      expect(host.model().agentId).toBe(3);
    });

    it('a pick, a reopening arrow, another arrow and Enter in one task pick from the NEW browse list', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.displayWith.set((id) => DIRECTORY.find((a) => a.id === id)?.name ?? null);
      await settle(fixture);
      await type(fixture, input, 'Al');
      expect(activeRow()?.textContent?.trim()).toBe('Alice Green');
      pressNow(input, 'Enter'); // picks Alice Green: the popup closes
      pressNow(input, 'ArrowDown'); // reopens, a pristine browse now
      pressNow(input, 'ArrowDown'); // its first row
      pressNow(input, 'Enter');
      await settle(fixture);
      // Never a row of the 'Al' list that the first Enter closed.
      expect(host.model().agentId).toBe(1);
      expect(host.picks.map((p) => p.id)).toEqual([3, 1]);
    });

    it('Escape, a reopening arrow and Enter in one task commit nothing from the closed list', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      input.focus();
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      await press(fixture, input, 'ArrowDown');
      await press(fixture, input, 'ArrowDown');
      expect(activeRow()?.textContent?.trim()).toBe('Adam Brown');
      // Paced: Escape closes, ArrowDown reopens the browse list with no
      // highlight, and Enter on pristine text just closes it.
      pressNow(input, 'Escape');
      pressNow(input, 'ArrowDown');
      pressNow(input, 'Enter');
      await settle(fixture);
      expect(host.model().agentId).toBeNull();
      expect(host.picks).toHaveLength(0);
      expect(panel()).toBeNull();
    });

    it('arrows visit every option in the order it is rendered, result rows then every footer row', async () => {
      // The arrows step over the picker's own list of options, not over the
      // rendered rows: this pins the two to the same order, for the fullest
      // popup there is (results and all three footer rows).
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.displayWith.set((id) => DIRECTORY.find((a) => a.id === id)?.name ?? null);
      host.advancedPage.set(pageOf(FakePage));
      host.createPage.set(pageOf(FakePage));
      host.editPage.set(pageOf(FakePage));
      host.model.set({ agentId: 5 }); // the field names an entity: Edit… shows
      await settle(fixture);
      input.focus();
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      await settle(fixture);
      const rendered = Array.from(document.querySelectorAll<HTMLElement>('[ngOption]'));
      expect(rendered.map((row) => row.textContent?.trim())).toEqual([
        ...DIRECTORY.map((a) => a.name),
        'Advanced search…',
        'Create…',
        'Edit…',
      ]);
      for (const row of rendered) {
        await press(fixture, input, 'ArrowDown');
        expect(activeRow()).toBe(row);
      }
      await press(fixture, input, 'ArrowDown'); // past the last: back to the first
      expect(activeRow()).toBe(rendered[0]);
    });

    it('a pick and a further keystroke in one task search the new text once, unaborted', async () => {
      const { fixture, host, input } = await setup();
      const search = manualSearch();
      host.search.set(search.fn);
      host.debounce.set(0);
      await settle(fixture);
      await type(fixture, input, 'Al');
      search.answer();
      await settle(fixture);
      pressNow(input, 'Enter'); // picks Alice Green: the popup closes
      typeNow(input, 'Bob'); // reopens it in the same task, on a new query
      // The reopen resets what the closed popup left behind, and that reset
      // must come before this keystroke's search, never on top of it.
      expect(search.calls.map((c) => c.query)).toEqual(['Al', 'Bob']);
      expect(search.calls[1].signal.aborted).toBe(false);
      search.answer();
      await settle(fixture);
      expect(optionRows().map((row) => row.textContent?.trim())).toEqual(['Bob Stone']);
      expect(activeRow()?.textContent?.trim()).toBe('Bob Stone');
    });

    it('an arrow pressed during an IME composition is left to the IME', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'Al');
      expect(activeRow()?.textContent?.trim()).toBe('Alice Green');
      // The IME's own candidate navigation: not consumed, no highlight move.
      const arrow = await press(fixture, input, 'ArrowDown', { isComposing: true });
      expect(arrow.defaultPrevented).toBe(false);
      expect(activeRow()?.textContent?.trim()).toBe('Alice Green');
    });
  });

  describe('resolution', () => {
    it('blur with a unique match auto-picks even when results arrive after the blur', async () => {
      const { fixture, host, input, outside } = await setup();
      const search = manualSearch();
      host.search.set(search.fn);
      await settle(fixture);
      await type(fixture, input, 'Alice Gr');
      outside.focus();
      await settle(fixture);
      expect(panel()).toBeNull(); // popup closes immediately
      expect(host.model().agentId).toBeNull();
      // The in-flight search is the resolution input — NOT aborted by the close.
      expect(search.calls[0].signal.aborted).toBe(false);
      search.answer();
      await settle(fixture);
      expect(host.model().agentId).toBe(3);
      expect(input.value).toBe('Alice Green');
      expect(errorText(fixture)).toBe(''); // no error flash
      expect(host.picks.at(-1)?.source).toBe('auto');
      expect(liveText(fixture)).toBe('Alice Green selected');
    });

    it('blur with an ambiguous match keeps the text, writes null, and shows the message', async () => {
      const { fixture, host, input, outside } = await setup();
      host.search.set(syncSearch().fn);
      host.model.set({ agentId: 5 });
      host.displayWith.set((id) => DIRECTORY.find((a) => a.id === id)?.name ?? null);
      await settle(fixture);
      await type(fixture, input, 'Adam Brown');
      outside.focus();
      await settle(fixture);
      expect(host.model().agentId).toBeNull();
      expect(input.value).toBe('Adam Brown');
      expect(errorText(fixture)).toBe('‘Adam Brown’ matches more than one item');
    });

    it('blur with no match keeps the text, writes null, and shows the no-match message', async () => {
      const { fixture, host, input, outside } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'Zebra');
      outside.focus();
      await settle(fixture);
      expect(host.model().agentId).toBeNull();
      expect(input.value).toBe('Zebra');
      expect(errorText(fixture)).toBe('No match for ‘Zebra’');
    });

    it('a query in progress never shows a message, even once the field is touched', async () => {
      const { fixture, host, input, outside } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      // A real departure on unresolvable text reports — that is a mistake.
      await type(fixture, input, 'Zebra');
      outside.focus();
      await settle(fixture);
      expect(errorText(fixture)).toBe('No match for ‘Zebra’');

      // Resuming the edit clears it: half-typed text is a query in
      // progress, not a mistake, and the field is now touched forever.
      await type(fixture, input, 'Alic');
      expect(errorText(fixture)).toBe('');
      expect(input.getAttribute('aria-invalid')).toBeNull();
      // The form still cannot be saved on it, displayed or not.
      expect(host.f.agentId().invalid()).toBe(true);

      // Completing the pick clears the invalidity too.
      await type(fixture, input, 'Alice');
      await settle(fixture);
      await press(fixture, input, 'Enter');
      expect(host.model().agentId).toBe(3);
      expect(host.f.agentId().invalid()).toBe(false);
      expect(errorText(fixture)).toBe('');
    });

    it('a failed resolution shows the search-failed message and keeps the text', async () => {
      const { fixture, host, input, outside } = await setup();
      const search = manualSearch();
      host.search.set(search.fn);
      await settle(fixture);
      await type(fixture, input, 'Alice');
      outside.focus();
      await settle(fixture);
      search.responders[0].reject(new Error('offline'));
      await settle(fixture);
      expect(host.model().agentId).toBeNull();
      expect(input.value).toBe('Alice');
      expect(errorText(fixture)).toBe('Search failed');
    });

    it('the field is invalid and pending during resolution, so a racing submit is blocked', async () => {
      const { fixture, host, input, outside } = await setup();
      const search = manualSearch();
      host.search.set(search.fn);
      await settle(fixture);
      await type(fixture, input, 'Alice Gr');
      // Unresolved text: invalid from the first divergent keystroke.
      expect(host.f.agentId().invalid()).toBe(true);
      outside.focus();
      await settle(fixture);
      expect(host.f.agentId().invalid()).toBe(true);
      // While resolving, the field spinner shows and the error stays held.
      expect(fixture.nativeElement.querySelector('.tm-form-field__spinner')).not.toBeNull();
      expect(errorText(fixture)).toBe('');
      search.answer();
      await settle(fixture);
      expect(host.f.agentId().invalid()).toBe(false);
      expect(host.model().agentId).toBe(3);
    });

    it('Enter while results are loading resolves with focus retained', async () => {
      const { fixture, host, input } = await setup();
      const search = manualSearch();
      host.search.set(search.fn);
      await settle(fixture);
      await type(fixture, input, 'Alice Gr');
      await press(fixture, input, 'Enter');
      expect(document.activeElement).toBe(input);
      search.answer();
      await settle(fixture);
      expect(host.model().agentId).toBe(3);
      expect(input.value).toBe('Alice Green');
      expect(panel()).toBeNull();
    });

    it('Enter on a fresh empty typed set fails fast; the popup stays open for recovery', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.createPage.set(pageOf(FakePage));
      await settle(fixture);
      await type(fixture, input, 'Zebra');
      await settle(fixture);
      // A fresh empty set highlights nothing — footer rows are never the
      // auto-highlight target.
      expect(activeRow()).toBeNull();
      await press(fixture, input, 'Enter');
      expect(host.model().agentId).toBeNull();
      expect(panel()).not.toBeNull();
      expect(actionRows().length).toBeGreaterThan(0);
      expect(errorText(fixture)).toBe('No match for ‘Zebra’');
    });

    it('a pristine blur is a no-op with no request; an empty blur commits null', async () => {
      const { fixture, host, input, outside } = await setup();
      const search = syncSearch();
      host.search.set(search.fn);
      host.displayWith.set((id) => DIRECTORY.find((a) => a.id === id)?.name ?? null);
      host.model.set({ agentId: 5 });
      await settle(fixture);
      input.focus();
      outside.focus();
      await settle(fixture);
      expect(search.calls).toHaveLength(0);
      expect(host.model().agentId).toBe(5);
      // Clearing the text then leaving commits null.
      await type(fixture, input, '');
      outside.focus();
      await settle(fixture);
      expect(host.model().agentId).toBeNull();
      expect(input.value).toBe('');
      expect(errorText(fixture)).toBe('');
    });

    it('refocusing and editing supersedes a pending resolution', async () => {
      const { fixture, host, input, outside } = await setup();
      const search = manualSearch();
      host.search.set(search.fn);
      host.debounce.set(0);
      await settle(fixture);
      await type(fixture, input, 'Alice Gr');
      outside.focus();
      await settle(fixture);
      await type(fixture, input, 'Bob');
      // The old response lands anyway — discarded; no auto-pick of Alice.
      search.answer(0);
      await settle(fixture);
      expect(host.model().agentId).toBeNull();
      expect(input.value).toBe('Bob');
      search.answer(1);
      await settle(fixture);
      expect(optionRows().map((r) => r.textContent?.trim())).toEqual(['Bob Stone']);
    });

    it('a display-context tick during a pending resolution never clobbers the unresolved text', async () => {
      const { fixture, host, input, outside } = await setup();
      const search = manualSearch();
      host.search.set(search.fn);
      const cacheVersion = signal(0);
      host.displayWith.set((id) => {
        cacheVersion(); // an entity cache the display closure reads
        return DIRECTORY.find((a) => a.id === id)?.name ?? null;
      });
      host.model.set({ agentId: 5 });
      await settle(fixture);
      expect(input.value).toBe('Bob Stone');
      await type(fixture, input, 'Alice Gr');
      outside.focus(); // the resolution is now pending over the OLD id
      await settle(fixture);
      cacheVersion.set(1); // a cache warm / locale tick mid-window
      await settle(fixture);
      // The user's unresolved text and the submit block both survive.
      expect(input.value).toBe('Alice Gr');
      expect(host.f.agentId().invalid()).toBe(true);
      search.answer();
      await settle(fixture);
      expect(host.model().agentId).toBe(3);
      expect(input.value).toBe('Alice Green');
    });

    it('Enter-while-loading is not superseded by its own trailing coalesced query', async () => {
      const { fixture, host, input } = await setup(); // default 50ms window
      const search = manualSearch();
      host.search.set(search.fn);
      await settle(fixture);
      input.focus();
      input.value = 'Alice';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.value = 'Alice Gr';
      input.dispatchEvent(new Event('input', { bubbles: true })); // coalesces
      await fixture.whenStable();
      await press(fixture, input, 'Enter'); // resolution owns 'Alice Gr' now
      await sleep(80); // past the (cancelled) trailing window
      expect(search.calls.map((c) => c.query)).toEqual(['Alice', 'Alice Gr']);
      search.answer(1);
      await settle(fixture);
      expect(host.model().agentId).toBe(3);
      expect(input.value).toBe('Alice Green');
      // The pending state cleared — no stuck field spinner.
      expect(fixture.nativeElement.querySelector('.tm-form-field__spinner')).toBeNull();
    });

    it('a failed Enter resolution leaves the popup on the fetched candidates, never the spinner', async () => {
      const { fixture, host, input } = await setup();
      const search = manualSearch();
      host.search.set(search.fn);
      host.debounce.set(0);
      await settle(fixture);
      await type(fixture, input, 'Adam Brown');
      await press(fixture, input, 'Enter'); // resolves against the in-flight request
      search.answer();
      await settle(fixture);
      expect(errorText(fixture)).toBe('‘Adam Brown’ matches more than one item');
      expect(panel()).not.toBeNull();
      // The two candidates render as the recovery surface; no eternal spinner.
      expect(optionRows()).toHaveLength(2);
      expect(document.querySelector('.tm-entity-picker__status tm-spinner')).toBeNull();
    });

    it('Enter with cleared text commits the empty value', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.displayWith.set((id) => DIRECTORY.find((a) => a.id === id)?.name ?? null);
      host.model.set({ agentId: 5 });
      await settle(fixture);
      await type(fixture, input, '');
      await press(fixture, input, 'Enter');
      expect(host.model().agentId).toBeNull();
      expect(input.value).toBe('');
      expect(panel()).toBeNull();
      expect(errorText(fixture)).toBe('');
    });

    it('reopening the dropdown supersedes a pending resolution instead of failing it', async () => {
      const { fixture, host, input, outside } = await setup();
      // An abort-HONORING source: reopening aborts the request the pending
      // resolution awaits — that abort must read as supersession, never as
      // a search failure that nulls the committed value.
      const responders: Deferred<TmEntitySearchResult<Agent>>[] = [];
      host.search.set((query, signal) => {
        const d = deferred<TmEntitySearchResult<Agent>>();
        responders.push(d);
        signal.addEventListener('abort', () => d.reject(new Error('aborted')));
        return d.promise;
      });
      host.displayWith.set((id) => DIRECTORY.find((a) => a.id === id)?.name ?? null);
      host.model.set({ agentId: 5 });
      await settle(fixture);
      await type(fixture, input, 'Alice Gr'); // request 0 in flight
      outside.focus(); // blur → the resolution awaits request 0
      await settle(fixture);
      input.focus();
      input.dispatchEvent(new MouseEvent('click', { bubbles: true })); // reopen
      await settle(fixture);
      await settle(fixture);
      // The committed value survives, and the aborted request never reads
      // as a failure. (The generic unresolved-text error may legitimately
      // show — the field is touched with a typed query.)
      expect(host.model().agentId).toBe(5);
      expect(errorText(fixture)).not.toContain('Search failed');
      expect(errorText(fixture)).not.toContain('No match');
      // The reopened search is LIVE while the superseded resolution's
      // continuation lands. The stranded-spinner repair must recognize that
      // the loading state on screen — same query, same text — belongs to
      // the new request and leave it alone.
      expect(panel()?.querySelector('.tm-entity-picker__status tm-spinner')).not.toBeNull();
      // The fresh search proceeds normally.
      responders[1].resolve(filterAgents('Alice Gr'));
      await settle(fixture);
      expect(optionRows()).toHaveLength(1);
    });

    it('Enter while loading, then leaving, still resolves — the second commit reuses the first request', async () => {
      // The first gesture's resolution ADOPTS the in-flight search as its
      // input. The second must not abort what it is itself about to await.
      const { fixture, host, input, outside } = await setup();
      // An abort-HONORING source: the whole point is that an abort here is
      // not a discard, it kills the answer both gestures are waiting for.
      const responders: Deferred<TmEntitySearchResult<Agent>>[] = [];
      host.search.set((query, signal) => {
        const d = deferred<TmEntitySearchResult<Agent>>();
        responders.push(d);
        signal.addEventListener('abort', () => d.reject(new Error('aborted')));
        return d.promise;
      });
      host.displayWith.set((id) => DIRECTORY.find((a) => a.id === id)?.name ?? null);
      await settle(fixture);
      await type(fixture, input, 'Alice Gr');
      await press(fixture, input, 'Enter'); // resolve #1: adopts request 0
      outside.focus(); // resolve #2: reuses request 0
      await settle(fixture);
      responders[0].resolve(filterAgents('Alice Gr'));
      await settle(fixture);
      expect(host.model().agentId).toBe(3);
      expect(errorText(fixture)).toBe('');
      expect(responders).toHaveLength(1); // and it cost ONE round trip
    });

    it('closing the popup before the answer lands leaves the NEXT open clean', async () => {
      // Enter-while-loading keeps the popup open, so the outcome is painted
      // into it — but the user can still close it first, and a status
      // written into a closed popup survives into the next open, which then
      // shows a stale failure and never searches (the initial search only
      // runs from the idle state).
      const { fixture, host, input } = await setup();
      const search = manualSearch();
      host.search.set(search.fn);
      await settle(fixture);
      await type(fixture, input, 'Alice Gr');
      await press(fixture, input, 'Enter');
      await press(fixture, input, 'Escape');
      expect(panel()).toBeNull();
      search.responders[0].reject(new Error('boom'));
      await settle(fixture);
      await settle(fixture);

      input.focus();
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      expect(panel()).not.toBeNull();
      expect(panel()?.textContent).not.toContain('Search failed');
      expect(search.calls).toHaveLength(2); // the reopen ran its own browse
    });

    it('a superseder that issues no search of its own still clears the stranded spinner', async () => {
      // The other half of the repair: an external value write supersedes the
      // resolution without starting anything, so nothing else would ever
      // resolve the spinner it leaves behind.
      const { fixture, host, input } = await setup();
      const search = manualSearch();
      host.search.set(search.fn);
      host.displayWith.set((id) => DIRECTORY.find((a) => a.id === id)?.name ?? null);
      await settle(fixture);
      await type(fixture, input, 'Alice Gr');
      await press(fixture, input, 'Enter'); // Enter-while-loading: resolve, popup stays open
      expect(panel()?.querySelector('.tm-entity-picker__status tm-spinner')).not.toBeNull();
      host.model.set({ agentId: 4 }); // external write supersedes it
      await settle(fixture);
      search.responders[0].resolve(filterAgents('Alice Gr'));
      await settle(fixture);
      expect(host.model().agentId).toBe(4);
      expect(panel()?.querySelector('.tm-entity-picker__status tm-spinner') ?? null).toBeNull();
    });

    it('focus landing inside the panel is handed straight back to the input', async () => {
      // The activedescendant model keeps DOM focus on the input. A press
      // that misses every row (the listbox padding, the scroll gutter) or a
      // programmatic move would otherwise park focus on the listbox, which
      // aria counts as "the widget still has focus" — leaving the popup
      // open above an input that no longer receives keystrokes.
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.displayWith.set((id) => DIRECTORY.find((a) => a.id === id)?.name ?? null);
      await settle(fixture);
      await type(fixture, input, 'Alice Gr');
      const listbox = panel()?.querySelector('.tm-entity-picker__listbox') as HTMLElement;
      expect(listbox.tabIndex).toBe(-1);
      listbox.focus();
      await settle(fixture);
      expect(document.activeElement).toBe(input);
      expect(panel()).not.toBeNull();
      // …and the typing that happened BEFORE the bounce is still remembered:
      // handing focus back is not a fresh visit, so leaving now still
      // resolves what was typed.
      input.blur();
      await settle(fixture);
      expect(host.model().agentId).toBe(3);
    });

    it('destroy supersedes a pending resolution and aborts its request', async () => {
      const { fixture, host, input, outside } = await setup();
      const search = manualSearch();
      host.search.set(search.fn);
      await settle(fixture);
      await type(fixture, input, 'Alice Gr');
      outside.focus();
      await settle(fixture);
      fixture.destroy();
      expect(search.calls[0].signal.aborted).toBe(true);
      // A late answer from a consumer ignoring the signal must be inert:
      // the resolution's continuation runs on a torn-down component, and it
      // must neither throw nor write the model it no longer owns.
      search.responders[0].resolve(filterAgents('Alice Gr'));
      await sleep(10);
      expect(host.model().agentId).toBeNull();
      expect(host.picks).toHaveLength(0);
    });

    it('a pick survives a display context that moves before the user leaves', async () => {
      // The recommended pattern: the host warms a store from `picked`, so
      // `displayWith` starts formatting the picked id differently from the
      // row label it was picked BY. Nothing the user did changed, but the
      // pristine test compares against the CURRENT display text and fails —
      // and the text they are looking at is the picker's own.
      const { fixture, host, input, outside } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'Adam');
      expect(optionRows()).toHaveLength(2); // 'Adam Brown' twice: re-resolving is ambiguous
      optionRows()[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      expect(host.model().agentId).toBe(1);

      host.displayWith.set((id) => (id === 1 ? 'A-001 — Adam Brown' : null));
      await settle(fixture);
      expect(input.value).toBe('Adam Brown'); // the focused field is not rewritten

      outside.focus();
      await settle(fixture);
      expect(host.model().agentId).toBe(1); // survived
      expect(host.picks).toHaveLength(1); // ONE gesture, ONE picked
      expect(errorText(fixture)).toBe('');
    });

    it('a blur failure does not paint or announce into a popup that is leaving', async () => {
      // The status area belongs to a popup the user can still see. A
      // departure closes it, so painting and announcing there duplicates the
      // field's own error into a surface nobody is looking at — and the
      // popup is still technically open at that instant, because aria's
      // close-on-blur effect has not flushed yet.
      const { fixture, host, input, outside } = await setup();
      const search = manualSearch();
      host.search.set(search.fn);
      await settle(fixture);
      await type(fixture, input, 'Alice Gr');
      const announcedBefore = liveText(fixture);
      expect(panel()).not.toBeNull();

      outside.focus(); // the blur resolution adopts request 0…
      search.responders[0].reject(new Error('boom')); // …which fails in the SAME task
      await settle(fixture);
      await settle(fixture);
      expect(errorText(fixture)).toContain('Search failed'); // the field reports it
      expect(liveText(fixture)).toBe(announcedBefore); // the picker does not
    });

    it('a pick that was later cleared cannot be resurrected by re-typing its label', async () => {
      // The canonical-text pin says "this exact string IS that value". A
      // fail-fast Enter then writes null through the parse, and the parse's
      // own self-write marker stops the echo guard from retiring the pin —
      // so nothing but the reformat effect can, and it must, on every path.
      // Otherwise re-typing the old label rebinds it to the old id with no
      // search, no ambiguity check, and no `picked`.
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.displayWith.set((id) => DIRECTORY.find((a) => a.id === id)?.name ?? null);
      await settle(fixture);
      await type(fixture, input, 'Adam Brown');
      await press(fixture, input, 'Enter'); // 'Adam Brown' names two: highlight #1 commits
      expect(host.model().agentId).toBe(1);

      await type(fixture, input, 'Zed');
      await press(fixture, input, 'Enter'); // fail fast: no match, model → null, focus kept
      expect(host.model().agentId).toBeNull();

      await type(fixture, input, 'Adam Brown'); // the old pin's exact text
      expect(host.model().agentId).toBeNull(); // still null — nothing was picked
      expect(host.picks).toHaveLength(1);
    });

    it('every supersession ABORTS the resolution request, not just discards its answer', async () => {
      // The consumer is promised a signal that fires when the request is
      // superseded — a discard the consumer never hears about still costs
      // them the round trip they were told they could cancel.
      const paths: readonly {
        name: string;
        act: (ctx: Awaited<ReturnType<typeof setup>>) => Promise<void>;
      }[] = [
        {
          name: 'resuming the edit',
          act: async ({ fixture, input }) => {
            await type(fixture, input, 'Alice Green');
          },
        },
        {
          name: 'an external value write',
          act: async ({ fixture, host }) => {
            host.model.set({ agentId: 4 });
            await settle(fixture);
          },
        },
        {
          name: 'launching a modal page',
          act: async ({ fixture, host }) => {
            host.advancedPage.set(pageOf(FakePage));
            await settle(fixture);
            (
              fixture.nativeElement.querySelector(
                '.tm-entity-picker__magnifier',
              ) as HTMLButtonElement
            ).click();
            await settle(fixture);
          },
        },
      ];
      for (const path of paths) {
        TestBed.resetTestingModule(); // each path gets its own fixture
        const ctx = await setup();
        const search = manualSearch();
        ctx.host.search.set(search.fn);
        await settle(ctx.fixture);
        await type(ctx.fixture, ctx.input, 'Alice Gr');
        ctx.outside.focus(); // blur → a resolution now owns request 0
        await settle(ctx.fixture);
        await path.act(ctx);
        expect(search.calls[0].signal.aborted, path.name).toBe(true);
        ctx.fixture.destroy();
      }
    });

    it('an external value write supersedes a pending resolution', async () => {
      const { fixture, host, input, outside } = await setup();
      const search = manualSearch();
      host.search.set(search.fn);
      host.displayWith.set((id) => DIRECTORY.find((a) => a.id === id)?.name ?? null);
      await settle(fixture);
      await type(fixture, input, 'Alice Gr');
      outside.focus();
      await settle(fixture);
      host.model.set({ agentId: 6 });
      await settle(fixture);
      search.answer();
      await settle(fixture);
      expect(host.model().agentId).toBe(6);
      expect(input.value).toBe('Carol White');
      expect(errorText(fixture)).toBe('');
    });
  });

  describe('committed-value display', () => {
    it('displayWith wins, the pick memo covers the gap, String(id) is the last resort', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      // No displayWith: an external write has no memo — String(id), with
      // the dev warning naming the missing input.
      host.model.set({ agentId: 4 });
      await settle(fixture);
      expect(input.value).toBe('4');
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('displayWith'));
      warn.mockRestore();
      // A pick memoizes its label.
      await type(fixture, input, 'Alice');
      await settle(fixture);
      await press(fixture, input, 'Enter');
      expect(input.value).toBe('Alice Green');
      // displayWith beats the memo — the reformat applies while unfocused
      // (while focused, the user's text always wins).
      (document.activeElement as HTMLElement).blur();
      await settle(fixture);
      host.displayWith.set(() => 'Overridden');
      await settle(fixture);
      expect(input.value).toBe('Overridden');
    });

    it('a bound displayWith that answers null is loading: String(id) until it answers, with no warning', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { fixture, host, input } = await setup();
      const label = signal<string | null>(null);
      host.displayWith.set(() => label());
      host.model.set({ agentId: 4 });
      await settle(fixture);
      expect(input.value).toBe('4');
      label.set('Dan Brown');
      await settle(fixture);
      expect(input.value).toBe('Dan Brown');
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });

    it('a live locale switch re-renders a KEPT resolution error in the new language', async () => {
      // A minimal Arabic table registered directly (importing the real
      // @tellma/locale-ar package across projects breaks the unit-test
      // builder's program construction); the full pack's live switch is
      // covered by the e2e battery, and its key parity by its own suite.
      const { fixture, host, input, outside } = await setup();
      const transloco = TestBed.inject(TranslocoService);
      transloco.setTranslation(
        { tmUi: { entityPicker: { errors: { noMatch: 'لا يوجد تطابق مع «{text}»' } } } },
        'ar',
        { merge: true },
      );
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'Zebra');
      outside.focus();
      await settle(fixture);
      expect(errorText(fixture)).toBe('No match for ‘Zebra’');

      transloco.setActiveLang('ar');
      await settle(fixture);
      // The text and the null model are KEPT; the message re-renders in Arabic.
      expect(input.value).toBe('Zebra');
      expect(host.model().agentId).toBeNull();
      expect(errorText(fixture)).toContain('لا يوجد تطابق');
      expect(errorText(fixture)).toContain('Zebra');
    });

    it('a live displayWith switch re-renders the committed text with the model untouched', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      const lang = signal<'en' | 'ar'>('en');
      host.displayWith.set((id) => (lang() === 'en' ? `Agent ${id}` : `وكيل ${id}`));
      host.model.set({ agentId: 5 });
      await settle(fixture);
      expect(input.value).toBe('Agent 5');
      lang.set('ar');
      await settle(fixture);
      expect(input.value).toBe('وكيل 5');
      expect(host.model().agentId).toBe(5);
    });
  });

  describe('two-line rows & label parts', () => {
    // The tokens stylesheet is not part of the unit environment: pin the
    // two row heights so the geometry assertions resolve real lengths.
    beforeEach(() => {
      document.documentElement.style.setProperty('--field-option-height', '32px');
      document.documentElement.style.setProperty('--entity-picker-option-height-2line', '42px');
    });
    afterEach(() => {
      document.documentElement.style.removeProperty('--field-option-height');
      document.documentElement.style.removeProperty('--entity-picker-option-height-2line');
    });

    /** The label line of a row. */
    function labelLine(row: HTMLElement): HTMLElement {
      return row.querySelector('.tm-entity-picker__option-label') as HTMLElement;
    }

    /**
     * A row's visible label text: the label line's text and runs, without
     * the hidden separator (and without the template's anchor comments).
     */
    function visibleLabel(row: HTMLElement): string {
      return Array.from(labelLine(row).childNodes)
        .filter((node) =>
          node instanceof HTMLElement
            ? !node.matches('.tm-entity-picker__option-separator')
            : node.nodeType === Node.TEXT_NODE,
        )
        .map((node) => node.textContent ?? '')
        .join('')
        .trim();
    }

    /** A row's rendered block size, in px. */
    function heightOf(row: HTMLElement): number {
      return row.getBoundingClientRect().height;
    }

    /** Bidirectional control characters: none may reach the rendered text. */
    const BIDI_CONTROLS = /[؜‎‏‪-‮⁦-⁩]/;

    it('unbound, every row is one line with its label in one <bdi>', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.createPage.set(pageOf(FakePage));
      await settle(fixture);
      await type(fixture, input, 'Al');
      const rows = optionRows();
      expect(rows.length).toBe(2);
      for (const row of rows) {
        expect(row.classList.contains('tm-entity-picker__option--two-line')).toBe(false);
        expect(row.querySelector('.tm-entity-picker__option-description')).toBeNull();
        expect(row.querySelector('.tm-entity-picker__option-separator')).toBeNull();
        expect(labelLine(row).querySelectorAll(':scope > bdi').length).toBe(1);
        expect(heightOf(row)).toBe(32);
      }
      expect(rows.map((row) => labelLine(row).textContent?.trim())).toEqual([
        'Alice Green',
        'Alan Grey',
      ]);
    });

    it('with a description bound, every result row takes the one two-line height, a null description included', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.createPage.set(pageOf(FakePage));
      host.itemDescription.set((agent) => (agent.id === 4 ? null : `Branch ${agent.id}`));
      await settle(fixture);
      await type(fixture, input, 'Al');
      const rows = optionRows();
      expect(rows.length).toBe(2);
      for (const row of rows) {
        expect(row.classList.contains('tm-entity-picker__option--two-line')).toBe(true);
        expect(heightOf(row)).toBe(42);
      }
      // Alice has a description, in its own isolated run; Alan's is null
      // and keeps its (empty) line.
      const [alice, alan] = rows;
      expect(alice.querySelector('.tm-entity-picker__option-description > bdi')?.textContent).toBe(
        'Branch 3',
      );
      expect(alan.querySelector('.tm-entity-picker__option-description')?.textContent).toBe('');
      // The labels sit at the same offset in both rows.
      expect(labelLine(alice).getBoundingClientRect().top - alice.getBoundingClientRect().top).toBe(
        labelLine(alan).getBoundingClientRect().top - alan.getBoundingClientRect().top,
      );
      // The footer row keeps the one-line height.
      expect(actionRows().map(heightOf)).toEqual([32]);

      // A result set without a single description keeps the same height:
      // the panel never re-measures between queries.
      await type(fixture, input, 'Alan');
      expect(optionRows().map(heightOf)).toEqual([42]);
    });

    it('names a described row "label, description" and an undescribed row by its label', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.itemDescription.set((agent) => (agent.id === 4 ? null : `Branch ${agent.id}`));
      await settle(fixture);
      await type(fixture, input, 'Al');
      await expect
        .element(page.getByRole('option', { name: 'Alice Green, Branch 3', exact: true }))
        .toBeInTheDocument();
      await expect
        .element(page.getByRole('option', { name: 'Alan Grey', exact: true }))
        .toBeInTheDocument();
      // The separator is heard, not seen: the visible label line carries
      // the label alone.
      expect(optionRows().map(visibleLabel)).toEqual(['Alice Green', 'Alan Grey']);
    });

    it('draws each label part in its own <bdi>, joined by plain " - ", and commits itemLabel', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.itemLabel.set((agent) => `A-${agent.id} - ${agent.name}`);
      host.itemLabelParts.set((agent) => [`A-${agent.id}`, agent.name]);
      await settle(fixture);
      await type(fixture, input, 'Al');
      const [alice] = optionRows();
      const runs = Array.from(labelLine(alice).querySelectorAll(':scope > bdi'));
      expect(runs.map((run) => run.textContent)).toEqual(['A-3', 'Alice Green']);
      // The joined text is itemLabel exactly, with no bidi control characters.
      expect(visibleLabel(alice)).toBe('A-3 - Alice Green');
      expect(BIDI_CONTROLS.test(labelLine(alice).textContent ?? '')).toBe(false);
      await expect
        .element(page.getByRole('option', { name: 'A-3 - Alice Green', exact: true }))
        .toBeInTheDocument();
      alice.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      expect(host.model().agentId).toBe(3);
      expect(input.value).toBe('A-3 - Alice Green');
    });

    it('null or empty label parts draw itemLabel as one <bdi>', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.itemLabelParts.set((agent) => (agent.id === 3 ? null : []));
      await settle(fixture);
      await type(fixture, input, 'Al');
      for (const row of optionRows()) {
        expect(labelLine(row).querySelectorAll(':scope > bdi').length).toBe(1);
      }
      expect(optionRows().map(visibleLabel)).toEqual(['Alice Green', 'Alan Grey']);
    });

    it('label parts that do not join to itemLabel are ignored, with one development warning', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      try {
        const { fixture, host, input } = await setup();
        host.search.set(syncSearch().fn);
        // A stale code: the parts no longer spell the label.
        host.itemLabel.set((agent) => `A-${agent.id} - ${agent.name}`);
        host.itemLabelParts.set((agent) => [`B-${agent.id}`, agent.name]);
        await settle(fixture);
        await type(fixture, input, 'Al');
        for (const row of optionRows()) {
          expect(labelLine(row).querySelectorAll(':scope > bdi').length).toBe(1);
        }
        expect(optionRows().map(visibleLabel)).toEqual(['A-3 - Alice Green', 'A-4 - Alan Grey']);
        await expect
          .element(page.getByRole('option', { name: 'A-3 - Alice Green', exact: true }))
          .toBeInTheDocument();
        const drift = warn.mock.calls.filter((call) => String(call[0]).includes('itemLabelParts'));
        expect(drift.length).toBe(1);
      } finally {
        warn.mockRestore();
      }
    });

    it('re-renders the open rows in place when the description binding changes', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.itemDescription.set((agent) => `Branch ${agent.id}`);
      await settle(fixture);
      await type(fixture, input, 'Al');
      expect(optionRows().map(heightOf)).toEqual([42, 42]);
      host.itemDescription.set(undefined);
      await settle(fixture);
      expect(optionRows().map(heightOf)).toEqual([32, 32]);
      expect(document.querySelector('.tm-entity-picker__option-description')).toBeNull();
    });

    it('the harness reads a row label, its parts and its description', async () => {
      const { fixture, host } = await setup();
      host.search.set(syncSearch().fn);
      host.itemLabel.set((agent) => `A-${agent.id} - ${agent.name}`);
      host.itemLabelParts.set((agent) => [`A-${agent.id}`, agent.name]);
      host.itemDescription.set((agent) => (agent.id === 4 ? null : `Branch ${agent.id}`));
      await settle(fixture);
      const loader = TestbedHarnessEnvironment.loader(fixture);
      const picker = await loader.getHarness(TmEntityPickerHarness);
      await picker.typeQuery('Al');
      await settle(fixture);
      const [alice, alan] = await picker.getOptions();
      expect(await alice.getText()).toBe('A-3 - Alice Green');
      expect(await alice.getLabelParts()).toEqual(['A-3', 'Alice Green']);
      expect(await alice.getDescription()).toBe('Branch 3');
      expect(await alan.getDescription()).toBeNull();
      expect(await picker.getOptionLabels()).toEqual(['A-3 - Alice Green', 'A-4 - Alan Grey']);
    });
  });

  describe('footer rows & modals', () => {
    it('renders footer rows by configuration, Edit… only while a value is committed', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.advancedPage.set(pageOf(FakePage));
      host.createPage.set(pageOf(FakePage));
      host.editPage.set(pageOf(FakePage));
      await settle(fixture);
      input.focus();
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      expect(actionRows().map((r) => r.textContent?.trim())).toEqual([
        'Advanced search…',
        'Create…',
      ]);
      host.model.set({ agentId: 5 });
      await settle(fixture);
      expect(actionRows().map((r) => r.textContent?.trim())).toEqual([
        'Advanced search…',
        'Create…',
        'Edit…',
      ]);
      // Footer rows are real options inside the listbox.
      expect(actionRows().every((r) => r.getAttribute('role') === 'option')).toBe(true);
    });

    it('the object page form overrides the default size and title', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.advancedPage.set(
        pageOf({ component: FakePage, size: 'sm', title: 'Find an agent' }),
      );
      await settle(fixture);
      await type(fixture, input, 'Ali');
      (
        fixture.nativeElement.querySelector('.tm-entity-picker__magnifier') as HTMLButtonElement
      ).click();
      await settle(fixture);
      // 'sm' instead of advanced search's 'lg' default, and the page's own
      // title instead of the localized one.
      expect(document.querySelector('.tm-modal-panel--lg')).toBeNull();
      const pane = document.querySelector('.tm-modal-panel--sm') as HTMLElement;
      expect(pane).not.toBeNull();
      expect(pane.textContent).toContain('Find an agent');
      expect(pane.textContent).not.toContain('Advanced search');
      (document.querySelector('[data-testid="page-close"]') as HTMLButtonElement).click();
      await settle(fixture);
    });

    it('the object form context reaches the advanced-search, create and edit pages untouched', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      const advancedContext = { entity: 'acme.Agent', page: 'search' };
      const createContext = { entity: 'acme.Agent', page: 'create' };
      const editContext = { entity: 'acme.Agent', page: 'edit' };
      host.advancedPage.set(pageOf({ component: FakePage, context: advancedContext }));
      host.createPage.set(pageOf({ component: FakePage, context: createContext }));
      host.editPage.set(pageOf({ component: FakePage, context: editContext }));
      host.model.set({ agentId: 5 });
      await settle(fixture);

      /** Closes the open page with no result. */
      const closePage = async (): Promise<void> => {
        (document.querySelector('[data-testid="page-close"]') as HTMLButtonElement).click();
        await settle(fixture);
        await settle(fixture);
      };
      /** Opens the dropdown and activates the footer row with this caption. */
      const openFooterRow = async (caption: string): Promise<void> => {
        input.focus();
        input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await settle(fixture);
        actionRows()
          .find((row) => row.textContent?.includes(caption))
          ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await settle(fixture);
      };

      // Advanced search, from the magnifier: the very object, not a copy.
      (
        fixture.nativeElement.querySelector('.tm-entity-picker__magnifier') as HTMLButtonElement
      ).click();
      await settle(fixture);
      expect(lastPageData?.context).toBe(advancedContext);
      await closePage();

      await openFooterRow('Create…');
      expect(lastPageData?.context).toBe(createContext);
      await closePage();

      await openFooterRow('Edit…');
      expect(lastPageData?.context).toBe(editContext);
      expect(lastPageData?.id).toBe(5);
      await closePage();
    });

    it('the bare class form, and an object form without context, pass no context', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.advancedPage.set(pageOf(FakePage));
      host.createPage.set(pageOf({ component: FakePage, title: 'New agent' }));
      await settle(fixture);
      (
        fixture.nativeElement.querySelector('.tm-entity-picker__magnifier') as HTMLButtonElement
      ).click();
      await settle(fixture);
      expect(lastPageData).not.toBeNull();
      expect(Object.keys(lastPageData ?? {})).not.toContain('context');
      (document.querySelector('[data-testid="page-close"]') as HTMLButtonElement).click();
      await settle(fixture);
      await settle(fixture);
      lastPageData = null;
      input.focus();
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      actionRows()
        .find((row) => row.textContent?.includes('Create…'))
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      expect(lastPageData).not.toBeNull();
      expect(Object.keys(lastPageData ?? {})).not.toContain('context');
      (document.querySelector('[data-testid="page-close"]') as HTMLButtonElement).click();
      await settle(fixture);
    });

    it('a magnifier press from an UNFOCUSED picker returns focus to the input on dismissal', async () => {
      // The modal captures the focused element as its restore target, and
      // the magnifier suppresses its own focus transfer — so without an
      // explicit focus the target would be document.body and a dismissal
      // would leave the user outside the control.
      const { fixture, host, outside } = await setup();
      host.search.set(syncSearch().fn);
      host.advancedPage.set(pageOf(FakePage));
      await settle(fixture);
      outside.focus();
      (
        fixture.nativeElement.querySelector('.tm-entity-picker__magnifier') as HTMLButtonElement
      ).click();
      await settle(fixture);
      (document.querySelector('[data-testid="page-close"]') as HTMLButtonElement).click();
      await settle(fixture);
      await settle(fixture);
      expect(document.activeElement).toBe(
        fixture.nativeElement.querySelector('.tm-entity-picker__input'),
      );
    });

    it('an advanced-search pick applies, memoizes, focuses the input, and closes the loop', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.advancedPage.set(pageOf(FakePage));
      await settle(fixture);
      await type(fixture, input, 'Ali');
      const magnifier = fixture.nativeElement.querySelector(
        '.tm-entity-picker__magnifier',
      ) as HTMLButtonElement;
      magnifier.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      expect(panel()).toBeNull(); // the dropdown closed for the modal
      expect(lastPageData?.query).toBe('Ali');
      expect(lastPageData?.id).toBeUndefined();
      // Advanced search defaults to the large bucket with the localized title.
      const pane = document.querySelector('.tm-modal-panel--lg') as HTMLElement;
      expect(pane).not.toBeNull();
      expect(pane.textContent).toContain('Advanced search');
      (document.querySelector('[data-testid="page-pick"]') as HTMLButtonElement).click();
      await settle(fixture);
      await settle(fixture);
      expect(host.model().agentId).toBe(3);
      expect(input.value).toBe('Alice Green');
      expect(host.picks.at(-1)?.source).toBe('advanced');
      expect(host.picks.at(-1)?.item).toBe(DIRECTORY[2]);
      expect(document.activeElement).toBe(input);
    });

    it('the edit page receives the committed id, re-applies a renamed label, and close(null) clears', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.editPage.set(pageOf(FakePage));
      host.model.set({ agentId: 3 });
      host.displayWith.set(undefined);
      await settle(fixture);
      input.focus();
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      const editRow = actionRows().find((r) => r.textContent?.includes('Edit…'));
      editRow?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      expect(lastPageData?.id).toBe(3);
      // Edit defaults to the medium bucket with the localized title.
      const pane = document.querySelector('.tm-modal-panel--md') as HTMLElement;
      expect(pane).not.toBeNull();
      expect(pane.textContent).toContain('Edit');
      (document.querySelector('[data-testid="page-rename"]') as HTMLButtonElement).click();
      await settle(fixture);
      await settle(fixture);
      expect(host.model().agentId).toBe(3);
      expect(input.value).toBe('Alice G. (renamed)');
      // Round 2: the edit page deletes the entity.
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      actionRows()
        .find((r) => r.textContent?.includes('Edit…'))
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      (document.querySelector('[data-testid="page-null"]') as HTMLButtonElement).click();
      await settle(fixture);
      await settle(fixture);
      expect(host.model().agentId).toBeNull();
      expect(input.value).toBe('');
    });

    it('the magnifier press keeps focus in the input (its pointerdown is consumed)', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.advancedPage.set(pageOf(FakePage));
      await settle(fixture);
      input.focus();
      const magnifier = fixture.nativeElement.querySelector(
        '.tm-entity-picker__magnifier',
      ) as HTMLButtonElement;
      const press = new PointerEvent('pointerdown', { bubbles: true, cancelable: true });
      magnifier.dispatchEvent(press);
      expect(press.defaultPrevented).toBe(true); // focus never leaves the input
      expect(document.activeElement).toBe(input);
    });

    it('Esc and backdrop dismissals are no-ops; destroy closes an open modal', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.advancedPage.set(pageOf(FakePage));
      host.displayWith.set((id) => DIRECTORY.find((a) => a.id === id)?.name ?? null);
      host.model.set({ agentId: 5 });
      await settle(fixture);
      const magnifier = fixture.nativeElement.querySelector(
        '.tm-entity-picker__magnifier',
      ) as HTMLButtonElement;

      // Esc dismissal: everything survives untouched.
      magnifier.click();
      await settle(fixture);
      // CDK's overlay keyboard dispatcher listens on <body>.
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      await settle(fixture);
      await settle(fixture);
      expect(document.querySelector('[data-testid="page-pick"]')).toBeNull();
      expect(host.model().agentId).toBe(5);
      expect(input.value).toBe('Bob Stone');

      // Backdrop dismissal: same.
      magnifier.click();
      await settle(fixture);
      (document.querySelector('.cdk-overlay-backdrop') as HTMLElement).click();
      await settle(fixture);
      await settle(fixture);
      expect(document.querySelector('[data-testid="page-pick"]')).toBeNull();
      expect(host.model().agentId).toBe(5);

      // Destroy while the modal is open: the picker closes it on teardown.
      magnifier.click();
      await settle(fixture);
      expect(document.querySelector('[data-testid="page-pick"]')).not.toBeNull();
      fixture.destroy();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(document.querySelector('[data-testid="page-pick"]')).toBeNull();
    });

    it('every dismissal path is a strict no-op: text, value, and error state survive', async () => {
      const { fixture, host, input } = await setup();
      host.search.set(syncSearch().fn);
      host.createPage.set(pageOf(FakePage));
      await settle(fixture);
      await type(fixture, input, 'Zebra');
      await press(fixture, input, 'Enter'); // fail fast → error state
      expect(errorText(fixture)).toBe('No match for ‘Zebra’');
      // Arrow to the Create… row and open it.
      await press(fixture, input, 'ArrowDown');
      await press(fixture, input, 'Enter');
      await settle(fixture);
      expect(lastPageData?.query).toBe('Zebra');
      (document.querySelector('[data-testid="page-close"]') as HTMLButtonElement).click();
      await settle(fixture);
      await settle(fixture);
      expect(host.model().agentId).toBeNull();
      expect(input.value).toBe('Zebra');
      expect(errorText(fixture)).toBe('No match for ‘Zebra’');
    });
  });

  describe('emit mode', () => {
    /** The listbox element of the open panel. */
    function listbox(): HTMLElement | null {
      return document.querySelector('.tm-entity-picker__listbox');
    }

    /** The entity rows' labels, in order. */
    function rowLabels(): string[] {
      return optionRows().map((row) => row.textContent?.trim() ?? '');
    }

    /** The row labelled `label`. */
    function rowFor(label: string): HTMLElement {
      const row = optionRows().find((r) => r.textContent?.trim() === label);
      if (row === undefined) {
        throw new Error(`no row labelled ${label}`);
      }
      return row;
    }

    it('a list pick emits it, leaves the value null and the text empty, and stays open on the browse list', async () => {
      const { fixture, host, input } = await setup(EmitHost);
      const search = syncSearch();
      host.search.set(search.fn);
      await settle(fixture);
      await type(fixture, input, 'Al');
      rowFor('Alan Grey').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      expect(host.picks).toEqual([
        { id: 4, label: 'Alan Grey', item: DIRECTORY[3], source: 'list' },
      ]);
      expect(host.model().agentId).toBeNull();
      expect(input.value).toBe('');
      expect(document.activeElement).toBe(input);
      // Open on the browse list, with nothing highlighted and no error.
      expect(panel()).not.toBeNull();
      expect(input.getAttribute('aria-expanded')).toBe('true');
      expect(search.calls.at(-1)?.query).toBe('');
      expect(rowLabels()).toHaveLength(DIRECTORY.length);
      expect(activeRow()).toBeNull();
      expect(errorText(fixture)).toBe('');
      expect(host.f.agentId().invalid()).toBe(false);
    });

    it('a pick from the browse list keeps its rows and their highlight, at no second request', async () => {
      const { fixture, host, input } = await setup(EmitHost);
      const search = syncSearch();
      host.search.set(search.fn);
      await settle(fixture);
      input.focus();
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      await press(fixture, input, 'ArrowDown');
      await press(fixture, input, 'ArrowDown');
      const calls = search.calls.length;
      await press(fixture, input, 'Enter');
      expect(host.picks.map((p) => p.id)).toEqual([2]);
      expect(search.calls).toHaveLength(calls);
      expect(panel()).not.toBeNull();
      // The next row is one arrow away.
      await press(fixture, input, 'ArrowDown');
      await press(fixture, input, 'Enter');
      expect(host.picks.map((p) => p.id)).toEqual([2, 3]);
    });

    it('the browse list a pick re-opens on lands without a count announcement', async () => {
      const { fixture, host, input } = await setup(EmitHost);
      const search = manualSearch();
      host.search.set(search.fn);
      host.debounce.set(0);
      await settle(fixture);
      await type(fixture, input, 'Bob');
      search.answer();
      await settle(fixture);
      expect(liveText(fixture)).toBe('1 result');
      await press(fixture, input, 'Enter');
      expect(host.picks.map((p) => p.id)).toEqual([5]);
      search.answer(); // the browse list
      await settle(fixture);
      expect(rowLabels()).toHaveLength(DIRECTORY.length);
      expect(liveText(fixture)).toBe('1 result'); // unchanged: the host announces the pick
      // The user's own next query is announced again.
      await type(fixture, input, 'Al');
      search.answer();
      await settle(fixture);
      expect(liveText(fixture)).toBe('2 results');
    });

    it('chosen rows show the check in an aria-multiselectable listbox', async () => {
      const { fixture, host, input } = await setup(EmitHost);
      host.search.set(syncSearch().fn);
      host.chosen.set([3, 5]);
      await settle(fixture);
      input.focus();
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      expect(listbox()?.getAttribute('aria-multiselectable')).toBe('true');
      const selected = optionRows()
        .filter((row) => row.getAttribute('aria-selected') === 'true')
        .map((row) => row.textContent?.trim());
      expect(selected).toEqual(['Alice Green', 'Bob Stone']);
      host.chosen.set([5]);
      await settle(fixture);
      expect(rowFor('Alice Green').getAttribute('aria-selected')).toBe('false');
    });

    it('a pointer pick on a chosen row deselects it, and the panel stays open', async () => {
      const { fixture, host, input } = await setup(EmitHost);
      host.search.set(syncSearch().fn);
      host.chosen.set([3]);
      await settle(fixture);
      await type(fixture, input, 'Ali');
      rowFor('Alice Green').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      expect(host.deselects).toEqual([3]);
      expect(host.picks).toHaveLength(0);
      expect(input.value).toBe('');
      expect(panel()).not.toBeNull();
      expect(rowLabels()).toHaveLength(DIRECTORY.length);
    });

    it('Enter on a highlighted chosen row deselects it, and the panel stays open', async () => {
      const { fixture, host, input } = await setup(EmitHost);
      host.search.set(syncSearch().fn);
      host.chosen.set([5]);
      await settle(fixture);
      await type(fixture, input, 'Bob'); // the first row is highlighted
      await press(fixture, input, 'Enter');
      expect(host.deselects).toEqual([5]);
      expect(host.picks).toHaveLength(0);
      expect(input.value).toBe('');
      expect(panel()).not.toBeNull();
    });

    it('a host that refuses a pick leaves the row unchecked', async () => {
      const { fixture, host, input } = await setup(EmitHost);
      host.search.set(syncSearch().fn);
      await settle(fixture);
      input.focus();
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      rowFor('Bob Stone').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      expect(host.picks.map((p) => p.id)).toEqual([5]);
      // The host did not take it (chosen stays empty): no row is ticked.
      expect(optionRows().some((row) => row.getAttribute('aria-selected') === 'true')).toBe(false);
    });

    it('auto-resolution on departure that lands on a chosen id emits it and clears the text', async () => {
      const { fixture, host, input, outside } = await setup(EmitHost);
      host.search.set(syncSearch().fn);
      host.chosen.set([5]);
      await settle(fixture);
      await type(fixture, input, 'Bob');
      outside.focus();
      await settle(fixture);
      // A pick, never a deselect: the host keeps the chip it already has.
      expect(host.picks).toEqual([
        { id: 5, label: 'Bob Stone', item: DIRECTORY[4], source: 'auto' },
      ]);
      expect(host.deselects).toHaveLength(0);
      expect(input.value).toBe('');
      expect(panel()).toBeNull();
      expect(host.model().agentId).toBeNull();
      // The host announces its own outcome; the picker says nothing.
      expect(liveText(fixture)).not.toContain('selected');
    });

    it('a Tab commit that lands on a chosen id emits it, clears the text and closes', async () => {
      const { fixture, host, input } = await setup(EmitHost);
      host.search.set(syncSearch().fn);
      host.chosen.set([5]);
      await settle(fixture);
      await type(fixture, input, 'Bob');
      await press(fixture, input, 'Tab');
      expect(host.picks).toEqual([
        { id: 5, label: 'Bob Stone', item: DIRECTORY[4], source: 'list' },
      ]);
      expect(host.deselects).toHaveLength(0);
      expect(input.value).toBe('');
      expect(panel()).toBeNull();
    });

    it('an Enter commit that resolves while loading keeps the panel open on the browse list', async () => {
      const { fixture, host, input } = await setup(EmitHost);
      const search = manualSearch();
      host.search.set(search.fn);
      host.debounce.set(0);
      await settle(fixture);
      await type(fixture, input, 'Bob');
      await press(fixture, input, 'Enter'); // still loading: the answer decides
      search.answer(0);
      await settle(fixture);
      expect(host.picks.map((p) => [p.id, p.source])).toEqual([[5, 'auto']]);
      expect(input.value).toBe('');
      expect(panel()).not.toBeNull();
      expect(search.calls.at(-1)?.query).toBe('');
    });

    it('the panel stays open after a list or Enter commit and closes after a departure, Tab or create', async () => {
      const { fixture, host, input, outside } = await setup(EmitHost);
      host.search.set(syncSearch().fn);
      host.createPage.set(pageOf(FakePage));
      await settle(fixture);

      // List (pointer).
      await type(fixture, input, 'Al');
      rowFor('Alice Green').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      expect(panel()).not.toBeNull();

      // Enter.
      await type(fixture, input, 'Carol');
      await press(fixture, input, 'Enter');
      expect(panel()).not.toBeNull();

      // Tab.
      await type(fixture, input, 'Alan');
      await press(fixture, input, 'Tab');
      expect(panel()).toBeNull();

      // Departure.
      await type(fixture, input, 'Bob');
      outside.focus();
      await settle(fixture);
      expect(panel()).toBeNull();

      // Create.
      await type(fixture, input, 'Zed');
      actionRows()
        .find((row) => row.textContent?.includes('Create…'))
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      expect(lastPageData?.query).toBe('Zed');
      (document.querySelector('[data-testid="page-pick"]') as HTMLButtonElement).click();
      await settle(fixture);
      await settle(fixture);
      expect(panel()).toBeNull();
      expect(input.value).toBe('');
      expect(document.activeElement).toBe(input);

      expect(host.picks.map((p) => [p.id, p.source])).toEqual([
        [3, 'list'],
        [6, 'list'],
        [4, 'list'],
        [5, 'auto'],
        [3, 'create'],
      ]);
      expect(host.model().agentId).toBeNull();
    });

    it('a commit retires the answer settled for the old text', async () => {
      // A Tab commit from the browse list closes the popup with the browse
      // answer in hand. Re-opening must ask again: the answer described a
      // field the commit has since reset.
      const { fixture, host, input } = await setup(EmitHost);
      const search = syncSearch();
      host.search.set(search.fn);
      await settle(fixture);
      input.focus();
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      await press(fixture, input, 'ArrowDown');
      await press(fixture, input, 'Tab');
      expect(host.picks.map((p) => p.id)).toEqual([1]);
      expect(search.calls.map((c) => c.query)).toEqual(['']);
      input.focus();
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      expect(search.calls.map((c) => c.query)).toEqual(['', '']);
    });

    it('a failed resolution keeps the text and its error, as the single picker does', async () => {
      const { fixture, host, input, outside } = await setup(EmitHost);
      host.search.set(syncSearch().fn);
      await settle(fixture);
      await type(fixture, input, 'Adam');
      outside.focus();
      await settle(fixture);
      expect(host.picks).toHaveLength(0);
      expect(input.value).toBe('Adam');
      expect(errorText(fixture)).toContain('matches more than one');
    });

    it('never offers Edit…, never marks the input natively required, and draws the in-field input', async () => {
      const { fixture, host, input } = await setup(EmitHost);
      host.search.set(syncSearch().fn);
      host.editPage.set(pageOf(FakePage));
      await settle(fixture);
      await type(fixture, input, 'Bob');
      await press(fixture, input, 'Enter');
      expect(actionRows().map((r) => r.textContent?.trim())).not.toContain('Edit…');
      expect(input.required).toBe(false);
      expect(input.classList.contains('tm-input--in-field')).toBe(true);
    });

    it('the host notice renders under the rows, out of the accessibility tree', async () => {
      const { fixture, host, input } = await setup(EmitHost);
      host.search.set(syncSearch().fn);
      host.notice.set('You can choose up to 2');
      await settle(fixture);
      input.focus();
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle(fixture);
      const notice = document.querySelector('.tm-entity-picker__notice') as HTMLElement;
      expect(notice.textContent?.trim()).toBe('You can choose up to 2');
      expect(notice.getAttribute('aria-hidden')).toBe('true');
      host.notice.set(null);
      await settle(fixture);
      expect(document.querySelector('.tm-entity-picker__notice')).toBeNull();
    });

    it('advanced search opens on the chosen ids and the cap, and hands a whole selection to the host', async () => {
      const { fixture, host, input } = await setup(EmitHost);
      host.search.set(syncSearch().fn);
      host.advancedPage.set(pageOf(FakeMultiPage));
      host.chosen.set([3, 1]);
      host.maxItems.set(4);
      await settle(fixture);
      await type(fixture, input, 'Bo');
      (
        fixture.nativeElement.querySelector('.tm-entity-picker__magnifier') as HTMLButtonElement
      ).click();
      await settle(fixture);
      expect(lastPageData).toEqual({ query: 'Bo', multiple: true, ids: [3, 1], maxItems: 4 });
      (document.querySelector('[data-testid="page-set"]') as HTMLButtonElement).click();
      await settle(fixture);
      await settle(fixture);
      expect(host.multiPicks).toEqual([
        { ids: [5, 3], picks: [{ id: 3, label: 'Alice Green' }] },
      ]);
      expect(host.picks).toHaveLength(0);
      expect(input.value).toBe('');
      expect(document.activeElement).toBe(input);
    });

    it('advanced search with no cap passes none, and a dismissal changes nothing', async () => {
      const { fixture, host, input } = await setup(EmitHost);
      host.search.set(syncSearch().fn);
      host.advancedPage.set(pageOf(FakeMultiPage));
      await settle(fixture);
      await type(fixture, input, 'Bo');
      (
        fixture.nativeElement.querySelector('.tm-entity-picker__magnifier') as HTMLButtonElement
      ).click();
      await settle(fixture);
      expect(lastPageData).toEqual({ query: 'Bo', multiple: true, ids: [] });
      (document.querySelector('[data-testid="page-close"]') as HTMLButtonElement).click();
      await settle(fixture);
      await settle(fixture);
      expect(host.multiPicks).toHaveLength(0);
      expect(input.value).toBe('Bo');
    });

    it('a single pick from a page that ignores multiple is added like any other pick', async () => {
      const { fixture, host } = await setup(EmitHost);
      host.search.set(syncSearch().fn);
      host.advancedPage.set(pageOf(FakePage));
      await settle(fixture);
      (
        fixture.nativeElement.querySelector('.tm-entity-picker__magnifier') as HTMLButtonElement
      ).click();
      await settle(fixture);
      (document.querySelector('[data-testid="page-pick"]') as HTMLButtonElement).click();
      await settle(fixture);
      await settle(fixture);
      expect(host.picks.map((p) => [p.id, p.source])).toEqual([[3, 'advanced']]);
      expect(host.model().agentId).toBeNull();
    });

    it('a whole selection closing a value-mode picker is ignored', async () => {
      const { fixture, host } = await setup();
      host.search.set(syncSearch().fn);
      host.advancedPage.set(pageOf(FakeMultiPage));
      await settle(fixture);
      (
        fixture.nativeElement.querySelector('.tm-entity-picker__magnifier') as HTMLButtonElement
      ).click();
      await settle(fixture);
      expect(lastPageData?.multiple).toBeUndefined();
      (document.querySelector('[data-testid="page-set"]') as HTMLButtonElement).click();
      await settle(fixture);
      await settle(fixture);
      expect(host.model().agentId).toBeNull();
      expect(host.picks).toHaveLength(0);
    });
  });

  describe('harness', () => {
    it('drives the picker: type, read options and status, select by label', async () => {
      const { fixture, host } = await setup();
      host.search.set(syncSearch().fn);
      await settle(fixture);
      const loader = TestbedHarnessEnvironment.loader(fixture);
      const picker = await loader.getHarness(TmEntityPickerHarness);
      expect(await picker.isOpen()).toBe(false);
      expect(await picker.hasMagnifier()).toBe(false);

      await picker.typeQuery('Al');
      await settle(fixture);
      expect(await picker.isOpen()).toBe(true);
      expect(await picker.getOptionLabels()).toEqual(['Alice Green', 'Alan Grey']);
      expect(await picker.getActiveOptionLabel()).toBe('Alice Green');
      expect(await picker.isSpinnerShown()).toBe(false);

      await picker.selectOptionByLabel('Alan Grey');
      await settle(fixture);
      expect(host.model().agentId).toBe(4);
      expect(await picker.getQueryText()).toBe('Alan Grey');
      expect(await picker.isOpen()).toBe(false);

      await picker.typeQuery('zzz');
      await settle(fixture);
      expect(await picker.getStatusText()).toBe('No results');
      await picker.close();
      expect(await picker.isOpen()).toBe(false);
    });
  });

  describe('as a grid cell editor', () => {
    /** A recording cell host, provided at the TestBed level. */
    let cellHost: { editor: TmCellEditor<unknown> | null; register(e: TmCellEditor<unknown>): void };

    @Component({
      imports: [TmEntityPicker],
      template: `
        <div data-tm-editor (keydown)="keys.push($event.key)">
          <tm-entity-picker
            [search]="search()"
            [itemId]="id"
            [itemLabel]="label"
            [searchDebounce]="debounce()"
            aria-label="Agent"
          />
        </div>
      `,
    })
    class CellHost {
      readonly search = signal<TmEntitySearchFn<Agent>>((q) => filterAgents(q));
      readonly id = (item: Agent): number => item.id;
      readonly label = (item: Agent): string => item.name;
      readonly debounce = signal(50);
      readonly keys: string[] = [];
    }

    async function setupCell(): Promise<{
      fixture: ComponentFixture<CellHost>;
      host: CellHost;
      input: HTMLInputElement;
      editor: TmCellEditor<number | null>;
      picker: TmEntityPicker<Agent, number>;
    }> {
      cellHost = {
        editor: null,
        register(e) {
          this.editor = e;
        },
      } satisfies TmCellEditorHost & { editor: TmCellEditor<unknown> | null };
      TestBed.configureTestingModule({
        providers: [
          provideTellmaUi({ availableLangs: ['en', 'ar'] }),
          { provide: TM_CELL_EDITOR_HOST, useValue: cellHost },
        ],
      });
      const fixture = TestBed.createComponent(CellHost);
      await settle(fixture);
      const input = fixture.nativeElement.querySelector(
        '.tm-entity-picker__input',
      ) as HTMLInputElement;
      return {
        fixture,
        host: fixture.componentInstance,
        input,
        editor: cellHost.editor as unknown as TmCellEditor<number | null>,
        picker: cellHost.editor as unknown as TmEntityPicker<Agent, number>,
      };
    }

    it('registers itself with the cell host on construction', async () => {
      const { editor } = await setupCell();
      expect(editor).not.toBeNull();
      expect(typeof editor.commit).toBe('function');
    });

    it('seed() replaces the content, searches immediately, and opens the dropdown', async () => {
      const { fixture, input, editor } = await setupCell();
      editor.focus();
      editor.seed?.('Al');
      await settle(fixture);
      expect(input.value).toBe('Al');
      expect(panel()).not.toBeNull();
      expect(optionRows()).toHaveLength(2);
    });

    it('the quiet install shows text with the dropdown closed and no search', async () => {
      const { fixture, input, picker, host } = await setupCell();
      const calls: string[] = [];
      host.search.set((q) => {
        calls.push(q);
        return filterAgents(q);
      });
      await settle(fixture);
      picker.ɵsetCellText('Bob Stone');
      await settle(fixture);
      expect(input.value).toBe('Bob Stone');
      expect(panel()).toBeNull();
      expect(calls).toHaveLength(0);
    });

    it('text() is null while the value channel is authoritative, the raw string otherwise', async () => {
      const { fixture, editor, picker } = await setupCell();
      editor.value.set(5);
      picker.ɵsetCellText('5'); // no displayWith, no memo — String(id)
      await settle(fixture);
      expect(editor.text()).toBeNull(); // pristine display of the set value
      editor.focus();
      editor.seed?.('Ali');
      await settle(fixture);
      expect(editor.text()).toBe('Ali'); // user-edited, unresolved
    });

    it('commit() auto-picks a fresh unique on-screen result synchronously', async () => {
      const { fixture, editor, picker } = await setupCell();
      editor.focus();
      editor.seed?.('Alice Gr');
      await settle(fixture);
      expect(optionRows()).toHaveLength(1);
      editor.commit();
      expect(editor.value()).toBe(3);
      expect(editor.text()).toBeNull(); // the pick made the value authoritative
      await settle(fixture);
      expect(panel()).toBeNull();
      // No cell activation for an auto pick (the grid pulled the commit).
      void picker;
    });

    it('commit() leaves ambiguous text for the grid resolver', async () => {
      const { fixture, editor } = await setupCell();
      editor.focus();
      editor.seed?.('Adam Brown');
      await settle(fixture);
      expect(optionRows()).toHaveLength(2);
      editor.commit();
      expect(editor.value()).toBeNull();
      expect(editor.text()).toBe('Adam Brown');
    });

    it('cancel() restores the value present at open', async () => {
      const { fixture, editor, input } = await setupCell();
      editor.value.set(5);
      await settle(fixture);
      editor.focus();
      editor.seed?.('Alice');
      await settle(fixture);
      editor.cancel();
      await settle(fixture);
      expect(editor.value()).toBe(5);
      expect(input.value).toBe('5');
      expect(panel()).toBeNull();
    });

    it('a synchronous flush of the coalescing window is adopted, not thrown away', async () => {
      // The window is flushed rather than dropped when the user leaves
      // mid-burst. A synchronous source settles inside that flush and never
      // reaches the in-flight slot, so the answer has to be picked up from
      // where it actually landed.
      const { fixture, host, picker, input } = await setupCell();
      const search = syncSearch();
      host.search.set(search.fn);
      host.debounce.set(5_000); // the window is still open at adoption
      await settle(fixture);
      input.focus();
      picker.seed('A'); // leading edge opens the window
      await settle(fixture);
      input.value = 'Ali';
      input.dispatchEvent(new Event('input', { bubbles: true }));

      const adopted = picker.ɵadoptSearch('Ali');
      expect(adopted).not.toBeNull();
      await expect(adopted!.settled).resolves.toEqual({
        items: filterAgents('Ali'),
        hasMore: false,
      });
    });

    it("cancel() restores the value after the GRID's edit-mode open sequence", async () => {
      // The grid opens an entity editor by writing the value and installing
      // the display text in ONE task. The text install parses back to the
      // value just written, and a self-write marker armed for that
      // already-current value would never be consumed — it would swallow
      // the value write's own echo instead, leaving the revert baseline on
      // its initializer and Esc reverting to null.
      const { fixture, editor, picker, input } = await setupCell();
      editor.value.set(5);
      picker.ɵsetCellText('5'); // same task, exactly as the grid does it
      await settle(fixture);
      editor.seed?.('Alice');
      await settle(fixture);
      editor.cancel();
      await settle(fixture);
      expect(editor.value()).toBe(5);
      expect(input.value).toBe('5');
    });

    it('plain vertical arrows are re-dispatched above the host for the grid, unconsumed', async () => {
      const { fixture, host, input } = await setupCell();
      input.focus();
      const event = new KeyboardEvent('keydown', {
        key: 'ArrowDown',
        bubbles: true,
        cancelable: true,
      });
      input.dispatchEvent(event);
      await settle(fixture);
      expect(host.keys).toContain('ArrowDown'); // the clone reached the wrapper
      expect(event.defaultPrevented).toBe(false);
      expect(panel()).toBeNull(); // aria never saw the original — no auto-open
    });

    it('cell blur never triggers the form-path resolution', async () => {
      const { fixture, editor } = await setupCell();
      editor.focus();
      editor.seed?.('Alice Gr');
      await settle(fixture);
      (document.activeElement as HTMLElement).blur();
      await settle(fixture);
      await sleep(20);
      expect(editor.value()).toBeNull(); // no auto-pick happened
      expect(editor.text()).toBe('Alice Gr');
    });

    // Keystrokes and the commit key back to back, with no render between
    // them: the outcome must match the same keys paced (pick-is-the-edit for
    // Enter on a highlight, Tab-commit for Tab, the grid's commit while the
    // search is still loading).
    describe('input delivered faster than the page renders', () => {
      /** Counts the picker's cell activations (the grid's commit-and-close). */
      function countActivations(picker: TmEntityPicker<Agent, number>): { count: number } {
        const counter = { count: 0 };
        picker.ɵcellActivate.subscribe(() => counter.count++);
        return counter;
      }

      it('Enter in the same task as a keystroke picks the first result and keeps the key from the grid', async () => {
        const { fixture, host, input, editor, picker } = await setupCell();
        const activations = countActivations(picker);
        editor.focus();
        editor.seed?.('A');
        await settle(fixture);
        const enter = typeAndPressAtOnce(input, 'Al', 'Enter');
        expect(enter.defaultPrevented).toBe(true);
        await settle(fixture);
        expect(host.keys).not.toContain('Enter'); // no grid commit-and-move
        expect(editor.value()).toBe(3);
        expect(editor.text()).toBeNull(); // the value channel is authoritative
        expect(activations.count).toBe(1); // the pick IS the edit
        expect(panel()).toBeNull();
      });

      it('a seed, more keystrokes and Enter in ONE task still pick the first result', async () => {
        const { fixture, host, input, editor, picker } = await setupCell();
        const activations = countActivations(picker);
        editor.focus();
        editor.seed?.('A'); // the type-to-edit open: nothing has rendered since
        typeAndPressAtOnce(input, 'Alice', 'Enter');
        await settle(fixture);
        expect(host.keys).not.toContain('Enter');
        expect(editor.value()).toBe(3);
        expect(activations.count).toBe(1);
      });

      it('Tab in the same task as a keystroke commits the first result and reaches the grid', async () => {
        const { fixture, host, input, editor, picker } = await setupCell();
        const activations = countActivations(picker);
        editor.focus();
        editor.seed?.('A');
        await settle(fixture);
        const tab = typeAndPressAtOnce(input, 'Al', 'Tab');
        expect(tab.defaultPrevented).toBe(false);
        expect(host.keys).toContain('Tab'); // the grid performs its commit-and-move
        expect(editor.value()).toBe(3);
        expect(activations.count).toBe(0); // Tab-commits stay silent
        await settle(fixture);
        expect(panel()).toBeNull();
      });

      it('Enter right after an async answer lands, before it renders, picks its first result', async () => {
        const { fixture, host, input, editor, picker } = await setupCell();
        const search = manualSearch();
        host.search.set(search.fn);
        host.debounce.set(0);
        await settle(fixture);
        const activations = countActivations(picker);
        editor.focus();
        editor.seed?.('Al');
        await settle(fixture); // the spinner is up
        search.answer();
        await flushMicrotasks(); // the answer is in, nothing has rendered it
        const enter = pressNow(input, 'Enter');
        expect(enter.defaultPrevented).toBe(true);
        await settle(fixture);
        expect(host.keys).not.toContain('Enter');
        expect(editor.value()).toBe(3);
        expect(activations.count).toBe(1);
      });

      it('Enter while an async search is unanswered is the grid commit, rendered or not', async () => {
        // Results that have not arrived highlight nothing, so Enter is the
        // grid's commit of the typed text (which adopts this very search).
        const { fixture, host, input, editor, picker } = await setupCell();
        const search = manualSearch();
        host.search.set(search.fn);
        host.debounce.set(0);
        await settle(fixture);
        const activations = countActivations(picker);
        editor.focus();
        editor.seed?.('A');
        await settle(fixture);
        search.answer();
        await settle(fixture);
        typeAndPressAtOnce(input, 'Al', 'Enter');
        expect(host.keys).toContain('Enter'); // handed to the grid
        expect(picker.isDropdownOpen()).toBe(false); // …past a closed dropdown gate
        expect(editor.value()).toBeNull();
        expect(editor.text()).toBe('Al');
        expect(activations.count).toBe(0);
        await settle(fixture);
      });

      it('a keystroke, ArrowDown and Enter in one task pick the SECOND result and keep the keys from the grid', async () => {
        const { fixture, host, input, editor, picker } = await setupCell();
        const activations = countActivations(picker);
        editor.focus();
        editor.seed?.('A');
        await settle(fixture);
        typeNow(input, 'Al');
        const arrow = pressNow(input, 'ArrowDown');
        expect(arrow.defaultPrevented).toBe(true);
        pressNow(input, 'Enter');
        await settle(fixture);
        expect(host.keys).toEqual([]); // neither key reached the grid
        expect(editor.value()).toBe(4);
        expect(editor.text()).toBeNull();
        expect(activations.count).toBe(1); // the pick IS the edit
        expect(panel()).toBeNull();
      });

      it('a seed, ArrowDown and Enter in ONE task pick the second result', async () => {
        const { fixture, host, input, editor, picker } = await setupCell();
        const activations = countActivations(picker);
        editor.focus();
        editor.seed?.('Al'); // the type-to-edit open: nothing has rendered since
        pressNow(input, 'ArrowDown');
        pressNow(input, 'Enter');
        await settle(fixture);
        expect(host.keys).toEqual([]);
        expect(editor.value()).toBe(4);
        expect(activations.count).toBe(1);
      });

      it('a keystroke, ArrowDown and Tab in one task commit the second result and reach the grid', async () => {
        const { fixture, host, input, editor, picker } = await setupCell();
        const activations = countActivations(picker);
        editor.focus();
        editor.seed?.('A');
        await settle(fixture);
        typeNow(input, 'Al');
        pressNow(input, 'ArrowDown');
        const tab = pressNow(input, 'Tab');
        expect(tab.defaultPrevented).toBe(false);
        expect(host.keys).toEqual(['Tab']); // the grid performs its commit-and-move
        expect(editor.value()).toBe(4);
        expect(activations.count).toBe(0); // Tab-commits stay silent
        await settle(fixture);
        expect(panel()).toBeNull();
      });

      it('the dropdown chord, ArrowDown and Enter in one task pick the first browse row', async () => {
        const { fixture, host, input, editor, picker } = await setupCell();
        const activations = countActivations(picker);
        editor.focus();
        picker.openDropdown(); // the grid's Alt+ArrowDown path: nothing has rendered since
        pressNow(input, 'ArrowDown');
        pressNow(input, 'Enter');
        await settle(fixture);
        expect(host.keys).toEqual([]);
        expect(editor.value()).toBe(1);
        expect(activations.count).toBe(1);
      });

      it('an arrow while an async search is unanswered moves nothing: Enter is still the grid commit', async () => {
        const { fixture, host, input, editor, picker } = await setupCell();
        const search = manualSearch();
        host.search.set(search.fn);
        host.debounce.set(0);
        await settle(fixture);
        const activations = countActivations(picker);
        editor.focus();
        editor.seed?.('A');
        await settle(fixture);
        search.answer();
        await settle(fixture);
        typeNow(input, 'Al');
        pressNow(input, 'ArrowDown');
        pressNow(input, 'Enter');
        expect(host.keys).toEqual(['Enter']); // only Enter was handed to the grid
        expect(picker.isDropdownOpen()).toBe(false);
        expect(editor.value()).toBeNull();
        expect(editor.text()).toBe('Al');
        expect(activations.count).toBe(0);
        await settle(fixture);
      });
    });

    it('isDropdownOpen()/openDropdown() drive the dropdown gate', async () => {
      const { fixture, picker } = await setupCell();
      expect(picker.isDropdownOpen()).toBe(false);
      picker.openDropdown();
      await settle(fixture);
      expect(picker.isDropdownOpen()).toBe(true);
      expect(panel()).not.toBeNull();
    });
  });
});
