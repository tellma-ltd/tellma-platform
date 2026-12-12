// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type BaseHarnessFilters, ComponentHarness, HarnessPredicate, type TestElement } from '@angular/cdk/testing';
import { TmAlertHarness, TmEntityPickerHarness, TmGridHarness, TmSearchFieldHarness, TmSegmentedHarness, TmTabGroupHarness } from '@tellma/core-ui-testing';

import { TmEntityFieldHarness } from './tm-entity-field-harness';

// The harnesses of @tellma/core/admin's access views: `tm-user-access`,
// what a user can do and why, as rows grouped by resource whose reasons
// expand under each; and the access page, `tm-access-page`, whose By
// permission tab lists a pair's holders in a tm-grid under an Everyone
// banner, and whose By user tab picks a user above a `tm-user-access`.

/** The filter of an Access tab's rows, by its segment's English label. */
export type TmUserAccessFilter = 'All' | 'Allowed' | 'Not allowed';

/** Filters for an Access tab's rows. */
export interface TmUserAccessRowHarnessFilters extends BaseHarnessFilters {
  /** The row's raw names, `resource · action`. */
  readonly raw?: string;
}

/** A holder in the access page's grid, as it reads. */
export interface TmAccessHolder {
  /** The user's name. */
  readonly name: string;
  /** The name's link, to the By user tab. */
  readonly href: string | null;
  /** The access, with its end. */
  readonly access: string;
  /** The roles behind it. */
  readonly roles: readonly string[];
  /** The filters behind it. */
  readonly filters: readonly string[];
}

/** The access page's Everyone banner, as it reads. */
export interface TmAccessEveryone {
  /** Its heading. */
  readonly heading: string;
  /** What grants the pair to every user: a public role's name or a criterion's reason, with its marks and filter. */
  readonly reasons: readonly string[];
}

/**
 * The texts of the elements a locator found, their spacing folded.
 *
 * @param found - The elements, as the locator finds them.
 * @returns The texts, in document order.
 */
async function textsOf(found: Promise<readonly TestElement[]>): Promise<string[]> {
  return Promise.all((await found).map(async (element) => (await element.text()).replace(/\s+/gu, ' ').trim()));
}

/** Harness for a reason under an expanded row of an Access tab. */
export class TmUserAccessReasonHarness extends ComponentHarness {
  /** The selector for a reason. */
  static hostSelector = '[data-tm-reason]';

  /** What grants it: `role`, `bespoke`, `system` or `problem`. */
  async getKind(): Promise<string> {
    return (await (await this.host()).getAttribute('data-tm-reason')) ?? '';
  }

  /** Its text: its parts (the link or name, the marks, the filter), which the layout spaces apart, joined by single spaces. */
  async getText(): Promise<string> {
    return (await textsOf(this.locatorForAll(':scope > *')())).join(' ');
  }

  /** Its link, a role's page; `null` without one. */
  async getHref(): Promise<string | null> {
    const link = await this.locatorForOptional('a')();
    return link === null ? null : await link.getAttribute('href');
  }

  /** Its filters, in mono. */
  async getFilters(): Promise<string[]> {
    return textsOf(this.locatorForAll('code')());
  }
}

/** Harness for a row of an Access tab: a pair, its outcome, and its reasons once expanded. */
export class TmUserAccessRowHarness extends ComponentHarness {
  /** The selector for a row. */
  static hostSelector = '.tm-user-access__row';

  /**
   * A predicate for a row by its raw names.
   *
   * @param options - The filters.
   * @returns The predicate.
   */
  static with(options: TmUserAccessRowHarnessFilters = {}): HarnessPredicate<TmUserAccessRowHarness> {
    return new HarnessPredicate(TmUserAccessRowHarness, options).addOption('raw', options.raw, async (harness, raw) => (await harness.getRaw()) === raw);
  }

  readonly #toggle = this.locatorFor('.tm-user-access__toggle');

  /** The pair's label, as `TmPermissions.label` names it. */
  async getLabel(): Promise<string> {
    return (await (await this.locatorFor('.tm-user-access__label')()).text()).trim();
  }

  /** The pair's raw names, `resource · action`. */
  async getRaw(): Promise<string> {
    return (await (await this.locatorFor('.tm-user-access__raw')()).text()).trim();
  }

  /** The outcome's words. */
  async getOutcome(): Promise<string> {
    return (await (await this.locatorFor('.tm-user-access__outcome')()).text()).trim();
  }

