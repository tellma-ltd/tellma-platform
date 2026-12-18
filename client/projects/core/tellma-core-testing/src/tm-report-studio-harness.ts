// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ComponentHarness, HarnessPredicate, type TestElement } from '@angular/cdk/testing';
import {
  TmButtonHarness,
  TmMenuHarness,
  TmReorderListHarness,
  TmSegmentedHarness,
  TmSelectHarness,
  TmSplitterHarness,
  TmSwitchHarness,
} from '@tellma/core-ui-testing';

import { TmExpressionEditorHarness } from './tm-expression-editor-harness';
import { TmPathPickerHarness } from './tm-path-picker-harness';
import { TmReportHostHarness } from './tm-report-host-harness';

// A harness for @tellma/core/report-studio's studio: the panel's two
// columns and their rails, the Root select and the fields, the definition's
// type, sections and term lists, the open item's editor with its Labels
// table, the "Add to" menu, the parameter cards, the problems badge in the
// page header's title row with its list and the sections' counts, Share in
// the page's action bar, and
// the preview's toolbar, Auto-preview switch, out-of-date strip and host.
// The term lists are keyed by their data-list attribute, which names the
// block's member: columns, rows, pivotColumns, measures, dimensions,
// measure or attributes; the sections by their data-section attribute; and
// the parameter cards by their key in lower case.

/** One of the panel's two columns. */
export type TmReportStudioColumn = 'fields' | 'definition';

/** A term list of the studio's definition, by the block member it edits. */
export type TmReportStudioList = 'columns' | 'rows' | 'pivotColumns' | 'measures' | 'dimensions' | 'measure' | 'attributes';

/** A select of the open item's editor, by what it sets. */
export type TmReportStudioItemSelect = 'display' | 'grouping' | 'dateStyle' | 'calendar' | 'enumName' | 'order';

/** A switch of the open item's editor, by what it sets: a dimension's auto-expand or its tree. */
export type TmReportStudioItemSwitch = 'expand' | 'tree';

/**
 * Harness for the open item's editor, `tm-studio-item-editor`: its
 * expression, display and format fields, and its Labels table.
 */
export class TmReportStudioItemHarness extends ComponentHarness {
  /** The selector of the `tm-studio-item-editor` element. */
  static hostSelector = 'tm-studio-item-editor';

  /** The Labels table's value inputs, one per row. */
  readonly #values = this.locatorForAll('.tm-studio-item-editor__table tbody tr td:first-child input');
  /** The Labels table's status line. */
  readonly #status = this.locatorForOptional('.tm-studio-item-editor__status');
  /** The editor's buttons. */
  readonly #buttons = this.locatorForAll('button');
  /** The decimals' input. */
  readonly #decimals = this.locatorForOptional('[data-field="decimals"] input');

  /** The expression's editor. */
  readonly getExpression = this.locatorFor(TmExpressionEditorHarness);

  /**
   * One of the editor's selects.
   *
   * @param field - What the select sets.
   * @returns The select, or `null` when the term has no such field.
   */
  async getSelect(field: TmReportStudioItemSelect): Promise<TmSelectHarness | null> {
    return this.locatorForOptional(new HarnessPredicate(TmSelectHarness, { ancestor: `[data-field="${field}"]` }))();
  }

  /**
   * One of the editor's switches.
   *
   * @param field - What the switch sets.
   * @returns The switch, or `null` when the term has no such field.
   */
  async getSwitch(field: TmReportStudioItemSwitch): Promise<TmSwitchHarness | null> {
    return this.locatorForOptional(new HarnessPredicate(TmSwitchHarness, { selector: `[data-field="${field}"]` }))();
  }

