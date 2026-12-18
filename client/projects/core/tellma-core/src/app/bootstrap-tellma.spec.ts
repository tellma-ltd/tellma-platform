// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { provideLocationMocks } from '@angular/common/testing';
import type { ApplicationRef, Type } from '@angular/core';
import { Router } from '@angular/router';
import { provideTellmaStateTesting, provideTellmaTesting, TmFakeApi, tmWarmTenant } from '@tellma/core-testing';

import type { TmBootResult, TmBootState } from '../boot/tm-boot-types';
import { TM_T17, TM_T17_DOCS, tmLoadTestPage, tmRouteTestConfig, TmTestPage } from '../routes/tm-app.testing.util';
import { TmClientStore } from '../state/store/tm-client-store';
import { tmReadRecoveryMark } from '../boot/tm-script-recovery';
import { TmFakeStorage } from '../state/tm-storage.testing.util';
import { bootstrapTellma, tmMissingBoot } from './bootstrap-tellma';
import { provideTellma } from './provide-tellma';

/** The window, with the boot script's result. */
const host = globalThis as { __tmBoot?: TmBootResult };

/** A boot script's result. */
function bootResult(state: TmBootState): TmBootResult {
  return { state, profile: null, record: null, cold: false, auto: null, mark: null, showPage: vi.fn() };
}

/** Runs the pending tasks: the answers and loads a navigation started. */
async function settle(app?: ApplicationRef): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve));
    app?.tick();
  }
}

describe('bootstrapTellma', () => {
  let element: HTMLElement;

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('tm-app'));
  });

  afterEach(() => {
    delete host.__tmBoot;
    element.remove();
    vi.restoreAllMocks();
  });

  it.each<TmBootState>(['redirect', 'page'])('starts nothing while the boot script decided %s', async (state) => {
    host.__tmBoot = bootResult(state);
    const started = vi.fn();
    void bootstrapTellma({ providers: [] }).then(started, started);
    await settle();
    expect(started).not.toHaveBeenCalled();
    expect(element.childElementCount).toBe(0);
  });

  it('starts nothing, and says so in development, when no boot script ran', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const started = vi.fn();
    void bootstrapTellma({ providers: [] }).then(started, started);
    await settle();
    expect(started).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/no boot script ran/));
  });

  it('reloads the document once in production when no boot script ran, as tm-boot.js was lost, online under a service worker', () => {
    const storage = new TmFakeStorage();
    const browser = { reloads: 0, location: { reload: () => void browser.reloads++ }, navigator: { onLine: true, serviceWorker: { controller: {} } } };
    tmMissingBoot(false, browser, storage);
    expect(browser.reloads).toBe(1);
    expect(tmReadRecoveryMark(storage)?.kind).toBe('boot');

    // The reloaded document finds no boot result again: the mark holds it to one reload.
    tmMissingBoot(false, browser, storage);
    expect(browser.reloads).toBe(1);
  });

  it('never reloads in production when no boot script ran offline, or with no service worker controlling the page, nor in development', () => {
    const storage = new TmFakeStorage();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const browser = (onLine: boolean, controller: unknown) => ({ location: { reload: vi.fn() }, navigator: { onLine, serviceWorker: { controller } } });
    const offline = browser(false, {});
    const uncontrolled = browser(true, null);
    const development = browser(true, {});
    tmMissingBoot(false, offline, storage);
    tmMissingBoot(false, uncontrolled, storage);
    tmMissingBoot(true, development, storage);
    expect([offline, uncontrolled, development].map((each) => each.location.reload.mock.calls.length)).toEqual([0, 0, 0]);
    expect(tmReadRecoveryMark(storage)).toBeNull();
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/no boot script ran/));
  });

  it('boots a fake-API app that routes and renders a skeleton, then a warm page, with no answer from the server', async () => {
    host.__tmBoot = bootResult('run');
    const app = await bootstrapTellma({
      providers: [provideTellma(tmRouteTestConfig()), provideTellmaTesting(), provideTellmaStateTesting(), provideLocationMocks()],
    });
    try {
      // No call to the server is ever answered.
      const api = app.injector.get(TmFakeApi);
      for (const route of ['client/sync', '/bff/user', '/api/distribution-info']) {
        api.respond(route, () => new Promise(() => undefined));
      }
      await tmWarmTenant(app.injector.get(TmClientStore), TM_T17, TM_T17_DOCS);

      // The navigation's own frame draws the skeleton; the page follows once its chunk loads.
      let loaded!: (page: Type<unknown>) => void;
      tmLoadTestPage.mockImplementationOnce(() => new Promise((resolve) => (loaded = resolve)));
      await app.injector.get(Router).navigateByUrl('/17/credit-review');
      app.tick();
      expect(element.querySelector('tm-tenant-shell tm-route-host tm-page-skeleton')).not.toBeNull();
      loaded(TmTestPage);
      await settle(app);
      expect(element.querySelector('tm-route-host tm-test-page')).not.toBeNull();
      expect(element.querySelector('tm-page-skeleton')).toBeNull();
    } finally {
      app.destroy();
    }
  });
});
