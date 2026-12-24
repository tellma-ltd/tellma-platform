// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { createEnvironmentInjector, DestroyRef, EnvironmentInjector, type EnvironmentProviders, Injectable, Injector, type Provider, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTellmaStateTesting, provideTellmaTesting, TmFakeApi, TmFakeTelemetry } from '@tellma/core-testing';
import { ɵtmModalOpened } from '@tellma/core-ui/overlay';
import { TmToasts } from '@tellma/core-ui/toast';

import { TM_API_HOST } from '../api/tm-api-host';
import { TM_API_UPDATES, TM_ERRORS_LOAD, TM_UPDATES_LOAD, type TmApiUpdateCheck, type TmUpdatesModule } from '../api/tm-api-seams';
import { tmAnswer, TmFakeApiHost, TmFakeApiUpdates } from '../api/tm-api.testing.util';
import { TM_RECOVERY_KEY, TM_RECOVERY_WINDOW_MS, tmReadRecoveryMark } from '../boot/tm-script-recovery';
import type { TmPageContext } from '../context/tm-page-context';
import { TmPageContexts } from '../context/tm-page-contexts';
import { TmLocalization } from '../l10n/tm-localization';
import { tmRouteTestConfig } from '../routes/tm-app.testing.util';
import { TM_SESSION_HOST } from '../session/tm-session-host';
import { TmFakeSessionHost } from '../session/tm-session.testing.util';
import { provideTellma } from './provide-tellma';
import { tmChunkFailure, TmChunkRecovery, tmPressFailure } from './tm-chunk-recovery';

/** What a module that failed to load rejects with in Chromium. */
const LOST = new TypeError('Failed to fetch dynamically imported module: https://acme.example/chunk-ABC.js');

/** Whether a promise settles within a few tasks: a reloading document's never does. */
async function settles(promise: Promise<unknown>): Promise<boolean> {
  let settled = false;
  void promise.then(() => (settled = true));
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve));
  }
  return settled;
}

/** The fake network of the last {@link rig}: the server answers its probe unless a test fails it. */
let network: TmFakeApiHost;

/**
 * Configures an app with the real recovery over a fake browser: online,
 * with a worker controlling the page, and a server that answers.
 *
 * @param update - What the worker's update check answers; `null` keeps the
 *   app's own update check, which loads the update service's entry point.
 * @param load - What loading the update service's entry point settles with; it loads when omitted.
 * @param providers - The app's own providers; none but the test providers' when omitted.
 * @returns The fake browser, whose reloads, session storage and navigator the test reads and sets.
 */
function rig(
  update: TmApiUpdateCheck | null = 'none',
  load: () => Promise<TmUpdatesModule | null> = () => Promise.resolve(null),
  providers: readonly (Provider | EnvironmentProviders)[] = [],
): TmFakeSessionHost {
  const host = new TmFakeSessionHost();
  network = new TmFakeApiHost();
  network.responder = () => tmAnswer(200);
  TestBed.configureTestingModule({
    providers: [
      ...providers,
      provideTellmaTesting(),
      // The real recovery, in place of the test providers' one that declines.
      { provide: TmChunkRecovery, useClass: TmChunkRecovery },
      { provide: TM_SESSION_HOST, useValue: host },
      { provide: TM_API_HOST, useValue: network },
      ...(update === null ? [] : [{ provide: TM_API_UPDATES, useValue: { check: () => Promise.resolve(update) } }]),
      { provide: TM_UPDATES_LOAD, useValue: load },
    ],
  });
  return host;
}

/**
 * A page context, as a routed page or a dialog over it registers it.
 *
 * @param state - Its state.
 * @param overlay - Whether it is a dialog's.
 */
function context(state: Record<string, unknown>, overlay = false): TmPageContext {
  return {
    kind: 'custom',
    routeTemplate: '/:t/credit-review',
    title: signal('Credit review'),
    status: signal('ready'),
    state: signal(state),
    errors: signal([]),
    actions: signal([]),
    ...(overlay && { overlay: true }),
  } as TmPageContext;
}

/** The app's injector. */
function injector(): Injector {
  return TestBed.inject(Injector);
}

