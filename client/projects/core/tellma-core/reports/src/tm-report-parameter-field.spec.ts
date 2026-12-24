// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { DeferBlockBehavior, DeferBlockState, TestBed, type ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TmLocalization, type TmJson, type TmReportParameter } from '@tellma/core';
import { TmDatePicker } from '@tellma/core-ui/date-picker';
import { TmSelectHarness } from '@tellma/core-ui-testing';
import { userEvent } from 'vitest/browser';

import { tmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { TmReportParameterField } from './tm-report-parameter-field';

// One parameter field per type and display: the control it renders, a
// select's options ("Any" first when optional, the months, the weekdays,
// Yes and No, a value outside the choices as its text), the "Default" hint
// over the run's effective value, "Required" on a cleared required field,
// and the typed value each commit emits. A typed field takes its keys from a
// real keyboard: typing, editing and Tab reach the input, and Enter commits.

/** The page under test: one field. */
@Component({
  selector: 'tm-report-parameter-field-test',
  imports: [TmReportParameterField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tm-report-parameter-field [parameter]="parameter()" [value]="value()" [effective]="effective()" (committed)="commits.push($event)" />
    <!-- The next stop in the tab order, which Tab must reach -->
    <button type="button" class="next">Next</button>
  `,
})
class TmReportParameterFieldTest {
  readonly parameter = signal<TmReportParameter>({ key: 'X', type: 'String' });
  readonly value = signal<TmJson | undefined>(undefined);
  readonly effective = signal<TmJson | undefined>(undefined);
  readonly commits: (TmJson | null)[] = [];
}

/**
 * Mounts one field over a parameter.
 *
 * @param parameter - The parameter.
 * @param value - The value supplied.
 * @param effective - The run's effective value.
 * @returns The page and its element.
 */
async function mount(
  parameter: TmReportParameter,
  value?: TmJson,
  effective?: TmJson,
): Promise<{ readonly page: TmReportParameterFieldTest; readonly element: HTMLElement; readonly fixture: ComponentFixture<TmReportParameterFieldTest> }> {
  await tmEntityRig();
  const fixture = TestBed.createComponent(TmReportParameterFieldTest);
  fixture.componentInstance.parameter.set(parameter);
  fixture.componentInstance.value.set(value);
  fixture.componentInstance.effective.set(effective);
  const element = fixture.nativeElement as HTMLElement;
  await tmSettleUntil(() => element.querySelector('tm-form-field') !== null, 'the control loads');
  await tmSettle();
  return { page: fixture.componentInstance, element, fixture };
}

/**
 * The field's select.
 *
 * @param fixture - The page's fixture.
 * @returns Its harness.
 */
function select(fixture: ComponentFixture<TmReportParameterFieldTest>): Promise<TmSelectHarness> {
  return TestbedHarnessEnvironment.loader(fixture).getHarness(TmSelectHarness);
}

/**
 * The options of the field's select, opened.
 *
 * @param mounted - The mounted page.
 * @param mounted.fixture - Its fixture.
 * @returns Each option's text.
 */
async function options(mounted: { readonly fixture: ComponentFixture<TmReportParameterFieldTest> }): Promise<string[]> {
  const harness = await select(mounted.fixture);
  await harness.open();
  return Promise.all((await harness.getOptions()).map((option) => option.getText()));
}

describe('TmReportParameterField', () => {
  // The page is shared with the files after this one: the real keyboard lets go of its keys. The
  // unit runner takes away the focus a typed flow left.
  afterEach(() => userEvent.cleanup());

  it('renders the control each type and display chooses', async () => {
    const cases: readonly [TmReportParameter, string][] = [
      [{ key: 'Customer', type: 'Numeric', entity: 'acme.Customer' }, 'tm-entity-field'],
      [{ key: 'Amount', type: 'Numeric' }, 'input[tmNumber]'],
      [{ key: 'Month', type: 'Numeric', display: 'monthName' }, 'tm-select'],
      [{ key: 'Region', type: 'String' }, 'input[tmInput]:not([dir])'],
      [{ key: 'Posted', type: 'Bool' }, 'tm-select'],
      [{ key: 'AsOf', type: 'Date' }, 'tm-date-picker'],
      [{ key: 'Since', type: 'DateTimeOffset' }, 'tm-date-picker'],
      [{ key: 'Ref', type: 'Guid' }, 'input[tmInput][dir="ltr"]'],
      [{ key: 'Note' }, 'input[tmInput]:not([dir])'],
    ];
    for (const [parameter, control] of cases) {
      const { element } = await mount(parameter);
      expect({ key: parameter.key, found: element.querySelector(control) !== null }).toEqual({ key: parameter.key, found: true });
      expect(element.querySelector('tm-report-parameter-field')!.getBoundingClientRect().width).toBe(168);
      TestBed.resetTestingModule();
    }
  });

  it.each([
    ['a label of one line', { key: 'Region', type: 'String' }],
    ['a label that wraps', { key: 'Minimum utilization of the credit limit', type: 'Numeric' }],
  ] as const)('holds the place of the form field that replaces it, %s and the box, until its control has rendered', async (_, parameter) => {
    await tmEntityRig({ deferBlocks: DeferBlockBehavior.Manual });
    const fixture = TestBed.createComponent(TmReportParameterFieldTest);
    fixture.componentInstance.parameter.set(parameter);
    const element = fixture.nativeElement as HTMLElement;
    // The field size ladder, which the app's token sheet sets and the test page does not load.
    const ladder = {
      '--field-height': '38px',
      '--field-height-sm': '30px',
      '--field-height-lg': '46px',
      '--field-label-gap': '6px',
      '--field-label-gap-sm': '4px',
      '--field-label-gap-lg': '7px',
      '--field-label-font-size': '13px',
    };
    for (const [name, value] of Object.entries(ladder)) {
      element.style.setProperty(name, value);
    }
    await tmSettle();
    const field = (): DOMRect => element.querySelector('tm-report-parameter-field')!.getBoundingClientRect();

    // --- The control's code still loading: the label's line and the box ---
    const [block] = await fixture.getDeferBlocks();
    expect(element.querySelector('tm-form-field')).toBeNull();
    const held = field();

    // --- The control lands in the same box ---
    await block!.render(DeferBlockState.Complete);
    await tmSettleUntil(() => element.querySelector('tm-form-field') !== null, 'the control lands');
    await tmSettle();
    expect({ width: held.width, height: held.height }).toEqual({ width: field().width, height: field().height });
    const control = element.querySelector('tm-report-parameter-control')!;
    const standIn = element.querySelector('.tm-report-parameter-field__placeholder')!;
    expect(getComputedStyle(standIn).display).toBe('none');

    // --- A frame between the control's insertion and its first update pass: the control takes no room, and the
    // stand-in still holds the label's line and the box ---
    control.classList.remove('tm-report-parameter-control--ready');
    expect(getComputedStyle(control).display).toBe('none');
    expect(getComputedStyle(standIn).display).not.toBe('none');
    expect({ width: held.width, height: held.height }).toEqual({ width: field().width, height: field().height });
  });

  it('holds a required label at every width as the form field does, its mark included', async () => {
    await tmEntityRig({ deferBlocks: DeferBlockBehavior.Manual });
    const fixture = TestBed.createComponent(TmReportParameterFieldTest);
    fixture.componentInstance.parameter.set({ key: 'Share of the limit', type: 'String', required: true });
    const element = fixture.nativeElement as HTMLElement;
    element.style.setProperty('--field-label-font-size', '13px');
    element.style.setProperty('--space-1', '4px');
    await tmSettle();

    // --- Every width from two lines to one, before and after the control lands ---
    const heights = (selector: string): readonly number[] => {
      const field = element.querySelector<HTMLElement>('tm-report-parameter-field')!;
      return Array.from({ length: 90 }, (_, step) => {
        field.style.inlineSize = `${70 + step}px`;
        return element.querySelector(selector)!.getBoundingClientRect().height;
      });
    };
    const held = heights('.tm-report-parameter-field__label');
    const [block] = await fixture.getDeferBlocks();
    await block!.render(DeferBlockState.Complete);
    await tmSettleUntil(() => element.querySelector('.tm-form-field__label') !== null, 'the control lands');
    await tmSettle();
    expect(new Set(held).size).toBeGreaterThan(1);
    expect(heights('.tm-form-field__label')).toEqual(held);
  });

  it('offers "Any" first when optional, the months, the weekdays, Yes and No, and a value outside the choices as its text', async () => {
    expect(await options(await mount({ key: 'Posted', type: 'Bool' }))).toEqual(['Any', 'Yes', 'No']);
    TestBed.resetTestingModule();
    expect(await options(await mount({ key: 'Posted', type: 'Bool', required: true }))).toEqual(['Yes', 'No']);
    TestBed.resetTestingModule();
    expect((await options(await mount({ key: 'Month', type: 'Numeric', display: 'monthName', required: true }))).length).toBe(12);
    TestBed.resetTestingModule();
    expect((await options(await mount({ key: 'Day', type: 'Numeric', display: 'weekdayName', required: true }))).length).toBe(7);
    TestBed.resetTestingModule();
    const region: TmReportParameter = {
      key: 'Region',
      type: 'String',
      display: 'enum',
      format: { choices: [{ value: 'E', label1: 'East' }, { value: 'W', label1: 'West' }] },
    };
    expect(await options(await mount(region, 'North'))).toEqual(['Any', 'East', 'West', 'North']);
  });

  it('shows the effective value hinted "Default" while nothing is supplied, and "Required" once a required field is cleared', async () => {
    const { page, element } = await mount({ key: 'Region', type: 'String', required: true, default: "'East'" }, undefined, 'East');
    expect(element.querySelector<HTMLInputElement>('input')!.value).toBe('East');
    expect(element.querySelector('.tm-report-parameter-field__default')?.textContent?.trim()).toBe('Default');

    page.value.set(null);
    await tmSettle();
    expect(element.querySelector('.tm-report-parameter-field__default')).toBeNull();
    expect(element.textContent).toContain('Required');
  });

  it('commits text on Enter and blur, once per change, empty as null, never the effective value shown', async () => {
    const { page, element } = await mount({ key: 'Region', type: 'String' }, undefined, 'East');
    const input = element.querySelector<HTMLInputElement>('input')!;
    input.dispatchEvent(new Event('blur'));
    expect(page.commits).toEqual([]);

    input.value = 'West';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    input.dispatchEvent(new Event('blur'));
    input.value = '';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    expect(page.commits).toEqual(['West', null]);
  });

  it('commits a number as a number, and a Guid in lower case', async () => {
    const { page, element } = await mount({ key: 'Year', type: 'Numeric', integer: true, display: 'integer', format: { grouping: false } }, '2025');
    const year = element.querySelector<HTMLInputElement>('input')!;
    expect(year.value).toBe('2025');
    year.value = '2026';
    year.dispatchEvent(new Event('input'));
    year.dispatchEvent(new Event('blur'));
    expect(page.commits).toEqual([2026]);
    TestBed.resetTestingModule();

    const guid = await mount({ key: 'Ref', type: 'Guid' });
    const ref = guid.element.querySelector<HTMLInputElement>('input')!;
    ref.value = '0F8FAD5B-D9CB-469F-A165-70867728950E';
    ref.dispatchEvent(new Event('input'));
    ref.dispatchEvent(new Event('blur'));
    expect(guid.page.commits).toEqual(['0f8fad5b-d9cb-469f-a165-70867728950e']);
  });

  it('takes typing, editing and Tab from the keyboard in a number, a text, a Guid and an untyped field, and commits on Enter', async () => {
    const guid = '0f8fad5b-d9cb-469f-a165-70867728950e';
    const cases: readonly [TmReportParameter, string, TmJson][] = [
      [{ key: 'Year', type: 'Numeric', integer: true, display: 'integer', format: { grouping: false } }, '2027', 2027],
      [{ key: 'Region', type: 'String' }, 'East', 'East'],
      [{ key: 'Ref', type: 'Guid' }, guid.toUpperCase(), guid],
      [{ key: 'Note' }, 'North', 'North'],
    ];
    for (const [parameter, typed, committed] of cases) {
      const { page, element } = await mount(parameter);
      const input = element.querySelector<HTMLInputElement>('input')!;
      input.focus();

      // --- Typed, then edited: a character too many, taken back with Backspace ---
      await userEvent.keyboard(`${typed}0{Backspace}`);
      expect({ key: parameter.key, value: input.value }).toEqual({ key: parameter.key, value: typed });
      expect(page.commits).toEqual([]);

      // --- Enter commits, once ---
      await userEvent.keyboard('{Enter}');
      expect({ key: parameter.key, commits: page.commits }).toEqual({ key: parameter.key, commits: [committed] });

      // --- Tab moves on to the next stop, committing nothing more ---
      await userEvent.keyboard('{Tab}');
      expect({ key: parameter.key, focused: document.activeElement?.className }).toEqual({ key: parameter.key, focused: 'next' });
      expect(page.commits).toEqual([committed]);
      TestBed.resetTestingModule();
    }
  });

  it('commits nothing on an Enter that ends an input method composition, in a number and a text field', async () => {
    const cases: readonly [TmReportParameter, string, TmJson][] = [
      [{ key: 'Year', type: 'Numeric', integer: true, display: 'integer', format: { grouping: false } }, '2027', 2027],
      [{ key: 'Region', type: 'String' }, 'East', 'East'],
    ];
    for (const [parameter, typed, committed] of cases) {
      const { page, element } = await mount(parameter);
      const input = element.querySelector<HTMLInputElement>('input')!;
      input.focus();
      await userEvent.keyboard(typed);

      // --- The Enter an input method takes to end its composition, by its flag and by the keyCode some engines report instead ---
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }));
      const legacy = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      Object.defineProperty(legacy, 'keyCode', { value: 229 });
      input.dispatchEvent(legacy);
      expect({ key: parameter.key, commits: page.commits }).toEqual({ key: parameter.key, commits: [] });

      // --- The next Enter commits, once ---
      await userEvent.keyboard('{Enter}');
      expect({ key: parameter.key, commits: page.commits }).toEqual({ key: parameter.key, commits: [committed] });
      TestBed.resetTestingModule();
    }
  });

  it("selects the option of a link's text, numbers by value and text ignoring case, and commits the option's value", async () => {
    const mounted = await mount({ key: 'Month', type: 'Numeric', display: 'monthName' }, '3.00');
    const harness = await select(mounted.fixture);
    expect(await harness.getTriggerText()).toBe('March');
    await harness.selectOption('May');
    expect(mounted.page.commits).toEqual([5]);
    TestBed.resetTestingModule();

    const region = await mount({ key: 'Region', type: 'String', display: 'enum', format: { choices: [{ value: 'East' }] } }, 'east');
    expect(await (await select(region.fixture)).getTriggerText()).toBe('East');
  });

  it("commits a picked day as a date, a date-time at the day's start, and an instant as the day's first instant in the display zone", async () => {
    const picks: [TmReportParameter, TmJson][] = [
      [{ key: 'AsOf', type: 'Date' }, '2026-10-01'],
      [{ key: 'At', type: 'DateTime' }, '2026-10-01T00:00:00'],
      // Riyadh is three hours ahead of UTC, so its midnight is 21:00 the day before.
      [{ key: 'Since', type: 'DateTimeOffset' }, '2026-09-30T21:00:00+00:00'],
    ];
    for (const [parameter, committed] of picks) {
      const { page, fixture } = await mount(parameter);
      expect(TestBed.inject(TmLocalization).timeZone()).toBe('Asia/Riyadh');
      (fixture.debugElement.query(By.directive(TmDatePicker)).componentInstance as TmDatePicker).value.set('2026-10-01');
      await tmSettle();
      expect({ key: parameter.key, commits: page.commits }).toEqual({ key: parameter.key, commits: [committed] });
      TestBed.resetTestingModule();
    }
  });

  it('shows an instant by its day in the display zone', async () => {
    const { fixture } = await mount({ key: 'Since', type: 'DateTimeOffset' }, '2026-09-30T21:00:00+00:00');
    expect((fixture.debugElement.query(By.directive(TmDatePicker)).componentInstance as TmDatePicker).value()).toBe('2026-10-01');
  });
});
