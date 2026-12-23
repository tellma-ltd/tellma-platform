// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestKey } from '@angular/cdk/testing';
import { disabled, form, FormField, required } from '@angular/forms/signals';
import { page, userEvent } from 'vitest/browser';

import { provideTellmaUi } from '@tellma/core-ui';
import { TmFormField } from '@tellma/core-ui/form-field';
import { TmSelectHarness } from '@tellma/core-ui-testing';

import { TmOption } from './tm-option';
import { TmOptionGroup } from './tm-option-group';
import { TmSelect } from './tm-select';

interface Country {
  readonly id: number;
  readonly name: string;
}

const COUNTRIES: readonly Country[] = [
  { id: 1, name: 'Saudi Arabia' },
  { id: 2, name: 'United Arab Emirates' },
  { id: 3, name: 'Ethiopia' },
  { id: 4, name: 'Jordan' },
];

/** The open panel's active option text, read from the DOM. */
function activeText(): string | undefined {
  return document
    .querySelector('.tm-option__row[data-active="true"] .tm-option__content')
    ?.textContent?.trim();
}

async function setup<T>(component: new () => T) {
  TestBed.configureTestingModule({ providers: [provideTellmaUi()] });
  const fixture = TestBed.createComponent(component);
  await fixture.whenStable();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await fixture.whenStable();
  const loader = TestbedHarnessEnvironment.loader(fixture);
  return { fixture, loader, select: await loader.getHarness(TmSelectHarness) };
}