  /**
   * The decimals' placeholder: the preview's resolved count, or the display's default.
   *
   * @returns The placeholder, or `null` when the display takes no decimals.
   */
  async getDecimalsPlaceholder(): Promise<string | null> {
    return (await (await this.#decimals())?.getAttribute('placeholder')) ?? null;
  }

  /**
   * The values of the Labels table's rows, as typed.
   *
   * @returns The values, in order; empty when the table is absent or empty.
   */
  async getChoiceValues(): Promise<string[]> {
    return Promise.all((await this.#values()).map((input) => input.getProperty<string>('value')));
  }

  /**
   * The Labels table's status line, such as how many labels a fill added.
   *
   * @returns The text, or `''`.
   */
  async getStatus(): Promise<string> {
    return ((await (await this.#status())?.text()) ?? '').trim();
  }

  /**
   * Clicks one of the editor's buttons by its text or its accessible name.
   *
   * @param name - The button's text or accessible name, such as "Fill from preview" or "Done".
   */
  async clickButton(name: string): Promise<void> {
    await (await this.#button(name)).click();
  }

  /**
   * Whether one of the editor's buttons is disabled.
   *
   * @param name - The button's text or accessible name.
   * @returns `true` when disabled.
   */
  async isButtonDisabled(name: string): Promise<boolean> {
    return (await this.#button(name)).getProperty<boolean>('disabled');
  }

  /**
   * A button by its text or its accessible name.
   *
   * @param name - The name.
   * @returns The button.
   */
  async #button(name: string): Promise<TestElement> {
    for (const button of await this.#buttons()) {
      if ((await button.text()).trim() === name || (await button.getAttribute('aria-label')) === name) {
        return button;
      }
    }
    throw new Error(`The item editor has no "${name}" button.`);
  }
}

/**
 * Harness for the report studio, `tm-report-studio`: the panel's columns
 * and rails, the root, the fields, the type, the term lists, the open item,
 * the "Add to" menu and the preview.
 *
 * @example
 * ```ts
 * const studio = await loader.getHarness(TmReportStudioHarness);
 * await studio.chooseRoot('Customers');
 * await studio.addField('CreditLimit', 'Columns');
 * expect(await studio.getTerms('columns')).toEqual(['Credit limit']);
 * ```
 */
export class TmReportStudioHarness extends ComponentHarness {
  /** The selector of the `tm-report-studio` element. */
  static hostSelector = 'tm-report-studio';

  /** The read-only notice. */
  readonly #notice = this.locatorForOptional('.tm-report-studio__notice');
  /** The read-only notice's "Save a copy" link. */
  readonly #copy = this.locatorForOptional('.tm-report-studio__copy');
  /** Share, in the page's action bar. */
  readonly #share = this.documentRootLocatorFactory().locatorForOptional(
    new HarnessPredicate(TmButtonHarness, { selector: '[data-tm-action="studio.share"]' }),
  );
  /** The problems badge, which the page header's title row holds, outside the studio. */
  readonly #problems = this.documentRootLocatorFactory().locatorForOptional('.tm-page-header__title-row .tm-studio-checks__badge');
  /** The preview's out-of-date strip. */
  readonly #stale = this.locatorForOptional('.tm-studio-preview__stale');
  /** The preview's Auto-preview switch. */
  readonly #auto = this.locatorForOptional(new HarnessPredicate(TmSwitchHarness, { selector: '.tm-studio-preview__auto' }));
  /** The fields column. */
  readonly #fields = this.locatorForOptional('.tm-report-studio__fields');
  /** The definition column. */
  readonly #definition = this.locatorForOptional('.tm-report-studio__definition');
  /** The Root select. */
  readonly #root = this.locatorForOptional(new HarnessPredicate(TmSelectHarness, { selector: '.tm-report-studio__root' }));
  /** The type's segmented control. */
  readonly #kind = this.locatorForOptional(new HarnessPredicate(TmSegmentedHarness, { selector: 'tm-studio-definition > tm-segmented' }));
  /** The panel's panes. */
  readonly #panel = this.locatorForOptional('.tm-report-studio__panel');
  /** The preview's toolbar buttons. */
  readonly #toolbar = this.locatorForAll('.tm-studio-preview__toolbar button');
  /** The preview's empty text. */
  readonly #previewEmpty = this.locatorForOptional('.tm-studio-preview__empty');

  /** The splitter between the panel and the preview, from md up. */
  readonly getSplitter = this.locatorForOptional(TmSplitterHarness);

  /** The fields' picker, once a root is chosen. */
  readonly getPicker = this.locatorForOptional(TmPathPickerHarness);

  /** The preview's report host, once a preview is current. */
  readonly getPreview = this.locatorForOptional(TmReportHostHarness);

  /** The open item's editor. */
  readonly getItem = this.locatorForOptional(TmReportStudioItemHarness);

  /** The filter's editor. */
  readonly getFilter = this.locatorForOptional(new HarnessPredicate(TmExpressionEditorHarness, { selector: '[clause="filter"]' }));

  /** The having's editor, for a type that has one. */
  readonly getHaving = this.locatorForOptional(new HarnessPredicate(TmExpressionEditorHarness, { selector: '[clause="having"]' }));

  /**
   * The Root select's shown text.
   *
   * @returns The chosen root's label, or the placeholder.
   */
  async getRoot(): Promise<string> {
    return (await this.#rootSelect()).getTriggerText();
  }

  /**
   * The Root select's options.
   *
   * @returns Their texts, in order.
   */
  async getRootOptions(): Promise<string[]> {
    const select = await this.#rootSelect();
    await select.open();
    const texts = await Promise.all((await select.getOptions()).map((option) => option.getText()));
    await select.close();
    return texts;
  }

  /**
   * Chooses a root by its label; a confirmation follows when the report has terms.
   *
   * @param label - The root's label.
   */
  async chooseRoot(label: string): Promise<void> {
    await (await this.#rootSelect()).selectOption(label);
  }

  /**
   * The report type the definition shows.
   *
   * @returns The type's label, or `null` before the definition loads.
   */
  async getKind(): Promise<string | null> {
    return (await this.#kind())?.getCheckedLabel() ?? null;
  }

  /**
   * Switches the report type.
   *
   * @param label - The type's label, such as "Pivot".
   */
  async switchKind(label: string): Promise<void> {
    const kind = await this.#kind();
    if (kind === null) {
      throw new Error('The studio shows no definition.');
    }
    await kind.check(label);
  }

  /**
   * Whether a column is collapsed to its rail.
   *
   * @param column - The column.
   * @returns `true` when collapsed.
   */
  async isCollapsed(column: TmReportStudioColumn): Promise<boolean> {
    return (await (column === 'fields' ? this.#fields() : this.#definition())) === null;
  }

  /**
   * Collapses a column to its rail, or expands it from its rail.
   *
   * @param column - The column.
   */
  async toggleColumn(column: TmReportStudioColumn): Promise<void> {
    const button = await this.locatorForOptional(`button[data-column="${column}"]`)();
    if (button === null) {
      throw new Error(`The studio shows no ${column} column.`);
    }
    await button.click();
  }

  /**
   * Whether the panel is inert, as for a report the user may not edit.
   *
   * @returns `true` when inert.
   */
  async isPanelInert(): Promise<boolean> {
    return (await (await this.#panel())?.getProperty<boolean>('inert')) ?? false;
  }

  /**
   * The read-only notice.
   *
   * @returns Its text, or `null` when the report is editable.
   */
  async getNotice(): Promise<string | null> {
    return ((await (await this.#notice())?.text()) ?? null)?.trim() ?? null;
  }

  /**
   * The read-only notice's "Save a copy" link.
   *
   * @returns Its href, or `null`.
   */
  async getCopyHref(): Promise<string | null> {
    return (await (await this.#copy())?.getAttribute('href')) ?? null;
  }

  /**
   * Whether Share shows in the page's action bar: on the edit page of a loaded report whose grants and record leave share or publish open.
   *
   * @returns `true` when it shows.
   */
  async hasShare(): Promise<boolean> {
    return (await this.#share()) !== null;
  }

  /**
   * Share, in the page's action bar.
   *
   * @returns Its button, or `null` when it does not show.
   */
  async getShare(): Promise<TmButtonHarness | null> {
    return this.#share();
  }

  /** Opens the share dialog. */
  async share(): Promise<void> {
    const share = await this.#share();
    if (share === null) {
      throw new Error('The studio shows no Share.');
    }
    await share.click();
  }

  /**
   * The problems badge's text, such as "2 problems".
   *
   * @returns The text, or `null` while the definition has no problem.
   */
  async getProblemCount(): Promise<string | null> {
    return ((await (await this.#problems())?.text()) ?? null)?.trim() ?? null;
  }

  /**
   * Opens the problems list from the badge.
   *
   * @returns The list, a menu with a group per section.
   */
  async openProblems(): Promise<TmMenuHarness> {
    const badge = await this.#problems();
    if (badge === null) {
      throw new Error('The studio shows no problems.');
    }
    await badge.click();
    return this.documentRootLocatorFactory().locatorFor(TmMenuHarness)();
  }

  /**
   * The problem count a section's heading shows.
   *
   * @param section - The section, such as `filter`, `measures` or `parameters`.
   * @returns The count's text, such as "1 problem", or `null` when it holds none.
   */
  async getSectionProblems(section: string): Promise<string | null> {
    const count = await this.locatorForOptional(`[data-section="${section}"] .tm-studio-definition__count`)();
    return ((await count?.text()) ?? null)?.trim() ?? null;
  }

  /**
   * The parameter cards' keys.
   *
   * @returns The keys with their `@`, in order.
   */
  async getParameters(): Promise<string[]> {
    const keys = await this.locatorForAll('.tm-studio-parameters__key')();
    return Promise.all(keys.map(async (key) => (await key.text()).trim()));
  }

  /**
   * A parameter card's type: its tag, or the pick's shown choice.
   *
   * @param name - The parameter's key.
   * @returns The type's text.
   */
  async getParameterType(name: string): Promise<string> {
    const pick = await this.#cardSelect(name, 'type');
    if (pick !== null) {
      return pick.getTriggerText();
    }
    const tag = await this.locatorFor(`${this.#card(name)} .tm-studio-parameters__type`)();
    return (await tag.text()).trim();
  }

  /**
   * Whether a card asks the author to pick its type.
   *
   * @param name - The parameter's key.
   * @returns `true` when its type is a pick.
   */
  async isParameterTypePicked(name: string): Promise<boolean> {
    return (await this.#cardSelect(name, 'type')) !== null;
  }

  /**
   * Picks a card's type.
   *
   * @param name - The parameter's key.
   * @param label - The type's label, or "From its uses".
   */
  async pickParameterType(name: string, label: string): Promise<void> {
    const pick = await this.#cardSelect(name, 'type');
    if (pick === null) {
      throw new Error(`The type of @${name} is not a pick.`);
    }
    await pick.selectOption(label);
  }

  /**
   * A card's Display select.
   *
   * @param name - The parameter's key.
   * @returns The select, or `null` when the type takes no display.
   */
  async getParameterDisplay(name: string): Promise<TmSelectHarness | null> {
    return this.#cardSelect(name, 'display');
  }

  /**
   * A card's Default editor.
   *
   * @param name - The parameter's key.
   * @returns The editor.
   */
  async getParameterDefault(name: string): Promise<TmExpressionEditorHarness> {
    return this.locatorFor(new HarnessPredicate(TmExpressionEditorHarness, { ancestor: `${this.#card(name)} [data-field="default"]` }))();
  }

  /**
   * An order expression's editor.
   *
   * @param index - The order item.
   * @returns The editor, or `null` when the item orders by a column.
   */
  async getOrderEditor(index: number): Promise<TmExpressionEditorHarness | null> {
    return this.locatorForOptional(new HarnessPredicate(TmExpressionEditorHarness, { ancestor: `[data-section="orderBy"] [data-order="${index}"]` }))();
  }

  /**
   * Turns Auto-preview on or off.
   *
   * @param on - Whether the preview runs as the query changes.
   */
  async setAutoPreview(on: boolean): Promise<void> {
    const toggle = await this.#auto();
    if (toggle === null) {
      throw new Error('The studio shows no preview.');
    }
    if ((await toggle.isChecked()) !== on) {
      await toggle.toggle();
    }
  }

  /**
   * The preview's out-of-date strip.
   *
   * @returns Its text, or `null` while the preview is current or a run of the definition is pending.
   */
  async getStale(): Promise<string | null> {
    return ((await (await this.#stale())?.text()) ?? null)?.trim() ?? null;
  }

  /**
   * A term list.
   *
   * @param list - The list.
   * @returns Its reorder list, or `null` when the type has none.
   */
  async getList(list: TmReportStudioList): Promise<TmReorderListHarness | null> {
    return this.locatorForOptional(new HarnessPredicate(TmReorderListHarness, { ancestor: `tm-studio-terms[data-list="${list}"]` }))();
  }

  /**
   * A term list's items' labels.
   *
   * @param list - The list.
   * @returns The labels, in order; empty when the type has no such list.
   */
  async getTerms(list: TmReportStudioList): Promise<string[]> {
    const labels = await this.locatorForAll(`tm-studio-terms[data-list="${list}"] .tm-studio-terms__label`)();
    return Promise.all(labels.map(async (label) => (await label.text()).trim()));
  }

  /**
   * A term list's items' expressions, as the items show them.
   *
   * @param list - The list.
   * @returns The texts, in order.
   */
  async getTermTexts(list: TmReportStudioList): Promise<string[]> {
    const texts = await this.locatorForAll(`tm-studio-terms[data-list="${list}"] .tm-studio-terms__expr`)();
    return Promise.all(texts.map(async (text) => (await text.text()).trim()));
  }

  /**
   * Opens a term's editor, or closes it when open.
   *
   * @param list - The list.
   * @param index - The term's index.
   */
  async openTerm(list: TmReportStudioList, index: number): Promise<void> {
    const buttons = await this.locatorForAll(`tm-studio-terms[data-list="${list}"] .tm-studio-terms__open`)();
    const button = buttons[index];
    if (button === undefined) {
      throw new Error(`The ${list} list has no term ${index}.`);
    }
    await button.click();
  }

  /**
   * Removes a term.
   *
   * @param list - The list.
   * @param index - The term's index.
   */
  async removeTerm(list: TmReportStudioList, index: number): Promise<void> {
    const buttons = await this.locatorForAll(`tm-studio-terms[data-list="${list}"] .tm-studio-terms__remove`)();
    const button = buttons[index];
    if (button === undefined) {
      throw new Error(`The ${list} list has no term ${index}.`);
    }
    await button.click();
  }

  /**
   * A switch of the definition by its label, such as "Show totals row".
   *
   * @param label - The switch's label.
   * @returns The switch, or `null` when the type has none.
   */
  async getSwitch(label: string): Promise<TmSwitchHarness | null> {
    for (const candidate of await this.locatorForAll(new HarnessPredicate(TmSwitchHarness, { ancestor: 'tm-studio-definition' }))()) {
      if ((await candidate.getLabelText()).trim() === label) {
        return candidate;
      }
    }
    return null;
  }

  /**
   * Activates a field in the picker, by Enter on its row, which opens the "Add to" menu.
   *
   * @param key - The field's key in the picker.
   * @returns The menu.
   */
  async openAddTo(key: string): Promise<TmMenuHarness> {
    const picker = await this.getPicker();
    if (picker === null) {
      throw new Error('The studio shows no fields.');
    }
    const node = await picker.getNode(key);
    await node.click();
    await node.press('Enter');
    return this.documentRootLocatorFactory().locatorFor(TmMenuHarness)();
  }

  /**
   * Adds a field through its "Add to" menu.
   *
   * @param key - The field's key in the picker.
   * @param target - The menu item's label, such as "Columns" or "Filter".
   */
  async addField(key: string, target: string): Promise<void> {
    await (await this.openAddTo(key)).clickItem(target);
  }

  /** Refreshes the preview. */
  async refresh(): Promise<void> {
    await (await this.#toolbarButton('Refresh')).click();
  }

  /**
   * Whether the preview's Export is available.
   *
   * @returns `true` when enabled.
   */
  async canExport(): Promise<boolean> {
    return !(await (await this.#toolbarButton('Export')).getProperty<boolean>('disabled'));
  }

  /**
   * The preview's empty text, before a first refresh or a root.
   *
   * @returns The text, or `null` while a preview shows.
   */
  async getPreviewEmpty(): Promise<string | null> {
    return ((await (await this.#previewEmpty())?.text()) ?? null)?.trim() ?? null;
  }

  /**
   * The Root select.
   *
   * @returns The select.
   */
  async #rootSelect(): Promise<TmSelectHarness> {
    const select = await this.#root();
    if (select === null) {
      throw new Error('The fields column is collapsed.');
    }
    return select;
  }

  /**
   * A parameter card's selector.
   *
   * @param name - The parameter's key.
   * @returns The selector.
   */
  #card(name: string): string {
    return `[data-parameter="${name.toLowerCase()}"]`;
  }

  /**
   * A select of a parameter card.
   *
   * @param name - The parameter's key.
   * @param field - The select's field.
   * @returns The select, or `null` when the card shows none.
   */
  async #cardSelect(name: string, field: 'type' | 'display'): Promise<TmSelectHarness | null> {
    const options = field === 'type' ? { ancestor: this.#card(name), selector: '[data-field="type"]' } : { ancestor: `${this.#card(name)} [data-field="display"]` };
    return this.locatorForOptional(new HarnessPredicate(TmSelectHarness, options))();
  }

  /**
   * A preview toolbar button by its text.
   *
   * @param name - The text.
   * @returns The button.
   */
  async #toolbarButton(name: string): Promise<TestElement> {
    for (const button of await this.#toolbar()) {
      if ((await button.text()).trim() === name || (await button.getAttribute('aria-label')) === name) {
        return button;
      }
    }
    throw new Error(`The preview has no "${name}" button.`);
  }
}
