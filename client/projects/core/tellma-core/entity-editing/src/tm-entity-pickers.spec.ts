// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TmApiError, TmEntities, type TmDataType, type TmEntitiesChunk, type TmJson, type TmJsonObject, type TmQueryRowSet } from '@tellma/core';
import { tmTestEntities, type TmFakeApiCall } from '@tellma/core-testing';
import type { TmEntityPickerPage } from '@tellma/core-ui/entity-picker';
import { TmModal, type TmModalRef } from '@tellma/core-ui/modal';
import type { TmEntityPickerContext } from '@tellma/core/entity';
import { tmSearchNormalize } from '@tellma/core/search-normalize';

import { TM_DISPLAY_NAME_GOLDEN as golden } from '../../src/entity/tm-display-name-golden.testing.util';
import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { TM_T17, tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import pasteGolden from './paste-leaf-golden.json';
import { ɵtmPasteGroups, ɵtmPasteLeaf, ɵtmPasteMatch, ɵtmResolveLabels, ɵTM_PIPELINE_LIMITS } from './tm-entity-paste';
import { TmEntityPickers } from './tm-entity-pickers';
import { ɵtmFindable, ɵtmSearchMatches, ɵTM_SEARCH_MATCH, type ɵTmFindablePlan, type ɵTmPickerTerm, type ɵTmSearchColumn } from './tm-findable';
import { TmLazyPickerPage } from './tm-lazy-picker-page';

// The generic entity picker binding over the entity registry's test app:
// the query it sends, the cached search of a cacheable list, the labels and
// descriptions, the pages it offers by the user's grants, its telemetry,
// the grid's paste resolver, the findable rule's and the search text's rows
// in the shared display-name golden, and the paste-leaf golden the server's
// suite compiles.

/** A user who may do everything. */
const SYSTEM: TmEntityRigOptions = { access: { isSystem: true } };

/** Bidi controls a pasted or typed text may carry: an RTL isolate and its pop. */
const RLI = '⁧';
const PDI = '⁩';

/**
 * Wire values at a dotted path of a wire row, as the server reads its
 * columns: each segment's JSON name, camel-cased.
 *
 * @param row - The row.
 * @param path - The path, such as `Parent.Code`.
 * @returns The value, or `null`.
 */
function at(row: TmJsonObject, path: string): TmJson {
  let value: TmJson | undefined = row;
  for (const segment of path.split('.')) {
    const json = segment.charAt(0).toLowerCase() + segment.slice(1);
    value = typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as TmJsonObject)[json] : undefined;
  }
  return value ?? null;
}

/**
 * Answers a query route from a table: every row, whatever the filter, in
 * the select's columns, so the client's own matching decides.
 *
 * @param table - The rows.
 * @returns The responder.
 */
function serve(table: readonly TmJsonObject[]): (call: TmFakeApiCall) => { rows: TmQueryRowSet } {
  return (call) => {
    const select = String((call.body as { select: string }).select).split(',');
    return {
      rows: {
        columns: select.map((term) => ({
          name: term,
          type: table.some((row) => typeof at(row, term) === 'number') ? 'Numeric' : 'String',
          nullable: true,
          path: term.split('.'),
          groupingKey: false,
        })),
        rows: table.map((row) => select.map((term) => at(row, term))),
      },
    };
  };
}

/**
 * Answers a paste's query route from a table as its filter leaf asks,
 * loosely: the rows with a value equal, ignoring case, to an item of one
 * of the leaf's `in` lists, whichever list, in the select's columns. The
 * answer holds every row the server's would, and the client's own exact
 * matching decides among them; a label left out of its leaf is found
 * nowhere. A read so answered holds about as many rows as its leaf holds
 * labels, as the server's does, where an answer of every row would make a
 * large paste match each label against the whole table.
 *
 * @param table - The rows.
 * @returns The responder.
 */
function servePaste(table: readonly TmJsonObject[]): (call: TmFakeApiCall) => { rows: TmQueryRowSet } {
  return (call) => {
    // The paste's own leaf is the last; the items are read as the server's lexer would.
    const leaf = (call.body as { filters: readonly string[] }).filters.at(-1)!;
    const items = new Set(
      leafParts(leaf)
        .lists.flat()
        .map((item) => (item.startsWith("'") ? item.slice(1, -1).replaceAll("''", "'") : item).toLowerCase()),
    );
    const asked = table.filter((row) => Object.values(row).some((value) => (typeof value === 'string' || typeof value === 'number') && items.has(String(value).toLowerCase())));
    return serve(asked)(call);
  };
}

/** A search's answer, as the binding gives it: a page of rows. */
interface TmSearchPage {
  /** The rows. */
  readonly items: readonly TmJson[];
  /** Whether more rows match. */
  readonly hasMore?: boolean;
}

/** A page offered by a binding, as its config object. */
type TmPageConfig = Exclude<TmEntityPickerPage, Type<unknown>>;

/**
 * A binding's page as its config object.
 *
 * @param page - The page.
 * @returns The config.
 */
function config(page: TmEntityPickerPage | undefined): TmPageConfig {
  expect(typeof page).toBe('object');
  return page as TmPageConfig;
}

/** The bodies of the reads of a route, oldest first. */
function bodies(rig: TmEntityRig, route: string): Record<string, unknown>[] {
  return rig.api
    .calls()
    .filter((call) => call.route === route)
    .map((call) => call.body as Record<string, unknown>);
}

/** The binding service of the rig's app. */
function pickers(): TmEntityPickers {
  return TestBed.inject(TmEntityPickers);
}

/** Customers named `1001 - Customer 1` and on, as many as asked. */
function customers(count: number): TmJsonObject[] {
  return Array.from({ length: count }, (_, index) => ({ id: index + 1, code: String(1001 + index), name1: `Customer ${index + 1}` }));
}

