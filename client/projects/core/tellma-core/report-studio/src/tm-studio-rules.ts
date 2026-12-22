// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type {
  TmJson,
  TmPathResolution,
  TmReportDimension,
  TmReportDocument,
  TmReportFormat,
  TmReportKind,
  TmReportOrder,
  TmReportResult,
} from '@tellma/core';
import { tmQxLex } from '@tellma/core/entity';
import { tmQxParameters } from '@tellma/core/expression-editor';
import type { TmReportOverlay } from '@tellma/core/reports';

import { ɵtmStudioAggregates, ɵtmStudioExprType, ɵtmStudioValueType, ɵTM_STUDIO_BLOCKS, ɵTM_STUDIO_TOP, type ɵTmStudioList } from './tm-studio-model';

// The studio's validation rules, free of Angular (spec 0034 §12.7, §12.8):
// the structural rules of spec 0033 mirrored on every keystroke (§3.4 rule
// 3's counts, rules 4 and 7 to 10, and §4.5's parameters), the clauses the
// shared Queryex draft checks with each term's span in them, the place a
// server's pointer names, the parameters the expressions name, and the
// line between an edit the preview must run again for and one an overlay
// re-renders with no request. Every pointer is an RFC 6901 pointer into the
// document the save writes, as the server's are.

/** A problem with the document, where it sits and how to word it. Internal. */
export interface ɵTmStudioProblem {
  /** The code: a Core string key's code, such as `Report.TermCount`, or an engine code, such as `QX4010`. */
  readonly code: string;
  /** The pointer into the written document; empty for the record as a whole. */
  readonly pointer: string;
  /** The message's arguments, the pointer among them. */
  readonly args: Readonly<Record<string, TmJson>>;
  /** The span's first UTF-16 code unit in the text the pointer names, for an expression's problem. */
  readonly start?: number;
  /** The span's length. */
  readonly length?: number;
}

/** What a pointer names in the studio: the section that counts it, and the item and member in it. Internal. */
export interface ɵTmStudioSource {
  /**
   * The section: `general`, `parameters`, `filter`, `having`, `orderBy`,
   * `top`, `chartType`, `options`, `drillColumns`, or a term list.
   */
  readonly section: string;
  /** The term's list, for a term. */
  readonly list?: ɵTmStudioList;
  /** The term's, the order item's or the parameter's index. */
  readonly index?: number;
  /** The member under the item, such as `expr`, `display` or `default`. */
  readonly member?: string;
}

/** The clauses the shared draft checks beside the filter and the having. Internal. */
export type ɵTmStudioJoinedClause = 'select' | 'measures' | 'orderBy';

/** A term's or an order item's text in a joined clause. Internal. */
export interface ɵTmStudioPiece {
  /** The clause. */
  readonly clause: ɵTmStudioJoinedClause;
  /** The pointer of the text in the written document, such as `/pivot/measures/0/expr`. */
  readonly pointer: string;
  /** Where the text starts in the clause. */
  readonly start: number;
  /** The text's length. */
  readonly length: number;
}

/** The joined clauses, each term's place in them, and the terms left out of them. Internal. */
export interface ɵTmStudioJoined {
  /** Each clause's text. */
  readonly texts: Readonly<Record<ɵTmStudioJoinedClause, string>>;
  /** The pieces, in their clauses' order. */
  readonly pieces: readonly ɵTmStudioPiece[];
  /** The problems of the terms left out: a lexer's, or unbalanced parentheses, which would garble the rest. */
  readonly problems: readonly ɵTmStudioProblem[];
}

/** What the rules read of the tenant's schema. Internal. */
export interface ɵTmStudioSchema {
  /**
   * Reads a column key against the report's root.
   *
   * @param path - The key.
   * @returns The resolution, or `null` when it does not resolve.
   */
  resolve(path: string): TmPathResolution | null;
  /**
   * Whether an entity's records form a tree.
   *
   * @param entity - The entity's name.
   * @returns Whether it is a tree.
   */
  tree(entity: string): boolean;
}

