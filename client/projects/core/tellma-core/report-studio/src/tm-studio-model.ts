// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type {
  TmDataType,
  TmJson,
  TmReportChoice,
  TmReportColumn,
  TmReportDimension,
  TmReportDisplay,
  TmReportDocument,
  TmReportKind,
  TmReportOrder,
  TmReportResult,
  TmReportTerm,
  TmReportValueType,
} from '@tellma/core';
import { tmQxLex } from '@tellma/core/entity';
import type { TmPathNode } from '@tellma/core/path-picker';

// The studio's document rules, free of Angular (spec 0034 §12.3–§12.6,
// spec 0033 §3): which block each kind writes, the term lists each kind
// edits and the drops each takes, the terms a field becomes, the order
// items a move or a removal renumbers, the displays a type offers, the
// preview's column for a term and its distinct values, and the text the
// save writes. The studio's state reads and writes the document through
// these, so the rules are tested alone.

/** The document member each kind writes its terms in. Internal. */
export type ɵTmStudioBlock = 'list' | 'summary' | 'pivot' | 'chart';

/**
 * A term list the studio edits: the list's or the summary's columns, the
 * pivot's rows, columns, measures and the first row's attributes, and the
 * chart's dimensions and its one measure. Internal.
 */
export type ɵTmStudioList = 'columns' | 'rows' | 'pivotColumns' | 'measures' | 'dimensions' | 'measure' | 'attributes';

/** Where a field can be added: a term list, the summary's sum zone, or an expression. Internal. */
export type ɵTmStudioTarget = ɵTmStudioList | 'sum' | 'filter' | 'having';

/** The block of each kind. */
export const ɵTM_STUDIO_BLOCKS: Readonly<Record<TmReportKind, ɵTmStudioBlock>> = { List: 'list', Summary: 'summary', Pivot: 'pivot', Chart: 'chart' };

/** The kinds, in the Report type control's order. */
export const ɵTM_STUDIO_KINDS: readonly TmReportKind[] = ['List', 'Summary', 'Pivot', 'Chart'];

/** The term lists each kind edits, in the panel's order. */
export const ɵTM_STUDIO_LISTS: Readonly<Record<TmReportKind, readonly ɵTmStudioList[]>> = {
  List: ['columns'],
  Summary: ['columns'],
  Pivot: ['rows', 'pivotColumns', 'measures'],
  Chart: ['dimensions', 'measure'],
};

// Spec 0033 §3.4 rule 3 and rule 9: the most terms each list holds.
/** The most terms each list holds; a summary's columns and a chart's dimensions hold fewer. */
export const ɵTM_STUDIO_MAX: Readonly<Record<ɵTmStudioList, number>> = {
  columns: 100,
  rows: 5,
  pivotColumns: 3,
  measures: 20,
  dimensions: 2,
  measure: 1,
  attributes: 50,
};

// Spec 0033 §3.4 rule 3: a summary holds 1 to 50 columns.
/** The most columns a summary holds. */
export const ɵTM_STUDIO_SUMMARY_COLUMNS = 50;

// Spec 0033 §3.4 rule 8.
/** The largest `top` each kind takes. */
export const ɵTM_STUDIO_TOP: Readonly<Record<TmReportKind, number>> = { List: 10_000, Summary: 1_000, Pivot: 0, Chart: 1_000 };

// Spec 0033 §3.4 rule 11.
/** The most labels a Labels table holds. */
export const ɵTM_STUDIO_CHOICES = 100;

// Spec 0034 §12.3: the Chart type control's groups.
/** The chart types in the Chart type control's groups. */
export const ɵTM_STUDIO_CHART_GROUPS: readonly { readonly key: string; readonly types: readonly string[] }[] = [
  { key: 'comparison', types: ['column', 'bar'] },
  { key: 'trend', types: ['line', 'area'] },
  { key: 'part', types: ['pie', 'doughnut'] },
  { key: 'other', types: ['card'] },
];