/** The picker-search timings recorded so far. */
function searchTimings(rig: TmEntityRig): Record<string, unknown>[] {
  return rig.telemetry
    .recent()
    .filter((item) => item.name === 'tm.entity.picker-search')
    .map((item) => {
      const { ms, ...props } = item.props as Record<string, unknown>;
      expect(typeof ms).toBe('number');
      return { kind: item.kind, ...props };
    });
}

/** A paste leaf read apart: each `in` list's items, and the leaf with every list's items left out. */
interface TmLeafParts {
  /** Each list's items, as written. */
  readonly lists: readonly (readonly string[])[];
  /** The leaf with each list written `(…)`: its shape, whatever the labels. */
  readonly shape: string;
}

/**
 * Reads a paste leaf apart: its `in` lists, a quoted item read whole, and
 * its shape without them.
 *
 * @param leaf - The leaf.
 * @returns The parts.
 */
function leafParts(leaf: string): TmLeafParts {
  const lists: string[][] = [];
  let shape = '';
  let index = 0;
  for (let at = leaf.indexOf(' in (', index); at >= 0; at = leaf.indexOf(' in (', index)) {
    shape += `${leaf.slice(index, at)} in (…)`;
    index = at + ' in ('.length;
    const items: string[] = [];
    let item = '';
    while (leaf[index] !== ')') {
      if (leaf[index] === "'") {
        // A quoted item, a quote inside it written twice.
        let end = index + 1;
        while (leaf[end] !== "'" || leaf[end + 1] === "'") {
          end += leaf[end] === "'" ? 2 : 1;
        }
        item += leaf.slice(index, end + 1);
        index = end + 1;
      } else if (leaf.startsWith(', ', index)) {
        items.push(item);
        item = '';
        index += 2;
      } else {
        item += leaf[index++];
      }
    }
    items.push(item);
    lists.push(items);
    index++;
  }
  return { lists, shape: shape + leaf.slice(index) };
}

/**
 * Checks the paste leaves a resolver sent against the server's ceilings:
 * every list within the list ceiling, the literals within half of the
 * parameter slots, and one shape, whose connectives and nesting stay far
 * below the depth ceiling.
 *
 * @param leaves - The leaves.
 */
function expectWithinLimits(leaves: readonly string[]): void {
  const parts = leaves.map(leafParts);
  for (const { lists } of parts) {
    expect(Math.max(...lists.map((list) => list.length))).toBeLessThanOrEqual(ɵTM_PIPELINE_LIMITS.maxListItems);
    expect(lists.flat().length).toBeLessThanOrEqual(ɵTM_PIPELINE_LIMITS.maxParameters / 2);
  }
  const shapes = new Set(parts.map((part) => part.shape));
  expect(shapes.size).toBe(1);
  const [shape] = shapes;
  // An upper bound of the parsed depth: every connective a level, and every parenthesis.
  const connectives = shape!.split(/ or | and /).length - 1;
  let nesting = 0;
  let deepest = 0;
  for (const char of shape!) {
    nesting += char === '(' ? 1 : char === ')' ? -1 : 0;
    deepest = Math.max(deepest, nesting);
  }
  expect(connectives + deepest).toBeLessThan(ɵTM_PIPELINE_LIMITS.maxSyntaxDepth / 4);
}

/** Currencies of a cached list: three active ones and an inactive one. */
const CURRENCIES: readonly TmJsonObject[] = [
  { id: 1, code: 'USD', name: 'US Dollar', isActive: true },
  { id: 2, code: 'SAR', name: 'Saudi Riyal', isActive: true },
  { id: 3, code: 'SAD', name: 'Old Saudi', isActive: false },
  { id: 4, code: 'EUR', name: 'Euro', isActive: true },
];

/**
 * Stores the currency list as a sync does, so the launch cache holds it.
 *
 * @param rig - The rig.
 */
async function cacheCurrencies(rig: TmEntityRig): Promise<void> {
  await rig.store.put(TM_T17, 'entity:acme.Currency', { tag: 'L1', savedAt: Date.now(), data: CURRENCIES });
  await rig.move(rig.docs, { 'acme.Currency': 'L1' });
}

