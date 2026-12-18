// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TmFakeStorage } from '../state/tm-storage.testing.util';
import {
  tmReadRecoveryMark,
  tmRecoverLostScript,
  tmRecoverStartScripts,
  tmRecoveryAllowed,
  TM_RECOVERY_KEY,
  TM_RECOVERY_WINDOW_MS,
  type TmRecoveryWindow,
} from './tm-script-recovery';

/** A window that records its error listeners and its reloads, online with a service worker controlling the page unless a test says otherwise. */
class FakeWindow implements TmRecoveryWindow {
  /** The error listeners, in the capture phase. */
  readonly listeners: ((event: Event) => void)[] = [];

  /** How many times the document reloaded. */
  reloads = 0;

  /** The address bar. */
  readonly location = { reload: (): void => void this.reloads++ };

  /** Whether the browser is online, and the page's service worker. */
  readonly navigator: { onLine: boolean; serviceWorker?: { controller: unknown } } = { onLine: true, serviceWorker: { controller: {} } };

  /** Records a listener. */
  addEventListener(_type: 'error', listener: (event: Event) => void): void {
    this.listeners.push(listener);
  }

  /**
   * Dispatches an element's error event to the listeners.
   *
   * @param target - The element.
   */
  fail(target: object): void {
    const event = { target } as unknown as Event;
    this.listeners.forEach((listener) => listener(event));
  }
}

/** A module script element, as the event's target. */
const MODULE = { localName: 'script', type: 'module' };

describe('the recovery reload guard', () => {
  it('allows one reload, writing its mark first, and refuses another inside the window', () => {
    const storage = new TmFakeStorage();
    expect(tmRecoveryAllowed(storage, 'route', 1_000)).toBe(true);
    expect(tmReadRecoveryMark(storage)).toEqual({ at: 1_000, kind: 'route' });

    // The reload's own document loses a script again: today's view, no loop.
    expect(tmRecoveryAllowed(storage, 'lazy', 1_000 + TM_RECOVERY_WINDOW_MS - 1)).toBe(false);
    expect(tmReadRecoveryMark(storage)).toEqual({ at: 1_000, kind: 'route' });
  });

  it('allows a reload again once the window has passed', () => {
    const storage = new TmFakeStorage();
    tmRecoveryAllowed(storage, 'route', 1_000);
    expect(tmRecoveryAllowed(storage, 'main', 1_000 + TM_RECOVERY_WINDOW_MS)).toBe(true);
    expect(tmReadRecoveryMark(storage)).toEqual({ at: 1_000 + TM_RECOVERY_WINDOW_MS, kind: 'main' });
  });

  it('allows a reload over a mark from the future, as after the clock went back', () => {
    const storage = new TmFakeStorage();
    tmRecoveryAllowed(storage, 'route', 50_000);
    expect(tmRecoveryAllowed(storage, 'route', 10_000)).toBe(true);
  });

  it('never reloads where the browser refuses session storage, since nothing could stop a loop', () => {
    expect(tmRecoveryAllowed(null, 'boot', 1_000)).toBe(false);
    const refusing = new TmFakeStorage();
    vi.spyOn(refusing, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(tmRecoveryAllowed(refusing, 'boot', 1_000)).toBe(false);
  });

  it('reads no mark from an item that is not one', () => {
    expect(tmReadRecoveryMark(new TmFakeStorage({ [TM_RECOVERY_KEY]: '{"kind":"route"}' }))).toBeNull();
    expect(tmReadRecoveryMark(new TmFakeStorage({ [TM_RECOVERY_KEY]: 'not json' }))).toBeNull();
  });
});

describe("the boot script's recovery of the main bundle", () => {
  it('reloads once when a module script fails to load, and leaves the document as it is on a second loss inside the window', () => {
    const storage = new TmFakeStorage();
    const win = new FakeWindow();
    tmRecoverStartScripts(win, storage);

    win.fail(MODULE);
    expect(win.reloads).toBe(1);
    expect(tmReadRecoveryMark(storage)?.kind).toBe('main');

    // The reloaded document loses it again.
    const again = new FakeWindow();
    tmRecoverStartScripts(again, storage);
    again.fail(MODULE);
    expect(again.reloads).toBe(0);
  });

  it.each<[string, (win: FakeWindow) => void]>([
    ['offline', (win) => (win.navigator.onLine = false)],
    ['with no service worker controlling the page', (win) => (win.navigator.serviceWorker = { controller: null })],
    ['in a browser with no service workers', (win) => delete win.navigator.serviceWorker],
  ])('leaves the document as it is when the main bundle is lost %s, writing no mark', (_case, set) => {
    const storage = new TmFakeStorage();
    const win = new FakeWindow();
    set(win);
    tmRecoverStartScripts(win, storage);
    win.fail(MODULE);
    expect(win.reloads).toBe(0);
    expect(tmReadRecoveryMark(storage)).toBeNull();
  });

  it('ignores errors that are not a module script failing to load', () => {
    const storage = new TmFakeStorage();
    const win = new FakeWindow();
    tmRecoverStartScripts(win, storage);

    // A runtime error, whose target is the window; an image; a classic script.
    win.fail(win);
    win.fail({ localName: 'img' });
    win.fail({ localName: 'script', type: '' });
    expect(win.reloads).toBe(0);
    expect(tmReadRecoveryMark(storage)).toBeNull();
  });
});

describe('the recovery of a script the boot side lost', () => {
  it('reloads once, online under a service worker, with a mark of its kind', () => {
    const storage = new TmFakeStorage();
    const win = new FakeWindow();
    tmRecoverLostScript(win, storage, 'boot');
    tmRecoverLostScript(win, storage, 'boot');
    expect(win.reloads).toBe(1);
    expect(tmReadRecoveryMark(storage)?.kind).toBe('boot');
  });

  it('never reloads offline, or with no service worker controlling the page', () => {
    const storage = new TmFakeStorage();
    const offline = new FakeWindow();
    offline.navigator.onLine = false;
    tmRecoverLostScript(offline, storage, 'boot');
    const uncontrolled = new FakeWindow();
    uncontrolled.navigator.serviceWorker = { controller: null };
    tmRecoverLostScript(uncontrolled, storage, 'boot');
    expect([offline.reloads, uncontrolled.reloads]).toEqual([0, 0]);
    expect(tmReadRecoveryMark(storage)).toBeNull();
  });
});
