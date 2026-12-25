// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  Injector,
  input,
  untracked,
  ViewEncapsulation,
  type InputSignal,
  type Signal,
} from '@angular/core';
import {
  TmDisplayNames,
  TmEntities,
  TmLocalization,
  type TmJson,
  type TmJsonObject,
  type TmPathResolution,
  type TmReportColumn,
  type TmReportCubeCell,
  type TmReportCubeMember,
  type TmReportResult,
  type TmVisibleData,
} from '@tellma/core';
import { TM_UI_TRANSLATE, TmL10n } from '@tellma/core-ui';
import { TmPivot, type TmPivotCell, type TmPivotMember, type TmPivotModel, type TmPivotWidths } from '@tellma/core-ui/pivot';

import { injectTmReportHost, type TmReportExpansion } from './tm-report-context';
import { ɵtmReportDimensionKey, ɵtmReportDimensions, ɵtmReportInitialExpansion, type ɵTmReportDimension } from './tm-report-cube';
import { ɵtmReportDrill, type ɵTmReportDrillMember } from './tm-report-drill';
import { ɵTmReportFormat } from './tm-report-format';

// The Pivot renderer (spec 0034 §6.5, §6.6): a result's cube on a tm-pivot.
// Members map from the cube's two axes, labelled through the report's
// formats; siblings sort as spec 0033 §9.3 orders them, again on a language
// switch, with the same ids, so the expansion sets survive. A dimension is
// named by its axis and its position on it, as the server numbers it. Cells sit in one
// Map keyed by row × stride + column, and the pivot formats only the cells
// it renders. Every subtotal and total is the server's: nothing here
// aggregates. A value cell drills through its members and its measure's
// condition, under leavesOnly only a leaf cell. The expansion and the
// column widths are the host's, so its page state keeps them. The renderer
// loads with the first pivot a host shows.

/** One axis of the cube, indexed. */
interface TmCubeAxis {
  /** The axis: 0 rows, 1 columns. */
  readonly axis: number;
  /** The members, as the server sent them. */
  readonly members: readonly TmReportCubeMember[];
  /** Each member by its id. */
  readonly byId: ReadonlyMap<number, TmReportCubeMember>;
  /** Each member's children, by its id, in the server's order. */
  readonly children: ReadonlyMap<number, readonly TmReportCubeMember[]>;
  /** The deepest members: those with no children, the axis's total only when it holds nothing else. */
  readonly deepest: ReadonlySet<number>;
}

/** The facts of the cube that no language switch changes, made once per result. */
interface TmCubeFacts {
  /** The row axis. */
  readonly rows: TmCubeAxis;
  /** The column axis. */
  readonly columns: TmCubeAxis;
  /** Each dimension's result column, by its axis and position. */
  readonly dimensions: ReadonlyMap<number, ɵTmReportDimension>;
  /** A text dimension's or attribute's slots' camel-cased names, by its column; `null` when its path does not resolve. */
  readonly slots: ReadonlyMap<TmReportColumn, readonly string[] | null>;
  /** The measure columns, in order, with their positions among the result's columns. */
  readonly measures: readonly { readonly column: TmReportColumn; readonly index: number }[];
  /** The row axis's attribute columns, in order. */
  readonly attributes: readonly TmReportColumn[];
  /** The cells, by row id × stride + column id. */
  readonly cells: ReadonlyMap<number, TmReportCubeCell>;
  /** The key stride: one more than the greatest column id. */
  readonly stride: number;
  /** Each measure's widest exact value: the most integer digits, a negative one on a tie. */
  readonly widest: readonly TmJson[];
}

/** A pivot model with the labels it gave each member, which a drill's chips read. */
interface TmLabelledModel extends TmPivotModel {
  /** Each row member's label, by id. */
  readonly rowLabels: ReadonlyMap<number, string>;
  /** Each column member's label, by id. */
  readonly columnLabels: ReadonlyMap<number, string>;
}