describe('TmEntityPickers', () => {
  describe('the server search', () => {
    it('reads the query route: the select, the text without bidi controls and trimmed, the order, one row more than a page', async () => {
      const rig = await tmEntityRig({ ...SYSTEM, languages: 2 });
      rig.api.respond('customers/query', serve(customers(21)));
      const binding = pickers().binding('acme.Customer');

      const result = (await binding.search(`  ${RLI}Customer${PDI}  `, new AbortController().signal)) as TmSearchPage;
      const [body] = bodies(rig, 'customers/query');
      expect(body).toEqual({ select: 'Id,Name1,Name2,Code', search: 'Customer', orderBy: 'Code, Name1', take: 21 });
      expect([result.items.length, result.hasMore]).toEqual([20, true]);

      // Each row is remembered by name, so a chosen one shows at once.
      expect(binding.displayWith(3)).toBe('1003 - Customer 3');
    });

    it('caps the text at the entity’s longest search, browses with none, and reports no more on a short page', async () => {
      const rig = await tmEntityRig(SYSTEM);
      rig.api.respond('customers/query', serve(customers(4)));
      const binding = pickers().binding('acme.Customer');

      await binding.search('x'.repeat(250), new AbortController().signal);
      const result = (await binding.search('   ', new AbortController().signal)) as TmSearchPage;
      const [capped, browse] = bodies(rig, 'customers/query');
      expect((capped!['search'] as string).length).toBe(200);
      expect('search' in browse!).toBe(false);
      expect([result.items.length, result.hasMore]).toEqual([4, false]);
    });

    it('sends the declared filter and the field’s as separate leaves, and the declared order', async () => {
      const rig = await tmEntityRig({ ...SYSTEM, pickers: { 'acme.Customer': { filter: "CustomerType = 'Retail'", orderBy: 'Code:desc' } } });
      rig.api.respond('customers/query', serve([]));
      const filter = signal<string | null>("Code <> '0'");
      const binding = pickers().binding('acme.Customer', { filter });

      await binding.search('a', new AbortController().signal);
      filter.set('  ');
      await binding.search('a', new AbortController().signal);
      const [both, declared] = bodies(rig, 'customers/query');
      expect(both).toMatchObject({ filters: ["CustomerType = 'Retail'", "Code <> '0'"], orderBy: 'Code desc' });
      expect(declared!['filters']).toEqual(["CustomerType = 'Retail'"]);
    });

    it('times each search, an error too, and an abort not at all', async () => {
      const rig = await tmEntityRig(SYSTEM);
      const binding = pickers().binding('acme.Customer');
      rig.api.respond('customers/query', serve([]));
      await binding.search('a', new AbortController().signal);

      rig.api.respond('customers/query', () => {
        throw new TmApiError({ kind: 'server', status: 500 });
      });
      await expect(binding.search('b', new AbortController().signal)).rejects.toBeInstanceOf(TmApiError);

      const aborted = new AbortController();
      rig.api.respond('customers/query', () => new Promise(() => undefined));
      const pending = binding.search('c', aborted.signal);
      aborted.abort();
      await expect(pending).rejects.toBeDefined();

      expect(searchTimings(rig)).toEqual([
        { kind: 'timing', cached: false, outcome: 'ok' },
        { kind: 'timing', cached: false, outcome: 'error' },
      ]);
    });

    it('waits for the Entities chunk before its first search', async () => {
      const rig = await tmEntityRig({ ...SYSTEM, load: false });
      rig.api.respond('customers/query', serve(customers(1)));
      const binding = pickers().binding('acme.Customer');
      const result = (await binding.search('', new AbortController().signal)) as TmSearchPage;
      expect(result.items).toEqual([{ id: 1, code: '1001', name1: 'Customer 1' }]);
    });

    it('refuses an entity the metadata does not list', async () => {
      await tmEntityRig(SYSTEM);
      expect(() => pickers().binding('acme.Ghost')).toThrowError("The metadata lists no entity 'acme.Ghost'.");
    });
  });

  describe('the cached search', () => {
    it('searches a cacheable list in memory at once: active rows that contain the text or that the findable rule finds, by name', async () => {
      const rig = await tmEntityRig(SYSTEM);
      await cacheCurrencies(rig);
      const binding = pickers().binding('acme.Currency');
      const search = (text: string): readonly TmJson[] => {
        const result = binding.search(text, new AbortController().signal) as TmSearchPage;
        // A synchronous answer: no debounce, no spinner, and offline too.
        expect(result).not.toBeInstanceOf(Promise);
        return result.items.map((item) => (item as TmJsonObject)['code']!);
      };

      expect(search('')).toEqual(['EUR', 'SAR', 'USD']);
      expect(search(`${RLI}sa${PDI}`)).toEqual(['SAR']);
      expect(search('dollar')).toEqual(['USD']);
      expect(search('#4')).toEqual(['EUR']);
      expect(search('4')).toEqual(['EUR']);
      expect(bodies(rig, 'currencies/query')).toEqual([]);
      expect(searchTimings(rig)[0]).toEqual({ kind: 'timing', cached: true, outcome: 'ok' });
    });

    it('matches a prefix-searchable column from its start only, as the server search does', async () => {
      const rig = await tmEntityRig(SYSTEM);
      await cacheCurrencies(rig);
      const binding = pickers().binding('acme.Currency');
      const codes = (text: string): readonly TmJson[] =>
        (binding.search(text, new AbortController().signal) as TmSearchPage).items.map((item) => (item as TmJsonObject)['code']!);

      // The recorded model searches the code from its start and the name anywhere.
      expect(codes('us')).toEqual(['USD']);
      expect(TestBed.inject(TmEntities).get('acme.Currency').prefixSearchable).toEqual(['Code']);
      expect(codes('sd')).toEqual([]);
      expect(codes('riyal')).toEqual(['SAR']);
    });

    it('matches a natural key as its search is declared, and one declared unsearchable not at all', async () => {
      /** The currencies' code and name as natural keys, with the searchable columns given. */
      const chunk = (searchable: readonly string[], prefixSearchable: readonly string[]): TmEntitiesChunk => {
        const recorded = tmTestEntities().chunk;
        return {
          ...recorded,
          entities: recorded.entities.map((entity) =>
            entity.name === 'acme.Currency' ? { ...entity, naturalKeys: ['Code', 'Name'], searchable, prefixSearchable } : entity,
          ),
        };
      };
      const codes = (text: string): readonly TmJson[] =>
        (pickers().binding('acme.Currency').search(text, new AbortController().signal) as TmSearchPage).items.map((item) => (item as TmJsonObject)['code']!);

      // Searched anywhere: being a natural key does not hold a column to its start.
      await cacheCurrencies(await tmEntityRig({ ...SYSTEM, chunk: chunk(['Code', 'Name'], []) }));
      expect(codes('sd')).toEqual(['USD']);
      expect(codes('riyal')).toEqual(['SAR']);

      // Not searchable: being a natural key does not make it so.
      TestBed.resetTestingModule();
      await cacheCurrencies(await tmEntityRig({ ...SYSTEM, chunk: chunk(['Code'], ['Code']) }));
      expect(codes('us')).toEqual(['USD']);
      expect(codes('sd')).toEqual([]);
      expect(codes('riyal')).toEqual([]);
    });

    it('queries the server while the list is absent, and for a field with a filter', async () => {
      const rig = await tmEntityRig(SYSTEM);
      rig.api.respond('currencies/query', serve(CURRENCIES.slice(0, 2)));
      await pickers().binding('acme.Currency').search('s', new AbortController().signal);
      expect(bodies(rig, 'currencies/query')).toHaveLength(1);

      await cacheCurrencies(rig);
      await pickers()
        .binding('acme.Currency', { filter: signal('DecimalPlaces = 2') })
        .search('s', new AbortController().signal);
      const [absent, filtered, ...more] = bodies(rig, 'currencies/query');
      expect(absent).toMatchObject({ search: 's' });
      expect(filtered).toMatchObject({ filters: ['DecimalPlaces = 2'], search: 's' });
      expect(more).toEqual([]);
    });
  });

  describe('labels and descriptions', () => {
    it('labels a row by its display name, and its parts apart', async () => {
      await tmEntityRig(SYSTEM);
      const customer = pickers().binding('acme.Customer');
      expect(customer.itemId({ id: 7, code: '1101', name1: 'Cash' })).toBe(7);
      expect(customer.itemLabel({ id: 7, code: '1101', name1: 'Cash' })).toBe('1101 - Cash');
      expect(customer.itemLabelParts({ id: 7, code: '1101', name1: 'Cash' })).toEqual(['1101', 'Cash']);
      expect(pickers().binding('acme.Currency').itemLabelParts({ id: 1, code: 'USD' })).toEqual(['USD']);
    });

    it('shows one line, the display name, for a target that declares no description, a tree included', async () => {
      const rig = await tmEntityRig(SYSTEM);
      rig.api.respond('centers/query', serve([{ id: 5, code: 'B-1' }]));
      const centers = pickers().binding('test.Center');
      await centers.search('', new AbortController().signal);
      // Neither the natural keys nor a tree's parent are read for a second line no one declared.
      expect(bodies(rig, 'centers/query')[0]!['select']).not.toContain('Parent');
      expect(centers.itemDescription).toBeUndefined();
      expect(pickers().binding('acme.Customer').itemDescription).toBeUndefined();
    });

    it('describes a row by the declared paths, a related row by its name, the empty parts left out', async () => {
      const rig = await tmEntityRig({ ...SYSTEM, pickers: { 'acme.Customer': { description: ['Rank', 'Currency'] } } });
      rig.names.remember('acme.Currency', [{ id: 3, code: 'SAR' }]);
      const binding = pickers().binding('acme.Customer');
      expect(binding.itemDescription!({ id: 7, rank: 'Gold', currencyId: 3 })).toBe('Gold · SAR');
      expect(binding.itemDescription!({ id: 7, rank: 'Gold', currency: { id: 4, code: 'EUR' } })).toBe('Gold · EUR');
      expect(binding.itemDescription!({ id: 7, rank: '', currencyId: null })).toBeNull();
    });

    it('names a chosen id once its row is read, reading an unknown one', async () => {
      const rig = await tmEntityRig(SYSTEM);
      rig.api.respond('customers/query', serve([{ id: 9, code: '1109', name1: 'Bank' }]));
      const binding = pickers().binding('acme.Customer');
      expect(binding.displayWith(9)).toBeNull();
      // The read flushes on a frame and its code is in the entity model's chunk, which each read loads first.
      await tmSettleUntil(() => binding.displayWith(9) !== null, 'the chosen customer is named');
      expect(binding.displayWith(9)).toBe('1109 - Bank');
    });
  });

  describe('the pages', () => {
    it('offers advanced search, Create and Edit to a user who may save a target with a details page', async () => {
      await tmEntityRig(SYSTEM);
      const filter = signal<string | null>(null);
      const binding = pickers().binding('acme.Customer', { filter });
      expect(binding.createLabel).toBe('New customer…');
      // Each page in a large modal whose body has no padding, so the page runs to its edges.
      const flush = 'tm-modal-panel--flush';
      expect(binding.advancedSearch).toMatchObject({
        component: TmLazyPickerPage,
        size: 'lg',
        panelClass: flush,
        context: { entity: 'acme.Customer', filter: null, kind: 'search' },
      });
      expect(binding.create).toMatchObject({ title: 'New customer', panelClass: flush, context: { kind: 'create' } });
      expect(binding.edit).toMatchObject({ panelClass: flush, context: { kind: 'edit' } });
      expect(config(binding.edit).title).toBeUndefined();
      // Only advanced search's context carries Create, as its New.
      expect([config(binding.create).context, config(binding.edit).context]).not.toContainEqual(expect.objectContaining({ create: expect.anything() }));

      // The context is read when the picker launches the page.
      filter.set("Code = '1'");
      expect(config(binding.advancedSearch).context).toEqual({ entity: 'acme.Customer', filter: "Code = '1'", kind: 'search', create: expect.any(Function) });
    });

    it("runs advanced search's New as the picker's Create, in a modal of its own, giving back the saved record's pick", async () => {
      await tmEntityRig(SYSTEM);
      const binding = pickers().binding('acme.Customer', { filter: signal("Code = '1'") });
      const create = (config(binding.advancedSearch).context as TmEntityPickerContext).create!;
      const pick = { id: 99, label: 'C-099 - Zed', item: { id: 99 } };
      const outcome = (closed: unknown): TmModalRef<unknown> => ({ closed: Promise.resolve(closed) }) as unknown as TmModalRef<unknown>;
      const open = vi.spyOn(TestBed.inject(TmModal), 'open').mockReturnValueOnce(outcome({ via: 'api', value: pick }));

      await expect(create('Zed')).resolves.toEqual(pick);
      expect(open).toHaveBeenCalledWith(TmLazyPickerPage, {
        size: 'lg',
        title: 'New customer',
        panelClass: 'tm-modal-panel--flush',
        data: { query: 'Zed', context: { entity: 'acme.Customer', filter: "Code = '1'", kind: 'create' } },
      });

      // A Create page dismissed, or closed with nothing, gives back no pick.
      open.mockReturnValueOnce(outcome({ via: 'escape' })).mockReturnValueOnce(outcome({ via: 'api', value: null }));
      await expect(create('Zed')).resolves.toBeNull();
      await expect(create('Zed')).resolves.toBeNull();
    });

    it('offers no Create when turned off, no Edit to a multi-picker, and neither for a target with no details page', async () => {
      await tmEntityRig({ ...SYSTEM, pickers: { 'test.Center': { create: false } } });
      const off = pickers().binding('acme.Customer', { create: false });
      expect([off.create, off.createLabel, off.edit === undefined]).toEqual([undefined, undefined, false]);
      // Nor does advanced search offer it as its New.
      expect((config(off.advancedSearch).context as TmEntityPickerContext).create).toBeUndefined();
      const declared = pickers().binding('test.Center');
      expect([declared.create, declared.edit === undefined]).toEqual([undefined, false]);
      expect(pickers().binding('acme.Customer', { multiple: true }).edit).toBeUndefined();
      const currency = pickers().binding('acme.Currency');
      expect([currency.advancedSearch === undefined, currency.create, currency.edit]).toEqual([false, undefined, undefined]);
    });

    it('offers nothing to a user who may not query the target', async () => {
      await tmEntityRig();
      const binding = pickers().binding('acme.Customer');
      expect([binding.advancedSearch, binding.create, binding.edit, binding.createLabel]).toEqual([undefined, undefined, undefined, undefined]);
    });
  });

  describe('the paste resolver', () => {
    it('resolves pasted names in one query: names, prefixes and halves, the bidi controls stripped', async () => {
      const rig = await tmEntityRig({ ...SYSTEM, languages: 2 });
      rig.api.respond(
        'customers/query',
        serve([
          { id: 7, code: '1101', name1: 'Cash', name2: 'النقد' },
          { id: 8, code: '1102', name1: 'Bank' },
          { id: 9, code: '2001', name1: 'Twin' },
          { id: 10, code: '2002', name1: 'Twin' },
        ]),
      );
      const resolve = pickers().ɵpasteResolver('acme.Customer', signal(" IsActive = true "));
      const labels = ['1101 - Cash', 'cash', 'النقد', `${RLI}Bank${PDI}`, '2002', '', 'Nope', 'Twin', "O'Brien"];
      const resolved = await resolve(labels, { locale: 'en', signal: new AbortController().signal });

      expect(Object.fromEntries(resolved)).toEqual({
        '1101 - Cash': { value: 7 },
        cash: { value: 7 },
        النقد: { value: 7 },
        [`${RLI}Bank${PDI}`]: { value: 8 },
        '2002': { value: 10 },
        '': { error: 'notFound' },
        Nope: { error: 'notFound' },
        Twin: { error: 'ambiguous' },
        "O'Brien": { error: 'notFound' },
      });
      const [body, ...more] = bodies(rig, 'customers/query');
      expect(more).toEqual([]);
      const names = "('1101 - Cash', 'cash', 'النقد', 'Bank', '2002', 'Nope', 'Twin', 'O''Brien')";
      expect(body).toEqual({
        select: 'Id,Name1,Name2,Code',
        filters: ['IsActive = true', `Name1 in ${names} or Name2 in ${names} or Code in ${names} or (Code in ('1101') and (Name1 in ('Cash') or Name2 in ('Cash')))`],
        take: 10000,
      });
    });

    it('splits the names over as few queries as the filter length allows', async () => {
      const rig = await tmEntityRig(SYSTEM);
      rig.api.respond('customers/query', serve([]));
      const labels = Array.from({ length: 400 }, (_, index) => `Customer number ${String(index).padStart(10, '0')}`);
      const resolved = await pickers().ɵpasteResolver('acme.Customer', signal(null))(labels, { locale: 'en', signal: new AbortController().signal });
      const filters = bodies(rig, 'customers/query').map((body) => (body['filters'] as string[])[0]!);
      expect(filters.length).toBeGreaterThan(1);
      expect(filters.every((filter) => filter.length <= 8192)).toBe(true);
      expect(filters.length).toBeLessThan(10);
      expect(resolved.size).toBe(400);
    });

    it('splits many prefixed names over several queries within the server’s ceilings, and resolves each', async () => {
      const rig = await tmEntityRig({ ...SYSTEM, languages: 2 });
      rig.api.respond('customers/query', servePaste(customers(300)));
      const labels = customers(300).map((row) => `${row['code']} - ${row['name1']}`);
      const resolved = await pickers().ɵpasteResolver('acme.Customer', signal(null))(labels, { locale: 'en', signal: new AbortController().signal });

      const leaves = bodies(rig, 'customers/query').map((body) => (body['filters'] as string[])[0]!);
      expect(leaves.length).toBeGreaterThan(1);
      expectWithinLimits(leaves);
      expect(labels.map((label) => resolved.get(label))).toEqual(customers(300).map((row) => ({ value: row['id'] })));
    });

    it('splits more short codes than one list holds over several queries, and resolves each', async () => {
      const rig = await tmEntityRig(SYSTEM);
      const table = Array.from({ length: 600 }, (_, index) => ({ id: index + 1, code: `C${index}`, name1: `Customer ${index}` }));
      rig.api.respond('customers/query', servePaste(table));
      const labels = table.map((row) => row.code);
      const resolved = await pickers().ɵpasteResolver('acme.Customer', signal(null))(labels, { locale: 'en', signal: new AbortController().signal });

      const leaves = bodies(rig, 'customers/query').map((body) => (body['filters'] as string[])[0]!);
      expect(leaves.length).toBeGreaterThan(1);
      expectWithinLimits(leaves);
      expect(labels.map((label) => resolved.get(label))).toEqual(table.map((row) => ({ value: row.id })));
    });

    it('writes one leaf for a paste of every kind: names, integers, ids and halves, each half in one list', () => {
      const plan: ɵTmFindablePlan = {
        key: { name: 'Id', json: 'id', type: 'integer' },
        slots: [{ name: 'Name1', json: 'name1', type: 'string' }],
        prefix: { name: 'Number', json: 'number', type: 'integer' },
      };
      expect(ɵtmPasteLeaf(plan, ['١١٠١ - Cash', '1102 - Bank', '#7', '42', "O'Brien"])).toEqual({
        text:
          "Name1 in ('١١٠١ - Cash', '1102 - Bank', '#7', '42', 'O''Brien') or Number in (42) or Id in (7) " +
          "or (Number in (1101, 1102) and (Name1 in ('Cash', 'Bank')))",
        literals: 11,
      });
    });

    it('leaves out a number longer than the server reads: no integer column holds it', () => {
      const plan: ɵTmFindablePlan = {
        key: { name: 'Id', json: 'id', type: 'integer' },
        slots: [{ name: 'Name1', json: 'name1', type: 'string' }],
        prefix: { name: 'Number', json: 'number', type: 'integer' },
      };
      const longest = '9'.repeat(ɵTM_PIPELINE_LIMITS.maxNumberDigits);
      const longer = `${longest}9`;
      const { lists } = leafParts(ɵtmPasteLeaf(plan, [longest, `-${longest}`, longer, `#${longer}`, `${longer} - Cash`]).text);
      // The names' list holds every label as text; the numbers' list only the ones the server reads.
      expect(lists).toEqual([[`'${longest}'`, `'-${longest}'`, `'${longer}'`, `'#${longer}'`, `'${longer} - Cash'`], [longest, `-${longest}`]]);
    });

    it('groups the labels as taking them one at a time would: each group the longest run whose leaf fits', () => {
      // The reference: each label in turn, a group ending where the next would make its leaf too long or too full.
      const literals = Math.min(ɵTM_PIPELINE_LIMITS.maxListItems, ɵTM_PIPELINE_LIMITS.maxParameters / 2);
      const oneByOne = (plan: ɵTmFindablePlan, texts: readonly string[], room: number): string[][] => {
        const groups: string[][] = [];
        let group: string[] = [];
        for (const text of texts) {
          const leaf = ɵtmPasteLeaf(plan, [...group, text]);
          if (group.length > 0 && (leaf.text.length > room || leaf.literals > literals)) {
            groups.push(group);
            group = [];
          }
          group.push(text);
        }
        return group.length > 0 ? [...groups, group] : groups;
      };
      const key: ɵTmPickerTerm = { name: 'Id', json: 'id', type: 'integer' };
      const named: ɵTmFindablePlan = {
        key,
        slots: ['Name1', 'Name2', 'Name3'].map((name) => ({ name, json: name.toLowerCase(), type: 'string' as const })),
        prefix: { name: 'Code', json: 'code', type: 'string' },
      };
      const numbered: ɵTmFindablePlan = { key, slots: [{ name: 'Name1', json: 'name1', type: 'string' }], prefix: { name: 'Number', json: 'number', type: 'integer' } };
      // Labels of every kind and uneven lengths: codes, halves, integers, ids, quotes, and integers
      // written with a leading zero, whose literal another label's already holds.
      const kind = (index: number): string =>
        [`C${index}`, `${1000 + index} - Customer ${index}`, String(index), `#${index}`, `O'Brien ${'x'.repeat(index % 37)}`, `0${index % 50}`][index % 6]!;
      const labels = [...new Set(Array.from({ length: 600 }, (_, index) => kind(index)))];
      for (const plan of [named, numbered]) {
        expect(ɵtmPasteGroups(plan, [], 8192)).toEqual([]);
        // From a room a few labels fill to one only the literal ceiling bounds.
        for (const room of [120, 1000, 8192, 100_000]) {
          const sendable = labels.filter((text) => ɵtmPasteLeaf(plan, [text]).text.length <= room);
          const groups = ɵtmPasteGroups(plan, sendable, room);
          expect(groups.length).toBeGreaterThan(1);
          expect(groups).toEqual(oneByOne(plan, sendable, room));
        }
      }
    });

    it('resolves a name pasted in every row of a column with one query, the name in it once', async () => {
      const rig = await tmEntityRig(SYSTEM);
      rig.api.respond('customers/query', servePaste(customers(2)));
      const labels = [...Array.from({ length: 3000 }, () => 'Customer 1'), 'Customer 2', 'Customer 1'];
      const resolved = await pickers().ɵpasteResolver('acme.Customer', signal(null))(labels, { locale: 'en', signal: new AbortController().signal });

      expect(Object.fromEntries(resolved)).toEqual({ 'Customer 1': { value: 1 }, 'Customer 2': { value: 2 } });
      const leaves = bodies(rig, 'customers/query').map((body) => (body['filters'] as string[])[0]!);
      expect(leaves).toHaveLength(1);
      expect(leafParts(leaves[0]!).lists[0]).toEqual(["'Customer 1'", "'Customer 2'"]);
    });

    it('settles each query apart: a label no filter carries is not found, and a failed query leaves only its own labels to a retry', async () => {
      const rig = await tmEntityRig(SYSTEM);
      const table = Array.from({ length: 600 }, (_, index) => ({ id: index + 1, code: `C${index}`, name1: `Customer ${index}` }));
      // The query holding the first code fails; every other one answers.
      rig.api.respond('customers/query', (call: TmFakeApiCall) => {
        if ((call.body as { filters: string[] }).filters[0]!.includes("'C0'")) {
          throw new Error('The query failed.');
        }
        return servePaste(table)(call);
      });
      const tooLong = 'x'.repeat(5000);
      const labels = [...table.map((row) => row.code), tooLong];
      const resolved = await pickers().ɵpasteResolver('acme.Customer', signal(null))(labels, { locale: 'en', signal: new AbortController().signal });

      const leaves = bodies(rig, 'customers/query').map((body) => (body['filters'] as string[])[0]!);
      expect(leaves.length).toBeGreaterThan(1);
      expect(leaves.some((leaf) => leaf.includes(tooLong))).toBe(false);
      expect(resolved.get(tooLong)).toEqual({ error: 'notFound' });
      const failed = leafParts(leaves.find((leaf) => leaf.includes("'C0'"))!).lists[0]!.map((item) => item.slice(1, -1));
      expect(failed.length).toBeGreaterThan(0);
      expect(failed.length).toBeLessThan(table.length);
      for (const row of table) {
        expect(resolved.get(row.code)).toEqual(failed.includes(row.code) ? { error: 'resolutionFailed' } : { value: row.id });
      }
    });

    it('keeps at most four queries in flight however many a paste needs', async () => {
      const rig = await tmEntityRig(SYSTEM);
      const table = Array.from({ length: 3000 }, (_, index) => ({ id: index + 1, code: `C${index}`, name1: `Customer ${index}` }));
      // Every query is held until released, so the ones in flight pile up.
      const held: (() => void)[] = [];
      let flying = 0;
      let most = 0;
      let release = false;
      rig.api.respond('customers/query', (call: TmFakeApiCall) => {
        flying++;
        most = Math.max(most, flying);
        return new Promise((resolve) => {
          const answer = (): void => {
            flying--;
            resolve(servePaste(table)(call));
          };
          if (release) {
            answer();
          } else {
            held.push(answer);
          }
        });
      });
      const pasting = pickers().ɵpasteResolver('acme.Customer', signal(null))(
        table.map((row) => row.code),
        { locale: 'en', signal: new AbortController().signal },
      );
      // The paste's chunk loads first, which no number of turns bounds: wait on
      // the held queries themselves, failing by name past the wait's deadline.
      await tmSettleUntil(() => held.length >= 4, 'four queries held');
      // Turns enough for a fifth query to start, were the pool to let it.
      await tmSettle();
      expect(held).toHaveLength(4);

      release = true;
      held.splice(0).forEach((answer) => answer());
      const resolved = await pasting;
      expect(bodies(rig, 'customers/query').length).toBeGreaterThan(4);
      expect(most).toBe(4);
      expect(table.map((row) => resolved.get(row.code))).toEqual(table.map((row) => ({ value: row.id })));
    });

    it('trusts a full page only about the labels it shows ambiguous, and reads the others again', async () => {
      const plan: ɵTmFindablePlan = {
        key: { name: 'Id', json: 'id', type: 'integer' },
        slots: [{ name: 'Name1', json: 'name1', type: 'string' }],
        prefix: null,
      };
      const table: readonly TmJsonObject[] = [
        { id: 1, name1: 'Twin' },
        { id: 2, name1: 'Twin' },
        { id: 3, name1: 'Solo' },
        { id: 4, name1: 'Many' },
        { id: 5, name1: 'Many' },
        { id: 6, name1: 'Many' },
        { id: 7, name1: 'Many' },
        { id: 8, name1: 'Résumé' },
        { id: 9, name1: 'Resume' },
        { id: 10, name1: 'Resumé' },
      ];
      const labels = ['Twin', 'Solo', 'Many', 'Gone', 'Resume'];
      // The server's page: the rows equal to a label of the leaf, ignoring case and accents, cut at three.
      const loose = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
      const reads: string[][] = [];
      const read = (leaf: string): Promise<readonly TmJsonObject[]> => {
        const asked = labels.filter((label) => leaf.includes(`'${label}'`));
        reads.push(asked);
        return Promise.resolve(table.filter((row) => asked.some((label) => loose(String(row['name1'])) === loose(label))).slice(0, 3));
      };
      const resolved = await ɵtmResolveLabels(plan, labels, 8192, 3, 'en', read);

      expect(Object.fromEntries(resolved)).toEqual({
        Twin: { error: 'ambiguous' },
        Solo: { value: 3 },
        Many: { error: 'ambiguous' },
        Gone: { error: 'notFound' },
        // One exact match on a full page of its own: a duplicate may sit past the cut, so it is never chosen.
        Resume: { error: 'ambiguous' },
      });
      expect(reads[0]).toEqual(labels);
      expect(reads.every((asked) => !asked.includes('Twin') || asked.length === labels.length)).toBe(true);
    });

    it('reads nothing once the app ends: a search remembers no rows, and a paste sends no query', async () => {
      const rig = await tmEntityRig(SYSTEM);
      // The search's read answers only once the app has ended.
      let answer: (() => void) | undefined;
      rig.api.respond('customers/query', (call: TmFakeApiCall) => new Promise((resolve) => (answer = () => resolve(serve(customers(1))(call)))));
      const searching = pickers().binding('acme.Customer').search('a', new AbortController().signal);
      // A search before the Entities chunk waits for it, so the spec waits on the read reaching the server.
      await tmSettleUntil(() => answer !== undefined, "the search's read is sent");
      const pasting = pickers().ɵpasteResolver('acme.Customer', signal(null))(['1001 - Customer 1'], { locale: 'en', signal: new AbortController().signal });
      TestBed.resetTestingModule();
      answer!();

      await expect(searching).resolves.toEqual({ items: [] });
      await expect(pasting).resolves.toEqual(new Map());
      expect(bodies(rig, 'customers/query')).toHaveLength(1);
    });
  });
});