// Spec 0008 §10.2.
/** Queryex's aggregations, lower-cased. */
const AGGREGATIONS: ReadonlySet<string> = new Set(['count', 'sum', 'avg', 'min', 'max']);

/** The value types that sum. */
const NUMERIC: ReadonlySet<TmDataType> = new Set(['integer', 'decimal', 'float']);

// Spec 0033 §3.2: each Queryex type's displays, its default first.
/** The displays each value type takes, its default first. */
const DISPLAYS: Readonly<Partial<Record<TmReportValueType, readonly TmReportDisplay[]>>> = {
  Numeric: ['number', 'integer', 'percent', 'monthName', 'weekdayName', 'enum'],
  String: ['text', 'enum'],
  Date: ['date', 'month', 'quarter', 'year'],
  DateTime: ['datetime', 'date'],
  DateTimeOffset: ['instant', 'date'],
  Bool: ['bool', 'enum'],
  Guid: ['text'],
};

/** The displays whose values take decimals. */
export const ɵTM_STUDIO_DECIMAL_DISPLAYS: ReadonlySet<TmReportDisplay> = new Set(['number', 'percent']);

/** The displays whose values take digit grouping. */
export const ɵTM_STUDIO_GROUPED_DISPLAYS: ReadonlySet<TmReportDisplay> = new Set(['number', 'percent', 'integer']);

/** The displays that take a date style. */
export const ɵTM_STUDIO_DATED_DISPLAYS: ReadonlySet<TmReportDisplay> = new Set(['date', 'datetime', 'instant']);

// Spec 0034 §12.3: format.calendar for month, quarter, year and month name.
/** The displays that take a calendar. */
export const ɵTM_STUDIO_CALENDAR_DISPLAYS: ReadonlySet<TmReportDisplay> = new Set(['month', 'quarter', 'year', 'monthName']);

/** Each property type's Queryex type. */
const VALUE_TYPES: Readonly<Partial<Record<TmDataType, TmReportValueType>>> = {
  string: 'String',
  enum: 'String',
  integer: 'Numeric',
  decimal: 'Numeric',
  float: 'Numeric',
  bool: 'Bool',
  date: 'Date',
  datetime: 'DateTime',
  instant: 'DateTimeOffset',
  guid: 'Guid',
};

/**
 * The Queryex type of a property type.
 *
 * @param type - The property's type.
 * @returns Its Queryex type, or `null` for one a report cannot show.
 */
export function ɵtmStudioValueType(type: TmDataType | null | undefined): TmReportValueType | null {
  return type === null || type === undefined ? null : (VALUE_TYPES[type] ?? null);
}

/**
 * The displays a value type takes, its default first.
 *
 * @param type - The term's Queryex type, or `null` when unknown.
 * @returns The displays; none for a type that takes no override, or an unknown one.
 */
export function ɵtmStudioDisplays(type: TmReportValueType | null): readonly TmReportDisplay[] {
  return type === null ? [] : (DISPLAYS[type] ?? []);
}

// Spec 0033 §3.2: the displays a date part or an enum takes by default.
/** The display a wrapping call takes by default, by the call's lower-cased name. */
const CALL_DISPLAYS: Readonly<Record<string, TmReportDisplay>> = {
  startofyear: 'year',
  startofquarter: 'quarter',
  startofmonth: 'month',
  month: 'monthName',
  weekday: 'weekdayName',
  year: 'integer',
  quarter: 'integer',
  day: 'integer',
  week: 'integer',
};

/** The Queryex type a wrapping call returns, by the call's lower-cased name, where the call alone says. */
const CALL_TYPES: Readonly<Record<string, TmReportValueType>> = {
  startofyear: 'Date',
  startofquarter: 'Date',
  startofmonth: 'Date',
  startofweek: 'Date',
  startofday: 'Date',
  year: 'Numeric',
  quarter: 'Numeric',
  month: 'Numeric',
  week: 'Numeric',
  day: 'Numeric',
  weekday: 'Numeric',
  count: 'Numeric',
  sum: 'Numeric',
  avg: 'Numeric',
};

