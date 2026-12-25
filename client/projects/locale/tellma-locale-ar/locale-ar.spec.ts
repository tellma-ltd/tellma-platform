// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Component, computed, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslocoService } from '@jsverse/transloco';
import { email, form, FormField, minLength, required } from '@angular/forms/signals';

import type { TmStringsFeature, TmStringTree } from '@tellma/core';
import {
  provideTellmaUi,
  TM_UI_MESSAGE_CONTEXT,
  TM_UI_STRINGS_EN,
  TM_UI_TRANSLATE,
  TmL10n,
} from '@tellma/core-ui';
import { TmFormField } from '@tellma/core-ui/form-field';
import { TmInput } from '@tellma/core-ui/input';
import { TM_CHART_STRINGS_EN } from '@tellma/core-ui/chart';
import { TM_DATE_POPUP_STRINGS_EN } from '@tellma/core-ui/date-picker';
import { ɵTM_GRID_DEFERRED } from '@tellma/core-ui/grid';
import { TM_PIVOT_STRINGS_EN } from '@tellma/core-ui/pivot';
import { TM_TILES_TREE_STRINGS_EN } from '@tellma/core-ui/tiles-tree';

import { provideTellmaLocaleAr } from './provide-tellma-locale-ar';
import { TM_STRINGS_AR } from '@tellma/locale-ar/platform-strings';
import { TM_QUERYEX_STRINGS_AR } from '@tellma/locale-ar/queryex-strings';
import { TM_SEARCH_STRINGS_AR } from '@tellma/locale-ar/search-strings';
import { TM_SHELL_STRINGS_AR } from '@tellma/locale-ar/shell-strings';
import { TM_PINS_STRINGS_AR } from '@tellma/locale-ar/pins-strings';
import { TM_DETAILS_STRINGS_AR } from '@tellma/locale-ar/details-strings';
import { TM_DASHBOARD_EDITOR_STRINGS_AR } from '@tellma/locale-ar/dashboard-editor-strings';
import { TM_DASHBOARDS_STRINGS_AR } from '@tellma/locale-ar/dashboards-strings';
import { TM_REPORTS_STRINGS_AR } from '@tellma/locale-ar/reports-strings';
import { TM_STUDIO_STRINGS_AR } from '@tellma/locale-ar/studio-strings';
import { TM_SUPPORT_STRINGS_AR } from '@tellma/locale-ar/support-strings';
import { TM_ATTENTION_STRINGS_AR } from '@tellma/locale-ar/attention-strings';
import { TM_ADMIN_STRINGS_AR } from '@tellma/locale-ar/admin-strings';
import { TM_LOCALE_AR_STRINGS } from '@tellma/locale-ar/strings';
import { tmArabic } from './tm-arabic';

@Component({
  imports: [TmInput, TmFormField, FormField],
  template: `
    <tm-form-field label="Email">
      <input tmInput [formField]="f.email" />
    </tm-form-field>
  `,
})
class Host {
  readonly translate = inject(TM_UI_TRANSLATE);
  readonly transloco = inject(TranslocoService);
  readonly model = signal({ email: '' });
  readonly f = form(this.model, (p) => {
    required(p.email);
    email(p.email);
    minLength(p.email, 5);
  });
}

async function setup(withPack: boolean) {
  TestBed.configureTestingModule({
    providers: withPack
      ? [provideTellmaUi(), provideTellmaLocaleAr()]
      : // 'ar' nominated as a tenant locale, pack NOT installed.
        [provideTellmaUi({ availableLangs: ['en', 'ar'] })],
  });
  const fixture = TestBed.createComponent(Host);
  await fixture.whenStable();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await fixture.whenStable();
  return fixture;
}

async function settle(fixture: { whenStable(): Promise<unknown> }) {
  await new Promise((resolve) => setTimeout(resolve, 20));
  await fixture.whenStable();
}

async function touchEmail(fixture: ReturnType<typeof TestBed.createComponent<Host>>) {
  const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
  input.focus();
  input.blur();
  await fixture.whenStable();
}

