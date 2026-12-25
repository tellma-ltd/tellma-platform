// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type {
  TmReportChoice,
  TmReportDisplay,
  TmReportFormat,
  TmReportParameter,
  TmReportParameterType,
} from './tm-coded-report';
import type {
  TmReportChart,
  TmReportChartOptions,
  TmReportChartType,
  TmReportDimension,
  TmReportDocument,
  TmReportList,
  TmReportOrder,
  TmReportPivot,
  TmReportSummary,
  TmReportTerm,
  TmReportThreshold,
} from './tm-report-document';
import schema from './report-document.schema.json';

// The document mirrors against the schema the server emits from its own
// records (spec 0033 §2): each interface's members, listed in a key map the
// compiler holds to the interface, are the schema's properties at the place
// the interface mirrors; each union's members are the schema's enum.

/** A schema node: an object's properties, an array's items, a value's enum. */
interface TmSchemaNode {
  /** An object's properties. */
  readonly properties?: Readonly<Record<string, TmSchemaNode>>;
  /** An array's items. */
  readonly items?: TmSchemaNode;
  /** A value's allowed values, `null` among them for an optional one. */
  readonly enum?: readonly unknown[];
  /** A reference to another node, as a JSON pointer. */
  readonly $ref?: string;
}

/**
 * The node at a path of property names, `[]` stepping into an array's items
 * and a reference followed.
 *
 * @param path - The path, such as `list.columns[]`.
 * @returns The node.
 */
function at(path: string): TmSchemaNode {
  let node = resolve(schema as TmSchemaNode);
  for (const step of path === '' ? [] : path.split('.')) {
    const name = step.replace(/\[\]$/, '');
    node = resolve(node.properties?.[name] ?? fail(`no property '${name}' in ${path}`));
    if (step.endsWith('[]')) {
      node = resolve(node.items ?? fail(`'${name}' in ${path} is not an array`));
    }
  }
  return node;
}

/**
 * A node with its reference followed.
 *
 * @param node - The node.
 * @returns The node it refers to, or itself.
 */