/**
 * The name of the call that wraps a whole expression, such as `month` for
 * `month(d)`, but none for `month(d) + 1`.
 *
 * @param expr - The expression.
 * @returns The call's lower-cased name, or `null` when no call wraps it all.
 */
function outerCall(expr: string): string | null {
  const tokens = tmQxLex(expr).tokens;
  const [first] = tokens;
  if (first?.kind !== 'identifier' || first.call !== true) {
    return null;
  }
  // The parenthesis the call opens must close on the last token.
  let depth = 0;
  for (let index = 1; index < tokens.length; index++) {
    const text = tokens[index]!.text;
    depth += text === '(' ? 1 : text === ')' ? -1 : 0;
    if (depth === 0) {
      return index === tokens.length - 1 ? first.text.toLowerCase() : null;
    }
  }
  return null;
}

/**
 * The Queryex type of an expression whose outermost call says it, such as
 * a date part or a count, before any check has typed it.
 *
 * @param expr - The expression.
 * @returns The type, or `null` when the call does not say.
 */
export function ɵtmStudioExprType(expr: string): TmReportValueType | null {
  return CALL_TYPES[outerCall(expr) ?? ''] ?? null;
}

// Spec 0033 §3.2: the display follows the outermost call of the expression.
/**
 * The display a term takes when it sets none, as the server resolves it:
 * the date part's own when one wraps the whole expression, an enum
 * property's labels, else its type's first.
 *
 * @param term - The term.
 * @param type - The term's Queryex type, or `null` when unknown.
 * @param enumerated - Whether the term's path ends in an enum property.
 * @returns The display, or `null` when the type is unknown or takes none.
 */
export function ɵtmStudioDefaultDisplay(term: TmReportTerm, type: TmReportValueType | null, enumerated: boolean): TmReportDisplay | null {
  const display = term.expr === undefined ? undefined : CALL_DISPLAYS[outerCall(term.expr) ?? ''];
  if (display !== undefined) {
    return display;
  }
  if (enumerated) {
    return 'enum';
  }
  return ɵtmStudioDisplays(type)[0] ?? null;
}

/**
 * A kind's empty block, as a kind opened for the first time starts.
 *
 * @param kind - The kind.
 * @returns The block.
 */
export function ɵtmStudioEmptyBlock(kind: TmReportKind): NonNullable<TmReportDocument[ɵTmStudioBlock]> {
  switch (kind) {
    case 'List':
      return { columns: [] };
    case 'Summary':
      return { columns: [] };
    case 'Pivot':
      return { rows: [], columns: [], measures: [] };
    case 'Chart':
      // The measure slot starts empty: the save's validation names it until a field fills it.
      return { type: 'column', dimensions: [] } as unknown as NonNullable<TmReportDocument['chart']>;
  }
}

// Spec 0034 §12.2: a root change clears paths and expressions. What names
// neither stays: Top, a pivot's totals, a chart's type, order and options.
/**
 * The document for a new root: every type's block keeps the members that
 * name no path or expression, and loses its terms, orders and condition; the
 * filter and the drill-through columns go, and the parameters stay.
 *
 * @param document - The document under the old root.
 * @param kind - The active kind, whose block the result always holds.
 * @returns The document.
 */