/** The pivot's ranks of siblings: the phantom first, "(None)" last. */
const RANKS: Readonly<Record<TmReportCubeMember['kind'], number>> = { Phantom: 0, Member: 1, Total: 1, None: 2 };

// The page context's caps on the visible rows and columns (spec 0026 §9.3).
/** The most rows the page context lists. */
const VISIBLE_ROWS = 200;
/** The most columns the page context lists. */
const VISIBLE_COLUMNS = 50;

/** One shown member of an axis, in compact form: its own row or column, or an expanded parent's subtotal column. */
interface TmShownMember {
  /** The member. */
  readonly member: TmPivotMember;
  /** Whether this is an expanded parent's subtotal column, after its children. */
  readonly subtotal: boolean;
}

/**
 * An axis's shown members in compact form, as the pivot lays them out: each
 * member, then its children while it is expanded, depth first in display
 * order, and the total last. On the rows a parent's own row carries its
 * subtotal; on the columns an expanded parent's subtotal column follows its
 * children.
 *
 * @param members - The axis's members, in display order (pre-order).
 * @param expanded - The expanded members.
 * @param columns - Whether the axis is the columns'.
 * @returns The shown members.
 */
function shownMembers(members: readonly TmPivotMember[], expanded: ReadonlySet<number>, columns: boolean): TmShownMember[] {
  const ids = new Set(members.map((member) => member.id));
  const totals = members.filter((member) => member.kind === 'total');
  const parents = new Set(members.map((member) => member.parent));
  const shown = new Set<number>();
  const out: TmShownMember[] = [];
  // The expanded column parents whose subtotal waits for their children.
  const open: TmPivotMember[] = [];
  for (const member of members) {
    if (member.kind === 'total') {
      continue;
    }
    // A first-level member hangs under nothing, an unknown parent or the total.
    const parent = member.parent;
    const root = parent === null || !ids.has(parent) || totals.some((total) => total.id === parent);
    if (!root && !(shown.has(parent) && expanded.has(parent))) {
      continue;
    }
    // The subtrees walked past close with their subtotals.
    while (open.length > 0 && open[open.length - 1]!.id !== (root ? null : parent)) {
      out.push({ member: open.pop()!, subtotal: true });
    }
    shown.add(member.id);
    if (columns && parents.has(member.id) && expanded.has(member.id)) {
      open.push(member);
    } else {
      out.push({ member, subtotal: false });
    }
  }
  while (open.length > 0) {
    out.push({ member: open.pop()!, subtotal: true });
  }
  return [...out, ...totals.map((member) => ({ member, subtotal: false }))];
}

/**
 * Indexes one axis: members by id, children by parent, the deepest members.
 *
 * @param axis - The axis: 0 rows, 1 columns.
 * @param members - The axis's members.
 * @returns The axis.
 */
function axisOf(axis: number, members: readonly TmReportCubeMember[]): TmCubeAxis {
  const byId = new Map(members.map((member) => [member.id, member]));
  const children = new Map<number, TmReportCubeMember[]>();
  for (const member of members) {
    if (member.parent !== undefined) {
      const siblings = children.get(member.parent);
      if (siblings === undefined) {
        children.set(member.parent, [member]);
      } else {
        siblings.push(member);
      }
    }
  }
  const deepest = new Set(members.filter((member) => !children.has(member.id)).map((member) => member.id));
  return { axis, members, byId, children, deepest };
}

/**
 * How many integer digits a value's exact text has.
 *
 * @param value - The value: a number or decimal text.
 * @returns The digits; -1 for no value.
 */
function integerDigits(value: TmJson | undefined): number {
  if (value === null || value === undefined || value === '') {
    return -1;
  }
  const text = String(value).replace(/^-/, '');
  const point = text.indexOf('.');
  return point < 0 ? text.length : point;
}

/**
 * Whether a value is negative.
 *
 * @param value - The value.
 * @returns Whether its text starts with a minus.
 */
