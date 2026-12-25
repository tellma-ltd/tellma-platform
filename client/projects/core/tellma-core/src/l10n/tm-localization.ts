// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  Injectable,
  Injector,
  linkedSignal,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { TM_UI_MESSAGE_CONTEXT } from '@tellma/core-ui';
import { tmGregorianCalendar, tmStripBidiControls, type TmCalendar } from '@tellma/core-ui/l10n';
import { firstValueFrom } from 'rxjs';

import { TM_API_HOST } from '../api/tm-api-host';
import { ɵTM_APP_CONFIG, type TmLanguageDefinition, type TmStringTree } from '../app/tm-app-config';
import { TM_NEVER, tmPressFailure, type TmLostNeed } from '../app/tm-chunk-recovery';
import { TM_DEV_MODE } from '../app/tm-dev-mode';
import { tmLoadOnce } from '../app/tm-load-once';
import { tmReimport } from '../app/tm-reimport';
import { TmClientMetadataStore } from '../metadata/tm-client-metadata';
import { TmTelemetry } from '../observe/tm-telemetry';
import { TM_SESSION_HOST } from '../session/tm-session-host';
import { TmTabBus } from '../state/bus/tm-tab-bus';
import { TmLaunchCache } from '../state/launch/tm-launch-cache';
import type { TmDigitStyle } from '../state/launch/tm-launch-docs';
import { TmClientStore } from '../state/store/tm-client-store';
import { TmCacheRefresher } from '../state/sync/tm-cache-refresher';
import { tmParseJsonObject, tmReadItem, tmWriteItem } from '../state/tm-storage-json';
import type { TmFeatureTables } from './tm-feature-tables';
import {
  TM_LOCALE_FIELDS,
  tmContentSlot,
  tmFormattingLocale,
  tmLocaleString,
  tmOfferedLanguage,
  tmResolveCalendarCode,
  tmResolveLanguage,
  tmResolveRegion,
  tmSwitchLanguages,
} from './tm-locale-resolution';
import type { TmLocaleQueue, TmLocaleSave, TmLocaleStored, TmLocaleWrite } from './tm-locale-write';
import { tmUseStringsLoader } from './tm-with-strings';

// The localization service (spec 0024 §7.1–§7.4, §7.7): the active language,
// region, digits, locale, direction, calendar, content slot and display zone,
// resolved from the launch documents, the boot record and the client
// metadata, and switched in place with no reload and no request beyond the
// locale write. A switch loads what it needs first (the language's strings,
// the calendar's entry point), then applies everything in one change-detection
// pass. A change the user makes stands at once, ahead of the write that saves
// it: the locale write keeps the member's latest choice over the stored
// preference while its write is pending, and after that until the stored
// value moves through another tab's or device's change. That holds from the
// moment the tenant is known, whether or not its settings have arrived. The
// writer loads with the first change it saves, so the first frame never
// carries it. The service is also the app's message resolver: platform
// (`tm.`) keys and server keys resolve through Transloco, fall back to
// English, and carry no bidi control character (§7.3, §7.9).
//
// A language may load its strings by feature (§7.3). Each load of a
// feature's code names the feature (tm-with-strings.ts) and waits for its
// strings beside it. Code whose load named none still tells its feature as
// it registers its English, and its texts are an ellipsis until the
// language's own arrive. A language becomes the active one once the strings
// of every feature used so far, which holds all that is on screen, the open
// dialogs and overlays too, have loaded or cannot: only the shared strings
// and the chunk that loads the others can keep the app out of a language.
//
// When they do, the app stays whole in its previous language, and a chunk of
// its own decides what follows (tm-switch-failure.ts): the document loads
// again once where that may help and loses nothing, and else the user is told,
// if the user picked the language here. Every change the user makes here is
// open from the press until it applies, another of the same field takes its
// place, or the app ends; one that failed stays open until its field's stored
// value moves. Only an open change reloads the document or has a message. The
// changes are in the tab's session storage only while the document reloads
// for one of them. The next document starts with them open and makes each a
// last time as it starts, which never reloads by itself.

/**
 * A change of the user's language and regional formats, as the Language &
 * region section makes it. A member set to `null` returns to the tenant's
 * default; an absent member is unchanged.
 */
export interface TmLocaleChange {
  /** The language, such as `ar`. */
  readonly language?: string | null;
  /** The calendar, such as `uq`. */
  readonly calendar?: string | null;
  /** The display time zone, an IANA id such as `Asia/Riyadh`. */
  readonly timeZone?: string | null;
  /** The region of the regional formats, such as `SA`. */
  readonly region?: string | null;
  /** The digits of the regional formats. */
  readonly digits?: TmDigitStyle | null;
}

/** A change of the locale that the user made, here or in the tab's last document. */
export interface TmLocalePick extends TmLostNeed {
  /** What it changes. */
  readonly change: TmLocaleChange;
  /** Where it was made: the user, and the tenant or none. */
  readonly at: string;
  /** Stores every open change made here for the document of a reload, which makes them as it starts. */
  readonly keep: () => void;
}