export function ɵtmStudioRerooted(document: TmReportDocument, kind: TmReportKind): TmReportDocument {
  const { list, summary, pivot, chart } = document;
  const top = (block: { readonly top?: number } | undefined): { readonly top?: number } => (block?.top === undefined ? {} : { top: block.top });
  const next: Record<string, unknown> = {
    formatVersion: document.formatVersion,
    ...(document.parameters !== undefined && { parameters: document.parameters }),
    ...(list !== undefined && { list: { columns: [], ...top(list) } }),
    // A summary's totals need a column that aggregates, which goes with the terms.
    ...(summary !== undefined && { summary: { columns: [], ...top(summary) } }),
    ...(pivot !== undefined && {
      pivot: {
        rows: [],
        columns: [],
        measures: [],
        ...(pivot.rowTotals !== undefined && { rowTotals: pivot.rowTotals }),
        ...(pivot.columnTotals !== undefined && { columnTotals: pivot.columnTotals }),
      },
    }),
    ...(chart !== undefined && {
      chart: {
        type: chart.type,
        dimensions: [],
        ...top(chart),
        ...(chart.orderBy !== undefined && { orderBy: chart.orderBy }),
        ...(chart.order !== undefined && { order: chart.order }),
        ...(chart.options !== undefined && { options: chart.options }),
      },
    }),
  };
  const block = ɵTM_STUDIO_BLOCKS[kind];
  next[block] ??= ɵtmStudioEmptyBlock(kind);
  return next as unknown as TmReportDocument;
}

/**
 * The document a record's `definitionJson` holds: its JSON text, or the
 * object itself; an unreadable or absent one is an empty document of the
 * kind.
 *
 * @param definition - The record's `definitionJson`.
 * @param kind - The record's kind, whose block an empty document starts with.
 * @returns The document.
 */
export function ɵtmStudioParse(definition: TmJson | undefined, kind: TmReportKind): TmReportDocument {
  let parsed: unknown = definition;
  if (typeof definition === 'string') {
    try {
      parsed = JSON.parse(definition);
    } catch {
      parsed = null;
    }
  }
  const document = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as TmReportDocument) : { formatVersion: 1 as const };
  const block = ɵTM_STUDIO_BLOCKS[kind];
  return document[block] === undefined ? { ...document, [block]: ɵtmStudioEmptyBlock(kind) } : document;
}

// Spec 0033 §3.3: a list's rows open their own record, so it writes no drill-through columns.
/**
 * The document's text as the save writes it: the active kind's block alone,
 * with no blank expression, empty order or empty list of drill-through
 * columns, and none at all for a list, whose rows open their own record.
 *
 * @param document - The document.
 * @param kind - The active kind.
 * @returns The document to write.
 */
export function ɵtmStudioWritten(document: TmReportDocument, kind: TmReportKind): TmReportDocument {
  const block = ɵTM_STUDIO_BLOCKS[kind];
  const { formatVersion, parameters, filter, drillColumns } = document;
  const body = prune(document[block]) as Record<string, unknown>;
  return {
    formatVersion,
    ...(parameters !== undefined && parameters.length > 0 && { parameters }),
    ...(filter !== undefined && filter.trim() !== '' && { filter }),
    [block]: body,
    ...(kind !== 'List' && drillColumns !== undefined && drillColumns.length > 0 && { drillColumns }),
  } as TmReportDocument;
}

/**
 * A block without the members the studio leaves blank: an empty `having`
 * or `orderBy`, and an absent `top`.
 *
 * @param block - The block.
 * @returns The block to write.
 */
function prune(block: unknown): unknown {
  const kept: Record<string, unknown> = {};
  for (const [name, value] of Object.entries((block ?? {}) as Record<string, unknown>)) {
    const blank =
      value === undefined ||
      value === null ||
      (name === 'having' && typeof value === 'string' && value.trim() === '') ||
      (name === 'orderBy' && Array.isArray(value) && value.length === 0) ||
      (name === 'options' && typeof value === 'object' && Object.keys(value as object).length === 0);
    if (!blank) {
      kept[name] = value;
    }
  }
  return kept;
}

/**
 * The terms of one of the active kind's lists.
 *
 * @param document - The document.
 * @param kind - The active kind.
 * @param list - The list.
 * @returns The terms; none for a list the kind does not have.
 */