describe('the recovery reload of a chunk that failed to load', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('asks the worker for an update first: a newer version shows client-outdated and never reloads', async () => {
    const host = rig('ready');
    expect(await tmChunkFailure(injector(), LOST, 'route')).toBe('client-outdated');
    expect(host.reloads).toBe(0);
    expect(tmReadRecoveryMark(host.sessionStorage)).toBeNull();
  });

  it('reloads the document once with no update to blame, and its promise never settles', async () => {
    const host = rig('none');
    const shown = tmChunkFailure(injector(), LOST, 'route');
    expect(await settles(shown)).toBe(false);
    expect(host.reloads).toBe(1);
    expect(tmReadRecoveryMark(host.sessionStorage)).toEqual({ at: expect.any(Number), kind: 'route' });
  });

  it.each<TmApiUpdateCheck>(['disabled', 'unreachable'])(
    'shows offline, with no reload, when the worker answers %s: no worker answers the page, or the server is out of reach',
    async (update) => {
      const host = rig(update);
      expect(await tmChunkFailure(injector(), LOST, 'route')).toBe('offline');
      expect(host.reloads).toBe(0);
      expect(tmReadRecoveryMark(host.sessionStorage)).toBeNull();
    },
  );

  it("reloads once when the update service's own chunk was lost too, on a page a worker serves, once a probe past the worker reaches the server", async () => {
    const host = rig('unreachable', () => Promise.reject(LOST));
    const shown = tmChunkFailure(injector(), LOST, 'lazy');
    expect(await settles(shown)).toBe(false);
    expect(host.reloads).toBe(1);
    expect(tmReadRecoveryMark(host.sessionStorage)).toEqual({ at: expect.any(Number), kind: 'lazy' });
    expect(network.requests.map((request) => [request.url, request.init.headers])).toEqual([['/health/live', { 'ngsw-bypass': 'true' }]]);
  });

  it("reloads through the app's own update check, which answers a lost entry point as unreachable", async () => {
    const host = rig(null, () => Promise.reject(LOST));
    expect(await TestBed.inject(TM_API_UPDATES).check()).toBe('unreachable');
    expect(await settles(tmChunkFailure(injector(), LOST, 'route'))).toBe(false);
    expect(host.reloads).toBe(1);
  });

  /**
   * A loader of the update service's entry point whose chunk is lost once
   * and then loads, as when the loss ends between two asks.
   *
   * @param update - What the loaded service's check answers.
   */
  function lostOnce(update: TmApiUpdateCheck): () => Promise<TmUpdatesModule | null> {
    @Injectable()
    class Updates {
      readonly check = (): Promise<TmApiUpdateCheck> => Promise.resolve(update);
    }
    TestBed.configureTestingModule({ providers: [Updates] });
    let asked = 0;
    return () => (asked++ === 0 ? Promise.reject(LOST) : Promise.resolve({ TmUpdates: Updates } as unknown as TmUpdatesModule));
  }

  it.each<TmApiUpdateCheck>(['none', 'unreachable'])(
    "reloads once when the update service's chunk was lost and a second ask gets it, whose check answers %s",
    async (update) => {
      const host = rig(null, lostOnce(update));
      expect(await settles(tmChunkFailure(injector(), LOST, 'route'))).toBe(false);
      expect(host.reloads).toBe(1);
      expect(tmReadRecoveryMark(host.sessionStorage)).toEqual({ at: expect.any(Number), kind: 'route' });
    },
  );

  it("shows client-outdated, with no reload, when the update service's chunk loads on a second ask and finds a newer version", async () => {
    const host = rig(null, lostOnce('ready'));
    expect(await tmChunkFailure(injector(), LOST, 'route')).toBe('client-outdated');
    expect(host.reloads).toBe(0);
  });

  it("shows offline, with no reload, when the update service's chunk was lost and the server does not answer a probe past the worker", async () => {
    const host = rig('unreachable', () => Promise.reject(LOST));
    network.responder = () => new TypeError('Failed to fetch');
    expect(await tmChunkFailure(injector(), LOST, 'lazy')).toBe('offline');
    expect(host.reloads).toBe(0);
    expect(network.requests).toHaveLength(1);
    expect(tmReadRecoveryMark(host.sessionStorage)).toBeNull();
  });

  it.each<[string, (host: TmFakeSessionHost) => void, () => Promise<TmUpdatesModule | null>]>([
    ['the browser is offline', (host) => (host.navigator.onLine = false), () => Promise.reject(LOST)],
    ['no worker controls the page', (host) => (host.navigator.serviceWorker = { controller: null }), () => Promise.reject(LOST)],
    ['the browser has no service workers', (host) => delete host.navigator.serviceWorker, () => Promise.reject(LOST)],
    ['the update service failed to load for another reason', () => undefined, () => Promise.reject(new TypeError('Failed to fetch'))],
  ])(
    "shows offline, with no reload, when the update service's chunk did not load and %s",
    async (_case, arrange, load) => {
      const host = rig('unreachable', load);
      arrange(host);
      expect(await tmChunkFailure(injector(), LOST, 'lazy')).toBe('offline');
      expect(host.reloads).toBe(0);
      expect(tmReadRecoveryMark(host.sessionStorage)).toBeNull();
    },
  );

  it('says and reports nothing for a reload this document starts: two failures before its first page, the first reloading', async () => {
    const host = rig('none');
    void tmChunkFailure(injector(), LOST, 'route');
    await settles(Promise.resolve());
    // The page is on its way out while online, so the second one's caller never gets a view to show; nor does one that is no module's.
    expect(await settles(tmChunkFailure(injector(), LOST, 'lazy'))).toBe(false);
    expect(await settles(tmChunkFailure(injector(), new TypeError('Failed to fetch'), 'lazy'))).toBe(false);
    TestBed.inject(TmChunkRecovery).ɵlanded();
    expect(host.reloads).toBe(1);
    expect(TestBed.inject(TmFakeTelemetry).recent()).toEqual([]);
    expect(tmReadRecoveryMark(host.sessionStorage)).toEqual({ at: expect.any(Number), kind: 'route' });
  });

  it("never reports a mark from this document's own time, as one it started", () => {
    const host = rig('none');
    host.sessionStorage.setItem(TM_RECOVERY_KEY, JSON.stringify({ at: Date.now(), kind: 'route' }));
    TestBed.inject(TmChunkRecovery).ɵlanded();
    expect(TestBed.inject(TmFakeTelemetry).recent()).toEqual([]);
    expect(tmReadRecoveryMark(host.sessionStorage)?.sent).toBeUndefined();
  });

  it('shows offline for a failure that is no module, and on a page in a picker, with no reload', async () => {
    const host = rig('none');
    expect(await tmChunkFailure(injector(), new TypeError('Failed to fetch'), 'lazy')).toBe('offline');
    expect(await tmChunkFailure(injector(), LOST, false)).toBe('offline');
    expect(host.reloads).toBe(0);
  });

  it('reloads at most once per tab within the window: a failure inside it shows offline', async () => {
    const host = rig('none');
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    void tmChunkFailure(injector(), LOST, 'route');
    await settles(Promise.resolve());
    expect(host.reloads).toBe(1);

    // The reload's own document: the same tab's session storage, a new app.
    TestBed.resetTestingModule();
    const next = rig('none');
    TestBed.inject(TM_SESSION_HOST).sessionStorage!.setItem(TM_RECOVERY_KEY, host.sessionStorage.getItem(TM_RECOVERY_KEY)!);
    now.mockReturnValue(1_000_000 + TM_RECOVERY_WINDOW_MS - 1);
    expect(await tmChunkFailure(injector(), LOST, 'lazy')).toBe('offline');
    expect(next.reloads).toBe(0);
    // That reload did not land: its document failed before its first navigation did.
    expect(TestBed.inject(TmFakeTelemetry).recent().map((item) => [item.name, item.props])).toEqual([
      ['tm.sw.recovery-reload', { kind: 'route', loaded: false }],
    ]);

    // Past the window, a later loss reloads again.
    now.mockReturnValue(1_000_000 + TM_RECOVERY_WINDOW_MS);
    void tmChunkFailure(injector(), LOST, 'lazy');
    await settles(Promise.resolve());
    expect(next.reloads).toBe(1);
  });

  it('keeps the view, with no reload, while the page or a dialog over it holds unsaved changes', async () => {
    const host = rig('none');
    const lifetime = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const contexts = TestBed.inject(TmPageContexts);
    contexts.register(context({ dirty: true }), lifetime.get(DestroyRef));
    expect(await tmChunkFailure(injector(), LOST, 'lazy')).toBe('offline');
    lifetime.destroy();

    // A dialog's form with unsaved changes, over a clean page.
    const dialog = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    contexts.register(context({ dirty: false }), dialog.get(DestroyRef));
    contexts.register(
      { ...context({}, true), form: { fields: signal([]), dirty: signal(true), assisted: signal(new Set()), propose: () => false } },
      dialog.get(DestroyRef),
    );
    expect(await tmChunkFailure(injector(), LOST, 'lazy')).toBe('offline');
    dialog.destroy();
    expect(host.reloads).toBe(0);

    // Once nothing is at stake, the same failure reloads.
    void tmChunkFailure(injector(), LOST, 'lazy');
    await settles(Promise.resolve());
    expect(host.reloads).toBe(1);
  });

  it('keeps the view, with no reload, while an open dialog holds input or does not say whether it does', async () => {
    const host = rig('none');
    for (const unsaved of [() => true, undefined]) {
      const close = ɵtmModalOpened(document.createElement('div'), unsaved);
      expect(await tmChunkFailure(injector(), LOST, 'lazy')).toBe('offline');
      close();
    }
    expect(host.reloads).toBe(0);

    // A dialog that holds none does not keep the document.
    const close = ɵtmModalOpened(document.createElement('div'), () => false);
    void tmChunkFailure(injector(), LOST, 'lazy');
    await settles(Promise.resolve());
    close();
    expect(host.reloads).toBe(1);
  });

  it('keeps the view, with no reload, while a write is in flight', async () => {
    const host = rig('none');
    const api = TestBed.inject(TmFakeApi);
    api.respond('customers/save', () => new Promise(() => undefined));
    void api.write('customers/save', {});
    expect(await tmChunkFailure(injector(), LOST, 'lazy')).toBe('offline');
    expect(host.reloads).toBe(0);
  });

  it('reports a reload once, as the document it started lands, and only then', () => {
    const host = rig('none');
    // The document before this one reloaded a moment before this one started.
    host.sessionStorage.setItem(TM_RECOVERY_KEY, JSON.stringify({ at: performance.timeOrigin - 100, kind: 'main' }));
    const recovery = TestBed.inject(TmChunkRecovery);
    recovery.ɵlanded();
    recovery.ɵlanded();
    const telemetry = TestBed.inject(TmFakeTelemetry);
    expect(telemetry.recent().map((item) => [item.name, item.props])).toEqual([['tm.sw.recovery-reload', { kind: 'main', loaded: true }]]);
    expect(tmReadRecoveryMark(host.sessionStorage)?.sent).toBe(true);

    // The next document finds it reported.
    TestBed.resetTestingModule();
    const next = rig('none');
    next.sessionStorage.setItem(TM_RECOVERY_KEY, host.sessionStorage.getItem(TM_RECOVERY_KEY)!);
    TestBed.inject(TmChunkRecovery).ɵlanded();
    expect(TestBed.inject(TmFakeTelemetry).recent()).toEqual([]);
  });

  it('reports a reload whose document never ran the app as not loaded, from a later document', () => {
    const host = rig('none');
    // The boot script reloaded for a lost main bundle a minute ago, and that document lost it again.
    host.sessionStorage.setItem(TM_RECOVERY_KEY, JSON.stringify({ at: performance.timeOrigin - 60_000, kind: 'main' }));
    TestBed.inject(TmChunkRecovery).ɵlanded();
    expect(TestBed.inject(TmFakeTelemetry).recent().map((item) => [item.name, item.props])).toEqual([
      ['tm.sw.recovery-reload', { kind: 'main', loaded: false }],
    ]);
  });
});

