// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { provideLocationMocks } from '@angular/common/testing';
import { ApplicationInitStatus, effect, Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  provideTellmaStateTesting,
  provideTellmaTesting,
  TmFakeApi,
  TmFakeTabBus,
  TmFakeSession,
  TmFakeTelemetry,
  tmTestMetadata,
  tmWarmTenant,
} from '@tellma/core-testing';
import { tmUmalquraCalendar } from '@tellma/core-ui/calendar-umalqura';
import type { TmCalendar } from '@tellma/core-ui/l10n';
import { ɵtmModalOpened } from '@tellma/core-ui/overlay';
import { TmToasts } from '@tellma/core-ui/toast';

import { TmApiError } from '../api/tm-api-error';
import { TM_API_UPDATES, TM_UPDATES_LOAD, type TmApiUpdateCheck } from '../api/tm-api-seams';
import { TmFakeApiUpdates } from '../api/tm-api.testing.util';
import { TmChunkRecovery } from '../app/tm-chunk-recovery';
import { provideTellma } from '../app/provide-tellma';
import type { TmLanguageDefinition, TmStringTable } from '../app/tm-app-config';
import { TM_RECOVERY_KEY } from '../boot/tm-script-recovery';
import { TM_T17, TM_TEST_SUB, tmNavigate, tmRouteTestConfig, tmSettle, tmSettleUntil } from '../routes/tm-app.testing.util';
import { TM_SESSION_HOST } from '../session/tm-session-host';
import { TmFakeSessionHost } from '../session/tm-session.testing.util';
import { TmLaunchCache } from '../state/launch/tm-launch-cache';
import type { TmMeResult, TmTenantSettingsForClient } from '../state/launch/tm-launch-docs';
import { TmClientStore } from '../state/store/tm-client-store';
import { TM_STORE_HOST, type TmStoreHost } from '../state/store/tm-store-host';
import { TmCacheRefresher } from '../state/sync/tm-cache-refresher';
import { tmEnglish } from './tm-english';
import { TmLocaleWrite } from './tm-locale-write';
import { TM_SWITCH_FAILURE, TM_SWITCH_KEY, TmLocalization } from './tm-localization';

// A language whose files are lost, in a whole app over a fake browser: what
// the user who picked it gets, what a language nobody pressed for does, and
// the document that follows a reload. Each start of the rig is a new
// document of one browser tab, whose session and local storage carry over.

/** What a module that failed to load rejects with in Chromium. */
const LOST = new TypeError('Failed to fetch dynamically imported module: https://acme.example/chunk-ABC.js');

/** Arabic's shared strings: the message's own and the reasons' in Arabic. */
const ARABIC: TmStringTable = {
  tm: { errors: { retry: 'حاول مرة أخرى', offline: { retry: 'تحقق من اتصالك.' } }, languageSwitch: { failed: 'تعذّر تحميل {language}' } },
  tmUi: {},
};

/** A language whose file a test loses and gets back. */
class Language {
  /** What the next loads reject with, or `null` for loads that succeed. */
  error: Error | null = null;

  /** Settles the loads when a test lets it; at once when omitted. */
  hold: Promise<void> | null = null;

  /** How many times the file was asked for. */
  loads = 0;

  /** The language, as the app's configuration lists it. */
  readonly definition: TmLanguageDefinition;

  /** Whether the next load that fails does so after the one behind it. */
  late = false;

  /** Creates a language of the given strings. */
  constructor(code: string, dir: 'ltr' | 'rtl', strings: TmStringTable) {
    this.definition = {
      code,
      dir,
      strings: () => {
        this.loads++;
        const { error, late, hold } = this;
        this.late = false;
        if (hold) {
          return hold.then(() => (error ? Promise.reject(error) : strings));
        }
        if (error && late) {
          return new Promise((_, reject) => setTimeout(() => reject(error), 50));
        }
        return error ? Promise.reject(error) : Promise.resolve(strings);
      },
    };
  }
}

/** One browser tab, whose documents the rig starts. */
class Tab {
  /** The tab's session storage, address bar and network. */
  readonly host = new TmFakeSessionHost();

  /** The device's local storage. */
  readonly items = new Map<string, string>();

  /** Arabic, whose file a test may lose. */
  readonly arabic = new Language('ar', 'rtl', ARABIC);

  /** French, whose file a test may lose. */
  readonly french = new Language('fr', 'ltr', { tm: { errors: { retry: 'Réessayer' } }, tmUi: {} });

  /** What the worker's update check answers. */
  update: TmApiUpdateCheck = 'none';

  /** Holds the update check's answer until a test lets it go; none when `null`. */
  checking: Promise<void> | null = null;

  /** How many update checks ran. */
  checks = 0;

  /** Holds the server's sync until a test lets it go; none when `null`. */
  syncing: Promise<void> | null = null;

  /** The languages tenant 17 offers. */
  offered: readonly string[] = ['ar', 'en', 'fr'];

  /** The calendars tenant 17 has. */
  calendars: readonly string[] = ['gc', 'uq'];

  /** Has the server save members of the user's locale for another tab, and this tab hear of it. */
  saveElsewhere!: (members: Readonly<Record<string, string>>) => Promise<void>;

  /** The user's stored language in tenant 17 as a document starts, or `null` for a user with none, who follows the device's. */
  stored: string | null = 'en';

  /** What the server refuses the locale's save with, or `null` to save it. */
  refusal: Error | null = null;

  /** Runs once a document's tenant documents are in, before its first render; nothing when `null`. */
  starting: (() => void) | null = null;

  /** The Umm al-Qura calendar, whose file is lost unless a test finds it. */
  umalqura: TmCalendar | null = null;

  /** The user signed in. */
  sub = TM_TEST_SUB;

  /** Whether the code that saves a change is lost. */
  saverLost = false;

  /** Whether the device holds tenant 17's documents, as after an earlier visit. */
  warm = true;

  /** Goes to an address in the running document, as a link does. */
  navigate!: (path: string) => Promise<void>;

  /** Shows the update service's own toast, for a spy. */
  readonly updateToast = vi.fn();

