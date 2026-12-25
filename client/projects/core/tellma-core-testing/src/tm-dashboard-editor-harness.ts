// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type BaseHarnessFilters, ComponentHarness, HarnessPredicate, TestKey } from '@angular/cdk/testing';
import { TmCardHarness, TmMenuTriggerHarness, TmSegmentedHarness, TmSelectHarness } from '@tellma/core-ui-testing';

import type { TmDashboardTilePlacement } from './tm-dashboard-grid-harness';

// A dashboard editor as a test drives it: its canvas's name, its tiles in
// reading order with their places, problems and grips, the keys a grip
// takes, each tile's edit menu, and the empty canvas's first Add widget;
// the gallery's two lists with the Reports list's two groups; a widget's
// dialog with its parameters' sources; and the settings dialog's parameter
// list with the warning a bound parameter's removal shows.

/** What a tile on the editor's canvas can be found by. */
export interface TmDashboardEditorTileHarnessFilters extends BaseHarnessFilters {
  /** The tile's title, or a pattern it matches. */
  readonly title?: string | RegExp;
  /** The widget's key, such as `w41`. */
  readonly key?: string;
}

/** The keys a grip takes, as a user presses them. */
export type TmDashboardGripKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Delete';

/** The test keys of the grip's keys. */
const KEYS: Readonly<Record<TmDashboardGripKey, TestKey>> = {
  ArrowUp: TestKey.UP_ARROW,
  ArrowDown: TestKey.DOWN_ARROW,
  ArrowLeft: TestKey.LEFT_ARROW,
  ArrowRight: TestKey.RIGHT_ARROW,
  Delete: TestKey.DELETE,
};

/**
 * Harness for one tile on the dashboard editor's canvas: its card under its
 * grip, its edit menu and its resize handle.
 *
 * @example
 * ```ts
 * const tile = await editor.getTile({ title: 'Sales by center' });
 * await tile.pressKey('ArrowRight', { shift: true });
 * expect((await tile.getPlacement()).span).toBe(7);
 * ```
 */
export class TmDashboardEditorTileHarness extends ComponentHarness {
  /** The selector of a tile's cell on the canvas. */
  static hostSelector = '.tm-dashboard-editor__cell';

  /** The tile's card. */
  readonly #card = this.locatorFor(TmCardHarness);

  /** The grip. */
  readonly #grip = this.locatorFor('.tm-dashboard-editor__grip');

  /** The edit menu's button. */
  readonly #options = this.locatorFor(new HarnessPredicate(TmMenuTriggerHarness, { selector: '.tm-dashboard-editor__options' }));

  /** The problem a Save found, which the grip is described by. */
  readonly #problem = this.locatorForOptional('.tm-dashboard-editor__problem');

  /**
   * A predicate that finds a tile by its title or key.
   *
   * @param options - The filters.
   * @returns The predicate.
   */
  static with(options: TmDashboardEditorTileHarnessFilters = {}): HarnessPredicate<TmDashboardEditorTileHarness> {
    return new HarnessPredicate(TmDashboardEditorTileHarness, options)
      .addOption('title', options.title, (harness, title) => HarnessPredicate.stringMatches(harness.getTitle(), title))
      .addOption('key', options.key, async (harness, key) => (await harness.getKey()) === key);
  }

  /**
   * The widget's key.
   *
   * @returns The key.
   */
  async getKey(): Promise<string> {
    return (await (await this.host()).getAttribute('data-tile')) ?? '';
  }