/** A findable row of the shared golden. */
interface GoldenFindable {
  readonly name: string;
  readonly rule: {
    readonly key: string;
    readonly twins?: readonly string[];
    readonly source?: string;
    readonly sourceType?: string;
    readonly prefix?: string;
    readonly prefixType?: string;
  };
  readonly shape: 'Primary' | 'PrimaryAndSecondary' | 'All';
  readonly rows: readonly TmJsonObject[];
  readonly text: string;
  readonly search: readonly number[];
  readonly paste: readonly number[];
}

/** The slots each of the golden's shapes admits. */
const SLOTS = { Primary: 1, PrimaryAndSecondary: 2, All: 3 } as const;

/**
 * The findable plan a golden rule implies under its shape: the key, the
 * admitted twins or the scalar source, and the prefix.
 *
 * @param row - The golden row.
 * @returns The plan.
 */
function findablePlan(row: Pick<GoldenFindable, 'rule' | 'shape'>): ɵTmFindablePlan {
  const term = (name: string, type: string): ɵTmPickerTerm => ({ name, json: name.charAt(0).toLowerCase() + name.slice(1), type: type as TmDataType });
  const { rule } = row;
  return {
    key: term(rule.key, 'integer'),
    slots: rule.twins !== undefined ? rule.twins.slice(0, SLOTS[row.shape]).map((twin) => term(twin, 'string')) : [term(rule.source!, rule.sourceType!)],
    prefix: rule.prefix === undefined ? null : term(rule.prefix, rule.prefixType ?? 'string'),
  };
}