/** The members a change carries, each with its value. */
function membersOf(change: TmLocaleChange): [string, string | null][] {
  return Object.entries(change).filter(([, value]) => value !== undefined);
}

/** The fields a change is of. The language and the calendar are one field here, as a pick of either takes the place of the other. */
function fieldsOf(change: TmLocaleChange): string[] {
  return membersOf(change).map(([member]) => (member === 'calendar' ? 'language' : member));
}

/** The session storage key of a pick while the document reloads for it. */
export const TM_SWITCH_KEY = 'tm.switch';

/** Angular's development-mode flag, which a production build defines as false. */
declare const ngDevMode: unknown;

/** The platform's calendars that load from entry points of their own. */
const CALENDAR_LOADERS: Readonly<Record<string, () => Promise<TmCalendar>>> = {
  uq: () => import('@tellma/core-ui/calendar-umalqura').then((module) => module.tmUmalquraCalendar()),
  et: () => import('@tellma/core-ui/calendar-ethiopic').then((module) => module.tmEthiopicCalendar()),
};

/** The load of the tables' code, which a test may replace before the app starts. */
export const TM_FEATURE_TABLES = { load: () => import('./tm-feature-tables') };

/** The load of what follows a language that did not load, which a test may replace. */
export const TM_SWITCH_FAILURE = { load: () => import('./tm-switch-failure') };