export function ɵtmStudioTerms(document: TmReportDocument, kind: TmReportKind, list: ɵTmStudioList): readonly TmReportDimension[] {
  switch (list) {
    case 'columns':
      return (kind === 'List' ? document.list?.columns : kind === 'Summary' ? document.summary?.columns : undefined) ?? [];
    case 'rows':
      return document.pivot?.rows ?? [];
    case 'pivotColumns':
      return document.pivot?.columns ?? [];
    case 'measures':
      return document.pivot?.measures ?? [];
    case 'attributes':
      return document.pivot?.rows[0]?.attributes ?? [];
    case 'dimensions':
      return document.chart?.dimensions ?? [];
    case 'measure': {
      const measure = document.chart?.measure as TmReportTerm | undefined;
      return measure === undefined ? [] : [measure];
    }
  }
}

/**
 * The document with one list's terms replaced. A list's or a summary's
 * order items that name a column by its index follow it: a moved column's
 * item takes its new index, and a removed column's item goes.
 *
 * @param document - The document.
 * @param kind - The active kind.
 * @param list - The list.
 * @param terms - The list's new terms.
 * @returns The new document.
 */
export function ɵtmStudioWithTerms(
  document: TmReportDocument,
  kind: TmReportKind,
  list: ɵTmStudioList,
  terms: readonly TmReportDimension[],
): TmReportDocument {
  switch (list) {
    case 'columns': {
      const block = kind === 'List' ? document.list : document.summary;
      const before = block?.columns ?? [];
      const orderBy = renumber(block?.orderBy, before, terms);
      const next = { ...block, columns: terms, ...(orderBy !== undefined && { orderBy }) };
      if (kind === 'List') {
        return { ...document, list: next };
      }
      // Spec 0033 §3.4 rule 6: totals need a measure, so a summary that loses its last one stops showing them.
      const measured = terms.some((term) => ɵtmStudioAggregates(term.expr));
      return { ...document, summary: measured ? next : ɵtmStudioWithout(next as NonNullable<TmReportDocument['summary']>, 'totals') };
    }
    case 'rows': {
      const pivot = document.pivot ?? { rows: [], columns: [], measures: [] };
      // Attributes belong under a single row dimension (spec 0033 §3.4 rule 6): a second row drops them.
      const rows = terms.length > 1 ? terms.map((row) => (row.attributes === undefined ? row : withoutAttributes(row))) : terms;
      return { ...document, pivot: { ...pivot, rows } };
    }
    case 'pivotColumns':
      return { ...document, pivot: { ...(document.pivot ?? { rows: [], measures: [] }), columns: terms } };
    case 'measures':
      return { ...document, pivot: { ...(document.pivot ?? { rows: [], columns: [] }), measures: terms } };
    case 'attributes': {
      const pivot = document.pivot;
      const row = pivot?.rows[0];
      if (pivot === undefined || row === undefined) {
        return document;
      }
      const next = terms.length === 0 ? withoutAttributes(row) : { ...row, attributes: terms };
      return { ...document, pivot: { ...pivot, rows: [next, ...pivot.rows.slice(1)] } };
    }
    case 'dimensions':
      return { ...document, chart: { ...(document.chart ?? (ɵtmStudioEmptyBlock('Chart') as NonNullable<TmReportDocument['chart']>)), dimensions: terms } };
    case 'measure': {
      const chart = ɵtmStudioWithout((document.chart ?? ɵtmStudioEmptyBlock('Chart')) as NonNullable<TmReportDocument['chart']>, 'measure');
      return { ...document, chart: (terms[0] === undefined ? chart : { ...chart, measure: terms[0] }) as NonNullable<TmReportDocument['chart']> };
    }
  }
}

/**
 * A row dimension without its attributes.
 *
 * @param row - The row.
 * @returns The row without them.
 */
function withoutAttributes(row: TmReportDimension): TmReportDimension {
  return ɵtmStudioWithout(row, 'attributes');
}

/**
 * A copy of an object without some of its members.
 *
 * @param value - The object.
 * @param names - The members to leave out.
 * @returns The copy.
 */