// Spec 0033 §3.4 rule 3 and §4.5.
/** The fewest and most terms of each block's lists, by member. */
const COUNTS: Readonly<Record<string, Readonly<Record<string, readonly [number, number]>>>> = {
  list: { columns: [1, 100] },
  summary: { columns: [1, 50] },
  pivot: { rows: [0, 5], columns: [0, 3], measures: [1, 20] },
};

/** The most drill-through columns. */
const MAX_DRILL = 50;

/** The most parameters a report stores, the names its expressions use that the list lacks included. */
const MAX_PARAMETERS = 20;

// Spec 0033 §3.4 rule 9.
/** The fewest and most dimensions of each chart type. */
const CHART_DIMENSIONS: Readonly<Record<string, readonly [number, number]>> = { pie: [1, 1], doughnut: [1, 1], card: [0, 0] };

/** The displays a chart's measure takes: an axis cannot plot labels. */
const PLOTTED: ReadonlySet<string> = new Set(['number', 'integer', 'percent']);

// Spec 0033 §4.1.
/** A parameter key's grammar. */
const PARAMETER_KEY = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

// Spec 0034 §12.8.
/** The presentation members of a term: an overlay re-renders them with no request. */
const PRESENTATION = ['label1', 'label2', 'label3', 'labelKey', 'display', 'format', 'expand'] as const;

/** The document member of each term list, under its block. */
const MEMBERS: Readonly<Record<ɵTmStudioList, string>> = {
  columns: 'columns',
  rows: 'rows',
  pivotColumns: 'columns',
  measures: 'measures',
  dimensions: 'dimensions',
  measure: 'measure',
  attributes: 'rows/0/attributes',
};

/** The term lists of each kind's block, with the attributes under a pivot's rows. */
const LISTS: Readonly<Record<TmReportKind, readonly ɵTmStudioList[]>> = {
  List: ['columns'],
  Summary: ['columns'],
  Pivot: ['rows', 'pivotColumns', 'attributes', 'measures'],
  Chart: ['dimensions', 'measure'],
};

/**
 * A term list's terms in a document.
 *
 * @param document - The document.
 * @param kind - The kind.
 * @param list - The list.
 * @returns The terms; none for a list the kind does not have.
 */
function termsOf(document: TmReportDocument, kind: TmReportKind, list: ɵTmStudioList): readonly TmReportDimension[] {
  const block = document[ɵTM_STUDIO_BLOCKS[kind]] as Readonly<Record<string, unknown>> | undefined;
  if (list === 'attributes') {
    const rows = (block?.['rows'] as readonly TmReportDimension[] | undefined) ?? [];
    return rows.length === 1 ? (rows[0]!.attributes ?? []) : [];
  }
  const terms = block?.[MEMBERS[list]];
  return list === 'measure' ? (terms === undefined ? [] : [terms as TmReportDimension]) : ((terms as readonly TmReportDimension[] | undefined) ?? []);
}

/**
 * A term's pointer.
 *
 * @param kind - The kind.
 * @param list - The term's list.
 * @param index - Its index.
 * @returns The pointer, such as `/pivot/measures/0`.
 */
export function ɵtmStudioTermPointer(kind: TmReportKind, list: ɵTmStudioList, index: number): string {
  const at = `/${ɵTM_STUDIO_BLOCKS[kind]}/${MEMBERS[list]}`;
  return list === 'measure' ? at : `${at}/${index}`;
}

/**
 * A problem.
 *
 * @param code - Its code.
 * @param pointer - Its pointer.
 * @param args - Its arguments beside the pointer.
 * @returns The problem.
 */
function problem(code: string, pointer: string, args: Readonly<Record<string, TmJson>> = {}): ɵTmStudioProblem {
  return { code, pointer, args: { ...args, pointer } };
}