function negative(value: TmJson | undefined): boolean {
  return String(value ?? '').startsWith('-');
}

/**
 * The cube's facts that hold across language switches: its axes, its
 * dimension and measure columns, its text columns' slots, its cells and
 * each measure's widest value.
 *
 * @param result - A pivot result.
 * @param resolve - Reads a column's path against the result's root.
 * @returns The facts.
 */
function factsOf(result: TmReportResult, resolve: (path: string) => TmPathResolution | null): TmCubeFacts {
  const cube = result.cube ?? { rowLevels: [], columnLevels: [], rowMembers: [], columnMembers: [], cells: [] };
  const dimensions = ɵtmReportDimensions(result);
  const measures = result.columns.flatMap((column, index) => (column.role === 'Measure' ? [{ column, index }] : []));
  // Attributes show beside the rows' one dimension.
  const attributes = result.columns.filter((column) => column.role === 'Attribute' && column.axis !== 1);

  // --- A text dimension's or attribute's slots, by the wire names a display row carries them under ---
  const slots = new Map<TmReportColumn, readonly string[] | null>();
  for (const column of [...[...dimensions.values()].map((dimension) => dimension.column), ...attributes]) {
    if (column.kind === 'Text' && column.path !== undefined) {
      const end = resolve(column.path)?.end;
      slots.set(column, end?.kind === 'text' ? end.slots.map((slot) => slot.json) : null);
    }
  }

  // --- The cells in one map, and each measure's widest exact value, in one scan ---
  const stride = cube.columnMembers.reduce((most, member) => Math.max(most, member.id), 0) + 1;
  const cells = new Map<number, TmReportCubeCell>();
  const widest: TmJson[] = measures.map(() => null);
  for (const cell of cube.cells) {
    cells.set(cell[0] * stride + cell[1], cell);
    for (let measure = 0; measure < measures.length; measure++) {
      const value = cell[2 + measure];
      const digits = integerDigits(value);
      const best = integerDigits(widest[measure]);
      if (digits > best || (digits === best && digits >= 0 && negative(value) && !negative(widest[measure]))) {
        widest[measure] = value ?? null;
      }
    }
  }
  return { rows: axisOf(0, cube.rowMembers), columns: axisOf(1, cube.columnMembers), dimensions, measures, attributes, slots, cells, stride, widest };
}

/**
 * The values of a text member or attribute, in slot order: its display
 * row's members under the slots' names, an empty slot (which the row leaves
 * out) as null; the row's members in its own order when the names are
 * unknown; else its key, the first slot with a value.
 *
 * @param key - The member's key.
 * @param display - The display row.
 * @param names - The slots' wire names; `null` when unknown.
 * @returns The slots' values.
 */
function slotsOf(key: TmJson | undefined, display: TmJson | undefined, names: readonly string[] | null | undefined): readonly TmJson[] {
  if (display !== null && typeof display === 'object' && !Array.isArray(display)) {
    const row = display as TmJsonObject;
    return names ? names.map((name) => row[name] ?? null) : Object.values(row);
  }
  return [key ?? null];
}

/**
 * Renders a pivot result on a `tm-pivot`. Internal: the report host renders
 * it for a pivot.
 */
@Component({
  selector: 'tm-report-pivot',
  imports: [TmPivot],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The styles are prefixed with the component's own block, so they apply to its host and its children unscoped.
  encapsulation: ViewEncapsulation.None,
  host: { class: 'tm-report-pivot' },
  template: `
    <tm-pivot
      class="tm-report-pivot__pivot"
      [model]="model()"
      [expandedRows]="expanded().rows"
      (expandedRowsChange)="expand('rows', $event)"
      [expandedColumns]="expanded().columns"
      (expandedColumnsChange)="expand('columns', $event)"
      [widths]="widths()"
      (widthsChange)="resize($event)"
      [activatable]="drills()"
      [ariaLabel]="label()"
      (cellActivate)="activate($event)"
    />
  `,
  styles: `
    .tm-report-pivot {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      min-block-size: 0;
    }

    .tm-report-pivot__pivot {
      flex: 1 1 auto;
      min-block-size: 0;
    }
  `,
})
export class ɵTmReportPivot {
  /** The result: a pivot. */
  readonly result: InputSignal<TmReportResult> = input.required<TmReportResult>();

