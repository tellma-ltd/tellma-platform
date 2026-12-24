// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { provideLocationMocks } from '@angular/common/testing';
import { ApplicationInitStatus } from '@angular/core';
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
import { ɵtmModalOpened } from '@tellma/core-ui/overlay';

import { TM_API_UPDATES, TM_UPDATES_LOAD, type TmApiUpdateCheck } from '../api/tm-api-seams';
import { TmFakeApiUpdates } from '../api/tm-api.testing.util';
import { TmChunkRecovery } from '../app/tm-chunk-recovery';
import { provideTellma } from '../app/provide-tellma';
import type { TmLanguageDefinition, TmStringTable } from '../app/tm-app-config';
import { TM_RECOVERY_KEY } from '../boot/tm-script-recovery';
import { TM_T17, TM_TEST_SUB, tmNavigate, tmRouteTestConfig, tmSettle, tmSettleUntil } from '../routes/tm-app.testing.util';
import { TM_SESSION_HOST } from '../session/tm-session-host';
import { TmFakeSessionHost } from '../session/tm-session.testing.util';
import type { TmMeResult, TmTenantSettingsForClient } from '../state/launch/tm-launch-docs';
import { TmClientStore } from '../state/store/tm-client-store';
import { TM_STORE_HOST, type TmStoreHost } from '../state/store/tm-store-host';
import { tmEnglish } from './tm-english';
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
        const { error, late } = this;
        this.late = false;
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

  /** The user's stored language in tenant 17, or `null` for a user with none, who follows the device's. */
  stored: string | null = 'en';

  /** The user signed in. */
  sub = TM_TEST_SUB;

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
      languages: languages.map(({ code, dir }) => ({ code, nativeName: code, dir, region: 'AE', regions: ['AE'], nativeDigits: null })),
      calendars: ['gc', 'zz'],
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
          calendars: [{ code: 'zz', load: () => Promise.reject(LOST) }],
          metadata: { ...base.metadata, core: () => warm.then(() => metadata), strings: { en: () => Promise.resolve({}) } },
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
        { provide: TM_API_UPDATES, useValue: { check: () => Promise.resolve(this.update) } },
        { provide: TM_UPDATES_LOAD, useValue: () => Promise.resolve({ TmUpdates: TmFakeApiUpdates, ɵtmUpdateToast: this.updateToast }) },
      ],
    });
    try {
      const status = TestBed.inject(ApplicationInitStatus);
      const client = TestBed.inject(TmClientStore);
      // The record names the user once another's documents are swept.
      await vi.waitFor(() => expect(client.boot.read().sub).toBe(this.sub));
      const settings: TmTenantSettingsForClient = {
        tenantId: 17,
        names: ['Acme'],
        languages: ['ar', 'en', 'fr'].map((code) => ({ code, nativeName: code, symbol: code, isRightToLeft: code === 'ar' })),
        calendars: ['gc', 'zz'],
        timeZone: 'Asia/Riyadh',
        region: 'AE',
        entries: {},
      };
      const me: TmMeResult = {
        user: { id: 42, kind: 'Individual', state: 'Joined', name1: 'Farah', modifiedAt: '2026-11-01T00:00:00.0000000+00:00', ...(this.stored && { preferredLanguage: this.stored }) },
        preferencesTag: 'P1',
        preferences: {},
        access: { tag: 'A1', formatVersion: 1, isSystem: false, securables: [], problems: [] },
        tags: { settings: 'S1', preferences: 'P1', permissions: 'A1', entities: 'E1' },
      };
      const tenant = { id: 17, category: 'Live', state: 'Active', realtime: true } as const;
      if (this.warm) {
        await tmWarmTenant(client, { ...TM_T17, sub: this.sub }, { settings, me, tenant });
      }
      const api = TestBed.inject(TmFakeApi);
      api.respond('client/sync', { tenant, tags: me.tags, settings, me, staleEntities: [] });
      api.respond('users/me/locale', { modifiedAt: '2026-11-02T00:00:00.0000000+00:00', preferencesTag: 'P2' });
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

  /** Has a recovery reload run a moment ago in the tab, so that no other may. */
  spend(): void {
    this.host.sessionStorage.setItem(TM_RECOVERY_KEY, JSON.stringify({ at: Date.now(), kind: 'lazy', sent: true }));
  }

  /** The switch the tab's next document is to make, or `null`. */
  kept(): unknown {
    return (JSON.parse(this.host.sessionStorage.getItem(TM_SWITCH_KEY) ?? 'null') as { change?: unknown } | null)?.change ?? null;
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
      expect(TestBed.inject(TmFakeApi).calls().some((call) => call.route === 'users/me/locale')).toBe(false);

      tab.arabic.error = null;
      const next = await tab.start('/17');
      expect(next.language()).toBe('ar');
      expect(next.localeSave()).toBe('saving');
      await vi.waitFor(() =>
        expect(
          TestBed.inject(TmFakeApi)
            .calls()
            .filter((call) => call.route === 'users/me/locale')
            .map((call) => call.body),
        ).toEqual([{ language: 'ar' }]),
      );
    });

    it('drops the pick in a document of another place than the one it was made in', async () => {
      const l10n = await tab.start('/17');
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      expect(tab.kept()).toEqual({ language: 'ar' });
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

    it("waits for the tenant's settings where the device holds none yet, so that the language picked is saved there too", async () => {
      const l10n = await tab.start('/17');
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      tab.arabic.error = null;
      tab.warm = false;
      const next = await tab.start('/17');
      await tmSettleUntil(() => next.localeSave() === 'saving');
      expect([next.language(), tab.kept()]).toEqual(['ar', null]);
    });

    it('names the language when the document the reload started cannot load it either, and stays whole in the previous one', async () => {
      const l10n = await tab.start('/17');
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      const next = await tab.start('/17');
      expect(next.language()).toBe('en');
      expect(tab.host.reloads).toBe(1);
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
      expect(tab.kept()).toEqual({ language: 'ar' });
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
      expect([tab.host.reloads, tab.kept()]).toEqual([1, { language: 'ar' }]);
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
      // Its Reload lands in the language picked.
      expect(tab.kept()).toEqual({ language: 'ar' });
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

    it('forgets the pick once the user closes the message', async () => {
      const l10n = await tab.start();
      tab.spend();
      tab.arabic.error = LOST;
      await pick(l10n, 'ar');
      expect(tab.kept()).toEqual({ language: 'ar' });
      await press('.tm-toast__close');
      expect([toasts(), tab.kept()]).toEqual([[], null]);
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

      it('still answers the press, with what the app has loaded already, and Try again reloads into the language picked', async () => {
        const l10n = await tab.start();
        tab.spend();
        // Not even a failure that is no module goes without a word.
        tab.arabic.error = new Error('The server answered 503.');
        await pick(l10n, 'ar');
        expect(toasts()).toEqual([expect.stringContaining("You're offline Check your connection, then try again. Try again")]);
        await press();
        expect([tab.host.reloads, tab.kept()]).toEqual([1, { language: 'ar' }]);
      });
    });
  });

  it('answers a calendar the user picked that did not load as any other press', async () => {
    const l10n = await tab.start('/17');
    l10n.setCalendar('zz');
    await tmSettle();
    expect([tab.host.reloads, tab.kept(), toasts()]).toEqual([1, { calendar: 'zz' }, []]);
  });

  describe('that nobody picked here', () => {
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