describe('tm-select (§3.4)', () => {
  // ---- The risk-retirement specs FIRST (DoD 7): value integrity against
  // aria's unmatched-value auto-prune, written before anything else.
  describe('prepopulated/async value integrity (DoD 7)', () => {
    @Component({
      imports: [TmSelect, TmOption],
      template: `
        <tm-select
          [(value)]="value"
          [valueKey]="byId"
          [displayWith]="displayName"
          data-testid="async-select"
        >
          @for (country of options(); track country.id) {
            <tm-option [value]="country">{{ country.name }}</tm-option>
          }
        </tm-select>
      `,
    })
    class AsyncHost {
      // Prepopulated with a FRESH object (an edit screen: same id, different
      // instance) BEFORE any option exists.
      readonly value = signal<Country | undefined>({ id: 3, name: 'Ethiopia' });
      readonly options = signal<readonly Country[]>([]);
      readonly byId = (c: Country) => c.id;
      readonly displayName = (c: Country) => c.name;
    }

    it('a prepopulated value SURVIVES until its option renders; displayWith labels it', async () => {
      const { fixture, select } = await setup(AsyncHost);
      const host = fixture.componentInstance;

      // No options yet: aria's prune must not wipe the model.
      expect(host.value()).toEqual({ id: 3, name: 'Ethiopia' });
      expect(await select.getTriggerText()).toBe('Ethiopia'); // displayWith, no option needed

      // Options arrive (fresh instances — referentially different).
      host.options.set(COUNTRIES);
      await fixture.whenStable();

      // The value survived and the matching option is selected via valueKey.
      expect(host.value()).toEqual({ id: 3, name: 'Ethiopia' });
      const options = await select.getOptions();
      expect(await options[2].isSelected()).toBe(true);
    });

    it('async option turnover never commits, wipes the value, or closes the panel', async () => {
      const { fixture, select } = await setup(AsyncHost);
      const host = fixture.componentInstance;
      host.options.set(COUNTRIES);
      await fixture.whenStable();

      await select.open();
      expect(await select.isOpen()).toBe(true);

      // Turnover: the selected option DISAPPEARS (server refresh narrowed
      // the list) — aria prunes its listbox value, which must NOT read as a
      // user deselection.
      host.options.set(COUNTRIES.filter((c) => c.id !== 3));
      await fixture.whenStable();

      expect(host.value()).toEqual({ id: 3, name: 'Ethiopia' }); // model intact
      expect(await select.isOpen()).toBe(true); // panel not slammed shut

      // The option returns -> selection re-asserts (the one-directional bridge).
      host.options.set(COUNTRIES);
      await fixture.whenStable();
      const options = await select.getOptions();
      expect(await options[2].isSelected()).toBe(true);
    });
  });

  describe('open/close/selection', () => {
    @Component({
      imports: [TmSelect, TmOption],
      template: `
        <tm-select [(value)]="value" placeholder="Pick a country">
          @for (country of countries; track country.id) {
            <tm-option [value]="country.id" [label]="country.name">{{ country.name }}</tm-option>
          }
        </tm-select>
      `,
    })
    class Host {
      readonly value = signal<number | undefined>(undefined);
      readonly countries = COUNTRIES;
    }

    it('shows the placeholder when empty, opens on click, commits on option click', async () => {
      const { fixture, select } = await setup(Host);
      const host = fixture.componentInstance;

      expect(await select.getTriggerText()).toBe('Pick a country');
      expect(await select.isPlaceholderShown()).toBe(true);

      await select.selectOption('Ethiopia');
      await fixture.whenStable();

      expect(host.value()).toBe(3);
      expect(await select.isOpen()).toBe(false);
      expect(await select.getTriggerText()).toBe('Ethiopia'); // projected-option label
      expect(await select.isPlaceholderShown()).toBe(false);
    });

    it('same-value reselection still closes the panel (activation, not valueChange)', async () => {
      const { fixture, select } = await setup(Host);
      fixture.componentInstance.value.set(3);
      await fixture.whenStable();

      await select.selectOption('Ethiopia'); // already selected
      await fixture.whenStable();
      expect(await select.isOpen()).toBe(false);
      expect(fixture.componentInstance.value()).toBe(3);
    });

    // Real pointer input: the press lands before the click, as a user's does,
    // so a press that moved focus into the panel would leave it on the body
    // once the commit removes the panel.
    it('a pointer pick commits, closes and leaves focus on the trigger', async () => {
      const { fixture, select } = await setup(Host);
      const trigger = fixture.nativeElement.querySelector('.tm-select__trigger') as HTMLElement;
      await userEvent.click(trigger);
      await fixture.whenStable();
      expect(await select.isOpen()).toBe(true);

      await userEvent.click(page.getByRole('option', { name: 'Ethiopia' }));
      await fixture.whenStable();
      expect(fixture.componentInstance.value()).toBe(3);
      expect(await select.isOpen()).toBe(false);
      expect(document.activeElement).toBe(trigger);
    });

    it('a pointer re-pick of the held value closes and leaves focus on the trigger', async () => {
      const { fixture, select } = await setup(Host);
      fixture.componentInstance.value.set(3);
      await fixture.whenStable();
      const trigger = fixture.nativeElement.querySelector('.tm-select__trigger') as HTMLElement;
      await userEvent.click(trigger);
      await fixture.whenStable();

      await userEvent.click(page.getByRole('option', { name: 'Ethiopia' }));
      // Closed by the time the click resolves. The click's round trip spans frames, so this read
      // pins that the re-pick closes, not how soon; the focus assertion below is what tells the
      // fixed behaviour from the old.
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      await fixture.whenStable();
      expect(await select.isOpen()).toBe(false);
      expect(fixture.componentInstance.value()).toBe(3);
      expect(document.activeElement).toBe(trigger);
    });

    it('a press inside the panel never takes focus from the trigger', async () => {
      const { fixture, select } = await setup(Host);
      await select.open();
      await fixture.whenStable();
      const row = document.querySelectorAll('.tm-option__row')[1] as HTMLElement;
      const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      row.dispatchEvent(press);
      expect(press.defaultPrevented).toBe(true);
    });

    it('keyboard: arrows move the active option, Enter commits, focus stays on the trigger', async () => {
      const { fixture, select } = await setup(Host);
      const host = fixture.componentInstance;

      await select.sendTriggerKeys(TestKey.DOWN_ARROW); // opens
      expect(await select.isOpen()).toBe(true);
      await select.sendTriggerKeys(TestKey.DOWN_ARROW, TestKey.DOWN_ARROW);
      await select.sendTriggerKeys(TestKey.ENTER);
      await fixture.whenStable();

      expect(await select.isOpen()).toBe(false);
      expect(host.value()).not.toBeUndefined();
      const trigger = fixture.nativeElement.querySelector('.tm-select__trigger');
      expect(document.activeElement).toBe(trigger);
    });

    it('keyboard: keys pressed within one render all move the active option', async () => {
      const { fixture, select } = await setup(Host);
      await select.sendTriggerKeys(TestKey.DOWN_ARROW); // opens on the first option
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 0));
      await fixture.whenStable();
      expect(activeText()).toBe('Saudi Arabia');

      // Two arrows with no render in between, as a fast typist or a loaded
      // machine delivers them: both must land.
      const trigger = fixture.nativeElement.querySelector('.tm-select__trigger') as HTMLElement;
      const press = (key: string) =>
        trigger.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      press('ArrowDown');
      await Promise.resolve();
      press('ArrowDown');
      await fixture.whenStable();
      expect(activeText()).toBe('Ethiopia');
    });

    it('Escape closes without selecting (stage-1 Esc only, §3.4)', async () => {
      const { fixture, select } = await setup(Host);
      await select.open();
      await select.sendTriggerKeys(TestKey.ESCAPE);
      await fixture.whenStable();
      expect(await select.isOpen()).toBe(false);
      expect(fixture.componentInstance.value()).toBeUndefined();
    });

    it('typeahead finds options via the explicit label input', async () => {
      const { fixture, select } = await setup(Host);
      await select.open();
      await select.sendTriggerKeys('j'); // Jordan
      await fixture.whenStable();
      const options = await select.getOptions();
      expect(await options[3].isActive()).toBe(true);
    });

    it('space inside an active typeahead query searches, never commits', async () => {
      const { fixture, select } = await setup(Host);
      const host = fixture.componentInstance;
      await select.open();

      // Dispatch the query directly on the listbox element, synchronously.
      // Typing through the trigger needs one stabilization per key (the
      // combobox relays keydowns through a signal holding only the LATEST
      // event), and eleven real-time stabilizations can cross aria's 500 ms
      // typeahead reset on a slow runner — flaking the test. Direct dispatch
      // runs aria's handlers and the panel's own bindings back-to-back in
      // microseconds, so the query cannot reset mid-word.
      const listboxEl = document.querySelector('.tm-select__listbox') as HTMLElement;
      for (const key of 'united arab') {
        listboxEl.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      }
      await fixture.whenStable();

      expect(await select.isOpen()).toBe(true); // the space did not commit/close
      expect(host.value()).toBeUndefined();
      const options = await select.getOptions();
      expect(await options[1].isActive()).toBe(true); // matched across the space

      await select.sendTriggerKeys(TestKey.ENTER);
      await fixture.whenStable();
      expect(host.value()).toBe(2);
    });

    it('space with no typeahead in flight commits the active option', async () => {
      const { fixture, select } = await setup(Host);
      const host = fixture.componentInstance;

      await select.sendTriggerKeys(TestKey.DOWN_ARROW); // opens
      await select.sendTriggerKeys(TestKey.DOWN_ARROW);
      await select.sendTriggerKeys(' ');
      await fixture.whenStable();

      expect(await select.isOpen()).toBe(false);
      expect(host.value()).not.toBeUndefined();
    });
  });

  describe('closed-trigger typeahead (select-only combobox)', () => {
    @Component({
      imports: [TmSelect, TmOption],
      template: `
        <tm-select [(value)]="value" (selectionChange)="emissions.push($event)">
          @for (country of countries; track country.id) {
            <tm-option [value]="country.id" [label]="country.name">{{ country.name }}</tm-option>
          }
        </tm-select>
      `,
    })
    class Host {
      readonly value = signal<number | undefined>(undefined);
      readonly emissions: number[] = [];
      readonly countries = COUNTRIES;
    }

    it('a printable character opens the panel and moves active to the first match — no silent commit', async () => {
      const { fixture, select } = await setup(Host);
      const host = fixture.componentInstance;

      await select.sendTriggerKeys('j'); // Jordan, typed on the CLOSED trigger
      await fixture.whenStable();
      // Settle one frame: the seed applies as the panel's rows land.
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      await fixture.whenStable();

      expect(await select.isOpen()).toBe(true);
      const options = await select.getOptions();
      expect(await options[3].isActive()).toBe(true);
      expect(host.value()).toBeUndefined(); // the value never changes on a keystroke
      expect(host.emissions).toEqual([]);

      await select.sendTriggerKeys(TestKey.ENTER); // committing stays explicit
      await fixture.whenStable();
      expect(host.value()).toBe(4);
      expect(host.emissions).toEqual([4]);
    });

    it('the seed composes with further typing into one query', async () => {
      const { fixture, select } = await setup(Host);

      await select.sendTriggerKeys('u'); // opens, United Arab Emirates active
      await fixture.whenStable();
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null))); // seed frame
      await fixture.whenStable();

      const listboxEl = document.querySelector('.tm-select__listbox') as HTMLElement;
      for (const key of 'nited arab') {
        listboxEl.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      }
      await fixture.whenStable();

      const options = await select.getOptions();
      expect(await options[1].isActive()).toBe(true); // 'united arab' — ONE query
    });

    it('a modified key does not open the panel', async () => {
      const { fixture, select } = await setup(Host);
      const trigger = fixture.nativeElement.querySelector('.tm-select__trigger') as HTMLElement;

      trigger.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'j', ctrlKey: true, bubbles: true }),
      );
      await fixture.whenStable();
      expect(await select.isOpen()).toBe(false);
    });

    it('a readonly select ignores closed typing', async () => {
      @Component({
        imports: [TmSelect, TmOption],
        template: `
          <tm-select readonly>
            <tm-option [value]="1" label="One">One</tm-option>
          </tm-select>
        `,
      })
      class ReadonlyHost {}

      const { fixture, select } = await setup(ReadonlyHost);
      await select.sendTriggerKeys('o');
      await fixture.whenStable();
      expect(await select.isOpen()).toBe(false);
    });
  });

  describe('author-supplied aria-describedby (§2.1)', () => {
    @Component({
      imports: [TmSelect, TmOption],
      template: `
        <span id="ext-desc">External description</span>
        <tm-select aria-describedby="ext-desc" aria-label="Country">
          <tm-option [value]="1" label="One">One</tm-option>
        </tm-select>
      `,
    })
    class Host {}

    it('relocates to the trigger and survives, stripped from the host', async () => {
      const { fixture } = await setup(Host);
      const hostEl = fixture.nativeElement.querySelector('tm-select') as HTMLElement;
      const trigger = hostEl.querySelector('.tm-select__trigger') as HTMLElement;

      expect(trigger.getAttribute('aria-describedby')).toBe('ext-desc');
      expect(hostEl.getAttribute('aria-describedby')).toBeNull();
    });
  });

  describe('disabled options', () => {
    @Component({
      imports: [TmSelect, TmOption],
      template: `
        <tm-select [(value)]="value" (selectionChange)="emissions.push($event)">
          <tm-option [value]="1" label="Enabled">Enabled</tm-option>
          <tm-option [value]="2" label="Blocked" disabled>Blocked</tm-option>
        </tm-select>
      `,
    })
    class Host {
      readonly value = signal<number | undefined>(1);
      readonly emissions: number[] = [];
    }

    it('clicking a disabled option neither commits, closes, nor re-emits', async () => {
      const { fixture, select } = await setup(Host);
      const host = fixture.componentInstance;
      await select.open();

      const disabledRow = document.querySelectorAll('.tm-option__row')[1] as HTMLElement;
      expect(disabledRow.getAttribute('aria-disabled')).toBe('true');
      disabledRow.click();
      await fixture.whenStable();

      expect(await select.isOpen()).toBe(true);
      expect(host.value()).toBe(1);
      expect(host.emissions).toEqual([]);
    });

    it('Enter on a disabled active option (softDisabled navigation) is a no-op', async () => {
      const { fixture, select } = await setup(Host);
      const host = fixture.componentInstance;
      await select.open();

      await select.sendTriggerKeys(TestKey.DOWN_ARROW); // Blocked becomes active
      const options = await select.getOptions();
      expect(await options[1].isActive()).toBe(true);
      await select.sendTriggerKeys(TestKey.ENTER);
      await fixture.whenStable();

      expect(await select.isOpen()).toBe(true);
      expect(host.value()).toBe(1);
      expect(host.emissions).toEqual([]);
    });
  });

  describe('typeahead textContent fallback (§3.4)', () => {
    @Component({
      imports: [TmSelect, TmOption],
      template: `
        <tm-select [(value)]="value">
          @for (country of countries; track country.id) {
            <!-- No label input: derived from the projected text. -->
            <tm-option [value]="country.id">{{ country.name }}</tm-option>
          }
        </tm-select>
      `,
    })
    class Host {
      readonly value = signal<number | undefined>(undefined);
      readonly countries = COUNTRIES;
    }

    it('projected text drives typeahead when no label is provided', async () => {
      const { fixture, select } = await setup(Host);
      await select.open();
      await select.sendTriggerKeys('e'); // Ethiopia
      await fixture.whenStable();
      const options = await select.getOptions();
      expect(await options[2].isActive()).toBe(true);
    });
  });

  describe('an option without content', () => {
    @Component({
      imports: [TmSelect, TmOption],
      template: `
        <tm-select [(value)]="value">
          @for (country of countries(); track country.id) {
            <tm-option [value]="country.id" [label]="country.name" />
          }
        </tm-select>
      `,
    })
    class Host {
      readonly value = signal<number | undefined>(undefined);
      readonly countries = signal(COUNTRIES);
    }

    it('shows its label, and follows it', async () => {
      const { fixture, select } = await setup(Host);
      await select.open();
      const texts = async (): Promise<string[]> => Promise.all((await select.getOptions()).map((option) => option.getText()));
      expect(await texts()).toEqual(COUNTRIES.map((country) => country.name));
      fixture.componentInstance.countries.update((countries) => countries.map((country) => ({ ...country, name: `${country.name}!` })));
      await fixture.whenStable();
      expect(await texts()).toEqual(COUNTRIES.map((country) => `${country.name}!`));
    });
  });

  describe('Signal Forms binding + precedence (DoD 2/3)', () => {
    @Component({
      imports: [TmSelect, TmOption, TmFormField, FormField],
      template: `
        <tm-form-field label="Country" hint="Where the tenant operates">
          <tm-select [formField]="f.countryId">
            @for (country of countries; track country.id) {
              <tm-option [value]="country.id" [label]="country.name">{{ country.name }}</tm-option>
            }
          </tm-select>
        </tm-form-field>
      `,
    })
    class Host {
      readonly model = signal<{ countryId: number | null }>({ countryId: null });
      readonly f = form(this.model, (p) => {
        required(p.countryId);
      });
      readonly countries = COUNTRIES;
    }

    it('selection flows into the form model; label id reaches aria-labelledby', async () => {
      const { fixture, select } = await setup(Host);
      const host = fixture.componentInstance;

      await select.selectOption('Jordan');
      await fixture.whenStable();
      expect(host.model().countryId).toBe(4);

      // Non-labelable <div> trigger: the field passed its label id (§3.1).
      const trigger = fixture.nativeElement.querySelector('.tm-select__trigger');
      const labelledBy = trigger.getAttribute('aria-labelledby');
      expect(labelledBy).toBeTruthy();
      expect(document.getElementById(labelledBy)?.textContent).toContain('Country');
    });

    @Component({
      imports: [TmSelect, TmOption, FormField],
      template: `
        <tm-select [formField]="f.countryId">
          @for (country of countries; track country.id) {
            <tm-option [value]="country.id">{{ country.name }}</tm-option>
          }
        </tm-select>
      `,
    })
    class DisabledHost {
      readonly model = signal<{ countryId: number | null }>({ countryId: 1 });
      readonly f = form(this.model, (p) => {
        disabled(p.countryId, { when: () => true });
      });
      readonly countries = COUNTRIES;
    }

    it('the bound field is authoritative for disabled; a disabled select does not open', async () => {
      const { fixture, select } = await setup(DisabledHost);
      expect(await select.isDisabled()).toBe(true);
      const trigger = fixture.nativeElement.querySelector(
        '.tm-select__trigger',
      ) as HTMLElement;
      trigger.click();
      await fixture.whenStable();
      expect(await select.isOpen()).toBe(false);
    });
  });

  describe('grid shaping (DoD 11)', () => {
    @Component({
      imports: [TmSelect, TmOption],
      template: `
        <tm-select [(value)]="value">
          @for (country of countries; track country.id) {
            <tm-option [value]="country.id" [label]="country.name">{{ country.name }}</tm-option>
          }
        </tm-select>
      `,
    })
    class Host {
      readonly value = signal<number | undefined>(2);
      readonly countries = COUNTRIES;
    }

    it('cancel() reverts an activation commit to the pre-edit value', async () => {
      const { fixture, select } = await setup(Host);
      const host = fixture.componentInstance; // starts at 2 (external baseline)
      const instance = fixture.debugElement.query(
        (el) => el.componentInstance instanceof TmSelect,
      ).componentInstance as TmSelect<number>;

      await select.selectOption('Jordan');
      await fixture.whenStable();
      expect(host.value()).toBe(4); // the activation committed to the model…

      instance.cancel(); // …but the HOST decides (second Esc, §3.4)
      await fixture.whenStable();
      expect(host.value()).toBe(2); // back to the value before the edit
    });

    it('external writes and commit() move the baseline; cancel() returns to it', async () => {
      const { fixture, select } = await setup(Host);
      const host = fixture.componentInstance;
      const instance = fixture.debugElement.query(
        (el) => el.componentInstance instanceof TmSelect,
      ).componentInstance as TmSelect<number>;

      host.value.set(1); // grid loads a row through the value channel
      await fixture.whenStable();

      await select.selectOption('Jordan');
      await fixture.whenStable();
      instance.commit(); // host accepts the edit — 4 is the new baseline

      await select.selectOption('Ethiopia');
      await fixture.whenStable();
      expect(host.value()).toBe(3);

      instance.cancel();
      await fixture.whenStable();
      expect(host.value()).toBe(4); // the committed Jordan, not the loaded 1
    });
  });
  describe('option groups', () => {
    @Component({
      imports: [TmSelect, TmOption, TmOptionGroup],
      template: `
        <tm-select [(value)]="value" aria-label="Center type">
          <tm-option-group label="Operating">
            @for (name of operating(); track name) {
              <tm-option [value]="name" [label]="name">{{ name }}</tm-option>
            }
          </tm-option-group>
          <tm-option value="Sale" label="Sale">Sale</tm-option>
          <tm-option-group label="Overhead">
            <tm-option value="Cost">Cost</tm-option>
          </tm-option-group>
        </tm-select>
      `,
    })
    class Host {
      readonly value = signal<string | undefined>(undefined);
      readonly operating = signal<readonly string[]>(['Service', 'Operation']);
    }

    it('each group is a role=group named by its visible heading, holding its options', async () => {
      const { select } = await setup(Host);
      const groups = await select.getGroups();
      expect(await Promise.all(groups.map((group) => group.getLabel()))).toEqual([
        'Operating',
        'Overhead',
      ]);
      const operating = await groups[0].getOptions();
      expect(await Promise.all(operating.map((option) => option.getText()))).toEqual([
        'Service',
        'Operation',
      ]);

      const listbox = document.querySelector('[role="listbox"]')!;
      const children = [...listbox.children].map((el) => el.getAttribute('role'));
      expect(children).toEqual(['group', 'option', 'group']);
      for (const group of listbox.querySelectorAll('[role="group"]')) {
        const heading = document.getElementById(group.getAttribute('aria-labelledby')!)!;
        expect(group.contains(heading)).toBe(true);
        expect(heading.getAttribute('role')).toBeNull(); // never an option
      }
    });

    it('arrows, Home and End step over the headings', async () => {
      const { fixture, select } = await setup(Host);
      await select.sendTriggerKeys(TestKey.DOWN_ARROW); // opens on the first option
      await fixture.whenStable();
      const visited = [activeText()];
      for (let i = 0; i < 4; i++) {
        await select.sendTriggerKeys(TestKey.DOWN_ARROW);
        await fixture.whenStable();
        visited.push(activeText());
      }
      // The last step wraps to the first option, never onto a heading.
      expect(visited).toEqual(['Service', 'Operation', 'Sale', 'Cost', 'Service']);

      await select.sendTriggerKeys(TestKey.END);
      await fixture.whenStable();
      expect(activeText()).toBe('Cost');
      await select.sendTriggerKeys(TestKey.HOME);
      await fixture.whenStable();
      expect(activeText()).toBe('Service');
    });

    it('typeahead searches options only, never headings', async () => {
      const { fixture, select } = await setup(Host);
      await select.open();
      await select.sendTriggerKeys('o'); // "Operating" is a heading; Operation is the option
      await fixture.whenStable();
      expect(activeText()).toBe('Operation');
      await new Promise((resolve) => setTimeout(resolve, 600)); // the typeahead query resets
      await select.sendTriggerKeys('c'); // Cost: a label-less option, found by its text
      await fixture.whenStable();
      expect(activeText()).toBe('Cost');
    });

    it('commits a grouped option; options arriving in a group keep their order and the value', async () => {
      const { fixture, select } = await setup(Host);
      const host = fixture.componentInstance;
      await select.selectOption('Sale');
      await fixture.whenStable();
      expect(host.value()).toBe('Sale');

      host.operating.set(['Service', 'Production', 'Operation']);
      await fixture.whenStable();
      const options = await select.getOptions();
      expect(await Promise.all(options.map((option) => option.getText()))).toEqual([
        'Service',
        'Production',
        'Operation',
        'Sale',
        'Cost',
      ]);
      expect(await options[3].isSelected()).toBe(true);
      expect(host.value()).toBe('Sale');
    });

    it('a flat select has no groups', async () => {
      @Component({
        imports: [TmSelect, TmOption],
        template: `
          <tm-select aria-label="Flat">
            <tm-option [value]="1" label="One">One</tm-option>
          </tm-select>
        `,
      })
      class FlatHost {}

      const { select } = await setup(FlatHost);
      expect(await select.getGroups()).toEqual([]);
    });
  });

  describe('readonly', () => {
    @Component({
      imports: [TmSelect, TmOption],
      template: `
        <tm-select readonly [(value)]="value" aria-label="Readonly">
          <tm-option [value]="1" label="One">One</tm-option>
          <tm-option [value]="2" label="Two">Two</tm-option>
        </tm-select>
      `,
    })
    class Host {
      readonly value = signal<number | undefined>(1);
    }

    it('a readonly select never opens, by click or by key, and keeps its value', async () => {
      const { fixture, select } = await setup(Host);
      const trigger = fixture.nativeElement.querySelector('.tm-select__trigger') as HTMLElement;
      expect(trigger.getAttribute('aria-readonly')).toBe('true');
      trigger.focus();
      trigger.click();
      await fixture.whenStable();
      expect(await select.isOpen()).toBe(false);
      expect(document.querySelector('.tm-select__panel')).toBeNull();

      await select.sendTriggerKeys(TestKey.DOWN_ARROW);
      await fixture.whenStable();
      await select.sendTriggerKeys(TestKey.ENTER);
      await fixture.whenStable();
      expect(await select.isOpen()).toBe(false);
      expect(fixture.componentInstance.value()).toBe(1);
    });
  });

  // Keys a fast typist or a loaded machine delivers with no render between
  // them must act exactly as the same keys pressed one at a time.
  describe('keys pressed within one render', () => {
    @Component({
      imports: [TmSelect, TmOption],
      template: `
        <tm-select
          [(value)]="value"
          placeholder="Pick a country"
          (selectionChange)="emissions.push($event)"
        >
          @for (country of countries; track country.id) {
            <tm-option [value]="country.id" [label]="country.name">{{ country.name }}</tm-option>
          }
        </tm-select>
      `,
    })
    class Host {
      readonly value = signal<number | undefined>(undefined);
      readonly countries = COUNTRIES;
      readonly emissions: (number | undefined)[] = [];
    }

    /** What a key sequence leaves behind: value, emissions, panel and highlight. */
    interface Outcome {
      /** The bound value. */
      readonly value: number | undefined;
      /** Every `selectionChange` emission, in order. */
      readonly emissions: readonly (number | undefined)[];
      /** Whether the panel is open. */
      readonly open: boolean;
      /** The active option's text while the panel is open. */
      readonly active: string | undefined;
    }

    /** Lets every render, the overlay's re-measure and a frame land. */
    async function settle(fixture: { whenStable(): Promise<unknown> }): Promise<void> {
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      await fixture.whenStable();
    }

    /**
     * Presses `keys` on the trigger, from a closed or an open panel, either
     * in one render window (only microtask yields between keys, as separate
     * input events get) or one at a time with every render settled between.
     */
    async function run(
      keys: readonly string[],
      options: { readonly startOpen: boolean; readonly burst: boolean },
    ): Promise<Outcome> {
      TestBed.resetTestingModule();
      const { fixture, select } = await setup(Host);
      const host = fixture.componentInstance;
      const trigger = fixture.nativeElement.querySelector('.tm-select__trigger') as HTMLElement;
      trigger.focus();
      if (options.startOpen) {
        await select.sendTriggerKeys(TestKey.DOWN_ARROW);
        await settle(fixture);
      }
      for (const key of keys) {
        trigger.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        if (options.burst) {
          await Promise.resolve();
        } else {
          await settle(fixture);
        }
      }
      await settle(fixture);
      const open = await select.isOpen();
      return {
        value: host.value(),
        emissions: [...host.emissions],
        open,
        active: open ? activeText() : undefined,
      };
    }

    /** Runs `keys` both ways and expects the burst to match the stepwise run. */
    async function expectBurstMatchesStepwise(
      keys: readonly string[],
      startOpen: boolean,
    ): Promise<Outcome> {
      const stepwise = await run(keys, { startOpen, burst: false });
      const burst = await run(keys, { startOpen, burst: true });
      expect(burst).toEqual(stepwise);
      return burst;
    }

    it('a commit then a character: the character reopens and searches once', async () => {
      const outcome = await expectBurstMatchesStepwise(['ArrowDown', 'Enter', 'e'], true);
      expect(outcome).toEqual({
        value: 2,
        emissions: [2],
        open: true,
        active: 'Ethiopia',
      });
    });

    it('a commit then an arrow and Enter: the arrow reopens, Enter commits once more', async () => {
      const outcome = await expectBurstMatchesStepwise(
        ['ArrowDown', 'Enter', 'ArrowDown', 'Enter'],
        true,
      );
      expect(outcome.value).toBe(2);
      expect(outcome.open).toBe(false);
    });

    it('a commit then an arrow: the arrow reopens the panel', async () => {
      const outcome = await expectBurstMatchesStepwise(['ArrowDown', 'Enter', 'ArrowDown'], true);
      expect(outcome.open).toBe(true);
      expect(outcome.emissions).toEqual([2]);
    });

    it('keys right after the opening key wait for the rows instead of being dropped', async () => {
      const arrows = await expectBurstMatchesStepwise(['ArrowDown', 'ArrowDown'], false);
      expect(arrows.active).toBe('United Arab Emirates');

      const typed = await expectBurstMatchesStepwise(['u', 'ArrowDown'], false);
      expect(typed.active).toBe('Ethiopia');
    });
  });
});
