// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ComponentHarness, HarnessPredicate, type TestElement } from '@angular/cdk/testing';
import { TmAlertHarness, TmButtonHarness, TmCheckboxHarness, TmRadioGroupHarness, TmSelectHarness } from '@tellma/core-ui-testing';

import { TmImportResultHarness } from './tm-import-result-harness';

// The search page's import dialog, through its steps: the file step's drop
// zone, problem, step-up note and template; the check step's rows, sheets,
// columns with their choices, Ignore every unmapped column, the mode, the
// row key, the background note with All or nothing, the warnings and
// Import with its reason; and the result step's view with Back, Choose
// another file, Import anyway and Done.

/** The import dialog's steps. */
export type TmImportDialogStep = 'file' | 'check' | 'result';

/** One line of the check step's columns table. */
export interface TmImportDialogColumn {
  /** The column's letter. */
  readonly column: string;
  /** The column's letter and header, as the line labels it. */
  readonly label: string;
  /** What it imports into, or why it imports nothing; for a column with a choice, the choice's text, empty while none is made. */
  readonly into: string;
  /** Whether the line offers a choice among the column's suggestions. */
  readonly choice: boolean;
}

/**
 * Harness for `tm-import-dialog`, the search page's import dialog, which
 * renders in a modal at the document's root.
 *
 * @example
 * ```ts
 * const dialog = await TestbedHarnessEnvironment.documentRootLoader(fixture).getHarness(TmImportDialogHarness);
 * await dialog.chooseFile(new File([bytes], 'customers.xlsx'));
 * expect(await dialog.getStep()).toBe('check');
 * await dialog.import();
 * expect(await (await dialog.getResult()).getCounts()).toBe('2 added, 0 updated');
 * ```
 */
export class TmImportDialogHarness extends ComponentHarness {
  /** The selector of the `tm-import-dialog` element. */
  static hostSelector = 'tm-import-dialog';

  /**
   * The step on screen.
   *
   * @returns The step.
   */
  async getStep(): Promise<TmImportDialogStep> {
    return (await (await this.host()).getAttribute('data-step')) as TmImportDialogStep;
  }

  /**
   * The step's lead: what the file step asks for, or how many rows the check step imports.
   *
   * @returns The lead's text, or `null` on the result step.
   */
  async getLead(): Promise<string | null> {
    const lead = await this.locatorForOptional('p[data-tm-import-lead]')();
    return lead === null ? null : (await lead.text()).trim();
  }

  /**
   * Drops a file on the file step's drop zone, as a user's drop does; the
   * dialog uploads and inspects it.
   *
   * @param file - The file.
   */
  async chooseFile(file: File): Promise<void> {
    const zone = await this.locatorFor('tm-dropzone')();
    // The drop zone reads the dropped files from the event's transfer; its items list is empty, as a plain file list is.
    await zone.dispatchEvent('drop', { dataTransfer: { items: [], files: [file] } } as unknown as Parameters<TestElement['dispatchEvent']>[1]);
  }

  /**
   * What went wrong with the last pick, upload or inspection, under the drop zone.
   *
   * @returns The text, or `null` when nothing did.
   */
  async getProblem(): Promise<string | null> {
    const alert = await this.locatorForOptional(new HarnessPredicate(TmAlertHarness, { selector: '[data-tm-import-problem]' }))();
    return alert === null ? null : alert.getText();
  }

  /**
   * Whether the file step says the user will confirm it is them.
   *
   * @returns Whether it does.
   */
  async isSensitive(): Promise<boolean> {
    return (await this.locatorForOptional('[data-tm-import-sensitive]')()) !== null;
  }

  /** Clicks the file step's Download the template. */
  async downloadTemplate(): Promise<void> {
    await (await this.locatorFor('[data-tm-import-template]')()).click();
  }

  /** Clicks the file step's Cancel, which closes the dialog. */
  async cancel(): Promise<void> {
    await (await this.locatorFor('[data-tm-import-cancel]')()).click();
  }