export function ɵtmStudioWithout<T extends object, K extends keyof T>(value: T, ...names: readonly K[]): Omit<T, K> {
  const copy = { ...value };
  for (const name of names) {
    delete copy[name];
  }
  return copy;
}

/**
 * Renumbers the order items that name a column by index after the columns
 * changed: an item follows its column by identity, an edit in place keeps
 * its index, and an item whose column went is dropped.
 *
 * @param orderBy - The order items.
 * @param before - The columns before the change.
 * @param after - The columns after it.
 * @returns The renumbered items, or `undefined` when there were none.
 */
function renumber(orderBy: readonly TmReportOrder[] | undefined, before: readonly TmReportTerm[], after: readonly TmReportTerm[]): readonly TmReportOrder[] | undefined {
  if (orderBy === undefined) {
    return undefined;
  }
  const kept: TmReportOrder[] = [];
  for (const order of orderBy) {
    if (order.term === undefined) {
      kept.push(order);
      continue;
    }
    const moved = after.indexOf(before[order.term] as TmReportTerm);
    // The same number of columns with the old one gone is an edit in place: the item keeps its index.
    const index = moved !== -1 ? moved : before.length === after.length ? order.term : -1;
    if (index !== -1) {
      kept.push(index === order.term ? order : { ...order, term: index });
    }
  }
  return kept;
}

// Spec 0034 §12.5: the drops each list takes.
/**
 * Whether a list takes a field: a measure list takes any field but a date
 * part; the attributes take the row dimension's own
 * paths, under its path; every other list takes any field.
 *
 * @param list - The list or the summary's sum zone.
 * @param node - The field.
 * @param dimension - The row dimension the attributes belong to, for `attributes`.
 * @returns Whether the list takes it.
 */
export function ɵtmStudioAccepts(list: ɵTmStudioList | 'sum', node: TmPathNode, dimension?: TmReportTerm): boolean {
  switch (list) {
    case 'measures':
    case 'measure':
    case 'sum':
      return node.expr === undefined;
    case 'attributes':
      return node.expr === undefined && dimension?.path !== undefined && node.key.startsWith(`${dimension.path}.`);
    default:
      return true;
  }
}

// Spec 0034 §12.5: the term a drop adds.
/**
 * The term a field becomes in a list: a path, or a date part's expression; in a measure list, the sum of a number, or the count
 * of anything else, by its foreign key for a navigation.
 *
 * @param list - The list or the summary's sum zone.
 * @param node - The field.
 * @param text - The field's Queryex text: its path, a navigation's foreign-key path, or a date part's expression.
 * @returns The term.
 */
export function ɵtmStudioTermOf(list: ɵTmStudioList | 'sum', node: TmPathNode, text: string): TmReportDimension {
  if (list === 'measures' || list === 'measure' || list === 'sum') {
    const numeric = node.kind === 'value' && node.type !== null && NUMERIC.has(node.type);
    return { expr: numeric ? `sum(${text})` : `count(${text})` };
  }
  return node.expr === undefined ? { path: node.key } : { expr: node.expr };
}

/**
 * Whether an expression aggregates: it calls `count`, `sum`, `avg`, `min`
 * or `max` anywhere.
 *
 * @param expr - The expression.
 * @returns Whether it aggregates.
 */
export function ɵtmStudioAggregates(expr: string | undefined): boolean {
  if (expr === undefined) {
    return false;
  }
  return tmQxLex(expr).tokens.some((token) => token.kind === 'identifier' && token.call === true && AGGREGATIONS.has(token.text.toLowerCase()));
}

/**
 * A term's text as its row and its editor show it: the path, else the expression.
 *
 * @param term - The term.
 * @returns The text.
 */
export function ɵtmStudioText(term: TmReportTerm): string {
  return term.path ?? term.expr ?? '';
}