/** The browser's time zone now. */
function browserZone(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * The app's language, regional formats, calendar and display time zone, and
 * the switches between them.
 *
 * @example
 * ```ts
 * const l10n = inject(TmLocalization);
 * const label = computed(() => (l10n.dir() === 'rtl' ? 'right' : 'left'));
 * l10n.setLanguage('ar'); // the strings load, then everything switches in one pass
 * ```
 */
@Injectable({ providedIn: 'root' })
export class TmLocalization {
  readonly #config = inject(ɵTM_APP_CONFIG);
  readonly #metadata = inject(TmClientMetadataStore);
  readonly #store = inject(TmClientStore);
  readonly #transloco = inject(TranslocoService);
  readonly #context = inject(TM_UI_MESSAGE_CONTEXT);
  readonly #root = inject(DOCUMENT).documentElement;
  readonly #injector = inject(Injector);
  readonly #bus = inject(TmTabBus);

  // The services that reach the router are resolved at first use: the
  // router's own title strategy reads this service, so its construction
  // must not need the router.
  #launchCache: TmLaunchCache | undefined;
  #cacheRefresher: TmCacheRefresher | undefined;

  /** The launch documents. */
  get #launch(): TmLaunchCache {
    return (this.#launchCache ??= this.#injector.get(TmLaunchCache));
  }

  /** The cache refresher, which knows the routed tenant. */
  get #refresher(): TmCacheRefresher {
    return (this.#cacheRefresher ??= this.#injector.get(TmCacheRefresher));
  }

  /** The telemetry. */
  get #telemetry(): TmTelemetry {
    return this.#injector.get(TmTelemetry);
  }

  /** The offered languages' codes; the first is the distribution's default. */
  readonly #offered: readonly string[] = this.#config.languages.map((language) => language.code);

  /** The boot record's language, which another tab's switch moves too. */
  readonly #bootLang = signal(this.#store.boot.read().lang);

  /** The locale write, once the first change it saves has loaded it. */
  readonly #writer = signal<TmLocaleWrite | undefined>(undefined);

  /** Loads the locale write's chunk once and creates the writer; a failed load is tried again on the next change. */
  readonly #loadWriter = tmLoadOnce(async () => this.#injector.get((await import('./tm-locale-write')).TmLocaleWrite));

  /** The languages whose shared strings have loaded; set anew, so that readers look again, when a feature's have. */
  readonly #loadedLanguages = signal<ReadonlySet<string>>(new Set());

  /** Loads the code of the tables, which a switch cannot do without, so a lost file is asked for again. */
  readonly #loadTables = tmReimport(TM_FEATURE_TABLES.load, 'tmFeatureTables');

  /** The tables loaded by feature, once a language that has any has begun to load. */
  #tables: TmFeatureTables | undefined;

  /** The calendars that have loaded, by code. */
  readonly #loadedCalendars = signal<ReadonlyMap<string, TmCalendar>>(new Map([['gc', tmGregorianCalendar()]]));

  /** The loads in flight, by language or calendar code, so each loads once at a time. */
  readonly #loads = new Map<string, Promise<void>>();

  /** Bumped by every language switch and string load, so messages resolve again. */
  readonly #version = signal(0);

  /** Has every message resolve again. */
  readonly #bump = (): void => this.#version.update((version) => version + 1);

  /** The strings in use: the features whose code was asked for, by name, and the scopes entry points registered, as `tm.admin.access`. */
  readonly #uses = new Set<string>();

  /** The browser's time zone, read again when the page shows. */
  readonly #deviceZone = signal(browserZone());

  /** The switches, applied one after another in the order they were made. */
  #applying: Promise<void> = Promise.resolve();

  /** The tab's session storage. */
  readonly #tab = inject(TM_SESSION_HOST).sessionStorage;

  /** The open changes the tab's last document left when it reloaded for one, until this one makes them. */
  readonly #left = ((tmParseJsonObject(tmReadItem(this.#tab, TM_SWITCH_KEY))?.['open'] ?? []) as readonly TmLocalePick[]).map(({ change, at }) =>
    this.#pick(change, at),
  );

  /**
   * The open changes: those the user made that have not applied, in order, and that no later one of the same field has
   * replaced. One that failed stays open until the stored value of its field moves or the user leaves its place, which
   * tm-switch-failure.ts watches. Internal: that file reads and ends them.
   */
  readonly ɵopen = signal<readonly TmLocalePick[]>(this.#left.slice());

  /** How many picks have failed here. Internal: a field that shows a pick before it applies goes back to what is in force as this moves. */
  readonly ɵfailures = signal(0);

  /** The keys whose missing message was reported, so each is reported once. */
  readonly #missing = new Set<string>();

  /** The languages whose locale fell back, so each is reported once per launch. */
  readonly #fellBack = new Set<string>();

  /** Whether the app was torn down, so a startup step that lands later does nothing. */
  #destroyed = false;

  /** The routed tenant, or `null` outside a tenant. */
  readonly #tenantId = computed(() => this.#refresher.ɵpartition()?.tenantId ?? null);

  /** The routed tenant's settings, or `undefined` outside a tenant and while they are absent. */
  readonly #settings = computed(() => (this.#tenantId() === null ? undefined : this.#launch.docs.settings()));

  /** The tenant's content languages, primary first, or `undefined` outside a tenant. */
  readonly #contentLanguages = computed(() => this.#settings()?.languages.map((language) => language.code));

  /** The user's stored preferences in the routed tenant, or `undefined` outside one and while its settings are absent. */
  readonly #stored = computed<TmLocaleStored | undefined>(() => {
    if (!this.#settings()) {
      return undefined;
    }
    const user = this.#launch.docs.me()?.user;
    return Object.fromEntries(Object.entries(TM_LOCALE_FIELDS).map(([member, field]) => [member, user?.[field]])) as TmLocaleStored;
  });

  /** The user's effective preferences in the routed tenant: the stored ones under the latest choices that stand. */
  readonly #preferences = computed<TmLocaleStored>(() => {
    // Outside a tenant there is neither a choice nor a stored preference.
    return this.#writer()?.overlay(this.#tenantId()!, this.#stored()) ?? this.#stored() ?? {};
  });

  /** The language the inputs resolve to, whether or not its strings have loaded. */
  readonly #wantedLanguage = computed(() => {
    const contentLanguages = this.#contentLanguages();
    return tmResolveLanguage({
      offered: this.#offered,
      bootLang: this.#bootLang(),
      tenant: contentLanguages && { preferred: this.#preferences().language, contentLanguages },
    });
  });

  /** The active language: the resolved one once its strings have loaded, the previous one (at first the boot record's) until then. */
  readonly #language = linkedSignal<{ readonly wanted: string; readonly loaded: boolean }, string>({
    source: () => ({ wanted: this.#wantedLanguage(), loaded: this.#complete(this.#wantedLanguage()) }),
    computation: ({ wanted, loaded }, previous) => (loaded ? wanted : (previous?.value ?? tmResolveLanguage({ offered: this.#offered, bootLang: this.#bootLang() }))),
  });

  /** The calendar code the inputs resolve to, whether or not its entry point has loaded. */
  readonly #wantedCalendar = computed(() =>
    tmResolveCalendarCode(this.#settings()?.calendars, this.#preferences().calendar),
  );

  /** The active calendar's code: the resolved one once it has loaded, the previous one (at first `gc`) until then. */
  readonly #calendarCode = linkedSignal<{ readonly wanted: string; readonly loaded: ReadonlyMap<string, TmCalendar> }, string>({
    source: () => ({ wanted: this.#wantedCalendar(), loaded: this.#loadedCalendars() }),
    computation: ({ wanted, loaded }, previous) => (loaded.has(wanted) ? wanted : (previous?.value ?? 'gc')),
  });

  /** The active language's metadata, or `undefined` before the Core chunk loads. */
  readonly #languageMetadata = computed(() =>
    this.#metadata.current()?.languages.find((language) => language.code === this.#language()),
  );

  /** The active language, such as `ar`. */
  readonly language: Signal<string> = this.#language.asReadonly();

  /** The active language's text direction. */
  readonly dir: Signal<'ltr' | 'rtl'> = computed(() => this.#definition(this.#language())?.dir ?? 'ltr');

  /** The region of the regional formats, such as `SA`; empty before the client metadata loads. */
  readonly region: Signal<string> = computed(() => {
    return tmResolveRegion(this.#languageMetadata(), [this.#preferences().region, this.#settings()?.region]) ?? '';
  });

  /** The digits of the regional formats; `null` for the region's default. */
  readonly digits: Signal<TmDigitStyle | null> = computed(
    () => (this.#preferences().digits as TmDigitStyle | undefined) ?? this.#settings()?.digits ?? null,
  );

  /**
   * The `Accept-Language` value of every request, such as `ar-SA-u-nu-latn`: the language, region and digits, never the
   * browser check's fallback. Internal: the HTTP layer reads it on every call.
   */
  readonly ɵacceptLanguage: Signal<string> = computed(() => {
    const language = this.#language();
    const region = this.region();
    return region === '' ? language : tmLocaleString(`${language}-${region}`, this.digits(), this.#languageMetadata()?.nativeDigits ?? null);
  });

  /** The locale to format with, after the browser check. */
  readonly #formatting = computed(() => {
    const metadata = this.#languageMetadata();
    // The region and the default language are known as soon as the active language's metadata is.
    return metadata
      ? tmFormattingLocale(metadata, this.region(), this.digits(), this.#metadata.current()!.languages[0])
      : { locale: this.ɵacceptLanguage(), fellBack: false };
  });

  /** The locale the app formats with, such as `ar-SA` or `ar-SA-u-nu-latn`. */
  readonly locale: Signal<string> = computed(() => this.#formatting().locale);

  /** The active calendar's code, such as `gc` or `uq`. */
  readonly calendarCode: Signal<string> = this.#calendarCode.asReadonly();

  /** The active display calendar. */
  readonly calendar: Signal<TmCalendar> = computed(
    // Only a calendar that has loaded becomes the active one.
    () => this.#loadedCalendars().get(this.#calendarCode())!,
  );

  /** Which name slot of a record the active language reads: its position among the tenant's content languages, else 1. */
  readonly contentSlot: Signal<1 | 2 | 3> = computed(() => tmContentSlot(this.#language(), this.#contentLanguages()));

  /** The display time zone: the user's in a tenant, else the tenant's; the browser's outside a tenant. */
  readonly timeZone: Signal<string> = computed(() => this.#preferences().timeZone ?? this.#settings()?.timeZone ?? this.#deviceZone());

  /** The browser's time zone, read again whenever the page shows. */
  readonly deviceTimeZone: Signal<string> = this.#deviceZone.asReadonly();

  /** The distribution's display name in the active language: its `Distribution_DisplayName`, else the build's. */
  readonly displayName: Signal<string> = computed(() =>
    this.ɵtext('Distribution_DisplayName', undefined, this.#metadata.current()?.distribution.displayName ?? '')(),
  );

  /** The languages the language switch offers here. */
  readonly languages: Signal<readonly TmLanguageDefinition[]> = computed(() =>
    tmSwitchLanguages(this.#offered, this.#language(), this.#contentLanguages()).map((code) => this.#definition(code)!),
  );

  /** The calendars the calendar switch offers here: the tenant's pair, or `gc` outside a tenant. */
  readonly calendars: Signal<readonly string[]> = computed(() => this.#settings()?.calendars ?? ['gc']);

  /** The locale write's state: `saving` from the first queued change, `saved` once it lands, `failed` after a refusal. */
  readonly localeSave: Signal<TmLocaleSave> = computed(() => this.#writer()?.state() ?? 'idle');

  /** Creates the service, which follows its inputs, the boot record and the page. */
  constructor() {
    const destroyRef = inject(DestroyRef);

    // --- Messages resolve again on a language switch and on every string load ---
    const languageChanges = this.#transloco.langChanges$.subscribe(this.#bump);
    const loads = this.#transloco.events$.subscribe((event) => {
      if (event.type === 'translationLoadSuccess') {
        // Transloco makes English its active language when another cannot load. The app keeps the one it is in.
        if (event.wasFailure) {
          this.#transloco.setActiveLang(untracked(this.#language));
        }
        this.#bump();
      }
    });

    // --- The loads of the features' code bring their strings along ---
    const forget = tmUseStringsLoader((features) => this.#use(features, (tables, language) => tables.load(language, features)) ?? null);

    // --- Another tab's language switch moves the boot record's language here too ---
    // Only a switch: another tab's settled preference also writes the boot
    // record, for that tab's next launch, and must not move this tab.
    const switches = this.#bus.messages.subscribe((message) => {
      if (message.type === 'l10n.switched' && typeof message.lang === 'string') {
        this.#bootLang.set(message.lang);
        // The user's latest pick is that one.
        this.#replace({ language: message.lang });
      }
    });

    // --- The device's zone, read again when the page shows: no browser event reports a change ---
    const host = inject(TM_API_HOST);
    const reread = (): void => this.#deviceZone.set(browserZone());
    const stops = [
      host.listen('document', 'visibilitychange', () => host.visible() && reread()),
      host.listen('window', 'pageshow', reread),
    ];
    destroyRef.onDestroy(() => {
      this.#destroyed = true;
      forget();
      languageChanges.unsubscribe();
      loads.unsubscribe();
      switches.unsubscribe();
      stops.forEach((stop) => stop());
    });

    // --- What the last document left is this one's alone, whatever becomes of it: a later one, or a copy of the tab, has none ---
    tmWriteItem(this.#tab, TM_SWITCH_KEY, null);

    // --- What the inputs resolve to loads when it is missing; the switch follows the load ---
    effect(() => {
      const language = this.#wantedLanguage();
      untracked(() => void this.ɵloadLanguage(language).catch((error: unknown) => this.#report(error, 'strings')));
    });
    effect(() => {
      const code = this.#wantedCalendar();
      untracked(() => void this.#loadCalendar(code).catch(() => undefined));
    });

    // --- A choice the stored value moved from under no longer stands, and is forgotten ---
    effect(() => {
      const writer = this.#writer();
      const stored = this.#stored();
      if (writer && stored) {
        // Only a tenant has stored preferences.
        untracked(() => writer.release(this.#tenantId()!, stored));
      }
    });

    // --- The document, Transloco and the boot record follow the active language ---
    // The boot record follows whatever settles the language, a switch here
    // or a preference adopted from another device, so the next warm launch
    // starts in it. Other tabs follow only a switch, which the bus carries.
    effect(() => {
      const language = this.#language();
      const dir = this.dir();
      untracked(() => this.#applyDocument(language, dir));
    });

    // --- Telemetry: the locale's changes, and a browser that lacks the locale ---
    // Entering another tenant takes its formats; only a change within one place is a change.
    let previous: { readonly locale: string; readonly tenantId: number | null } | null = null;
    effect(() => {
      const { locale, fellBack } = this.#formatting();
      const language = this.#language();
      const tenantId = this.#tenantId();
      untracked(() => {
        if (previous?.tenantId === tenantId) {
          this.#changed('tm.l10n.locale-changed', previous.locale, locale);
        }
        previous = { locale, tenantId };
        if (fellBack && !this.#fellBack.has(language)) {
          this.#fellBack.add(language);
          this.#telemetry.event('tm.l10n.locale-fallback', { language });
        }
      });
    });
  }

  /**
   * Switches the language: its strings load, then the language, the
   * direction, the locale and the content slot switch in one pass, the boot
   * record keeps it and, in a tenant, the locale write saves it.
   *
   * @param code - The language, one of {@link TmLocalization.languages}.
   * @throws Error in development when the language is not offered here.
   */
  setLanguage(code: string): void {
    this.setLocale({ language: code });
  }

  /**
   * Switches the calendar: its entry point loads, then every date switches
   * in one pass and, in a tenant, the locale write saves it.
   *
   * @param code - The calendar, one of {@link TmLocalization.calendars}.
   * @throws Error in development when the calendar is not offered here.
   */
  setCalendar(code: string): void {
    this.setLocale({ calendar: code });
  }

  /**
   * Applies a change of the language and regional formats: what it needs
   * loads, then every member switches in one pass and, in a tenant, the
   * locale write saves the members it carries. A member set to `null`
   * returns to the tenant's default. Outside a tenant only the language
   * applies. When what it needs cannot load, nothing switches: the document
   * loads again once, into the change, where that may help and loses
   * nothing, and otherwise a toast says so and offers Try again.
   *
   * Several members are one change. While it has not applied, a later change
   * of any of them takes the place of the whole, so members that do not
   * belong together go in calls of their own.
   *
   * @param change - The members to change.
   * @throws Error in development when the language or the calendar is not offered here.
   */
  setLocale(change: TmLocaleChange): void {
    this.#make(this.#pick(change));
  }

  /**
   * A platform or server message in the active language, else in English,
   * with its parameters formatted in the active locale, calendar and zone,
   * and no bidi control character. A key missing everywhere gives the
   * fallback, else the key itself, with a development warning. Internal:
   * the platform's own views and the server text read it.
   *
   * @param key - The key, such as `tm.errors.offline.title` or `Problem_forbidden`.
   * @param params - The message's parameters.
   * @param fallback - The text when no loaded strings hold the key.
   * @returns The message, which follows the language and the formats.
   */
  ɵtext(key: string, params?: Readonly<Record<string, unknown>>, fallback?: string): Signal<string> {
    return computed(() => {
      this.#version();
      // The message's numbers and dates format in the locale, calendar and
      // zone, which switch apart from the language.
      this.locale();
      this.calendar();
      this.timeZone();
      // A text whose feature's strings are on their way is neither its key nor its English, nor empty: it may be the
      // only name of a control.
      const language = this.#language();
      if (this.#tables?.loading(language, key)) {
        return '…';
      }
      const text = this.#transloco.translate<string>(key, { ...this.#context(), ...params });
      // A text the same as its key is the translator's echo of a missing
      // key, unless a table holds it: the English for `Name` is `Name`.
      if (typeof text === 'string' && text !== '' && (text !== key || this.ɵhas(key))) {
        return tmStripBidiControls(text);
      }
      if (fallback !== undefined) {
        return fallback;
      }
      if (typeof ngDevMode !== 'undefined' && ngDevMode && this.#injector.get(TM_DEV_MODE)() && !this.#missing.has(key)) {
        this.#missing.add(key);
        console.warn(`No message has the key "${key}" in "${untracked(this.#language)}" or in English.`);
      }
      return key;
    });
  }

  /**
   * Whether the active language's strings or English's hold a key.
   * Internal: the server text reads it.
   *
   * @param key - The key.
   * @returns Whether a message exists.
   */
  ɵhas(key: string): boolean {
    this.#version();
    return [this.#language(), 'en'].some((language) => !!(this.#transloco.getTranslation(language) as Readonly<Record<string, unknown>>)[key]);
  }

  /**
   * Merges an entry point's English strings into the platform's under
   * `tm.<scope>` (`'value'` serves `'tm.value.none'`), so strings that only a
   * lazily loaded entry point reads ship with it rather than with the
   * first frame. They resolve and format exactly as the platform's own: a
   * language's table that holds the key wins, and the registered English is
   * the fallback. A scope registers once; it must be the entry point's own.
   * Internal to the platform's entry points.
   *
   * @param scope - The scope under `tm`.
   * @param strings - The scope's English strings.
   */
  ɵregisterStrings(scope: string, strings: TmStringTree): void {
    const use = `tm.${scope}`;
    if (!this.#uses.has(use)) {
      // The code may have come by a load that named no feature, so its strings may only start to load now.
      this.#use([use], (tables, language) => tables.register(language, use));
      // Put under what English holds already, a distribution's own wording, without re-publishing the language; the
      // version bump re-resolves every message instead.
      const held = this.#transloco.getTranslation('en');
      this.#transloco.setTranslation({ tm: { [scope]: strings }, ...held }, 'en', { merge: false, emitChange: false });
      this.#bump();
    }
  }

  /**
   * Loads what the inputs resolve to, the language's strings and the
   * calendar's entry point, once the store's boot step has filled the launch
   * documents. Internal: the startup sequence awaits it before the first
   * render, so a cached calendar or language never flashes another first.
   * The changes the tab's last document left are made before that. A load
   * that fails leaves the boot language or `gc` in place. An app torn down
   * before its launch documents arrived loads nothing. When both are in
   * memory already it returns `null`, so the route host can create a page in
   * the render it starts in.
   *
   * @returns A promise that settles once both loads have, or `null` when nothing is left to load or the app was torn down.
   */
  ɵready(): Promise<unknown> | null {
    // A torn-down app reads none of its signals: their sources reach its destroyed injector.
    if (this.#destroyed) {
      return null;
    }
    const left = this.#left.splice(0);
    if (left.length > 0) {
      // Another tab's switch, or a change made here, may have replaced one meanwhile. Those of another place, or
      // another user, end without a word.
      left.forEach((pick) => this.ɵopen().includes(pick) && this.#make(pick));
      return this.#applying.then(() => this.ɵready());
    }
    const language = this.#wantedLanguage();
    const calendar = this.#wantedCalendar();
    // Once the language is the active one, each page's own load waits for its feature's strings.
    if (this.#loadedLanguages().has(language) && this.#language() === language && this.#calendarCode() === calendar) {
      return null;
    }
    const asked = performance.now();
    const lost = (error: unknown): void => this.#lost(error, asked);
    return Promise.all([this.ɵloadLanguage(language).catch(lost), this.#loadCalendar(calendar).catch(lost)]);
  }

  /** A change of the user's, made here, unless the tab's last document left it, made at `left`. */
  #pick(change: TmLocaleChange, left?: string): TmLocalePick {
    const pick: TmLocalePick = {
      change,
      at: left ?? this.#place(),
      replay: !!left,
      wanted: () => this.ɵopen().includes(pick) && this.#place() === pick.at,
      // JSON leaves the functions out.
      keep: () => tmWriteItem(this.#tab, TM_SWITCH_KEY, { open: this.ɵopen().filter((open) => open.wanted()) }),
    };
    return pick;
  }

  /** Closes the open changes of the fields a later change is of, and opens that one if it was made in this tab. */
  #replace(change: TmLocaleChange, ...by: readonly TmLocalePick[]): void {
    const fields = fieldsOf(change);
    this.ɵopen.update((open) => [...open.filter((pick) => !fieldsOf(pick.change).some((field) => fields.includes(field))), ...by]);
  }

  /**
   * Makes a change, after those made before it. A language or a calendar not offered here is a development error,
   * and nothing comes of it, as of one the last document left that is offered no more. A tenant's calendars are not
   * known before its settings, so any may be picked until then; the tenant's own shows if it does not have that one.
   */
  #make(pick: TmLocalePick): void {
    const { change } = pick;
    const { language, calendar } = change;
    const refused =
      (language && !this.languages().includes(this.#definition(language)!)) || (calendar && this.#settings() && !this.calendars().includes(calendar));
    // The build folds ngDevMode away, and the message with it. Outside a tenant, a calendar not offered loads for nothing there.
    if (
      typeof ngDevMode !== 'undefined' &&
      ngDevMode &&
      (refused || (calendar && this.#tenantId() === null && !this.calendars().includes(calendar))) &&
      !pick.replay &&
      this.#injector.get(TM_DEV_MODE)()
    ) {
      const languages = this.languages().map(({ code }) => code);
      const [what, code, offered] =
        language && !languages.includes(language) ? ['language', language, languages] : ['calendar', calendar, this.calendars()];
      throw new Error(`TmLocalization: the ${what} "${code}" is not offered here; offer one of ${offered.join(', ')}.`);
    }
    this.#replace(change, pick);
    // A reload already on its way takes the change over.
    if (tmReadItem(this.#tab, TM_SWITCH_KEY)) {
      pick.keep();
    }
    this.#applying = this.#applying
      // One made in another place, or that waited behind another while the user left this one, is not for the place now shown.
      .then(() => (!refused && this.#place() === pick.at ? this.#apply(change) : undefined))
      .then(
        () => this.ɵopen.update((open) => open.filter((other) => other !== pick)),
        (error: unknown) => {
          this.#report(error, 'switch');
          this.ɵfailures.update((count) => count + 1);
          this.#lost(error, pick);
        },
      );
  }

  /** Applies a change: the loads, then every member in one pass, then the boot record and the write. */
  async #apply(change: TmLocaleChange): Promise<void> {
    this.#forgetLost();
    const tenantId = this.#tenantId();

    // --- 1. Load: nothing changes until the language's strings, the calendar and the writer arrive ---
    // `null` returns to the tenant's default, its first language or calendar. The language is empty while that one is not
    // known, or is not offered: naming none has the settings, or the distribution's default, decide.
    const language = change.language === null ? (tmOfferedLanguage(this.#offered, this.#contentLanguages()?.[0]) ?? '') : change.language;
    const calendar = change.calendar === null ? this.calendars()[0] : change.calendar;
    const members = membersOf(change);
    const [writer] = await Promise.all([
      tenantId !== null && members.length > 0 && this.#loadWriter(),
      language && this.ɵloadLanguage(language),
      calendar && this.#loadCalendar(calendar),
    ]);
    // A feature first used while the others loaded is part of what switches.
    if (language) {
      await this.ɵloadLanguage(language);
    }
    if (this.#destroyed) {
      return;
    }
    if (tmReadItem(this.#tab, TM_SWITCH_KEY)) {
      // The document is reloading, and the next one makes the change.
      return TM_NEVER;
    }

    // --- 2. Apply, in one pass: the members, then the document, Transloco and the boot record ---
    const fromLanguage = this.#language();
    const fromCalendar = this.#calendarCode();
    if (language !== undefined) {
      this.#bootLang.set(language);
    }
    if (writer) {
      // The queue makes each member's latest choice, which stands over the stored one at once, or once it arrives.
      writer.queue(tenantId!, Object.fromEntries(members) as TmLocaleQueue, this.#stored());
      this.#writer.set(writer);
    }
    this.#applyDocument(this.#language(), this.dir());

    // --- 3. Save: the other tabs keep the language; the locale write saves the members ---
    if (language) {
      this.#bus.post({ type: 'l10n.switched', lang: this.#language() });
    }
    this.#changed('tm.l10n.language-changed', fromLanguage, this.#language());
    this.#changed('tm.l10n.calendar-changed', fromCalendar, this.#calendarCode());
  }

  /** Reports a member that moved. */
  #changed(event: string, from: string, to: string): void {
    if (from !== to) {
      this.#telemetry.event(event, { from, to });
    }
  }

  /** Records an error of the service's own loads. One that comes after the app's end has no telemetry to tell. */
  #report(error: unknown, where: 'strings' | 'switch'): void {
    if (!this.#destroyed) {
      this.#telemetry.error(error, { where: `tm.l10n.${where}` });
    }
  }

  /**
   * Recovers from a load that failed, or tells the user of a pick that did. A load nobody picked passes when it was
   * asked for. Without the code for it, a pick gets what any press gets.
   */
  #lost(error: unknown, cause: TmLocalePick | number): void {
    if (!this.#destroyed) {
      TM_SWITCH_FAILURE.load()
        .then(
          ({ tmSwitchFailure }) => tmSwitchFailure(this.#injector, error, cause),
          (lost: unknown) => typeof cause !== 'number' && tmPressFailure(this.#injector, lost, cause),
        )
        // The app may have ended meanwhile, and its injector answers no more.
        .catch((failure: unknown) => this.#report(failure, 'switch'));
    }
  }

  /** The user and the tenant the app is in: a pick is for the place it was made in alone. */
  #place(): string {
    return `${this.#store.boot.read().sub}/${this.#tenantId()}`;
  }

  /** Points Transloco, `<html lang dir>` and the boot record at a language. */
  #applyDocument(language: string, dir: 'ltr' | 'rtl'): void {
    if (this.#transloco.getActiveLang() !== language) {
      this.#transloco.setActiveLang(language);
    }
    this.#tables?.entered(language);
    this.#root.lang = language;
    this.#root.dir = dir;
    const record = this.#store.boot.read();
    if (record.lang !== language || record.dir !== dir) {
      this.#store.boot.patch({ lang: language, dir });
    }
  }

  /** Has the languages that are not active ask again for the tables they lost, in a switch that failed too, before one is entered. */
  #forgetLost(): void {
    this.#tables?.entered(untracked(this.#language));
  }

  /** Whether a language is ready to show: its shared strings have loaded, and those of every feature in use have or cannot. */
  #complete(code: string): boolean {
    return this.#loadedLanguages().has(code) && !this.#tables?.lacks(code);
  }

  /**
   * Loads what a language's strings lack; a failed load is tried again on
   * the next call. Internal: the startup sequence loads the boot language
   * and English before the first render.
   *
   * @param code - The language.
   * @returns A promise that settles once the strings have loaded.
   */
  ɵloadLanguage(code: string): Promise<void> {
    if (this.#complete(code)) {
      return Promise.resolve();
    }
    return this.#once(`language:${code}`, async () => {
      this.#forgetLost();
      // Transloco answers any failure with an error of its own, which hides that a chunk was lost, and may do so
      // first. The tables' own load, shared with Transloco's, fails with the browser's error, which the callers go
      // by, so Transloco's waits for it.
      const definitions = [code, 'en'].map((language) => this.#definition(language));
      const strings = Promise.all(definitions.map((definition) => definition?.strings?.()));
      await Promise.all([
        strings,
        firstValueFrom(this.#transloco.load(code)).catch((error: unknown) => strings.then(() => Promise.reject(error))),
        definitions.some((definition) => definition?.featureStrings) &&
          this.#loadTables().then(({ tmFeatureTables }) => {
            this.#tables ??= tmFeatureTables(
              this.#config.languages,
              this.#uses,
              this.#transloco,
              this.#bump,
              (error) => this.#report(error, 'strings'),
              typeof ngDevMode !== 'undefined' && !!ngDevMode && this.#injector.get(TM_DEV_MODE)(),
            );
            return this.#tables.prepare(code);
          }),
      ]);
      // A feature first used meanwhile, by a click during a switch, joins the language before it can become the active one.
      while (this.#tables?.lacks(code)) {
        await this.#tables.prepare(code);
      }
      // Loading a language other than English loads English beside it, as its fallback.
      this.#loadedLanguages.update((loaded) => new Set(loaded).add(code).add('en'));
    });
  }

  /** Counts strings as in use, then loads what the active language lacks of them, once any language loads by feature. */
  #use<T>(uses: readonly string[], load: (tables: TmFeatureTables, language: string) => T): T | undefined {
    // A language whose strings have just loaded becomes the active one before the use counts against it.
    const language = this.#tables && untracked(this.#language);
    uses.forEach((use) => this.#uses.add(use));
    return language ? load(this.#tables!, language) : undefined;
  }

  /** Loads a calendar once; a failed load is tried again on the next call. */
  #loadCalendar(code: string): Promise<void> {
    if (this.#loadedCalendars().has(code)) {
      return Promise.resolve();
    }
    const load = this.#config.calendars?.find((calendar) => calendar.code === code)?.load ?? CALENDAR_LOADERS[code];
    return this.#once(`calendar:${code}`, async () => {
      if (!load) {
        // The advice is for whoever configures the app, so a production build drops it.
        const advice = typeof ngDevMode !== 'undefined' && ngDevMode ? "; register it in the app configuration's calendars" : '';
        throw new Error(`No calendar has the code "${code}"${advice}.`);
      }
      const calendar = await load();
      this.#loadedCalendars.update((loaded) => new Map(loaded).set(code, calendar));
    });
  }

  /** Runs a load once at a time per key. */
  #once(key: string, load: () => Promise<void>): Promise<void> {
    const promise = this.#loads.get(key) ?? load().finally(() => this.#loads.delete(key));
    this.#loads.set(key, promise);
    return promise;
  }

  /** The definition of an offered language. */
  #definition(code: string): TmLanguageDefinition | undefined {
    return this.#config.languages.find((language) => language.code === code);
  }
}