  /**
   * The check step's sheets, each with its part and rows, such as "Customers · Main sheet · 2 rows".
   *
   * @returns The lines, in order.
   */
  async getSheets(): Promise<string[]> {
    const items = await this.locatorForAll('[data-tm-import-sheets] li')();
    return Promise.all(items.map(async (item) => (await item.text()).replace(/\s+/gu, ' ').trim()));
  }

  /**
   * The check step's columns table.
   *
   * @returns Its lines, in order.
   */
  async getColumns(): Promise<TmImportDialogColumn[]> {
    const rows = await this.locatorForAll('[data-tm-import-columns] tbody tr')();
    return Promise.all(
      rows.map(async (row) => {
        const column = (await row.getAttribute('data-column')) ?? '';
        const choice = (await this.locatorForOptional(`[data-tm-import-columns] tr[data-column="${column}"] tm-select`)()) !== null;
        const cells = await this.locatorForAll(`[data-tm-import-columns] tr[data-column="${column}"] td`)();
        const [label = '', into = ''] = await Promise.all(cells.map(async (cell) => (await cell.text()).trim()));
        return { column, label, into, choice };
      }),
    );
  }

  /**
   * Chooses what an unmapped column holds, or Ignore; the dialog inspects the file again.
   *
   * @param column - The column's letter.
   * @param option - The option's text: a path, or "Ignore".
   */
  async chooseColumn(column: string, option: string): Promise<void> {
    const select = await this.locatorFor(new HarnessPredicate(TmSelectHarness, { selector: `[data-tm-import-columns] tr[data-column="${column}"] tm-select` }))();
    await select.selectOption(option);
  }