// Spec 0034 §12.7 step 1: spec 0033 §3.4's rule 3 counts and rules 4 and
// 7–10, and §4.5's keys and limit of 20 parameters, as the save's
// validator words them.
/**
 * The structural problems of a written document.
 *
 * @param document - The document the save writes.
 * @param kind - Its kind.
 * @param schema - The tenant's schema, read against the report's root.
 * @returns The problems, in the document's order.
 */
export function ɵtmStudioRules(document: TmReportDocument, kind: TmReportKind, schema: ɵTmStudioSchema): readonly ɵTmStudioProblem[] {
  const problems: ɵTmStudioProblem[] = [];
  const blockName = ɵTM_STUDIO_BLOCKS[kind];
  const block = (document[blockName] ?? {}) as Readonly<Record<string, unknown>>;
  const at = `/${blockName}`;
  const count = (pointer: string, items: readonly unknown[] | undefined, min: number, max: number): void => {
    const length = items?.length ?? 0;
    if (length < min || length > max) {
      problems.push(problem('Report.TermCount', pointer, { count: length, min, max }));
    }
  };

  // --- Rule 3: the counts ---
  for (const [member, [min, max]] of Object.entries(COUNTS[blockName] ?? {})) {
    count(`${at}/${member}`, block[member] as readonly unknown[] | undefined, min, max);
  }
  if (kind === 'Pivot' && termsOf(document, kind, 'rows').length === 0 && termsOf(document, kind, 'pivotColumns').length === 0) {
    problems.push(problem('Report.TermCount', at, { count: 0, min: 1, max: 8 }));
  }
  if (kind === 'Chart') {
    const type = String(block['type'] ?? 'column');
    const [min, max] = CHART_DIMENSIONS[type] ?? [1, 2];
    const dimensions = termsOf(document, kind, 'dimensions').length;
    if (dimensions < min || dimensions > max) {
      problems.push(problem('Report.ChartDimensions', `${at}/dimensions`, { type, count: dimensions, min, max }));
    }
    if (block['measure'] === undefined) {
      problems.push(problem('Report.UnknownMember', `${at}/measure`));
    }
  }
  count('/drillColumns', document.drillColumns, 0, MAX_DRILL);

  // --- Rules 4, 7 and 9: each term's path, tree, and a chart measure's type and display ---
  for (const list of LISTS[kind]) {
    termsOf(document, kind, list).forEach((term, index) => {
      const pointer = ɵtmStudioTermPointer(kind, list, index);
      const resolved = term.path === undefined ? null : schema.resolve(term.path);
      if (term.path !== undefined && resolved === null) {
        problems.push(problem('Report.UnknownPath', `${pointer}/path`, { path: term.path }));
      } else if (kind !== 'List' && (resolved?.end.kind === 'image' || resolved?.end.kind === 'file')) {
        problems.push(problem('Report.BlobTermNotInList', `${pointer}/path`, { path: term.path! }));
      }
      if (term.tree === true && (resolved?.end.kind !== 'navigation' || !schema.tree(resolved.end.navigation.target))) {
        problems.push(problem('Report.NotATree', `${pointer}/tree`));
      }
      if (list === 'measure') {
        // The measure's type where the path or the outermost call says it; a navigation, a text or a file is no number.
        const end = resolved?.end;
        const type = end === undefined ? (term.expr === undefined ? null : ɵtmStudioExprType(term.expr)) : end.kind === 'value' ? ɵtmStudioValueType(end.property.type) : 'String';
        if (type !== null && type !== 'Numeric') {
          problems.push(problem('Report.ChartMeasureNotNumeric', pointer, { type }));
        } else if (term.display !== undefined && !PLOTTED.has(term.display)) {
          problems.push(problem('Report.DisplayIncompatible', `${pointer}/display`, { display: term.display, type: 'Numeric' }));
        }
      }
    });
  }

  // --- Rule 8: the top's range ---
  const top = block['top'];
  // Spec 0033 §3.4 rule 8; a pivot has no top.
  const most = ɵTM_STUDIO_TOP[kind];
  if (typeof top === 'number' && most > 0 && (top < 1 || top > most)) {
    problems.push(problem('Report.TopOutOfRange', `${at}/top`, { top, min: 1, max: most }));
  }

  // --- Rule 10: an order item names a column that exists ---
  const columns = termsOf(document, kind, 'columns').length;
  const orders = block['orderBy'];
  (Array.isArray(orders) ? (orders as readonly TmReportOrder[]) : []).forEach((order, index) => {
    if (order.term !== undefined && (order.term < 0 || order.term >= columns)) {
      problems.push(problem('Report.UnknownMember', `${at}/orderBy/${index}/term`));
    }
  });

  // --- Spec 0033 §4.5: the parameters' keys and count ---
  const parameters = document.parameters ?? [];
  count('/parameters', parameters, 0, MAX_PARAMETERS);
  const keys = new Set<string>();
  parameters.forEach(({ key }, index) => {
    const pointer = `/parameters/${index}/key`;
    if (!PARAMETER_KEY.test(key)) {
      problems.push(problem('Report.ParameterKeyInvalid', pointer, { key }));
    } else if (keys.has(key.toLowerCase())) {
      problems.push(problem('Report.ParameterKeyDuplicate', pointer, { key }));
    }
    keys.add(key.toLowerCase());
  });

  // --- A name the expressions use that the list lacks: the save adds it, so its key is checked where it is first
  // used, and the stored list, listed and added, stays within the limit unless the list as written is over it ---
  let added = 0;
  for (const use of uses(document, kind)) {
    if (keys.has(use.name.toLowerCase())) {
      continue;
    }
    if (PARAMETER_KEY.test(use.name)) {
      added++;
    } else {
      problems.push(problem('Report.ParameterKeyInvalid', use.pointer, { key: use.name }));
    }
  }
  const stored = parameters.length + added;
  if (stored > MAX_PARAMETERS && parameters.length <= MAX_PARAMETERS) {
    problems.push(problem('Report.TermCount', '/parameters', { count: stored, min: 0, max: MAX_PARAMETERS }));
  }
  return problems;
}