describe('the findable golden', () => {
  const rows = (golden as unknown as { readonly findable: readonly GoldenFindable[] }).findable;

  it.each(rows.map((row) => [row.name, row] as const))('a search: %s', (_, row) => {
    const found = ɵtmFindable(findablePlan(row), row.text, ɵTM_SEARCH_MATCH);
    expect(row.rows.filter(found).map((candidate) => candidate['id'])).toEqual(row.search);
  });

  it.each(rows.map((row) => [row.name, row] as const))('a paste: %s', (_, row) => {
    const pasted = ɵtmPasteMatch(findablePlan(row), row.text, 'en');
    expect(row.rows.filter(pasted).map((candidate) => candidate['id'])).toEqual(row.paste);
  });
});

/** A search-text row of the shared golden: the text columns' match, each column by its kind. */
interface GoldenSearchText extends Pick<GoldenFindable, 'name' | 'rule' | 'shape' | 'rows' | 'text'> {
  /** The searchable columns and how each matches. */
  readonly searchable: Readonly<Record<string, 'Prefix' | 'Contains'>>;
  /** The ids the text columns' match finds. */
  readonly found: readonly number[];
}

/**
 * The text columns a cached search reads under a golden rule, as the
 * binding's plan lists them: the admitted slots, a text prefix, then the
 * admitted searchable columns, each once, a prefix-searchable one matched
 * from its start.
 *
 * @param row - The golden row.
 * @returns The columns.
 */
