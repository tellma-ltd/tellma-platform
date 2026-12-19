// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { tmEntityRig } from '../../../src/entity/tm-entity.testing.util';
import { tmSettle } from '../../../src/routes/tm-app.testing.util';
import { ɵTmPermissionChoiceEditor, type TmPermissionChoice, type TmPermissionChoiceGroup } from './tm-permission-editors';

// The permission picker while its choices change under an open panel: a
// late label re-sorts the features, and the highlighted resource must stay
// highlighted wherever its feature moves.

/**
 * A choice that can be picked.
 *
 * @param value - The resource.
 * @param label - The label.
 * @returns The choice.
 */
function choice(value: string, label: string): TmPermissionChoice {
  return { value, label, description: value, disabled: false, sensitive: false };
}

/** "All resources" alone, with no heading. */
const ALL: TmPermissionChoiceGroup = { key: '', label: '', choices: [choice('*', 'All resources')] };

/** The accounting feature. */
const ACCOUNTING: TmPermissionChoiceGroup = { key: 'gl', label: 'Accounting', choices: [choice('gl.Account', 'Accounts'), choice('gl.Currency', 'Currencies')] };

/** The banking feature, under its raw name until its label arrives. */
const BANKING: TmPermissionChoiceGroup = { key: 'bank', label: 'bank', choices: [choice('bank.Assignment', 'Assignments'), choice('bank.Bank', 'Banks')] };

/** A picker over groups the test changes. */
@Component({
  selector: 'tm-test-picker-host',
  imports: [ɵTmPermissionChoiceEditor],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<tm-permission-choice-editor label="Resource" [groups]="groups()" />`,
})
class TmTestPickerHost {
  /** The picker's groups. */
  readonly groups = signal<readonly TmPermissionChoiceGroup[]>([ALL, ACCOUNTING, BANKING]);

  /** The picker. */
  readonly editor = viewChild.required(ɵTmPermissionChoiceEditor);
}

/**
 * The open panel's highlighted choice, by the trigger's active descendant.
 *
 * @returns Its text, or `undefined` when nothing is highlighted.
 */
function highlighted(): string | undefined {
  const id = document.querySelector('[aria-activedescendant]')?.getAttribute('aria-activedescendant') ?? '';
  return id === '' ? undefined : document.getElementById(id)?.textContent?.trim();
}

/**
 * Presses a key on the select's trigger.
 *
 * @param key - The key.
 */
async function press(key: string): Promise<void> {
  const trigger = document.querySelector('tm-permission-choice-editor .tm-select__trigger') as HTMLElement;
  trigger.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  await tmSettle();
}

describe('the permission picker', () => {
  it('keeps the highlight on the same resource when a late label re-sorts the features', async () => {
    await tmEntityRig();
    const fixture = TestBed.createComponent(TmTestPickerHost);
    await tmSettle();
    fixture.componentInstance.editor().openDropdown();
    await tmSettle();

    // Down to Currencies: All resources, Accounts, then Currencies.
    await press('ArrowDown');
    await press('ArrowDown');
    expect(highlighted()).toMatch(/^Currencies/u);

    // The banking feature's label arrives and sorts it before accounting.
    fixture.componentInstance.groups.set([ALL, { ...BANKING, label: 'Banking and assignments' }, { ...ACCOUNTING, label: 'General ledger' }]);
    await tmSettle();
    expect(highlighted()).toMatch(/^Currencies/u);

    // The next step goes on from Currencies, past the end to the first choice.
    await press('ArrowDown');
    expect(highlighted()).toMatch(/^All resources/u);
  });
});