// Spec 0034 §12.7 step 2: the shared draft's clauses beside the filter and
// the having. The pivot's measures, and a summary's measures while it
// shows totals, are `measures`, so a measure C# cannot roll up shows
// QX4010; the order expressions are `orderBy`; every other term is
// `select`. A grouped kind's path terms join too, as the keys they group
// by, so a having or an order is checked against them; a list's resolve
// locally.
/**
 * The joined clauses of a written document.
 *
 * @param document - The document the save writes.
 * @param kind - Its kind.
 * @param schema - The tenant's schema, read against the report's root.
 * @returns The clauses, each piece's place, and the problems of the pieces left out.
 */
export function ɵtmStudioJoin(document: TmReportDocument, kind: TmReportKind, schema: ɵTmStudioSchema): ɵTmStudioJoined {
  const texts: Record<ɵTmStudioJoinedClause, string> = { select: '', measures: '', orderBy: '' };
  const pieces: ɵTmStudioPiece[] = [];
  const problems: ɵTmStudioProblem[] = [];
  const totals = kind === 'Summary' && document.summary?.totals === true;
  const add = (clause: ɵTmStudioJoinedClause, pointer: string, text: string): void => {
    if (text.trim() === '') {
      return;
    }
    // A piece the lexer refuses, or whose parentheses do not balance, would garble the pieces after it.
    const lexed = tmQxLex(text);
    let depth = 0;
    for (const token of lexed.tokens) {
      depth += token.text === '(' ? 1 : token.text === ')' ? -1 : 0;
      if (depth < 0) {
        break;
      }
    }
    if (lexed.diagnostics.length > 0 || depth !== 0) {
      const found = lexed.diagnostics.length > 0 ? lexed.diagnostics : [{ code: 'QX2002', start: 0, length: text.length }];
      problems.push(...found.map((diagnostic) => ({ ...problem(diagnostic.code, pointer), start: diagnostic.start, length: diagnostic.length })));
      return;
    }
    const joined = texts[clause];
    const start = joined === '' ? 0 : joined.length + 2;
    texts[clause] = joined === '' ? text : `${joined}, ${text}`;
    pieces.push({ clause, pointer, start, length: text.length });
  };

  // --- The terms: measures, else select ---
  for (const list of LISTS[kind]) {
    termsOf(document, kind, list).forEach((term, index) => {
      const pointer = ɵtmStudioTermPointer(kind, list, index);
      const clause = list === 'measures' || (totals && ɵtmStudioAggregates(term.expr)) ? 'measures' : 'select';
      if (term.expr !== undefined) {
        add(clause, `${pointer}/expr`, term.expr);
      } else if (kind !== 'List' && term.path !== undefined) {
        // A navigation groups by its foreign key; an unresolved path or a file is the structural rules'.
        const resolved = schema.resolve(term.path);
        if (resolved !== null && resolved.end.kind !== 'image' && resolved.end.kind !== 'file') {
          add(clause, `${pointer}/path`, resolved.fkPath ?? term.path);
        }
      }
    });
  }

  // --- The order expressions of a list or a summary ---
  const orders = (document[ɵTM_STUDIO_BLOCKS[kind]] as { readonly orderBy?: unknown } | undefined)?.orderBy;
  if (Array.isArray(orders)) {
    (orders as readonly TmReportOrder[]).forEach((order, index) => {
      if (order.expr !== undefined) {
        add('orderBy', `/${ɵTM_STUDIO_BLOCKS[kind]}/orderBy/${index}/expr`, order.expr);
      }
    });
  }
  return { texts, pieces, problems };
}