function searchColumns(row: GoldenSearchText): readonly ɵTmSearchColumn[] {
  const plan = findablePlan(row);
  const unadmitted = new Set((row.rule.twins ?? []).slice(SLOTS[row.shape]));
  const names = [...plan.slots.map((slot) => slot.name), ...(plan.prefix ? [plan.prefix.name] : []), ...Object.keys(row.searchable)];
  return [...new Set(names)]
    .filter((name) => !unadmitted.has(name))
    .map((name) => ({ name, json: name.charAt(0).toLowerCase() + name.slice(1), type: 'string', prefix: row.searchable[name] === 'Prefix' }));
}

describe('the search-text golden', () => {
  const rows = (golden as unknown as { readonly searchText: readonly GoldenSearchText[] }).searchText;

  it.each(rows.map((row) => [row.name, row] as const))('%s', (_, row) => {
    const columns = searchColumns(row);
    const folded = tmSearchNormalize(row.text);
    const found = row.rows.filter((candidate) =>
      ɵtmSearchMatches(
        columns,
        columns.map((column) => (typeof candidate[column.json] === 'string' ? tmSearchNormalize(candidate[column.json] as string) : null)),
        folded,
      ),
    );
    expect(found.map((candidate) => candidate['id'])).toEqual(row.found);
  });
});

