// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, type Signal, viewChild } from '@angular/core';
import { TmLocalization, type TmReportChart, type TmReportChartOptions, type TmReportKind, type TmReportOrder, type TmReportThreshold } from '@tellma/core';
import { TmExpressionEditor } from '@tellma/core/expression-editor';
import { TmPathPicker } from '@tellma/core/path-picker';
import { ɵtmSlotName } from '@tellma/core/private';
import { TmButton } from '@tellma/core-ui/button';
import { TmFormField } from '@tellma/core-ui/form-field';
import { TmIcon } from '@tellma/core-ui/icon';
import { TmInput } from '@tellma/core-ui/input';
import { TmNumber } from '@tellma/core-ui/number';
import { TmSegment, TmSegmented } from '@tellma/core-ui/segmented';
import { TmOption, TmOptionGroup, TmSelect } from '@tellma/core-ui/select';
import { TmSwitch } from '@tellma/core-ui/switch';
import Plus from 'lucide/dist/esm/icons/plus.mjs';
import X from 'lucide/dist/esm/icons/x.mjs';

import {
  ɵtmStudioAggregates,
  ɵTM_STUDIO_BLOCKS,
  ɵTM_STUDIO_CHART_GROUPS,
  ɵTM_STUDIO_KINDS,
  ɵTM_STUDIO_TOP,
} from './tm-studio-model';
import { TmStudioParameters } from './tm-studio-parameters';
import { ɵTmStudioState } from './tm-studio-state';
import { TmStudioTerms } from './tm-studio-terms';

// The definition column (spec 0034 §12.3): the report type, then General,
// Parameters and Filter for every type, then the type's own sections, and
// the drill-through columns for every type but a list. The filter, the
// having and the order expressions show the checks' shared Queryex draft,
// which checks every expression of the report at once (spec 0034 §12.7); a
// field added to the filter or the having through "Add to" lands at its
// caret. Each section shows how many problems it holds, and carries the
// marks the problems list finds its controls by.

/** A block's members the definition edits beside its terms. */
type TmBlockMembers = Readonly<Record<string, unknown>>;

/** The next id suffix of the column's headings. */
let nextId = 0;

/**
 * The studio's definition column. Internal.
 */