/**
 * The piece a span of a joined clause falls in, and the span in its text: a
 * span that starts in the separator after a piece belongs to that piece's
 * end.
 *
 * @param joined - The joined clauses.
 * @param clause - The span's clause.
 * @param start - The span's start in the clause.
 * @param length - Its length.
 * @returns The problem's pointer and span, or `null` when the clause holds no piece.
 */
export function ɵtmStudioUnjoin(
  joined: ɵTmStudioJoined,
  clause: ɵTmStudioJoinedClause,
  start: number,
  length: number,
): { readonly pointer: string; readonly start: number; readonly length: number } | null {
  let found: ɵTmStudioPiece | undefined;
  for (const piece of joined.pieces) {
    if (piece.clause === clause && piece.start <= start) {
      found = piece;
    }
  }
  found ??= joined.pieces.find((piece) => piece.clause === clause);
  if (found === undefined) {
    return null;
  }
  const local = Math.max(0, Math.min(start - found.start, found.length));
  return { pointer: found.pointer, start: local, length: Math.max(0, Math.min(length, found.length - local)) };
}

// Spec 0034 §12.7 step 3: a pointer names a term, a span, a parameter card,
// else General.
/**
 * What a pointer names in the studio.
 *
 * @param pointer - The pointer into the written document.
 * @param kind - The document's kind.
 * @returns The source; General for a pointer the studio shows nowhere else.
 */