// Spec 0033 §3.1: the save rewrites a bare path as a path.
/**
 * The term an edited expression becomes: a bare path is stored as a path,
 * as the save would rewrite it, and anything else as an expression; the
 * term's other members stay.
 *
 * @param term - The term.
 * @param text - The edited text.
 * @returns The new term.
 */
export function ɵtmStudioWithText<T extends TmReportTerm>(term: T, text: string): T {
  const rest = ɵtmStudioWithout(term, 'path', 'expr');
  const trimmed = text.trim();
  const tokens = tmQxLex(trimmed).tokens;
  // A path is identifiers joined by single dots.
  const bare =
    tokens.length > 0 &&
    tokens.length % 2 === 1 &&
    tokens.every((token, index) => (index % 2 === 0 ? token.kind === 'identifier' : token.text === '.'));
  return (bare ? { ...rest, path: trimmed } : { ...rest, expr: text }) as T;
}

// Spec 0033 §3.2: the server judges each format member against the display in effect.
/**
 * A term without the members its display in effect no longer takes: a
 * display its type does not offer, and the format members the editor no
 * longer shows (decimals, grouping, a date style or a calendar a display
 * does not take, and labels or a named enum outside the enum display, or a
 * named enum the term's property does not name).
 *
 * @param term - The term.
 * @param displays - The displays the term's type offers; none when its type is unknown.
 * @param fallback - The display in effect when the term sets none.
 * @param named - The named enum the term's property names, or `null`.
 * @returns The term, or a copy without those members.
 */
export function ɵtmStudioFit<T extends TmReportTerm>(term: T, displays: readonly TmReportDisplay[], fallback: TmReportDisplay | null, named: string | null): T {
  const fitted: TmReportTerm = term.display !== undefined && !displays.includes(term.display) ? ɵtmStudioWithout<TmReportTerm, 'display'>(term, 'display') : term;
  const format = fitted.format;
  if (format === undefined) {
    return fitted as T;
  }
  const display = fitted.display ?? fallback;
  const takes = (displaysOf: ReadonlySet<TmReportDisplay>): boolean => display !== null && displaysOf.has(display);
  const labelled = display === 'enum';
  // Each member the display decides, by whether the display in effect takes it; any other member stays.
  const rules: Readonly<Record<string, (value: unknown) => boolean>> = {
    decimals: () => takes(ɵTM_STUDIO_DECIMAL_DISPLAYS),
    grouping: () => takes(ɵTM_STUDIO_GROUPED_DISPLAYS),
    dateStyle: () => takes(ɵTM_STUDIO_DATED_DISPLAYS),
    calendar: () => takes(ɵTM_STUDIO_CALENDAR_DISPLAYS),
    choices: () => labelled,
    enum: (value) => labelled && value === named,
  };
  const kept: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(format)) {
    if (rules[name]?.(value) ?? true) {
      kept[name] = value;
    }
  }
  if (Object.keys(kept).length === Object.keys(format).length) {
    return fitted as T;
  }
  const rest = ɵtmStudioWithout<TmReportTerm, 'format'>(fitted, 'format');
  return (Object.keys(kept).length === 0 ? rest : { ...rest, format: kept }) as T;
}

/**
 * The preview's column for a term: among the columns of the term's role (a
 * list's or a summary's columns, a pivot axis's dimensions, the attributes,
 * the measures, a chart's dimensions or its measure), the one that names the
 * term's own path or expression, preferring the one at the term's position
 * when two name the same. A term changed since the preview ran has none.
 *
 * @param result - The preview's result, of the active kind.
 * @param list - The term's list.
 * @param index - The term's position in it.
 * @param term - The term as it stands.
 * @returns The column, or `undefined` when the result has none for the term.
 */