@Component({
  selector: 'tm-studio-definition',
  imports: [
    NgTemplateOutlet,
    TmButton,
    TmExpressionEditor,
    TmFormField,
    TmIcon,
    TmInput,
    TmNumber,
    TmOption,
    TmOptionGroup,
    TmPathPicker,
    TmSegment,
    TmSegmented,
    TmSelect,
    TmStudioParameters,
    TmStudioTerms,
    TmSwitch,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-studio-definition' },
  template: `
    <!-- The report type: each keeps its own terms for the session. -->
    <tm-segmented size="sm" [ariaLabel]="text('type')" [value]="state.kind()" (valueChange)="switchKind($event)" [readonly]="!state.editable()">
      @for (kind of kinds; track kind) {
        <tm-segment [value]="kind" [label]="text('kind.' + kind)" />
      }
    </tm-segmented>

    <!-- General: the title and the description in each content slot, and the code under More. -->
    <section class="tm-studio-definition__section" data-section="general" [attr.aria-labelledby]="id + '-general'">
      <ng-container *ngTemplateOutlet="headingTemplate; context: { section: 'general', heading: text('section.general') }" />
      @for (slot of state.slots(); track slot.slot) {
        <tm-form-field [label]="slotted('general.title', slot.symbol)" size="sm">
          <input tmInput [attr.data-member]="slotName('title', slot.slot)" [dir]="slot.dir" [value]="member(slotName('title', slot.slot))" [placeholder]="state.defaultTitle()" [readonly]="!state.editable()" (valueChange)="state.setMember(slotName('title', slot.slot), $event)" />
        </tm-form-field>
      }
      @for (slot of state.slots(); track slot.slot) {
        <tm-form-field [label]="slotted('general.description', slot.symbol)" size="sm">
          <textarea tmInput rows="2" [attr.data-member]="slotName('description', slot.slot)" [dir]="slot.dir" [value]="member(slotName('description', slot.slot))" [readonly]="!state.editable()" (valueChange)="state.setMember(slotName('description', slot.slot), $event)"></textarea>
        </tm-form-field>
      }
      <details class="tm-studio-definition__more">
        <summary>{{ text('general.more') }}</summary>
        <tm-form-field [label]="text('general.code')" [hint]="text('general.codeHint')" size="sm">
          <input tmInput data-member="code" dir="ltr" [value]="member('code')" [readonly]="!state.editable()" (valueChange)="state.setMember('code', $event)" />
        </tm-form-field>
      </details>
    </section>

    <!-- Parameters: a card per name the expressions hold, in order of appearance. -->
    <section class="tm-studio-definition__section" data-section="parameters" [attr.aria-labelledby]="id + '-parameters'">
      <ng-container *ngTemplateOutlet="headingTemplate; context: { section: 'parameters', heading: text('section.parameters') }" />
      @if ((state.checks()?.cards() ?? []).length === 0) {
        <p class="tm-studio-definition__hint">{{ text('parameters.none') }}</p>
      }
      <tm-studio-parameters />
    </section>

    <!-- Filter: the rows to keep. -->
    <section class="tm-studio-definition__section" data-section="filter" [attr.aria-labelledby]="id + '-filter'">
      <ng-container *ngTemplateOutlet="headingTemplate; context: { section: 'filter', heading: text('section.filter') }" />
      <tm-expression-editor
        #filter
        clause="filter"
        [draft]="state.checks()?.draft"
        [root]="state.root()"
        [rows]="2"
        [readonly]="!state.editable()"
        [ariaLabel]="text('section.filter')"
        [placeholder]="text('filterPlaceholder')"
        [value]="document().filter ?? ''"
        (valueChange)="setFilter($event)"
      />
    </section>

    <!-- The type's own sections. -->
    @switch (state.kind()) {
      @case ('List') {
        <ng-container *ngTemplateOutlet="termsTemplate; context: { list: 'columns', heading: text('section.columns') }" />
        <ng-container *ngTemplateOutlet="orderBy" />
        <ng-container *ngTemplateOutlet="topTemplate" />
      }
      @case ('Summary') {
        <ng-container *ngTemplateOutlet="termsTemplate; context: { list: 'columns', heading: text('section.columns') }" />
        <ng-container *ngTemplateOutlet="havingTemplate" />
        <ng-container *ngTemplateOutlet="orderBy" />
        <ng-container *ngTemplateOutlet="topTemplate" />
        <!-- Spec 0034 §12.3: visible, but unavailable with its reason while the summary has no measure. -->
        <tm-switch [checked]="block()['totals'] === true" [disabledReason]="totalsReason()" (checkedChange)="setBlock({ totals: $event || undefined })">
          {{ text('totals') }}
        </tm-switch>
      }
      @case ('Pivot') {
        <ng-container *ngTemplateOutlet="termsTemplate; context: { list: 'rows', heading: text('section.rows') }" />
        @if (state.terms('rows').length === 1) {
          <ng-container *ngTemplateOutlet="termsTemplate; context: { list: 'attributes', heading: text('section.attributes') }" />
        }
        <ng-container *ngTemplateOutlet="termsTemplate; context: { list: 'pivotColumns', heading: text('section.pivotColumns') }" />
        <ng-container *ngTemplateOutlet="termsTemplate; context: { list: 'measures', heading: text('section.measures') }" />
        <ng-container *ngTemplateOutlet="havingTemplate" />
        <tm-switch [checked]="block()['rowTotals'] === true" (checkedChange)="setBlock({ rowTotals: $event || undefined })">{{ text('rowTotals') }}</tm-switch>
        <tm-switch [checked]="block()['columnTotals'] === true" (checkedChange)="setBlock({ columnTotals: $event || undefined })">{{ text('columnTotals') }}</tm-switch>
      }
      @case ('Chart') {
        <section class="tm-studio-definition__section" data-section="chartType" [attr.aria-labelledby]="id + '-chartType'">
          <ng-container *ngTemplateOutlet="headingTemplate; context: { section: 'chartType', heading: text('section.chartType') }" />
          <tm-select size="sm" [value]="chart().type" (valueChange)="setChart({ type: $event })" [aria-label]="text('section.chartType')" [readonly]="!state.editable()">
            @for (group of chartGroups; track group.key) {
              <tm-option-group [label]="text('chartGroup.' + group.key)">
                @for (type of group.types; track type) {
                  <tm-option [value]="type" [label]="text('chartType.' + type)">{{ text('chartType.' + type) }}</tm-option>
                }
              </tm-option-group>
            }
          </tm-select>
        </section>
        <ng-container *ngTemplateOutlet="termsTemplate; context: { list: 'dimensions', heading: text('section.dimensions') }" />
        <ng-container *ngTemplateOutlet="termsTemplate; context: { list: 'measure', heading: text('section.measure') }" />
        <ng-container *ngTemplateOutlet="chartOptionsTemplate" />
        <ng-container *ngTemplateOutlet="havingTemplate" />
        <ng-container *ngTemplateOutlet="topTemplate" />
        <section class="tm-studio-definition__section" data-section="orderBy" [attr.aria-labelledby]="id + '-orderBy'">
          <ng-container *ngTemplateOutlet="headingTemplate; context: { section: 'orderBy', heading: text('section.orderBy') }" />
          <div class="tm-studio-definition__row">
            <tm-select size="sm" [value]="chart().orderBy ?? ''" (valueChange)="setChart({ orderBy: $event || undefined })" [aria-label]="text('order.by')">
              <tm-option value="" [label]="text('order.none')">{{ text('order.none') }}</tm-option>
              <tm-option value="dimension" [label]="text('order.dimension')">{{ text('order.dimension') }}</tm-option>
              <tm-option value="measure" [label]="text('order.measure')">{{ text('order.measure') }}</tm-option>
            </tm-select>
            <tm-select size="sm" [value]="chart().order ?? 'asc'" (valueChange)="setChart({ order: $event === 'desc' ? 'desc' : undefined })" [aria-label]="text('order.direction')">
              <tm-option value="asc" [label]="text('order.ascending')">{{ text('order.ascending') }}</tm-option>
              <tm-option value="desc" [label]="text('order.descending')">{{ text('order.descending') }}</tm-option>
            </tm-select>
          </div>
        </section>
      }
    }

    <!-- Drill-through columns: empty shows the root's default columns. -->
    @if (state.kind() !== 'List' && state.root() !== '') {
      <section class="tm-studio-definition__section" data-section="drillColumns" [attr.aria-labelledby]="id + '-drillColumns'">
        <ng-container *ngTemplateOutlet="headingTemplate; context: { section: 'drillColumns', heading: text('section.drillColumns') }" />
        <p class="tm-studio-definition__hint">{{ text('drillHint') }}</p>
        <tm-path-picker
          class="tm-studio-definition__drill"
          size="sm"
          [root]="state.root()"
          mode="columns"
          selection="multiple"
          [selected]="drill()"
          (selectedChange)="setDrill($event)"
          [ariaLabel]="text('section.drillColumns')"
        />
      </section>
    }

    <!-- A section's heading, with how many problems the section holds. -->
    <ng-template #headingTemplate let-section="section" let-heading="heading">
      <h3 class="tm-studio-definition__heading" [id]="id + '-' + section">
        {{ heading }}
        @if (state.checks()?.count(section); as count) {
          <span class="tm-studio-definition__count">{{ problems(count) }}</span>
        }
      </h3>
    </ng-template>

    <!-- A term list's section. -->
    <ng-template #termsTemplate let-list="list" let-heading="heading">
      <section class="tm-studio-definition__section" [attr.data-section]="list" [attr.aria-labelledby]="id + '-' + list">
        <ng-container *ngTemplateOutlet="headingTemplate; context: { section: list, heading: heading }" />
        @if (list === 'attributes') {
          <p class="tm-studio-definition__hint">{{ text('attributesHint') }}</p>
        }
        <tm-studio-terms [list]="list" [heading]="heading" />
      </section>
    </ng-template>

    <!-- Having: the groups to keep. -->
    <ng-template #havingTemplate>
      <section class="tm-studio-definition__section" data-section="having" [attr.aria-labelledby]="id + '-having'">
        <ng-container *ngTemplateOutlet="headingTemplate; context: { section: 'having', heading: text('section.having') }" />
        <tm-expression-editor
          #havingEditor
          clause="having"
          [draft]="state.checks()?.draft"
          [root]="state.root()"
          [rows]="2"
          [readonly]="!state.editable()"
          [ariaLabel]="text('section.having')"
          [placeholder]="text('havingPlaceholder')"
          [value]="havingText()"
          (valueChange)="setBlock({ having: $event === '' ? undefined : $event })"
        />
      </section>
    </ng-template>

    <!-- Top: a list's or a summary's or a chart's row cap. -->
    <ng-template #topTemplate>
      <tm-form-field data-section="top" [label]="text('section.top')" [hint]="text('topHint', { max: topMax() })" size="sm">
        <input tmNumber [value]="topValue()" (valueChange)="setBlock({ top: $event ?? undefined })" [min]="1" [max]="topMax()" [readonly]="!state.editable()" />
      </tm-form-field>
    </ng-template>

    <!-- Order by: a list's or a summary's order items, each a column or an expression, ascending or descending. -->
    <ng-template #orderBy>
      <section class="tm-studio-definition__section" data-section="orderBy" [attr.aria-labelledby]="id + '-orderBy'">
        <ng-container *ngTemplateOutlet="headingTemplate; context: { section: 'orderBy', heading: text('section.orderBy') }" />
        @for (order of orders(); track $index; let index = $index) {
          <div class="tm-studio-definition__order" role="group" [attr.data-order]="index" [attr.aria-label]="text('order.item', { n: index + 1 })">
            <div class="tm-studio-definition__row">
              <tm-select size="sm" [value]="orderKey(order)" (valueChange)="setOrderKey(index, $event)" [aria-label]="text('order.by')">
                @for (column of state.terms('columns'); track $index; let at = $index) {
                  <tm-option [value]="'t' + at" [label]="state.labelOf(column)">{{ state.labelOf(column) }}</tm-option>
                }
                <tm-option value="expr" [label]="text('order.expression')">{{ text('order.expression') }}</tm-option>
              </tm-select>
              <tm-select size="sm" [value]="order.desc === true ? 'desc' : 'asc'" (valueChange)="setOrder(index, { desc: $event === 'desc' || undefined })" [aria-label]="text('order.direction')">
                <tm-option value="asc" [label]="text('order.ascending')">{{ text('order.ascending') }}</tm-option>
                <tm-option value="desc" [label]="text('order.descending')">{{ text('order.descending') }}</tm-option>
              </tm-select>
              <button type="button" tmButton variant="ghost" size="sm" [attr.aria-label]="text('order.remove', { n: index + 1 })" (click)="removeOrder(index)">
                <tm-icon [svg]="removeGlyph" />
              </button>
            </div>
            @if (order.term === undefined) {
              <!-- The expression shows its problems from the shared check. -->
              <tm-expression-editor
                data-field="expression"
                clause="orderBy"
                [draft]="state.checks()?.draftOf(orderPointer(index))"
                [root]="state.root()"
                [rows]="1"
                [ariaLabel]="text('order.expression')"
                [value]="order.expr ?? ''"
                (valueChange)="setOrder(index, { expr: $event })"
              />
            }
          </div>
        }
        <button type="button" tmButton variant="ghost" size="sm" class="tm-studio-definition__add" [disabled]="!state.editable()" (click)="addOrder()">
          <tm-icon [svg]="addGlyph" />
          {{ text('order.add') }}
        </button>
      </section>
    </ng-template>

    <!-- A chart's options: legend, stacking, markers, labels, palette, the axis range and the thresholds. -->
    <ng-template #chartOptionsTemplate>
      <section class="tm-studio-definition__section" data-section="options" [attr.aria-labelledby]="id + '-options'">
        <ng-container *ngTemplateOutlet="headingTemplate; context: { section: 'options', heading: text('section.options') }" />
        <tm-form-field [label]="text('options.legend')" size="sm">
          <tm-select size="sm" [value]="chartOptions().legend ?? 'auto'" (valueChange)="setOptions({ legend: $event === 'auto' ? undefined : $event })">
            @for (value of legends; track value) {
              <tm-option [value]="value" [label]="text('options.legendValue.' + value)">{{ text('options.legendValue.' + value) }}</tm-option>
            }
          </tm-select>
        </tm-form-field>
        <tm-form-field [label]="text('options.stack')" size="sm">
          <tm-select size="sm" [value]="chartOptions().stack ?? 'none'" (valueChange)="setOptions({ stack: $event === 'none' ? undefined : $event })">
            @for (value of stacks; track value) {
              <tm-option [value]="value" [label]="text('options.stackValue.' + value)">{{ text('options.stackValue.' + value) }}</tm-option>
            }
          </tm-select>
        </tm-form-field>
        <tm-switch [checked]="chartOptions().markers === true" (checkedChange)="setOptions({ markers: $event || undefined })">{{ text('options.markers') }}</tm-switch>
        <tm-switch [checked]="chartOptions().labels === true" (checkedChange)="setOptions({ labels: $event || undefined })">{{ text('options.labels') }}</tm-switch>
        <tm-form-field [label]="text('options.palette')" size="sm">
          <tm-select size="sm" [value]="chartOptions().palette ?? 'categorical'" (valueChange)="setOptions({ palette: $event === 'categorical' ? undefined : $event })">
            @for (value of palettes; track value) {
              <tm-option [value]="value" [label]="text('options.paletteValue.' + value)">{{ text('options.paletteValue.' + value) }}</tm-option>
            }
          </tm-select>
        </tm-form-field>
        <div class="tm-studio-definition__row">
          <tm-form-field [label]="text('options.min')" size="sm">
            <input tmNumber [value]="chartOptions().min ?? null" (valueChange)="setOptions({ min: $event ?? undefined })" [placeholder]="text('options.automatic')" />
          </tm-form-field>
          <tm-form-field [label]="text('options.max')" size="sm">
            <input tmNumber [value]="chartOptions().max ?? null" (valueChange)="setOptions({ max: $event ?? undefined })" [placeholder]="text('options.automatic')" />
          </tm-form-field>
        </div>
        <div class="tm-studio-definition__thresholds" role="group" [attr.aria-label]="text('options.thresholds')">
          @for (threshold of chartOptions().thresholds ?? []; track $index; let index = $index) {
            <div class="tm-studio-definition__row" role="group" [attr.aria-label]="text('options.threshold', { n: index + 1 })">
              <tm-form-field [label]="text('options.value')" size="sm">
                <input tmNumber [value]="threshold.value" (valueChange)="setThreshold(index, { value: $event ?? 0 })" />
              </tm-form-field>
              <tm-form-field [label]="text('options.tone')" size="sm">
                <tm-select size="sm" [value]="threshold.tone" (valueChange)="setThreshold(index, { tone: $event })">
                  @for (tone of tones; track tone) {
                    <tm-option [value]="tone" [label]="text('options.toneValue.' + tone)">{{ text('options.toneValue.' + tone) }}</tm-option>
                  }
                </tm-select>
              </tm-form-field>
              <button type="button" tmButton variant="ghost" size="sm" [attr.aria-label]="text('options.removeThreshold', { n: index + 1 })" (click)="removeThreshold(index)">
                <tm-icon [svg]="removeGlyph" />
              </button>
            </div>
          }
          <button type="button" tmButton variant="ghost" size="sm" class="tm-studio-definition__add" (click)="addThreshold()">
            <tm-icon [svg]="addGlyph" />
            {{ text('options.addThreshold') }}
          </button>
        </div>
      </section>
    </ng-template>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }

    .tm-studio-definition__section {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }

    /* A deferred block inserts the definition before its first update pass, and a frame may paint before that pass
       binds the sections' fields and headings: until it labels a section, the section takes no room, and the type's
       control has none either (tm-segmented's own rule), so the definition lands whole, in one frame. */
    .tm-studio-definition__section:not([aria-labelledby]) {
      display: none;
    }

    .tm-studio-definition__heading {
      margin: 0;
      color: var(--text-secondary);
      font-size: var(--text-xs);
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }

    .tm-studio-definition__hint {
      margin: 0;
      color: var(--text-muted);
      font-size: var(--text-xs);
    }

    .tm-studio-definition__more summary {
      color: var(--text-secondary);
      font-size: var(--text-sm);
      cursor: pointer;
    }

    .tm-studio-definition__count {
      margin-inline-start: var(--space-1);
      color: var(--error);
      letter-spacing: normal;
      text-transform: none;
    }

    .tm-studio-definition__row {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      gap: var(--space-2);
    }

    .tm-studio-definition__order,
    .tm-studio-definition__thresholds {
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
    }

    .tm-studio-definition__add {
      align-self: flex-start;
    }

    .tm-studio-definition__drill {
      max-block-size: 320px;
    }
  `,
})
export class TmStudioDefinition {
  /** The studio's state. */
  protected readonly state = inject(ɵTmStudioState);

  readonly #l10n = inject(TmLocalization);

  /** The filter's editor. */
  private readonly filterEditor = viewChild<TmExpressionEditor>('filter');

  /** The having's editor, when the type has one. */
  private readonly havingEditor = viewChild<TmExpressionEditor>('havingEditor');

  /** The ids' prefix. */
  protected readonly id = `tm-studio-definition-${nextId++}`;

  /** The report types. */
  protected readonly kinds = ɵTM_STUDIO_KINDS;

  /** The chart types, grouped. */
  protected readonly chartGroups = ɵTM_STUDIO_CHART_GROUPS;

  /** The chart legend's positions. */
  protected readonly legends = ['auto', 'none', 'top', 'bottom', 'start', 'end'] as const;

  /** The chart's stackings. */
  protected readonly stacks = ['none', 'stacked', 'normalized'] as const;

  /** The chart's palettes. */
  protected readonly palettes = ['categorical', 'sequential', 'diverging'] as const;

  /** A chart threshold's tones. */
  protected readonly tones = ['positive', 'warning', 'negative'] as const;

  /** The glyph on the Add buttons. */
  protected readonly addGlyph = Plus;

  /** The glyph on the remove buttons. */
  protected readonly removeGlyph = X;

  /** The document. */
  protected readonly document = this.state.document;

  /** The active type's block, as members. */
  protected readonly block: Signal<TmBlockMembers> = computed(() => (this.document()[ɵTM_STUDIO_BLOCKS[this.state.kind()]] ?? {}) as TmBlockMembers);

  /** The chart's block. */
  protected readonly chart: Signal<TmReportChart> = computed(() => this.document().chart ?? ({ type: 'column', dimensions: [] } as unknown as TmReportChart));

  /** The chart's options. */
  protected readonly chartOptions: Signal<TmReportChartOptions> = computed(() => this.chart().options ?? {});

  /** The having's text. */
  protected readonly havingText = computed(() => (typeof this.block()['having'] === 'string' ? (this.block()['having'] as string) : ''));

  /** The top's value. */
  protected readonly topValue = computed(() => (typeof this.block()['top'] === 'number' ? (this.block()['top'] as number) : null));

  /** The largest top the type takes. */
  protected readonly topMax = computed(() => ɵTM_STUDIO_TOP[this.state.kind()]);

  /** The order items of a list or a summary. */
  protected readonly orders: Signal<readonly TmReportOrder[]> = computed(() => (this.block()['orderBy'] as readonly TmReportOrder[] | undefined) ?? []);

  /** The drill-through columns, as a set for the picker. */
  protected readonly drill = computed(() => new Set(this.document().drillColumns ?? []));

  // Spec 0033 §3.4 rule 6: totals need a measure.
  /** Why the totals switch is unavailable: the summary has no measure; `null` when it has one. */
  protected readonly totalsReason = computed(() =>
    this.state.terms('columns').some((term) => ɵtmStudioAggregates(term.expr)) ? null : this.text('totalsReason'),
  );

  /** Registers the filter's and the having's carets with the "Add to" menu while the column shows. */
  constructor() {
    const insert = (editor: TmExpressionEditor | undefined, text: string): boolean => {
      editor?.insertAtCaret(text);
      return editor !== undefined;
    };
    this.state.inserters.set('filter', (text) => insert(this.filterEditor(), text));
    this.state.inserters.set('having', (text) => insert(this.havingEditor(), text));
    inject(DestroyRef).onDestroy(() => this.state.inserters.clear());
  }

  /**
   * A studio string.
   *
   * @param key - The key under `tm.studio`.
   * @param params - Its parameters.
   * @returns The text.
   */
  protected text(key: string, params?: Readonly<Record<string, unknown>>): string {
    return this.state.text(key, params);
  }

  /**
   * A section's problem count, such as "2 problems".
   *
   * @param count - The count.
   * @returns The text.
   */
  protected problems(count: number): string {
    return this.#l10n.ɵtext('tm.queryex.problems', { count })();
  }

  /**
   * An order expression's pointer in the written document.
   *
   * @param index - The order item.
   * @returns The pointer.
   */
  protected orderPointer(index: number): string {
    return `/${ɵTM_STUDIO_BLOCKS[this.state.kind()]}/orderBy/${index}/expr`;
  }

  /**
   * A field's label, with its slot's language when the tenant has more than one.
   *
   * @param key - The label's key.
   * @param symbol - The slot's symbol, or `''`.
   * @returns The label.
   */
  protected slotted(key: string, symbol: string): string {
    return symbol === '' ? this.text(key) : `${this.text(key)} (${symbol})`;
  }

  /** The name a record's text has in a content slot, such as `title2`. */
  protected readonly slotName = ɵtmSlotName;

  /**
   * A record member's text.
   *
   * @param name - The member, in the wire's camel case.
   * @returns Its text, or `''`.
   */
  protected member(name: string): string {
    const value = this.state.details.model()[name];
    return typeof value === 'string' ? value : '';
  }

  /**
   * Switches the report type.
   *
   * @param kind - The type.
   */
  protected switchKind(kind: TmReportKind | null): void {
    if (kind !== null) {
      this.state.switchKind(kind);
    }
  }

  /**
   * Writes the filter.
   *
   * @param filter - The text; empty removes it.
   */
  protected setFilter(filter: string): void {
    if (filter !== (this.document().filter ?? '')) {
      this.state.edit((document) => ({ ...document, filter: filter === '' ? undefined : filter }));
    }
  }

  /**
   * Writes members of the active type's block; an `undefined` member is removed.
   *
   * @param patch - The members.
   */
  protected setBlock(patch: TmBlockMembers): void {
    const block = ɵTM_STUDIO_BLOCKS[this.state.kind()];
    this.state.edit((document) => {
      const next = { ...(document[block] as TmBlockMembers | undefined), ...patch } as Record<string, unknown>;
      for (const name of Object.keys(patch)) {
        if (next[name] === undefined) {
          delete next[name];
        }
      }
      return { ...document, [block]: next };
    });
  }

  /**
   * Writes members of the chart.
   *
   * @param patch - The members.
   */
  protected setChart(patch: Partial<Record<keyof TmReportChart, unknown>>): void {
    this.setBlock(patch);
  }

  /**
   * Writes members of the chart's options; an `undefined` member is removed, and empty options go.
   *
   * @param patch - The members.
   */
  protected setOptions(patch: Partial<Record<keyof TmReportChartOptions, unknown>>): void {
    const next = { ...this.chartOptions(), ...patch } as Record<string, unknown>;
    for (const name of Object.keys(patch)) {
      if (next[name] === undefined) {
        delete next[name];
      }
    }
    this.setChart({ options: Object.keys(next).length === 0 ? undefined : next });
  }

  /**
   * Changes one threshold.
   *
   * @param index - The threshold.
   * @param patch - Its members.
   */
  protected setThreshold(index: number, patch: Partial<TmReportThreshold>): void {
    const thresholds = (this.chartOptions().thresholds ?? []).map((threshold, at) => (at === index ? { ...threshold, ...patch } : threshold));
    this.setOptions({ thresholds });
  }

  /** Adds a threshold at zero, positive. */
  protected addThreshold(): void {
    this.setOptions({ thresholds: [...(this.chartOptions().thresholds ?? []), { value: 0, tone: 'positive' }] });
  }

  /**
   * Removes a threshold.
   *
   * @param index - The threshold.
   */
  protected removeThreshold(index: number): void {
    const thresholds = (this.chartOptions().thresholds ?? []).filter((_, at) => at !== index);
    this.setOptions({ thresholds: thresholds.length === 0 ? undefined : thresholds });
  }

  /**
   * An order item's choice in its select: a column by index, or an expression.
   *
   * @param order - The item.
   * @returns `t<index>` or `expr`.
   */
  protected orderKey(order: TmReportOrder): string {
    return order.term === undefined ? 'expr' : `t${order.term}`;
  }

  /**
   * Points an order item at a column or at an expression.
   *
   * @param index - The item.
   * @param key - `t<index>` or `expr`.
   */
  protected setOrderKey(index: number, key: string | undefined): void {
    if (key === undefined) {
      return;
    }
    const { desc } = this.orders()[index] ?? {};
    const order: TmReportOrder = key === 'expr' ? { expr: '' } : { term: Number(key.slice(1)) };
    this.#setOrders(this.orders().map((item, at) => (at === index ? { ...order, ...(desc === true && { desc }) } : item)));
  }

  /**
   * Changes an order item; an `undefined` member is removed.
   *
   * @param index - The item.
   * @param patch - Its members.
   */
  protected setOrder(index: number, patch: Partial<Record<keyof TmReportOrder, unknown>>): void {
    this.#setOrders(
      this.orders().map((item, at) => {
        if (at !== index) {
          return item;
        }
        const next = { ...item, ...patch } as Record<string, unknown>;
        for (const name of Object.keys(patch)) {
          if (next[name] === undefined) {
            delete next[name];
          }
        }
        return next as TmReportOrder;
      }),
    );
  }

  /** Adds an order item on the first column, else on an expression. */
  protected addOrder(): void {
    this.#setOrders([...this.orders(), this.state.terms('columns').length > 0 ? { term: 0 } : { expr: '' }]);
  }

  /**
   * Removes an order item.
   *
   * @param index - The item.
   */
  protected removeOrder(index: number): void {
    this.#setOrders(this.orders().filter((_, at) => at !== index));
  }

  /**
   * Writes the drill-through columns: the ones kept in their order, then the new ones.
   *
   * @param selected - The picker's selection.
   */
  protected setDrill(selected: ReadonlySet<string>): void {
    const kept = (this.document().drillColumns ?? []).filter((key) => selected.has(key));
    const added = [...selected].filter((key) => !kept.includes(key));
    const columns = [...kept, ...added];
    this.state.edit((document) => ({ ...document, drillColumns: columns.length === 0 ? undefined : columns }));
  }

  /**
   * Writes the order items.
   *
   * @param orders - The items.
   */
  #setOrders(orders: readonly TmReportOrder[]): void {
    this.setBlock({ orderBy: orders.length === 0 ? undefined : orders });
  }
}