/** A paste leaf of the paste-leaf golden: a rule, a shape, the labels, and the leaf the client writes of them. */
interface GoldenPasteLeaf extends Pick<GoldenFindable, 'name' | 'rule' | 'shape'> {
  /** The pasted labels. */
  readonly labels: readonly string[];
  /** The literals the leaf's lists hold. */
  readonly literals: number;
  /** The leaf. */
  readonly leaf: string;
}

describe('the paste-leaf golden', () => {
  const leaves = (pasteGolden as unknown as { readonly leaves: readonly GoldenPasteLeaf[] }).leaves;

  it.each(leaves.map((row) => [row.name, row] as const))('%s', async (_, row) => {
    // The client writes the golden's leaf of its labels, and reads them in that one leaf.
    const plan = findablePlan(row);
    expect(ɵtmPasteLeaf(plan, row.labels)).toEqual({ text: row.leaf, literals: row.literals });
    const read = vi.fn<(leaf: string) => Promise<readonly TmJsonObject[]>>(() => Promise.resolve([]));
    await ɵtmResolveLabels(plan, row.labels, 8192, 10000, 'en', read);
    expect(read.mock.calls).toEqual([[row.leaf]]);

    // Each is as full as a leaf gets: at the literals' ceiling, or near the longest filter.
    expectWithinLimits([row.leaf]);
    expect(row.literals >= ɵTM_PIPELINE_LIMITS.maxParameters / 2 - 2 || row.leaf.length > 8000).toBe(true);
  });
});
