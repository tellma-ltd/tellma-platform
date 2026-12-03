// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ComponentHarness, HarnessPredicate } from '@angular/cdk/testing';
import { TmCheckboxHarness, TmReorderListHarness, TmSegmentedHarness } from '@tellma/core-ui-testing';

import { TmExpressionEditorHarness } from './tm-expression-editor-harness';
import { TmPathPickerHarness } from './tm-path-picker-harness';

// The search page's column editor, in its popover or its drawer: the count
// of the shown columns, the Available pane (the root's path tree, whose
// checkboxes add and remove columns, then Add expression and its inline
// form) and the Shown pane (the shown columns as a reorder list, each with a
// checkbox that removes it and, on a user's expression column, an edit
// button), the tabs between the panes below sm, the notice of a refused
// column, and the footer's Reset to default and Done. Every change applies
// at once; Done only closes.

/**
 * Harness for the search page's column editor.
 *
 * @example
 * ```ts
 * const editor = await page.openColumns();
 * await editor.toggleField('CreditLimit');
 * expect(await editor.getShownLabels()).toEqual(['Code', 'Name', 'Credit limit']);
 * await editor.done();
 * ```
 */
export class TmColumnEditorHarness extends ComponentHarness {
  /** The selector of the editor's body. */
  static hostSelector = 'tm-search-columns-form';

  /** The header's count of the shown columns. */
  readonly #count = this.locatorFor('[data-tm-columns-count]');

  /**
   * The header's count, such as "3 shown".
   *
   * @returns The text.
   */
  async getCount(): Promise<string> {
    return (await (await this.#count()).text()).trim();
  }

  /**
   * The tabs between the panes, which the editor shows below `sm`.
   *
   * @returns Their harness, or `null` while both panes show.
   */
  getPanes(): Promise<TmSegmentedHarness | null> {
    return this.locatorForOptional(TmSegmentedHarness)();
  }

  /**
   * The root's path tree, in the Available pane.
   *
   * @returns Its harness, or `null` while the drawer shows the Shown pane.
   */
  getPicker(): Promise<TmPathPickerHarness | null> {
    return this.locatorForOptional(TmPathPickerHarness)();
  }

  /**
   * The shown columns as a reorder list, in the Shown pane.
   *
   * @returns Its harness, or `null` while the drawer shows the Available pane.
   */
  getShown(): Promise<TmReorderListHarness | null> {
    return this.locatorForOptional(TmReorderListHarness)();
  }

  /**
   * The shown columns' labels, in order: each slash label, and a user's
   * expression column as its glyph and text.
   *
   * @returns The labels.
   */
  async getShownLabels(): Promise<string[]> {
    const checks = await this.locatorForAll(new HarnessPredicate(TmCheckboxHarness, { ancestor: '[data-tm-columns-shown]' }))();
    return Promise.all(checks.map((check) => check.getLabelText()));
  }

  /**
   * Checks or unchecks a field in the tree: a check adds its column at the
   * end, an uncheck removes it.
   *
   * @param key - The field's column key, such as `Parent` or `Parent.Code`.
   */
  async toggleField(key: string): Promise<void> {
    const picker = await this.getPicker();
    if (picker === null) {
      throw new Error('The Available pane does not show.');
    }
    return (await picker.getNode(key)).click();
  }

  /**
   * Unchecks a shown column's checkbox, which removes it.
   *
   * @param index - The column's position in the Shown pane.
   */
  async removeAt(index: number): Promise<void> {
    return (await this.#checkAt(index)).toggle();
  }

  /**
   * Whether a shown column's checkbox can be unchecked: every one but the last column's.
   *
   * @param index - The column's position in the Shown pane.
   * @returns Whether it can.
   */
  async isRemovable(index: number): Promise<boolean> {
    return !(await (await this.#checkAt(index)).isDisabled());
  }

  /**
   * The notice of a refused column, such as the 51st.
   *
   * @returns Its text, or `null` while none shows.
   */
  async getNotice(): Promise<string | null> {
    const notice = await this.locatorForOptional('[data-tm-columns-notice]')();
    return notice === null ? null : (await notice.text()).trim();
  }

  /**
   * Opens the expression form for a new column.
   *
   * @returns The form's expression editor.
   */
  async addExpression(): Promise<TmExpressionEditorHarness> {
    await (await this.locatorFor('[data-tm-columns-add-expression]')()).click();
    return this.locatorFor(TmExpressionEditorHarness)();
  }

  /**
   * Whether Add expression shows: on the search page, while the form is closed.
   *
   * @returns Whether it does.
   */
  async canAddExpression(): Promise<boolean> {
    return (await this.locatorForOptional('[data-tm-columns-add-expression]')()) !== null;
  }

  /**
   * Opens the expression form on a user's expression column, with its text.
   *
   * @param index - The position of the column's edit button among the Shown pane's edit buttons.
   * @returns The form's expression editor.
   */
  async editExpression(index = 0): Promise<TmExpressionEditorHarness> {
    const buttons = await this.locatorForAll('[data-tm-columns-edit]')();
    const button = buttons[index];
    if (button === undefined) {
      throw new Error(`No expression column's edit button at ${index}.`);
    }
    await button.click();
    return this.locatorFor(TmExpressionEditorHarness)();
  }

  /**
   * The expression form's editor, while the form is open.
   *
   * @returns Its harness, or `null` while Add expression shows.
   */
  getExpressionEditor(): Promise<TmExpressionEditorHarness | null> {
    return this.locatorForOptional(TmExpressionEditorHarness)();
  }

  /**
   * Why the form's text cannot be a column before any check, such as a comma between two values.
   *
   * @returns The reason, or `null` for none.
   */
  async getRefusal(): Promise<string | null> {
    const refusal = await this.locatorForOptional('[data-tm-columns-refusal]')();
    return refusal === null ? null : (await refusal.text()).trim();
  }

  /**
   * Whether the form's Add (or Save) is enabled: the check of its text found no problem.
   *
   * @returns Whether it is.
   */
  async canCommit(): Promise<boolean> {
    return (await (await this.locatorFor('[data-tm-columns-commit]')()).getProperty<boolean>('disabled')) !== true;
  }

  /** Clicks the form's Add (or Save), which shows the column and closes the form. */
  async commit(): Promise<void> {
    return (await this.locatorFor('[data-tm-columns-commit]')()).click();
  }

  /** Clicks the form's Cancel, which closes it. */
  async cancelExpression(): Promise<void> {
    return (await this.locatorFor('[data-tm-columns-cancel]')()).click();
  }

  /** Clicks Reset to default, which shows the code default's columns. */
  async reset(): Promise<void> {
    return (await this.locatorFor('[data-tm-columns-reset]')()).click();
  }

  /** Clicks Done, which closes the editor. */
  async done(): Promise<void> {
    return (await this.locatorFor('[data-tm-columns-done]')()).click();
  }

  /**
   * A shown column's checkbox.
   *
   * @param index - The column's position in the Shown pane.
   * @returns Its harness.
   */
  async #checkAt(index: number): Promise<TmCheckboxHarness> {
    const checks = await this.locatorForAll(new HarnessPredicate(TmCheckboxHarness, { ancestor: '[data-tm-columns-shown]' }))();
    const check = checks[index];
    if (check === undefined) {
      throw new Error(`No shown column at ${index}.`);
    }
    return check;
  }
}
