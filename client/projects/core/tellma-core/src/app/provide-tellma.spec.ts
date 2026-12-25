// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { provideLocationMocks } from '@angular/common/testing';
import {
  type ApplicationConfig,
  ApplicationInitStatus,
  Component,
  inject,
  Injectable,
  type Provider,
  provideZonelessChangeDetection,
  type Type,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import {
  provideTellmaStateTesting,
  provideTellmaTesting,
  TmFakeApi,
  TmFakeTelemetry,
  tmTestEntitiesChunk,
  tmTestMetadata,
} from '@tellma/core-testing';

import { TmApi } from '../api/tm-api';
import { TM_UPDATES_LOAD } from '../api/tm-api-seams';
import { TmHttpApi } from '../api/tm-http-api';
import { TM_ATTENTION_DOCUMENTS } from '../attention/tm-attention-documents';
import { TmBanners } from '../attention/tm-banners';
import { TM_BOOT_RESULT } from '../boot/tm-boot-result';
import { tmRecoverLostScript } from '../boot/tm-script-recovery';
import type { TmBootResult } from '../boot/tm-boot-types';
import { tmFeature } from '../declarations/tm-feature';
import { tmEntity } from '../entity/tm-entity-declaration';
import { TM_CLIENT_METADATA, TmClientMetadataStore } from '../metadata/tm-client-metadata';
import type { TmMetadataLoaders } from '../metadata/tm-metadata-loaders';
import { TM_SESSION_HOST } from '../session/tm-session-host';
import { TmFakeSessionHost } from '../session/tm-session.testing.util';
import { TM_LEADER_DOCUMENTS } from '../state/leader/tm-leader-documents';
import { TmClientStore } from '../state/store/tm-client-store';
import { TM_STORE_EXTRA_FORMATS } from '../state/store/tm-doc-formats';
import { TM_STATE_PARTS } from '../state/tm-state-parts';
import { provideTellma, tmAppConfigOf } from './provide-tellma';
import type { TmAppConfig, TmLanguageDefinition, TmStringTable } from './tm-app-config';
import { TM_APP_DECLARATIONS } from './tm-app-declarations';
import { TM_LEADER_LOAD, TM_RECENTS_LOAD, type TmLeaderModule, type TmRecentsModule } from './tm-app-init';

/** Loaders over the test metadata, which the startup initializer calls. */
const loaders: TmMetadataLoaders = {
  core: () => Promise.resolve(tmTestMetadata()),
  entities: () => Promise.resolve(tmTestEntitiesChunk()),
  contracts: () => Promise.resolve({ fingerprints: {}, long: [], idempotent: [] }),
  strings: {},
};

/** How many times the stand-in for the recent pages' service was created. */
let recentsCreated = 0;

/** A stand-in for the recent pages' service, which counts its creations. */
@Injectable({ providedIn: 'root' })
class TmCountedRecents {
  /** Counts the creation. */
  constructor() {
    recentsCreated++;
  }
}

/** How many times the stand-in for the leader election was created. */
let electionsCreated = 0;

/** A stand-in for the leader election, which counts its creations. */
@Injectable({ providedIn: 'root' })
class TmCountedElection {
  /** Counts the creation. */
  constructor() {
    electionsCreated++;
  }
}

/** A page with nothing on it, for a navigation that must end on one. */
@Component({ template: '' })
class TmBlankPage {}

/** A stand-in for the recent pages' service that fails to start. */
@Injectable({ providedIn: 'root' })
class TmFailingRecents {
  /** Fails. */
  constructor() {
    throw new Error('The recent pages failed to start.');
  }
}

/** An app configuration with one feature. */
const config: TmAppConfig = {
  metadata: loaders,
  languages: [{ code: 'en', dir: 'ltr', strings: () => Promise.resolve({ tm: {}, tmUi: {} }) }],
  features: [tmFeature({ key: 'acme', entities: [tmEntity('acme.Customer', { order: 1 })] })],
};

describe('provideTellma', () => {
  it('provides the merged declarations, built from the loaded metadata', () => {
    TestBed.configureTestingModule({ providers: [provideTellma(config), provideTellmaTesting(), provideTellmaStateTesting()] });
    TestBed.inject(TmClientMetadataStore).set(tmTestMetadata());

    const declarations = TestBed.inject(TM_APP_DECLARATIONS);
    expect(declarations.features).toEqual(['core', 'acme']);
    expect(declarations.entities.get('acme.Customer')?.['order']).toBe(1);
    expect(declarations.reports.map((report) => report.key)).toEqual(['acme-credit-exposure']);
  });

  it('registers the attention documents as leader documents, with their store formats', () => {
    TestBed.configureTestingModule({ providers: [provideTellma(config), provideTellmaTesting()] });
    expect(TestBed.inject(TM_LEADER_DOCUMENTS)).toEqual(TM_ATTENTION_DOCUMENTS);
    expect(TestBed.inject(TM_LEADER_DOCUMENTS).map(({ name, route }) => ({ name, route }))).toEqual([
      { name: 'inbox', route: 'inbox/summary' },
      { name: 'assignments', route: 'assignments/summary' },
    ]);
    expect(TestBed.inject(TM_STORE_EXTRA_FORMATS)).toEqual({ inbox: 3, assignments: 3 });
  });

  it('starts the offline banner, which shows once the server has been unreachable for 5 s', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
    try {
      // The recent pages never load, so no startup work outlives the test.
      const recents: Provider = { provide: TM_RECENTS_LOAD, useValue: () => new Promise<never>(() => undefined) };
      TestBed.configureTestingModule({ providers: [provideTellma(config), provideTellmaTesting(), provideTellmaStateTesting(), recents] });
      const api = TestBed.inject(TmFakeApi);
      const banners = TestBed.inject(TmBanners);
      TestBed.tick();
      api.setOnline(false);
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(5000);
      expect(banners.ɵhead()?.options.id).toBe('tm.offline');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('TM_CLIENT_METADATA', () => {
  it('reads the Core chunk the boot sequence keeps', () => {
    const metadata = tmTestMetadata();
    TestBed.inject(TmClientMetadataStore).set(metadata);
    expect(TestBed.inject(TM_CLIENT_METADATA)).toBe(metadata);
  });

  it('throws when injected before the Core chunk is loaded', () => {
    expect(() => TestBed.inject(TM_CLIENT_METADATA)).toThrow(/The client metadata is not loaded yet/);
  });
});

describe('tmAppConfigOf', () => {
  it('finds the config provideTellma received, however deep its providers nest', () => {
    const appConfig: ApplicationConfig = {
      providers: [provideZonelessChangeDetection(), [[provideTellma(config)]]],
    };
    expect(tmAppConfigOf(appConfig)).toBe(config);
  });

  it('answers null when no provider came from provideTellma', () => {
    expect(tmAppConfigOf({ providers: [provideZonelessChangeDetection()] })).toBeNull();
    expect(tmAppConfigOf({ providers: [] })).toBeNull();
  });
});

describe('the startup sequence', () => {
  /** The test page's own address, restored after each case. */
  const address = location.pathname + location.search + location.hash;
  /** The test page's own language, restored after each case. */
  const pageLanguage = document.documentElement.lang;

  afterEach(() => {
    history.replaceState(history.state, '', address);
    TestBed.resetTestingModule();
    document.documentElement.lang = pageLanguage;
  });

  /** A boot result whose boot page the spec watches. */
  function bootResult(): TmBootResult {
    return { state: 'run', profile: null, record: null, cold: false, auto: null, mark: null, showPage: vi.fn() };
  }

  /** Configures the app over the given loaders, providers and languages, and starts its initializers. */
  function start(metadata: TmMetadataLoaders, providers: readonly Provider[] = [], languages = config.languages): Promise<unknown> {
    TestBed.configureTestingModule({
      providers: [
        provideTellma({ ...config, metadata, languages }),
        provideTellmaTesting(),
        provideTellmaStateTesting(),
        provideLocationMocks(),
        ...providers,
      ],
    });
    return TestBed.inject(ApplicationInitStatus).donePromise;
  }

  /** Ends the app's first navigation on a blank page, as the first page's arrival does. */
  async function firstPage(): Promise<void> {
    const router = TestBed.inject(Router);
    router.resetConfig([{ path: '**', component: TmBlankPage }]);
    await router.navigateByUrl('/first');
  }

  /**
   * Makes the browser idle one task after it is asked, for a case whose work
   * waits for idle. A machine busy with other suites may not be idle for
   * seconds, and how soon it is says nothing of the app.
   */
  function idleAtOnce(): void {
    const idle = vi.spyOn(window, 'requestIdleCallback').mockImplementation((callback) => {
      return window.setTimeout(() => callback({ didTimeout: false, timeRemaining: () => 50 }), 0);
    });
    onTestFinished(() => idle.mockRestore());
  }

  it.each(['core', 'strings'])('shows the boot page load-failed when the %s load rejects', async (chunk) => {
    const boot = bootResult();
    const failure = (): Promise<never> => Promise.reject(new TypeError('Failed to fetch'));
    const metadata: TmMetadataLoaders = chunk === 'core' ? { ...loaders, core: failure } : { ...loaders, strings: { en: failure } };
    let started = false;
    void start(metadata, [{ provide: TM_BOOT_RESULT, useValue: boot }]).then(() => (started = true));

    await vi.waitFor(() => expect(boot.showPage).toHaveBeenCalledWith('load-failed', expect.any(Function)));
    const events = TestBed.inject(TmFakeTelemetry).recent().filter((item) => item.name === 'tm.boot.load-failed');
    expect(events.map((item) => item.props)).toEqual([{ chunk }]);
    // The app never starts under the boot page.
    await new Promise((resolve) => setTimeout(resolve));
    expect(started).toBe(false);
  });

  it('loads the document again once, before the boot page, when the startup loses its Core chunk as a module', async () => {
    const host = new TmFakeSessionHost();
    const lost = (): Promise<never> => Promise.reject(new TypeError('Failed to fetch dynamically imported module: /chunk-core.js'));
    const metadata: TmMetadataLoaders = { ...loaders, core: lost };

    // The first loss, on a page a worker serves while online: the document loads again, with no boot page.
    const first = bootResult();
    void start(metadata, [
      { provide: TM_BOOT_RESULT, useValue: first },
      { provide: TM_SESSION_HOST, useValue: host },
    ]);
    await vi.waitFor(() => expect(host.reloads).toBe(1));
    expect(first.showPage).not.toHaveBeenCalled();
    TestBed.resetTestingModule();

    // The reloaded document loses it too, inside the guard's window: the boot page shows, and nothing reloads.
    const second = bootResult();
    void start(metadata, [
      { provide: TM_BOOT_RESULT, useValue: second },
      { provide: TM_SESSION_HOST, useValue: host },
    ]);
    await vi.waitFor(() => expect(second.showPage).toHaveBeenCalledWith('load-failed', expect.any(Function)));
    expect(host.reloads).toBe(1);
  });

  it.each(['ar', 'en'])('loads the document again once, before the boot page, when the startup loses the %s client tables alone', async (code) => {
    const host = new TmFakeSessionHost();
    const boot = bootResult();
    const lost = (): Promise<never> => Promise.reject(new TypeError(`Failed to fetch dynamically imported module: /chunk-${code}.js`));
    const table = (): Promise<TmStringTable> => Promise.resolve({ tm: {}, tmUi: {} });
    const languages: readonly TmLanguageDefinition[] = [
      { code: 'en', dir: 'ltr', strings: code === 'en' ? lost : table },
      { code: 'ar', dir: 'rtl', strings: code === 'ar' ? lost : table },
    ];
    document.documentElement.lang = 'ar';
    void start(
      { ...loaders, strings: { en: () => Promise.resolve({}), ar: () => Promise.resolve({}) } },
      [
        { provide: TM_BOOT_RESULT, useValue: boot },
        { provide: TM_SESSION_HOST, useValue: host },
      ],
      languages,
    );

    await vi.waitFor(() => expect(host.reloads).toBe(1));
    expect(boot.showPage).not.toHaveBeenCalled();
  });

  it('shows the boot page at once when no worker serves the page that lost its Core chunk', async () => {
    const host = new TmFakeSessionHost();
    delete host.navigator.serviceWorker;
    const boot = bootResult();
    const lost = (): Promise<never> => Promise.reject(new TypeError('Failed to fetch dynamically imported module: /chunk-core.js'));
    void start({ ...loaders, core: lost }, [
      { provide: TM_BOOT_RESULT, useValue: boot },
      { provide: TM_SESSION_HOST, useValue: host },
    ]);
    await vi.waitFor(() => expect(boot.showPage).toHaveBeenCalledWith('load-failed', expect.any(Function)));
    expect(host.reloads).toBe(0);
  });

  it('loads the document again once, and draws nothing over it, when the startup loses both its Core chunk and a string pack', async () => {
    const host = new TmFakeSessionHost();
    const boot = bootResult();
    const lost = (file: string) => (): Promise<never> => Promise.reject(new TypeError(`Failed to fetch dynamically imported module: /${file}`));
    void start({ ...loaders, core: lost('chunk-core.js'), strings: { en: lost('chunk-en.js') } }, [
      { provide: TM_BOOT_RESULT, useValue: boot },
      { provide: TM_SESSION_HOST, useValue: host },
    ]);

    // Both losses are heard; the first reloads, and the second leaves the reloading document as it is.
    await vi.waitFor(() =>
      expect(
        TestBed.inject(TmFakeTelemetry)
          .recent()
          .filter((item) => item.name === 'tm.boot.load-failed')
          .map((item) => item.props),
      ).toEqual(expect.arrayContaining([{ chunk: 'core' }, { chunk: 'strings' }])),
    );
    expect(host.reloads).toBe(1);
    expect(boot.showPage).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: 'the browser is offline',
      host: (host: TmFakeSessionHost): void => void (host.navigator.onLine = false),
      error: new TypeError('Failed to fetch dynamically imported module: /chunk-core.js'),
      bootSide: true,
    },
    {
      name: 'the Core chunk failed some other way than as a lost module',
      host: (): void => undefined,
      error: new Error('boom'),
      // The boot side hears only a module script's error event, never an error of this kind.
      bootSide: false,
    },
    {
      name: 'the browser refuses session storage, so nothing could stop a loop',
      host: (host: TmFakeSessionHost): void => void Object.defineProperty(host, 'sessionStorage', { value: null }),
      error: new TypeError('Failed to fetch dynamically imported module: /chunk-core.js'),
      bootSide: true,
    },
  ])('shows the boot page and loads nothing again when $name', async ({ host: shape, error, bootSide }) => {
    const host = new TmFakeSessionHost();
    shape(host);
    const boot = bootResult();
    void start({ ...loaders, core: () => Promise.reject(error) }, [
      { provide: TM_BOOT_RESULT, useValue: boot },
      { provide: TM_SESSION_HOST, useValue: host },
    ]);
    await vi.waitFor(() => expect(boot.showPage).toHaveBeenCalledWith('load-failed', expect.any(Function)));
    expect(host.reloads).toBe(0);

    // The boot side, over the same browser, reloads nothing either when it hears a lost module.
    if (bootSide) {
      tmRecoverLostScript(host, host.sessionStorage, 'main');
      expect(host.reloads).toBe(0);
    }
  });

  it('drops a trailing slash from the document address before the first navigation', async () => {
    history.replaceState(history.state, '', '/17/centers/?q=x#top');
    await start(loaders);
    expect(location.pathname + location.search + location.hash).toBe('/17/centers?q=x#top');
  });

  it('creates the preferences at startup, so they hear the other tabs from the first frame', async () => {
    await start(loaders);
    // The preferences report their part of the dump once created.
    expect(TestBed.inject(TM_STATE_PARTS).preferences).toBeDefined();
  });

  it('creates the recent pages after the first render, from their entry point', async () => {
    recentsCreated = 0;
    const load = vi.fn(() => Promise.resolve<TmRecentsModule>({ TmRecents: TmCountedRecents }));
    await start(loaders, [{ provide: TM_RECENTS_LOAD, useValue: load }]);
    expect(load).not.toHaveBeenCalled();

    await firstPage();
    TestBed.tick();
    await vi.waitFor(() => expect(recentsCreated).toBe(1));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('creates no recent pages when the app is torn down before their entry point loads', async () => {
    recentsCreated = 0;
    let loaded!: (module: TmRecentsModule) => void;
    const load = vi.fn(() => new Promise<TmRecentsModule>((resolve) => (loaded = resolve)));
    await start(loaders, [{ provide: TM_RECENTS_LOAD, useValue: load }]);
    await firstPage();
    TestBed.tick();
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    const telemetry = TestBed.inject(TmFakeTelemetry);

    TestBed.resetTestingModule();
    loaded({ TmRecents: TmCountedRecents });
    await new Promise((resolve) => setTimeout(resolve));
    expect(recentsCreated).toBe(0);
    expect(telemetry.errors()).toEqual([]);
  });

  it.each([
    ['a failed load of the recent pages', () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'))],
    ['a recent pages service that fails to start', () => Promise.resolve<TmRecentsModule>({ TmRecents: TmFailingRecents })],
  ])('reports %s as an error, and starts all the same', async (_, load) => {
    await start(loaders, [{ provide: TM_RECENTS_LOAD, useValue: load }]);
    await firstPage();
    TestBed.tick();
    const telemetry = TestBed.inject(TmFakeTelemetry);
    await vi.waitFor(() =>
      expect(telemetry.recent().filter((item) => item.name === 'tm.error.captured').map((item) => item.props['where'])).toEqual([
        'tm-recents',
      ]),
    );
  });

  it('loads the recent pages from their entry point by default', async () => {
    const module = await TestBed.inject(TM_RECENTS_LOAD)();
    // The name the startup reads is the one the entry point exports.
    expect(module.TmRecents).toBe((await import('@tellma/core/recents')).TmRecents);
  });

  it('starts the leader election after the first render, from its entry point', async () => {
    electionsCreated = 0;
    const load = vi.fn(() => Promise.resolve<TmLeaderModule>({ ɵTmLeaderElection: TmCountedElection }));
    await start(loaders, [{ provide: TM_LEADER_LOAD, useValue: load }]);
    expect(load).not.toHaveBeenCalled();

    await firstPage();
    TestBed.tick();
    await vi.waitFor(() => expect(electionsCreated).toBe(1));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('reports a failed load of the leader election as an error, and starts all the same', async () => {
    const load = (): Promise<never> => Promise.reject(new TypeError('Failed to fetch dynamically imported module'));
    await start(loaders, [{ provide: TM_LEADER_LOAD, useValue: load }]);
    await firstPage();
    TestBed.tick();
    const telemetry = TestBed.inject(TmFakeTelemetry);
    await vi.waitFor(() =>
      expect(telemetry.recent().filter((item) => item.name === 'tm.error.captured').map((item) => item.props['where'])).toEqual([
        'tm-leader',
      ]),
    );
  });

  it('retries a failed load of the leader election on each navigation until it loads', async () => {
    electionsCreated = 0;
    const failure = (): Promise<never> => Promise.reject(new TypeError('Failed to fetch dynamically imported module'));
    const load = vi.fn<() => Promise<TmLeaderModule>>(failure);
    await start(loaders, [{ provide: TM_LEADER_LOAD, useValue: load }]);
    await firstPage();
    TestBed.tick();
    const telemetry = TestBed.inject(TmFakeTelemetry);
    await vi.waitFor(() => expect(telemetry.errors().length).toBe(1));

    // A navigation retries, and the load fails again: the same failure, reported once.
    await TestBed.inject(Router).navigateByUrl('/second');
    expect(load).toHaveBeenCalledTimes(2);
    await new Promise((resolve) => setTimeout(resolve));
    // The next navigation retries, and the load now succeeds.
    load.mockImplementation(() => Promise.resolve({ ɵTmLeaderElection: TmCountedElection }));
    await TestBed.inject(Router).navigateByUrl('/third');
    await vi.waitFor(() => expect(electionsCreated).toBe(1));
    expect(load).toHaveBeenCalledTimes(3);
    expect(telemetry.errors().length).toBe(1);

    // A loaded election is never loaded again.
    await TestBed.inject(Router).navigateByUrl('/fourth');
    expect(load).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['recent pages', TM_RECENTS_LOAD, { TmRecents: TmCountedElection }],
    ['leader election', TM_LEADER_LOAD, { ɵTmLeaderElection: TmCountedElection }],
    ['update service', TM_UPDATES_LOAD, { TmUpdates: TmCountedElection }],
  ])('tries a failed load of the %s again with no navigation: after a wait, and at once when the server becomes reachable', async (_, token, module) => {
    electionsCreated = 0;
    // The jitter's lower bound, so the first wait is 1.6 s.
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const load = vi.fn<() => Promise<unknown>>(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')));
    await start(loaders, [{ provide: token, useValue: load }]);
    await firstPage();
    TestBed.tick();
    const telemetry = TestBed.inject(TmFakeTelemetry);
    await vi.waitFor(() => expect(telemetry.errors().length).toBe(1));

    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2), { timeout: 5_000 });
    load.mockResolvedValue(module);
    const api = TestBed.inject(TmFakeApi);
    api.setOnline(false);
    TestBed.tick();
    api.setOnline(true);
    TestBed.tick();
    expect(load).toHaveBeenCalledTimes(3);
    await vi.waitFor(() => expect(electionsCreated).toBe(1));
    // The same failure twice is reported once.
    expect(telemetry.errors().length).toBe(1);
  });

  it('tries no failed load again once the app is torn down', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const load = vi.fn(() => Promise.reject<TmLeaderModule>(new TypeError('Failed to fetch dynamically imported module')));
    await start(loaders, [{ provide: TM_LEADER_LOAD, useValue: load }]);
    await firstPage();
    TestBed.tick();
    const telemetry = TestBed.inject(TmFakeTelemetry);
    await vi.waitFor(() => expect(telemetry.errors().length).toBe(1));

    TestBed.resetTestingModule();
    // Past the first wait, which is 1.6 s here.
    await new Promise((resolve) => setTimeout(resolve, 1_900));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('loads the leader election from its entry point by default', async () => {
    const module = await TestBed.inject(TM_LEADER_LOAD)();
    // The name the startup reads is the one the entry point exports.
    expect(module?.ɵTmLeaderElection).toBe((await import('@tellma/core/leader')).ɵTmLeaderElection);
  });

  it('loads the Contracts chunk after the first render, at idle', async () => {
    idleAtOnce();
    const contracts = vi.fn(loaders.contracts);
    await start({ ...loaders, contracts }, [{ provide: TmApi, useExisting: TmHttpApi }]);
    expect(contracts).not.toHaveBeenCalled();

    await firstPage();
    TestBed.tick();
    await vi.waitFor(() => expect(contracts).toHaveBeenCalledTimes(1));
  });

  it("waits for the first page's render, past a redirect and a page chunk still loading, before the work after the first render", async () => {
    idleAtOnce();
    electionsCreated = 0;
    recentsCreated = 0;
    const leader = vi.fn(() => Promise.resolve<TmLeaderModule>({ ɵTmLeaderElection: TmCountedElection }));
    const recents = vi.fn(() => Promise.resolve<TmRecentsModule>({ TmRecents: TmCountedRecents }));
    const contracts = vi.fn(loaders.contracts);
    await start({ ...loaders, contracts }, [
      { provide: TM_LEADER_LOAD, useValue: leader },
      { provide: TM_RECENTS_LOAD, useValue: recents },
      { provide: TmApi, useExisting: TmHttpApi },
    ]);
    const sweep = vi.spyOn(TestBed.inject(TmClientStore), 'ɵsweepOthers');
    // The first navigation is redirected by a guard, then waits for its page's chunk.
    let land: ((page: Type<unknown>) => void) | undefined;
    const router = TestBed.inject(Router);
    router.resetConfig([
      { path: 'start', canActivate: [() => inject(Router).parseUrl('/page')], component: TmBlankPage },
      { path: 'page', loadComponent: () => new Promise<Type<unknown>>((resolve) => (land = resolve)) },
    ]);
    const navigation = router.navigateByUrl('/start');
    await vi.waitFor(() => expect(land).toBeDefined());

    // The app's frames while the outlet is empty start nothing.
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve, 50));
    TestBed.tick();
    expect(leader).not.toHaveBeenCalled();
    expect(recents).not.toHaveBeenCalled();
    expect(contracts).not.toHaveBeenCalled();
    expect(sweep).not.toHaveBeenCalled();

    // The page lands, and the render after it starts the work.
    land!(TmBlankPage);
    await navigation;
    expect(leader).not.toHaveBeenCalled();
    TestBed.tick();
    await vi.waitFor(() => expect(electionsCreated).toBe(1));
    expect(recentsCreated).toBe(1);
    await vi.waitFor(() => expect(contracts).toHaveBeenCalledTimes(1));
    expect(sweep).toHaveBeenCalledOnce();
  });

  it("sweeps the user's other sessions at idle after the first page's render, and not on later navigations", async () => {
    idleAtOnce();
    await start(loaders);
    const sweep = vi.spyOn(TestBed.inject(TmClientStore), 'ɵsweepOthers');
    expect(sweep).not.toHaveBeenCalled();

    await firstPage();
    TestBed.tick();
    await vi.waitFor(() => expect(sweep).toHaveBeenCalledOnce());

    // Each later navigation renders its page, and the sweep stays the one.
    const router = TestBed.inject(Router);
    for (const url of ['/second', '/third']) {
      await router.navigateByUrl(url);
      TestBed.tick();
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(sweep).toHaveBeenCalledOnce();
  });

  it.each([
    ['a guard cancels', { canActivate: [() => false], component: TmBlankPage }],
    ['fails to load its page', { loadComponent: () => Promise.reject(new TypeError('Failed to fetch dynamically imported module')) }],
  ])("sweeps the user's other sessions once, after its render, when the first navigation %s", async (_, route) => {
    idleAtOnce();
    await start(loaders);
    const sweep = vi.spyOn(TestBed.inject(TmClientStore), 'ɵsweepOthers');
    const router = TestBed.inject(Router);
    router.resetConfig([{ path: 'first', ...route }, { path: '**', component: TmBlankPage }]);
    // The navigation settles without a page; the render after it is the first page's.
    await router.navigateByUrl('/first').catch(() => undefined);
    TestBed.tick();
    await vi.waitFor(() => expect(sweep).toHaveBeenCalledOnce());

    // A later navigation that ends on a page sweeps no more.
    await router.navigateByUrl('/second');
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sweep).toHaveBeenCalledOnce();
  });
});
