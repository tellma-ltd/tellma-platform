// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  type TmLauncherCandidate,
  tmLauncherIndex,
  tmLauncherMarks,
  tmLauncherMatch,
  tmLauncherRows,
  tmLauncherTokens,
  TM_LAUNCHER_CREATE_LIMIT,
  TM_LAUNCHER_ROW_LIMIT,
} from './tm-launcher-index';

// The launcher's page search as pure functions: the query's tokens, the two
// match classes with the Arabic article's variants and the English terms,
// the order of the matches (a label's or title's match before a synonym's
// within each class), the create rows and the row cap, the marked runs
// of a label, and the work a 300-entry index takes to build and to query:
// one fold of every term together, one of the query, none per match. The
// wall-clock budgets are the nightly tier's, in the launcher's perf spec.

/** A candidate of a kind, label and terms, the label its first term and no synonyms unless the patch says otherwise. */
function candidate(
  key: string,
  label: string,
  patch: Partial<Omit<TmLauncherCandidate, 'key' | 'label'>> = {},
): TmLauncherCandidate {
  return {
    kind: 'entry',
    key,
    href: `/17/${key}`,
    label,
    icon: 'file-text',
    description: null,
    terms: [label],
    synonyms: [],
    create: null,
    ...patch,
  };
}

/** A create page and its row's label. */
function create(key: string, label: string): TmLauncherCandidate['create'] {
  return { href: `/17/${key}/new`, label };
}

/** The labels of a query's rows, a create row's as its own label. */
function rows(candidates: readonly TmLauncherCandidate[], query: string): string[] {
  return tmLauncherRows(tmLauncherMatch(tmLauncherIndex(candidates), tmLauncherTokens(query))).map((row) =>
    row.kind === 'create' ? row.candidate.create!.label : row.candidate.label,
  );
}

/** The classes of a query's matches, as `label: class`. */
function classes(candidates: readonly TmLauncherCandidate[], query: string): string[] {
  return tmLauncherMatch(tmLauncherIndex(candidates), tmLauncherTokens(query)).map(({ candidate, match }) => `${candidate.label}: ${match}`);
}

/** A label's runs, a marked one in brackets. */
function marked(label: string, query: string): string {
  return tmLauncherMarks(label, tmLauncherTokens(query))
    .map((segment) => (segment.mark ? `[${segment.text}]` : segment.text))
    .join('');
}

// The worked example: Farah works in Arabic, and has a pin no entry covers.
const SALES_INVOICES = candidate('sales-invoices', 'فواتير المبيعات', {
  terms: ['فواتير المبيعات', 'Sales invoices'],
  create: create('sales-invoices', 'فاتورة مبيعات · إنشاء'),
});
const CUSTOMERS = candidate('customers', 'العملاء', {
  terms: ['العملاء', 'Customers'],
  synonyms: ['زبائن', 'Clients'],
  create: create('customers', 'عميل · إنشاء'),
});
const TO_CHASE = candidate('pin:a1', 'Invoices to chase', { kind: 'pin', href: '/17/sales-invoices?f.Due=lt:today' });
const FARAH = [SALES_INVOICES, CUSTOMERS, TO_CHASE];