  /**
   * Starts a document of the tab, as a load of it does.
   *
   * @param path - The address it is at: `/17` starts in the tenant.
   * @returns The document's localization service.
   */
  async start(path = '/'): Promise<TmLocalization> {
    TestBed.resetTestingModule();
    const address = location.href;
    history.replaceState(history.state, '', path);
    const boot = JSON.parse(this.items.get('tm.boot') ?? '{}') as { lang?: string; dir?: 'ltr' | 'rtl' };
    document.documentElement.lang = boot.lang ?? 'en';
    const store: TmStoreHost = {
      memory: true,
      indexedDB: null,
      localStorage: {
        getItem: (key) => this.items.get(key) ?? null,
        setItem: (key, value) => void this.items.set(key, value),
        removeItem: (key) => void this.items.delete(key),
      },
      caches: null,
      events: new EventTarget(),
      documentLanguage: () => ({ lang: boot.lang ?? 'en', dir: boot.dir ?? 'ltr' }),
      persist: () => undefined,
    };
    const languages = [tmEnglish(), this.arabic.definition, this.french.definition];
    const metadata = tmTestMetadata({
      languages: languages.map(({ code, dir }) => ({ code, nativeName: code, dir, region: 'AE', regions: ['AE', 'SA'], nativeDigits: null })),
      calendars: ['gc', 'uq'],
    });
    // The Core chunk waits until the tenant's documents are in, as on a warm launch.
    let warmed!: () => void;
    const warm = new Promise<void>((resolve) => (warmed = resolve));
    const base = tmRouteTestConfig();
    TestBed.configureTestingModule({
      providers: [
        provideTellma({
          ...base,
          languages,
          calendars: [{ code: 'uq', load: () => (this.umalqura ? Promise.resolve(this.umalqura) : Promise.reject(LOST)) }],
          metadata: { ...base.metadata, core: () => warm.then(() => metadata), strings: { en: () => Promise.resolve({ Calendar_uq: 'Umm al-Qura' }) } },
        }),
        provideTellmaTesting(),
        provideTellmaStateTesting(),
        {
          provide: TmFakeSession,
          useFactory: () => {
            const session = new TmFakeSession();
            session.setProfile({ ...session.profile()!, sub: this.sub });
            return session;
          },
        },
        provideLocationMocks(),
        // The real recovery, in place of the test providers' one that declines.
        { provide: TmChunkRecovery, useClass: TmChunkRecovery },
        { provide: TM_SESSION_HOST, useValue: this.host },
        { provide: TM_STORE_HOST, useValue: store },
        { provide: TM_API_UPDATES, useValue: { check: () => {
              this.checks++;
              return (this.checking ?? Promise.resolve()).then(() => this.update);
            } } },
        { provide: TM_UPDATES_LOAD, useValue: () => Promise.resolve({ TmUpdates: TmFakeApiUpdates, ɵtmUpdateToast: this.updateToast }) },
      ],
    });
    try {
      // A factory that throws would throw a different error the second time.
      const injector = TestBed.inject(Injector);
      const get = injector.get.bind(injector) as (...args: unknown[]) => unknown;
      vi.spyOn(injector, 'get').mockImplementation(((token: unknown, ...rest: unknown[]) => {
        if (this.saverLost && token === TmLocaleWrite) {
          throw LOST;
        }
        return get(token, ...rest);
      }) as typeof injector.get);
      const status = TestBed.inject(ApplicationInitStatus);
      const client = TestBed.inject(TmClientStore);
      // The record names the user once another's documents are swept.
      await vi.waitFor(() => expect(client.boot.read().sub).toBe(this.sub));
      const settings: TmTenantSettingsForClient = {
        tenantId: 17,
        names: ['Acme'],
        languages: this.offered.map((code) => ({ code, nativeName: code, symbol: code, isRightToLeft: code === 'ar' })),
        calendars: this.calendars,
        timeZone: 'Asia/Riyadh',
        region: 'AE',
        entries: {},
      };
      // The user's row on the server, which a save changes and a sync reads as it arrives.
      let row: Readonly<Record<string, string>> = this.stored ? { preferredLanguage: this.stored } : {};
      let saves = 1;
      const field = (member: string): string => `preferred${member[0].toUpperCase()}${member.slice(1)}`;
      const me = (): TmMeResult => ({
        user: { id: 42, kind: 'Individual', state: 'Joined', name1: 'Farah', modifiedAt: '2026-11-01T00:00:00.0000000+00:00', ...row },
        preferencesTag: `P${saves}`,
        preferences: {},
        access: { tag: 'A1', formatVersion: 1, isSystem: false, securables: [], problems: [] },
        tags: { settings: 'S1', preferences: `P${saves}`, permissions: 'A1', entities: 'E1' },
      });
      const tenant = { id: 17, category: 'Live', state: 'Active', realtime: true } as const;
      if (this.warm) {
        await tmWarmTenant(client, { ...TM_T17, sub: this.sub }, { settings, me: me(), tenant });
      }
      const api = TestBed.inject(TmFakeApi);
      api.respond('client/sync', () => {
        const read = me();
        return (this.syncing ?? Promise.resolve()).then(() => ({ tenant, tags: read.tags, settings, me: read, staleEntities: [] }));
      });
      api.respond('users/me/locale', ({ body }: { body: unknown }) => {
        if (this.refusal) {
          throw this.refusal;
        }
        const { reset = [], ...members } = body as Readonly<Record<string, string>> & { readonly reset?: readonly string[] };
        const cleared = reset.map(field);
        row = Object.fromEntries([...Object.entries(row).filter(([name]) => !cleared.includes(name)), ...Object.entries(members).map(([member, value]) => [field(member), value])]);
        saves++;
        return { ...row, modifiedAt: '2026-11-02T00:00:00.0000000+00:00', preferencesTag: `P${saves}` };
      });
      this.saveElsewhere = async (members) => {
        row = { ...row, ...Object.fromEntries(Object.entries(members).map(([member, value]) => [field(member), value])) };
        saves++;
        TestBed.inject(TmCacheRefresher).ɵcacheChanged(17, { tag: 'preferences', value: `P${saves}` });
        await tmSettle();
      };
      this.starting?.();
      warmed();
      await status.donePromise;
      TestBed.tick();
      const harness = await tmNavigate(path);
      await tmSettle();
      this.navigate = async (to) => {
        await harness.navigateByUrl(to);
        await tmSettle();
      };
    } finally {
      history.replaceState(history.state, '', address);
    }
    return TestBed.inject(TmLocalization);
  }

  /** Has the tab's last recovery reload run long enough ago for another to be allowed. */
  forgive(): void {
    const mark = JSON.parse(this.host.sessionStorage.getItem(TM_RECOVERY_KEY)!) as { at: number };
    this.host.sessionStorage.setItem(TM_RECOVERY_KEY, JSON.stringify({ ...mark, at: mark.at - 3_600_000 }));
  }

  /** Has a recovery reload run a moment ago in the tab, so that no other may. */
  spend(): void {
    this.host.sessionStorage.setItem(TM_RECOVERY_KEY, JSON.stringify({ at: Date.now(), kind: 'lazy', sent: true }));
  }

  /** The changes the tab's next document is to make, or `null`. */
  kept(): unknown {
    const stored = JSON.parse(this.host.sessionStorage.getItem(TM_SWITCH_KEY) ?? 'null') as { readonly open: readonly { readonly change: unknown }[] } | null;
    return stored?.open.map(({ change }) => change) ?? null;
  }

  /** The members of the locale the running document has saved, one entry for each request. */
  saved(): readonly unknown[] {
    return TestBed.inject(TmFakeApi)
      .calls()
      .filter((call) => call.route === 'users/me/locale')
      .map((call) => call.body);
  }
}

/** The open toasts' texts, each with its action. */
function toasts(): string[] {
  return [...document.querySelectorAll('.tm-toast')].map((card) => card.textContent.replace(/\s+/g, ' ').trim());
}

/** Presses the open toast's button and waits for what it starts. */
async function press(button = '.tm-toast__action'): Promise<void> {
  document.querySelector<HTMLButtonElement>(`.tm-toast ${button}`)!.click();
  await tmSettle();
}

/** Something a test holds back: a promise, and what lets it go. */
function held(): { readonly until: Promise<void>; readonly release: () => Promise<void> } {
  let resolve!: () => void;
  const until = new Promise<void>((done) => (resolve = done));
  return {
    until,
    release: () => {
      resolve();
      return tmSettle();
    },
  };
}

/** Lets the tenant's documents arrive, and waits until they show. */
async function arrive(settings: ReturnType<typeof held>): Promise<void> {
  await settings.release();
  await tmSettleUntil(() => TestBed.inject(TmLaunchCache).docs.settings() !== undefined);
  await tmSettle();
}

