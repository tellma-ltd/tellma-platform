// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { RouterTestingHarness } from '@angular/router/testing';
import { tmFeature, ɵTmChunkRecovery } from '@tellma/core';
import { TmTenantShellHarness, tmTestShellSlot } from '@tellma/core-testing';
import { type TmBreakpoint, TmBreakpoints } from '@tellma/core-ui';
import { ɵtmModalsUnsaved } from '@tellma/core-ui/overlay';
import { TmToasts } from '@tellma/core-ui/toast';

import { tmAppRig, type TmAppRig, type TmAppRigOptions, tmNavigate, tmRouteTestFeature, tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { TM_SHELL_PANELS_LOAD } from './app-bar/tm-shell-overlays';
import { TM_PIN_OVERLAYS_LOAD, TmPinsUi } from './pins/tm-pins-ui';
import { TM_SHELL_DIALOGS_LOAD } from './session/tm-session-panels';

// What the tenant shell does when the code a press needs fails to load, as
// Chromium keeps it failed for the document's life: the session menu, a
// slot's popover and drawer, the About, Keyboard shortcuts and Manage pins
// dialogs, and the pins' overlays. Each asks for the recovery reload, and
// while that is refused says why; the idle load, a hover and the pinned bar
// ask for nothing.

/** What a module that failed to load rejects with in Chromium. */
const LOST = new TypeError('Failed to fetch dynamically imported module: https://acme.example/chunk-ABC.js');

/** The toast of a press whose code did not load, where the refusal is the offline view's. */
const OFFLINE_TOAST = expect.objectContaining({ tone: 'warning', title: "You're offline", detail: 'Check your connection, then try again.', duration: 'sticky' });

/** Every width class in ascending order. */
const ORDER: readonly TmBreakpoint[] = ['xs', 'sm', 'md', 'lg', 'xl', 'xxl'];

/** The viewport's breakpoints at a fixed width class. */
function breakpoints(widest: TmBreakpoint): Partial<TmBreakpoints> {
  return {
    current: signal(widest).asReadonly(),
    atLeast: (breakpoint: TmBreakpoint) => signal(ORDER.indexOf(widest) >= ORDER.indexOf(breakpoint)).asReadonly(),
  };
}

describe("the tenant shell's lost code", () => {
  let rig: TmAppRig;
  /** The router over the opened tenant's page. */
  let router: RouterTestingHarness;
  /** The recovery's reload, which records what it was asked; whether an open modal says it holds input is read as it is asked. */
  let reload: ReturnType<typeof vi.fn<() => boolean>>;
  /** What each open modal said about unsaved input as the recovery was asked. */
  let unsaved: (boolean | undefined)[];

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  /** Starts the app with a recovery that refuses, and opens tenant 17. */
  async function open(options: TmAppRigOptions = {}, widest: TmBreakpoint = 'xl'): Promise<TmTenantShellHarness> {
    unsaved = [];
    reload = vi.fn(() => (unsaved.push(...ɵtmModalsUnsaved()), false));
    rig = await tmAppRig({
      ...options,
      providers: [
        { provide: TmBreakpoints, useValue: breakpoints(widest) },
        { provide: ɵTmChunkRecovery, useValue: { reload, ɵlanded: () => undefined } },
        ...(options.providers ?? []),
      ],
    });
    router = await tmNavigate('/17');
    await tmSettleUntil(() => document.querySelector('tm-tenant-shell tm-app-bar') !== null, 'the tenant shell renders');
    return TestbedHarnessEnvironment.documentRootLoader(router.fixture).getHarness(TmTenantShellHarness);
  }

  /** The toasts the app showed since this was called. */
  function toasts() {
    return vi.spyOn(TestBed.inject(TmToasts), 'show');
  }

  /** The shell's own pins service, which its bar and its pages press. */
  const pinsUi = (): TmPinsUi => router.fixture.debugElement.query(By.css('tm-tenant-shell')).injector.get(TmPinsUi);

  /** The error view a modal shows in its content's place. */
  const view = (): HTMLElement | null => document.querySelector('tm-shell-lazy-content tm-route-error');

  it("asks for the recovery on a press of the session button, never for the idle load or a hover, and says why when it is refused", async () => {
    await open({ providers: [{ provide: TM_SHELL_PANELS_LOAD, useValue: () => Promise.reject(LOST) }] });
    const show = toasts();
    const button = document.querySelector<HTMLButtonElement>('.tm-app-bar__session')!;
    await tmSettleUntil(() => rig.telemetry.errors().length === 1, 'the idle load fails');
    button.dispatchEvent(new PointerEvent('pointerenter'));
    await tmSettleUntil(() => rig.telemetry.errors().length === 2, "the hover's load fails");
    await tmSettle();
    expect(reload).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();

    button.click();
    await tmSettleUntil(() => show.mock.calls.length > 0, 'the toast shows');
    expect(reload).toHaveBeenCalledExactlyOnceWith(LOST, 'lazy');
    expect(show).toHaveBeenCalledExactlyOnceWith(OFFLINE_TOAST);

    // --- Two presses that cancel out ask for nothing ---
    button.click();
    button.click();
    await tmSettleUntil(() => rig.telemetry.errors().length === 4, 'the presses load again');
    await tmSettle();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('asks for the recovery on the shortcut of the keyboard shortcuts dialog', async () => {
    await open({ providers: [{ provide: TM_SHELL_PANELS_LOAD, useValue: () => Promise.reject(LOST) }] });
    const show = toasts();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: '/', code: 'Slash', ctrlKey: true }));
    await tmSettleUntil(() => show.mock.calls.length > 0, 'the toast shows');
    expect(reload).toHaveBeenCalledExactlyOnceWith(LOST, 'lazy');
  });

  it("asks for nothing as the pinned bar hands itself to its overlays, and for the recovery on a chip's press", async () => {
    await open({ providers: [{ provide: TM_PIN_OVERLAYS_LOAD, useValue: () => Promise.reject(LOST) }] });
    const show = toasts();
    await tmSettleUntil(() => rig.telemetry.errors().length > 0, 'the idle load fails');
    await tmSettle();
    expect(reload).not.toHaveBeenCalled();
    const chip = document.createElement('button');
    pinsUi().toggleMenu(chip, { kind: 'more', items: signal([]) });
    await tmSettleUntil(() => show.mock.calls.length > 0, 'the toast shows');
    expect(reload).toHaveBeenCalledExactlyOnceWith(LOST, 'lazy');
  });

  for (const widest of ['xl', 'md'] as const) {
    it(`asks for the recovery when a slot's panel is lost, and says why ${widest === 'xl' ? 'in a toast, its popover closed' : 'in its drawer'} (${widest})`, async () => {
      const panel = vi.fn((): Promise<Type<unknown>> => Promise.reject(LOST));
      const feature = tmFeature({ ...tmRouteTestFeature(), appBar: [tmTestShellSlot('acme-approvals', { labelKey: 'Acme_Approvals', panel })] });
      const shell = await open({ features: [feature], strings: { en: { Acme_Approvals: 'Approvals' } } }, widest);
      const show = toasts();

      // --- A hover's preload fails quietly ---
      document.querySelector('[data-tm-slot="acme-approvals"]')!.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
      await tmSettleUntil(() => panel.mock.calls.length > 0, "the hover's load fails");
      await tmSettle();
      expect(reload).not.toHaveBeenCalled();

      await shell.clickSlot('acme-approvals');
      await tmSettleUntil(() => reload.mock.calls.length > 0, 'the recovery is asked');
      await tmSettle();
      expect(reload).toHaveBeenCalledExactlyOnceWith(LOST, 'lazy');
      if (widest === 'xl') {
        expect(show).toHaveBeenCalledExactlyOnceWith(OFFLINE_TOAST);
        expect(document.querySelector('.tm-popover__panel')).toBeNull();
      } else {
        // The drawer said it held no input, so it never stood in the reload's way.
        expect(unsaved).toEqual([false]);
        expect(view()?.textContent).toContain("You're offline");
        expect(show).not.toHaveBeenCalled();
      }
    });
  }

  it("leaves it to a slot's own panel to say whether it holds input once it is in its drawer", async () => {
    const feature = tmFeature({ ...tmRouteTestFeature(), appBar: [tmTestShellSlot('acme-approvals', { labelKey: 'Acme_Approvals' })] });
    const shell = await open({ features: [feature], strings: { en: { Acme_Approvals: 'Approvals' } } }, 'md');
    await shell.clickSlot('acme-approvals');
    await tmSettleUntil(() => document.querySelector('.tm-test-shell-slot-panel') !== null, 'the panel renders');
    expect(ɵtmModalsUnsaved()).toEqual([undefined]);
  });

  for (const dialog of ['About', 'Keyboard shortcuts'] as const) {
    it(`asks for the recovery when the ${dialog} dialog is lost, and shows the offline view with Try again in it`, async () => {
      const lost = (): Promise<Type<unknown>> => Promise.reject(LOST);
      const shell = await open({ providers: [{ provide: TM_SHELL_DIALOGS_LOAD, useValue: { about: lost, shortcuts: lost, pins: lost } }] });
      await (await shell.openSessionMenu()).clickItem(dialog);
      await tmSettleUntil(() => view() !== null, 'the view shows');
      expect(reload).toHaveBeenCalledExactlyOnceWith(LOST, 'lazy');
      expect(unsaved).toEqual([false]);
      expect(view()?.textContent).toContain('Check your connection, then try again.');
      expect(view()?.querySelector('button')?.textContent?.trim()).toBe('Try again');
    });
  }

  it('asks for the recovery when the Manage pins dialog is lost, which holds no input before it is in', async () => {
    const lost = (): Promise<Type<unknown>> => Promise.reject(LOST);
    await open({ providers: [{ provide: TM_SHELL_DIALOGS_LOAD, useValue: { about: lost, shortcuts: lost, pins: lost } }] });
    pinsUi().manage();
    await tmSettleUntil(() => view() !== null, 'the view shows');
    expect(reload).toHaveBeenCalledExactlyOnceWith(LOST, 'lazy');
    expect(unsaved).toEqual([false]);
  });

  it('asks for nothing when the dialog closed before its code was lost, and still reports it', async () => {
    let fail!: (error: unknown) => void;
    const load = (): Promise<Type<unknown>> => new Promise((_resolve, reject) => (fail = reject));
    const shell = await open({ providers: [{ provide: TM_SHELL_DIALOGS_LOAD, useValue: { about: load, shortcuts: load, pins: load } }] });
    const show = toasts();
    await (await shell.openSessionMenu()).clickItem('Keyboard shortcuts');
    await tmSettleUntil(() => document.querySelector('tm-shell-lazy-content') !== null, 'the dialog opens');
    document.querySelector('tm-shell-lazy-content')!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape', keyCode: 27 }));
    await tmSettleUntil(() => document.querySelector('tm-shell-lazy-content') === null, 'the dialog closes');
    fail(LOST);
    await tmSettleUntil(() => rig.telemetry.errors().includes(LOST), 'the failure is reported');
    await tmSettle();
    expect(reload).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
  });

  it('loads a dialog again in place on Try again after a failure that was no module', async () => {
    let failing = true;
    const { TmShortcutsDialog } = await import('./dialogs/tm-shortcuts-dialog');
    const load = (): Promise<Type<unknown>> => (failing ? Promise.reject(new Error('The answer was malformed.')) : Promise.resolve(TmShortcutsDialog));
    const shell = await open({ providers: [{ provide: TM_SHELL_DIALOGS_LOAD, useValue: { about: load, shortcuts: load, pins: load } }] });
    await (await shell.openSessionMenu()).clickItem('Keyboard shortcuts');
    await tmSettleUntil(() => view() !== null, 'the view shows');
    failing = false;
    view()!.querySelector('button')!.click();
    await tmSettleUntil(() => document.querySelector('tm-shortcuts-dialog') !== null, 'the dialog lands');
    expect(view()).toBeNull();
  });
});