function errorText(fixture: ReturnType<typeof TestBed.createComponent<Host>>): string {
  return (
    (fixture.nativeElement.querySelector('.tm-form-field__error') as HTMLElement).textContent ??
    ''
  ).trim();
}

/** Every leaf key path of a nested string table, sorted. */
function keyPaths(node: unknown, prefix = ''): string[] {
  if (typeof node === 'string') {
    return [prefix];
  }
  if (node === null || typeof node !== 'object') {
    return [`${prefix}<invalid>`];
  }
  return Object.entries(node)
    .flatMap(([key, value]) => keyPaths(value, prefix === '' ? key : `${prefix}.${key}`))
    .sort();
}

/** The message at a leaf key path ('' when the path holds no string). */
function messageAt(table: unknown, path: string): string {
  let node: unknown = table;
  for (const part of path.split('.')) {
    if (node === null || typeof node !== 'object') {
      return '';
    }
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : '';
}

/** Index of the `}` closing the `{` at `open`; throws when unbalanced. */
function closingBrace(message: string, open: number): number {
  let depth = 0;
  for (let i = open; i < message.length; i += 1) {
    if (message[i] === '{') {
      depth += 1;
    } else if (message[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
  }
  throw new Error(`unbalanced braces in "${message}"`);
}

/** Splits a placeholder body on its top-level commas, into at most 3 parts. */
function splitBody(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length && parts.length < 2; i += 1) {
    if (body[i] === '{') {
      depth += 1;
    } else if (body[i] === '}') {
      depth -= 1;
    } else if (body[i] === ',' && depth === 0) {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(body.slice(start));
  return parts.map((part) => part.trim());
}

/** The ICU argument types whose remainder is a list of sub-MESSAGES. */
const BRANCHING_TYPES = new Set(['plural', 'selectordinal', 'select']);

/**
 * Every ICU argument a message references (name -> type, '' when plain),
 * arms included. Structural rather than a regex, because a regex cannot tell
 * the placeholder `{count}` from the sub-message `{Nothing}` in
 * `{cells, plural, =0 {Nothing} other {# cells}}` — only the nesting can.
 */
function icuArguments(message: string, into = new Map<string, string>()): Map<string, string> {
  for (let i = 0; i < message.length; i += 1) {
    if (message[i] !== '{') {
      continue;
    }
    const close = closingBrace(message, i);
    const [name, type = '', arms = ''] = splitBody(message.slice(i + 1, close));
    into.set(name, type);
    if (BRANCHING_TYPES.has(type)) {
      for (let j = 0; j < arms.length; j += 1) {
        if (arms[j] === '{') {
          const armClose = closingBrace(arms, j);
          icuArguments(arms.slice(j + 1, armClose), into);
          j = armClose;
        }
      }
    }
    i = close;
  }
  return into;
}

/** A type-appropriate value per argument, enough to render any arm. */
function sampleParams(args: Map<string, string>): Record<string, unknown> {
  const params: Record<string, unknown> = {};
  for (const [name, type] of args) {
    if (type === 'plural' || type === 'selectordinal' || type === 'number') {
      params[name] = 5; // a plural picks its arm from a number
    } else if (type === 'date' || type === 'time') {
      params[name] = new Date(0);
    } else if (type === 'select') {
      params[name] = 'other'; // the arm every select must define
    } else {
      params[name] = 'x';
    }
  }
  return params;
}

/**
 * Arguments the SESSION supplies rather than the caller (TM_UI_MESSAGE_CONTEXT
 * — Arabic imperatives conjugate for the addressee), so Arabic may branch on
 * them where English, being uninflected, has no placeholder at all.
 */
const AMBIENT_ARGS = new Set(['gender']);

/**
 * Every built-in English string: the core table and the tables entry points
 * register beside it, the grid's recovery's from the chunk that holds it.
 */
async function builtInEnglish(): Promise<Record<string, unknown>> {
  const { recoveryStrings } = await TestBed.inject(ɵTM_GRID_DEFERRED)();
  return {
    ...TM_UI_STRINGS_EN,
    pivot: TM_PIVOT_STRINGS_EN,
    tilesTree: TM_TILES_TREE_STRINGS_EN,
    chart: TM_CHART_STRINGS_EN,
    datePopup: TM_DATE_POPUP_STRINGS_EN,
    gridRecovery: await recoveryStrings(),
  };
}

describe('EN↔AR string parity (DoD 18)', () => {
  it('the Arabic pack covers exactly the built-in English key set', async () => {
    // A key missing from AR silently falls back to English mid-sentence;
    // a key missing from EN is dead weight the fallback path can't serve.
    expect(keyPaths(TM_LOCALE_AR_STRINGS)).toEqual(keyPaths(await builtInEnglish()));
  });

  it('the Arabic message of each key takes exactly the English arguments', async () => {
    // Matching key paths are not matching MESSAGES: a caller passes the
    // params English asks for, so an argument AR drops silently deletes a
    // number from the sentence, and one AR invents renders as empty text.
    const table = await builtInEnglish();
    const dropped: string[] = [];
    const invented: string[] = [];
    for (const path of keyPaths(table)) {
      const english = icuArguments(messageAt(table, path));
      const arabic = icuArguments(messageAt(TM_LOCALE_AR_STRINGS, path));
      for (const name of english.keys()) {
        if (!arabic.has(name)) {
          dropped.push(`${path}: {${name}}`);
        }
      }
      for (const name of arabic.keys()) {
        if (!english.has(name) && !AMBIENT_ARGS.has(name)) {
          invented.push(`${path}: {${name}}`);
        }
      }
    }
    expect(dropped).toEqual([]);
    expect(invented).toEqual([]);
  });

});

describe('@tellma/locale-ar (DoD 13)', () => {
  it('WITH the pack: Arabic locale renders Arabic library strings', async () => {
    const fixture = await setup(true);
    const host = fixture.componentInstance;

    host.transloco.setActiveLang('ar');
    await settle(fixture);
    await touchEmail(fixture);
    await settle(fixture);

    expect(errorText(fixture)).toBe('هذا الحقل مطلوب');
  });

  it('WITH the pack: ICU Arabic plural categories interpolate', async () => {
    const fixture = await setup(true);
    const host = fixture.componentInstance;
    host.transloco.setActiveLang('ar');
    await settle(fixture);

    const two = host.translate('errors.minLength', { minLength: 2 });
    const few = host.translate('errors.minLength', { minLength: 5 });
    const many = host.translate('errors.minLength', { minLength: 11 });
    const other = host.translate('errors.minLength', { minLength: 100 });
    await settle(fixture);
    expect(two()).toBe('أدخل حرفين على الأقل'); // the Arabic dual
    expect(few()).toBe('أدخل 5 أحرف على الأقل'); // 3-10 broken plural
    expect(many()).toBe('أدخل 11 حرفا على الأقل'); // 11-99 singular accusative
    expect(other()).toBe('أدخل 100 حرف على الأقل'); // 100+ singular
  });

  it('EVERY Arabic message compiles and renders', async () => {
    const fixture = await setup(true);
    const host = fixture.componentInstance;
    host.transloco.setActiveLang('ar');
    await settle(fixture);

    // The four tests above pin four messages; malformed ICU anywhere else
    // would render as its raw source (with a development warning) in
    // whichever component happens to show that string. Reading each signal
    // runs the real transpiler.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const broken: string[] = [];
    for (const path of keyPaths(TM_LOCALE_AR_STRINGS)) {
      const message = messageAt(TM_LOCALE_AR_STRINGS, path);
      const rendered = host.translate(path, sampleParams(icuArguments(message)))();
      if (rendered === '') {
        broken.push(`${path}: rendered empty`);
      } else if (/[{}]/.test(rendered)) {
        broken.push(`${path}: rendered unresolved syntax: ${rendered}`);
      }
    }
    const malformed = warn.mock.calls.filter(([text]) => String(text).includes('Malformed'));
    warn.mockRestore();
    expect(broken).toEqual([]);
    expect(malformed).toEqual([]);
  });

  it('the ambient gender context conjugates the imperative', async () => {
    const gender = signal<Record<string, unknown>>({ gender: 'female' });
    TestBed.configureTestingModule({
      providers: [
        provideTellmaUi(),
        provideTellmaLocaleAr(),
        { provide: TM_UI_MESSAGE_CONTEXT, useValue: gender.asReadonly() },
      ],
    });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const host = fixture.componentInstance;
    host.transloco.setActiveLang('ar');
    await settle(fixture);

    const text = host.translate('errors.minLength', { minLength: 2 });
    const placeholder = host.translate('select.placeholder');
    expect(text()).toBe('أدخلي حرفين على الأقل'); // feminine imperative
    expect(placeholder()).toBe('حددي خيارا');

    gender.set({ gender: 'other' });
    expect(text()).toBe('أدخل حرفين على الأقل'); // live re-render on switch
  });

  it('WITH the pack: a quarter is written through the Arabic pattern, live on a switch', async () => {
    const fixture = await setup(true);
    const host = fixture.componentInstance;
    const l10n = TestBed.inject(TmL10n);
    const quarter = computed(() => l10n.formatDate('2026-11-02', { dateStyle: 'quarter' }));
    expect(quarter()).toBe('Q4 2026');

    host.transloco.setActiveLang('ar');
    await settle(fixture);
    // Bare `ar` formats with Latin digits; the words are the pack's.
    expect(quarter()).toBe('الربع 4 2026');
    expect(l10n.formatDateTime('2026-11-02T09:00:00Z', { dateStyle: 'quarter' })).toBe(
      'الربع 4 2026',
    );

    host.transloco.setActiveLang('en');
    await settle(fixture);
    expect(quarter()).toBe('Q4 2026');
  });

  it('WITHOUT the pack: the same keys fall back to ENGLISH — never a raw key', async () => {
    const fixture = await setup(false);
    const host = fixture.componentInstance;

    host.transloco.setActiveLang('ar');
    await settle(fixture);
    await touchEmail(fixture);
    await settle(fixture);

    expect(errorText(fixture)).toBe('This field is required');
  });

  it('switching the locale at runtime re-renders ALREADY-VISIBLE error text', async () => {
    const fixture = await setup(true);
    const host = fixture.componentInstance;

    await touchEmail(fixture);
    await settle(fixture);
    expect(errorText(fixture)).toBe('This field is required'); // English visible

    host.transloco.setActiveLang('ar');
    await settle(fixture);
    expect(errorText(fixture)).toBe('هذا الحقل مطلوب'); // SAME error, re-rendered

    host.transloco.setActiveLang('en');
    await settle(fixture);
    expect(errorText(fixture)).toBe('This field is required');
  });
});

describe("the Queryex tools' Arabic plurals", () => {
  it('words the problem and field counts in each Arabic plural form', async () => {
    const fixture = await setup(true);
    const host = fixture.componentInstance;
    host.transloco.setActiveLang('ar');
    await settle(fixture);
    host.transloco.setTranslation({ tm: TM_QUERYEX_STRINGS_AR }, 'ar', { merge: true });
    const text = (key: string, params: Record<string, unknown>): string =>
      host.transloco.translate<string>(key, params, 'ar').replace(/[\u2066-\u2069\u200e\u200f]/g, '');

    const counts = [1, 2, 3, 11, 100];
    expect(counts.map((count) => text('tm.queryex.problems', { count }))).toEqual(['مشكلة واحدة', 'مشكلتان', '3 مشكلات', '11 مشكلة', '100 مشكلة']);
    expect(counts.map((count) => text('tm.pathPicker.count', { count }))).toEqual(['حقل واحد', 'حقلان', '3 حقول', '11 حقلًا', '100 حقل']);
  });
});

describe("the platform's Arabic plurals", () => {
  it('words the entity actions’ counts in each Arabic plural form', async () => {
    const fixture = await setup(true);
    const host = fixture.componentInstance;
    host.transloco.setActiveLang('ar');
    await settle(fixture);
    // The platform's table, merged under `tm` as the app merges it on Arabic's first use.
    host.transloco.setTranslation({ tm: TM_STRINGS_AR }, 'ar', { merge: true });
    // The platform strips the bidi isolates the formatter puts around arguments.
    const text = (key: string, params: Record<string, unknown>): string =>
      host.transloco.translate<string>(key, params, 'ar').replace(/[\u2066-\u2069\u200e\u200f]/g, '');

    const counts = [1, 2, 3, 11, 100];
    expect(counts.map((n) => text('tm.entity.confirmAction', { action: 'أرشفة', n }))).toEqual([
      'هل تريد تنفيذ «أرشفة» على هذا العنصر؟',
      'هل تريد تنفيذ «أرشفة» على العنصرين؟',
      'هل تريد تنفيذ «أرشفة» على 3 عناصر؟',
      'هل تريد تنفيذ «أرشفة» على 11 عنصرًا؟',
      'هل تريد تنفيذ «أرشفة» على 100 عنصر؟',
    ]);
    expect(counts.map((n) => text('tm.confirmations.skip', { n }))).toEqual([
      'المتابعة دون هذا العنصر',
      'المتابعة دون هذين العنصرين',
      'المتابعة دون هذه العناصر الـ3',
      'المتابعة دون هذه العناصر الـ11',
      'المتابعة دون هذه العناصر الـ100',
    ]);
    expect(counts.map((n) => text('tm.confirmations.more', { n }))).toEqual([
      'وعنصر آخر',
      'وعنصران آخران',
      'و3 عناصر أخرى',
      'و11 عنصرًا آخر',
      'و100 عنصر آخر',
    ]);
  });
});

describe('tmArabic', () => {
  /** Each feature's table, by the feature it loads with. */
  const FEATURES: Readonly<Record<TmStringsFeature, TmStringTree>> = {
    details: TM_DETAILS_STRINGS_AR,
    dashboards: TM_DASHBOARDS_STRINGS_AR,
    dashboardEditor: TM_DASHBOARD_EDITOR_STRINGS_AR,
    reports: TM_REPORTS_STRINGS_AR,
    studio: TM_STUDIO_STRINGS_AR,
    queryex: TM_QUERYEX_STRINGS_AR,
    search: TM_SEARCH_STRINGS_AR,
    support: TM_SUPPORT_STRINGS_AR,
    attention: TM_ATTENTION_STRINGS_AR,
    admin: TM_ADMIN_STRINGS_AR,
  };

  it("loads the platform's table, the shell's, the pinned bar's and the component library's with the language, and no feature's", async () => {
    const arabic = tmArabic();
    expect(arabic).toMatchObject({ code: 'ar', dir: 'rtl' });
    await expect(arabic.strings!()).resolves.toEqual({
      tm: { ...TM_STRINGS_AR, ...TM_SHELL_STRINGS_AR, ...TM_PINS_STRINGS_AR },
      tmUi: TM_LOCALE_AR_STRINGS,
    });
  });

  it("loads each feature's table by its own loader", async () => {
    const parts = tmArabic().featureStrings!;
    expect(Object.keys(parts).sort()).toEqual(Object.keys(FEATURES).sort());
    for (const [feature, tm] of Object.entries(FEATURES) as [TmStringsFeature, TmStringTree][]) {
      await expect(parts[feature]!(), feature).resolves.toEqual({ tm });
    }
  });

  it('holds every key once, across all of its tables', () => {
    // The shared tables merge under `tm` one scope deep, so a scope in two of them would lose one side.
    const scopes = [TM_STRINGS_AR, TM_SHELL_STRINGS_AR, TM_PINS_STRINGS_AR].flatMap((table) => Object.keys(table));
    expect(scopes.filter((scope, index) => scopes.indexOf(scope) !== index)).toEqual([]);
    const keys = [TM_STRINGS_AR, TM_SHELL_STRINGS_AR, TM_PINS_STRINGS_AR, ...Object.values(FEATURES)].flatMap((table) => keyPaths(table));
    expect(keys.filter((key, index) => keys.indexOf(key) !== index)).toEqual([]);
  });
});