/** Follows the language from now on; the function gives each one shown, in order. */
function follow(l10n: TmLocalization): () => readonly string[] {
  const seen: string[] = [];
  TestBed.runInInjectionContext(() => effect(() => void seen.push(l10n.language())));
  TestBed.tick();
  return () => seen;
}

/** The user's stored members of the locale in tenant 17, as this tab holds them. */
function stored(): Readonly<Record<string, unknown>> {
  const user = TestBed.inject(TmLaunchCache).docs.me()!.user;
  const members = { language: user.preferredLanguage, timeZone: user.preferredTimeZone };
  return Object.fromEntries(Object.entries(members).filter(([, value]) => value !== undefined));
}

/** Picks a language whose load fails, and waits for what follows. */
async function pick(l10n: TmLocalization, code: string): Promise<void> {
  l10n.setLanguage(code);
  await tmSettle();
}

describe('a language that did not load', () => {
  let tab: Tab;

  // The chunk is here before the first test, whose waits count tasks, not the time a first import takes.
  beforeAll(() => TM_SWITCH_FAILURE.load());

  beforeEach(() => {
    tab = new Tab();
    // The specs share one page, which another may have used.
    vi.spyOn(navigator, 'userActivation', 'get').mockReturnValue({ hasBeenActive: false, isActive: false });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
  });

  describe('that the user picked', () => {
    it('loads the document again once, with no message, and the next document is in the language picked', async () => {
      const l10n = await tab.start();
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      expect(tab.host.reloads).toBe(1);
      expect(toasts()).toEqual([]);
      // The app stays whole in its language until the document goes.
      expect([l10n.language(), l10n.dir(), document.documentElement.lang]).toEqual(['en', 'ltr', 'en']);

      tab.arabic.error = null;
      const next = await tab.start();
      expect([next.language(), document.documentElement.lang, document.documentElement.dir]).toEqual(['ar', 'ar', 'rtl']);
      expect([tab.host.reloads, tab.kept(), toasts()]).toEqual([1, null, []]);
    });

    it("lands in the language picked in a tenant too, over the user's stored one, from the first frame, and saves it", async () => {
      const l10n = await tab.start('/17');
      expect(l10n.language()).toBe('en');
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      expect(tab.host.reloads).toBe(1);
      expect(tab.saved()).toEqual([]);

      tab.arabic.error = null;
      const next = await tab.start('/17');
      expect(next.language()).toBe('ar');
      await vi.waitFor(() => expect(tab.saved()).toEqual([{ language: 'ar' }]));
    });

    it('drops the pick in a document of another place than the one it was made in', async () => {
      const l10n = await tab.start('/17');
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      expect(tab.kept()).toEqual([{ language: 'ar' }]);
      tab.arabic.error = null;
      const next = await tab.start('/tenants');
      expect([next.language(), tab.kept()]).toEqual(['en', null]);
    });

    it('drops the pick when another user signs in at the same address', async () => {
      const l10n = await tab.start('/17');
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      tab.arabic.error = null;
      tab.sub = 'another-user';
      const next = await tab.start('/17');
      expect([next.language(), next.localeSave(), tab.kept()]).toEqual(['en', 'idle', null]);
    });

    it('goes by the error the browser gave, whichever of the two loads of the strings fails first', async () => {
      const l10n = await tab.start();
      tab.arabic.error = LOST;
      tab.arabic.late = true;
      await pick(l10n, 'ar');
      await tmSettleUntil(() => tab.host.reloads === 1);
      expect(toasts()).toEqual([]);
    });

    it('saves the language picked where the device holds none of the tenant yet, too', async () => {
      const l10n = await tab.start('/17');
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      tab.arabic.error = null;
      tab.warm = false;
      const next = await tab.start('/17');
      // The save starts here, and may have landed by the time the test looks.
      await tmSettleUntil(() => next.localeSave() !== 'idle');
      expect([next.language(), tab.kept()]).toEqual(['ar', null]);
    });

    it('names the language when the document the reload started cannot load it either, and stays whole in the previous one', async () => {
      const l10n = await tab.start('/17');
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      // However long the file took to fail: the guard of 30 s is not what ends it.
      tab.forgive();
      const next = await tab.start('/17');
      expect(next.language()).toBe('en');
      expect([tab.host.reloads, tab.kept()]).toEqual([1, null]);
      expect(toasts()).toEqual([expect.stringContaining("Couldn't load Arabic Check your connection, then try again. Try again")]);
    });

    it('never reloads over unsaved work: the message says so while it holds, and Try again reloads once it does not', async () => {
      const l10n = await tab.start('/17');
      let unsaved = true;
      const close = ɵtmModalOpened(document.createElement('div'), () => unsaved);
      onTestFinished(close);
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      const blocked = expect.stringMatching(/^Couldn't load Arabic This needs a reload, which could lose unsaved work\./);
      expect(toasts()).toEqual([blocked]);

      const loads = tab.arabic.loads;
      await press();
      // It asked for the file in place first, which a browser that fetches a lost file again answers.
      expect(tab.arabic.loads).toBeGreaterThan(loads);
      expect(toasts()).toEqual([blocked]);
      expect(tab.host.reloads).toBe(0);

      unsaved = false;
      await press();
      expect([tab.host.reloads, toasts()]).toEqual([1, []]);
      expect(tab.kept()).toEqual([{ language: 'ar' }]);
    });

    it('switches in place on Try again where the browser asks for the file again, losing no unsaved work', async () => {
      const l10n = await tab.start('/17');
      onTestFinished(ɵtmModalOpened(document.createElement('div'), () => true));
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      expect(toasts()).toHaveLength(1);

      tab.arabic.error = null;
      await press();
      expect([l10n.language(), tab.host.reloads, toasts(), tab.kept()]).toEqual(['ar', 0, [], null]);
    });

    it('announces the message to assistive technology', async () => {
      const l10n = await tab.start();
      tab.spend();
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      await tmSettleUntil(() =>
        [...document.querySelectorAll('[aria-live], [role="status"], [role="alert"]')].some((region) => region.textContent.includes("Couldn't load Arabic")),
      );
    });

    it('says the user is offline, and a later pick switches once the network is back', async () => {
      const l10n = await tab.start();
      const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      tab.update = 'unreachable';
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      const offline = expect.stringMatching(/^Couldn't load Arabic You're offline\. Check your connection, then try again\./);
      expect(toasts()).toEqual([offline]);
      await press();
      expect([toasts(), tab.host.reloads]).toEqual([[offline], 0]);

      online.mockReturnValue(true);
      tab.arabic.error = null;
      await pick(l10n, 'ar');
      expect([l10n.language(), toasts(), tab.host.reloads]).toEqual(['ar', [], 0]);
    });

    it('recovers by a reload on a later pick when the browser keeps the file lost offline as failed', async () => {
      const l10n = await tab.start();
      const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      tab.update = 'unreachable';
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      expect(tab.host.reloads).toBe(0);

      online.mockReturnValue(true);
      tab.update = 'none';
      await pick(l10n, 'ar');
      expect([tab.host.reloads, tab.kept()]).toEqual([1, [{ language: 'ar' }]]);
    });

    it('never reloads for a file that is no module: the message offers a Try again that loads in place', async () => {
      const l10n = await tab.start();
      tab.arabic.error = new Error('The server answered 503.');
      await pick(l10n, 'ar');
      expect(toasts()).toEqual([expect.stringContaining("Couldn't load Arabic Check your connection")]);
      await press();
      expect([toasts().length, tab.host.reloads]).toEqual([1, 0]);

      tab.arabic.error = null;
      await press();
      expect([l10n.language(), toasts(), tab.host.reloads]).toEqual(['ar', [], 0]);
    });

    it("shows the update service's own toast when a newer version is why", async () => {
      const l10n = await tab.start();
      tab.update = 'ready';
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      expect(tab.updateToast).toHaveBeenCalledTimes(1);
      expect([toasts(), tab.host.reloads]).toEqual([[], 0]);
      // Its Reload is the update's to time, and comes in the language the app is in.
      expect(tab.kept()).toBeNull();
    });

    it('names the language in the language the app is in', async () => {
      const l10n = await tab.start();
      await pick(l10n, 'ar');
      tab.spend();
      tab.french.error = LOST;
      await pick(l10n, 'fr');
      expect(toasts()).toEqual([expect.stringMatching(/^تعذّر تحميل الفرنسية تحقق من اتصالك\. حاول مرة أخرى/)]);
    });

    it("names the tenant's first language when a return to the tenant's default did not load", async () => {
      const l10n = await tab.start('/17');
      tab.spend();
      tab.arabic.error = LOST;
      l10n.setLocale({ language: null });
      await tmSettle();
      expect(toasts()).toEqual([expect.stringContaining("Couldn't load Arabic")]);
    });

    it('reloads on Try again however recent the last reload, into the language picked', async () => {
      const l10n = await tab.start('/17');
      tab.spend();
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      expect([tab.host.reloads, toasts()]).toEqual([0, [expect.stringContaining("Couldn't load Arabic")]]);
      await press();
      expect([tab.host.reloads, tab.kept()]).toEqual([1, [{ language: 'ar' }]]);
    });

    it('takes the message away once the user picks a language that loads, and forgets the one that did not', async () => {
      const l10n = await tab.start('/17');
      tab.spend();
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      expect(toasts()).toHaveLength(1);
      await pick(l10n, 'fr');
      expect([l10n.language(), toasts(), tab.kept()]).toEqual(['fr', [], null]);
    });

    it('takes the message away, and forgets the pick, once the user leaves the tenant it was for', async () => {
      const l10n = await tab.start('/17');
      tab.spend();
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      expect(toasts()).toHaveLength(1);
      await tab.navigate('/tenants');
      expect([toasts(), tab.kept()]).toEqual([[], null]);
    });

    it('keeps nothing for a later document, while the message stands or once the user closes it', async () => {
      const l10n = await tab.start();
      tab.spend();
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      // Nor does the message keep it for a reload that comes for another reason.
      expect([toasts().length, tab.kept()]).toEqual([1, null]);
      await press('.tm-toast__close');
      expect([toasts(), tab.kept()]).toEqual([[], null]);
    });

    it('lets the latest pick stand when the first one fails behind it, while that one still loads', async () => {
      const l10n = await tab.start('/17');
      const check = held();
      const french = held();
      tab.checking = check.until;
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      tab.french.hold = french.until;
      await pick(l10n, 'fr');
      await check.release();
      expect([l10n.language(), tab.host.reloads, toasts(), tab.kept()]).toEqual(['en', 0, [], null]);
      await french.release();
      expect([l10n.language(), tab.host.reloads, toasts(), tab.kept()]).toEqual(['fr', 0, [], null]);
    });

    it('takes over the latest pick when the user makes another while the document is already reloading', async () => {
      const l10n = await tab.start('/17');
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      expect([tab.host.reloads, tab.kept()]).toEqual([1, [{ language: 'ar' }]]);
      tab.french.hold = new Promise(() => undefined);
      await pick(l10n, 'fr');

      tab.arabic.error = null;
      tab.french.hold = null;
      expect((await tab.start('/17')).language()).toBe('fr');
    });

    it('says nothing of a pick the user took back by picking the active language again', async () => {
      const l10n = await tab.start('/17');
      const check = held();
      tab.checking = check.until;
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      await pick(l10n, 'en');
      await check.release();
      expect([l10n.language(), tab.host.reloads, toasts(), tab.kept()]).toEqual(['en', 0, [], null]);

      // Nor does the message stay for it.
      tab.spend();
      tab.checking = null;
      await pick(l10n, 'ar');
      expect(toasts()).toHaveLength(1);
      await pick(l10n, 'en');
      expect(toasts()).toEqual([]);
    });

    it('is not stored once another has replaced it, even when something else makes the document reload', async () => {
      const l10n = await tab.start('/17');
      const check = held();
      tab.checking = check.until;
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      await pick(l10n, 'fr');
      expect(TestBed.inject(TmChunkRecovery).reload(LOST, 'lazy')).toBe(true);
      await check.release();
      expect([l10n.language(), tab.kept()]).toEqual(['fr', []]);
    });

    it('still reloads for the language when a time zone is picked just after it, which is saved by itself', async () => {
      const l10n = await tab.start('/17');
      const check = held();
      tab.checking = check.until;
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      l10n.setLocale({ timeZone: 'Asia/Dubai' });
      await tmSettle();
      expect(l10n.timeZone()).toBe('Asia/Dubai');
      await check.release();
      // The time zone is not carried too, or it would be saved twice.
      expect([tab.host.reloads, tab.kept(), toasts()]).toEqual([1, [{ language: 'ar' }], []]);
      window.dispatchEvent(new Event('pagehide'));
      expect(tab.saved()).toEqual([{ timeZone: 'Asia/Dubai' }]);
    });

    it('keeps the message while the user picks a time zone under it, and Try again still lands in the language', async () => {
      const l10n = await tab.start('/17');
      tab.spend();
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      const message = toasts();
      expect(message).toEqual([expect.stringContaining("Couldn't load Arabic")]);
      l10n.setLocale({ timeZone: 'Asia/Dubai' });
      await tmSettle();
      expect([l10n.timeZone(), toasts()]).toEqual(['Asia/Dubai', message]);
      await press();
      expect([tab.host.reloads, tab.kept()]).toEqual([1, [{ language: 'ar' }]]);
    });

    it('leaves a time zone picked while the document is already reloading to the next one, which makes both and saves each once', async () => {
      const l10n = await tab.start('/17');
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      l10n.setLocale({ timeZone: 'Asia/Dubai' });
      await tmSettle();
      expect(l10n.timeZone()).toBe('Asia/Riyadh');
      window.dispatchEvent(new Event('pagehide'));
      expect(tab.saved()).toEqual([]);

      tab.arabic.error = null;
      const next = await tab.start('/17');
      expect([next.language(), next.timeZone(), tab.kept()]).toEqual(['ar', 'Asia/Dubai', null]);
      await vi.waitFor(() => expect(tab.saved()).toEqual([{ language: 'ar', timeZone: 'Asia/Dubai' }]));
    });

    it('takes the time zone over even where the language is lost again', async () => {
      const l10n = await tab.start('/17');
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      l10n.setLocale({ timeZone: 'Asia/Dubai' });
      await tmSettle();
      const next = await tab.start('/17');
      expect([next.language(), next.timeZone(), toasts()]).toEqual(['en', 'Asia/Dubai', [expect.stringContaining("Couldn't load Arabic")]]);
    });

    it('neither loses nor repeats a change that is still waiting as the document reloads', async () => {
      const l10n = await tab.start('/17');
      const check = held();
      tab.checking = check.until;
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      const later = [{ timeZone: 'Asia/Dubai' }, { digits: 'Latin' }, { region: 'AE' }, { timeZone: 'Asia/Aden' }, { digits: 'Native' }] as const;
      later.forEach((change) => l10n.setLocale(change));
      await check.release();
      window.dispatchEvent(new Event('pagehide'));
      const [first, ...waiting] = tab.kept() as object[];
      expect(first).toEqual({ language: 'ar' });
      expect(waiting).not.toHaveLength(0);
      // The rest have applied here, one after another, and gone out as the page hid.
      expect(tab.saved().length).toBeLessThan(2);
      const saved = Object.assign({}, ...tab.saved()) as object;
      const carried = Object.assign({}, ...waiting) as object;
      expect({ ...saved, ...carried }).toEqual({ timeZone: 'Asia/Aden', digits: 'Native', region: 'AE' });
      expect(waiting).toHaveLength(Object.keys(carried).length);
      expect(Object.entries(carried).filter(([member, value]) => (saved as Record<string, unknown>)[member] === value)).toEqual([]);
    });

    it('never shows a message, not even for a moment, for a pick the user has replaced', async () => {
      const l10n = await tab.start('/17');
      const show = vi.spyOn(TestBed.inject(TmToasts), 'show');
      const check = held();
      tab.checking = check.until;
      tab.spend();
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      await pick(l10n, 'fr');
      await check.release();
      expect([l10n.language(), show.mock.calls]).toEqual(['fr', []]);
    });

    it("shows no update's toast for a pick the user has replaced", async () => {
      const l10n = await tab.start('/17');
      const check = held();
      tab.checking = check.until;
      tab.update = 'ready';
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      await pick(l10n, 'fr');
      await check.release();
      expect(tab.updateToast).not.toHaveBeenCalled();
      expect([l10n.language(), toasts()]).toEqual(['fr', []]);
    });

    it("gives way to another tab's later switch", async () => {
      const l10n = await tab.start();
      const check = held();
      tab.checking = check.until;
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      TestBed.inject(TmFakeTabBus).receive({ type: 'l10n.switched', lang: 'fr' });
      await tmSettle();
      await check.release();
      expect([l10n.language(), tab.host.reloads, toasts()]).toEqual(['fr', 0, []]);
    });

    it('ends in silence when the app ends while the code of the message still loads', async () => {
      const l10n = await tab.start();
      const code = held();
      const chunk = await TM_SWITCH_FAILURE.load();
      const answer = vi.fn(chunk.tmSwitchFailure);
      vi.spyOn(TM_SWITCH_FAILURE, 'load').mockImplementation(() => code.until.then(() => ({ ...chunk, tmSwitchFailure: answer })));
      const unhandled = vi.fn((event: PromiseRejectionEvent) => event.preventDefault());
      window.addEventListener('unhandledrejection', unhandled);
      onTestFinished(() => window.removeEventListener('unhandledrejection', unhandled));
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      TestBed.resetTestingModule();
      await code.release();
      await expect(answer.mock.results[0].value).rejects.toThrow('NG0205');
      // The browser tells of a rejection nobody handles in a task of its own.
      await tmSettle();
      expect(unhandled).not.toHaveBeenCalled();
    });

    it('ends in silence when its file fails only after the user has left the tenant', async () => {
      const l10n = await tab.start('/17');
      const file = held();
      tab.arabic.error = LOST;
      tab.arabic.hold = file.until;
      await pick(l10n, 'ar');
      await tab.navigate('/tenants');
      await file.release();
      expect([l10n.language(), tab.host.reloads, toasts(), tab.kept()]).toEqual(['en', 0, [], null]);
    });

    it('does not make a pick that waited behind another while the user left the tenant', async () => {
      const l10n = await tab.start('/17');
      const file = held();
      tab.arabic.hold = file.until;
      await pick(l10n, 'ar');
      await pick(l10n, 'fr');
      await tab.navigate('/tenants');
      const loads = tab.french.loads;
      await file.release();
      expect([l10n.language(), tab.french.loads]).toEqual(['ar', loads]);
    });

    it('keeps the pick only for the document of the reload: one more finds none, even where that one could not make it', async () => {
      const l10n = await tab.start('/17');
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      expect(tab.kept()).toEqual([{ language: 'ar' }]);
      // The file is lost again, so the pick fails; storage holds it no more.
      const next = await tab.start('/17');
      expect([next.language(), tab.kept()]).toEqual(['en', null]);
    });

    describe('and was carried with other changes into a document of the reload', () => {
      // The language's file is lost, so the document reloads, and the changes made meanwhile are carried beside it.
      beforeEach(async () => {
        const l10n = await tab.start('/17');
        tab.arabic.error = LOST;
        await pick(l10n, 'ar');
        l10n.setLocale({ timeZone: 'Asia/Dubai' });
        l10n.setLocale({ digits: 'Latin' });
        expect(tab.kept()).toEqual([{ language: 'ar' }, { timeZone: 'Asia/Dubai' }, { digits: 'Latin' }]);
        tab.arabic.error = null;
      });

      it("makes them all where the device holds no settings yet, over the user's stored ones, and saves each once", async () => {
        const settings = held();
        tab.syncing = settings.until;
        tab.warm = false;
        const next = await tab.start('/17');
        const seen = follow(next);
        expect([next.language(), next.timeZone(), next.digits()]).toEqual(['ar', 'Asia/Dubai', 'Latin']);
        await arrive(settings);
        await vi.waitFor(() => expect(tab.saved()).toEqual([{ language: 'ar', timeZone: 'Asia/Dubai', digits: 'Latin' }]));
        expect(seen()).toEqual(['ar']);
      });

      it('drops only the language for one the user picks meanwhile, not the time zone or the digits', async () => {
        const settings = held();
        tab.syncing = settings.until;
        tab.warm = false;
        const next = await tab.start('/17');
        await pick(next, 'fr');
        await arrive(settings);
        await vi.waitFor(() => expect(tab.saved()).toEqual([{ language: 'fr', timeZone: 'Asia/Dubai', digits: 'Latin' }]));
        expect([next.language(), next.timeZone(), next.digits()]).toEqual(['fr', 'Asia/Dubai', 'Latin']);
      });

      it('drops only the language for a calendar the user picks before the language is made', async () => {
        tab.starting = () => TestBed.inject(TmLocalization).setCalendar('gc');
        const loads = tab.arabic.loads;
        const next = await tab.start('/17');
        await vi.waitFor(() => expect(tab.saved()).toEqual([{ calendar: 'gc', timeZone: 'Asia/Dubai', digits: 'Latin' }]));
        expect([next.language(), next.timeZone(), tab.arabic.loads]).toEqual(['en', 'Asia/Dubai', loads]);
      });

      it("drops only the language for another tab's switch", async () => {
        tab.stored = null;
        tab.starting = () => TestBed.inject(TmFakeTabBus).receive({ type: 'l10n.switched', lang: 'fr' });
        const next = await tab.start('/17');
        await vi.waitFor(() => expect(tab.saved()).toEqual([{ timeZone: 'Asia/Dubai', digits: 'Latin' }]));
        expect([next.language(), next.timeZone(), next.digits()]).toEqual(['fr', 'Asia/Dubai', 'Latin']);
      });
    });

    it('drops, without a word, a pick the tenant no longer offers', async () => {
      const l10n = await tab.start('/17');
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      tab.arabic.error = null;
      tab.offered = ['en', 'fr'];
      const next = await tab.start('/17');
      expect([next.language(), tab.kept(), toasts()]).toEqual(['en', null, []]);
    });

    it("shows the update service's toast, and never reloads, when the next document finds a newer version", async () => {
      const l10n = await tab.start('/17');
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      tab.forgive();
      tab.update = 'ready';
      await tab.start('/17');
      expect(tab.updateToast).toHaveBeenCalledTimes(1);
      expect([tab.host.reloads, toasts()]).toEqual([1, []]);
    });

    describe("when the message's own code is lost too", () => {
      beforeEach(() => {
        vi.spyOn(TM_SWITCH_FAILURE, 'load').mockRejectedValue(LOST);
      });

      it('still loads the document again once, into the language picked', async () => {
        const l10n = await tab.start('/17');
        tab.arabic.error = LOST;
        await pick(l10n, 'ar');
        expect([tab.host.reloads, toasts()]).toEqual([1, []]);

        tab.arabic.error = null;
        expect((await tab.start('/17')).language()).toBe('ar');
      });

      it('still answers the press, with what the app has loaded already, and Try again reloads', async () => {
        const l10n = await tab.start();
        tab.spend();
        // Not even a failure that is no module goes without a word.
        tab.arabic.error = new Error('The server answered 503.');
        await pick(l10n, 'ar');
        expect(toasts()).toEqual([expect.stringContaining("You're offline Check your connection, then try again. Try again")]);
        await press();
        expect([tab.host.reloads, tab.kept()]).toEqual([1, null]);
      });
    });
  });

  it('does for a calendar what it does for a language: one reload, then a message that names it, and Try again keeps it', async () => {
    const l10n = await tab.start('/17');
    l10n.setCalendar('uq');
    await tmSettle();
    expect([tab.host.reloads, tab.kept(), toasts()]).toEqual([1, [{ calendar: 'uq' }], []]);

    await tab.start('/17');
    expect([tab.host.reloads, toasts()]).toEqual([1, [expect.stringMatching(/^Couldn't load Umm al-Qura Check your connection, then try again\. Try again/)]]);
    await press();
    expect([tab.host.reloads, tab.kept()]).toEqual([2, [{ calendar: 'uq' }]]);
  });

  it('says so, and loses nothing, when the code that saves a time zone is lost', async () => {
    tab.saverLost = true;
    tab.spend();
    let l10n = await tab.start('/17');
    l10n.setLocale({ timeZone: 'Asia/Dubai' });
    await tmSettle();
    expect([tab.host.reloads, toasts()]).toEqual([0, [expect.stringContaining("Couldn't load Language & region Check your connection")]]);

    tab.forgive();
    l10n = await tab.start('/17');
    l10n.setLocale({ timeZone: 'Asia/Dubai' });
    await tmSettle();
    expect([tab.host.reloads, tab.kept(), toasts()]).toEqual([1, [{ timeZone: 'Asia/Dubai' }], []]);
    tab.saverLost = false;
    expect((await tab.start('/17')).timeZone()).toBe('Asia/Dubai');
  });

  it('says nothing of a calendar the user has replaced', async () => {
    const l10n = await tab.start('/17');
    const check = held();
    tab.checking = check.until;
    l10n.setCalendar('uq');
    await tmSettle();
    l10n.setCalendar('gc');
    await tmSettle();
    await check.release();
    expect([tab.host.reloads, tab.kept(), toasts()]).toEqual([0, null, []]);
  });

  it("takes the message of a time zone away once a later one takes its place, so that Try again puts nothing older back", async () => {
    tab.saverLost = true;
    tab.spend();
    const l10n = await tab.start('/17');
    l10n.setLocale({ timeZone: 'Asia/Dubai' });
    await tmSettle();
    const message = toasts();
    expect(message).toEqual([expect.stringContaining("Couldn't load Language & region")]);

    // A change of another field leaves the time zone still to be made, and its message with it.
    tab.saverLost = false;
    l10n.setLocale({ digits: 'Latin' });
    await tmSettle();
    expect([l10n.digits(), toasts()]).toEqual(['Latin', message]);

    l10n.setLocale({ timeZone: 'Asia/Aden' });
    await tmSettle();
    expect([l10n.timeZone(), toasts()]).toEqual(['Asia/Aden', []]);
    await vi.waitFor(() => expect(tab.saved()).toEqual([{ digits: 'Latin', timeZone: 'Asia/Aden' }]));
  });

  describe('whose message shows for a time zone', () => {
    let l10n: TmLocalization;

    beforeEach(async () => {
      tab.umalqura = tmUmalquraCalendar();
      tab.saverLost = true;
      tab.spend();
      l10n = await tab.start('/17');
      l10n.setLocale({ timeZone: 'Asia/Dubai' });
      await tmSettle();
      expect(toasts()).toEqual([expect.stringContaining("Couldn't load Language & region")]);
      tab.saverLost = false;
    });

    it('keeps it while the calendar and the language change, as the time zone is still to be made', async () => {
      const message = toasts();
      l10n.setCalendar('uq');
      await tmSettleUntil(() => l10n.calendarCode() === 'uq');
      await pick(l10n, 'fr');
      await vi.waitFor(() => expect(l10n.localeSave()).toBe('saved'));
      expect([l10n.language(), toasts()]).toEqual(['fr', message]);
    });

    /** What sets another time zone past this service: another tab or device, and the prompt of the device's zone here. */
    const elsewhere: Readonly<Record<string, () => Promise<void>>> = {
      'another tab or device': () => tab.saveElsewhere({ timeZone: 'Asia/Aden' }),
      "the prompt of the device's zone": async () => {
        const locale = { preferredLanguage: 'en', preferredTimeZone: 'Asia/Aden', modifiedAt: '2026-11-03T00:00:00.0000000+00:00', preferencesTag: 'P9' };
        TestBed.inject(TmCacheRefresher).adopt(17, { locale });
        await tmSettle();
      },
    };

    for (const [who, save] of Object.entries(elsewhere)) {
      it(`takes it away once ${who} has set another`, async () => {
        await save();
        await tmSettleUntil(() => l10n.timeZone() === 'Asia/Aden');
        await tmSettle();
        expect(toasts()).toEqual([]);
      });

      it(`carries the time zone into no later document once ${who} has set another, though the user closed the message`, async () => {
        await press('.tm-toast__close');
        await save();
        await tmSettleUntil(() => l10n.timeZone() === 'Asia/Aden');
        await tmSettle();
        tab.forgive();
        tab.arabic.error = LOST;
        await pick(l10n, 'ar');
        expect([tab.host.reloads, tab.kept()]).toEqual([1, [{ language: 'ar' }]]);
      });
    }
  });

  it('keeps the message of a language while the save of the one picked just before it lands', async () => {
    tab.spend();
    const l10n = await tab.start('/17');
    tab.arabic.error = LOST;
    await pick(l10n, 'fr');
    await pick(l10n, 'ar');
    const message = toasts();
    expect(message).toEqual([expect.stringContaining("Couldn't load Arabic")]);
    await vi.waitFor(() => expect(stored()).toEqual({ language: 'fr' }));
    await vi.waitFor(() => expect(l10n.localeSave()).toBe('saved'));
    expect(toasts()).toEqual(message);
  });

  it('carries only the latest change of each field into the next document', async () => {
    tab.saverLost = true;
    tab.spend();
    const l10n = await tab.start('/17');
    l10n.setLocale({ timeZone: 'Asia/Dubai' });
    l10n.setLocale({ timeZone: 'Asia/Aden' });
    l10n.setLocale({ digits: 'Latin' });
    await tmSettle();
    await press();
    expect([tab.host.reloads, tab.kept()]).toEqual([1, [{ timeZone: 'Asia/Aden' }, { digits: 'Latin' }]]);
  });

  describe('that nobody picked here', () => {
    it('never reloads once the user has pressed or typed since the load was asked for, and asks again at the next navigation', async () => {
      tab.stored = 'ar';
      tab.spend();
      tab.arabic.error = LOST;
      const l10n = await tab.start('/17');
      expect(tab.host.reloads).toBe(0);

      const inputs = [
        { path: '/17/credit-review', input: new PointerEvent('pointerdown', { bubbles: true }) },
        { path: '/17', input: new KeyboardEvent('keydown', { key: 'a', bubbles: true }) },
      ];
      for (const { path, input } of inputs) {
        tab.forgive();
        const check = held();
        tab.checking = check.until;
        const checks = tab.checks;
        await tab.navigate(path);
        // The load was asked for again and lost, so only the press stands between it and a reload.
        expect(tab.checks).toBeGreaterThan(checks);
        document.body.dispatchEvent(input);
        await check.release();
        expect([l10n.language(), tab.host.reloads, toasts()]).toEqual(['en', 0, []]);
      }

      tab.checking = null;
      await tab.navigate('/17/credit-review');
      expect([tab.host.reloads, toasts()]).toEqual([1, []]);
    });

    it('never reloads at the first loss of a page the user has used already, as nothing says when', async () => {
      tab.stored = null;
      await tab.start('/17');
      vi.spyOn(navigator, 'userActivation', 'get').mockReturnValue({ hasBeenActive: true, isActive: false });
      tab.arabic.error = LOST;
      TestBed.inject(TmFakeTabBus).receive({ type: 'l10n.switched', lang: 'ar' });
      await tab.navigate('/17/credit-review');
      expect([tab.host.reloads, toasts()]).toEqual([0, []]);

      // From here on the app knows, and the next navigation asks again.
      await tab.navigate('/17');
      expect([tab.host.reloads, toasts()]).toEqual([1, []]);
    });

    it('may reload again once the pick the user made has applied', async () => {
      tab.stored = 'ar';
      const l10n = await tab.start();
      await pick(l10n, 'fr');
      expect(l10n.language()).toBe('fr');
      tab.arabic.error = LOST;
      await tab.navigate('/17');
      await tab.navigate('/17/credit-review');
      expect([tab.host.reloads, toasts()]).toEqual([1, []]);
    });

    it('may reload once the user has left the place a failed pick was for', async () => {
      tab.stored = 'ar';
      const l10n = await tab.start();
      tab.spend();
      tab.french.error = LOST;
      await pick(l10n, 'fr');
      expect(toasts()).toHaveLength(1);
      tab.forgive();
      tab.arabic.error = LOST;
      await tab.navigate('/17');
      expect([tab.host.reloads, toasts()]).toEqual([1, []]);
    });

    it("never reloads over the user's own pick", async () => {
      tab.stored = 'ar';
      tab.spend();
      tab.arabic.error = LOST;
      const l10n = await tab.start('/17');
      tab.forgive();
      const french = held();
      tab.french.hold = french.until;
      await pick(l10n, 'fr');
      await tab.navigate('/17/credit-review');
      expect(tab.host.reloads).toBe(0);
      await french.release();
      expect([l10n.language(), tab.host.reloads]).toEqual(['fr', 0]);
    });

    it('asks the worker nothing about a file that is no module, for which no reload can come', async () => {
      tab.stored = 'ar';
      tab.arabic.error = new Error('The server answered 503.');
      await tab.start('/17');
      await tab.navigate('/17/credit-review');
      expect([tab.checks, tab.host.reloads, toasts()]).toEqual([0, 0, []]);
    });

    it("says nothing for another tab's switch, reports the loss, and loads the document again once at the next navigation", async () => {
      tab.stored = null;
      const l10n = await tab.start('/17');
      tab.arabic.error = LOST;
      TestBed.inject(TmFakeTabBus).receive({ type: 'l10n.switched', lang: 'ar' });
      await tmSettle();
      expect([l10n.language(), tab.host.reloads, toasts()]).toEqual(['en', 0, []]);
      const where = TestBed.inject(TmFakeTelemetry)
        .recent()
        .map((item) => String(item.props['where']))
        .filter((place) => place.startsWith('tm.l10n'));
      expect(where).toEqual(['tm.l10n.strings']);

      await tab.navigate('/17/credit-review');
      expect([l10n.language(), tab.host.reloads, toasts()]).toEqual(['en', 1, []]);
    });

    it("loads the user's stored language again at each navigation, in place where the browser can", async () => {
      tab.stored = 'ar';
      tab.arabic.error = LOST;
      tab.spend();
      const l10n = await tab.start('/17');
      expect([l10n.language(), toasts()]).toEqual(['en', []]);

      tab.arabic.error = null;
      await tab.navigate('/17/credit-review');
      expect([l10n.language(), tab.host.reloads]).toEqual(['ar', 0]);
    });

    it('never reloads over unsaved work, and says nothing', async () => {
      tab.stored = null;
      const l10n = await tab.start('/17');
      onTestFinished(ɵtmModalOpened(document.createElement('div'), () => true));
      tab.arabic.error = LOST;
      TestBed.inject(TmFakeTabBus).receive({ type: 'l10n.switched', lang: 'ar' });
      const loads = tab.arabic.loads;
      await tab.navigate('/17/credit-review');
      expect(tab.arabic.loads).toBeGreaterThan(loads);
      expect([l10n.language(), tab.host.reloads, toasts()]).toEqual(['en', 0, []]);
    });

    it("starts in the device's language when the user's stored one is lost, with neither its direction nor its name on the page", async () => {
      tab.stored = 'ar';
      await tab.start('/17');

      // The next document finds the tenant's settings on the device before it asks for a language.
      tab.arabic.error = LOST;
      tab.items.set('tm.boot', JSON.stringify({ ...JSON.parse(tab.items.get('tm.boot')!), lang: 'en', dir: 'ltr' }));
      const l10n = await tab.start('/17');
      expect([l10n.language(), document.documentElement.lang, document.documentElement.dir]).toEqual(['en', 'en', 'ltr']);
      expect(JSON.parse(tab.items.get('tm.boot')!)).toMatchObject({ lang: 'en', dir: 'ltr' });
    });

    it('asks for no second reload in a document that a reload started, however long the file stays lost', async () => {
      tab.stored = 'ar';
      tab.arabic.error = LOST;
      await tab.start('/17');
      expect(tab.host.reloads).toBe(1);

      // The document the reload started, well after the time in which no other may run.
      const l10n = await tab.start('/17');
      const started = performance.timeOrigin;
      tab.host.sessionStorage.setItem(TM_RECOVERY_KEY, JSON.stringify({ at: started - 1_000, kind: 'lazy', sent: true }));
      vi.spyOn(Date, 'now').mockReturnValue(started + 3_600_000);
      await tab.navigate('/17/credit-review');
      expect([l10n.language(), tab.host.reloads, toasts()]).toEqual(['en', 1, []]);
    });
  });
});

describe("a change made before the tenant's settings arrive", () => {
  let tab: Tab;
  let settings: ReturnType<typeof held>;

  /** Starts a document in tenant 17 that knows none of the tenant's documents until `settings` is let go. */
  const enter = async (): Promise<TmLocalization> => {
    settings = held();
    tab.syncing = settings.until;
    tab.warm = false;
    const l10n = await tab.start('/17');
    expect(TestBed.inject(TmLaunchCache).docs.settings()).toBeUndefined();
    return l10n;
  };

  beforeEach(() => {
    tab = new Tab();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
  });

  it("shows at once, is saved once, and stands as the settings bring the user's older language", async () => {
    const l10n = await enter();
    await pick(l10n, 'ar');
    expect(l10n.language()).toBe('ar');
    const seen = follow(l10n);
    await arrive(settings);
    await vi.waitFor(() => expect(tab.saved()).toEqual([{ language: 'ar' }]));
    await vi.waitFor(() => expect(l10n.localeSave()).toBe('saved'));
    expect([seen(), stored()]).toEqual([['ar'], { language: 'ar' }]);
  });

  it('stands too where the save lands first and the settings still bring what the server read before it', async () => {
    const l10n = await enter();
    await pick(l10n, 'ar');
    l10n.setLocale({ timeZone: 'Asia/Dubai' });
    await vi.waitFor(() => expect(l10n.localeSave()).toBe('saved'));
    const seen = follow(l10n);
    expect([l10n.language(), l10n.timeZone()]).toEqual(['ar', 'Asia/Dubai']);
    await arrive(settings);
    expect([seen(), l10n.timeZone()]).toEqual([['ar'], 'Asia/Dubai']);
    await vi.waitFor(() => expect(stored()).toEqual({ language: 'ar', timeZone: 'Asia/Dubai' }));
    expect(tab.saved()).toEqual([{ language: 'ar', timeZone: 'Asia/Dubai' }]);
  });

  it('is saved though the settings never come', async () => {
    const l10n = await enter();
    await pick(l10n, 'ar');
    await vi.waitFor(() => expect(tab.saved()).toEqual([{ language: 'ar' }]));
  });

  it('is saved in the tenant it was made in when the user leaves at once, and nowhere else', async () => {
    const l10n = await enter();
    await pick(l10n, 'ar');
    l10n.setLocale({ timeZone: 'Asia/Dubai' });
    await tmSettle();
    await tab.navigate('/tenants');
    const calls = TestBed.inject(TmFakeApi).calls().filter((call) => call.route === 'users/me/locale');
    expect(calls.map(({ body, options }) => [(options as { tenantId?: number }).tenantId, body])).toEqual([[17, { language: 'ar', timeZone: 'Asia/Dubai' }]]);
    // The device keeps the language, as after any switch, and the tenant the time zone.
    expect([l10n.language(), l10n.timeZone()]).toEqual(['ar', l10n.deviceTimeZone()]);
  });

  it('gives way to a second one, and only that one is saved', async () => {
    const l10n = await enter();
    await pick(l10n, 'ar');
    await pick(l10n, 'fr');
    const seen = follow(l10n);
    await arrive(settings);
    await vi.waitFor(() => expect(tab.saved()).toEqual([{ language: 'fr' }]));
    expect(seen()).toEqual(['fr']);
  });

  it("gives way to another tab's later switch once the settings bring what that tab saved", async () => {
    const l10n = await enter();
    await pick(l10n, 'ar');
    await vi.waitFor(() => expect(l10n.localeSave()).toBe('saved'));
    TestBed.inject(TmFakeTabBus).receive({ type: 'l10n.switched', lang: 'fr' });
    await tab.saveElsewhere({ language: 'fr' });
    await arrive(settings);
    // The sync that brings it comes 2 s after the first one.
    await vi.waitFor(() => expect(stored()).toEqual({ language: 'fr' }), { timeout: 10_000 });
    await tmSettle();
    expect([l10n.language(), tab.saved()]).toEqual(['fr', [{ language: 'ar' }]]);
  });

  it('keeps the message of a time zone that failed when the settings bring another calendar', async () => {
    tab.umalqura = tmUmalquraCalendar();
    tab.calendars = ['uq', 'gc'];
    tab.saverLost = true;
    tab.spend();
    const l10n = await enter();
    l10n.setLocale({ timeZone: 'Asia/Dubai' });
    await tmSettle();
    const message = toasts();
    expect(message).toEqual([expect.stringContaining("Couldn't load Language & region")]);
    await arrive(settings);
    await tmSettleUntil(() => l10n.calendarCode() === 'uq');
    await tmSettle();
    expect(toasts()).toEqual(message);
  });

  it('keeps the message of a language that failed when the settings bring another one, and drops it when they bring that one', async () => {
    for (const [brought, messages] of [['fr', 1], ['ar', 0]] as const) {
      tab.stored = brought;
      tab.spend();
      tab.arabic.error = LOST;
      const l10n = await enter();
      await pick(l10n, 'ar');
      expect(toasts()).toHaveLength(1);
      tab.arabic.error = null;
      await arrive(settings);
      await tmSettleUntil(() => l10n.language() === brought);
      await tmSettle();
      expect(toasts()).toHaveLength(messages);
    }
  });

  it('stands when the server refuses to save it, whatever the settings bring', async () => {
    tab.refusal = new TmApiError({ kind: 'unavailable', status: 503 });
    const l10n = await enter();
    await pick(l10n, 'ar');
    await vi.waitFor(() => expect(l10n.localeSave()).toBe('failed'));
    const seen = follow(l10n);
    await arrive(settings);
    expect([seen(), stored()]).toEqual([['ar'], { language: 'en' }]);
  });

  it('holds for the calendar, the time zone, the region and the digits as for the language', async () => {
    tab.umalqura = tmUmalquraCalendar();
    const l10n = await enter();
    l10n.setCalendar('uq');
    l10n.setLocale({ timeZone: 'Asia/Dubai', region: 'SA', digits: 'Native' });
    await tmSettle();
    // Which calendars the tenant has is not known yet, so the one picked shows only once it is.
    expect([l10n.calendarCode(), l10n.timeZone(), l10n.region(), l10n.digits()]).toEqual(['gc', 'Asia/Dubai', 'SA', 'Native']);
    await arrive(settings);
    expect([l10n.calendarCode(), l10n.timeZone(), l10n.region(), l10n.digits()]).toEqual(['uq', 'Asia/Dubai', 'SA', 'Native']);
    await vi.waitFor(() => expect(tab.saved()).toEqual([{ calendar: 'uq', timeZone: 'Asia/Dubai', region: 'SA', digits: 'Native' }]));
  });

  it("takes the tenant's first language and calendar for a return to the tenant's own, once the settings name them", async () => {
    tab.items.set('tm.boot', JSON.stringify({ lang: 'fr', dir: 'ltr' }));
    const l10n = await enter();
    l10n.setLocale({ language: null, calendar: null });
    await tmSettle();
    await arrive(settings);
    await tmSettleUntil(() => l10n.language() === 'ar');
    expect(l10n.calendarCode()).toBe('gc');
    await vi.waitFor(() => expect(tab.saved()).toEqual([{ reset: ['Language', 'Calendar'] }]));
  });

  it("shows the tenant's own calendar where the tenant turns out not to have the one picked", async () => {
    tab.umalqura = tmUmalquraCalendar();
    tab.calendars = ['gc'];
    const l10n = await enter();
    l10n.setCalendar('uq');
    await tmSettle();
    await arrive(settings);
    expect([l10n.calendarCode(), toasts()]).toEqual(['gc', []]);
  });
});