  /**
   * The tile's title.
   *
   * @returns The heading's text.
   */
  async getTitle(): Promise<string> {
    return (await (await this.#card()).getHeading()) ?? '';
  }

  /**
   * The tile's place on the canvas, which always lays out wide.
   *
   * @returns The place; its narrow row is the wide one.
   */
  async getPlacement(): Promise<TmDashboardTilePlacement> {
    const host = await this.host();
    const read = async (name: string): Promise<number> => Number(await host.getCssValue(name));
    const row = await read('--tm-row');
    return { col: await read('--tm-col'), span: await read('--tm-span'), row, rows: await read('--tm-rows'), rowNarrow: row };
  }

  /**
   * The grip's accessible name.
   *
   * @returns The name, such as "Move or resize Sales by center".
   */
  async getGripLabel(): Promise<string | null> {
    return (await this.#grip()).getAttribute('aria-label');
  }

  /**
   * Whether a Save marked the tile invalid.
   *
   * @returns Whether it did.
   */
  async isInvalid(): Promise<boolean> {
    return (await this.host()).hasClass('tm-dashboard-editor__cell--invalid');
  }

  /**
   * The problem a Save found on the tile, which its grip is described by.
   *
   * @returns The message; `null` when it has none.
   */
  async getProblem(): Promise<string | null> {
    const problem = await this.#problem();
    return problem === null ? null : (await problem.text()).trim();
  }

  /** Focuses the grip. */
  async focusGrip(): Promise<void> {
    await (await this.#grip()).focus();
  }

  /**
   * Whether the grip has focus.
   *
   * @returns Whether it does.
   */
  async isGripFocused(): Promise<boolean> {
    return (await this.#grip()).isFocused();
  }

  /**
   * Presses a key on the grip: the arrows move the tile, with Shift they
   * resize it, and Delete removes it.
   *
   * @param key - The key.
   * @param modifiers - Whether Shift is held.
   * @param modifiers.shift - Whether Shift is held.
   */
  async pressKey(key: TmDashboardGripKey, modifiers: { readonly shift?: boolean } = {}): Promise<void> {
    await (await this.#grip()).sendKeys({ shift: modifiers.shift === true }, KEYS[key]);
  }

  /**
   * Chooses an entry of the tile's edit menu, through its submenu when given.
   *
   * @param path - The entry's label, or a submenu's label and then the entry's, such as `['Size ▸', 'Half (6)']`.
   */
  async chooseMenu(...path: readonly string[]): Promise<void> {
    const trigger = await this.#options();
    await trigger.open();
    let menu = await trigger.getMenu();
    for (const label of path.slice(0, -1)) {
      menu = await menu.openSubmenu(label);
    }
    await menu.clickItem(path[path.length - 1]!);
  }

  /**
   * The labels of the tile's edit menu, or of one of its submenus; the menu closes again.
   *
   * @param submenu - The submenu's label; the menu's own entries when absent.
   * @returns The labels, in order.
   */
  async getMenuLabels(submenu?: string): Promise<string[]> {
    const trigger = await this.#options();
    await trigger.open();
    const menu = await trigger.getMenu();
    const labels = await (submenu === undefined ? menu : await menu.openSubmenu(submenu)).getItemLabels();
    await (await this.host()).dispatchEvent('keydown', { key: 'Escape' });
    await trigger.close();
    return labels;
  }
}

/**
 * Harness for the dashboard editor, `tm-dashboard-editor`, which a stored
 * dashboard's page shows in edit and create mode.
 *
 * @example
 * ```ts
 * const editor = await loader.getHarness(TmDashboardEditorHarness);
 * expect(await editor.getTitles()).toEqual(['Sales by center', 'Credit exposure']);
 * ```
 */
export class TmDashboardEditorHarness extends ComponentHarness {
  /** The selector of the `tm-dashboard-editor` element. */
  static hostSelector = 'tm-dashboard-editor';

  /** The canvas. */
  readonly #canvas = this.locatorForOptional('.tm-dashboard-editor__canvas');

  /** The empty canvas's Add widget. */
  readonly #first = this.locatorForOptional('.tm-dashboard-editor__first');

  /**
   * The canvas's accessible name.
   *
   * @returns The name; `null` on an empty canvas.
   */
  async getLabel(): Promise<string | null> {
    const canvas = await this.#canvas();
    return canvas === null ? null : canvas.getAttribute('aria-label');
  }

  /**
   * Whether the canvas is empty, inviting the first widget.
   *
   * @returns Whether it is.
   */
  async isEmpty(): Promise<boolean> {
    return (await this.#first()) !== null;
  }

  /** Clicks the empty canvas's Add widget, which opens the gallery. */
  async addFirstWidget(): Promise<void> {
    const button = await this.#first();
    if (button === null) {
      throw new Error('The dashboard editor is not empty.');
    }
    await button.click();
  }

  /**
   * The canvas's tiles, in reading order.
   *
   * @param filters - What the tiles must match.
   * @returns The tiles.
   */
  getTiles(filters: TmDashboardEditorTileHarnessFilters = {}): Promise<TmDashboardEditorTileHarness[]> {
    return this.locatorForAll(TmDashboardEditorTileHarness.with(filters))();
  }

  /**
   * One tile.
   *
   * @param filters - What the tile must match.
   * @returns The first tile that matches.
   */
  getTile(filters: TmDashboardEditorTileHarnessFilters): Promise<TmDashboardEditorTileHarness> {
    return this.locatorFor(TmDashboardEditorTileHarness.with(filters))();
  }

  /**
   * The tiles' titles, in reading order.
   *
   * @returns The titles.
   */
  async getTitles(): Promise<string[]> {
    return Promise.all((await this.getTiles()).map((tile) => tile.getTitle()));
  }
}

/**
 * Harness for the dashboard editor's gallery, `tm-dashboard-gallery`, in
 * its modal: a switch between Reports, with its Built-in and Saved reports
 * groups, and Other.
 *
 * @example
 * ```ts
 * const gallery = await documentLoader.getHarness(TmDashboardGalleryHarness);
 * expect(await gallery.getEntries('built-in')).toEqual(['Credit exposure']);
 * await gallery.choose('Credit exposure');
 * ```
 */
export class TmDashboardGalleryHarness extends ComponentHarness {
  /** The selector of the `tm-dashboard-gallery` element. */
  static hostSelector = 'tm-dashboard-gallery';

  /** The lists' switch. */
  readonly #kinds = this.locatorFor(TmSegmentedHarness);

  /** The saved reports' search. */
  readonly #search = this.locatorForOptional('.tm-dashboard-gallery__search');

  /**
   * The list shown.
   *
   * @returns The switch's checked label, such as "Reports".
   */
  async getKind(): Promise<string | null> {
    return (await this.#kinds()).getCheckedLabel();
  }

  /**
   * Shows a list.
   *
   * @param label - The list's label: "Reports" or "Other".
   */
  async showKind(label: string): Promise<void> {
    await (await this.#kinds()).check(label);
  }

  /**
   * The headings of the groups shown, in order.
   *
   * @returns The headings.
   */
  async getGroupHeadings(): Promise<string[]> {
    const headings = await this.locatorForAll('.tm-dashboard-gallery__heading')();
    return Promise.all(headings.map(async (heading) => (await heading.text()).trim()));
  }

  /**
   * The titles of a group's entries, or of the Other list's.
   *
   * @param group - `built-in`, `saved` or `other`.
   * @returns The titles, in order.
   */
  async getEntries(group: 'built-in' | 'saved' | 'other'): Promise<string[]> {
    const titles = await this.locatorForAll(`[data-group="${group}"] .tm-dashboard-gallery__title`)();
    return Promise.all(titles.map(async (title) => (await title.text()).trim()));
  }

  /**
   * Searches the saved reports.
   *
   * @param text - The search text.
   */
  async search(text: string): Promise<void> {
    const search = await this.#search();
    if (search === null) {
      throw new Error('The gallery shows no search.');
    }
    await search.clear();
    await search.sendKeys(text, TestKey.ENTER);
  }

  /**
   * Adds an entry's widget.
   *
   * @param title - The entry's title.
   */
  async choose(title: string): Promise<void> {
    for (const entry of await this.locatorForAll('.tm-dashboard-gallery__entry')()) {
      if ((await (await entry.text()).trim()).startsWith(title)) {
        await entry.click();
        return;
      }
    }
    throw new Error(`The gallery shows no "${title}".`);
  }
}

/**
 * Harness for a widget's dialog in the dashboard editor, `tm-widget-dialog`:
 * its title and refresh controls and, for a report widget, where each of
 * the report's parameters takes its value from.
 *
 * @example
 * ```ts
 * const dialog = await documentLoader.getHarness(TmWidgetDialogHarness);
 * await dialog.setSource('Customer', 'Report default');
 * expect(await dialog.getRefusal('Customer')).toContain('required');
 * ```
 */
export class TmWidgetDialogHarness extends ComponentHarness {
  /** The selector of the `tm-widget-dialog` element. */
  static hostSelector = 'tm-widget-dialog';

  /** Done. */
  readonly #done = this.locatorFor('[tmModalFooter] button:last-child');
  /** Cancel. */
  readonly #cancel = this.locatorFor('[tmModalFooter] button:first-child');

  /**
   * The report's parameters, by their rows' keys.
   *
   * @returns The keys, in order.
   */
  async getParameters(): Promise<string[]> {
    const rows = await this.locatorForAll('.tm-widget-dialog__binding')();
    return Promise.all(rows.map(async (row) => (await row.getAttribute('data-parameter')) ?? ''));
  }

  /**
   * Where a parameter takes its value from.
   *
   * @param key - The parameter's key.
   * @returns The source select's text.
   */
  async getSource(key: string): Promise<string> {
    return (await this.#source(key)).getTriggerText();
  }

  /**
   * The options of a parameter's source select.
   *
   * @param key - The parameter's key.
   * @returns The options' texts.
   */
  async getSourceOptions(key: string): Promise<string[]> {
    const select = await this.#source(key);
    await select.open();
    const options = await Promise.all((await select.getOptions()).map((option) => option.getText()));
    await select.close();
    return options;
  }

  /**
   * Chooses where a parameter takes its value from.
   *
   * @param key - The parameter's key.
   * @param option - The option's text, such as "Report default".
   */
  async setSource(key: string, option: string): Promise<void> {
    await (await this.#source(key)).selectOption(option);
  }

  /**
   * The message a parameter's row shows: a Save's error on it, else why the Save would refuse its source.
   *
   * @param key - The parameter's key.
   * @returns The message; `null` when none shows.
   */
  async getRefusal(key: string): Promise<string | null> {
    const error = await this.locatorForOptional(`[data-parameter="${key}"] .tm-form-field__error`)();
    const text = error === null ? '' : (await error.text()).trim();
    return text === '' ? null : text;
  }

  /**
   * The Save's errors on the widget's settings that name no parameter row, shown at the top.
   *
   * @returns Their messages, in order.
   */
  async getErrors(): Promise<string[]> {
    const errors = await this.locatorForAll('.tm-widget-dialog__error')();
    return Promise.all(errors.map(async (error) => (await error.text()).trim()));
  }

  /** Closes the dialog with Done, which keeps its edits. */
  async done(): Promise<void> {
    await (await this.#done()).click();
  }

  /** Closes the dialog with Cancel, which puts back what its edits changed. */
  async cancel(): Promise<void> {
    await (await this.#cancel()).click();
  }

  /**
   * A parameter's source select.
   *
   * @param key - The parameter's key.
   * @returns The select.
   */
  #source(key: string): Promise<TmSelectHarness> {
    return this.locatorFor(new HarnessPredicate(TmSelectHarness, { ancestor: `[data-parameter="${key}"]` }))();
  }
}

/**
 * Harness for the dashboard's settings dialog in the editor,
 * `tm-dashboard-settings`: its parameter list, and the warning that
 * removing a parameter some tiles bind shows first.
 *
 * @example
 * ```ts
 * const settings = await documentLoader.getHarness(TmDashboardSettingsHarness);
 * await settings.removeParameter('Customer');
 * expect(await settings.getBoundWarning()).toContain('Sales by center');
 * ```
 */
export class TmDashboardSettingsHarness extends ComponentHarness {
  /** The selector of the `tm-dashboard-settings` element. */
  static hostSelector = 'tm-dashboard-settings';

  /** Done. */
  readonly #done = this.locatorFor('[tmModalFooter] button:last-child');
  /** Cancel. */
  readonly #cancel = this.locatorFor('[tmModalFooter] button:first-child');

  /**
   * The parameters' keys, in the bar's order.
   *
   * @returns The keys.
   */
  async getParameters(): Promise<string[]> {
    const items = await this.locatorForAll('.tm-dashboard-settings__item')();
    return Promise.all(items.map(async (item) => (await item.getAttribute('data-parameter')) ?? ''));
  }

  /** Adds a parameter at the end. */
  async addParameter(): Promise<void> {
    await (await this.locatorFor('.tm-dashboard-settings__add')()).click();
  }

  /**
   * Asks to remove a parameter; one that tiles bind shows its warning first.
   *
   * @param key - The parameter's key.
   */
  async removeParameter(key: string): Promise<void> {
    await (await this.locatorFor(`[data-parameter="${key}"] .tm-dashboard-settings__remove`)()).click();
  }

  /**
   * The warning a bound parameter's removal shows, which names its tiles,
   * or why the removal is refused.
   *
   * @returns The warning; `null` when none shows.
   */
  async getBoundWarning(): Promise<string | null> {
    const warning = await this.locatorForOptional('.tm-dashboard-settings__confirm p')();
    return warning === null ? null : (await warning.text()).trim();
  }

  /** Confirms the removal the warning asks about. */
  async removeAnyway(): Promise<void> {
    await (await this.locatorFor('.tm-dashboard-settings__remove-anyway')()).click();
  }

  /**
   * Whether the warning offers the removal, which it refuses when a tile would be left without a required value.
   *
   * @returns Whether "Remove anyway" shows.
   */
  async canRemoveAnyway(): Promise<boolean> {
    return (await this.locatorForOptional('.tm-dashboard-settings__remove-anyway')()) !== null;
  }

  /**
   * Sets a parameter's key, as typing it does.
   *
   * @param key - The parameter's key now.
   * @param next - Its new key.
   */
  async setKey(key: string, next: string): Promise<void> {
    const input = await this.locatorFor(`[data-parameter="${key}"] input.tm-dashboard-settings__key`)();
    await input.setInputValue(next);
    await input.dispatchEvent('input');
  }

  /**
   * A parameter's type, as its select shows it.
   *
   * @param key - The parameter's key.
   * @returns The type's label.
   */
  async getType(key: string): Promise<string> {
    return (await this.locatorFor(new HarnessPredicate(TmSelectHarness, { ancestor: `[data-parameter="${key}"] [data-member="type"]` }))()).getTriggerText();
  }

  /** Closes the dialog with Done, which keeps its edits. */
  async done(): Promise<void> {
    await (await this.#done()).click();
  }

  /** Closes the dialog with Cancel, which puts back what its edits changed. */
  async cancel(): Promise<void> {
    await (await this.#cancel()).click();
  }
}
