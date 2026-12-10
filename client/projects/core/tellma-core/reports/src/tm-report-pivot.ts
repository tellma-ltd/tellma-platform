// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject, Injector, input, untracked, ViewEncapsulation, type InputSignal, type Signal } from '@angular/core';
import {
  TmDisplayNames,
  TmLocalization,
  type TmJson,
  type TmJsonObject,
  type TmReportColumn,
  type TmReportCubeCell,
  type TmReportCubeMember,
  type TmReportResult,
} from '@tellma/core';
import { TmL10n } from '@tellma/core-ui';
import { TmPivot, type TmPivotCell, type TmPivotMember, type TmPivotModel, type TmPivotWidths } from '@tellma/core-ui/pivot';

import { injectTmReportHost, type TmReportExpansion } from './tm-report-context';
import { ɵtmReportDrill, type ɵTmReportDrillMember } from './tm-report-drill';
import { ɵTmReportFormat } from './tm-report-format';

// The Pivot renderer (spec 0034 §6.5, §6.6): a result's cube on a tm-pivot.
// Members map from the cube's two axes, labelled through the report's
// formats; siblings sort as spec 0033 §9.3 orders them, again on a language
// switch, with the same ids, so the expansion sets survive. Cells sit in one
// Map keyed by row × stride + column, and the pivot formats only the cells
// it renders. Every subtotal and total is the server's: nothing here
// aggregates. A value cell drills through its members and its measure's
// condition, under leavesOnly only a leaf cell. The expansion and the
// column widths are the host's, so its page state keeps them. The renderer
// loads with the first pivot a host shows.

