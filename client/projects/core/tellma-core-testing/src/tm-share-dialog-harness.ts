// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ComponentHarness, HarnessPredicate } from '@angular/cdk/testing';
import { TmSelectHarness, TmSwitchHarness, TmTabGroupHarness } from '@tellma/core-ui-testing';

import { TmEntityMultiFieldHarness } from './tm-entity-field-harness';

// The share dialog of @tellma/core/sharing as a test reads and drives it,
// inside the action dialog that opens it: its state, the Sharing tab's
// owner, user grants and role grants with their access and Remove, Add
// people and Add roles, the Everyone switch, the warnings and Show who; the
// Who can see this tab's total, members, search, the cannot-read chip, the
// capped line and the hidden-members line; the run's failure; and Save and
// Cancel.

/** The share dialog's states: its open reads in flight, their failure, or the tabs. */
export type TmShareDialogState = 'loading' | 'error' | 'ready';

/** A grant of the Sharing tab, as it reads. */
export interface TmShareGrantRow {
  /** The grantee's name. */
  readonly name: string;
  /** The staged access, as its select reads: "Can view" or "Can edit". */
  readonly access: string;
  /** Whether the grant shows the Inactive badge: it reaches no active member. */
  readonly inactive: boolean;
}

/** A member of the Who can see this tab, as it reads. */
export interface TmShareMemberRow {
  /** The member's name. */
  readonly name: string;
  /** The access and the reasons, such as "Can view · Shared by Ahmad on Oct 12, 2026". */
  readonly line: string;
  /** Whether the member shows the Service account badge. */
  readonly service: boolean;
  /** The cannot-read badge, such as "Can't read Customers"; `null` when the member can read the data. */
  readonly cannotRead: string | null;
}

/**
 * Text with its whitespace collapsed.
 *
 * @param text - The text.
 * @returns The text, each run of whitespace one space, trimmed.
 */
function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Harness for one grant row of the share dialog's Sharing tab. */
export class TmShareGrantHarness extends ComponentHarness {
  /** The selector of a grant row. */
  static hostSelector = '[data-tm-grant]';

  /** The grantee's name. */
  readonly #name = this.locatorFor('.tm-share-dialog__name');
  /** The Inactive badge. */
  readonly #inactive = this.locatorForOptional('tm-badge');
  /** The access select. */
  readonly #access = this.locatorFor(TmSelectHarness);
  /** Remove. */
  readonly #remove = this.locatorFor('[data-tm-remove]');