  /**
   * Whether Ignore every unmapped column shows: it does while a column maps to nothing.
   *
   * @returns Whether it does.
   */
  async hasIgnoreUnmapped(): Promise<boolean> {
    return (await this.#ignoreUnmapped()) !== null;
  }

  /** Checks or unchecks Ignore every unmapped column. */
  async toggleIgnoreUnmapped(): Promise<void> {
    const box = await this.#ignoreUnmapped();
    if (box === null) {
      throw new Error('The import dialog offers no Ignore every unmapped column.');
    }
    await box.toggle();
  }

  /**
   * The mode chosen, such as "Add new rows".
   *
   * @returns Its label.
   */
  async getMode(): Promise<string | null> {
    return (await this.#modes()).getCheckedLabel();
  }

  /**
   * The modes that may be chosen: the update modes are disabled while the file has no row key to match by.
   *
   * @returns Their labels, in order.
   */
  async getEnabledModes(): Promise<string[]> {
    const radios = await (await this.#modes()).getRadios();
    const enabled = await Promise.all(radios.map(async (radio) => ((await radio.isDisabled()) ? null : radio.getLabel())));
    return enabled.filter((label): label is string => label !== null);
  }

  /**
   * Chooses the mode.
   *
   * @param label - Its label, such as "Update existing rows".
   */
  async setMode(label: string): Promise<void> {
    await (await this.#modes()).check(label);
  }

  /**
   * The row key the update modes match rows by.
   *
   * @returns The key, or `null` while the row key does not show.
   */
  async getRowKey(): Promise<string | null> {
    const select = await this.#rowKey();
    return select === null ? null : select.getTriggerText();
  }

  /**
   * Chooses the row key.
   *
   * @param key - The key, such as "Code".
   */
  async setRowKey(key: string): Promise<void> {
    const select = await this.#rowKey();
    if (select === null) {
      throw new Error('The import dialog shows no row key.');
    }
    await select.selectOption(key);
  }

  /**
   * Whether the check step says the file imports in the background.
   *
   * @returns Whether it does.
   */
  async isBackground(): Promise<boolean> {
    return (await this.locatorForOptional('[data-tm-import-large=background], [data-tm-import-large=parts]')()) !== null;
  }

  /**
   * Whether the check step says a background import of the file is saved in parts.
   *
   * @returns Whether it does.
   */
  async isSavedInParts(): Promise<boolean> {
    return (await this.locatorForOptional('[data-tm-import-large=parts]')()) !== null;
  }

  /**
   * What the check step says of a file that must be split, since its import never runs in the background.
   *
   * @returns The explanation; `null` for a file that may import.
   */
  async getSplit(): Promise<string | null> {
    return (await (await this.locatorForOptional('[data-tm-import-large=split]')())?.text()) ?? null;
  }

  /**
   * Whether All or nothing shows: it does for a background import the server may run whole.
   *
   * @returns Whether it does.
   */
  async hasAtomic(): Promise<boolean> {
    return (await this.#atomic()) !== null;
  }

  /** Checks or unchecks All or nothing. */
  async toggleAtomic(): Promise<void> {
    const box = await this.#atomic();
    if (box === null) {
      throw new Error('The import dialog offers no All or nothing.');
    }
    await box.toggle();
  }

  /**
   * The check step's warnings.
   *
   * @returns Each warning's line, in order.
   */
  async getWarnings(): Promise<string[]> {
    const items = await this.locatorForAll('[data-tm-import-warnings] li')();
    return Promise.all(items.map(async (item) => (await item.text()).trim()));
  }

  /**
   * Why Import may not run yet.
   *
   * @returns The reason, or `null` while it may.
   */
  async getImportDisabledReason(): Promise<string | null> {
    return (await this.#button('[data-tm-import-run]')).getDisabledReason();
  }

  /** Clicks the check step's Import. */
  async import(): Promise<void> {
    await (await this.#button('[data-tm-import-run]')).click();
  }

  /**
   * The result step's view.
   *
   * @returns Its harness.
   */
  async getResult(): Promise<TmImportResultHarness> {
    return this.locatorFor(TmImportResultHarness)();
  }

  /**
   * Whether the result step offers Import anyway: every error is a warning the user may confirm.
   *
   * @returns Whether it does.
   */
  async hasImportAnyway(): Promise<boolean> {
    return (await this.locatorForOptional('[data-tm-import-anyway]')()) !== null;
  }

  /** Clicks the result step's Import anyway, which imports again with the warnings confirmed. */
  async importAnyway(): Promise<void> {
    await (await this.#button('[data-tm-import-anyway]')).click();
  }

  /** Clicks the result step's Back, which returns to the check with the same file and choices. */
  async back(): Promise<void> {
    await (await this.#button('[data-tm-import-back]')).click();
  }

  /** Clicks Choose another file, which starts over at the file step. */
  async chooseAnother(): Promise<void> {
    await (await this.#button('[data-tm-import-another]')).click();
  }

  /** Clicks the result step's Done, which closes the dialog. */
  async done(): Promise<void> {
    await (await this.#button('[data-tm-import-done]')).click();
  }

  /**
   * Ignore every unmapped column's checkbox.
   *
   * @returns Its harness, or `null` while it does not show.
   */
  #ignoreUnmapped(): Promise<TmCheckboxHarness | null> {
    return this.locatorForOptional(new HarnessPredicate(TmCheckboxHarness, { selector: '[data-tm-import-ignore-unmapped]' }))();
  }

  /**
   * All or nothing's checkbox.
   *
   * @returns Its harness, or `null` while it does not show.
   */
  #atomic(): Promise<TmCheckboxHarness | null> {
    return this.locatorForOptional(new HarnessPredicate(TmCheckboxHarness, { selector: '[data-tm-import-atomic]' }))();
  }

  /**
   * The mode's radio group.
   *
   * @returns Its harness.
   */
  #modes(): Promise<TmRadioGroupHarness> {
    return this.locatorFor(new HarnessPredicate(TmRadioGroupHarness, { selector: '[data-tm-import-mode]' }))();
  }

  /**
   * The row key's select.
   *
   * @returns Its harness, or `null` while it does not show.
   */
  #rowKey(): Promise<TmSelectHarness | null> {
    return this.locatorForOptional(new HarnessPredicate(TmSelectHarness, { selector: '[data-tm-import-row-key]' }))();
  }

  /**
   * A button of the step on screen.
   *
   * @param selector - The button's selector.
   * @returns Its harness.
   */
  #button(selector: string): Promise<TmButtonHarness> {
    return this.locatorFor(new HarnessPredicate(TmButtonHarness, { selector }))();
  }
}