describe('the launcher page search', () => {
  describe('tokens', () => {
    it('folds the query and splits it into at most five words', () => {
      expect(tmLauncherTokens('  Inv — SAL ')).toEqual(['inv', 'sal']);
      expect(tmLauncherTokens('a b c d e f g')).toEqual(['a', 'b', 'c', 'd', 'e']);
      expect(tmLauncherTokens('الفاتورة ١٢')).toEqual(['الفاتوره', '12']);
    });

    it('has none for a query with no letter or digit', () => {
      expect(tmLauncherTokens(' — … ')).toEqual([]);
      expect(rows(FARAH, ' — ')).toEqual([]);
    });
  });

  describe('match classes', () => {
    it('matches the prefix class when every token starts a word of one term, in any order', () => {
      const lines = candidate('lines', 'Sales invoice lines');
      expect(classes([lines], 'inv sal')).toEqual(['Sales invoice lines: prefix']);
      expect(classes([lines], 'lin')).toEqual(['Sales invoice lines: prefix']);
      // Two tokens that start words of two different terms are no prefix match.
      expect(classes([candidate('x', 'Centers', { terms: ['Centers', 'Cost units'] })], 'cen uni')).toEqual([]);
    });

    it('matches the contains class when every token of two or more characters occurs in one term', () => {
      expect(classes([candidate('i', 'Sales invoices')], 'voice')).toEqual(['Sales invoices: contains']);
      expect(classes([candidate('i', 'Sales invoices')], 'les voi')).toEqual(['Sales invoices: contains']);
      // A one-character token takes no part in the contains class.
      expect(classes([candidate('i', 'Sales invoices')], 'x voice')).toEqual(['Sales invoices: contains']);
      expect(classes([candidate('i', 'Sales invoices')], 'v')).toEqual([]);
    });

    it("decides a candidate's class by its best term", () => {
      const both = candidate('c', 'Accounts', { synonyms: ['Chart of accounts'] });
      expect(classes([both], 'chart')).toEqual(['Accounts: prefix']);
      expect(classes([both], 'count')).toEqual(['Accounts: contains']);
    });

    it('folds case, diacritics, Arabic letter forms and digits on both sides', () => {
      expect(classes([candidate('c', 'Café 12')], 'CAFE ١٢')).toEqual(['Café 12: prefix']);
      expect(classes([candidate('f', 'الفاتورة')], 'فاتوره')).toEqual(['الفاتورة: prefix']);
      expect(classes([candidate('a', 'أصول')], 'اصو')).toEqual(['أصول: prefix']);
    });

    it('folds each term on its own, whatever its neighbours hold', () => {
      const split = candidate('s', 'Sales —', { terms: ['Sales —', '— invoices'] });
      const odd = candidate('o', 'Odd\u0001name');
      const centers = candidate('c', 'Centers');
      // The two terms stay two: no term holds both words.
      expect(classes([split, odd, centers], 'sales invoices')).toEqual([]);
      // A term that holds a control character folds alone, and the terms after it keep their own folds.
      expect(classes([split, odd, centers], 'name')).toEqual(['Odd\u0001name: contains']);
      expect(classes([split, odd, centers], 'cent')).toEqual(['Centers: prefix']);
    });

    it('finds an Arabic word of four or more letters without its article', () => {
      expect(classes([CUSTOMERS], 'عملاء')).toEqual(['العملاء: prefix']);
      // A word of three letters keeps its article: "الف" is no variant of "ف".
      expect(classes([candidate('a', 'الف')], 'ف')).toEqual([]);
    });

    it('matches the English terms beside the active language', () => {
      expect(classes([SALES_INVOICES], 'sales')).toEqual(['فواتير المبيعات: prefix']);
      expect(classes([CUSTOMERS], 'clie')).toEqual(['العملاء: prefix']);
    });
  });

  describe('rows', () => {
    // Spec 0027 §9.4's example, in which every row follows the rules: the
    // pin also contains "voice", so it follows the entry's contains match.
    for (const [query, expected] of [
      ['inv', ['فواتير المبيعات', 'فاتورة مبيعات · إنشاء', 'Invoices to chase']],
      ['فوات', ['فواتير المبيعات', 'فاتورة مبيعات · إنشاء']],
      ['voice', ['فواتير المبيعات', 'Invoices to chase']],
      ['زبائن', ['العملاء', 'عميل · إنشاء']],
    ] as const) {
      it(`lists the rows of "${query}" in order`, () => {
        expect(rows(FARAH, query)).toEqual(expected);
      });
    }

    it('lists the prefix matches before the contains matches, each class in the index order', () => {
      const candidates = [
        candidate('a', 'Sales invoices'),
        candidate('b', 'Voice notes'),
        candidate('c', 'Invoice lines', { kind: 'pin' }),
        candidate('d', 'Voicemail', { kind: 'recent' }),
      ];
      expect(classes(candidates, 'voice')).toEqual([
        'Voice notes: prefix',
        'Voicemail: prefix',
        'Sales invoices: contains',
        'Invoice lines: contains',
      ]);
    });

    // A page whose synonym is another page's title: in Arabic, the credit
    // review page lists the credit exposure report's title among its
    // synonyms, and its section comes first.
    const REVIEW = candidate('credit-review', 'مراجعة الائتمان', {
      terms: ['مراجعة الائتمان', 'Credit review'],
      synonyms: ['حدود الائتمان', 'التعرض الائتماني', 'Credit limits', 'Exposure'],
    });
    const EXPOSURE = candidate('credit-exposure', 'التعرض الائتماني', { terms: ['التعرض الائتماني', 'Credit exposure'] });

    it("lists a label's or title's match before a match on a synonym alone, within each class", () => {
      // The report's own title, typed in full or in part, in either language.
      for (const query of ['التعرض الائتماني', 'التعرض', 'تعرض', 'exposure']) {
        expect(classes([REVIEW, EXPOSURE], query), query).toEqual(['التعرض الائتماني: prefix', 'مراجعة الائتمان: prefix']);
      }
      // The same within the contains class.
      expect(classes([REVIEW, EXPOSURE], 'xposure')).toEqual(['التعرض الائتماني: contains', 'مراجعة الائتمان: contains']);
      // A pin's title counts as a title, so it comes before the synonym's match too; the class still comes first.
      const watch = candidate('pin:b2', 'Exposure watch', { kind: 'pin' });
      const notes = candidate('notes', 'Notes on exposure');
      expect(classes([REVIEW, notes, EXPOSURE, watch], 'expo')).toEqual([
        'Notes on exposure: prefix',
        'التعرض الائتماني: prefix',
        'Exposure watch: prefix',
        'مراجعة الائتمان: prefix',
      ]);
      // A synonym alone still finds its page, first when no label or title matches.
      expect(rows([REVIEW, EXPOSURE], 'حدود')).toEqual(['مراجعة الائتمان']);
    });

    it("counts a synonym that folds to one of the candidate's labels as that label", () => {
      const twin = candidate('t', 'Credit exposure', { synonyms: ['credit EXPOSURE', 'Exposure'] });
      expect(classes([REVIEW, twin], 'exposure')).toEqual(['Credit exposure: prefix', 'مراجعة الائتمان: prefix']);
    });

    it('follows a prefix-matched entity that may be created by its create row, three at most', () => {
      const entities = ['Cash', 'Cars', 'Cards', 'Carts', 'Cats'].map((label) => candidate(label, label, { create: create(label, `${label} · Create`) }));
      expect(rows(entities, 'ca')).toEqual(['Cash', 'Cash · Create', 'Cars', 'Cars · Create', 'Cards', 'Cards · Create', 'Carts', 'Cats']);
      expect(rows(entities, 'ca').filter((label) => label.endsWith('Create'))).toHaveLength(TM_LAUNCHER_CREATE_LIMIT);
      // A contains match has no create row.
      expect(rows(entities, 'sh')).toEqual(['Cash']);
    });

    it('shows fifty rows at most, create rows included', () => {
      const many = Array.from({ length: 60 }, (_, i) => candidate(`e${i}`, `Entry ${String(i).padStart(2, '0')}`, { create: create(`e${i}`, `Entry ${i} · Create`) }));
      const shown = rows(many, 'ent');
      expect(shown).toHaveLength(TM_LAUNCHER_ROW_LIMIT);
      expect(shown.slice(0, 7)).toEqual(['Entry 00', 'Entry 0 · Create', 'Entry 01', 'Entry 1 · Create', 'Entry 02', 'Entry 2 · Create', 'Entry 03']);
      expect(shown.at(-1)).toBe('Entry 46');
      // An entity in the fiftieth row shows without its create row.
      const plain = many.slice(0, 49).map((entry) => ({ ...entry, create: null }));
      const last = candidate('last', 'Entry last', { create: create('last', 'Last · Create') });
      expect(rows([...plain, last], 'ent')).toHaveLength(TM_LAUNCHER_ROW_LIMIT);
      expect(rows([...plain, last], 'ent').at(-1)).toBe('Entry last');
    });
  });

  describe('marks', () => {
    it("marks the part of each word that a token starts, and joins back into the label", () => {
      expect(marked('Sales invoices', 'inv')).toBe('Sales [inv]oices');
      expect(marked('Sales invoice lines', 'lin sal')).toBe('[Sal]es invoice [lin]es');
      expect(tmLauncherMarks('Sales invoices', ['inv']).map((segment) => segment.text).join('')).toBe('Sales invoices');
    });

    it('marks the longest token that starts a word', () => {
      expect(marked('Sales', 's sal')).toBe('[Sal]es');
    });

    it('maps the folded run back to the displayed characters', () => {
      expect(marked('Café bar', 'cafe')).toBe('[Café] bar');
      expect(marked('الفاتورة', 'فاتوره')).toBe('ال[فاتورة]');
      expect(marked('أصول ثابتة', 'اصو')).toBe('[أصو]ل ثابتة');
      expect(marked('Cost-centers', 'cen')).toBe('Cost-[cen]ters');
    });

    it("marks a word's start after its article for a token that starts its variant", () => {
      expect(marked('العملاء', 'عمل')).toBe('ال[عمل]اء');
      expect(marked('العملاء', 'العم')).toBe('[العم]لاء');
    });

    it('marks nothing for a match on another term or a contains match', () => {
      expect(tmLauncherMarks('فواتير المبيعات', ['inv'])).toEqual([{ text: 'فواتير المبيعات', mark: false }]);
      expect(marked('Sales invoices', 'voice')).toBe('Sales invoices');
    });
  });

  describe('work', () => {
    // 300 entries, each with a label, two synonyms and the English label, as
    // a large distribution's launcher holds.
    const words = ['Sales', 'Purchase', 'Invoices', 'Receipts', 'Centers', 'Accounts', 'Journal', 'Assets', 'Stock', 'Payroll', 'Budgets', 'Taxes'];
    const arabic = ['المبيعات', 'المشتريات', 'الفواتير', 'الإيصالات', 'المراكز', 'الحسابات', 'اليومية', 'الأصول', 'المخزون', 'الرواتب', 'الموازنات', 'الضرائب'];
    const entries = Array.from({ length: 300 }, (_, i) => {
      const [a, b, c] = [i % 12, (i * 5 + 3) % 12, (i * 7 + 1) % 12];
      return candidate(`e${i}`, `${arabic[a]} ${arabic[b]} ${i}`, {
        terms: [`${arabic[a]} ${arabic[b]} ${i}`, `${words[a]} ${words[b]} ${i}`],
        synonyms: [`${arabic[c]} ${i}`, `${words[c]} register`],
        create: i % 3 === 0 ? create(`e${i}`, `${words[a]} ${i} · Create`) : null,
      });
    });

    it("folds the 300 entries' terms in one pass, and a query once, matching with no fold at all", () => {
      const normalize = vi.spyOn(String.prototype, 'normalize');
      try {
        const index = tmLauncherIndex(entries);
        expect(normalize).toHaveBeenCalledTimes(1);
        for (const query of ['inv', 'sales inv', 'voice', 'الفوات', 'مراكز']) {
          normalize.mockClear();
          const tokens = tmLauncherTokens(query);
          expect(normalize, query).toHaveBeenCalledTimes(1);
          normalize.mockClear();
          tmLauncherRows(tmLauncherMatch(index, tokens));
          expect(normalize, query).not.toHaveBeenCalled();
        }
      } finally {
        normalize.mockRestore();
      }
    });
  });
});