  /**
   * The row as it reads.
   *
   * @returns The row.
   */
  async read(): Promise<TmShareGrantRow> {
    const [name, inactive, access] = await Promise.all([this.#name(), this.#inactive(), this.#access()]);
    return { name: collapse(await name.text()), access: collapse(await access.getTriggerText()), inactive: inactive !== null };
  }

  /**
   * Stages the grant's access.
   *
   * @param label - The option's label: "Can view" or "Can edit".
   */
  async setAccess(label: string): Promise<void> {
    await (await this.#access()).selectOption(label);
  }

  /** Stages the grant's removal. */
  async remove(): Promise<void> {
    await (await this.#remove()).click();
  }
}

/**
 * Harness for the share dialog, `tm-share-dialog`, read through the action
 * dialog that opens it, which shows a failed run's alert above it.
 *
 * @example
 * ```ts
 * const dialog = await TestbedHarnessEnvironment.documentRootLoader(fixture).getHarness(TmShareDialogHarness);
 * await (await dialog.getGrant('people', 'Omar')).setAccess('Can edit');
 * await dialog.save();
 * expect(await dialog.isSaveEnabled()).toBe(false);
 * ```
 */
export class TmShareDialogHarness extends ComponentHarness {
  /** The selector of the action dialog that holds a `tm-share-dialog`. */
  static hostSelector = 'tm-action-dialog:has(tm-share-dialog)';

  /** The dialog's body, which names its state. */
  readonly #body = this.locatorForOptional('tm-share-dialog-body');
  /** The tabs. */
  readonly #tabs = this.locatorForOptional(TmTabGroupHarness);
  /** The owner's row. */
  readonly #owner = this.locatorForOptional('[data-tm-owner] .tm-share-dialog__name');
  /** The Everyone switch. */
  readonly #everyone = this.locatorForOptional(new HarnessPredicate(TmSwitchHarness, { selector: '[data-tm-everyone]' }));
  /** The warnings. */
  readonly #warnings = this.locatorForAll('[data-tm-warning]');
  /** Show who. */
  readonly #showWho = this.locatorForOptional('[data-tm-show-who]');
  /** The audience's total line. */
  readonly #total = this.locatorForOptional('[data-tm-total]');
  /** The members' search. */
  readonly #search = this.locatorForOptional('input[tmSearch]');
  /** The cannot-read chip. */
  readonly #chip = this.locatorForOptional('[data-tm-cannot-read-chip]');
  /** The members. */
  readonly #members = this.locatorForAll('[data-tm-member]');
  /** The capped line. */
  readonly #capped = this.locatorForOptional('[data-tm-capped]');
  /** The hidden-members line. */
  readonly #hidden = this.locatorForOptional('[data-tm-hidden]');
  /** The action dialog's failure. */
  readonly #failure = this.locatorForOptional('.tm-action-dialog__failure');
  /** Save. */
  readonly #save = this.locatorFor('[data-tm-save]');
  /** Cancel, or Close while nothing is staged. */
  readonly #cancel = this.locatorFor('[data-tm-cancel]');

  /**
   * The dialog's state.
   *
   * @returns The state its body names.
   */
  async getState(): Promise<TmShareDialogState> {
    const body = await this.#body();
    return ((await body?.getAttribute('data-tm-state')) ?? 'loading') as TmShareDialogState;
  }

  /**
   * The tabs' labels.
   *
   * @returns The labels, in order; empty before the reads land.
   */
  async getTabs(): Promise<string[]> {
    const tabs = await this.#tabs();
    return tabs === null ? [] : Promise.all((await tabs.getTabs()).map((tab) => tab.getLabel()));
  }

  /**
   * The selected tab's label.
   *
   * @returns The label, or `null` before the reads land.
   */
  async getSelectedTab(): Promise<string | null> {
    const tab = await (await this.#tabs())?.getSelectedTab();
    return tab === null || tab === undefined ? null : tab.getLabel();
  }

  /**
   * Selects a tab.
   *
   * @param label - Its label.
   */
  async selectTab(label: string): Promise<void> {
    const tabs = await this.#tabs();
    if (tabs === null) {
      throw new Error('The share dialog shows no tabs.');
    }
    await tabs.selectTab(label);
  }

  /**
   * The owner's name.
   *
   * @returns The name, or `null` while People is hidden.
   */
  async getOwner(): Promise<string | null> {
    const owner = await this.#owner();
    return owner === null ? null : collapse(await owner.text());
  }

  /**
   * Whether a section shows: People while Share is open on the row, Roles while Publish is.
   *
   * @param section - The section.
   * @returns Whether it shows.
   */
  async hasSection(section: 'people' | 'roles'): Promise<boolean> {
    return (await this.locatorForOptional(`[data-tm-${section}]`)()) !== null;
  }

  /**
   * A section's grants, as they read.
   *
   * @param section - People or Roles.
   * @returns The rows, in order.
   */
  async getGrants(section: 'people' | 'roles'): Promise<TmShareGrantRow[]> {
    const rows = await this.locatorForAll(new HarnessPredicate(TmShareGrantHarness, { ancestor: `[data-tm-${section}]` }))();
    return Promise.all(rows.map((row) => row.read()));
  }

  /**
   * A grant by its grantee's name.
   *
   * @param section - People or Roles.
   * @param name - The grantee's name.
   * @returns The row's harness.
   * @throws Error when the section has no such grant.
   */
  async getGrant(section: 'people' | 'roles', name: string): Promise<TmShareGrantHarness> {
    for (const row of await this.locatorForAll(new HarnessPredicate(TmShareGrantHarness, { ancestor: `[data-tm-${section}]` }))()) {
      if ((await row.read()).name === name) {
        return row;
      }
    }
    throw new Error(`The share dialog's ${section} has no grant for '${name}'.`);
  }

  /**
   * Adds a grantee through Add people or Add roles, as a user does: opens
   * the field's list and picks the option.
   *
   * @param section - People or Roles.
   * @param label - The option to pick.
   */
  async add(section: 'people' | 'roles', label: string): Promise<void> {
    await (await this.getPicker(section)).pick(label);
  }

  /**
   * Add people's or Add roles' field.
   *
   * @param section - People or Roles.
   * @returns The field's harness.
   */
  getPicker(section: 'people' | 'roles'): Promise<TmEntityMultiFieldHarness> {
    return this.locatorFor(new HarnessPredicate(TmEntityMultiFieldHarness, { ancestor: `[data-tm-${section}]` }))();
  }

  /**
   * The Everyone switch.
   *
   * @returns Its harness, or `null` while Roles is hidden.
   */
  getEveryone(): Promise<TmSwitchHarness | null> {
    return this.#everyone();
  }

  /**
   * The warnings: who among the staged grantees can't read the data.
   *
   * @returns Each warning's text, Show who left out.
   */
  async getWarnings(): Promise<string[]> {
    const showWho = await this.#showWho();
    const suffix = showWho === null ? '' : collapse(await showWho.text());
    return Promise.all(
      (await this.#warnings()).map(async (warning) => {
        const text = collapse(await warning.text());
        return suffix !== '' && text.endsWith(suffix) ? text.slice(0, -suffix.length).trim() : text;
      }),
    );
  }

  /**
   * Whether the warnings offer Show who.
   *
   * @returns Whether they do.
   */
  async hasShowWho(): Promise<boolean> {
    return (await this.#showWho()) !== null;
  }

  /** Clicks Show who, which opens Who can see this on the members who can't read the data. */
  async showWho(): Promise<void> {
    const button = await this.#showWho();
    if (button === null) {
      throw new Error('The share dialog offers no Show who.');
    }
    await button.click();
  }

  /**
   * The audience's total line.
   *
   * @returns Its text, or `null` while Who can see this is not shown.
   */
  async getTotal(): Promise<string | null> {
    const total = await this.#total();
    return total === null ? null : collapse(await total.text());
  }

  /**
   * Types into the members' search.
   *
   * @param text - The text.
   */
  async search(text: string): Promise<void> {
    const search = await this.#search();
    if (search === null) {
      throw new Error('The share dialog lists no members to search.');
    }
    await search.clear();
    if (text !== '') {
      await search.sendKeys(text);
    }
  }

  /**
   * The cannot-read chip.
   *
   * @returns Its text and whether it is on, or `null` while no member lacks the data.
   */
  async getCannotReadChip(): Promise<{ readonly text: string; readonly pressed: boolean } | null> {
    const chip = await this.#chip();
    return chip === null ? null : { text: collapse(await chip.text()), pressed: (await chip.getAttribute('aria-pressed')) === 'true' };
  }

  /** Turns the cannot-read chip on or off. */
  async toggleCannotRead(): Promise<void> {
    const chip = await this.#chip();
    if (chip === null) {
      throw new Error('The share dialog shows no cannot-read chip.');
    }
    await chip.click();
  }

  /**
   * The members Who can see this lists, after its search and chip.
   *
   * @returns The rows, in order.
   */
  async getMembers(): Promise<TmShareMemberRow[]> {
    return Promise.all(
      (await this.#members()).map(async (member) => {
        const [name, line, service, cannotRead] = await Promise.all([
          this.#within(member, '.tm-share-dialog__name'),
          this.#within(member, '.tm-share-dialog__member-text > .tm-share-dialog__line'),
          this.#within(member, '[data-tm-service]'),
          this.#within(member, '[data-tm-cannot-read]'),
        ]);
        return { name: name ?? '', line: line ?? '', service: service !== null, cannotRead };
      }),
    );
  }

  /**
   * The capped line.
   *
   * @returns Its text, such as "Showing 500 of 2,431 people", or `null` for an audience listed in full.
   */
  async getCapped(): Promise<string | null> {
    const capped = await this.#capped();
    return capped === null ? null : collapse(await capped.text());
  }

  /**
   * The line that stands for the members a caller who may not read roles does not see.
   *
   * @returns Its text, or `null` while the members are listed.
   */
  async getHidden(): Promise<string | null> {
    const hidden = await this.#hidden();
    return hidden === null ? null : collapse(await hidden.text());
  }

  /**
   * The last failed run's alert.
   *
   * @returns Its text, or `null` for none.
   */
  async getFailure(): Promise<string | null> {
    const failure = await this.#failure();
    return failure === null ? null : collapse(await failure.text());
  }

  /**
   * Whether Save is enabled: something is staged.
   *
   * @returns Whether it is.
   */
  async isSaveEnabled(): Promise<boolean> {
    return !(await (await this.#save()).getProperty<boolean>('disabled'));
  }

  /** Clicks Save. */
  async save(): Promise<void> {
    await (await this.#save()).click();
  }

  /**
   * Cancel's label: "Cancel" while changes are staged, else "Close".
   *
   * @returns The label.
   */
  async getCancelLabel(): Promise<string> {
    return collapse(await (await this.#cancel()).text());
  }

  /** Clicks Cancel, or Close. */
  async cancel(): Promise<void> {
    await (await this.#cancel()).click();
  }

  /**
   * One member's part, by selector.
   *
   * @param member - The member's element.
   * @param selector - The part's selector, inside the member.
   * @returns Its text, or `null` when the member has no such part.
   */
  async #within(member: Awaited<ReturnType<ComponentHarness['host']>>, selector: string): Promise<string | null> {
    const id = await member.getAttribute('data-id');
    const part = await this.locatorForOptional(`[data-tm-member][data-id="${id}"] ${selector}`)();
    return part === null ? null : collapse(await part.text());
  }
}