  /** Whether its reasons show. */
  async isExpanded(): Promise<boolean> {
    return (await (await this.#toggle()).getAttribute('aria-expanded')) === 'true';
  }

  /** Expands or collapses the reasons. */
  async toggle(): Promise<void> {
    await (await this.#toggle()).click();
  }

  /** The reasons, the "Who else has this" link excluded; empty while collapsed. */
  async getReasons(): Promise<TmUserAccessReasonHarness[]> {
    return this.locatorForAll(TmUserAccessReasonHarness)();
  }

  /** The "Who else has this" link's address, or `null` while collapsed. */
  async getWhoElse(): Promise<string | null> {
    const link = await this.locatorForOptional('.tm-user-access__who')();
    return link === null ? null : await link.getAttribute('href');
  }
}

/**
 * Harness for a `tm-user-access`: its search, its filter, Refresh, and its
 * rows by resource, each expanding to its reasons.
 */
export class TmUserAccessHarness extends ComponentHarness {
  /** The selector for a `tm-user-access`. */
  static hostSelector = 'tm-user-access';

  /** Whether the rows are still being checked with none shown yet. */
  async isLoading(): Promise<boolean> {
    return (await this.locatorForOptional('tm-skeleton')()) !== null;
  }

  /** The resources' headings, in order. */
  async getGroups(): Promise<string[]> {
    return textsOf(this.locatorForAll('.tm-user-access__heading')());
  }

  /**
   * The rows shown, in order.
   *
   * @param filters - Narrows the rows, by raw names.
   * @returns The rows.
   */
  async getRows(filters: TmUserAccessRowHarnessFilters = {}): Promise<TmUserAccessRowHarness[]> {
    return this.locatorForAll(TmUserAccessRowHarness.with(filters))();
  }

  /**
   * A row by its raw names.
   *
   * @param raw - The raw names, `resource · action`.
   * @returns The row.
   */
  async getRow(raw: string): Promise<TmUserAccessRowHarness> {
    return this.locatorFor(TmUserAccessRowHarness.with({ raw }))();
  }

  /**
   * Searches the rows by label or raw names.
   *
   * @param text - The search's text.
   */
  async search(text: string): Promise<void> {
    await (await this.locatorFor(TmSearchFieldHarness)()).setValue(text);
  }

  /**
   * Filters the rows.
   *
   * @param filter - The filter's segment, by its English label.
   */
  async filter(filter: TmUserAccessFilter): Promise<void> {
    await (await this.locatorFor(TmSegmentedHarness)()).check(filter);
  }

  /** Checks every row again. */
  async refresh(): Promise<void> {
    await (await this.locatorFor('.tm-user-access__toolbar > button')()).click();
  }

  /** The error's text, or `null` when the checks have not failed. */
  async getError(): Promise<string | null> {
    const alert = await this.locatorForOptional(TmAlertHarness)();
    return alert === null ? null : (await (await alert.host()).text()).trim();
  }

  /** Tries the failed checks again, from the error's alert. */
  async retry(): Promise<void> {
    await (await this.locatorFor('tm-alert button')()).click();
  }

  /** The line shown when no row matches, or `null`. */
  async getNoMatch(): Promise<string | null> {
    const line = await this.locatorForOptional('.tm-user-access__line')();
    return line === null ? null : (await line.text()).trim();
  }
}

/**
 * Harness for the access page, `tm-access-page`: its tabs; By permission's
 * picker, Everyone banner, holders' grid, counts and Not in effect
 * disclosure; and By user's picker over a `tm-user-access`.
 */
export class TmAccessPageHarness extends ComponentHarness {
  /** The selector for the access page. */
  static hostSelector = 'tm-access-page';

  /** The page's title. */
  async getTitle(): Promise<string> {
    return (await (await this.locatorFor('h1')()).text()).trim();
  }

  /** The tabs. */
  async getTabs(): Promise<TmTabGroupHarness> {
    return this.locatorFor(TmTabGroupHarness)();
  }

  /**
   * Shows a tab.
   *
   * @param label - The tab's label: By permission or By user.
   */
  async selectTab(label: string): Promise<void> {
    await (await this.getTabs()).selectTab(label);
  }

  /** By permission's picker. */
  async getPermissionPicker(): Promise<TmEntityPickerHarness> {
    return this.locatorFor(TmEntityPickerHarness)();
  }

  /**
   * Searches the permissions, as typing in the picker does.
   *
   * @param query - The search's text: a label's words or raw names.
   * @returns The options' labels.
   */
  async searchPermissions(query: string): Promise<string[]> {
    const picker = await this.getPermissionPicker();
    await picker.typeQuery(query);
    return picker.getOptionLabels();
  }

  /**
   * Picks a permission by searching and choosing an option.
   *
   * @param query - The search's text.
   * @param label - The option's label; the query when omitted.
   */
  async pickPermission(query: string, label = query): Promise<void> {
    const picker = await this.getPermissionPicker();
    await picker.typeQuery(query);
    await picker.selectOptionByLabel(label);
  }

  /** The Everyone banner, or `null` when it does not show. */
  async getEveryone(): Promise<TmAccessEveryone | null> {
    const banner = await this.locatorForOptional('.tm-access-page-body__everyone')();
    if (banner === null) {
      return null;
    }
    const alert = await this.locatorFor(new HarnessPredicate(TmAlertHarness, { selector: '.tm-access-page-body__everyone' }))();
    return { heading: (await alert.getHeading()) ?? '', reasons: await this.#partsOf('.tm-access-page-body__everyone li') };
  }

  /** The holders' grid, or `null` before a pick or while its read is not answered. */
  async getGrid(): Promise<TmGridHarness | null> {
    return this.locatorForOptional(TmGridHarness)();
  }

  /** The holders, in row order. */
  async getHolders(): Promise<TmAccessHolder[]> {
    const grid = await this.getGrid();
    if (grid === null) {
      return [];
    }
    const count = (await grid.getRowCount()) - 1;
    return Promise.all(
      Array.from({ length: count }, async (_, row) => {
        const cell = (col: number): string => `[role="gridcell"][data-row="${row}"][data-col="${col}"]`;
        const link = await this.locatorForOptional(`${cell(0)} a`)();
        return {
          name: link === null ? (await grid.getCellText(row, 0)).trim() : (await link.text()).trim(),
          href: link === null ? null : await link.getAttribute('href'),
          access: (await grid.getCellText(row, 1)).trim(),
          roles: await textsOf(this.locatorForAll(`${cell(2)} .tm-access-page-body__links > *`)()),
          filters: await textsOf(this.locatorForAll(`${cell(3)} code`)()),
        };
      }),
    );
  }

  /** The grid's empty text, or `null` while it lists holders. */
  async getEmptyText(): Promise<string | null> {
    return (await this.getGrid())?.getEmptyText() ?? null;
  }

  /** The line under the grid: a capped answer's or the hidden holders' count; `null` for neither. */
  async getCounts(): Promise<string | null> {
    const line = await this.locatorForOptional('.tm-access-page-body__counts')();
    return line === null ? null : (await line.text()).trim();
  }

  /** The Not in effect disclosure's summary, or `null` when nothing drifted. */
  async getProblemsSummary(): Promise<string | null> {
    const summary = await this.locatorForOptional('.tm-access-page-body__drift > summary')();
    return summary === null ? null : (await summary.text()).trim();
  }

  /** The Not in effect disclosure's items, opening it first. */
  async getProblems(): Promise<string[]> {
    const details = await this.locatorForOptional('.tm-access-page-body__drift')();
    if (details === null) {
      return [];
    }
    if ((await details.getProperty<boolean>('open')) !== true) {
      await (await this.locatorFor('.tm-access-page-body__drift > summary')()).click();
    }
    return this.#partsOf('.tm-access-page-body__drift li');
  }

  /** The read's error, or `null` when it has not failed. */
  async getError(): Promise<string | null> {
    const alert = await this.locatorForOptional(new HarnessPredicate(TmAlertHarness, { selector: '[kind="error"]' }))();
    return alert === null ? null : (await (await alert.host()).text()).trim();
  }

  /** Reads the pair's holders again, from the error's alert. */
  async retry(): Promise<void> {
    await (await this.locatorFor('tm-alert[kind="error"] button')()).click();
  }

  /** The tab's line: before a pick, a prompt; `null` otherwise. */
  async getLine(): Promise<string | null> {
    const line = await this.locatorForOptional('.tm-access-page-body__line:not(.tm-access-page-body__counts)')();
    return line === null ? null : (await line.text()).trim();
  }

  /** By user's user field, or `null` while it loads or on the other tab. */
  async getUserField(): Promise<TmEntityFieldHarness | null> {
    return this.locatorForOptional(TmEntityFieldHarness)();
  }

  /** By user's link to the user's page, or `null`. */
  async getUserPageLink(): Promise<string | null> {
    const link = await this.locatorForOptional('.tm-access-page-body__line a')();
    return link === null ? null : await link.getAttribute('href');
  }

  /** By user's access rows, or `null` before a user is picked. */
  async getUserAccess(): Promise<TmUserAccessHarness | null> {
    return this.locatorForOptional(TmUserAccessHarness)();
  }

  /**
   * The text of each list item a selector matches: its parts (the item's
   * children, which the layout spaces apart) joined by single spaces.
   *
   * @param selector - The items' selector.
   * @returns The texts, in document order.
   */
  async #partsOf(selector: string): Promise<string[]> {
    const count = (await this.locatorForAll(selector)()).length;
    const texts: string[] = [];
    for (let index = 1; index <= count; index++) {
      texts.push((await textsOf(this.locatorForAll(`${selector}:nth-of-type(${index}) > *`)())).join(' '));
    }
    return texts;
  }
}