/** One axis of the cube, indexed. */
interface TmCubeAxis {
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
  /** Each dimension's result column, by its dimension index. */
  readonly dimensions: ReadonlyMap<number, { readonly column: TmReportColumn; readonly index: number }>;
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

/**
 * Indexes one axis: members by id, children by parent, the deepest members.
 *
 * @param members - The axis's members.
 * @returns The axis.
 */
function axisOf(members: readonly TmReportCubeMember[]): TmCubeAxis {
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
  return { members, byId, children, deepest };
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
 * dimension and measure columns, its cells and each measure's widest value.
 *
 * @param result - A pivot result.
 * @returns The facts.
 */
function factsOf(result: TmReportResult): TmCubeFacts {
  const cube = result.cube ?? { rowLevels: [], columnLevels: [], rowMembers: [], columnMembers: [], cells: [] };
  const dimensions = new Map<number, { readonly column: TmReportColumn; readonly index: number }>();
  const measures: { readonly column: TmReportColumn; readonly index: number }[] = [];
  result.columns.forEach((column, index) => {
    if (column.role === 'Dimension' && column.dimension !== undefined) {
      dimensions.set(column.dimension, { column, index });
    } else if (column.role === 'Measure') {
      measures.push({ column, index });
    }
  });
  const attributes = result.columns.filter((column) => column.role === 'Attribute' && dimensions.get(column.dimension ?? -1)?.column.axis !== 1);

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
  return { rows: axisOf(cube.rowMembers), columns: axisOf(cube.columnMembers), dimensions, measures, attributes, cells, stride, widest };
}

/**
 * The values of a text member: its display row's slots in order, or its key.
 *
 * @param member - The member.
 * @returns The slots' values.
 */
function slotsOf(member: TmReportCubeMember): readonly TmJson[] {
  const display = member.display;
  if (Array.isArray(display)) {
    return display;
  }
  if (display !== null && typeof display === 'object') {
    return Object.values(display);
  }
  return [member.key ?? null];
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
  readonly #localization = inject(TmLocalization);
  readonly #l10n = inject(TmL10n);

  /** The cube's facts, once per result. */
  readonly #facts: Signal<TmCubeFacts> = computed(() => factsOf(this.result()));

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
    const expansion = this.#host.expansion();
    if (expansion !== undefined) {
      return { rows: new Set(expansion.rows), columns: new Set(expansion.columns) };
    }
    const facts = this.#facts();
    const initial = (axis: TmCubeAxis): ReadonlySet<number> =>
      new Set(
        axis.members
          .filter((member) => member.kind !== 'Total' && axis.children.has(member.id) && facts.dimensions.get(member.dimension)?.column.expand !== false)
          .map((member) => member.id),
      );
    return { rows: initial(facts.rows), columns: initial(facts.columns) };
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
      const members: TmPivotMember[] = [];
      const visit = (member: TmReportCubeMember): void => {
        members.push({
          id: member.id,
          parent: member.parent ?? null,
          kind: member.kind.toLowerCase() as TmPivotMember['kind'],
          label: text(member),
          ...(rows && member.kind === 'Member' && facts.attributes.length > 0 && { attributes: this.#attributes(member, facts) }),
        });
        const children = axis.children.get(member.id);
        if (children !== undefined) {
          // Navigations and text by label, values as the server ordered them; the phantom first, "(None)" last.
          const sorted = [...children].sort((a, b) => {
            const kind = facts.dimensions.get(a.dimension)?.column.kind;
            const byLabel = a.dimension === b.dimension && a.kind === 'Member' && b.kind === 'Member' && (kind === 'Navigation' || kind === 'Text');
            return RANKS[a.kind] - RANKS[b.kind] || (byLabel ? collator.compare(text(a), text(b)) : 0);
          });
          sorted.forEach(visit);
        }
      };
      axis.members.filter((member) => member.parent === undefined || !axis.byId.has(member.parent)).forEach(visit);
      return { members, labels };
    };
    const rows = layout(facts.rows, true);
    const columns = layout(facts.columns, false);

    // --- The corner, the column levels (a dimension named on its first level only) and the attributes ---
    const byAxis = (axis: number): TmReportColumn[] =>
      [...facts.dimensions.entries()]
        .filter(([, { column }]) => (column.axis ?? 0) === axis)
        .sort(([a], [b]) => a - b)
        .map(([, { column }]) => column);
    const levels = result.cube?.columnLevels ?? [];
    const columnLevelLabels = levels.map((level, index) =>
      levels.findIndex((other) => other.dimension === level.dimension) === index ? label(facts.dimensions.get(level.dimension)?.column ?? ({} as TmReportColumn)) : '',
    );

    // --- Each measure's widest value, formatted once: it sizes the measure's columns ---
    const widest = facts.widest.map((value, index) => (value === null ? null : this.#format.value(facts.measures[index]!.column, value) || null));

    // --- Leaf cells only, under leavesOnly ---
    const leaves = result.drill?.leavesOnly === true;
    return {
      rows: rows.members,
      columns: columns.members,
      measures: facts.measures.map(({ column }) => label(column)),
      rowLabel: byAxis(0).map(label).join(' / '),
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
        const dimension = facts.dimensions.get(member.dimension);
        if (member.kind === 'Total' || dimension === undefined || seen.has(member.dimension)) {
          continue;
        }
        seen.add(member.dimension);
        members.push(this.#drillMember(member, axis, dimension, labels.get(member.id) ?? ''));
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
   * value; "(None)" by null.
   *
   * @param member - The member.
   * @param axis - Its axis.
   * @param dimension - Its dimension's column.
   * @param text - Its label.
   * @returns The drill's member.
   */
  #drillMember(member: TmReportCubeMember, axis: TmCubeAxis, dimension: { readonly column: TmReportColumn; readonly index: number }, text: string): ɵTmReportDrillMember {
    const { column, index } = dimension;
    if (member.kind === 'None') {
      return { column: index, values: column.kind === 'Text' ? [null, null, null] : [null], text };
    }
    if (column.kind === 'Text') {
      return { column: index, values: slotsOf(member), text };
    }
    if (member.kind === 'Phantom') {
      const parent = member.parent === undefined ? undefined : axis.byId.get(member.parent);
      return { column: index, values: [member.key ?? parent?.key ?? null], text };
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
        const column = facts.dimensions.get(member.dimension)?.column;
        if (column === undefined) {
          return String(member.key ?? '');
        }
        return this.#valueText(column, member.key, member.display) || none;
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
   * @returns The text; empty for none.
   */
  #valueText(column: TmReportColumn, key: TmJson | undefined, display: TmJson | undefined): string {
    if (column.kind === 'Navigation') {
      if (display !== null && typeof display === 'object' && !Array.isArray(display) && column.entity !== undefined) {
        return this.#names.of(column.entity, display as TmJsonObject)();
      }
      return key === null || key === undefined ? '' : `#${String(key)}`;
    }
    if (column.kind === 'Text') {
      return this.#format.text(column, slotsOf({ key, display } as TmReportCubeMember));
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
      if (column.dimension !== member.dimension) {
        return '';
      }
      const value = member.attributes?.[own++];
      return value === null || value === undefined ? '' : this.#valueText(column, value, value);
    });
  }
}