export function ɵtmStudioLocate(pointer: string, kind: TmReportKind): ɵTmStudioSource {
  const [, first, second, third, fourth, fifth, sixth] = pointer.split('/').map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'));
  const number = (text: string | undefined): number | undefined => (text !== undefined && /^\d+$/.test(text) ? Number(text) : undefined);
  if (first === 'filter' || first === 'drillColumns') {
    return { section: first };
  }
  if (first === 'parameters') {
    const index = number(second);
    return { section: 'parameters', ...(index !== undefined && { index }), ...(third !== undefined && { member: third }) };
  }
  if (first !== ɵTM_STUDIO_BLOCKS[kind]) {
    return { section: 'general' };
  }
  // --- A member of the active block ---
  if (second === 'having' || second === 'top' || second === 'options') {
    return { section: second };
  }
  if (second === 'type') {
    return { section: 'chartType' };
  }
  if (second === 'orderBy' || second === 'order') {
    const index = kind === 'Chart' ? undefined : number(third);
    return { section: 'orderBy', ...(index !== undefined && { index }), ...(fourth !== undefined && { member: fourth }) };
  }
  // A term list's own member, such as its count, or one of its terms; the attributes before the rows they sit under.
  const list = (['attributes', ...LISTS[kind]] as const).find(
    (candidate) => LISTS[kind].includes(candidate) && MEMBERS[candidate] === (candidate === 'attributes' ? `${second}/${third}/${fourth}` : second),
  );
  if (list === 'attributes') {
    const index = number(fifth);
    return { section: list, list, ...(index !== undefined && { index }), ...(sixth !== undefined && { member: sixth }) };
  }
  if (list === 'measure') {
    return { section: list, list, index: 0, ...(third !== undefined && { member: third }) };
  }
  if (list !== undefined) {
    const index = number(third);
    return { section: list, list, ...(index !== undefined && { index }), ...(fourth !== undefined && { member: fourth }) };
  }
  // The block itself, such as a pivot with neither axis, belongs to its first list; any other member is General's.
  return second === undefined || second === '' ? { section: LISTS[kind][0]! } : { section: 'general' };
}

/**
 * The names of the parameters a document's expressions use, in order of
 * appearance: the filter, each list's terms in the panel's order, the
 * having, then the order expressions.
 *
 * @param document - The document.
 * @param kind - Its kind.
 * @returns The names, each first spelling once, matched ignoring case.
 */
export function ɵtmStudioNames(document: TmReportDocument, kind: TmReportKind): readonly string[] {
  return uses(document, kind).map(({ name }) => name);
}

/**
 * The parameters a document's expressions use, each with the pointer of the
 * expression it is first used in, in the order {@link ɵtmStudioNames} gives.
 *
 * @param document - The document.
 * @param kind - Its kind.
 * @returns The uses, each first spelling once, matched ignoring case.
 */
function uses(document: TmReportDocument, kind: TmReportKind): readonly { readonly name: string; readonly pointer: string }[] {
  const blockName = ɵTM_STUDIO_BLOCKS[kind];
  const block = document[blockName] as { readonly having?: string; readonly orderBy?: unknown } | undefined;
  const texts: (readonly [string, string])[] = [['/filter', document.filter ?? '']];
  for (const list of ['columns', 'rows', 'attributes', 'pivotColumns', 'measures', 'dimensions', 'measure'] as const) {
    texts.push(...termsOf(document, kind, list).map((term, index) => [`${ɵtmStudioTermPointer(kind, list, index)}/expr`, term.expr ?? ''] as const));
  }
  texts.push([`/${blockName}/having`, block?.having ?? '']);
  if (Array.isArray(block?.orderBy)) {
    texts.push(...(block.orderBy as readonly TmReportOrder[]).map((order, index) => [`/${blockName}/orderBy/${index}/expr`, order.expr ?? ''] as const));
  }
  const found = new Map<string, { readonly name: string; readonly pointer: string }>();
  for (const [pointer, text] of texts) {
    for (const { name } of tmQxParameters(text)) {
      if (!found.has(name.toLowerCase())) {
        found.set(name.toLowerCase(), { name, pointer });
      }
    }
  }
  return [...found.values()];
}

/**
 * The terms in the order a result's columns follow: a list's or a summary's
 * columns; a pivot's rows, columns, the attributes, then its measures; a
 * chart's dimensions, then its measure.
 *
 * @param document - The document.
 * @param kind - Its kind.
 * @returns The terms.
 */