function resolve(node: TmSchemaNode): TmSchemaNode {
  if (node.$ref === undefined) {
    return node;
  }
  let target: unknown = schema;
  for (const segment of node.$ref.replace(/^#\//, '').split('/')) {
    target = (target as Record<string, unknown>)[segment];
  }
  return resolve(target as TmSchemaNode);
}

/**
 * Fails the test.
 *
 * @param message - What is missing.
 * @returns Never.
 */
function fail(message: string): never {
  throw new Error(message);
}

/**
 * An object node's property names, sorted.
 *
 * @param path - The node's path.
 * @returns The names.
 */
function propertiesAt(path: string): string[] {
  return Object.keys(at(path).properties ?? {}).sort();
}

/**
 * A value node's enum without `null`, sorted.
 *
 * @param path - The node's path.
 * @returns The values.
 */
function enumAt(path: string): unknown[] {
  return (at(path).enum ?? []).filter((value) => value !== null).sort();
}

/**
 * A key map's keys, sorted.
 *
 * @param map - The map.
 * @returns The keys.
 */
function keys(map: object): string[] {
  return Object.keys(map).sort();
}

// --- Key maps the compiler holds to each mirror: a missing or extra member fails to build ---

const TERM = { path: true, expr: true, label1: true, label2: true, label3: true, labelKey: true, display: true, format: true } satisfies Record<keyof Required<TmReportTerm>, true>;
const DIMENSION = { ...TERM, order: true, expand: true, tree: true, attributes: true } satisfies Record<keyof Required<TmReportDimension>, true>;
const ORDER = { term: true, expr: true, desc: true } satisfies Record<keyof Required<TmReportOrder>, true>;
const LIST = { columns: true, orderBy: true, top: true } satisfies Record<keyof Required<TmReportList>, true>;
const SUMMARY = { columns: true, orderBy: true, having: true, top: true, totals: true } satisfies Record<keyof Required<TmReportSummary>, true>;
const PIVOT = { rows: true, columns: true, measures: true, having: true, rowTotals: true, columnTotals: true } satisfies Record<keyof Required<TmReportPivot>, true>;
const THRESHOLD = { value: true, tone: true } satisfies Record<keyof Required<TmReportThreshold>, true>;
const OPTIONS = { stack: true, legend: true, markers: true, labels: true, palette: true, min: true, max: true, thresholds: true } satisfies Record<
  keyof Required<TmReportChartOptions>,
  true
>;
const CHART = { type: true, dimensions: true, measure: true, having: true, top: true, orderBy: true, order: true, options: true } satisfies Record<
  keyof Required<TmReportChart>,
  true
>;
const DOCUMENT = { formatVersion: true, parameters: true, filter: true, list: true, summary: true, pivot: true, chart: true, drillColumns: true } satisfies Record<
  keyof Required<TmReportDocument>,
  true
>;
/** The parameter members only the coded-report metadata sends. */
type CodedOnly = 'hasDefault' | 'integer';
const PARAMETER = {
  key: true,
  label1: true,
  label2: true,
  label3: true,
  labelKey: true,
  required: true,
  default: true,
  type: true,
  entity: true,
  display: true,
  format: true,
} satisfies Record<keyof Required<Omit<TmReportParameter, CodedOnly>>, true>;
const FORMAT = { decimals: true, grouping: true, dateStyle: true, calendar: true, enum: true, choices: true } satisfies Record<keyof Required<TmReportFormat>, true>;
const CHOICE = { value: true, label1: true, label2: true, label3: true, labelKey: true } satisfies Record<keyof Required<TmReportChoice>, true>;

// --- Unions as maps, held to the union the same way ---

const DISPLAYS = {
  number: true,
  integer: true,
  percent: true,
  monthName: true,
  weekdayName: true,
  text: true,
  enum: true,
  date: true,
  month: true,
  quarter: true,
  year: true,
  datetime: true,
  instant: true,
  bool: true,
} satisfies Record<TmReportDisplay, true>;
const PARAMETER_TYPES = { Numeric: true, String: true, Bool: true, Date: true, DateTime: true, DateTimeOffset: true, Guid: true } satisfies Record<TmReportParameterType, true>;
const CHART_TYPES = { column: true, bar: true, line: true, area: true, pie: true, doughnut: true, card: true } satisfies Record<TmReportChartType, true>;
const DATE_STYLES = { numeric: true, medium: true, long: true } satisfies Record<NonNullable<TmReportFormat['dateStyle']>, true>;
const CALENDARS = { gc: true, uq: true, et: true } satisfies Record<NonNullable<TmReportFormat['calendar']>, true>;
const STACKS = { none: true, stacked: true, normalized: true } satisfies Record<NonNullable<TmReportChartOptions['stack']>, true>;
const LEGENDS = { auto: true, none: true, top: true, bottom: true, start: true, end: true } satisfies Record<NonNullable<TmReportChartOptions['legend']>, true>;
const PALETTES = { categorical: true, sequential: true, diverging: true } satisfies Record<NonNullable<TmReportChartOptions['palette']>, true>;
const TONES = { positive: true, warning: true, negative: true } satisfies Record<TmReportThreshold['tone'], true>;
const CHART_ORDER_BY = { dimension: true, measure: true } satisfies Record<NonNullable<TmReportChart['orderBy']>, true>;
const ORDERS = { asc: true, desc: true } satisfies Record<NonNullable<TmReportDimension['order']>, true>;

describe("the report document's mirrors", () => {
  it.each([
    ['', DOCUMENT],
    ['parameters[]', PARAMETER],
    ['parameters[].format', FORMAT],
    ['parameters[].format.choices[]', CHOICE],
    ['list', LIST],
    ['list.columns[]', TERM],
    ['list.orderBy[]', ORDER],
    ['summary', SUMMARY],
    ['summary.columns[]', TERM],
    ['summary.orderBy[]', ORDER],
    ['pivot', PIVOT],
    ['pivot.rows[]', DIMENSION],
    ['pivot.columns[]', DIMENSION],
    ['pivot.measures[]', TERM],
    ['chart', CHART],
    ['chart.dimensions[]', DIMENSION],
    ['chart.measure', TERM],
    ['chart.options', OPTIONS],
    ['chart.options.thresholds[]', THRESHOLD],
  ] as const)("have the schema's members at '%s'", (path, map) => {
    expect(keys(map)).toEqual(propertiesAt(path));
  });

  it.each([
    ['parameters[].type', PARAMETER_TYPES],
    ['parameters[].display', DISPLAYS],
    ['list.columns[].display', DISPLAYS],
    ['list.columns[].format.dateStyle', DATE_STYLES],
    ['list.columns[].format.calendar', CALENDARS],
    ['pivot.rows[].order', ORDERS],
    ['chart.type', CHART_TYPES],
    ['chart.orderBy', CHART_ORDER_BY],
    ['chart.order', ORDERS],
    ['chart.options.stack', STACKS],
    ['chart.options.legend', LEGENDS],
    ['chart.options.palette', PALETTES],
    ['chart.options.thresholds[].tone', TONES],
  ] as const)("have the schema's values at '%s'", (path, map) => {
    expect(keys(map)).toEqual(enumAt(path));
  });
});
