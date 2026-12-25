// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { provideLocationMocks } from '@angular/common/testing';
import { ApplicationInitStatus, computed, effect, Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslocoService } from '@jsverse/transloco';
import { TM_UI_TRANSLATE } from '@tellma/core-ui';
import { provideTellmaStateTesting, provideTellmaTesting, TmFakeTabBus, TmFakeTelemetry, tmTestMetadata } from '@tellma/core-testing';
import { TM_STRINGS_AR } from '@tellma/locale-ar/platform-strings';
import { TM_SHELL_STRINGS_AR } from '@tellma/locale-ar/shell-strings';

import { TM_API_UPDATES } from '../api/tm-api-seams';
import { provideTellma } from '../app/provide-tellma';
import type { TmFeatureStrings, TmLanguageDefinition, TmStringTable, TmStringTree } from '../app/tm-app-config';
import { tmRouteTestConfig, tmSettle, tmSettleUntil } from '../routes/tm-app.testing.util';
import { TM_STORE_HOST, type TmStoreHost } from '../state/store/tm-store-host';
import { tmEnglish } from './tm-english';
import { TM_FEATURE_TABLES, TmLocalization } from './tm-localization';
import { tmWithStrings } from './tm-with-strings';

// Languages whose strings load by feature, in an app outside any tenant:
// the shared part loads with the language, a feature's with its code, and a
// switch waits for every feature in use. A part the test loses stays lost, as
// a module does in Chromium for the life of its document.

/** A part of a language whose load the test settles. */
class Part {
  /** How many times the part's loader ran. */
  loads = 0;

  /** Whether every load fails from now on. */
  #gone = false;

  /** The waiting loads. */
  #waiting: { readonly resolve: () => void; readonly reject: (error: Error) => void }[] = [];

  /**
   * Creates the part.
   *
   * @param tm - Its strings.
   * @param held - Whether a load waits for {@link Part.arrive} or {@link Part.fail}.
   */
  constructor(
    private readonly tm: TmStringTree,
    public held = false,
  ) {}