function resultTerms(document: TmReportDocument, kind: TmReportKind): readonly TmReportDimension[] {
  return LISTS[kind].flatMap((list) => termsOf(document, kind, list));
}

/**
 * The document without what an overlay re-renders: each term's labels,
 * display, format and expansion, and a chart's type and options.
 *
 * @param document - The written document.
 * @param kind - Its kind.
 * @returns The query's text, equal for two documents of a kind that run the same.
 */
export function ɵtmStudioQuery(document: TmReportDocument, kind: TmReportKind): string {
  const strip = (term: TmReportDimension): Record<string, unknown> => {
    const rest: Record<string, unknown> = { ...term };
    for (const member of PRESENTATION) {
      delete rest[member];
    }
    if (term.attributes !== undefined) {
      rest['attributes'] = term.attributes.map(strip);
    }
    return rest;
  };
  const block = { ...(document[ɵTM_STUDIO_BLOCKS[kind]] as Readonly<Record<string, unknown>> | undefined) };
  for (const [name, value] of Object.entries(block)) {
    if (Array.isArray(value) && name !== 'orderBy') {
      block[name] = value.map((term) => strip(term as TmReportDimension));
    } else if (name === 'measure') {
      block[name] = strip(value as TmReportDimension);
    }
  }
  delete block['type'];
  delete block['options'];
  return JSON.stringify({ ...document, [ɵTM_STUDIO_BLOCKS[kind]]: block });
}

// Spec 0034 §12.8: presentation edits re-render the held result through an
// overlay. A member set when the preview ran and cleared since cannot be laid
// over the result's own, so it runs again, as a query edit does.
/**
 * The overlay that re-renders the preview's result for a document, or `null`
 * when the document runs differently and the preview must run again.
 *
 * @param current - The written document as it stands.
 * @param ran - The written document the preview ran.
 * @param kind - The kind of both.
 * @param result - The result the preview holds, whose effective formats the overlay's complete.
 * @returns The overlay, or `null`.
 */
export function ɵtmStudioOverlay(current: TmReportDocument, ran: TmReportDocument, kind: TmReportKind, result: TmReportResult | undefined): TmReportOverlay | null {
  if (ɵtmStudioQuery(current, kind) !== ɵtmStudioQuery(ran, kind)) {
    return null;
  }
  // A chart type that takes another number of dimensions lays the result out differently.
  const chart = kind === 'Chart' ? current.chart : undefined;
  const [min, max] = CHART_DIMENSIONS[chart?.type ?? ''] ?? [1, 2];
  const dimensions = chart?.dimensions.length ?? 0;
  if (chart !== undefined && (dimensions < min || dimensions > max)) {
    return null;
  }
  const then = resultTerms(ran, kind);
  const terms: Record<string, unknown>[] = [];
  for (const [index, term] of resultTerms(current, kind).entries()) {
    const before = then[index] as Readonly<Record<string, unknown>>;
    const now = term as Readonly<Record<string, unknown>>;
    const format = (term.format ?? {}) as Readonly<Record<string, unknown>>;
    const cleared =
      PRESENTATION.some((member) => before[member] !== undefined && now[member] === undefined) ||
      Object.keys((before['format'] ?? {}) as TmReportFormat).some((member) => format[member] === undefined);
    if (cleared) {
      return null;
    }
    const entry: Record<string, unknown> = {};
    for (const member of PRESENTATION) {
      if (now[member] !== undefined) {
        entry[member] = now[member];
      }
    }
    if (term.format !== undefined) {
      entry['format'] = { ...result?.columns[index]?.format, ...term.format };
    }
    terms.push(entry);
  }
  // An unset chart option is the chart's default, which an empty set of options gives.
  return { terms, ...(chart !== undefined && { chart: { type: chart.type, options: chart.options ?? {} } }) } as TmReportOverlay;
}