describe('a press whose code failed to load', () => {
  /** The page behind the error views' Reload, which counts its reloads. */
  let page: TmFakeApiUpdates;

  /**
   * Starts an app over a worker that answers the update check so, and waits for its strings.
   *
   * @param update - What the update check answers.
   * @param providers - The app's own providers.
   */
  async function start(update: TmApiUpdateCheck, providers: readonly Provider[] = []): Promise<TmFakeSessionHost> {
    const { ɵTM_RELOAD_HOST } = await import('@tellma/core/errors');
    page = new TmFakeApiUpdates();
    const host = rig(update, undefined, [
      provideTellma(tmRouteTestConfig()),
      provideTellmaStateTesting(),
      { provide: ɵTM_RELOAD_HOST, useValue: page },
      ...providers,
    ]);
    const retry = TestBed.inject(TmLocalization).ɵtext('tm.errors.retry');
    await vi.waitFor(() => expect(retry()).toBe('Try again'));
    return host;
  }

  /** The open toast's text and its action, or `null` with none. */
  const toast = (): { text: string; action: HTMLButtonElement } | null => {
    const card = document.querySelector('.tm-toast');
    return card && { text: card.textContent!.replace(/\s+/g, ' ').trim(), action: card.querySelector<HTMLButtonElement>('.tm-toast__action')! };
  };

  /** Draws what changed, and lets a closed toast's action run. */
  async function settle(): Promise<void> {
    TestBed.tick();
    await settles(Promise.resolve());
    TestBed.tick();
  }

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('reloads the document once, and says nothing', async () => {
    const host = await start('none');
    expect(await settles(tmPressFailure(injector(), LOST))).toBe(false);
    expect(host.reloads).toBe(1);
    await settle();
    expect(toast()).toBeNull();
  });

  it('says the browser is offline, keeps saying it while Try again is pressed offline, and reloads on Try again once back online', async () => {
    const host = await start('unreachable');
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce').mockResolvedValue();
    await tmPressFailure(injector(), LOST);
    await settle();
    expect(toast()?.text).toContain("You're offline Check your connection, then try again.");
    expect(toast()?.action.textContent?.trim()).toBe('Try again');

    toast()!.action.click();
    await settle();
    expect(announce).toHaveBeenCalledExactlyOnceWith("You're offline");
    expect(toast()?.text).toContain('Check your connection, then try again.');
    expect(host.reloads).toBe(0);

    online.mockReturnValue(true);
    toast()!.action.click();
    await settle();
    expect(host.reloads).toBe(1);
    expect(toast()).toBeNull();
  });

  it('says at once that a reload could lose unsaved work, keeps saying it while it could, and reloads on Try again once it could not', async () => {
    const host = await start('none');
    const close = ɵtmModalOpened(document.createElement('div'), () => true);
    onTestFinished(close);
    await tmPressFailure(injector(), LOST);
    await settle();
    const blocked = 'This needs a reload, which could lose unsaved work.';
    expect(toast()?.text).toContain(blocked);
    toast()!.action.click();
    await settle();
    expect(toast()?.text).toContain(blocked);
    expect(host.reloads).toBe(0);

    close();
    toast()!.action.click();
    await settle();
    expect(host.reloads).toBe(1);
    expect(toast()).toBeNull();
  });

  it("says the app was updated when a newer version is why, with the error views' Reload, which gets that version first", async () => {
    const host = await start('ready');
    await tmPressFailure(injector(), LOST);
    await settle();
    expect(toast()?.text).toMatch(/^.+ was updated Reload to continue\./);
    expect(toast()?.action.textContent?.trim()).toBe('Reload');
    toast()!.action.click();
    await vi.waitFor(() => expect(page.reloads).toBe(1));
    // The update reloaded the page, not the plain reload of Try again.
    expect(host.reloads).toBe(0);
  });

  it('keeps saying the app was updated while unsaved work stands in the way of its Reload', async () => {
    const host = await start('failed');
    const close = ɵtmModalOpened(document.createElement('div'), () => true);
    onTestFinished(close);
    await tmPressFailure(injector(), LOST);
    await settle();
    const blocked = /^.+ was updated This needs a reload, which could lose unsaved work\./;
    expect(toast()?.text).toMatch(blocked);
    toast()!.action.click();
    await vi.waitFor(() => (TestBed.tick(), expect(toast()?.text).toMatch(blocked)));
    expect([host.reloads, page.reloads]).toEqual([0, 0]);
  });

  it("loads the document again on Reload when the error views' code is lost too, keeping it over unsaved work", async () => {
    const host = await start('ready', [{ provide: TM_ERRORS_LOAD, useValue: () => Promise.reject(LOST) }]);
    await tmPressFailure(injector(), LOST);
    await settle();
    const close = ɵtmModalOpened(document.createElement('div'), () => true);
    onTestFinished(close);
    toast()!.action.click();
    await settle();
    expect(toast()?.text).toMatch(/^.+ was updated This needs a reload, which could lose unsaved work\./);
    expect(host.reloads).toBe(0);
    close();
    toast()!.action.click();
    await settle();
    expect(host.reloads).toBe(1);
  });

  it('does nothing for a failure that is no module: the next press loads again in place', async () => {
    const host = await start('none');
    const show = vi.spyOn(TestBed.inject(TmToasts), 'show');
    await tmPressFailure(injector(), new Error('The chunk threw as it ran.'));
    expect(host.reloads).toBe(0);
    expect(show).not.toHaveBeenCalled();
  });
});