  /** The part's loader. */
  readonly load = async (): Promise<{ readonly tm: TmStringTree }> => {
    this.loads += 1;
    if (this.held) {
      await new Promise<void>((resolve, reject) => this.#waiting.push({ resolve, reject }));
    }
    if (this.#gone) {
      throw new TypeError('Failed to fetch dynamically imported module');
    }
    return { tm: this.tm };
  };

  /** Lets the waiting loads through, and every later one. */
  arrive(): void {
    this.held = false;
    this.#waiting.splice(0).forEach(({ resolve }) => resolve());
  }

  /** Fails the waiting loads and every later one, as Chromium does with a module it lost. */
  lose(): void {
    this.#gone = true;
    this.arrive();
  }

  /** Lets later loads through again. */
  recover(): void {
    this.#gone = false;
  }

  /** Fails the waiting loads. */
  fail(): void {
    this.#waiting.splice(0).forEach(({ reject }) => reject(new TypeError('Failed to fetch dynamically imported module')));
  }
}

/** The English that the search page's and the support dialog's code register, as their entry points do. */
const ENGLISH = { search: { title: 'Search', more: 'More' }, support: { title: 'Support' } };

/** What a test drives. */
interface Rig {
  /** The service. */
  readonly l10n: TmLocalization;
  /** The telemetry. */
  readonly telemetry: TmFakeTelemetry;
  /** Loads a feature's code, which registers its English and renders its title from then on. */
  readonly open: (feature: 'search' | 'support') => Promise<void>;
  /** Every distinct state the open features' titles were rendered in, after the language, oldest first. */
  readonly frames: string[];
}

/** How many times telemetry heard that a feature's strings were lost. */
function lostStrings(telemetry: TmFakeTelemetry): number {
  return telemetry.recent().filter((item) => item.props['where'] === 'tm.l10n.strings').length;
}

/** Starts an app whose `<html>` names a language, over English, which one of the given may replace, and the given others. */
async function rig(boot: string, ...others: readonly TmLanguageDefinition[]): Promise<Rig> {
  const items = new Map<string, string>();
  const host: TmStoreHost = {
    memory: true,
    indexedDB: null,
    localStorage: {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => void items.set(key, value),
      removeItem: (key) => void items.delete(key),
    },
    caches: null,
    events: new EventTarget(),
    documentLanguage: () => ({ lang: boot, dir: 'ltr' }),
    persist: () => undefined,
  };
  const languages = others.some(({ code }) => code === 'en') ? others : [tmEnglish(), ...others];
  const base = tmRouteTestConfig();
  const metadata = tmTestMetadata({
    languages: languages.map(({ code, dir }) => ({ code, nativeName: code, dir, region: 'SA', regions: ['SA'], nativeDigits: null })),
  });
  TestBed.configureTestingModule({
    providers: [
      provideTellma({
        ...base,
        languages,
        metadata: {
          ...base.metadata,
          core: () => Promise.resolve(metadata),
          strings: Object.fromEntries(languages.map(({ code }) => [code, () => Promise.resolve({ Distribution_DisplayName: 'Acme' })])),
        },
      }),
      provideTellmaTesting(),
      provideTellmaStateTesting(),
      provideLocationMocks(),
      { provide: TM_API_UPDATES, useValue: { check: () => Promise.resolve('none') } },
      { provide: TM_STORE_HOST, useValue: host },
    ],
  });
  await TestBed.inject(ApplicationInitStatus).donePromise;
  const l10n = TestBed.inject(TmLocalization);
  await l10n.ɵready();
  await tmSettle();
  const frames: string[] = [];
  const titles = new Map<string, () => string>();
  return {
    l10n,
    telemetry: TestBed.inject(TmFakeTelemetry),
    frames,
    open: async (feature) => {
      const code = await tmWithStrings(() => Promise.resolve(ENGLISH[feature]), feature);
      l10n.ɵregisterStrings(feature, code);
      titles.set(feature, l10n.ɵtext(`tm.${feature}.title`));
      const frame = computed(() => [l10n.language(), ...[...titles.values()].map((title) => title())].join(' | '));
      effect(() => void (frames.at(-1) === frame() || frames.push(frame())), { injector: TestBed.inject(Injector) });
      TestBed.tick();
    },
  };
}

/** A language that loads by feature. */
function byFeature(code: string, dir: 'ltr' | 'rtl', { shared, ...parts }: Partial<Record<'shared' | keyof TmFeatureStrings, Part>>): TmLanguageDefinition {
  return {
    code,
    dir,
    strings: async () => ({ tm: {}, tmUi: {}, ...(await shared?.load()) }),
    featureStrings: Object.fromEntries(Object.entries(parts).map(([name, part]) => [name, part.load])),
  };
}

/** Arabic's parts, none of them held. */
function arabicParts(): { readonly shared: Part; readonly search: Part; readonly support: Part } {
  return {
    shared: new Part({ errors: { retry: 'حاول مرة أخرى' } }),
    search: new Part({ search: { title: 'البحث' } }),
    support: new Part({ support: { title: 'الدعم' } }),
  };
}

afterEach(() => {
  document.documentElement.lang = 'en';
  document.documentElement.dir = 'ltr';
});

describe('the strings that load by feature', () => {
  it('starts in a language with its shared strings alone, and loads a feature of it beside the code, which waits for both', async () => {
    const parts = arabicParts();
    parts.search.held = true;
    const { l10n } = await rig('ar', byFeature('ar', 'rtl', parts));
    expect(l10n.language()).toBe('ar');
    expect(l10n.ɵtext('tm.errors.retry')()).toBe('حاول مرة أخرى');
    expect([parts.search.loads, parts.support.loads]).toEqual([0, 0]);

    // Both loads start in the call, and the code's result comes only once the strings are in.
    const code = vi.fn(() => Promise.resolve('page'));
    const opened = vi.fn();
    void tmWithStrings(code, 'search').then(opened);
    expect([code.mock.calls.length, parts.search.loads]).toEqual([1, 1]);
    await tmSettle();
    expect(opened).not.toHaveBeenCalled();
    parts.search.arrive();
    await tmSettleUntil(() => opened.mock.calls.length > 0);
    expect(opened).toHaveBeenCalledWith('page');
    expect(l10n.ɵtext('tm.search.title')()).toBe('البحث');
    expect(parts.support.loads).toBe(0);
  });

  it("reuses a feature's strings: a later use waits for nothing but the code", async () => {
    const parts = arabicParts();
    const { open, frames } = await rig('ar', byFeature('ar', 'rtl', parts));
    await open('search');
    const code = Promise.resolve('again');
    expect(tmWithStrings(() => code, 'search')).toBe(code);
    await open('search');
    expect(parts.search.loads).toBe(1);
    expect(frames).toEqual(['ar | البحث']);
  });

  it("shows an ellipsis for a feature whose code came by a load that named none, until its strings are in, and English for a key they lack", async () => {
    const parts = arabicParts();
    parts.search.held = true;
    const { l10n } = await rig('ar', byFeature('ar', 'rtl', parts));
    const title = l10n.ɵtext('tm.search.title');
    l10n.ɵregisterStrings('search', ENGLISH.search);
    // Neither English nor empty, which would leave a button with no name.
    expect(title()).toBe('…');
    parts.search.arrive();
    await tmSettleUntil(() => title() !== '…');
    expect(title()).toBe('البحث');
    expect(l10n.ɵtext('tm.search.more')()).toBe('More');
  });

  it("keeps showing a feature's text that the shared strings hold while the feature's own strings load", async () => {
    // As a page's title does, or a disabled action that holds its place until the feature's code takes it over.
    const parts = arabicParts();
    const { l10n } = await rig('ar', byFeature('ar', 'rtl', { ...parts, search: new Part({ search: { more: 'المزيد' } }, true), shared: new Part({ search: { title: 'البحث' } }) }));
    const [title, more] = [l10n.ɵtext('tm.search.title'), l10n.ɵtext('tm.search.more')];
    expect(title()).toBe('البحث');
    l10n.ɵregisterStrings('search', ENGLISH.search);
    expect([title(), more()]).toEqual(['البحث', '…']);
  });

  it('switches only once the shared strings and those of every feature in use are in, an open dialog included, all in one pass', async () => {
    const parts = arabicParts();
    for (const part of Object.values(parts)) {
      part.held = true;
    }
    const { l10n, open, frames } = await rig('en', byFeature('ar', 'rtl', parts));
    // The page, and a dialog over it.
    await open('search');
    await open('support');
    frames.length = 0;

    l10n.setLanguage('ar');
    await tmSettleUntil(() => parts.support.loads > 0);
    // They load together, not one after another.
    expect(parts.shared.loads).toBeGreaterThan(0);
    expect(parts.search.loads).toBe(1);
    for (const part of [parts.shared, parts.search]) {
      part.arrive();
      await tmSettle();
      expect([l10n.language(), document.documentElement.dir]).toEqual(['en', 'ltr']);
    }
    parts.support.arrive();
    await tmSettleUntil(() => l10n.language() === 'ar');
    TestBed.tick();
    expect(document.documentElement.dir).toBe('rtl');
    // No frame had the new language with an old text, a raw key or an empty one.
    expect(frames).toEqual(['en | Search | Support', 'ar | البحث | الدعم'].filter((frame) => frames.includes(frame)));
    expect(frames.at(-1)).toBe('ar | البحث | الدعم');
  });

  it.each(["the user's own switch", "a switch another tab made"])('takes a feature first used during %s into the switch', async (source) => {
    const parts = arabicParts();
    parts.search.held = true;
    parts.support.held = true;
    const { l10n, open, frames } = await rig('en', byFeature('ar', 'rtl', parts));
    await open('search');
    if (source === "the user's own switch") {
      l10n.setLanguage('ar');
    } else {
      TestBed.inject(TmFakeTabBus).receive({ type: 'l10n.switched', lang: 'ar' });
    }
    await tmSettleUntil(() => parts.search.loads > 0);
    // The dialog opens at once, in the language still shown.
    await open('support');
    expect(frames.at(-1)).toBe('en | Search | Support');
    parts.search.arrive();
    await tmSettleUntil(() => parts.support.loads > 0);
    expect(l10n.language()).toBe('en');
    parts.support.arrive();
    await tmSettleUntil(() => l10n.language() === 'ar');
    TestBed.tick();
    expect(frames.filter((frame) => frame.startsWith('ar'))).toEqual(['ar | البحث | الدعم']);
  });

  it('loads what a language left earlier lacks of the features used since, before it switches back', async () => {
    const parts = arabicParts();
    const { l10n, open, frames } = await rig('ar', byFeature('ar', 'rtl', parts));
    l10n.setLanguage('en');
    await tmSettleUntil(() => l10n.language() === 'en');
    await open('search');
    parts.search.held = true;
    expect(parts.search.loads).toBe(0);
    l10n.setLanguage('ar');
    await tmSettleUntil(() => parts.search.loads > 0);
    expect(l10n.language()).toBe('en');
    parts.search.arrive();
    await tmSettleUntil(() => l10n.language() === 'ar');
    TestBed.tick();
    expect(frames).toEqual(['en | Search', 'ar | البحث']);
  });

  it("loads with a feature the strings of the features its views are built from, and waits for them too", async () => {
    const parts = { reports: new Part({ report: { title: 'تقرير' } }), details: new Part({ details: { title: 'تفاصيل' } }) };
    parts.details.held = true;
    await rig('ar', byFeature('ar', 'rtl', parts));
    const opened = vi.fn();
    void tmWithStrings(() => Promise.resolve('the code'), 'reports').then(opened);
    await tmSettle();
    expect([parts.reports.loads, parts.details.loads]).toEqual([1, 1]);
    expect(opened).not.toHaveBeenCalled();
    parts.details.arrive();
    await tmSettle();
    expect(opened).toHaveBeenCalledWith('the code');
  });

  it("fails a feature's code when its strings fail, with the load's own error, and loads them again on the next use", async () => {
    const parts = arabicParts();
    parts.search.held = true;
    const { l10n, open, frames } = await rig('ar', byFeature('ar', 'rtl', parts));
    const opened = open('search');
    parts.search.fail();
    // The browser's own error, by which the callers know a lost chunk.
    await expect(opened).rejects.toThrow(TypeError);
    expect(frames).toEqual([]);
    // The rest of the app goes on: no other page waits for the lost strings.
    expect(l10n.ɵready()).toBeNull();

    const again = open('search');
    parts.search.arrive();
    await again;
    expect(parts.search.loads).toBe(2);
    expect(frames).toEqual(['ar | البحث']);
  });

  it('falls back to English, and reports it, when the strings of code that is already in fail', async () => {
    const parts = arabicParts();
    parts.search.held = true;
    const { l10n, telemetry } = await rig('ar', byFeature('ar', 'rtl', parts));
    l10n.ɵregisterStrings('search', ENGLISH.search);
    const title = l10n.ɵtext('tm.search.title');
    expect(title()).toBe('…');
    parts.search.lose();
    await tmSettleUntil(() => title() !== '…');
    expect(title()).toBe('Search');
    expect(lostStrings(telemetry)).toBe(1);

    // Another piece of the feature asks for nothing again, and a page that names it keeps the English while it asks.
    l10n.ɵregisterStrings('searchFilters', {});
    expect(parts.search.loads).toBe(1);
    parts.search.recover();
    parts.search.held = true;
    const opened = tmWithStrings(() => Promise.resolve('page'), 'search');
    expect([parts.search.loads, title()]).toEqual([2, 'Search']);
    parts.search.arrive();
    await opened;
    expect(title()).toBe('البحث');
  });

  it.each(['new', 'already loaded'])("opens a feature that is %s though another feature's strings are lost", async (state) => {
    const parts = arabicParts();
    const { l10n, telemetry, open, frames } = await rig('ar', byFeature('ar', 'rtl', parts));
    if (state === 'already loaded') {
      await open('search');
    }
    parts.support.lose();
    await expect(open('support')).rejects.toThrow(TypeError);
    await open('search');
    expect(frames.at(-1)).toBe('ar | البحث');
    // Nor does code that registers its English ask for them again.
    l10n.ɵregisterStrings('errors', {});
    l10n.ɵregisterStrings('searchFilters', {});
    await tmSettle();
    expect([parts.support.loads, parts.search.loads, lostStrings(telemetry)]).toEqual([1, 1, 0]);
  });

  it("opens a feature without waiting for another feature's strings, still on their way", async () => {
    const parts = arabicParts();
    parts.support.held = true;
    const { open, frames } = await rig('ar', byFeature('ar', 'rtl', parts));
    const support = open('support');
    await open('search');
    await open('search');
    expect(frames).toEqual(['ar | البحث']);
    parts.support.arrive();
    await support;
  });

  it('loads a lost file again under another address, and takes it when it holds the strings of the feature', async () => {
    const lost = (table: object): (() => Promise<never>) => {
      const url = URL.createObjectURL(new Blob([`export const TABLE = ${JSON.stringify(table)};`], { type: 'text/javascript' }));
      // As the app's build writes a loader, whose module the browser keeps as failed.
      return Object.assign(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')), {
        toString: () => `()=>import("${url}").then(t)`,
      });
    };
    const arabic: TmLanguageDefinition = {
      code: 'ar',
      dir: 'rtl',
      featureStrings: { search: lost({ search: { title: 'البحث' } }), support: lost({ other: { title: 'غيره' } }) },
    };
    const { open, frames } = await rig('ar', arabic);
    await open('search');
    expect(frames).toEqual(['ar | البحث']);
    await expect(open('support')).rejects.toThrow(TypeError);
  });

  it("switches to a language that lost a used feature's strings, with the feature in English, and asks for them again on each switch", async () => {
    const parts = arabicParts();
    const { l10n, telemetry, open, frames } = await rig('en', byFeature('ar', 'rtl', parts));
    await open('search');
    await open('support');
    parts.support.lose();
    const switchTo = async (code: string): Promise<void> => {
      l10n.setLanguage(code);
      await tmSettleUntil(() => l10n.language() === code);
      TestBed.tick();
      await tmSettle();
    };
    await switchTo('ar');
    expect([frames.at(-1), lostStrings(telemetry)]).toEqual(['ar | البحث | Support', 1]);
    // Away and back, the way in stays open.
    await switchTo('en');
    await switchTo('ar');
    expect([frames.at(-1), parts.support.loads]).toEqual(['ar | البحث | Support', 2]);
    await switchTo('en');
    frames.length = 0;
    parts.support.recover();
    await switchTo('ar');
    expect(frames).toEqual(['ar | البحث | الدعم']);
  });

  it("enters a language another tab chose only once a used feature's lost strings were asked for again", async () => {
    const parts = arabicParts();
    const { l10n, open, frames } = await rig('ar', byFeature('ar', 'rtl', parts));
    parts.support.lose();
    await expect(open('support')).rejects.toThrow(TypeError);
    l10n.setLanguage('en');
    await tmSettleUntil(() => l10n.language() === 'en');
    await open('support');
    parts.support.recover();
    parts.support.held = true;
    TestBed.inject(TmFakeTabBus).receive({ type: 'l10n.switched', lang: 'ar' });
    await tmSettleUntil(() => parts.support.loads > 1);
    TestBed.tick();
    expect(l10n.language()).toBe('en');
    parts.support.arrive();
    await tmSettleUntil(() => l10n.language() === 'ar');
    TestBed.tick();
    expect(frames).toEqual(['en | Support', 'ar | الدعم']);
  });

  it('keeps the language when a switch cannot load the shared strings, and switches on the next try', async () => {
    const parts = arabicParts();
    parts.shared.lose();
    const { l10n, telemetry, open, frames } = await rig('en', byFeature('ar', 'rtl', parts));
    await open('search');
    l10n.setLanguage('ar');
    await tmSettleUntil(() => parts.shared.loads > 0);
    await tmSettle();
    TestBed.tick();
    expect([l10n.language(), document.documentElement.lang]).toEqual(['en', 'en']);
    expect(frames).toEqual(['en | Search']);
    expect(telemetry.recent().map((item) => item.props['where'])).toContain('tm.l10n.switch');

    parts.shared.recover();
    l10n.setLanguage('ar');
    await tmSettleUntil(() => l10n.language() === 'ar');
    TestBed.tick();
    expect(frames).toEqual(['en | Search', 'ar | البحث']);
  });

  it.each(["the user's own", 'one another tab made'])('asks again, on the next try, for the strings of a feature lost in a switch that failed, %s', async (source) => {
    const parts = arabicParts();
    parts.shared.lose();
    parts.search.lose();
    const { l10n, open, frames } = await rig('en', byFeature('ar', 'rtl', parts));
    await open('search');
    if (source === "the user's own") {
      l10n.setLanguage('ar');
    } else {
      TestBed.inject(TmFakeTabBus).receive({ type: 'l10n.switched', lang: 'ar' });
    }
    await tmSettleUntil(() => parts.shared.loads > 0 && parts.search.loads > 0);
    await tmSettle();
    expect(l10n.language()).toBe('en');

    parts.shared.recover();
    parts.search.recover();
    if (source === "the user's own") {
      l10n.setLanguage('ar');
    } else {
      // As each navigation does while the language another tab chose is not in.
      await l10n.ɵready();
    }
    await tmSettleUntil(() => l10n.language() === 'ar');
    TestBed.tick();
    expect(frames).toEqual(['en | Search', 'ar | البحث']);
  });

  it('asks again, on the way back, for the strings of a feature lost after the language was left', async () => {
    const parts = arabicParts();
    parts.support.held = true;
    const { l10n, open, frames } = await rig('ar', byFeature('ar', 'rtl', parts));
    const opened = open('support');
    l10n.setLanguage('en');
    await tmSettleUntil(() => l10n.language() === 'en');
    await tmSettle();
    parts.support.lose();
    await expect(opened).rejects.toThrow(TypeError);

    parts.support.recover();
    await open('support');
    l10n.setLanguage('ar');
    await tmSettleUntil(() => l10n.language() === 'ar');
    TestBed.tick();
    expect(frames).toEqual(['en | Support', 'ar | الدعم']);
  });

  it('switches though the file that holds the tables’ own code is lost, by loading it again under another address', async () => {
    const { load } = TM_FEATURE_TABLES;
    onTestFinished(() => void (TM_FEATURE_TABLES.load = load));
    // The browser keeps the module as failed, however often it is asked for; the source names the file all the same.
    const lost = true as boolean;
    let losses = 0;
    TM_FEATURE_TABLES.load = () => (losses++, lost ? Promise.reject<never>(new TypeError('Failed to fetch dynamically imported module')) : import('./tm-feature-tables'));
    const { l10n, open, frames } = await rig('en', byFeature('ar', 'rtl', arabicParts()));
    await open('search');
    l10n.setLanguage('ar');
    await tmSettleUntil(() => l10n.language() === 'ar');
    TestBed.tick();
    expect(losses).toBe(1);
    expect(frames).toEqual(['en | Search', 'ar | البحث']);
  });

  it('keeps every text in a language other than English when a switch to a third one cannot load', async () => {
    const arabic: TmLanguageDefinition = {
      ...byFeature('ar', 'rtl', arabicParts()),
      strings: () => Promise.resolve({ tm: { errors: { retry: 'حاول مرة أخرى' } }, tmUi: { confirm: { cancel: 'إلغاء' } } }),
    };
    const french = new Part({});
    french.lose();
    const { l10n, open, frames } = await rig('ar', arabic, byFeature('fr', 'ltr', { shared: french }));
    await open('search');
    const [retry, cancel] = [l10n.ɵtext('tm.errors.retry'), TestBed.inject(TM_UI_TRANSLATE)('confirm.cancel')];
    expect([retry(), cancel()]).toEqual(['حاول مرة أخرى', 'إلغاء']);
    // The translator gives up on a language some turns after the switch has failed, and then moves to English itself.
    let gaveUp = false;
    const events = TestBed.inject(TranslocoService).events$.subscribe((event) => (gaveUp ||= event.type === 'translationLoadSuccess' && event.wasFailure));
    l10n.setLanguage('fr');
    await tmSettleUntil(() => gaveUp);
    events.unsubscribe();
    await tmSettle();
    TestBed.tick();
    expect([l10n.language(), document.documentElement.dir]).toEqual(['ar', 'rtl']);
    expect([retry(), cancel()]).toEqual(['حاول مرة أخرى', 'إلغاء']);
    expect(frames).toEqual(['ar | البحث']);
  });

  it('ends in the last language chosen when a switch overtakes one that still loads, each shown whole', async () => {
    const arabic = arabicParts();
    arabic.search.held = true;
    const french = { shared: new Part({ errors: { retry: 'Réessayer' } }), search: new Part({ search: { title: 'Recherche' } }) };
    const { l10n, open, frames } = await rig('en', byFeature('ar', 'rtl', arabic), byFeature('fr', 'ltr', french));
    await open('search');
    l10n.setLanguage('ar');
    await tmSettleUntil(() => arabic.search.loads > 0);
    l10n.setLanguage('fr');
    arabic.search.arrive();
    await tmSettleUntil(() => l10n.language() === 'fr');
    await tmSettle();
    TestBed.tick();
    expect([l10n.language(), document.documentElement.lang, document.documentElement.dir]).toEqual(['fr', 'fr', 'ltr']);
    expect(frames.at(-1)).toBe('fr | Recherche');
    // Each language in between, if a frame showed it, showed its own text.
    expect(frames.filter((frame) => !['en | Search', 'ar | البحث', 'fr | Recherche'].includes(frame))).toEqual([]);
  });

  it('loads a language of one loader whole, and one of both kinds in parts', async () => {
    const whole: TmLanguageDefinition = { code: 'fr', dir: 'ltr', strings: () => Promise.resolve({ tm: { search: { title: 'Recherche' } }, tmUi: {} }) };
    const parts = arabicParts();
    const both: TmLanguageDefinition = {
      ...byFeature('ar', 'rtl', { search: parts.search }),
      strings: () => Promise.resolve({ tm: { support: { title: 'الدعم' } }, tmUi: {} }),
    };
    const { l10n, open, frames } = await rig('fr', whole, both);
    await open('search');
    await open('support');
    expect(frames.at(-1)).toBe('fr | Recherche | Support');
    l10n.setLanguage('ar');
    await tmSettleUntil(() => l10n.language() === 'ar');
    TestBed.tick();
    expect(frames.at(-1)).toBe('ar | البحث | الدعم');
  });

  it.each(['the feature opens in the language', 'the feature loads first in a switch', '`strings()` loads first in a switch'])(
    "keeps a text of `strings()` over the feature's own when %s",
    async (order) => {
      // A distribution rewords a text by wrapping a language whose features load by themselves.
      const own = new Part({ search: { title: 'بحث الشركة' } });
      const search = new Part({ search: { title: 'البحث', more: 'المزيد' } });
      const [first, second] = order.startsWith('the feature') ? [search, own] : [own, search];
      const arabic: TmLanguageDefinition = {
        ...byFeature('ar', 'rtl', { search }),
        strings: async () => ({ tmUi: {}, ...(await own.load()) }),
      };
      const inTheLanguage = order === 'the feature opens in the language';
      first.held = second.held = !inTheLanguage;
      const { l10n, open, frames } = await rig(inTheLanguage ? 'ar' : 'en', arabic);
      await open('search');
      if (!inTheLanguage) {
        l10n.setLanguage('ar');
        await tmSettleUntil(() => own.loads > 0 && search.loads > 0);
        first.arrive();
        await tmSettle();
        second.arrive();
        await tmSettleUntil(() => l10n.language() === 'ar');
        TestBed.tick();
      }
      expect(frames.at(-1)).toBe('ar | بحث الشركة');
      expect(l10n.ɵtext('tm.search.more')()).toBe('المزيد');
    },
  );

  it("keeps a text of `strings()` over the feature's own when the call that comes with the feature fails", async () => {
    const own = new Part({ search: { title: 'بحث الشركة' } });
    const { l10n, open, frames } = await rig('ar', byFeature('ar', 'rtl', { shared: own, search: new Part({ search: { title: 'البحث', more: 'المزيد' } }) }));
    own.lose();
    await open('search');
    expect(frames).toEqual(['ar | بحث الشركة']);
    expect(l10n.ɵtext('tm.search.more')()).toBe('المزيد');
  });

  it('fails only the use at hand when a loader throws instead of rejecting, and loads on the next', async () => {
    let broken = true;
    const search = (): Promise<{ readonly tm: TmStringTree }> => {
      if (broken) {
        throw new TypeError('The loader is broken.');
      }
      return Promise.resolve({ tm: { search: { title: 'البحث' } } });
    };
    const { open, frames } = await rig('ar', { ...byFeature('ar', 'rtl', {}), featureStrings: { search } });
    await expect(open('search')).rejects.toThrow('The loader is broken.');
    broken = false;
    await open('search');
    expect(frames).toEqual(['ar | البحث']);
  });

  it("loads English by feature too: another language's feature waits for both, and English's goes between the registered English and its `strings()`", async () => {
    const english = tmEnglish();
    const parts = {
      search: new Part({ search: { title: 'Search the lists', more: 'More rows' } }, true),
      support: new Part({ support: { title: 'Help' } }, true),
    };
    const worded: TmLanguageDefinition = {
      ...english,
      strings: async () => {
        const { tm, tmUi } = await english.strings!();
        return { tmUi, tm: { ...tm, search: { title: 'Find' } } };
      },
      featureStrings: { search: parts.search.load, support: parts.support.load },
    };
    const { l10n, open, frames } = await rig('ar', worded, byFeature('ar', 'rtl', arabicParts()));
    const opened = open('search');
    await tmSettle();
    // Arabic's own are in, and lack a text that only English's hold.
    expect(frames).toEqual([]);
    parts.search.arrive();
    await opened;
    expect([l10n.ɵtext('tm.search.title')(), l10n.ɵtext('tm.search.more')()]).toEqual(['البحث', 'More rows']);

    // Here the code registers its English first, and the table lands over it.
    l10n.ɵregisterStrings('support', ENGLISH.support);
    parts.support.arrive();
    l10n.setLanguage('en');
    await tmSettleUntil(() => l10n.language() === 'en');
    expect([l10n.ɵtext('tm.search.title')(), l10n.ɵtext('tm.support.title')()]).toEqual(['Find', 'Help']);
  });

  it("keeps English's own texts over the English that a feature's code registers", async () => {
    const english = tmEnglish();
    const worded = async (): Promise<TmStringTable> => {
      const { tm, tmUi } = await english.strings!();
      return { tmUi, tm: { ...tm, search: { title: 'Find' } } };
    };
    const { l10n, open, frames } = await rig('en', { ...english, strings: worded });
    await open('search');
    expect(frames).toEqual(['en | Find']);
    expect(l10n.ɵtext('tm.search.more')()).toBe('More');
  });

  it('warns in development, once a feature, of code that shows a feature its load did not name', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const parts = arabicParts();
    const { l10n, open } = await rig('ar', byFeature('ar', 'rtl', parts));
    // The support dialog's load names it; a page with a list on it does not name the search.
    await open('support');
    expect(warn).not.toHaveBeenCalled();
    l10n.ɵregisterStrings('search', ENGLISH.search);
    l10n.ɵregisterStrings('searchFilters', {});
    await tmSettle();
    l10n.ɵregisterStrings('searchTiles', {});
    expect(warn.mock.calls.map(([message]) => String(message))).toEqual([expect.stringContaining("tmWithStrings(load, 'search')")]);
    warn.mockRestore();
  });

  it("has in Arabic's shared tables every text of the platform's first-frame English, which shows before any feature loads", async () => {
    const keys = (tree: TmStringTree, at = ''): string[] =>
      Object.entries(tree).flatMap(([key, value]) => (typeof value === 'string' ? [at + key] : keys(value, `${at}${key}.`)));
    const english = keys((await tmEnglish().strings!()).tm);
    const arabic = new Set([TM_STRINGS_AR, TM_SHELL_STRINGS_AR].flatMap((table) => keys(table)));
    expect(english.length).toBeGreaterThan(20);
    expect(english.filter((key) => !arabic.has(key))).toEqual([]);
  });
});