export function ɵtmStudioColumn(
  result: TmReportResult | undefined,
  list: ɵTmStudioList,
  index: number,
  term: TmReportTerm | undefined,
): TmReportColumn | undefined {
  if (result === undefined || term === undefined) {
    return undefined;
  }
  const columns = result.columns;
  // The role's columns in the order the definition lists them.
  let candidates: readonly TmReportColumn[];
  switch (list) {
    case 'columns':
      candidates = columns;
      break;
    case 'rows':
    case 'pivotColumns': {
      const axis = list === 'rows' ? 0 : 1;
      candidates = columns
        .filter((column) => column.role === 'Dimension' && column.axis === axis)
        .sort((a, b) => (a.dimension ?? 0) - (b.dimension ?? 0));
      break;
    }
    case 'attributes':
      candidates = columns.filter((column) => column.role === 'Attribute');
      break;
    case 'measures':
    case 'measure':
      candidates = columns.filter((column) => column.role === 'Measure');
      break;
    case 'dimensions':
      candidates = columns.filter((column) => column.role !== 'Measure');
      break;
  }
  // A column is the term's only while it names the same path or expression:
  // the preview runs on Refresh, so a reorder, a removal or an edit since
  // then leaves another term's column at this position.
  const same = (column: TmReportColumn): boolean =>
    (column.path ?? undefined) === (term.path ?? undefined) && (column.expression ?? undefined) === (term.expr ?? undefined);
  const at = candidates[index];
  return at !== undefined && same(at) ? at : candidates.find(same);
}

/**
 * The distinct values the preview holds for a term, in their order: a
 * table's cells of its column, or a pivot dimension's member keys.
 *
 * @param result - The preview's result.
 * @param column - The term's column.
 * @returns The values; none for a column the result has no cells of.
 */
export function ɵtmStudioValues(result: TmReportResult | undefined, column: TmReportColumn | undefined): readonly (string | number | boolean)[] {
  if (result === undefined || column === undefined) {
    return [];
  }
  const values: (string | number | boolean)[] = [];
  const seen = new Set<string>();
  const add = (value: TmJson | undefined): void => {
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
      return;
    }
    // Text matches ignoring case, as SQL groups it (spec 0033 §3.2).
    const folded = typeof value === 'string' ? `s:${value.toLowerCase()}` : `${typeof value}:${String(value)}`;
    if (!seen.has(folded)) {
      seen.add(folded);
      values.push(value);
    }
  };
  const ordinal = result.columns.indexOf(column);
  if (result.table !== undefined && ordinal !== -1) {
    const cell = result.table.columnOrdinals[ordinal]?.[0];
    if (cell !== undefined) {
      for (const row of result.table.rows.rows) {
        add(row[cell]);
      }
    }
  } else if (result.cube !== undefined && column.role === 'Dimension') {
    const members = column.axis === 1 ? result.cube.columnMembers : result.cube.rowMembers;
    for (const member of members) {
      if (member.kind === 'Member' && member.dimension === column.dimension) {
        add(member.key);
      }
    }
  }
  return values;
}

// Spec 0034 §12.3: Fill from preview, capped at 100 labels.
/**
 * Adds a label row for each value that has none, up to the 100 a report
 * keeps.
 *
 * @param choices - The labels so far.
 * @param values - The values the preview holds.
 * @returns The labels, and whether some values were left out at the cap.
 */
export function ɵtmStudioFill(
  choices: readonly TmReportChoice[],
  values: readonly (string | number | boolean)[],
): { readonly choices: readonly TmReportChoice[]; readonly capped: boolean; readonly added: number } {
  const key = (value: string | number | boolean): string => (typeof value === 'string' ? `s:${value.toLowerCase()}` : `v:${String(value)}`);
  const known = new Set(choices.map((choice) => key(choice.value)));
  const next = [...choices];
  let capped = false;
  for (const value of values) {
    if (known.has(key(value))) {
      continue;
    }
    if (next.length >= ɵTM_STUDIO_CHOICES) {
      capped = true;
      break;
    }
    known.add(key(value));
    next.push({ value });
  }
  return { choices: next, capped, added: next.length - choices.length };
}
