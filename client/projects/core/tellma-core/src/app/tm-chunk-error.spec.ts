// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { createEnvironmentInjector, DestroyRef, EnvironmentInjector, Injector, signal, type Signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { TmFakeApi } from '@tellma/core-testing';
import { ɵtmModalOpened } from '@tellma/core-ui/overlay';
import { TmToasts } from '@tellma/core-ui/toast';

import type { TmPageContext } from '../context/tm-page-context';
import { TmPageContexts } from '../context/tm-page-contexts';
import { tmAppRig } from '../routes/tm-app.testing.util';
import { tmFakeSessionHostProvider, TmFakeSessionHost } from '../session/tm-session.testing.util';
import { tmReloadSafety, tmRetryInPlace } from './tm-chunk-error';

// Whether a reload would lose work (a write in flight, the routed page's
// changes, each open dialog's word, and a dialog that says nothing), and
// Try again after a failed load, which reloads only when it would not.

/** What a module that failed to load rejects with in Chromium. */
const LOST = new TypeError('Failed to fetch dynamically imported module: https://acme.example/chunk-ABC.js');

/** Why Try again does not reload. */
const BLOCKED = 'This needs a reload, which could lose unsaved work. Save your changes and close any open dialogs, then try again.';

/** What ends the contexts and the modals a test opened. */
const closing: (() => void)[] = [];

/** The app's injector. */
function injector(): Injector {
  return TestBed.inject(Injector);
}

/**
 * Registers a page context for the rest of the test.
 *
 * @param state - Its state.
 * @param more - More of the context, such as a dialog's `overlay` or a form.
 */
function register(state: Record<string, unknown>, more: Partial<TmPageContext> = {}): void {
  const lifetime = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
  closing.push(() => lifetime.destroy());
  TestBed.inject(TmPageContexts).register(
    {
      kind: 'custom',
      routeTemplate: '/:t/credit-review',
      title: signal('Credit review'),
      status: signal('ready'),
      state: signal(state),
      errors: signal([]),
      actions: signal([]),
      ...more,
    } as TmPageContext,
    lifetime.get(DestroyRef),
  );
}

/**
 * Opens a modal for the rest of the test.
 *
 * @param unsaved - What it says of its input; omitted, it says nothing.
 */
function modal(unsaved?: () => boolean): void {
  closing.push(ɵtmModalOpened(document.createElement('div'), unsaved));
}

describe('a failed load', () => {
  let browser: TmFakeSessionHost;
  let api: TmFakeApi;

  beforeEach(async () => {
    browser = new TmFakeSessionHost();
    ({ api } = await tmAppRig({ providers: [tmFakeSessionHostProvider(browser)] }));
  });

  afterEach(() => {
    closing.splice(0).forEach((close) => close());
    vi.restoreAllMocks();
  });

  /** Each way of finding the app, and what it says of a reload. */
  const states: readonly (readonly [name: string, safety: 'safe' | 'unsafe' | 'unknown', arrange: () => void])[] = [
    ['nothing open', 'safe', () => undefined],
    ['a clean page', 'safe', () => register({ dirty: false })],
    ['a clean dialog over a clean page', 'safe', () => (register({ dirty: false }), modal(() => false))],
    ['a page with changes', 'unsafe', () => register({ dirty: true })],
    ['a page whose form has changes', 'unsafe', () => register({}, { form: { fields: signal([]), dirty: signal(true), assisted: signal(new Set()), propose: () => false } as never })],
    ['a dialog whose page context has changes', 'unsafe', () => (register({ dirty: false }), register({ dirty: true }, { overlay: true }))],
    ['a dialog with input over a clean page', 'unsafe', () => (register({ dirty: false }), modal(() => true))],
    ['a dialog with input under a clean one', 'unsafe', () => (modal(() => true), modal(() => false))],
    ['a dialog that does not say', 'unknown', () => (register({ dirty: false }), modal())],
    ['a dialog that does not say, over one with input', 'unsafe', () => (modal(() => true), modal())],
    ['a write in flight', 'unsafe', () => (api.respond('customers/save', () => new Promise(() => undefined)), void api.write('customers/save', {}))],
  ];

  it.each(states)('with %s, is %s to reload over', (_name, safety, arrange) => {
    arrange();
    expect(tmReloadSafety(injector())).toBe(safety);
  });

  it.each(states)('on Try again after a module failed, with %s (%s), reloads only when safe, else says why in a toast', (_name, safety, arrange) => {
    const show = vi.spyOn(TestBed.inject(TmToasts), 'show');
    arrange();
    expect(tmRetryInPlace(injector(), LOST)).toBe(false);
    expect(browser.reloads).toBe(safety === 'safe' ? 1 : 0);
    expect(show.mock.calls).toEqual(safety === 'safe' ? [] : [[expect.objectContaining({ tone: 'warning', title: BLOCKED, duration: 'sticky' })]]);
  });

  it('hands the reason to a caller that shows it itself, with no toast', () => {
    const show = vi.spyOn(TestBed.inject(TmToasts), 'show');
    const said: string[] = [];
    const say = (reason: Signal<string>): void => void said.push(reason());
    modal();
    expect(tmRetryInPlace(injector(), LOST, say)).toBe(false);
    expect(said).toEqual([BLOCKED]);
    expect(show).not.toHaveBeenCalled();
  });

  it('while offline, never reloads, announces it and tells the caller to check the connection', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
    const said: string[] = [];
    const say = (reason: Signal<string>): void => void said.push(reason());
    expect(tmRetryInPlace(injector(), LOST, say)).toBe(false);
    expect([browser.reloads, announce.mock.calls, said]).toEqual([0, [["You're offline"]], ['Check your connection, then try again.']]);
  });

  it('never reloads and says nothing for a retry the user did not ask for', () => {
    const show = vi.spyOn(TestBed.inject(TmToasts), 'show');
    modal();
    expect(tmRetryInPlace(injector(), LOST, false)).toBe(false);
    closing.splice(0).forEach((close) => close());
    expect(tmRetryInPlace(injector(), LOST, false)).toBe(false);
    expect(browser.reloads).toBe(0);
    expect(show).not.toHaveBeenCalled();
  });

  it('loads again in place after any other failure, whatever is open', () => {
    register({ dirty: true });
    modal();
    expect(tmRetryInPlace(injector(), new Error('offline'))).toBe(true);
    expect(browser.reloads).toBe(0);
  });
});