  readonly #host = injectTmReportHost();
  readonly #injector = inject(Injector);
  readonly #format = inject(ɵTmReportFormat);
  readonly #names = inject(TmDisplayNames);
  readonly #entities = inject(TmEntities);
  readonly #translate = inject(TM_UI_TRANSLATE);
  readonly #localization = inject(TmLocalization);
  readonly #l10n = inject(TmL10n);

  /** The cube's facts, once per result. */
  readonly #facts: Signal<TmCubeFacts> = computed(() => {
    const result = this.result();
    return factsOf(result, (path) => (result.root === undefined ? null : this.#entities.resolve(result.root, path)));
  });

  /** The pivot's accessible name: the report's title. */
  protected readonly label: Signal<string> = computed(() => this.result().title ?? '');

  /** Whether value cells drill: the result offers drill-through and the host allows it. */
  protected readonly drills: Signal<boolean> = computed(() => this.result().drill !== undefined && this.#host.drillable());

  /** The column widths the user set, the host's. */
  protected readonly widths: Signal<TmPivotWidths> = computed(() => this.#host.ɵwidths() ?? {});

  /**
   * The expanded members: the host's, else the initial expansion, where a
   * member with children opens when its dimension's `expand` is not false.
   */
  protected readonly expanded: Signal<{ readonly rows: ReadonlySet<number>; readonly columns: ReadonlySet<number> }> = computed(() => {
    const expansion = this.#host.expansion() ?? ɵtmReportInitialExpansion(this.result());
    return { rows: new Set(expansion.rows), columns: new Set(expansion.columns) };
  });

  /**
   * The pivot's model: members labelled and in display order, the corner,
   * the column levels' and the attributes' labels, and the cells' text. A
   * new one follows a new result and a switch of language, slot, locale or
   * formats, which the labels and the widest values read.
   */
  protected readonly model: Signal<TmLabelledModel> = computed(() => {
    const facts = this.#facts();
    const result = this.result();
    const root = result.root;
    const none = this.#localization.ɵtext('tm.report.none')();
    const total = this.#localization.ɵtext('tm.report.total')();
    const collator = new Intl.Collator(this.#l10n.locale(), { numeric: true });
    const label = (column: TmReportColumn): string => this.#format.label(column, root) || (column.expression ?? '');

    // --- Each axis's members, labelled, sorted among their siblings and laid out in pre-order ---
    const layout = (axis: TmCubeAxis, rows: boolean): { readonly members: TmPivotMember[]; readonly labels: Map<number, string> } => {
      const labels = new Map<number, string>();
      const text = (member: TmReportCubeMember): string => {
        let known = labels.get(member.id);
        if (known === undefined) {
          known = this.#memberText(member, axis, facts, none, total);
          labels.set(member.id, known);
        }
        return known;
      };
      // Navigations and text by label in their dimension's direction, values as the server ordered
      // them; the phantom first and "(None)" last whatever the direction, as the server ranks them.
      const order = (siblings: readonly TmReportCubeMember[]): TmReportCubeMember[] =>
        [...siblings].sort((a, b) => {
          const column = facts.dimensions.get(ɵtmReportDimensionKey(axis.axis, a.dimension))?.column;
          const byLabel = a.dimension === b.dimension && a.kind === 'Member' && b.kind === 'Member' && (column?.kind === 'Navigation' || column?.kind === 'Text');
          const direction = column?.order === 'desc' ? -1 : 1;
          return RANKS[a.kind] - RANKS[b.kind] || (byLabel ? direction * collator.compare(text(a), text(b)) : 0);
        });
      const members: TmPivotMember[] = [];
      const visit = (member: TmReportCubeMember): void => {
        members.push({
          id: member.id,
          parent: member.parent ?? null,
          kind: member.kind.toLowerCase() as TmPivotMember['kind'],
          label: text(member),
          ...(rows && member.kind === 'Member' && facts.attributes.length > 0 && { attributes: this.#attributes(member, facts) }),
        });
        order(axis.children.get(member.id) ?? []).forEach(visit);
      };
      // The roots sort as siblings too: with no total, an axis's first-level members are its roots.
      order(axis.members.filter((member) => member.parent === undefined || !axis.byId.has(member.parent))).forEach(visit);
      return { members, labels };
    };
    const rows = layout(facts.rows, true);
    const columns = layout(facts.columns, false);

    // --- The corner, the column levels (a dimension named on its first level only) and the attributes ---
    const rowDimensions = [...facts.dimensions.entries()]
      .filter(([key]) => key < ɵtmReportDimensionKey(1, 0))
      .sort(([a], [b]) => a - b)
      .map(([, { column }]) => column);
    const levels = result.cube?.columnLevels ?? [];
    const columnLevelLabels = levels.map((level, index) =>
      levels.findIndex((other) => other.dimension === level.dimension) === index
        ? label(facts.dimensions.get(ɵtmReportDimensionKey(1, level.dimension))?.column ?? ({} as TmReportColumn))
        : '',
    );

    // --- Each measure's widest value, formatted once: it sizes the measure's columns ---
    const widest = facts.widest.map((value, index) => (value === null ? null : this.#format.value(facts.measures[index]!.column, value) || null));

    // --- Leaf cells only, under leavesOnly ---
    const leaves = result.drill?.leavesOnly === true;
    return {
      rows: rows.members,
      columns: columns.members,
      measures: facts.measures.map(({ column }) => label(column)),
      rowLabel: rowDimensions.map(label).join(' / '),
      columnLevelLabels,
      attributeLabels: facts.attributes.map(label),
      text: (row: number, column: number, measure: number): string | null => {
        const value = facts.cells.get(row * facts.stride + column)?.[2 + measure];
        return value === null || value === undefined || value === '' ? null : this.#format.value(facts.measures[measure]!.column, value) || null;
      },
      widest: (measure: number): string | null => widest[measure] ?? null,
      ...(leaves && { activatable: (row: number, column: number): boolean => facts.rows.deepest.has(row) && facts.columns.deepest.has(column) }),
      rowLabels: rows.labels,
      columnLabels: columns.labels,
    };
  });

  /**
   * What the pivot shows, as the page context lists it: the shown rows by
   * the row header, the attributes and the shown columns (one per column
   * group and measure), at most 200 rows by 50 columns. A cell holds its
   * value's text.
   */
  readonly #visible: Signal<TmVisibleData> = computed(() => {
    const model = this.model();
    const expanded = this.expanded();
    const total = this.#localization.ɵtext('tm.report.total')();
    // A phantom reads as the pivot draws it: its parent's label with "(direct)".
    const direct = this.#translate('pivot.direct')();
    const labelOf = (member: TmPivotMember): string => (member.kind === 'phantom' ? `${member.label} ${direct}` : member.label);
    const rows = shownMembers(model.rows, expanded.rows, false);
    const measures = model.measures.length > 0 ? model.measures : [''];
    // --- The columns: the row header, the attributes, then each shown column group by measure ---
    const groups = shownMembers(model.columns, expanded.columns, true).flatMap(({ member, subtotal }) =>
      measures.map((measure, index) => ({
        path: `${member.id}${subtotal ? '.subtotal' : ''}.${index}`,
        label: [labelOf(member), ...(subtotal ? [total] : []), ...(measures.length > 1 ? [measure] : [])].join(' / '),
        member: member.id,
        measure: index,
      })),
    );
    const lead = [{ path: 'row', label: model.rowLabel }, ...model.attributeLabels.map((label, index) => ({ path: `attribute.${index}`, label }))];
    const columns = [...lead, ...groups].slice(0, VISIBLE_COLUMNS);
    const data = groups.slice(0, Math.max(0, VISIBLE_COLUMNS - lead.length));
    return {
      columns: columns.map(({ path, label }) => ({ path, label })),
      rows: rows.slice(0, VISIBLE_ROWS).map(({ member }) => {
        const cells: Record<string, TmJson> = { row: labelOf(member) };
        model.attributeLabels.forEach((_, index) => (cells[`attribute.${index}`] = member.attributes?.[index] ?? null));
        for (const column of data) {
          cells[column.path] = model.text(member.id, column.member, column.measure);
        }
        return { id: null, cells };
      }),
      total: rows.length,
      truncated: rows.length > VISIBLE_ROWS,
    };
  });

  /** Lends the host what the pivot shows, for the page context, while it renders. */
  constructor() {
    this.#host.ɵvisible.set(this.#visible);
    inject(DestroyRef).onDestroy(() => {
      if (untracked(this.#host.ɵvisible) === this.#visible) {
        this.#host.ɵvisible.set(null);
      }
    });
  }

  /**
   * Writes an axis's expanded members to the host.
   *
   * @param axis - The axis.
   * @param ids - Its expanded members.
   */
  protected expand(axis: 'rows' | 'columns', ids: ReadonlySet<number>): void {
    const current = untracked(this.expanded);
    const next: TmReportExpansion = {
      rows: axis === 'rows' ? [...ids] : [...current.rows],
      columns: axis === 'columns' ? [...ids] : [...current.columns],
    };
    this.#host.expansion.set(next);
  }

  /**
   * Writes the user's column widths to the host.
   *
   * @param widths - The widths.
   */
  protected resize(widths: TmPivotWidths): void {
    this.#host.ɵwidths.set(widths);
  }

  /**
   * Drills a value cell: for each dimension, the deepest member among the
   * cell's row and column members and their ancestors, and the measure's
   * condition; totals add nothing.
   *
   * @param cell - The activated cell.
   */
  protected activate(cell: TmPivotCell): void {
    const facts = untracked(this.#facts);
    const model = untracked(this.model);
    const members: ɵTmReportDrillMember[] = [];
    const seen = new Set<number>();
    for (const [axis, id, labels] of [
      [facts.rows, cell.row, model.rowLabels],
      [facts.columns, cell.column, model.columnLabels],
    ] as const) {
      // Up the chain: the first member met of each dimension is its deepest.
      for (let member = axis.byId.get(id); member !== undefined; member = member.parent === undefined ? undefined : axis.byId.get(member.parent)) {
        const key = ɵtmReportDimensionKey(axis.axis, member.dimension);
        const dimension = facts.dimensions.get(key);
        if (member.kind === 'Total' || dimension === undefined || seen.has(key)) {
          continue;
        }
        seen.add(key);
        members.push(this.#drillMember(member, axis, dimension, labels.get(member.id) ?? '', facts.slots.get(dimension.column)));
      }
    }
    members.sort((a, b) => a.column - b.column);
    const measure = facts.measures[cell.measure];
    ɵtmReportDrill(this.#host, this.#injector, { from: 'pivot', members, measures: measure === undefined ? [] : [measure.index], newTab: cell.newTab });
  }

  /**
   * A member as a drill names it: a navigation by its node's id (the
   * phantom's is its parent's node), with its subtree when it has children
   * of its own dimension; a text term by its slots; anything else by its
   * value; "(None)" by null. Its chip reads it as the pivot shows it: a
   * phantom with "(direct)".
   *
   * @param member - The member.
   * @param axis - Its axis.
   * @param dimension - Its dimension's column.
   * @param text - Its label.
   * @param slots - A text dimension's slots' names.
   * @returns The drill's member.
   */
  #drillMember(member: TmReportCubeMember, axis: TmCubeAxis, dimension: ɵTmReportDimension, text: string, slots: readonly string[] | null | undefined): ɵTmReportDrillMember {
    const { column, index } = dimension;
    if (member.kind === 'None') {
      return { column: index, values: column.kind === 'Text' ? [null, null, null] : [null], text };
    }
    if (column.kind === 'Text') {
      return { column: index, values: slotsOf(member.key, member.display, slots), text };
    }
    if (member.kind === 'Phantom') {
      const parent = member.parent === undefined ? undefined : axis.byId.get(member.parent);
      return { column: index, values: [member.key ?? parent?.key ?? null], text: `${text} ${untracked(this.#translate('pivot.direct'))}` };
    }
    const subtree = column.kind === 'Navigation' && (axis.children.get(member.id) ?? []).some((child) => child.dimension === member.dimension);
    return { column: index, values: [member.key ?? null], ...(subtree && { subtree }), text };
  }

  /**
   * A member's label: a navigation's display name, a text term's active
   * slot, a value as its dimension's display writes it; "(None)", "Total",
   * and a phantom as its parent.
   *
   * @param member - The member.
   * @param axis - Its axis.
   * @param facts - The cube's facts.
   * @param none - "(None)".
   * @param total - "Total".
   * @returns The label.
   */
  #memberText(member: TmReportCubeMember, axis: TmCubeAxis, facts: TmCubeFacts, none: string, total: string): string {
    switch (member.kind) {
      case 'Total':
        return total;
      case 'None':
        return none;
      case 'Phantom': {
        const parent = member.parent === undefined ? undefined : axis.byId.get(member.parent);
        return parent === undefined ? none : this.#memberText(parent, axis, facts, none, total);
      }
      default: {
        const key = ɵtmReportDimensionKey(axis.axis, member.dimension);
        const column = facts.dimensions.get(key)?.column;
        if (column === undefined) {
          return String(member.key ?? '');
        }
        return this.#valueText(column, member.key, member.display, facts.slots.get(column)) || none;
      }
    }
  }

  /**
   * A dimension's or an attribute's value as text: a navigation through its
   * display row, a text term's active slot, any other through its display.
   *
   * @param column - The column.
   * @param key - The id or the value.
   * @param display - A navigation's or a text term's display row.
   * @param slots - A text term's slots' names.
   * @returns The text; empty for none.
   */
  #valueText(column: TmReportColumn, key: TmJson | undefined, display: TmJson | undefined, slots?: readonly string[] | null): string {
    if (column.kind === 'Navigation') {
      if (display !== null && typeof display === 'object' && !Array.isArray(display) && column.entity !== undefined) {
        return this.#names.of(column.entity, display as TmJsonObject)();
      }
      return key === null || key === undefined ? '' : `#${String(key)}`;
    }
    if (column.kind === 'Text') {
      // The active slot, else the first; a name with neither shows its first slot with a value.
      const values = slotsOf(key, display, slots);
      return this.#format.text(column, values) || String(values.find((value) => value !== null && value !== '') ?? '');
    }
    return this.#format.value(column, key);
  }

  /**
   * A row member's attributes, parallel to the attribute columns: its own
   * dimension's values, empty under another dimension's.
   *
   * @param member - The member.
   * @param facts - The cube's facts.
   * @returns The attributes' text.
   */
  #attributes(member: TmReportCubeMember, facts: TmCubeFacts): string[] {
    let own = 0;
    return facts.attributes.map((column) => {
      if ((column.dimension ?? member.dimension) !== member.dimension) {
        return '';
      }
      const value = member.attributes?.[own++];
      // A navigation's or a text term's attribute is its display row; any other, its value.
      return value === null || value === undefined ? '' : this.#valueText(column, value, value, facts.slots.get(column));
    });
  }
}
